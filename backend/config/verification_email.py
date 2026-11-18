"""Shared transport for existing verification messages, including signup/resend."""
import logging

from django.conf import settings
from django.core.mail import EmailMessage, send_mail
from django.core.mail.backends.console import EmailBackend as ConsoleBackend

logger = logging.getLogger(__name__)


def send_verification_mail(subject, message, from_email, recipient_list, *, fail_silently=False):
    try:
        return send_mail(subject, message, from_email, recipient_list, fail_silently=fail_silently)
    finally:
        # Mirror the SAME message/token, even if SMTP fails. Do not regenerate it
        # or change delivery success based on console output. Console default
        # already prints once. This explicit development opt-in contains secrets.
        if (settings.DEBUG and settings.EMAIL_VERIFICATION_CONSOLE_COPY
                and settings.EMAIL_BACKEND != "django.core.mail.backends.console.EmailBackend"):
            try:
                EmailMessage(subject, message, from_email, recipient_list,
                             connection=ConsoleBackend()).send(fail_silently=False)
            except Exception:
                logger.error("Development verification console copy failed.")
