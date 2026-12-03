from datetime import datetime, time, timedelta
from functools import partial
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Case, Count, Exists, F, OuterRef, Q, Value, When
from django.db.models.functions import Lower, StrIndex, Substr, Trim
from django.utils import timezone

from universities.eligibility import require_university_eligibility
from universities.models import UniversityEmailDomain
from .emails import safely_send_session_cancellation_email
from .models import Booking, Course, TutorCourseApproval, TutoringSession
from .scheduling import booking_window_filter, has_commitment_conflict, lock_users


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
        require_session_creation_capacity(tutor.pk, session.start_at)
        if has_commitment_conflict(tutor.pk, session.start_at, session.end_at):
            raise ValidationError("Scheduled tutoring and confirmed bookings must have at least 15 minutes between them.")
        session.save()
        return session


def require_session_creation_capacity(tutor_id, start_at):
    # Called inside creation's transaction AFTER locking the tutor row. Use
    # local calendar boundaries (not 24/168 elapsed hours) across DST changes.
    new_york = ZoneInfo("America/New_York")
    day = start_at.astimezone(new_york).date()
    monday = day - timedelta(days=day.weekday())

    def midnight(date):
        return datetime.combine(date, time.min, tzinfo=new_york)

    scheduled = TutoringSession.objects.filter(tutor_id=tutor_id, status="scheduled")
    if scheduled.filter(start_at__gte=midnight(day), start_at__lt=midnight(day + timedelta(days=1))).count() >= 4:
        raise ValidationError("A tutor may schedule at most 4 sessions per calendar day in America/New_York.")
    if scheduled.filter(start_at__gte=midnight(monday), start_at__lt=midnight(monday + timedelta(days=7))).count() >= 12:
        raise ValidationError("A tutor may schedule at most 12 sessions per Monday-Sunday calendar week in America/New_York.")


def valid_tutor_sessions():
    # All tutor/domain/approval checks remain in this query, not Python loops.
    email = Lower(Trim("tutor__university_membership__university_email"))
    approved = TutorCourseApproval.objects.filter(
        user_id=OuterRef("tutor_id"), course_id=OuterRef("course_id"), status="approved",
    )
    domain = UniversityEmailDomain.objects.filter(
        university_id=OuterRef("tutor__university_membership__university_id"), university__is_active=True, is_active=True,
        domain=OuterRef("_membership_domain"),
    )
    return TutoringSession.objects.filter(
        status="scheduled", course__is_active=True,
        tutor__is_active=True, tutor__email_verified=True,
        tutor__university_membership__email_verified=True,
        tutor__university_membership__current_student_confirmed=True,
        tutor__university_membership__age_18_or_older_confirmed=True,
    ).filter(Q(course__university__isnull=True) | Q(
        tutor__university_membership__university_id=F("course__university_id"),
        course__university__is_active=True,
    )).annotate(
        _email_at=StrIndex(email, Value("@")),
        _membership_domain=Substr(email, StrIndex(email, Value("@")) + 1),
    ).filter(_email_at__gt=0).filter(Exists(approved), Exists(domain)).select_related("tutor", "course__university")


def sessions_for_viewer(user):
    """Discovery visibility shared by the session API and assistant."""
    return browsable_sessions().alias(
        viewer_booked=Exists(Booking.objects.filter(
            session_id=OuterRef("pk"), student=user, status="confirmed",
        )),
    ).filter(viewer_booked=False)


def browsable_sessions():
    now = timezone.now()
    capacity = Case(When(session_type=TutoringSession.Type.GROUP, then=Value(4)), default=Value(1))
    return valid_tutor_sessions().filter(booking_window_filter(now)).annotate(
        confirmed_seats=Count("bookings", filter=Q(bookings__status="confirmed")),
    ).filter(Q(confirmed_seats__lt=capacity) | Q(session_type=TutoringSession.Type.GROUP, start_at__gt=now))


def cancel_tutoring_session(tutor, session_id, reason):
    with transaction.atomic():
        snapshot = TutoringSession.objects.get(pk=session_id, tutor=tutor)
        course = Course.objects.select_for_update().get(pk=snapshot.course_id)
        # Booking creation/cancellation also locks this course first. Once held,
        # the confirmed student set cannot change through either write path.
        student_ids = list(Booking.objects.filter(session_id=session_id, status="confirmed")
                           .values_list("student_id", flat=True))
        users = lock_users(tutor.pk, *student_ids)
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
            # Only the first locked transition registers callbacks. Outer rollback
            # discards them; repeated/concurrent cancellation returns above.
            transaction.on_commit(partial(
                safely_send_session_cancellation_email,
                recipient=users[booking.student_id].email,
                booking_id=booking.pk, session_id=session.pk,
                tutor_name=users[tutor.pk].get_full_name().strip() or "Tutor",
                course=str(course), topic=session.topic,
                start_at=session.start_at, end_at=session.end_at,
                reason=session.cancellation_reason,
            ))
        return session
