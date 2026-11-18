"""Registration verification email delivery."""

import logging

from django.conf import settings
from config.verification_email import send_verification_mail as send_mail

from .tokens import generate_email_verification_token


logger = logging.getLogger(__name__)


def send_registration_verification_email(user):
    """Send verification instructions, containing no account password."""
    token = generate_email_verification_token(user)
    message = (
        "Verify your Peer Tutoring registration email.\n\n"
        f"This token expires after {settings.EMAIL_VERIFICATION_TIMEOUT_SECONDS} seconds.\n"
        "Submit a JSON request with Content-Type: application/json to\n"
        "POST /api/accounts/verify-email/ on the local Django server.\n"
        "Use the token below as the value of the token field.\n\n"
        f"Token: {token}\n\n"
        "No frontend verification page is available yet.\n"
    )
    delivered = send_mail(
        "Verify your Peer Tutoring email",
        message,
        settings.DEFAULT_FROM_EMAIL,
        [user.email],
        fail_silently=False,
    )
    if delivered != 1:
        raise RuntimeError("Registration verification delivery failed.")


def safely_send_registration_verification_email(user):
    """Keep post-commit delivery failures from breaking registration."""
    try:
        send_registration_verification_email(user)
    except Exception:
        # Do not log exception details: a backend may include message contents.
        logger.error("Registration verification email delivery failed.")
