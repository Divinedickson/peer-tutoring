from urllib.parse import unquote, urlsplit
from datetime import timedelta

from django.core.exceptions import ValidationError


def validate_session_times(start_at, end_at):
    if end_at <= start_at:
        raise ValidationError({"end_at": "End time must be after the start time."})
    if not timedelta(minutes=30) <= end_at - start_at <= timedelta(minutes=90):
        raise ValidationError({"end_at": "Sessions must be 30–90 minutes long."})


def validate_google_meet_url(value):
    try:
        parts = urlsplit(value)
        valid = (
            parts.scheme == "https" and parts.hostname == "meet.google.com"
            and parts.netloc.lower() == "meet.google.com"
            and parts.username is None and parts.password is None and parts.port is None
            and bool(unquote(parts.path).strip("/").strip())
            and not any(char.isspace() for char in value)
        )
    except (ValueError, TypeError):
        valid = False
    if not valid:
        raise ValidationError("Use an HTTPS meet.google.com URL with a meeting path, no credentials, and no port.")
