from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Exists, F, OuterRef, Value
from django.db.models.functions import Lower, StrIndex, Substr, Trim
from django.utils import timezone

from universities.eligibility import require_university_eligibility
from universities.models import UniversityEmailDomain
from .models import Booking, Course, TutorCourseApproval, TutoringSession
from .scheduling import has_commitment_conflict, lock_users


def create_tutoring_session(user, **data):
    with transaction.atomic():
        # Keep the existing course-before-user order used by application/admin
        # writes, avoiding a course-FK/user-lock deadlock with those paths.
        course = Course.objects.select_for_update().get(pk=data.pop("course").pk)
        tutor = lock_users(user.pk)[user.pk]
        # The tutor row is locked BEFORE rechecking any eligibility, approval,
        # or schedule rule. It serializes creates even across different courses
        # and when there are no existing session rows to lock.
        require_university_eligibility(tutor, university_id=course.university_id)
        if not course.is_active or not TutorCourseApproval.objects.filter(
            user=tutor, course=course, status=TutorCourseApproval.Status.APPROVED,
        ).exists():
            raise ValidationError("An active course and current approval for that exact course are required.")
        session = TutoringSession(tutor=tutor, course=course, status=TutoringSession.Status.SCHEDULED, **data)
        session.full_clean()
        if session.start_at <= timezone.now():
            raise ValidationError("The session must start in the future.")
        if has_commitment_conflict(tutor.pk, session.start_at, session.end_at):
            raise ValidationError("Scheduled tutoring and confirmed bookings must have at least 15 minutes between them.")
        session.save()
        return session


def valid_tutor_sessions():
    # All tutor/domain/approval checks remain in this query, not Python loops.
    email = Lower(Trim("tutor__university_membership__university_email"))
    approved = TutorCourseApproval.objects.filter(
        user_id=OuterRef("tutor_id"), course_id=OuterRef("course_id"), status="approved",
    )
    domain = UniversityEmailDomain.objects.filter(
        university_id=OuterRef("course__university_id"), is_active=True,
        domain=OuterRef("_membership_domain"),
    )
    return TutoringSession.objects.filter(
        status="scheduled", course__is_active=True,
        course__university__is_active=True, tutor__is_active=True, tutor__email_verified=True,
        tutor__university_membership__email_verified=True,
        tutor__university_membership__current_student_confirmed=True,
        tutor__university_membership__age_18_or_older_confirmed=True,
        tutor__university_membership__university_id=F("course__university_id"),
    ).annotate(
        _email_at=StrIndex(email, Value("@")),
        _membership_domain=Substr(email, StrIndex(email, Value("@")) + 1),
    ).filter(_email_at__gt=0).filter(Exists(approved), Exists(domain)).select_related("tutor", "course__university")


def browsable_sessions():
    filled = Booking.objects.filter(session_id=OuterRef("pk"), status="confirmed")
    return valid_tutor_sessions().filter(start_at__gt=timezone.now()).filter(~Exists(filled))


def cancel_tutoring_session(tutor, session_id, reason):
    with transaction.atomic():
        snapshot = TutoringSession.objects.get(pk=session_id, tutor=tutor)
        course = Course.objects.select_for_update().get(pk=snapshot.course_id)
        # Booking creation/cancellation also locks this course first. Once held,
        # the confirmed student set cannot change through either write path.
        student_ids = list(Booking.objects.filter(session_id=session_id, status="confirmed")
                           .values_list("student_id", flat=True))
        lock_users(tutor.pk, *student_ids)
        session = TutoringSession.objects.select_for_update().get(pk=session_id, tutor=tutor)
        if session.course_id != course.pk:
            raise ValidationError("The session changed. Please try again.")
        if session.status == TutoringSession.Status.CANCELLED:
            return session
        # Validate only the initial transition; retries remain idempotent even
        # after the original start time and do not require another reason.
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationError({"reason": "A nonblank cancellation reason is required."})
        now = timezone.now()
        if session.start_at <= now:
            raise ValidationError("Sessions can only be cancelled before their scheduled start.")
        session.status = TutoringSession.Status.CANCELLED
        session.cancellation_reason = reason.strip()
        session.cancelled_at = now
        session.save(update_fields=("status", "cancellation_reason", "cancelled_at", "updated_at"))
        # Preserve every earlier cancelled record and its audit timestamps.
        bookings = Booking.objects.select_for_update().filter(session=session, status="confirmed").order_by("pk")
        for booking in bookings:
            booking.status = Booking.Status.CANCELLED
            booking.cancelled_at = now
            booking.save(update_fields=("status", "cancelled_at", "updated_at"))
        return session
