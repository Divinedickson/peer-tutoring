from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Exists, F, OuterRef, Value
from django.db.models.functions import Lower, StrIndex, Substr, Trim
from django.utils import timezone

from universities.eligibility import require_university_eligibility
from universities.models import UniversityEmailDomain
from .models import Course, TutorCourseApproval, TutoringSession


def create_tutoring_session(user, **data):
    with transaction.atomic():
        # Keep the existing course-before-user order used by application/admin
        # writes, avoiding a course-FK/user-lock deadlock with those paths.
        course = Course.objects.select_for_update().get(pk=data.pop("course").pk)
        tutor = get_user_model().objects.select_for_update().filter(pk=user.pk).first()
        if tutor is None:
            raise ValidationError("The tutor account is no longer available.")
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
        gap = timedelta(minutes=15)
        if TutoringSession.objects.filter(
            tutor=tutor, status=TutoringSession.Status.SCHEDULED,
            start_at__lt=session.end_at + gap, end_at__gt=session.start_at - gap,
        ).exists():
            raise ValidationError("Scheduled tutor sessions must have at least 15 minutes between them.")
        session.save()
        return session


def browsable_sessions():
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
        start_at__gt=timezone.now(), status="scheduled", course__is_active=True,
        course__university__is_active=True, tutor__is_active=True, tutor__email_verified=True,
        tutor__university_membership__email_verified=True,
        tutor__university_membership__current_student_confirmed=True,
        tutor__university_membership__age_18_or_older_confirmed=True,
        tutor__university_membership__university_id=F("course__university_id"),
    ).annotate(
        _email_at=StrIndex(email, Value("@")),
        _membership_domain=Substr(email, StrIndex(email, Value("@")) + 1),
    ).filter(_email_at__gt=0).filter(Exists(approved), Exists(domain)).select_related("tutor", "course__university")
