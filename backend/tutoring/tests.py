from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction, close_old_connections
from django.db.models.deletion import ProtectedError
from django.test import TestCase, TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from universities.eligibility import require_university_eligibility
from universities.models import University, UniversityEmailDomain, UniversityMembership
from .models import Course, TutorCourseApproval

User = get_user_model()


class TutoringFixture(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("applicant@example.com", email_verified=True)
        self.other = User.objects.create_user("other@example.com", email_verified=True)
        self.university = University.objects.create(name="Example University")
        self.other_university = University.objects.create(name="Other University")
        self.domain = UniversityEmailDomain.objects.create(university=self.university, domain="students.example.edu")
        self.membership = UniversityMembership.objects.create(
            user=self.user, university=self.university, university_email="applicant@students.example.edu",
            email_verified=True, verified_at=timezone.now(), current_student_confirmed=True,
            age_18_or_older_confirmed=True, eligibility_confirmed_at=timezone.now(),
        )
        self.course = Course.objects.create(university=self.university, code=" cs 101 ", title="Intro to Computing")
        self.api = APIClient(enforce_csrf_checks=True)
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.user)))
        self.data = {"course": self.course.pk, "grade": "A-", "supporting_explanation": "Completed the course and can explain the core topics."}
        self.applications_url = reverse("tutoring:applications")

    def application(self, **kwargs):
        return TutorCourseApproval.objects.create(
            user=kwargs.pop("user", self.user), course=kwargs.pop("course", self.course),
            grade="A-", supporting_explanation="Self-reported course experience.", **kwargs,
        )

    def post(self, data=None):
        return self.api.post(self.applications_url, self.data if data is None else data, format="json")


class TutoringModelTests(TutoringFixture):
    def test_course_normalization_defaults_and_timestamps(self):
        self.assertEqual(self.course.code, "CS 101")
        self.assertTrue(self.course.is_active)
        self.assertIsNotNone(self.course.created_at)
        self.course.code = " math 201 "
        self.course.full_clean()
        self.assertEqual(self.course.code, "MATH 201")
        self.course.save()
        self.assertGreaterEqual(self.course.updated_at, self.course.created_at)

    def test_course_code_database_uniqueness_is_per_university_and_normalized(self):
        duplicate = Course(university=self.university, code=" cs 101 ", title="Duplicate")
        with self.assertRaises(ValidationError):
            duplicate.full_clean()
        duplicate.code = " cs 101 "
        with self.assertRaises(IntegrityError), transaction.atomic():
            Course.objects.bulk_create([duplicate])
        Course.objects.create(university=self.other_university, code="cs 101", title="Other university")
        self.assertEqual(Course.objects.count(), 2)

    def test_course_protects_university_and_application_protects_course(self):
        with self.assertRaises(ProtectedError):
            self.university.delete()
        self.application()
        with self.assertRaises(ProtectedError):
            self.course.delete()

    def test_application_defaults_and_database_uniqueness(self):
        application = self.application()
        self.assertEqual(application.status, "pending")
        self.assertIsNone(application.reviewed_by)
        self.assertIsNone(application.reviewed_at)
        self.assertEqual(application.review_note, "")
        self.assertIsNotNone(application.submitted_at)
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.application()
        self.application(user=self.other)

    def test_grade_and_status_choices_are_database_constraints(self):
        for field, value in (("grade", "B"), ("status", "unknown")):
            application = TutorCourseApproval(user=self.user, course=self.course,
                grade="A", supporting_explanation="Explanation", **({"status": value} if field == "status" else {}))
            if field == "grade":
                application.grade = value
            with self.assertRaises(ValidationError):
                application.full_clean()
            with self.assertRaises(IntegrityError), transaction.atomic():
                application.save()

    def test_blank_explanation_fails_model_validation(self):
        for value in ("", " \t ", None):
            application = TutorCourseApproval(user=self.user, course=self.course, grade="A", supporting_explanation=value)
            with self.assertRaises(ValidationError):
                application.full_clean()

    def test_reviewer_deletion_preserves_application_and_applicant_deletion_cascades(self):
        application = self.application(reviewed_by=self.other)
        self.other.delete()
        application.refresh_from_db()
        self.assertIsNone(application.reviewed_by)
        self.user.delete()
        self.assertFalse(TutorCourseApproval.objects.exists())

    def test_reusable_eligibility_reads_database_not_stale_user_or_membership(self):
        self.assertEqual(require_university_eligibility(self.user).pk, self.membership.pk)
        for model, pk, field in (
            (User, self.user.pk, "is_active"), (User, self.user.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
            (University, self.university.pk, "is_active"), (UniversityEmailDomain, self.domain.pk, "is_active"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            with self.assertRaises(ValidationError):
                require_university_eligibility(self.user)
            model.objects.filter(pk=pk).update(**{field: True})
        with self.assertRaises(ValidationError):
            require_university_eligibility(self.user, university_id=self.other_university.pk)

    def test_reusable_eligibility_requires_membership_and_exact_approved_domain(self):
        for email in ("student@example.edu", "student@sub.students.example.edu", "student@students.example.edu.attacker.com"):
            UniversityMembership.objects.filter(pk=self.membership.pk).update(university_email=email)
            with self.assertRaises(ValidationError):
                require_university_eligibility(self.user)
        self.membership.delete()
        with self.assertRaises(ValidationError):
            require_university_eligibility(self.user)


class TutoringAPITests(TutoringFixture):
    def test_course_directory_keeps_courses_without_any_sessions_or_tutors(self):
        from .models import TutoringSession
        self.assertFalse(TutoringSession.objects.exists())
        self.assertFalse(TutorCourseApproval.objects.exists())
        response = self.api.get(reverse("tutoring:courses"))
        self.assertEqual(response.status_code, 200)
        self.assertIn(self.course.pk, [row["id"] for row in response.data])

    def test_course_list_is_active_only_filterable_and_has_explicit_fields(self):
        Course.objects.create(university=self.university, code="HIDDEN", title="Inactive course", is_active=False)
        other = Course.objects.create(university=self.other_university, code="BIO 101", title="Biology")
        response = self.api.get(reverse("tutoring:courses"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual({row["id"] for row in response.data}, {self.course.pk, other.pk})
        self.assertEqual(set(response.data[0]), {"id", "university", "university_name", "code", "title"})
        self.assertEqual(self.api.get(reverse("tutoring:courses"), {"university": self.university.pk}).data[0]["id"], self.course.pk)
        self.other_university.is_active = False
        self.other_university.save()
        self.assertEqual(len(self.api.get(reverse("tutoring:courses")).data), 1)
        self.assertEqual(self.api.get(reverse("tutoring:courses"), {"university": 999999}).data, [])

    def test_course_filter_rejects_invalid_ids(self):
        for value in ("abc", "", "0", "-1", str(2**64)):
            self.assertEqual(self.api.get(reverse("tutoring:courses"), {"university": value}).status_code, 400)

    def test_course_browsing_needs_jwt_but_not_university_membership(self):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.other)))
        self.assertEqual(self.api.get(reverse("tutoring:courses")).status_code, 200)
        self.assertEqual(self.api.get(self.applications_url).status_code, 403)
        self.assertEqual(self.post().status_code, 403)

    def test_missing_and_invalid_jwt_are_rejected_everywhere(self):
        for header in (None, "Bearer invalid"):
            self.api.credentials(**({} if header is None else {"HTTP_AUTHORIZATION": header}))
            self.assertEqual(self.api.get(reverse("tutoring:courses")).status_code, 401)
            self.assertEqual(self.api.get(self.applications_url).status_code, 401)
            self.assertEqual(self.post().status_code, 401)

    def test_creation_is_pending_owned_and_audit_fields_are_server_managed(self):
        before = timezone.now()
        response = self.post()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(set(response.data), {"id", "course", "grade", "supporting_explanation", "status", "submitted_at", "reviewed_at", "review_note"})
        application = TutorCourseApproval.objects.get()
        self.assertEqual(application.user_id, self.user.pk)
        self.assertEqual(application.status, "pending")
        self.assertIsNone(application.reviewed_by)
        self.assertIsNone(application.reviewed_at)
        self.assertGreaterEqual(application.submitted_at, before)
        self.assertEqual(self.api.get(self.applications_url).data, [response.data])

    def test_all_supported_grades_can_be_submitted(self):
        for index, grade in enumerate(("B+", "A-", "A", "A+")):
            course = Course.objects.create(university=self.university, code=f"GRADE {index}", title="Grade test")
            self.assertEqual(self.post({**self.data, "course": course.pk, "grade": grade}).status_code, 201)

    def test_required_inputs_invalid_grades_and_blank_explanations(self):
        for field in self.data:
            self.assertEqual(self.post({key: value for key, value in self.data.items() if key != field}).status_code, 400)
        for grade in ("B", "C", "a", "", None):
            self.assertEqual(self.post({**self.data, "grade": grade}).status_code, 400)
        for explanation in ("", " \t ", None):
            self.assertEqual(self.post({**self.data, "supporting_explanation": explanation}).status_code, 400)
        self.assertFalse(TutorCourseApproval.objects.exists())

    def test_inactive_unknown_and_mismatched_courses_are_rejected(self):
        self.course.is_active = False
        self.course.save()
        self.assertEqual(self.post().status_code, 400)
        other_course = Course.objects.create(university=self.other_university, code="OTHER", title="Other")
        for course_id in (other_course.pk, 999999):
            self.assertEqual(self.post({**self.data, "course": course_id}).status_code, 400)

    def test_no_ownership_status_review_or_timestamp_injection(self):
        for field, value in {
            "user": self.other.pk, "user_id": self.other.pk, "id": 100,
            "status": "approved", "reviewed_by": self.other.pk, "review_note": "Override",
            "reviewed_at": "2026-01-01T00:00:00Z", "submitted_at": "2026-01-01T00:00:00Z",
        }.items():
            self.assertEqual(self.post({**self.data, field: value}).status_code, 400)
        self.assertFalse(TutorCourseApproval.objects.exists())

    def test_get_never_lists_another_users_applications(self):
        own = self.application()
        self.application(user=self.other)
        response = self.api.get(self.applications_url, {"user": self.other.pk})
        self.assertEqual([row["id"] for row in response.data], [own.pk])

    def test_eligibility_is_rechecked_for_get_and_post_after_token_issuance(self):
        for model, pk, field in (
            (User, self.user.pk, "is_active"), (User, self.user.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
            (University, self.university.pk, "is_active"), (UniversityEmailDomain, self.domain.pk, "is_active"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            expected = 401 if model is User else 403
            self.assertEqual(self.api.get(self.applications_url).status_code, expected)
            self.assertEqual(self.post().status_code, expected)
            model.objects.filter(pk=pk).update(**{field: True})

    def test_duplicate_pending_approved_or_rejected_application_is_not_resubmitted(self):
        application = self.application()
        for status in ("pending", "approved", "rejected"):
            TutorCourseApproval.objects.filter(pk=application.pk).update(status=status)
            self.assertEqual(self.post().status_code, 400)
        self.assertEqual(TutorCourseApproval.objects.count(), 1)

    def test_database_uniqueness_race_is_controlled_and_transaction_recovers(self):
        original = TutorCourseApproval.full_clean

        def validate_then_compete(application, *args, **kwargs):
            original(application, *args, **kwargs)
            self.application()

        with patch.object(TutorCourseApproval, "full_clean", autospec=True, side_effect=validate_then_compete):
            self.assertEqual(self.post().status_code, 400)
        # This deterministic fixture inserted its competing row inside the
        # endpoint's outer transaction, so the overall failed request rolls
        # that fixture row back too. No partial request writes should survive.
        self.assertEqual(TutorCourseApproval.objects.count(), 0)
        self.assertEqual(self.api.get(self.applications_url).status_code, 200)

    def test_eligibility_is_revalidated_inside_submission_transaction(self):
        with patch("tutoring.serializers.require_university_eligibility", side_effect=ValidationError("Eligibility changed")):
            self.assertEqual(self.post().status_code, 400)
        self.assertFalse(TutorCourseApproval.objects.exists())

    def test_course_writes_and_application_edits_are_unavailable(self):
        self.assertEqual(self.api.post(reverse("tutoring:courses"), {}, format="json").status_code, 405)
        for method in (self.api.put, self.api.patch, self.api.delete):
            self.assertEqual(method(self.applications_url, {}, format="json").status_code, 405)


class TutoringAdminTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.reviewer = User.objects.create_user("reviewer@example.com", is_staff=True)
        self.reviewer.user_permissions.add(Permission.objects.get(
            content_type__app_label="tutoring", codename="change_tutorcourseapproval"))
        self.application_record = self.application()
        self.change_url = reverse("admin:tutoring_tutorcourseapproval_change", args=[self.application_record.pk])
        self.client.force_login(self.reviewer)

    def review(self, status="approved", **kwargs):
        return self.client.post(self.change_url, {"status": status, "review_note": "Reviewed the self-reported explanation.", "_save": "Save", **kwargs})

    def test_only_authorized_staff_can_approve(self):
        self.user.is_staff = True
        self.user.save()
        self.client.force_login(self.user)
        self.assertEqual(self.review().status_code, 403)
        self.application_record.refresh_from_db()
        self.assertEqual(self.application_record.status, "pending")

    def test_admin_approval_records_reviewer_and_server_time_without_changing_evidence(self):
        before = timezone.now()
        response = self.review(reviewed_by=self.other.pk, reviewed_at="2000-01-01T00:00:00Z", user=self.other.pk, grade="B+")
        self.assertEqual(response.status_code, 302)
        self.application_record.refresh_from_db()
        self.assertEqual(self.application_record.status, "approved")
        self.assertEqual(self.application_record.reviewed_by_id, self.reviewer.pk)
        self.assertGreaterEqual(self.application_record.reviewed_at, before)
        self.assertEqual(self.application_record.user_id, self.user.pk)
        self.assertEqual(self.application_record.grade, "A-")
        self.assertTrue(self.application_record.review_note)

    def test_admin_rejection_is_audited(self):
        self.assertEqual(self.review(status="rejected").status_code, 302)
        self.application_record.refresh_from_db()
        self.assertEqual(self.application_record.status, "rejected")
        self.assertEqual(self.application_record.reviewed_by_id, self.reviewer.pk)
        self.assertIsNotNone(self.application_record.reviewed_at)

    def test_admin_disallows_approval_when_eligibility_or_course_is_lost(self):
        for model, pk, field in (
            (User, self.user.pk, "is_active"), (User, self.user.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
            (University, self.university.pk, "is_active"), (UniversityEmailDomain, self.domain.pk, "is_active"),
            (Course, self.course.pk, "is_active"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            self.assertEqual(self.review().status_code, 200)
            self.application_record.refresh_from_db()
            self.assertEqual(self.application_record.status, "pending")
            self.assertIsNone(self.application_record.reviewed_at)
            model.objects.filter(pk=pk).update(**{field: True})

    def test_admin_disallows_university_mismatch(self):
        Course.objects.filter(pk=self.course.pk).update(university=self.other_university)
        self.assertEqual(self.review().status_code, 200)
        self.application_record.refresh_from_db()
        self.assertEqual(self.application_record.status, "pending")

    def test_admin_rechecks_eligibility_during_save_after_valid_form(self):
        with patch("tutoring.admin.require_university_eligibility", side_effect=ValidationError("Changed eligibility")):
            self.assertEqual(self.review().status_code, 302)
        self.application_record.refresh_from_db()
        self.assertEqual(self.application_record.status, "pending")
        self.assertIsNone(self.application_record.reviewed_at)

    def test_admin_cannot_create_delete_or_reset_reviewed_application(self):
        self.assertEqual(self.client.get(reverse("admin:tutoring_tutorcourseapproval_add")).status_code, 403)
        self.assertEqual(self.client.get(reverse("admin:tutoring_tutorcourseapproval_delete", args=[self.application_record.pk])).status_code, 403)
        self.assertEqual(self.review().status_code, 302)
        self.assertEqual(self.review(status="pending").status_code, 302)
        self.application_record.refresh_from_db()
        self.assertEqual(self.application_record.status, "approved")


class TutoringConcurrencyTests(TransactionTestCase):
    def test_concurrent_submissions_save_one_application_and_reject_duplicate(self):
        user = User.objects.create_user("concurrent@example.com", email_verified=True)
        university = University.objects.create(name="Concurrent University")
        UniversityEmailDomain.objects.create(university=university, domain="students.example.edu")
        UniversityMembership.objects.create(
            user=user, university=university, university_email="concurrent@students.example.edu",
            email_verified=True, current_student_confirmed=True, age_18_or_older_confirmed=True,
        )
        course = Course.objects.create(university=university, code="CS 101", title="Intro")
        access = str(AccessToken.for_user(user))
        url = reverse("tutoring:applications")

        def submit():
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + access)
                return client.post(url, {"course": course.pk, "grade": "A",
                    "supporting_explanation": "Self-reported experience."}, format="json").status_code
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(lambda _: submit(), range(2)))
        self.assertEqual(sorted(results), [201, 400])
        self.assertEqual(TutorCourseApproval.objects.count(), 1)
