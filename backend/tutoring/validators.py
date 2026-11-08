from urllib.parse import unquote, urlsplit

from django.core.exceptions import ValidationError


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
