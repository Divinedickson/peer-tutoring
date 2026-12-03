"""Record a first Join click, not proof of presence in the external meeting."""
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from universities.eligibility import require_university_eligibility
from .models import Booking, Course, TutoringSession
from .scheduling import lock_users
from .session_history import tutor_session_history
from .sessions import valid_tutor_sessions


def require_join_window(session, now):
    if session.status != "scheduled" or not session.start_at <= now < session.end_at:
        raise ValidationError("Join is available only from the scheduled start until the session ends.")
    if not valid_tutor_sessions().filter(pk=session.pk).exists():
        raise ValidationError("Meeting access is no longer available. Refresh your history to check the session.")


def join_booking(student, booking_id):
    with transaction.atomic():
        snapshot = Booking.objects.select_related("session").get(pk=booking_id, student=student)
        # Same course -> sorted users -> session -> booking lock order as writes.
        Course.objects.select_for_update().get(pk=snapshot.session.course_id)
        lock_users(student.pk, snapshot.session.tutor_id)
        session = TutoringSession.objects.select_for_update().get(pk=snapshot.session_id)
        booking = Booking.objects.select_for_update().get(pk=booking_id, student=student, session=session)
        if session.course_id != snapshot.session.course_id or session.tutor_id != snapshot.session.tutor_id:
            raise ValidationError("The session changed. Refresh your history and try again.")
        require_university_eligibility(student)
        now = timezone.now()
        require_join_window(session, now)
        if booking.status != "confirmed":
            raise ValidationError("Only a confirmed booking can join a session.")
        if booking.student_join_clicked_at is None:
            booking.student_join_clicked_at = now
            booking.save(update_fields=("student_join_clicked_at", "updated_at"))
        return session.meeting_url, booking.student_join_clicked_at


def join_tutor_session(tutor, session_id):
    with transaction.atomic():
        snapshot = TutoringSession.objects.get(pk=session_id, tutor=tutor)
        Course.objects.select_for_update().get(pk=snapshot.course_id)
        lock_users(tutor.pk)
        session = TutoringSession.objects.select_for_update().get(pk=session_id, tutor=tutor)
        if session.course_id != snapshot.course_id:
            raise ValidationError("The session changed. Refresh your history and try again.")
        now = timezone.now()
        require_join_window(session, now)
        if not tutor_session_history(tutor).filter(pk=session.pk, history_status="scheduled").exists():
            raise ValidationError("This session has expired. Refresh your sessions.")
        if session.tutor_join_clicked_at is None:
            session.tutor_join_clicked_at = now
            session.save(update_fields=("tutor_join_clicked_at", "updated_at"))
        return session.meeting_url, session.tutor_join_clicked_at
