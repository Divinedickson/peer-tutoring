from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication


def eligible_user(user):
    return user is not None and user.is_active and user.email_verified


class VerifiedJWTAuthentication(JWTAuthentication):
    """Resolve the database user on every request and recheck eligibility."""

    def get_user(self, validated_token):
        try:
            user = super().get_user(validated_token)
        except (ValueError, TypeError, OverflowError):
            raise AuthenticationFailed("Invalid authentication credentials.") from None
        if not eligible_user(user):
            raise AuthenticationFailed("Invalid authentication credentials.")
        return user
