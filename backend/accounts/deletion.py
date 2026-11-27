"""Permanent, single-account deletion; ordinary model policies stay intact."""
import hashlib
import json
from functools import partial
from django.utils import timezone
from tutoring.emails import safely_send_session_cancellation_email

from django.contrib.admin.utils import NestedObjects
from django.core import signing
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.db.models import Q
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken

from tutoring.models import Booking, Course, TutorCourseApproval, TutoringSession
from universities.models import UniversityMembership
from .models import StudentSignup, User

SALT = "accounts.admin-permanent-deletion.v1"
CONFIRMATION_MAX_AGE = 900


class DeletionChanged(Exception):
    pass


def require_superuser(actor):
    if not (actor.is_active and actor.is_staff and actor.is_superuser):
        raise PermissionDenied


def affected_bookings(user_id):
    return Booking.objects.filter(Q(student_id=user_id) | Q(session__tutor_id=user_id))


class AccountCollector(NestedObjects):
    """Preview the final cascade after the explicitly listed bookings are removed.

    Only this preview discounts Booking.session PROTECT for those exact rows.
    Actual deletion still uses the ordinary ORM, bookings first, in a transaction.
    Any other protected dependency remains a blocker.
    """

    def __init__(self, booking_ids, **kwargs):
        super().__init__(**kwargs)
        self.booking_ids = booking_ids

    def related_objects(self, related_model, related_fields, objs):
        queryset = super().related_objects(related_model, related_fields, objs)
        if related_model is Booking and all(field.name == "session" for field in related_fields):
            return queryset.exclude(pk__in=self.booking_ids)
        return queryset


def record_label(obj):
    # Do not render password hashes, token strings, signup JSON or meeting URLs.
    if isinstance(obj, Booking):
        return (f"Booking #{obj.pk}: student #{obj.student_id}, session #{obj.session_id}, "
                f"{obj.status}; student attendance: {bool(obj.student_attendance_confirmed_at)}, "
                f"tutor attendance: {bool(obj.tutor_attendance_confirmed_at)}, "
                f"rating: {obj.rating if obj.rating is not None else 'none'}")
    if isinstance(obj, (User, TutoringSession, TutorCourseApproval, UniversityMembership)):
        return f"{obj._meta.verbose_name} #{obj.pk}: {obj}"
    return f"{obj._meta.verbose_name} #{obj.pk}"


def deletion_plan(user):
    bookings = list(affected_bookings(user.pk).order_by("pk"))
    tokens = list(OutstandingToken.objects.filter(user=user).order_by("pk"))
    collector = AccountCollector([booking.pk for booking in bookings], using=user._state.db)
    collector.collect(bookings)
    collector.collect(tokens)
    collector.collect([user])
    reviews = list(TutorCourseApproval.objects.filter(reviewed_by=user).exclude(user=user).order_by("pk"))
    # Bind confirmation to the exact records and visible booking/history state.
    rows = sorted((obj._meta.label_lower, str(obj.pk), record_label(obj))
                  for objects in collector.data.values() for obj in objects)
    cleared = [(review.pk, review.user_id, review.course_id, review.reviewed_by_id) for review in reviews]
    digest = hashlib.sha256(json.dumps([rows, cleared], sort_keys=True).encode()).hexdigest()
    return {
        "digest": digest,
        "bookings": bookings,
        "tokens": tokens,
        "deleted_objects": collector.nested(record_label),
        "model_count": [(model._meta.verbose_name_plural, len(objects))
                        for model, objects in collector.data.items()],
        "protected": [record_label(obj) for obj in collector.protected],
        "cleared_reviews": [record_label(review) for review in reviews],
    }


def confirmation_value(actor, user, plan):
    return signing.dumps({"actor": actor.pk, "user": user.pk, "digest": plan["digest"]}, salt=SALT)


def course_ids(user_id):
    return set(TutoringSession.objects.filter(tutor_id=user_id).values_list("course_id", flat=True)) | set(
        affected_bookings(user_id).values_list("session__course_id", flat=True)
    ) | set(TutorCourseApproval.objects.filter(
        Q(user_id=user_id) | Q(reviewed_by_id=user_id)
    ).values_list("course_id", flat=True))


def delete_account(actor, user_id, confirmation, log_deletion):
    require_superuser(actor)
    try:
        approved = signing.loads(confirmation, salt=SALT, max_age=CONFIRMATION_MAX_AGE)
    except (signing.BadSignature, TypeError, ValueError):
        raise DeletionChanged("Open the confirmation page again before deleting this account.") from None
    if not isinstance(approved, dict) or approved.get("actor") != actor.pk or approved.get("user") != user_id:
        raise DeletionChanged("This confirmation does not belong to this account and administrator.")

    def validate(user, plan):
        if approved.get("digest") != plan["digest"]:
            raise DeletionChanged("Related records changed. Review the updated list before confirming again.")
    return _delete_account(user_id, validate, log_deletion)


def delete_own_account(user_id, password):
    # Identity comes only from authenticated request.user, never request JSON.
    def validate(user, plan):
        if not user.check_password(password):
            from rest_framework.exceptions import ValidationError
            raise ValidationError({"password": ["Your current password is incorrect."]})
    return _delete_account(user_id, validate, lambda user: None, notify_students=True)


def _delete_account(user_id, validate, log_deletion, *, notify_students=False):
    with transaction.atomic():
        # Preserve course-before-user ordering from booking/session writes.
        # Receipt/application/membership locks precede users, as in their
        # verification/admin paths. Tokens precede users, as in JWT refresh.
        courses = course_ids(user_id)
        list(Course.objects.filter(pk__in=courses).order_by("pk").select_for_update())
        list(StudentSignup.objects.filter(Q(user_id=user_id) | Q(membership__user_id=user_id))
             .order_by("pk").select_for_update(of=("self",)))
        list(TutorCourseApproval.objects.filter(Q(user_id=user_id) | Q(reviewed_by_id=user_id))
             .order_by("pk").select_for_update())
        list(UniversityMembership.objects.filter(user_id=user_id).order_by("pk").select_for_update())
        list(OutstandingToken.objects.filter(user_id=user_id).order_by("pk").select_for_update())
        related_users = {user_id}
        for student_id, tutor_id in affected_bookings(user_id).values_list("student_id", "session__tutor_id"):
            related_users.update((student_id, tutor_id))
        users = {user.pk: user for user in User.objects.filter(pk__in=related_users).order_by("pk").select_for_update()}
        if user_id not in users:
            raise User.DoesNotExist
        user = users[user_id]
        if course_ids(user_id) != courses:
            raise DeletionChanged("Related records changed. Review the updated list before confirming again.")
        session_ids = set(TutoringSession.objects.filter(tutor_id=user_id).values_list("pk", flat=True)) | set(
            affected_bookings(user_id).values_list("session_id", flat=True))
        list(TutoringSession.objects.filter(pk__in=session_ids).order_by("pk").select_for_update())
        list(affected_bookings(user_id).order_by("pk").select_for_update(of=("self",)))
        plan = deletion_plan(user)
        if plan["protected"]:
            raise DeletionChanged("Related records changed or are protected. Review the updated list before confirming again.")

        validate(user, plan)
        if notify_students:
            now = timezone.now()
            upcoming = TutoringSession.objects.filter(tutor=user, status="scheduled", start_at__gt=now)
            notices = list(Booking.objects.filter(session__in=upcoming, status="confirmed")
                           .exclude(student=user).select_related("student", "session__course"))
            reason = "The tutor has deleted their StudyCircle account."
            for booking in notices:
                session = booking.session
                transaction.on_commit(partial(safely_send_session_cancellation_email,
                    recipient=booking.student.email, booking_id=booking.pk, session_id=session.pk,
                    tutor_name=user.get_full_name().strip() or "Tutor", course=str(session.course),
                    topic=session.topic, start_at=session.start_at, end_at=session.end_at,
                    reason=reason, booking_removed=True))
            Booking.objects.filter(session__in=upcoming, status="confirmed").update(status="cancelled", cancelled_at=now, updated_at=now)
            upcoming.update(status="cancelled", cancellation_reason=reason, cancelled_at=now, updated_at=now)

        display, original_id = str(user), user.pk
        # Audit logging is inside the same transaction and rolls back on failure.
        log_deletion(user)
        Booking.objects.filter(pk__in=[booking.pk for booking in plan["bookings"]]).delete()
        OutstandingToken.objects.filter(pk__in=[token.pk for token in plan["tokens"]]).delete()
        # Ordinary cascade removes owned sessions, applications, memberships,
        # signup receipts and account joins; reviewer-only references SET_NULL.
        user.delete()
        return display, original_id
