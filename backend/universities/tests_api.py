from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from .models import University, UniversityEmailDomain, UniversityMembership

User = get_user_model()
RESPONSE_FIELDS = {
    "id", "university", "university_email", "email_verified", "verified_at", "student_year",
    "current_student_confirmed", "age_18_or_older_confirmed",
    "eligibility_confirmed_at", "created_at", "updated_at",
}


class MembershipAPITests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user("member@example.com", email_verified=True)
        self.other = User.objects.create_user("other@example.com", email_verified=True)
        self.university = University.objects.create(name="Example University")
        self.domain = UniversityEmailDomain.objects.create(
            university=self.university, domain="students.example.edu")
        self.url = reverse("universities:membership")
        self.client = APIClient(enforce_csrf_checks=True)
        self.authenticate(self.user)
        self.data = {
            "university": self.university.pk,
            "university_email": "student@students.example.edu",
            "current_student_confirmed": True,
            "age_18_or_older_confirmed": True,
        }

    def authenticate(self, user):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))

    def post(self, data=None):
        return self.client.post(self.url, self.data if data is None else data, format="json")

    def test_create_normalizes_validates_sets_server_fields_and_returns_own_membership(self):
        before = timezone.now()
        original = UniversityMembership.full_clean
        with patch.object(UniversityMembership, "full_clean", autospec=True,
                          side_effect=original) as validate:
            response = self.post({**self.data, "university_email": "  STUDENT@STUDENTS.EXAMPLE.EDU \t"})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(validate.call_count, 1)
        self.assertEqual(set(response.data), RESPONSE_FIELDS)
        membership = UniversityMembership.objects.get(user=self.user)
        self.assertEqual(membership.university_email, "student@students.example.edu")
        self.assertEqual(membership.university, self.university)
        self.assertTrue(membership.current_student_confirmed)
        self.assertTrue(membership.age_18_or_older_confirmed)
        self.assertGreaterEqual(membership.eligibility_confirmed_at, before)
        self.assertLessEqual(membership.eligibility_confirmed_at, timezone.now())
        self.assertFalse(membership.email_verified)
        self.assertIsNone(membership.verified_at)
        self.user.refresh_from_db()
        self.assertTrue(self.user.email_verified)
        self.assertEqual(len(mail.outbox), 0)
        retrieved = self.client.get(self.url)
        self.assertEqual(retrieved.status_code, 200)
        self.assertEqual(retrieved.data, response.data)

    def test_get_missing_membership_returns_404(self):
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_missing_or_invalid_bearer_authentication_returns_401(self):
        for header in (None, "Bearer invalid"):
            self.client.credentials(**({} if header is None else {"HTTP_AUTHORIZATION": header}))
            self.assertEqual(self.client.get(self.url).status_code, 401)
            self.assertEqual(self.post().status_code, 401)
        self.assertFalse(UniversityMembership.objects.exists())

    def test_authentication_rechecks_active_and_login_email_verified(self):
        for field in ("is_active", "email_verified"):
            User.objects.filter(pk=self.user.pk).update(**{field: False})
            self.assertEqual(self.client.get(self.url).status_code, 401)
            self.assertEqual(self.post().status_code, 401)
            User.objects.filter(pk=self.user.pk).update(**{field: True})

    def test_all_four_inputs_are_required(self):
        for field in self.data:
            response = self.post({key: value for key, value in self.data.items() if key != field})
            self.assertEqual(response.status_code, 400)
            self.assertIn(field, response.data)
        self.assertFalse(UniversityMembership.objects.exists())

    def test_confirmations_must_be_explicit_json_true(self):
        for field in ("current_student_confirmed", "age_18_or_older_confirmed"):
            for value in (False, None, "", "true", 1, 0, [], {}):
                response = self.post({**self.data, field: value})
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.data)
        self.assertFalse(UniversityMembership.objects.exists())

    def test_invalid_email_and_unapproved_exact_domains_return_400(self):
        for email in ("not-an-email", "s@example.edu", "s@sub.students.example.edu",
                      "s@evil-students.example.edu", "s@students.example.edu.attacker.com"):
            self.assertEqual(self.post({**self.data, "university_email": email}).status_code, 400)
        self.assertFalse(UniversityMembership.objects.exists())

    def test_inactive_university_or_domain_returns_400(self):
        for obj in (self.university, self.domain):
            obj.is_active = False
            obj.save()
            self.assertEqual(self.post().status_code, 400)
            obj.is_active = True
            obj.save()
        self.assertFalse(UniversityMembership.objects.exists())

    def test_unknown_university_and_domain_at_another_university_are_rejected(self):
        self.assertEqual(self.post({**self.data, "university": 999999}).status_code, 400)
        other_uni = University.objects.create(name="Other University")
        self.assertEqual(self.post({**self.data, "university": other_uni.pk}).status_code, 400)

    def test_duplicate_membership_returns_400_without_changes(self):
        first = self.post()
        self.assertEqual(first.status_code, 201)
        response = self.post({**self.data, "university_email": "second@students.example.edu"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(UniversityMembership.objects.count(), 1)
        self.assertEqual(self.client.get(self.url).data, first.data)

    def test_normalized_duplicate_email_for_another_user_returns_400(self):
        self.assertEqual(self.post().status_code, 201)
        self.authenticate(self.other)
        response = self.post({**self.data, "university_email": "  STUDENT@STUDENTS.EXAMPLE.EDU "})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(UniversityMembership.objects.filter(user=self.other).exists())

    def test_user_verification_and_timestamp_injection_is_rejected(self):
        forbidden = {
            "user": self.other.pk, "user_id": self.other.pk, "id": 123,
            "email_verified": True, "verified_at": "2026-01-01T00:00:00Z",
            "eligibility_confirmed_at": "2026-01-01T00:00:00Z",
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z",
        }
        for field, value in forbidden.items():
            self.assertEqual(self.post({**self.data, field: value}).status_code, 400)
        self.assertFalse(UniversityMembership.objects.exists())

    def test_get_cannot_select_another_users_membership(self):
        original = self.post()
        self.authenticate(self.other)
        self.assertEqual(self.client.get(self.url, {"user": self.user.pk}).status_code, 404)
        own = self.post({**self.data, "university_email": "other@students.example.edu"})
        self.assertEqual(own.status_code, 201)
        retrieved = self.client.get(self.url, {"user": self.user.pk, "id": original.data["id"]})
        self.assertEqual(retrieved.status_code, 200)
        self.assertEqual(retrieved.data, own.data)
        self.assertNotEqual(retrieved.data["id"], original.data["id"])

    def assert_uniqueness_race_is_controlled(self, same_user):
        original = UniversityMembership.full_clean

        def validate_then_competing_insert(membership, *args, **kwargs):
            original(membership, *args, **kwargs)
            # Simulate an insert after successful validation but before save.
            # The real PostgreSQL constraint raises during the endpoint's save.
            UniversityMembership.objects.create(
                user=self.user if same_user else self.other,
                university=self.university,
                university_email="racer@students.example.edu" if same_user else self.data["university_email"],
            )

        with patch.object(UniversityMembership, "full_clean", autospec=True,
                          side_effect=validate_then_competing_insert):
            response = self.post()
        self.assertEqual(response.status_code, 400)
        self.assertIn("non_field_errors", response.data)
        # A query after IntegrityError proves the surrounding transaction is usable.
        self.assertEqual(UniversityMembership.objects.count(), 1)
        self.assertEqual(self.client.get(self.url).status_code, 200 if same_user else 404)

    def test_membership_uniqueness_race_returns_controlled_400(self):
        self.assert_uniqueness_race_is_controlled(same_user=True)

    def test_email_uniqueness_race_returns_controlled_400(self):
        self.assert_uniqueness_race_is_controlled(same_user=False)

    def test_edit_and_delete_methods_are_not_available(self):
        self.assertEqual(self.post().status_code, 201)
        for method in (self.client.put, self.client.patch, self.client.delete):
            self.assertEqual(method(self.url, {}, format="json").status_code, 405)
        self.assertEqual(UniversityMembership.objects.count(), 1)
