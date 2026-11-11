"""Shared course-before-users locking and commitment conflicts for both writes."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db.models import Q

from .models import Booking, TutoringSession


GROUP_BOOKING_GRACE = timedelta(minutes=10)


def booking_is_open(session, now):
    grace = GROUP_BOOKING_GRACE if session.session_type == TutoringSession.Type.GROUP else timedelta()
    return now < session.start_at + grace


def booking_window_filter(now):
    # The same strict cutoff as booking_is_open(), expressed for SQL browsing.
    return Q(start_at__gt=now) | Q(
        session_type=TutoringSession.Type.GROUP, start_at__gt=now - GROUP_BOOKING_GRACE,
    )


def lock_users(*user_ids):
    # Call inside atomic(), after locking the write's single course. ORDER BY
    # ensures competing writers acquire shared user locks in the same ID order.
    ids = sorted(set(user_ids))
    users = {user.pk: user for user in get_user_model().objects.filter(
        pk__in=ids,
    ).order_by("pk").select_for_update()}
    if len(users) != len(ids):
        raise ValidationError("A required account is no longer available.")
    return users


def has_commitment_conflict(user_id, start_at, end_at):
    gap = timedelta(minutes=15)
    if TutoringSession.objects.filter(
        tutor_id=user_id, status="scheduled",
        start_at__lt=end_at + gap, end_at__gt=start_at - gap,
    ).exists():
        return True
    return Booking.objects.filter(
        student_id=user_id, status="confirmed", session__status="scheduled",
        session__start_at__lt=end_at + gap, session__end_at__gt=start_at - gap,
    ).exists()
