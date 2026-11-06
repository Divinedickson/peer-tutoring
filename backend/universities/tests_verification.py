from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail, signing
from django.core.cache import cache
from django.db import close_old_connections
from django.test import TransactionTestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from accounts.tokens import (
    InvalidEmailVerificationToken, generate_email_verification_token,
    validate_email_verification_token,
)
from .models import University, UniversityEmailDomain, UniversityMembership
from .tokens import (
    INVALID_TOKEN_MESSAGE, UNIVERSITY_VERIFICATION_SALT,
    generate_university_verification_token, validate_university_verification_token,
)

User = get_user_model()


def create_fixture():
    user = User.objects.create_user("login@example.com", email_verified=True)
    university = University.objects.create(name="Example University")
    domain = UniversityEmailDomain.objects.create(university=university, domain="students.example.edu")
    membership = UniversityMembership.objects.create(
        user=user, university=university, university_email="member@students.example.edu",
        current_student_confirmed=True, age_18_or_older_confirmed=True,
        eligibility_confirmed_at=timezone.now(),
    )
    return user, university, domain, membership


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class UniversityVerificationTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user, self.university, self.domain, self.membership = create_fixture()
        self.other = User.objects.create_user("other@example.com", email_verified=True)
        self.client = APIClient(enforce_csrf_checks=True)
        self.authenticate(self.user)
        self.send_url = reverse("universities:send-verification")
        self.verify_url = reverse("universities:verify-email")

    def tearDown(self):
        cache.clear()

    def authenticate(self, user):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))

    def send(self, data=None):
        return self.client.post(self.send_url, data or {}, format="json")

    def verify(self, token):
        return self.client.post(self.verify_url, {"token": token}, format="json")

    def assert_invalid(self, token):
        cache.clear()
        response = self.verify(token)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data, {"detail": INVALID_TOKEN_MESSAGE})
        self.membership.refresh_from_db()
        self.assertFalse(self.membership.email_verified)
        self.assertIsNone(self.membership.verified_at)

    def test_send_uses_saved_university_email_not_body_or_login_and_never_returns_token(self):
        response = self.send({"email": "ignored@example.net", "user": self.other.pk})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {"detail": "University verification email sent."})
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [self.membership.university_email])
        self.assertNotIn(self.user.email, message.to)
        self.assertIn(str(settings.UNIVERSITY_EMAIL_VERIFICATION_TIMEOUT_SECONDS), message.body)
        self.assertIn("POST /api/universities/membership/verify-email/", message.body)
        token = next(line.removeprefix("Token: ") for line in message.body.splitlines()
                     if line.startswith("Token: "))
        result = validate_university_verification_token(token, self.user)
        self.assertEqual(result.pk, self.membership.pk)
        self.assertFalse(result.email_verified)

    def test_payload_contains_only_bound_identifiers_and_normalized_email(self):
        token = generate_university_verification_token(self.membership)
        payload = signing.loads(token, salt=UNIVERSITY_VERIFICATION_SALT)
        self.assertEqual(set(payload), {"membership_id", "user_id", "university_id", "email"})
        self.assertEqual(payload["membership_id"], self.membership.pk)
        self.assertEqual(payload["user_id"], self.user.pk)
        self.assertEqual(payload["university_id"], self.university.pk)
        self.assertEqual(payload["email"], self.membership.university_email)

    def test_missing_or_invalid_authentication_is_rejected_on_both_endpoints(self):
        for authorization in (None, "Bearer invalid"):
            self.client.credentials(**({} if authorization is None else {"HTTP_AUTHORIZATION": authorization}))
            self.assertEqual(self.send().status_code, 401)
            self.assertEqual(self.verify("invalid").status_code, 401)
        self.assertEqual(len(mail.outbox), 0)

    def test_send_missing_or_already_verified_membership_is_rejected(self):
        self.authenticate(self.other)
        self.assertEqual(self.send().status_code, 400)
        self.authenticate(self.user)
        UniversityMembership.objects.filter(pk=self.membership.pk).update(email_verified=True)
        self.assertEqual(self.send().status_code, 400)
        self.assertEqual(len(mail.outbox), 0)

    def test_send_rejects_inactive_university_domain_and_false_confirmations(self):
        for model, pk, field in (
            (University, self.university.pk, "is_active"),
            (UniversityEmailDomain, self.domain.pk, "is_active"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
        ):
            cache.clear()
            model.objects.filter(pk=pk).update(**{field: False})
            self.assertEqual(self.send().status_code, 400)
            model.objects.filter(pk=pk).update(**{field: True})
        self.assertEqual(len(mail.outbox), 0)

    def test_send_rejects_unapproved_domain(self):
        UniversityMembership.objects.filter(pk=self.membership.pk).update(
            university_email="member@sub.students.example.edu")
        self.assertEqual(self.send().status_code, 400)
        self.assertEqual(len(mail.outbox), 0)

    def test_success_sets_only_membership_verification_and_server_timestamps(self):
        token = generate_university_verification_token(self.membership)
        before_user = User.objects.values().get(pk=self.user.pk)
        before_membership = UniversityMembership.objects.values().get(pk=self.membership.pk)
        before = timezone.now()
        response = self.verify(token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {"detail": "University email verified successfully."})
        after = UniversityMembership.objects.values().get(pk=self.membership.pk)
        self.assertTrue(after["email_verified"])
        self.assertGreaterEqual(after["verified_at"], before)
        self.assertLessEqual(after["verified_at"], timezone.now())
        for field in set(after) - {"email_verified", "verified_at", "updated_at"}:
            self.assertEqual(after[field], before_membership[field])
        self.assertEqual(User.objects.values().get(pk=self.user.pk), before_user)
        self.assertEqual(len(mail.outbox), 0)

    def test_expiration_boundary_without_sleeping(self):
        started = 1800000000
        with patch("django.core.signing.time.time", return_value=started):
            token = generate_university_verification_token(self.membership)
        timeout = settings.UNIVERSITY_EMAIL_VERIFICATION_TIMEOUT_SECONDS
        with patch("django.core.signing.time.time", return_value=started + timeout):
            self.assertEqual(validate_university_verification_token(token, self.user).pk, self.membership.pk)
        with patch("django.core.signing.time.time", return_value=started + timeout + 1):
            self.assert_invalid(token)

    def test_missing_blank_malformed_and_whitespace_tokens_share_one_error(self):
        for body in ({}, {"token": ""}, {"token": " \t "}, {"token": None},
                     {"token": []}, {"token": "malformed"}):
            response = self.client.post(self.verify_url, body, format="json")
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.data, {"detail": INVALID_TOKEN_MESSAGE})
        token = generate_university_verification_token(self.membership)
        self.assert_invalid(" " + token)
        self.assert_invalid(token + " ")

    def test_tampered_token_is_rejected(self):
        self.assert_invalid(generate_university_verification_token(self.membership) + "tampered")

    def test_malformed_signed_payloads_are_rejected(self):
        valid = {"membership_id": self.membership.pk, "user_id": self.user.pk,
                 "university_id": self.university.pk, "email": self.membership.university_email}
        payloads = [[], {}, {**valid, "extra": 1}, {**valid, "email": []}, {**valid, "email": ""}]
        for field in ("membership_id", "user_id", "university_id"):
            payloads.extend({**valid, field: value} for value in (True, "1", 0, -1, 2**64, None))
        for payload in payloads:
            self.assert_invalid(signing.dumps(payload, salt=UNIVERSITY_VERIFICATION_SALT))

    def test_token_cannot_be_used_by_another_authenticated_user(self):
        token = generate_university_verification_token(self.membership)
        self.authenticate(self.other)
        self.assert_invalid(token)

    def test_changed_email_university_owner_or_missing_membership_rejects_token(self):
        token = generate_university_verification_token(self.membership)
        other_university = University.objects.create(name="Other University")
        for field, new, old in (
            ("university_email", "changed@students.example.edu", self.membership.university_email),
            ("university_id", other_university.pk, self.university.pk),
            ("user_id", self.other.pk, self.user.pk),
        ):
            UniversityMembership.objects.filter(pk=self.membership.pk).update(**{field: new})
            self.assert_invalid(token)
            UniversityMembership.objects.filter(pk=self.membership.pk).update(**{field: old})
        self.membership.delete()
        response = self.verify(token)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data, {"detail": INVALID_TOKEN_MESSAGE})

    def test_verify_rechecks_university_domain_and_both_confirmations(self):
        token = generate_university_verification_token(self.membership)
        for model, pk, field in (
            (University, self.university.pk, "is_active"),
            (UniversityEmailDomain, self.domain.pk, "is_active"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            self.assert_invalid(token)
            model.objects.filter(pk=pk).update(**{field: True})
        self.domain.delete()
        self.assert_invalid(token)

    def test_jwt_auth_rejects_inactive_or_login_unverified_user_for_both_actions(self):
        token = generate_university_verification_token(self.membership)
        for field in ("is_active", "email_verified"):
            User.objects.filter(pk=self.user.pk).update(**{field: False})
            self.assertEqual(self.send().status_code, 401)
            self.assertEqual(self.verify(token).status_code, 401)
            User.objects.filter(pk=self.user.pk).update(**{field: True})

    def test_cross_purpose_tokens_are_rejected_in_both_directions(self):
        unverified = User.objects.create_user("unverified@example.com")
        self.assert_invalid(generate_email_verification_token(unverified))
        token = generate_university_verification_token(self.membership)
        with self.assertRaises(InvalidEmailVerificationToken):
            validate_email_verification_token(token)
        response = self.client.post(reverse("accounts:verify-email"), {"token": token}, format="json")
        self.assertEqual(response.status_code, 400)
        unverified.refresh_from_db()
        self.assertFalse(unverified.email_verified)

    def test_reuse_and_resending_after_verification_are_rejected(self):
        token = generate_university_verification_token(self.membership)
        self.assertEqual(self.verify(token).status_code, 200)
        self.membership.refresh_from_db()
        verified_at = self.membership.verified_at
        response = self.verify(token)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data, {"detail": INVALID_TOKEN_MESSAGE})
        self.assertEqual(self.send().status_code, 400)
        self.membership.refresh_from_db()
        self.assertEqual(self.membership.verified_at, verified_at)

    def test_delivery_exception_and_zero_delivery_have_controlled_errors_without_logs(self):
        for behavior in ({"side_effect": RuntimeError("private backend details")}, {"return_value": 0}):
            with patch("universities.emails.send_mail", **behavior), self.assertNoLogs("universities", level="DEBUG"):
                response = self.send()
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.data, {"detail": "Unable to send verification email. Please try again later."})
        self.membership.refresh_from_db()
        self.assertFalse(self.membership.email_verified)
        self.assertIsNone(self.membership.verified_at)

    def test_send_and_verify_scopes_are_throttled_separately_per_user(self):
        for _ in range(3):
            self.assertEqual(self.send().status_code, 200)
        limited = self.send()
        self.assertEqual(limited.status_code, 429)
        self.assertIn("Retry-After", limited)
        self.assertEqual(len(mail.outbox), 3)
        for _ in range(20):
            self.assertEqual(self.verify("invalid").status_code, 400)
        self.assertEqual(self.verify("invalid").status_code, 429)
        self.authenticate(self.other)
        self.assertEqual(self.send().status_code, 400)  # Not rate-limited by first user.
        self.assertEqual(self.verify("invalid").status_code, 400)

    def test_get_and_edit_methods_are_not_exposed(self):
        for url in (self.send_url, self.verify_url):
            self.assertEqual(self.client.get(url).status_code, 405)
            self.assertEqual(self.client.patch(url, {}, format="json").status_code, 405)


class UniversityVerificationConcurrencyTests(TransactionTestCase):
    def test_only_one_concurrent_verification_succeeds(self):
        cache.clear()
        user, _, _, membership = create_fixture()
        token = generate_university_verification_token(membership)
        access = str(AccessToken.for_user(user))
        url = reverse("universities:verify-email")

        def verify():
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + access)
                return client.post(url, {"token": token}, format="json").status_code
            finally:
                close_old_connections()

        try:
            with ThreadPoolExecutor(max_workers=2) as executor:
                results = list(executor.map(lambda _: verify(), range(2)))
            self.assertEqual(sorted(results), [200, 400])
            membership.refresh_from_db()
            self.assertTrue(membership.email_verified)
            self.assertIsNotNone(membership.verified_at)
        finally:
            cache.clear()
