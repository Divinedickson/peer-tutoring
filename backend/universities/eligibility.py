"""Current database-backed eligibility for tutoring and other university features."""

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError

from .models import UniversityEmailDomain, UniversityMembership


def require_university_eligibility(user, *, university_id=None, lock=False):
    """Return eligible membership or raise ValidationError. Lock only inside atomic()."""
    memberships = UniversityMembership.objects
    users = get_user_model().objects
    domains = UniversityEmailDomain.objects.select_related("university")
    if lock:
        memberships = memberships.select_for_update()
        users = users.select_for_update()
        domains = domains.select_for_update()
    membership = memberships.filter(user_id=user.pk).first()
    current_user = users.filter(pk=user.pk).first()
    if (current_user is None or not current_user.is_active or not current_user.email_verified
            or membership is None or not membership.email_verified
            or not membership.current_student_confirmed or not membership.age_18_or_older_confirmed
            or (university_id is not None and membership.university_id != university_id)):
        raise ValidationError("Current verified university eligibility is required.")
    email = get_user_model().objects.normalize_email(membership.university_email)
    if "@" not in email or not domains.filter(
        university_id=membership.university_id, university__is_active=True,
        domain=email.rsplit("@", 1)[1], is_active=True,
    ).first():
        raise ValidationError("Current verified university eligibility is required.")
    return membership
