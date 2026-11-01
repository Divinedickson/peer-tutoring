from django.contrib.auth import authenticate, get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase

from .serializers import RegisterSerializer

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


class RegisterSerializerTests(TestCase):
    def registration_data(self, **overrides):
        data = {
            "email": "  New.User@EXAMPLE.COM  ",
            "first_name": "Amelia",
            "last_name": "Rivera",
            "password": "  Unique-test-passphrase-829!  ",
            "password_confirm": "  Unique-test-passphrase-829!  ",
        }
        data.update(overrides)
        return data

    def test_valid_registration_normalizes_email_and_hashes_exact_password(self):
        data = self.registration_data()
        serializer = RegisterSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        user = serializer.save()
        user.refresh_from_db()
        self.assertEqual(user.email, "new.user@example.com")
        self.assertEqual(user.first_name, data["first_name"])
        self.assertEqual(user.last_name, data["last_name"])
        self.assertNotEqual(user.password, data["password"])
        self.assertTrue(user.check_password(data["password"]))
        self.assertFalse(user.check_password(data["password"].strip()))
        self.assertFalse(user.email_verified)

    def test_all_fields_are_required(self):
        for field in self.registration_data():
            with self.subTest(field=field):
                data = self.registration_data()
                del data[field]
                serializer = RegisterSerializer(data=data)
                self.assertFalse(serializer.is_valid())
                self.assertEqual(serializer.errors[field][0].code, "required")

    def test_names_cannot_be_blank(self):
        for field in ("first_name", "last_name"):
            for value in ("", " \t "):
                with self.subTest(field=field, value=value):
                    serializer = RegisterSerializer(data=self.registration_data(**{field: value}))
                    self.assertFalse(serializer.is_valid())
                    self.assertEqual(serializer.errors[field][0].code, "blank")

    def test_malformed_email_is_rejected(self):
        serializer = RegisterSerializer(data=self.registration_data(email="not-an-email"))
        self.assertFalse(serializer.is_valid())
        self.assertIn("email", serializer.errors)

    def test_duplicate_normalized_email_has_field_error(self):
        User.objects.create_user("new.user@example.com")
        serializer = RegisterSerializer(data=self.registration_data())
        self.assertFalse(serializer.is_valid())
        self.assertIn("email", serializer.errors)
        self.assertEqual(User.objects.count(), 1)

    def test_mismatched_passwords_are_rejected(self):
        serializer = RegisterSerializer(
            data=self.registration_data(password_confirm="Different-test-password-829!")
        )
        self.assertFalse(serializer.is_valid())
        self.assertIn("password_confirm", serializer.errors)

    def test_configured_password_validators_reject_weak_or_similar_passwords(self):
        for password in ("x", "password", "938274619582", "Amelia"):
            with self.subTest(password=password):
                serializer = RegisterSerializer(
                    data=self.registration_data(password=password, password_confirm=password)
                )
                self.assertFalse(serializer.is_valid())
                self.assertIn("password", serializer.errors)
        self.assertFalse(User.objects.exists())

    def test_similarity_validation_uses_submitted_user_attributes(self):
        password = "DistinctiveLongSurname"
        serializer = RegisterSerializer(data=self.registration_data(
            last_name=password, password=password, password_confirm=password
        ))
        self.assertFalse(serializer.is_valid())
        self.assertIn("password", serializer.errors)

    def test_output_excludes_password_inputs_and_hash(self):
        serializer = RegisterSerializer(data=self.registration_data())
        self.assertTrue(serializer.is_valid(), serializer.errors)
        user = serializer.save()
        self.assertEqual(set(serializer.data), {"email", "first_name", "last_name"})
        self.assertNotIn(user.password, serializer.data.values())

    def test_submitted_flags_cannot_elevate_user(self):
        serializer = RegisterSerializer(data=self.registration_data(
            is_staff=True, is_superuser=True, email_verified=True,
            groups=[1], user_permissions=[1],
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(set(serializer.validated_data), set(self.registration_data()))
        user = serializer.save()
        user.refresh_from_db()
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertFalse(user.email_verified)
        self.assertFalse(user.groups.exists())
        self.assertFalse(user.user_permissions.exists())
