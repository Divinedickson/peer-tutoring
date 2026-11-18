from django.conf import settings
from config.verification_email import send_verification_mail as send_mail

from .tokens import generate_university_verification_token


def send_membership_verification_email(membership):
    token = generate_university_verification_token(membership)
    message = (
        "Verify your Peer Tutoring university email.\n\n"
        f"This token expires after {settings.UNIVERSITY_EMAIL_VERIFICATION_TIMEOUT_SECONDS} seconds.\n"
        "While authenticated as the membership owner with an access JWT, submit JSON\n"
        "with this value in the token field to\n"
        "POST /api/universities/membership/verify-email/ on the local Django server.\n\n"
        f"Token: {token}\n\n"
        "No frontend verification link is available.\n"
    )
    delivered = send_mail("Verify your university email", message, settings.DEFAULT_FROM_EMAIL,
                          [membership.university_email], fail_silently=False)
    if delivered != 1:
        raise RuntimeError("University verification delivery failed.")
