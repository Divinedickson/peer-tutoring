"""Password-confirmed deletion of only the authenticated account."""
import logging
from django.conf import settings
from django.db.models.deletion import ProtectedError
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from .authentication import VerifiedJWTAuthentication
from .deletion import delete_own_account, DeletionChanged
from .jwt_views import AuthenticationResponseView, COOKIE_NAME, COOKIE_PATH
from .models import User


logger = logging.getLogger(__name__)


class AccountDeletionThrottle(UserRateThrottle):
    scope = "account_deletion"
    rate = "5/hour"


class DeleteAccountInput(serializers.Serializer):
    password = serializers.CharField(trim_whitespace=False, write_only=True, max_length=1024)
    confirm = serializers.BooleanField()

    def validate_confirm(self, value):
        if value is not True:
            raise serializers.ValidationError("Confirm permanent account deletion.")
        return value

    def validate(self, attrs):
        if set(self.initial_data) - {"password", "confirm"}:
            raise serializers.ValidationError("Submit only your password and confirmation.")
        return attrs


class DeleteAccountView(AuthenticationResponseView):
    authentication_classes = (VerifiedJWTAuthentication,)
    permission_classes = (IsAuthenticated,)
    throttle_classes = (AccountDeletionThrottle,)
    http_method_names = ["post"]

    def post(self, request):
        data = DeleteAccountInput(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            delete_own_account(request.user.pk, data.validated_data["password"])
        except User.DoesNotExist:
            # A simultaneous request already deleted this same account.
            pass
        except (DeletionChanged, ProtectedError):
            return Response({"detail": "Your account changed while deleting. Nothing was deleted. Please try again."}, status=409)
        except serializers.ValidationError:
            raise
        except Exception:
            # Never include passwords, request data or exception details in logs.
            logger.error("Self-service deletion failed (user_id=%s).", request.user.pk)
            return Response({"detail": "We could not delete your account. Please try again later."}, status=503)
        response = Response(status=204)
        response.set_cookie(COOKIE_NAME, "", max_age=0, expires="Thu, 01 Jan 1970 00:00:00 GMT",
            path=COOKIE_PATH, domain=None, httponly=True, secure=not settings.DEBUG, samesite="Lax")
        return response
