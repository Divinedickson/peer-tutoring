from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from universities.eligibility import require_university_eligibility
from .models import Booking, Course, TutorCourseApproval, TutoringSession
from .scheduling import has_commitment_conflict, lock_users


def create_booking(student, session_id):
    with transaction.atomic():
        snapshot = TutoringSession.objects.only("course_id", "tutor_id").get(pk=session_id)
        # Same order as session creation/application/admin: single course first,
        # then every relevant user in ascending ID order. Never lock users first
        # and acquire a course later, or order users by student/tutor roles.
        course = Course.objects.select_for_update().get(pk=snapshot.course_id)
        users = lock_users(student.pk, snapshot.tutor_id)
        session = TutoringSession.objects.select_for_update().get(pk=session_id)
        if session.course_id != course.pk or session.tutor_id != snapshot.tutor_id:
            raise ValidationError("The session changed. Please try again.")
        student = users[student.pk]
        tutor = users[session.tutor_id]
        if student.pk == tutor.pk:
            raise ValidationError("You cannot book your own tutoring session.")
        require_university_eligibility(student)
        require_university_eligibility(tutor, university_id=course.university_id)
        if (session.status != "scheduled" or session.start_at <= timezone.now() or not course.is_active
                or not TutorCourseApproval.objects.filter(user=tutor, course=course, status="approved").exists()):
            raise ValidationError("The session is not currently available.")
        confirmed = Booking.objects.filter(session=session, status="confirmed")
        # The session lock is held until commit. Recount after waiting so only
        # one request can claim the final seat, for either session type.
        if confirmed.count() >= session.capacity:
            raise ValidationError("The session is already filled.")
        if confirmed.filter(student=student).exists():
            raise ValidationError("You already have a confirmed booking for this session.")
        if has_commitment_conflict(student.pk, session.start_at, session.end_at):
            raise ValidationError("Your commitments must have at least 15 minutes between them.")
        booking = Booking(student=student, session=session, status=Booking.Status.CONFIRMED)
        booking.full_clean()
        try:
            with transaction.atomic():
                booking.save()
        except IntegrityError:
            raise ValidationError("The session is no longer available for booking.") from None
        return booking


def cancel_booking(student, booking_id):
    with transaction.atomic():
        # Scope the initial lookup and the locked lookup to the authenticated
        # owner. Missing and other students' IDs both raise DoesNotExist.
        snapshot = Booking.objects.select_related("session").get(pk=booking_id, student=student)
        course = Course.objects.select_for_update().get(pk=snapshot.session.course_id)
        lock_users(student.pk, snapshot.session.tutor_id)
        session = TutoringSession.objects.select_for_update().get(pk=snapshot.session_id)
        if session.course_id != course.pk or session.tutor_id != snapshot.session.tutor_id:
            raise ValidationError("The session changed. Please try again.")
        booking = Booking.objects.select_for_update().get(pk=booking_id, student=student, session=session)
        # No university eligibility, approval, or time-cutoff check: owners must
        # still be able to release their place. Repeats perform no write at all.
        if booking.status != Booking.Status.CANCELLED:
            booking.status = Booking.Status.CANCELLED
            booking.cancelled_at = timezone.now()
            booking.save(update_fields=("status", "cancelled_at", "updated_at"))
        return booking
