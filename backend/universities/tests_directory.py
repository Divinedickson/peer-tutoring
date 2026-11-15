from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework.test import APITestCase

from .models import University, UniversityEmailDomain, UniversityMembership


class UniversityDirectoryTests(APITestCase):
    def setUp(self):
        self.url = reverse("universities:directory")
        self.university = University.objects.create(name="William Paterson University")
        UniversityEmailDomain.objects.create(university=self.university, domain="STUDENT.WPUNJ.EDU")
        UniversityEmailDomain.objects.create(university=self.university, domain="inactive.wpunj.edu", is_active=False)
        self.other = University.objects.create(name="Example University")
        UniversityEmailDomain.objects.create(university=self.other, domain="students.example.edu")
        self.inactive = University.objects.create(name="Inactive University", is_active=False)
        UniversityEmailDomain.objects.create(university=self.inactive, domain="students.inactive.edu")

    def test_public_complete_sorted_response_has_real_ids_and_only_active_domains(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [
            {"id": self.other.pk, "name": "Example University", "is_active": True,
             "email_domains": ["students.example.edu"]},
            {"id": self.university.pk, "name": "William Paterson University", "is_active": True,
             "email_domains": ["student.wpunj.edu"]},
        ])
        self.assertEqual(response["Cache-Control"], "public, max-age=60")

    def test_ignores_stale_authentication_on_public_directory(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer invalid")
        self.assertEqual(self.client.get(self.url).status_code, 200)

    def test_exposes_no_membership_or_invented_display_fields(self):
        user = get_user_model().objects.create_user("directory-test@example.com")
        UniversityMembership.objects.create(user=user, university=self.other,
                                           university_email="private@students.example.edu")
        response = self.client.get(self.url)
        for school in response.data:
            self.assertEqual(set(school), {"id", "name", "is_active", "email_domains"})
        self.assertNotIn("private@students.example.edu", response.content.decode())

    def test_active_school_without_active_domains_has_empty_domains(self):
        UniversityEmailDomain.objects.filter(university=self.other).update(is_active=False)
        self.assertEqual(self.client.get(self.url).data[0]["email_domains"], [])

    def test_empty_directory_is_an_array(self):
        University.objects.update(is_active=False)
        self.assertEqual(self.client.get(self.url).data, [])

    def test_read_only_and_existing_membership_still_requires_authentication(self):
        for method in (self.client.post, self.client.put, self.client.patch, self.client.delete):
            self.assertEqual(method(self.url, {}, format="json").status_code, 405)
        self.assertEqual(self.client.get(reverse("universities:membership")).status_code, 401)

    def test_domain_prefetch_avoids_per_university_queries(self):
        for index in range(10):
            school = University.objects.create(name=f"Extra University {index}")
            UniversityEmailDomain.objects.create(university=school, domain=f"student{index}.example.edu")
        with self.assertNumQueries(2):
            response = self.client.get(self.url)
        self.assertEqual(len(response.data), 12)
