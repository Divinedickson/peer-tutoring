from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import Booking, Course, TutoringSession
from .scheduling import lock_users


def attendance_window_open(booking, now):
    """Keep legacy post-session confirmation; recorded joins also unlock it early."""
    return now >= booking.session.end_at or (
        booking.student_join_clicked_at is not None
        and booking.session.tutor_join_clicked_at is not None
    )


def confirm_attendance(user, booking_id):
    with transaction.atomic():
        participants = Q(student_id=user.pk) | Q(session__tutor_id=user.pk)
        snapshot = Booking.objects.select_related("session").filter(participants).get(pk=booking_id)
        course = Course.objects.select_for_update().get(pk=snapshot.session.course_id)
        lock_users(snapshot.student_id, snapshot.session.tutor_id)
        session = TutoringSession.objects.select_for_update().get(pk=snapshot.session_id)
        booking = Booking.objects.select_for_update().get(pk=booking_id, session=session)
        if (session.course_id != course.pk or session.tutor_id != snapshot.session.tutor_id
                or booking.student_id != snapshot.student_id):
            raise ValidationError("The booking changed. Refresh your history and try again.")
        if user.pk not in (booking.student_id, session.tutor_id):
            raise Booking.DoesNotExist
        now = timezone.now()
        if booking.status != "confirmed" or session.status == "cancelled":
            raise ValidationError("Attendance cannot be confirmed for a cancelled booking or session.")
        booking.session = session
        if not attendance_window_open(booking, now):
            raise ValidationError("Attendance becomes available after both participants click Join meeting or after the session ends.")
        field = "student_attendance_confirmed_at" if user.pk == booking.student_id else "tutor_attendance_confirmed_at"
        if getattr(booking, field) is None:
            setattr(booking, field, now)
            booking.save(update_fields=(field, "updated_at"))
        booking.session = session
        return booking
