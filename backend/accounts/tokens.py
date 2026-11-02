"""Timestamped, signed (not encrypted) registration-email verification tokens."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing


REGISTRATION_EMAIL_VERIFICATION_SALT = "accounts.registration-email-verification"


class InvalidEmailVerificationToken(ValueError):
    def __init__(self):
        super().__init__("Invalid or expired email verification token.")


def generate_email_verification_token(user):
    """Sign only the saved user's ID and normalized email, with a timestamp."""
    if user.pk is None:
        raise ValueError("A saved user is required.")
    return signing.dumps(
        {"user_id": user.pk, "email": type(user).objects.normalize_email(user.email)},
        salt=REGISTRATION_EMAIL_VERIFICATION_SALT,
    )


def validate_email_verification_token(token):
    """Return an eligible matching user without changing verification state."""
    if not isinstance(token, str) or not token:
        raise InvalidEmailVerificationToken()
    try:
        payload = signing.loads(
            token,
            salt=REGISTRATION_EMAIL_VERIFICATION_SALT,
            max_age=settings.EMAIL_VERIFICATION_TIMEOUT_SECONDS,
        )
    except (signing.BadSignature, ValueError, TypeError, UnicodeError):
        raise InvalidEmailVerificationToken() from None

    if (
        not isinstance(payload, dict)
        or set(payload) != {"user_id", "email"}
        or type(payload["user_id"]) is not int
        or not 0 < payload["user_id"] <= 9223372036854775807
        or not isinstance(payload["email"], str)
        or not payload["email"]
    ):
        raise InvalidEmailVerificationToken()

    User = get_user_model()
    try:
        user = User.objects.get(pk=payload["user_id"])
    except User.DoesNotExist:
        raise InvalidEmailVerificationToken() from None
    if (
        payload["email"] != User.objects.normalize_email(user.email)
        or not user.is_active
        or user.email_verified
    ):
        raise InvalidEmailVerificationToken()
    return user
