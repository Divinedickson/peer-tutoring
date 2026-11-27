"""Header access JWTs and CSRF-protected, cookie-only refresh credentials."""

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.db import transaction
from django.middleware.csrf import get_token, rotate_token
from rest_framework import serializers
from rest_framework.authentication import CSRFCheck
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password

from .authentication import eligible_user
from .serializers import RegisterResponseSerializer

COOKIE_NAME = "refresh_token"
COOKIE_PATH = "/api/accounts/"


def set_refresh_cookie(response, token):
    response.set_cookie(
        COOKIE_NAME, str(token),
        max_age=int(api_settings.REFRESH_TOKEN_LIFETIME.total_seconds()),
        path=COOKIE_PATH, domain=None, httponly=True,
        secure=not settings.DEBUG, samesite="Lax",
    )


class AuthenticationResponseView(APIView):
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


class PublicAuthenticationView(AuthenticationResponseView):
    authentication_classes = ()
    permission_classes = (AllowAny,)


class CSRFView(PublicAuthenticationView):
    http_method_names = ["get"]

    def get(self, request):
        return Response({"csrfToken": get_token(request)})


class CookieActionView(PublicAuthenticationView):
    http_method_names = ["post"]

    def initial(self, request, *args, **kwargs):
        # APIView is exempt from middleware CSRF enforcement. Run Django's
        # validation explicitly, even for anonymous clients, before credentials.
        check = CSRFCheck(lambda request: None)
        check.process_request(request)
        if check.process_view(request, None, (), {}):
            raise PermissionDenied("CSRF validation failed.")
        super().initial(request, *args, **kwargs)


class LoginInputSerializer(serializers.Serializer):
    email = serializers.CharField(max_length=254)
    password = serializers.CharField(trim_whitespace=False, write_only=True)


class LoginView(CookieActionView):
    def post(self, request):
        serializer = LoginInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request=request,
            email=get_user_model().objects.normalize_email(serializer.validated_data["email"]),
            password=serializer.validated_data["password"],
        )
        if not eligible_user(user):
            return Response({"detail": "Invalid login credentials."}, status=401)
        with transaction.atomic():
            refresh = RefreshToken.for_user(user)
        rotate_token(request)
        response = Response({
            "access": str(refresh.access_token),
            "user": RegisterResponseSerializer(user).data,
        })
        set_refresh_cookie(response, refresh)
        return response


class RefreshView(CookieActionView):
    def post(self, request):
        raw = request.COOKIES.get(COOKIE_NAME)
        if not raw:
            return Response({"detail": "Invalid refresh credentials."}, status=401)
        try:
            with transaction.atomic():
                token = RefreshToken(raw)
                # Serialize consumption of tokens issued by this application.
                OutstandingToken.objects.select_for_update().get(jti=token["jti"])
                token = RefreshToken(raw)  # Recheck blacklist after acquiring lock.
                user = get_user_model().objects.get(
                    **{api_settings.USER_ID_FIELD: token[api_settings.USER_ID_CLAIM]}
                )
                if not eligible_user(user) or token.get(api_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(user.password):
                    raise TokenError("Ineligible account")
                serializer = TokenRefreshSerializer(data={"refresh": raw})
                serializer.is_valid(raise_exception=True)
                data = serializer.validated_data
                response = Response({"access": data["access"]})
                set_refresh_cookie(response, data["refresh"])
                return response
        except (TokenError, get_user_model().DoesNotExist,
                OutstandingToken.DoesNotExist, KeyError, ValueError, TypeError, OverflowError):
            return Response({"detail": "Invalid refresh credentials."}, status=401)


class LogoutView(CookieActionView):
    def post(self, request):
        raw = request.COOKIES.get(COOKIE_NAME)
        if raw:
            try:
                with transaction.atomic():
                    token = RefreshToken(raw)
                    OutstandingToken.objects.select_for_update().filter(jti=token["jti"]).first()
                    token.blacklist()
            except (TokenError, KeyError, ValueError, TypeError, OverflowError):
                pass
        response = Response(status=204)
        # Match the host-only cookie and path used at issuance, including flags.
        response.set_cookie(
            COOKIE_NAME, "", max_age=0, expires="Thu, 01 Jan 1970 00:00:00 GMT",
            path=COOKIE_PATH, domain=None, httponly=True,
            secure=not settings.DEBUG, samesite="Lax",
        )
        return response


class MeView(AuthenticationResponseView):
    http_method_names = ["get"]
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response(RegisterResponseSerializer(request.user).data)
