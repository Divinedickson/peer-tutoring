"""Public password recovery; reset tokens are never logged."""
import logging
from functools import partial
from urllib.parse import urlencode
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode, urlsafe_base64_decode
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from .jwt_views import PublicAuthenticationView

logger = logging.getLogger(__name__)
CONFIRMATION = "If an account uses that email, we will send a password reset link."

class ResetThrottle(AnonRateThrottle):
    rate = "10/hour"
    scope = "password_reset"

class RequestInput(serializers.Serializer):
    email = serializers.EmailField(max_length=254)

class ConfirmInput(serializers.Serializer):
    uid = serializers.CharField(max_length=100)
    token = serializers.CharField(max_length=200, trim_whitespace=False)
    password = serializers.CharField(max_length=1024, trim_whitespace=False, write_only=True)

def deliver_reset(recipient, link):
    try:
        if send_mail("Reset your StudyCircle password", f"Choose a new password using this link within one hour:\n{link}\n\nIf you did not request this, you can ignore this email.", settings.DEFAULT_FROM_EMAIL, [recipient]) != 1:
            raise RuntimeError("Delivery failed")
    except Exception:
        logger.error("Password reset email delivery failed.")

class PasswordResetRequestView(PublicAuthenticationView):
    http_method_names = ["post"]
    throttle_classes = (ResetThrottle,)
    def post(self, request):
        data = RequestInput(data=request.data)
        data.is_valid(raise_exception=True)
        User = get_user_model()
        user = User.objects.filter(email=User.objects.normalize_email(data.validated_data["email"]), is_active=True).first()
        if user and user.has_usable_password():
            query = urlencode({"uid": urlsafe_base64_encode(force_bytes(user.pk)), "token": default_token_generator.make_token(user)})
            link = settings.FRONTEND_ORIGIN.rstrip("/") + "/reset-password?" + query
            transaction.on_commit(partial(deliver_reset, user.email, link))
        return Response({"detail": CONFIRMATION})

class PasswordResetConfirmView(PublicAuthenticationView):
    http_method_names = ["post"]
    throttle_classes = (ResetThrottle,)
    def post(self, request):
        data = ConfirmInput(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        User = get_user_model()
        try:
            user_id = urlsafe_base64_decode(values["uid"]).decode()
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=user_id, is_active=True)
                if not default_token_generator.check_token(user, values["token"]):
                    raise ValueError()
                try:
                    validate_password(values["password"], user)
                except ValidationError as error:
                    raise serializers.ValidationError({"password": error.messages}) from None
                user.set_password(values["password"])
                user.save(update_fields=["password"])
        except (ValueError, TypeError, OverflowError, UnicodeDecodeError, User.DoesNotExist):
            return Response({"detail": "This reset link is invalid or has expired. Request a new link."}, status=400)
        return Response({"detail": "Your password has been reset. Sign in with your new password."})
