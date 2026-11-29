import json
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail, signing
from django.core.cache import cache
from django.db import close_old_connections, connection
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APIClient

from universities.models import University, UniversityEmailDomain, UniversityMembership
from universities.tokens import generate_university_verification_token, validate_university_verification_token, InvalidUniversityVerificationToken
from .models import StudentSignup
from .student_signup import SALT, send_student_email, verification_token
from .tokens import generate_email_verification_token, validate_email_verification_token, InvalidEmailVerificationToken

User = get_user_model()
REGISTER = "/api/accounts/student-register/"
VERIFY = "/api/accounts/verify-student-email/"
RESEND = "/api/accounts/student-resend-verification/"


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   EMAIL_VERIFICATION_CONSOLE_COPY=False,
                   FRONTEND_ORIGIN="http://localhost:5173", DEBUG=True,
                   PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class StudentSignupTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.rate = patch("accounts.student_views.StudentSignupThrottle.get_rate", return_value="10000/hour")
        self.rate.start()
        self.addCleanup(self.rate.stop)
        self.client = APIClient(enforce_csrf_checks=True)
        self.university = University.objects.create(name="Example University")
        self.domain = UniversityEmailDomain.objects.create(university=self.university, domain="students.example.edu")
        self.payload = {"first_name": "Test", "last_name": "Student", "email": "new@students.example.edu",
                        "password": "  Strong-study-pass-742!  ", "password_confirm": "  Strong-study-pass-742!  ",
                        "university": self.university.pk, "current_student_confirmed": True,
                        "age_18_or_older_confirmed": True, "student_year": "junior"}
        self.key = str(uuid.uuid4())

    def register(self, data=None, key=None, client=None):
        return (client or self.client).post(REGISTER, self.payload if data is None else data,
                                           format="json", HTTP_IDEMPOTENCY_KEY=key or self.key)

    def signup(self):
        response = self.register()
        self.assertEqual(response.status_code, 201)
        return StudentSignup.objects.get(pk=self.key)

    def verify(self, token, client=None):
        return (client or self.client).post(VERIFY, {"token": token}, format="json")

    def test_atomic_registration_contract_hashing_pending_flags_and_post_commit_link(self):
        observed = []
        def delivery(signup):
            observed.append((connection.in_atomic_block, User.objects.count(), UniversityMembership.objects.count()))
            return send_student_email(signup)
        with patch("accounts.student_signup.send_student_email", side_effect=delivery):
            response = self.register({**self.payload, "email": " NEW@STUDENTS.EXAMPLE.EDU "})
        user = User.objects.get()
        member = UniversityMembership.objects.get()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data, {"id": user.pk, "email": "new@students.example.edu",
                         "student_membership": {"university": self.university.pk}, "verification_email_sent": True})
        self.assertEqual(observed, [(False, 1, 1)])
        self.assertTrue(user.check_password(self.payload["password"]))
        self.assertNotEqual(user.password, self.payload["password"])
        self.assertFalse(user.email_verified)
        self.assertFalse(user.is_staff)
        self.assertFalse(member.email_verified)
        self.assertIsNone(member.verified_at)
        self.assertTrue(member.current_student_confirmed and member.age_18_or_older_confirmed)
        self.assertIsNotNone(member.eligibility_confirmed_at)
        self.assertEqual(member.student_year, "junior")
        self.assertEqual(member.university_email, user.email)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [user.email])
        link = next(line for line in mail.outbox[0].body.splitlines() if line.startswith("http"))
        self.assertEqual(urlsplit(link).netloc, "localhost:5173")
        self.assertEqual(urlsplit(link).path, "/verify-student-email")
        self.assertNotIn(self.payload["password"], mail.outbox[0].body)
        self.assertNotIn("token", response.data)
        self.assertNotIn(self.payload["password"], json.dumps(StudentSignup.objects.values().get(), default=str))
        token = parse_qs(urlsplit(link).query)["token"][0]
        self.assertEqual(self.verify(token).status_code, 200)
        user.refresh_from_db()
        member.refresh_from_db()
        self.assertTrue(user.email_verified)
        self.assertTrue(member.email_verified)
        self.assertIsNotNone(member.verified_at)

    def test_retired_registration_url_is_404_without_creating_or_sending(self):
        for method in (self.client.get, self.client.post):
            self.assertEqual(method("/api/accounts/register/", self.payload, format="json").status_code, 404)
        self.assertFalse(User.objects.exists())
        self.assertFalse(UniversityMembership.objects.exists())
        self.assertEqual(len(mail.outbox), 0)

    def test_existing_account_can_verify_legacy_token_and_sign_in_without_membership(self):
        user = User.objects.create_user("existing@example.com", self.payload["password"])
        token = generate_email_verification_token(user)
        result = self.client.post("/api/accounts/verify-email/", {"token": token}, format="json")
        self.assertEqual(result.status_code, 200)
        csrf = self.client.get("/api/accounts/csrf/").data["csrfToken"]
        login = self.client.post("/api/accounts/login/", {
            "email": user.email, "password": self.payload["password"],
        }, format="json", HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.data["user"]["id"], user.pk)
        self.assertFalse(UniversityMembership.objects.exists())

    def test_stable_replay_never_dispatches_again_and_different_payload_key_fails(self):
        first = self.register()
        second = self.register()
        self.assertEqual(second.status_code, 201)
        self.assertEqual(first.data, second.data)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(UniversityMembership.objects.count(), 1)
        self.assertEqual(self.register({**self.payload, "first_name": "Changed"}).status_code, 400)
        self.assertEqual(self.register(key=str(uuid.uuid4())).status_code, 400)
        self.assertEqual(len(mail.outbox), 1)

    def test_missing_invalid_key_rejected(self):
        self.assertEqual(self.client.post(REGISTER, self.payload, format="json").status_code, 400)
        self.assertEqual(self.register(key="invalid").status_code, 400)
        self.assertEqual(User.objects.count(), 0)

    def test_validation_rejects_missing_false_nonboolean_confirmations_and_unknown_fields(self):
        for field in ("current_student_confirmed", "age_18_or_older_confirmed"):
            for value in (None, False, "true", 1):
                with self.subTest(field=field, value=value):
                    data = {**self.payload, field: value}
                    if value is None:
                        data.pop(field)
                    self.assertEqual(self.register(data).status_code, 400)
        for data in ({**self.payload, "is_staff": True}, {**self.payload, "student_year": "alumni"},
                     {**self.payload, "password": "password", "password_confirm": "password"},
                     {**self.payload, "password_confirm": "different"}):
            self.assertEqual(self.register(data).status_code, 400)
        self.assertEqual(User.objects.count(), 0)
        self.assertEqual(StudentSignup.objects.count(), 0)

    def test_exact_domain_active_university_and_domain_required(self):
        for email in ("new@sub.students.example.edu", "new@students.example.edu.evil.com", "new@other.edu"):
            self.assertEqual(self.register({**self.payload, "email": email}).status_code, 400)
        self.domain.is_active = False
        self.domain.save()
        self.assertEqual(self.register().status_code, 400)
        self.domain.is_active = True
        self.domain.save()
        self.university.is_active = False
        self.university.save()
        self.assertEqual(self.register().status_code, 400)
        self.assertEqual(self.register({**self.payload, "university": 999999}).status_code, 400)
        self.assertEqual(User.objects.count(), 0)

    def test_membership_save_failure_rolls_back_user_receipt_and_email_callback(self):
        with patch("universities.models.UniversityMembership.save", side_effect=RuntimeError("test failure")):
            with self.assertRaises(RuntimeError):
                self.register()
        self.assertEqual(User.objects.count(), 0)
        self.assertEqual(StudentSignup.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_delivery_failure_preserves_account_and_stable_false_response(self):
        with patch("accounts.student_signup.send_student_email", side_effect=RuntimeError("private contents")):
            result = self.register()
        self.assertEqual(result.status_code, 201)
        self.assertFalse(result.data["verification_email_sent"])
        with patch("accounts.student_signup.send_student_email") as send:
            replay = self.register()
        send.assert_not_called()
        self.assertEqual(result.data, replay.data)
        self.assertEqual(User.objects.count(), 1)
        self.assertNotIn("private contents", str(result.data))

    def test_verification_sets_both_flags_atomically_and_preserves_signin_flow(self):
        signup = self.signup()
        login_data = {"email": self.payload["email"], "password": self.payload["password"]}
        csrf = self.client.get("/api/accounts/csrf/").data["csrfToken"]
        self.assertEqual(self.client.post("/api/accounts/login/", login_data, format="json", HTTP_X_CSRFTOKEN=csrf).status_code, 401)
        token = verification_token(signup)
        result = self.verify(token)
        self.assertEqual(result.data, {"email_verified": True, "membership_email_verified": True})
        signup.user.refresh_from_db()
        signup.membership.refresh_from_db()
        self.assertTrue(signup.user.email_verified and signup.membership.email_verified)
        self.assertIsNotNone(signup.membership.verified_at)
        self.assertEqual(result.cookies, {})
        self.assertEqual(self.verify(token).status_code, 400)
        login = self.client.post("/api/accounts/login/", login_data, format="json", HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(login.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + login.data["access"])
        membership = self.client.get("/api/universities/membership/")
        self.assertEqual(membership.data["student_year"], "junior")

    def test_verification_rolls_back_both_flags_on_membership_failure(self):
        signup = self.signup()
        with patch("universities.models.UniversityMembership.save", side_effect=RuntimeError("test failure")):
            with self.assertRaises(RuntimeError):
                self.verify(verification_token(signup))
        signup.user.refresh_from_db()
        signup.membership.refresh_from_db()
        self.assertFalse(signup.user.email_verified or signup.membership.email_verified)

    def test_invalid_expired_tampered_and_whitespace_tokens_share_error(self):
        signup = self.signup()
        token = verification_token(signup)
        expected = self.verify("invalid").data
        for value in ("", "   ", token + "x", " " + token, token + " "):
            result = self.verify(value)
            self.assertEqual(result.status_code, 400)
            self.assertEqual(result.data, expected)
        with patch("django.core.signing.time.time", return_value=time.time() + 86401):
            self.assertEqual(self.verify(token).data, expected)
        for payload in ({}, [], {**signup.identity, "signup": str(signup.pk), "nonce": str(signup.verification_nonce), "user_id": True}):
            self.assertEqual(self.verify(signing.dumps(payload, salt=SALT)).data, expected)

    def test_other_purpose_tokens_cannot_verify_combined_signup_or_vice_versa(self):
        signup = self.signup()
        for token in (generate_email_verification_token(signup.user), generate_university_verification_token(signup.membership)):
            self.assertEqual(self.verify(token).status_code, 400)
        token = verification_token(signup)
        with self.assertRaises(InvalidEmailVerificationToken):
            validate_email_verification_token(token)
        with self.assertRaises(InvalidUniversityVerificationToken):
            validate_university_verification_token(token, signup.user)

    def test_verification_rechecks_identity_and_current_eligibility(self):
        signup = self.signup()
        token = verification_token(signup)
        changes = [(signup.user, "is_active", False), (signup.user, "email", "changed@students.example.edu"),
                   (signup.user, "email_verified", True), (signup.membership, "email_verified", True),
                   (signup.membership, "university_email", "changed@students.example.edu"),
                   (signup.membership, "current_student_confirmed", False),
                   (signup.membership, "age_18_or_older_confirmed", False),
                   (self.university, "is_active", False), (self.domain, "is_active", False)]
        for obj, field, value in changes:
            original = getattr(obj, field)
            type(obj).objects.filter(pk=obj.pk).update(**{field: value})
            self.assertEqual(self.verify(token).status_code, 400)
            type(obj).objects.filter(pk=obj.pk).update(**{field: original})
        other = University.objects.create(name="Other")
        UniversityMembership.objects.filter(pk=signup.membership_id).update(university=other)
        self.assertEqual(self.verify(token).status_code, 400)

    def test_resend_generic_response_cooldown_and_stable_nonce(self):
        signup = self.signup()
        old = verification_token(signup)
        unknown = self.client.post(RESEND, {"email": "unknown@students.example.edu"}, format="json")
        limited = self.client.post(RESEND, {"email": self.payload["email"]}, format="json")
        self.assertEqual(unknown.data, limited.data)
        self.assertEqual(len(mail.outbox), 1)
        with override_settings(STUDENT_RESEND_COOLDOWN_SECONDS=0):
            result = self.client.post(RESEND, {"email": self.payload["email"]}, format="json")
        self.assertEqual(result.data, unknown.data)
        self.assertEqual(len(mail.outbox), 2)
        nonce = signup.verification_nonce
        signup.refresh_from_db()
        self.assertEqual(signup.verification_nonce, nonce)
        self.assertEqual(self.verify(old).status_code, 200)
        self.assertEqual(self.verify(verification_token(signup)).status_code, 400)
        self.assertEqual(self.client.post(RESEND, {"email": self.payload["email"]}, format="json").data, unknown.data)
        self.assertEqual(len(mail.outbox), 2)

    def issued_links(self):
        issued_at = int(time.time())
        with patch("django.core.signing.time.time", return_value=issued_at):
            signup = self.signup()
        with override_settings(STUDENT_RESEND_COOLDOWN_SECONDS=0), patch(
                "django.core.signing.time.time", return_value=issued_at + 120):
            self.assertEqual(self.client.post(RESEND, {"email": self.payload["email"]}, format="json").status_code, 200)
        tokens = [parse_qs(urlsplit(next(line for line in message.body.splitlines()
                  if "/verify-student-email?" in line)).query)["token"][0] for message in mail.outbox]
        self.assertEqual(len(tokens), 2)
        self.assertNotEqual(*tokens)
        self.assertIn("any unexpired verification link", mail.outbox[-1].body)
        return signup, tokens, issued_at

    def assert_verified(self, signup):
        signup.user.refresh_from_db()
        signup.membership.refresh_from_db()
        self.assertTrue(signup.user.email_verified)
        self.assertTrue(signup.membership.email_verified)
        self.assertIsNotNone(signup.membership.verified_at)

    def test_original_email_link_can_win_after_resend(self):
        signup, tokens, _ = self.issued_links()
        self.assertEqual(self.verify(tokens[0]).status_code, 200)
        self.assert_verified(signup)
        self.assertEqual(self.verify(tokens[1]).status_code, 400)

    def test_resend_email_link_can_win_before_original_arrives(self):
        signup, tokens, _ = self.issued_links()
        self.assertEqual(self.verify(tokens[1]).status_code, 200)
        self.assert_verified(signup)
        self.assertEqual(self.verify(tokens[0]).status_code, 400)

    def test_resending_does_not_extend_original_link_expiry(self):
        signup, tokens, issued_at = self.issued_links()
        with patch("django.core.signing.time.time", return_value=issued_at + settings.STUDENT_EMAIL_VERIFICATION_TIMEOUT_SECONDS + 1):
            self.assertEqual(self.verify(tokens[0]).status_code, 400)
            signup.user.refresh_from_db()
            signup.membership.refresh_from_db()
            self.assertFalse(signup.user.email_verified)
            self.assertFalse(signup.membership.email_verified)
            self.assertEqual(self.verify(tokens[1]).status_code, 200)
        self.assert_verified(signup)

    def test_resend_link_also_expires_at_its_own_deadline(self):
        _, tokens, issued_at = self.issued_links()
        with patch("django.core.signing.time.time", return_value=issued_at + 120 + settings.STUDENT_EMAIL_VERIFICATION_TIMEOUT_SECONDS + 1):
            for token in tokens:
                self.assertEqual(self.verify(token).status_code, 400)

    def test_resend_delivery_failure_is_generic_and_registration_replay_is_unchanged(self):
        original = self.register()
        with override_settings(STUDENT_RESEND_COOLDOWN_SECONDS=0), patch("accounts.student_signup.send_student_email", side_effect=RuntimeError("private")):
            result = self.client.post(RESEND, {"email": self.payload["email"]}, format="json")
        self.assertEqual(result.status_code, 200)
        self.assertNotIn("private", str(result.data))
        self.assertEqual(self.register().data, original.data)

    def test_read_requests_and_foreign_origin_forms_do_not_change_state(self):
        for url in (REGISTER, VERIFY, RESEND):
            self.assertEqual(self.client.get(url).status_code, 405)
            self.assertEqual(self.client.post(url, {}, format="json", HTTP_ORIGIN="https://foreign.example").status_code, 403)
            self.assertEqual(self.client.post(url, {"email": "a@example.edu"}).status_code, 415)
        self.assertEqual(User.objects.count(), 0)
        result = self.client.post(REGISTER, self.payload, format="json", HTTP_IDEMPOTENCY_KEY=self.key, HTTP_ORIGIN="http://localhost:5173", HTTP_AUTHORIZATION="Bearer invalid")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(result["Cache-Control"], "no-store")

    def test_public_throttle_has_retry_after(self):
        with patch("accounts.student_views.StudentSignupThrottle.get_rate", return_value="1/hour"):
            self.client.post(RESEND, {"email": "unknown@example.edu"}, format="json")
            result = self.client.post(RESEND, {"email": "unknown@example.edu"}, format="json")
        self.assertEqual(result.status_code, 429)
        self.assertGreater(int(result["Retry-After"]), 0)

    def test_concurrent_retry_while_email_pending_cannot_dispatch_twice(self):
        entered, release = Event(), Event()
        def send(signup):
            entered.set()
            if not release.wait(10):
                raise RuntimeError("test timed out")
            return send_student_email(signup)
        def first():
            close_old_connections()
            try:
                return self.register(client=APIClient())
            finally:
                close_old_connections()
        with patch("accounts.student_signup.send_student_email", side_effect=send), ThreadPoolExecutor(max_workers=1) as pool:
            pending = pool.submit(first)
            try:
                self.assertTrue(entered.wait(10))
                self.assertEqual(self.register().status_code, 503)
            finally:
                release.set()
            result = pending.result(timeout=10)
        self.assertEqual(result.status_code, 201)
        self.assertEqual(self.register().data, result.data)
        self.assertEqual(len(mail.outbox), 1)

    def run_parallel(self, action):
        barrier = Barrier(2)
        def run(index):
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                return action(index, APIClient()).status_code
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(run, index) for index in range(2)]
            return [future.result(timeout=20) for future in futures]

    def test_concurrent_same_key_creates_one_user_membership_and_email(self):
        codes = self.run_parallel(lambda index, client: self.register(client=client))
        self.assertIn(201, codes)
        self.assertTrue(all(code in (201, 503) for code in codes))
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(UniversityMembership.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_concurrent_different_keys_same_email_returns_controlled_duplicate(self):
        codes = self.run_parallel(lambda index, client: self.register(key=str(uuid.uuid4()), client=client))
        self.assertEqual(sorted(codes), [201, 400])
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_concurrent_token_consumption_succeeds_once(self):
        signup = self.signup()
        token = verification_token(signup)
        codes = self.run_parallel(lambda index, client: self.verify(token, client))
        self.assertEqual(sorted(codes), [200, 400])

    def test_concurrent_original_and_resend_confirmation_succeeds_once(self):
        signup, tokens, _ = self.issued_links()
        codes = self.run_parallel(lambda index, client: self.verify(tokens[index], client))
        self.assertEqual(sorted(codes), [200, 400])
        self.assert_verified(signup)
        for token in tokens:
            self.assertEqual(self.verify(token).status_code, 400)
