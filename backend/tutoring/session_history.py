"""Read-only tutor history, including expiration reconstructed from booking audit times.

Expiration is a history label, not a mutation of the scheduling status. Existing
booking windows, commitment checks and creation limits continue to use the stored
status. Keep booking audit records/timestamps to preserve this historical view.
"""

from datetime import timedelta

from django.db.models import Case, CharField, DateTimeField, Exists, ExpressionWrapper, F, OuterRef, Q, Value, When
from django.utils import timezone

from .models import Booking, TutoringSession


def tutor_session_history(tutor):
    now = timezone.now()
    # Both session types expire at start + 10 minutes, independently of their
    # different booking windows. A cancellation exactly at cutoff frees its seat.
    occupied_at_cutoff = Booking.objects.filter(
        session_id=OuterRef("pk"), created_at__lte=OuterRef("expiration_cutoff"),
    ).filter(
        Q(status=Booking.Status.CONFIRMED)
        | Q(status=Booking.Status.CANCELLED, cancelled_at__gt=OuterRef("expiration_cutoff"))
        # A legacy cancelled row without an audit time cannot prove the session
        # was empty at cutoff. Conservatively preserve scheduled in that case.
        | Q(status=Booking.Status.CANCELLED, cancelled_at__isnull=True)
    )
    return TutoringSession.objects.filter(tutor=tutor).select_related(
        "tutor", "course__university",
    ).annotate(
        expiration_cutoff=ExpressionWrapper(F("start_at") + timedelta(minutes=10), output_field=DateTimeField()),
        occupied_at_cutoff=Exists(occupied_at_cutoff),
    ).annotate(
        history_status=Case(
            When(status=TutoringSession.Status.SCHEDULED, expiration_cutoff__lte=now,
                 occupied_at_cutoff=False, then=Value("expired")),
            default=F("status"), output_field=CharField(),
        ),
    ).order_by("-start_at", "-pk")
