from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate
from django.contrib.auth import get_user_model

from universities.models import University
from .models import Course
from .management.commands.seed_wpu_courses import COURSES, UNIVERSITY_NAME
from .views import CourseListView


class SeedCoursesTests(TestCase):
    def test_rerun_preserves_existing_data_and_other_universities(self):
        wpu = University.objects.create(name=UNIVERSITY_NAME)
        existing = Course.objects.create(code="CS 101", title="Retain this title", is_active=False)
        original = (existing.title, existing.is_active, existing.updated_at)
        other = University.objects.create(name="Other University")
        other_course = Course.objects.create(university=other, code="CS101", title="Other title")
        for _ in range(2):
            output = StringIO()
            call_command("seed_wpu_courses", stdout=output)
        self.assertIn("Created 0; skipped 20.", output.getvalue())
        self.assertEqual(Course.objects.filter(university__isnull=True).count(), 20)
        existing.refresh_from_db()
        self.assertEqual((existing.title, existing.is_active, existing.updated_at), original)
        other_course.refresh_from_db()
        self.assertEqual(other_course.title, "Other title")

    def test_no_university_required(self):
        call_command("seed_courses", stdout=StringIO())
        self.assertEqual(Course.objects.filter(university__isnull=True).count(), 20)
        self.assertFalse(University.objects.exists())

    def test_seeded_courses_are_listed_without_sessions(self):
        wpu = University.objects.create(name=UNIVERSITY_NAME)
        call_command("seed_wpu_courses", stdout=StringIO())
        user = get_user_model()(id=123, email_verified=True, is_active=True)
        request = APIRequestFactory().get("/api/tutoring/courses/", {"university": wpu.pk})
        force_authenticate(request, user=user)
        response = CourseListView.as_view()(request)
        self.assertEqual(response.status_code, 200)
        self.assertEqual({c["code"]: c["title"] for c in response.data}, {c["code"]: c["title"] for c in COURSES})
        self.assertTrue(all(c["university"] is None for c in response.data))
