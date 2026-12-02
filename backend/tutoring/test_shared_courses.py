from datetime import timedelta
from django.contrib import admin
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import RequestFactory, TransactionTestCase
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.urls import reverse
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken
from universities.models import UniversityEmailDomain, UniversityMembership
from .admin import TutorCourseApprovalAdmin
from .models import Booking, Course, TutorCourseApproval
from .tests import TutoringFixture


class SharedCourseTests(TutoringFixture):
    def test_cross_university_application_approval_session_search_and_booking(self):
        course = Course.objects.create(code="PHYS101", title="Physics I")
        UniversityEmailDomain.objects.create(university=self.other_university, domain="students.other.edu")
        UniversityMembership.objects.create(user=self.other, university=self.other_university,
            university_email="learner@students.other.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        response = self.post({**self.data, "course": course.pk})
        self.assertEqual(response.status_code, 201)
        application = TutorCourseApproval.objects.get(pk=response.data["id"])
        start = timezone.now() + timedelta(days=2)
        data = {"course": course.pk, "topic": "Physics review", "start_at": start.isoformat(),
                "end_at": (start + timedelta(hours=1)).isoformat(), "meeting_url": "https://meet.google.com/test-placeholder"}
        self.assertEqual(self.api.post(reverse("tutoring:sessions"), data, format="json").status_code, 400)
        reviewer = get_user_model().objects.create_superuser(email="reviewer@example.com", password="test-only-password")
        request = RequestFactory().post("/admin/")
        request.user = reviewer
        application.status = "approved"
        TutorCourseApprovalAdmin(TutorCourseApproval, admin.site).save_model(request, application, None, True)
        application.refresh_from_db()
        self.assertEqual(application.reviewed_by_id, reviewer.pk)
        self.assertIsNotNone(application.reviewed_at)
        response = self.api.post(reverse("tutoring:sessions"), data, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        session_id = response.data["id"]
        self.assertIsNone(response.data["university"])
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.other)))
        # The other university can also apply for this exact shared course.
        self.assertEqual(self.post({**self.data, "course": course.pk}).status_code, 201)
        listing = self.api.get(reverse("tutoring:sessions"))
        self.assertIn(session_id, [s["id"] for s in listing.data])
        search = self.api.post("/api/assistant/chat/", {"message": "Find sessions for PHYS101"}, format="json")
        self.assertIn("Physics I", search.data["reply"])
        booked = self.api.post(reverse("tutoring:bookings"), {"session": session_id}, format="json")
        self.assertEqual(booked.status_code, 201, booked.data)
        self.assertNotIn("meeting_url", booked.data)
        # School verification remains required, even for a shared course.
        UniversityEmailDomain.objects.filter(university=self.university).update(is_active=False)
        self.assertNotIn(session_id, [s["id"] for s in self.api.get(reverse("tutoring:sessions")).data])
        history = self.api.get(reverse("tutoring:bookings-mine")).data
        self.assertNotIn("meeting_url", history[0])

    def test_shared_code_database_uniqueness_and_local_course_preservation(self):
        Course.objects.create(code="PHYS101", title="Physics I")
        with self.assertRaises(IntegrityError), transaction.atomic():
            Course.objects.create(code=" phys101 ", title="Duplicate")
        Course.objects.create(university=self.university, code="PHYS101", title="Local physics")


class SharedMigrationTests(TransactionTestCase):
    def test_in_place_migration_preserves_links_and_nonstarter_records(self):
        executor = MigrationExecutor(connection)
        latest = executor.loader.graph.leaf_nodes()
        self.addCleanup(lambda: MigrationExecutor(connection).migrate(latest))
        before = ("tutoring", "0007_booking_rated_at_booking_rating_and_more")
        executor.migrate([before])
        apps = executor.loader.project_state([before]).apps
        University = apps.get_model("universities", "University")
        C = apps.get_model("tutoring", "Course")
        User = apps.get_model("accounts", "User")
        wpu = University.objects.create(name="William Paterson University")
        course = C.objects.create(university=wpu, code="PHYS101", title="Physics I")
        local = C.objects.create(university=wpu, code="TEST101", title="Test")
        modified = C.objects.create(university=wpu, code="CS101", title="Locally edited title")
        user = User.objects.create(email="migration@example.com")
        app = apps.get_model("tutoring", "TutorCourseApproval").objects.create(user=user, course=course,
            grade="A", supporting_explanation="Example", status="approved")
        start = timezone.now() + timedelta(days=1)
        session = apps.get_model("tutoring", "TutoringSession").objects.create(tutor=user, course=course,
            topic="Example", start_at=start, end_at=start + timedelta(hours=1), meeting_url="https://meet.google.com/example")
        booking = apps.get_model("tutoring", "Booking").objects.create(student=user, session=session)
        MigrationExecutor(connection).migrate(latest)
        self.assertIsNone(Course.objects.get(pk=course.pk).university_id)
        self.assertEqual(Course.objects.get(pk=local.pk).university_id, wpu.pk)
        self.assertEqual(Course.objects.get(pk=modified.pk).university_id, wpu.pk)
        self.assertEqual(TutorCourseApproval.objects.get(pk=app.pk).course_id, course.pk)
        self.assertEqual(Booking.objects.get(pk=booking.pk).session.course_id, course.pk)
