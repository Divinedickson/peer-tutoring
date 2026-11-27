"""Best-effort cancellation notices; no durable queue or retry mechanism."""

import logging
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.mail import send_mail


logger = logging.getLogger(__name__)


def safely_send_session_cancellation_email(*, recipient, booking_id, session_id,
                                           tutor_name, course, topic, start_at, end_at, reason, booking_removed=False):
    """Called once after commit for each booking cancelled by the tutor action.

    Only immutable cancellation-time values are passed, not lazy ORM objects.
    A failed/ambiguous delivery is not retried by repeating the cancellation.
    """
    try:
        zone = ZoneInfo(settings.TIME_ZONE)

        def scheduled_time(value):
            return value.astimezone(zone).strftime("%Y-%m-%d %H:%M %Z (UTC%z)")

        next_step = (
            "This session and its booking history have been removed because the tutor deleted their account.\n"
            f"Find another session: {settings.FRONTEND_ORIGIN.rstrip('/')}/tutors\n"
            if booking_removed else
            "Your cancelled booking remains in My Bookings:\n"
            f"{settings.FRONTEND_ORIGIN.rstrip('/')}/my-bookings\n"
        )
        message = (
            f"{tutor_name} cancelled your StudyCircle tutoring session.\n\n"
            f"Course: {course}\n"
            f"Topic: {topic}\n"
            f"Scheduled start: {scheduled_time(start_at)}\n"
            f"Scheduled end: {scheduled_time(end_at)}\n"
            f"Timezone: {settings.TIME_ZONE}\n\n"
            f"Cancellation reason: {reason}\n\n"
            + next_step
        )
        delivered = send_mail(
            "StudyCircle tutoring session cancelled", message,
            settings.DEFAULT_FROM_EMAIL, [recipient], fail_silently=False,
        )
        if delivered != 1:
            raise RuntimeError("Email backend did not accept the message.")
    except Exception:
        # Mail backend exceptions can contain recipients, credentials or bodies.
        # Do not log exception details; the committed cancellation still succeeds.
        logger.error("Session cancellation email delivery failed (session_id=%s, booking_id=%s).",
                     session_id, booking_id)
