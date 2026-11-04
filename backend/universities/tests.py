from django.contrib import admin
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models.deletion import ProtectedError
from django.test import TestCase

from .models import University, UniversityEmailDomain, UniversityMembership

User = get_user_model()


class UniversityModelsTests(TestCase):
    def setUp(self):
        self.university = University.objects.create(name="Example University")
        self.domain = UniversityEmailDomain.objects.create(
            university=self.university, domain="students.example.edu")
        self.user = User.objects.create_user("login@example.com")

    def membership(self, **kwargs):
        return UniversityMembership(user=self.user, university=self.university,
                                    university_email=kwargs.pop("university_email", "student@students.example.edu"),
                                    **kwargs)

    def test_default_status_and_timestamps_are_separate_from_login_verification(self):
        membership = self.membership()
        membership.full_clean()
        membership.save()
        self.assertTrue(self.university.is_active)
        self.assertTrue(self.domain.is_active)
        self.assertFalse(membership.email_verified)
        self.assertFalse(membership.current_student_confirmed)
        self.assertFalse(membership.age_18_or_older_confirmed)
        self.assertIsNone(membership.verified_at)
        self.assertIsNone(membership.eligibility_confirmed_at)
        self.assertIsNotNone(membership.created_at)
        self.assertIsNotNone(membership.updated_at)
        membership.email_verified = True
        membership.save()
        self.user.refresh_from_db()
        self.assertFalse(self.user.email_verified)
        self.assertEqual(self.user.email, "login@example.com")
        self.assertNotIn("birth_date", {f.name for f in membership._meta.fields})

    def test_relationships_and_one_membership_per_user(self):
        membership = self.membership()
        membership.save()
        self.assertEqual(self.user.university_membership, membership)
        self.assertEqual(self.university.memberships.get(), membership)
        self.assertEqual(self.university.email_domains.get(), self.domain)
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.membership(university_email="other@students.example.edu").save()

    def test_university_name_is_unique(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            University.objects.create(name=self.university.name)

    def test_domain_normalizes_on_save_and_full_clean(self):
        domain = UniversityEmailDomain(university=self.university, domain=" STAFF.EXAMPLE.EDU ")
        domain.full_clean()
        self.assertEqual(domain.domain, "staff.example.edu")
        domain.domain = " OTHER.EXAMPLE.EDU "
        domain.save()
        domain.refresh_from_db()
        self.assertEqual(domain.domain, "other.example.edu")

    def test_normalized_domain_is_unique_across_universities(self):
        other = University.objects.create(name="Other University")
        domain = UniversityEmailDomain(university=other, domain=" STUDENTS.EXAMPLE.EDU ")
        with self.assertRaises(ValidationError):
            domain.full_clean()
        with self.assertRaises(IntegrityError), transaction.atomic():
            domain.save()

    def test_invalid_domain_syntax_is_rejected_on_validation_and_save(self):
        for value in ("", "@example.edu", "some domain.edu", "some\tdomain.edu",
                      "https://example.edu", "-invalid.edu", "example..edu", "localhost"):
            with self.subTest(domain=value):
                domain = UniversityEmailDomain(university=self.university, domain=value)
                with self.assertRaises(ValidationError):
                    domain.full_clean()
                with self.assertRaises(ValidationError):
                    domain.save()

    def test_membership_normalizes_email_using_existing_manager_policy(self):
        membership = self.membership(university_email="  STUDENT@STUDENTS.EXAMPLE.EDU \t")
        membership.full_clean()
        self.assertEqual(membership.university_email, "student@students.example.edu")
        membership.university_email = " OTHER@STUDENTS.EXAMPLE.EDU "
        membership.save()
        membership.refresh_from_db()
        self.assertEqual(membership.university_email, "other@students.example.edu")

    def test_case_insensitive_email_uniqueness_is_enforced_by_database(self):
        first = self.membership()
        first.save()
        other_user = User.objects.create_user("other@example.com")
        second = UniversityMembership(user=other_user, university=self.university,
                                      university_email="STUDENT@STUDENTS.EXAMPLE.EDU")
        with self.assertRaises(ValidationError):
            second.full_clean()
        # bulk_create intentionally bypasses save normalization: the PostgreSQL
        # LOWER expression constraint must still reject the mixed-case duplicate.
        second.university_email = "STUDENT@STUDENTS.EXAMPLE.EDU"
        with self.assertRaises(IntegrityError), transaction.atomic():
            UniversityMembership.objects.bulk_create([second])

    def test_only_exact_approved_email_domain_matches(self):
        self.membership().full_clean()
        for domain in ("example.edu", "sub.students.example.edu", "evil-students.example.edu",
                       "students.example.edu.attacker.com"):
            with self.subTest(domain=domain), self.assertRaises(ValidationError):
                self.membership(university_email="student@" + domain).full_clean()

    def test_email_domain_must_belong_to_selected_university(self):
        other = University.objects.create(name="Other University")
        membership = self.membership()
        membership.university = other
        with self.assertRaises(ValidationError):
            membership.full_clean()

    def test_inactive_university_and_domain_are_rejected(self):
        self.university.is_active = False
        self.university.save()
        with self.assertRaises(ValidationError):
            self.membership().full_clean()
        self.university.is_active = True
        self.university.save()
        self.domain.is_active = False
        self.domain.save()
        with self.assertRaises(ValidationError):
            self.membership().full_clean()

    def test_membership_requires_valid_email_syntax(self):
        with self.assertRaises(ValidationError):
            self.membership(university_email="not-an-email").full_clean()

    def test_university_is_protected_by_both_relationships(self):
        with self.assertRaises(ProtectedError):
            self.university.delete()
        self.domain.delete()
        self.membership().save()
        with self.assertRaises(ProtectedError):
            self.university.delete()

    def test_deleting_user_removes_membership_but_preserves_university(self):
        self.membership().save()
        self.user.delete()
        self.assertFalse(UniversityMembership.objects.exists())
        self.assertTrue(University.objects.filter(pk=self.university.pk).exists())

    def test_admin_verification_fields_are_readonly_and_verified_identity_is_locked(self):
        model_admin = admin.site._registry[UniversityMembership]
        membership = self.membership()
        fields = model_admin.get_readonly_fields(None, membership)
        self.assertIn("email_verified", fields)
        self.assertIn("verified_at", fields)
        membership.email_verified = True
        fields = model_admin.get_readonly_fields(None, membership)
        self.assertTrue({"user", "university", "university_email"}.issubset(fields))
        self.assertIn(University, admin.site._registry)
        self.assertIn(UniversityEmailDomain, admin.site._registry)
