from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.core import signing
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APITestCase

from .tokens import (
    InvalidEmailVerificationToken,
    REGISTRATION_EMAIL_VERIFICATION_SALT,
    generate_email_verification_token,
    validate_email_verification_token,
)

User = get_user_model()


class EmailVerificationTokenTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("  Token.User@EXAMPLE.COM  ")

    def assert_invalid(self, token):
        with self.assertRaisesMessage(
            InvalidEmailVerificationToken,
            "Invalid or expired email verification token.",
        ):
            validate_email_verification_token(token)

    def test_valid_token_returns_user_without_modifying_it(self):
        before = User.objects.filter(pk=self.user.pk).values().get()
        token = generate_email_verification_token(self.user)
        self.assertEqual(validate_email_verification_token(token), self.user)
        self.assertEqual(User.objects.filter(pk=self.user.pk).values().get(), before)
        self.assertEqual(validate_email_verification_token(token), self.user)

    def test_payload_contains_only_user_id_and_normalized_email(self):
        payload = signing.loads(
            generate_email_verification_token(self.user),
            salt=REGISTRATION_EMAIL_VERIFICATION_SALT,
        )
        self.assertEqual(payload, {
            "user_id": self.user.pk, "email": "token.user@example.com",
        })

    def test_tampered_token_is_rejected(self):
        self.assert_invalid(generate_email_verification_token(self.user) + "tampered")

    def test_wrong_salt_is_rejected(self):
        token = signing.dumps(
            {"user_id": self.user.pk, "email": self.user.email}, salt="another-purpose"
        )
        self.assert_invalid(token)

    def test_expiration_without_sleeping(self):
        self.assertEqual(settings.EMAIL_VERIFICATION_TIMEOUT_SECONDS, 86400)
        with patch("django.core.signing.time.time", return_value=2000000000):
            token = generate_email_verification_token(self.user)
        with patch("django.core.signing.time.time", return_value=2000086399):
            self.assertEqual(validate_email_verification_token(token), self.user)
        with patch("django.core.signing.time.time", return_value=2000086401):
            self.assert_invalid(token)

    def test_malformed_tokens_have_controlled_error(self):
        for token in (None, "", "not-a-token", 42, [], {}):
            with self.subTest(input_type=type(token).__name__):
                self.assert_invalid(token)

    def test_malformed_signed_payloads_are_rejected(self):
        valid = {"user_id": self.user.pk, "email": self.user.email}
        payloads = [
            None, [], "text", {}, {"user_id": self.user.pk},
            {"email": self.user.email}, {**valid, "extra": "unexpected"},
            {**valid, "user_id": "1"}, {**valid, "user_id": True},
            {**valid, "user_id": 0}, {**valid, "user_id": -1},
            {**valid, "user_id": 2**100}, {**valid, "email": None},
            {**valid, "email": []}, {**valid, "email": ""},
        ]
        for index, payload in enumerate(payloads):
            with self.subTest(case=index):
                self.assert_invalid(signing.dumps(
                    payload, salt=REGISTRATION_EMAIL_VERIFICATION_SALT
                ))

    def test_nonexistent_user_is_rejected(self):
        token = generate_email_verification_token(self.user)
        self.user.delete()
        self.assert_invalid(token)

    def test_changed_email_is_rejected(self):
        token = generate_email_verification_token(self.user)
        self.user.email = "changed@example.com"
        self.user.save(update_fields=["email"])
        self.assert_invalid(token)

    def test_already_verified_user_is_rejected(self):
        token = generate_email_verification_token(self.user)
        self.user.email_verified = True
        self.user.save(update_fields=["email_verified"])
        self.assert_invalid(token)

    def test_inactive_user_is_rejected(self):
        token = generate_email_verification_token(self.user)
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])
        self.assert_invalid(token)


class VerifyEmailAPITests(APITestCase):
    def setUp(self):
        self.url = reverse("accounts:verify-email")
        self.user = User.objects.create_user("verify@example.com")
        self.other_user = User.objects.create_user("other@example.com")
        self.token = generate_email_verification_token(self.user)

    def assert_rejected_without_changes(self, data):
        before = list(User.objects.order_by("pk").values())
        response = self.client.post(self.url, data, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("token", response.data)
        self.assertEqual(list(User.objects.order_by("pk").values()), before)
        return response

    def test_valid_token_verifies_only_matching_user(self):
        self.assertEqual(self.url, "/api/accounts/verify-email/")
        before = User.objects.filter(pk=self.user.pk).values().get()
        response = self.client.post(self.url, {"token": self.token}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"detail": "Email verified successfully."})
        after = User.objects.filter(pk=self.user.pk).values().get()
        self.assertEqual(after, {**before, "email_verified": True})
        self.other_user.refresh_from_db()
        self.assertFalse(self.other_user.email_verified)
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_missing_blank_and_malformed_tokens_are_rejected(self):
        for data in ({}, {"token": ""}, {"token": " \t "}, {"token": None},
                     {"token": []}, {"token": "not-a-token"}):
            # Do not include actual token values in subtest failure labels.
            with self.subTest(case_type=type(data.get("token")).__name__):
                self.assert_rejected_without_changes(data)

    def test_token_whitespace_is_not_trimmed(self):
        self.assert_rejected_without_changes({"token": " " + self.token + " "})

    def test_tampered_token_is_rejected(self):
        response = self.assert_rejected_without_changes({"token": self.token + "tampered"})
        self.assertEqual(response.json(), {"token": ["Invalid or expired email verification token."]})

    def test_expired_token_is_rejected_without_sleeping(self):
        with patch("django.core.signing.time.time", return_value=2000000000):
            token = generate_email_verification_token(self.user)
        with patch("django.core.signing.time.time", return_value=2000086401):
            self.assert_rejected_without_changes({"token": token})

    def test_changed_email_is_rejected(self):
        self.user.email = "changed@example.com"
        self.user.save(update_fields=["email"])
        self.assert_rejected_without_changes({"token": self.token})

    def test_inactive_user_is_rejected(self):
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])
        self.assert_rejected_without_changes({"token": self.token})

    def test_nonexistent_user_is_rejected(self):
        self.user.delete()
        self.assert_rejected_without_changes({"token": self.token})

    def test_already_verified_user_is_rejected(self):
        self.user.email_verified = True
        self.user.save(update_fields=["email_verified"])
        self.assert_rejected_without_changes({"token": self.token})

    def test_successfully_consumed_token_cannot_be_reused(self):
        response = self.client.post(self.url, {"token": self.token}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assert_rejected_without_changes({"token": self.token})

    def test_get_returns_405_without_changing_users(self):
        before = list(User.objects.order_by("pk").values())
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 405)
        self.assertEqual(list(User.objects.order_by("pk").values()), before)


class UserManagerTests(TestCase):
    def test_create_user_normalizes_email(self):
        user = User.objects.create_user("  Mixed.Case@EXAMPLE.COM \t")
        user.refresh_from_db()
        self.assertEqual(user.email, "mixed.case@example.com")

    def test_create_user_hashes_password(self):
        password = "Test-only-strong-password-493!"
        user = User.objects.create_user("password@example.com", password)
        user.refresh_from_db()
        self.assertNotEqual(user.password, password)
        self.assertTrue(user.check_password(password))

    def test_create_user_requires_email(self):
        for email in (None, "", " \t\n"):
            with self.subTest(email=email):
                with self.assertRaises(ValueError):
                    User.objects.create_user(email=email)

    def test_ordinary_user_defaults(self):
        user = User.objects.create_user("ordinary@example.com")
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertFalse(user.email_verified)

    def test_create_superuser_sets_admin_flags(self):
        user = User.objects.create_superuser(
            "admin@example.com", "Test-only-admin-password-493!"
        )
        self.assertTrue(user.is_staff)
        self.assertTrue(user.is_superuser)

    def test_create_superuser_rejects_false_admin_flags(self):
        for flag in ("is_staff", "is_superuser"):
            with self.subTest(flag=flag):
                with self.assertRaises(ValueError):
                    User.objects.create_superuser(
                        "invalid-admin@example.com", **{flag: False}
                    )

    def test_duplicate_normalized_email_is_rejected_by_database(self):
        User.objects.create_user("duplicate@example.com")
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.create_user("  DUPLICATE@EXAMPLE.COM  ")
        self.assertEqual(User.objects.filter(email="duplicate@example.com").count(), 1)


class EmailAuthenticationTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.password = "Test-only-auth-password-493!"
        cls.user = User.objects.create_user("login@example.com", cls.password)

    def test_authenticate_accepts_email_casing_and_outer_whitespace(self):
        for email in ("LOGIN@EXAMPLE.COM", "  login@example.com\t", " LOGIN@EXAMPLE.COM "):
            with self.subTest(email=email):
                user = authenticate(email=email, password=self.password)
                self.assertEqual(user, self.user)

    def test_authenticate_rejects_incorrect_password(self):
        self.assertIsNone(
            authenticate(email=" LOGIN@EXAMPLE.COM ", password="incorrect-password")
        )
