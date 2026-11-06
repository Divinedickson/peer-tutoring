"""Purpose-separated, timestamped university-email ownership tokens."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing

from .models import UniversityEmailDomain, UniversityMembership

UNIVERSITY_VERIFICATION_SALT = "universities.membership-email-verification"
INVALID_TOKEN_MESSAGE = "Invalid or expired university email verification token."


class InvalidUniversityVerificationToken(ValueError):
    def __init__(self):
        super().__init__(INVALID_TOKEN_MESSAGE)


def eligible_membership(membership, user, *, lock=False):
    if (membership is None or membership.user_id != user.pk or membership.email_verified
            or not membership.current_student_confirmed or not membership.age_18_or_older_confirmed):
        return False
    users = get_user_model().objects
    domains = UniversityEmailDomain.objects.select_related("university")
    if lock:
        users = users.select_for_update()
        domains = domains.select_for_update()
    current_user = users.filter(pk=user.pk).first()
    if current_user is None or not current_user.is_active or not current_user.email_verified:
        return False
    email = get_user_model().objects.normalize_email(membership.university_email)
    if "@" not in email:
        return False
    # Evaluate a row query (not exists()) so lock=True locks the approved domain
    # and joined university as well as the user during verification.
    domain = domains.filter(
        university_id=membership.university_id, university__is_active=True,
        domain=email.rsplit("@", 1)[1], is_active=True,
    ).first()
    return domain is not None


def generate_university_verification_token(membership):
    if membership.pk is None:
        raise ValueError("A saved membership is required.")
    return signing.dumps({
        "membership_id": membership.pk,
        "user_id": membership.user_id,
        "university_id": membership.university_id,
        "email": get_user_model().objects.normalize_email(membership.university_email),
    }, salt=UNIVERSITY_VERIFICATION_SALT)


def validate_university_verification_token(token, user, *, lock=False):
    if not isinstance(token, str) or not token:
        raise InvalidUniversityVerificationToken()
    try:
        payload = signing.loads(token, salt=UNIVERSITY_VERIFICATION_SALT,
                                max_age=settings.UNIVERSITY_EMAIL_VERIFICATION_TIMEOUT_SECONDS)
    except (signing.BadSignature, ValueError, TypeError, UnicodeError):
        raise InvalidUniversityVerificationToken() from None
    if (not isinstance(payload, dict)
            or set(payload) != {"membership_id", "user_id", "university_id", "email"}
            or any(type(payload[key]) is not int or not 0 < payload[key] <= 9223372036854775807
                   for key in ("membership_id", "user_id", "university_id"))
            or not isinstance(payload["email"], str) or not payload["email"]
            or payload["user_id"] != user.pk):
        raise InvalidUniversityVerificationToken()
    memberships = UniversityMembership.objects
    if lock:
        memberships = memberships.select_for_update()
    membership = memberships.filter(pk=payload["membership_id"], user_id=user.pk).first()
    if (membership is None or membership.university_id != payload["university_id"]
            or get_user_model().objects.normalize_email(membership.university_email) != payload["email"]
            or not eligible_membership(membership, user, lock=lock)):
        raise InvalidUniversityVerificationToken()
    return membership
