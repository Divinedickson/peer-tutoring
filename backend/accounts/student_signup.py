"""Atomic signup, durable retry receipts, and purpose-bound email ownership."""
import json
import uuid
from urllib.parse import urlencode, urlsplit

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.core.exceptions import ValidationError as DjangoValidationError
from config.verification_email import send_verification_mail as send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework.exceptions import APIException, ValidationError

from universities.models import University, UniversityEmailDomain, UniversityMembership
from .models import StudentSignup
from .student_serializers import StudentRegistrationSerializer

User = get_user_model()
SALT = "accounts.student-signup-verification.v1"
INVALID = "Invalid or expired student email verification token."


class SignupPending(APIException):
    status_code = 503
    default_detail = {"code": "signup_pending", "detail": "Signup was saved but its response is not ready. Wait briefly and retry the same form, or request a new verification link."}


def verification_token(signup):
    return signing.dumps({**signup.identity, "signup": str(signup.pk),
                          "nonce": str(signup.verification_nonce)}, salt=SALT)


def send_student_email(signup):
    origin = settings.FRONTEND_ORIGIN.rstrip("/")
    url = urlsplit(origin)
    if (url.scheme not in (("http", "https") if settings.DEBUG else ("https",))
            or not url.hostname or url.username or url.password or url.path or url.query or url.fragment):
        raise ValueError("Configure a valid frontend origin.")
    link = origin + "/verify-student-email?" + urlencode({"token": verification_token(signup)})
    return send_mail(
        "Verify your StudyCircle student email",
        "Confirm the email used for your StudyCircle account and university membership.\n\n"
        f"{link}\n\nThis link expires after {settings.STUDENT_EMAIL_VERIFICATION_TIMEOUT_SECONDS} seconds.\n"
        "You can use any unexpired verification link for this signup. Once you confirm, all its links stop working.\n"
        "Open it and choose Confirm school email. If you did not request this, ignore this message.\n",
        settings.DEFAULT_FROM_EMAIL, [signup.identity["email"]], fail_silently=False,
    ) == 1


def finish_registration_delivery(signup):
    # The committed receipt reserves this one attempt. Replays NEVER dispatch.
    # A process crash may leave a pending response; explicit resend is recovery.
    try:
        sent = send_student_email(signup)
    except Exception:
        sent = False  # No exception/message/token contents enter logs or responses.
    response = {"id": signup.user_id, "email": signup.identity["email"],
                "student_membership": {"university": signup.identity["university_id"]},
                "verification_email_sent": sent}
    updates = {"response": response}
    if not sent:
        updates["last_sent_at"] = None  # Permit explicit recovery after failure.
    StudentSignup.objects.filter(pk=signup.pk).update(**updates)


def register_student(data, key):
    try:
        key = uuid.UUID(str(key))
    except (ValueError, TypeError, AttributeError):
        raise ValidationError({"non_field_errors": ["Supply a UUID Idempotency-Key header."]}) from None
    digest = salted_hmac("accounts.student-signup-request", json.dumps(data, sort_keys=True, separators=(",", ":")), algorithm="sha256").hexdigest()
    with transaction.atomic():
        # get_or_create uses a savepoint for competing unique-key inserts.
        receipt, created = StudentSignup.objects.get_or_create(key=key, defaults={"request_digest": digest})
        receipt = StudentSignup.objects.select_for_update().get(pk=receipt.pk)
        if not constant_time_compare(receipt.request_digest, digest):
            raise ValidationError({"non_field_errors": ["This Idempotency-Key was used with different registration details."]})
        if not created:
            if receipt.response is None:
                raise SignupPending()
            return receipt.response
        serializer = StudentRegistrationSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        university = University.objects.select_for_update().filter(pk=values["university"], is_active=True).first()
        if university is None:
            raise ValidationError({"university": "Choose an active approved university."})
        domain = UniversityEmailDomain.objects.select_for_update().filter(
            university=university, domain=values["email"].rsplit("@", 1)[-1], is_active=True,
        ).first()
        if domain is None:
            raise ValidationError({"email": "Use an approved email domain of your selected university."})
        if User.objects.filter(email__iexact=values["email"]).exists() or UniversityMembership.objects.filter(university_email__iexact=values["email"]).exists():
            raise ValidationError({"email": "An account or membership with this email already exists."})
        try:
            with transaction.atomic():
                user = User.objects.create_user(email=values["email"], password=values["password"],
                                                first_name=values["first_name"], last_name=values["last_name"], email_verified=False)
                membership = UniversityMembership(user=user, university=university, university_email=user.email,
                    current_student_confirmed=True, age_18_or_older_confirmed=True,
                    eligibility_confirmed_at=timezone.now(), student_year=values["student_year"])
                membership.full_clean()
                membership.save()
        except (IntegrityError, DjangoValidationError):
            raise ValidationError({"email": "This account or university email is unavailable."}) from None
        receipt.user, receipt.membership = user, membership
        receipt.identity = {"user_id": user.pk, "membership_id": membership.pk,
                            "university_id": university.pk, "email": user.email}
        receipt.last_sent_at = timezone.now()
        receipt.save()
        transaction.on_commit(lambda: finish_registration_delivery(receipt))
    receipt.refresh_from_db(fields=["response"])
    if receipt.response is None:
        raise SignupPending()
    return receipt.response


def locked_eligible_signup(signup):
    # Same suffix lock order as existing membership verification:
    # receipt -> membership -> user -> approved domain/university.
    membership = UniversityMembership.objects.select_for_update().filter(pk=signup.membership_id).first()
    user = User.objects.select_for_update().filter(pk=signup.user_id).first()
    if not membership or not user:
        return None
    identity = {"user_id": user.pk, "membership_id": membership.pk,
                "university_id": membership.university_id, "email": User.objects.normalize_email(user.email)}
    if (identity != signup.identity or membership.user_id != user.pk
            or User.objects.normalize_email(membership.university_email) != identity["email"]
            or not user.is_active or user.email_verified or membership.email_verified
            or not membership.current_student_confirmed or not membership.age_18_or_older_confirmed):
        return None
    domain = UniversityEmailDomain.objects.select_related("university").select_for_update().filter(
        university_id=membership.university_id, university__is_active=True, is_active=True,
        domain=identity["email"].rsplit("@", 1)[-1],
    ).first()
    return (user, membership) if domain else None


def verify_student(token):
    try:
        payload = signing.loads(token, salt=SALT, max_age=settings.STUDENT_EMAIL_VERIFICATION_TIMEOUT_SECONDS)
        if (not isinstance(payload, dict) or set(payload) != {"signup", "nonce", "user_id", "membership_id", "university_id", "email"}
                or any(type(payload[key]) is not int or not 0 < payload[key] <= 9223372036854775807 for key in ("user_id", "membership_id", "university_id"))
                or not isinstance(payload["email"], str) or not isinstance(payload["nonce"], str)):
            raise ValueError()
        signup_key = uuid.UUID(payload["signup"])
    except (signing.BadSignature, ValueError, TypeError, AttributeError, UnicodeError):
        raise ValidationError({"token": INVALID}) from None
    with transaction.atomic():
        signup = StudentSignup.objects.select_for_update().filter(pk=signup_key).first()
        if (signup is None or payload != {**signup.identity, "signup": str(signup.pk), "nonce": str(signup.verification_nonce)}):
            raise ValidationError({"token": INVALID})
        eligible = locked_eligible_signup(signup)
        if eligible is None:
            raise ValidationError({"token": INVALID})
        user, membership = eligible
        user.email_verified = True
        user.save(update_fields=["email_verified"])
        membership.email_verified, membership.verified_at = True, timezone.now()
        membership.save(update_fields=["email_verified", "verified_at", "updated_at"])
    return {"email_verified": True, "membership_email_verified": True}


def resend_student(email):
    with transaction.atomic():
        signup = StudentSignup.objects.select_for_update(of=("self",)).filter(user__email=User.objects.normalize_email(email)).first()
        if signup is None or locked_eligible_signup(signup) is None:
            return
        now = timezone.now()
        if signup.last_sent_at and (now - signup.last_sent_at).total_seconds() < settings.STUDENT_RESEND_COOLDOWN_SECONDS:
            return
        # Keep pending links valid regardless of delivery order. Each signed
        # timestamp controls its own expiry; locked verification consumes them all.
        signup.last_sent_at = now
        signup.save(update_fields=["last_sent_at"])
        def deliver():
            try:
                send_student_email(signup)
            except Exception:
                pass  # Same generic public response even if delivery fails.
        transaction.on_commit(deliver)
