from django.contrib.auth import authenticate, get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase


User = get_user_model()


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
