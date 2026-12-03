from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta, timezone as datetime_timezone
from threading import Barrier
from unittest.mock import patch

from django.contrib import admin
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, close_old_connections, connection, transaction
from django.db.models.deletion import ProtectedError
from django.test import TransactionTestCase
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from universities.models import University, UniversityEmailDomain, UniversityMembership
from .models import Course, TutorCourseApproval, TutoringSession
from .tests import TutoringFixture

User = get_user_model()
BROWSE_FIELDS = {"id", "tutor", "tutor_name", "course", "course_code", "course_title",
                 "university", "university_name", "topic", "description", "start_at", "end_at", "status", "session_type", "capacity"}


class SessionTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.approval = self.application(status="approved")
        self.now = timezone.now()
        self.start = self.now + timedelta(days=2)
        self.url = reverse("tutoring:sessions")
        self.mine_url = reverse("tutoring:sessions-mine")
        self.session_data = {
            "course": self.course.pk, "topic": " Intro to algorithms ",
            "start_at": self.start.isoformat(), "end_at": (self.start + timedelta(minutes=60)).isoformat(),
            "meeting_url": "https://meet.google.com/example-only",
        }

    def submit(self, **changes):
        return self.api.post(self.url, {**self.session_data, **changes}, format="json")

    def session(self, **changes):
        data = {"tutor": self.user, "course": self.course, "topic": "Algorithms", "start_at": self.start,
                "end_at": self.start + timedelta(minutes=60), "meeting_url": "https://meet.google.com/private-example"}
        data.update(changes)
        return TutoringSession.objects.create(**data)

    def test_create_derives_owner_and_status_and_returns_private_owner_fields(self):
        response = self.submit()
        self.assertEqual(response.status_code, 201)
        row = TutoringSession.objects.get()
        self.assertEqual(row.tutor_id, self.user.pk)
        self.assertEqual(row.status, "scheduled")
        self.assertEqual(row.topic, "Intro to algorithms")
        self.assertEqual(row.description, "")
        self.assertEqual(set(response.data), BROWSE_FIELDS | {"created_at", "updated_at", "cancellation_reason", "cancelled_at"})
        self.assertEqual(row.meeting_url, self.session_data["meeting_url"])
        self.assertIsNotNone(row.created_at)
        self.assertIsNotNone(row.updated_at)
        self.assertEqual(response["Cache-Control"], "no-store")

    def test_required_fields_and_blank_topic(self):
        for field in self.session_data:
            body = {key: value for key, value in self.session_data.items() if key != field}
            self.assertEqual(self.api.post(self.url, body, format="json").status_code, 400)
        for topic in ("", " \t ", None):
            self.assertEqual(self.submit(topic=topic).status_code, 400)
        self.assertFalse(TutoringSession.objects.exists())

    def test_client_cannot_set_owner_status_or_extra_fields(self):
        for field, value in {"tutor": self.other.pk, "tutor_id": self.other.pk, "status": "cancelled",
                             "id": 55, "created_at": self.start.isoformat(), "capacity": 5}.items():
            self.assertEqual(self.submit(**{field: value}).status_code, 400)
        self.assertFalse(TutoringSession.objects.exists())

    def test_all_endpoints_require_valid_jwt(self):
        for header in (None, "Bearer invalid"):
            self.api.credentials(**({} if header is None else {"HTTP_AUTHORIZATION": header}))
            for url in (self.url, self.mine_url):
                self.assertEqual(self.api.get(url).status_code, 401)
            self.assertEqual(self.submit().status_code, 401)

    def test_browse_and_create_require_current_eligibility_but_mine_keeps_history(self):
        row = self.session()
        for model, pk, field in (
            (UniversityMembership, self.membership.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
            (University, self.university.pk, "is_active"), (UniversityEmailDomain, self.domain.pk, "is_active"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            self.assertEqual(self.api.get(self.url).status_code, 403)
            self.assertEqual(self.submit().status_code, 403)
            history = self.api.get(self.mine_url)
            self.assertEqual(history.status_code, 200)
            self.assertEqual([item["id"] for item in history.data], [row.pk])
            model.objects.filter(pk=pk).update(**{field: True})

    def test_lost_account_eligibility_is_still_rejected_by_jwt_for_history(self):
        for field in ("is_active", "email_verified"):
            User.objects.filter(pk=self.user.pk).update(**{field: False})
            self.assertEqual(self.api.get(self.mine_url).status_code, 401)
            self.assertEqual(self.submit().status_code, 401)
            User.objects.filter(pk=self.user.pk).update(**{field: True})

    def test_missing_pending_rejected_or_other_course_approval_cannot_create(self):
        for status in ("pending", "rejected"):
            TutorCourseApproval.objects.filter(pk=self.approval.pk).update(status=status)
            self.assertEqual(self.submit().status_code, 400)
        self.approval.delete()
        self.assertEqual(self.submit().status_code, 400)
        other_course = Course.objects.create(university=self.university, code="OTHER", title="Other")
        self.application(course=other_course, status="approved")
        self.assertEqual(self.submit().status_code, 400)

    def test_inactive_unknown_and_other_university_courses_cannot_create(self):
        Course.objects.filter(pk=self.course.pk).update(is_active=False)
        self.assertEqual(self.submit().status_code, 400)
        self.assertEqual(self.submit(course=999999).status_code, 400)
        other = Course.objects.create(university=self.other_university, code="OTHER", title="Other")
        self.application(course=other, status="approved")
        self.assertEqual(self.submit(course=other.pk).status_code, 400)

    def test_duration_30_and_90_minutes_are_inclusive(self):
        for index, minutes in enumerate((30, 90)):
            start = self.start + timedelta(days=index)
            response = self.submit(start_at=start.isoformat(), end_at=(start + timedelta(minutes=minutes)).isoformat())
            self.assertEqual(response.status_code, 201)
            row = TutoringSession.objects.get(pk=response.data["id"])
            self.assertEqual(row.end_at - row.start_at, timedelta(minutes=minutes))
            self.assertNotIn("meeting_url", response.data)

    def test_invalid_duration_and_end_order(self):
        for seconds in (-1800, -1, 0, 1, 1799, 5401):
            with self.subTest(seconds=seconds):
                response = self.submit(end_at=(self.start + timedelta(seconds=seconds)).isoformat())
                self.assertEqual(response.status_code, 400)
                message = ("End time must be after the start time." if seconds <= 0
                           else "Sessions must be 30–90 minutes long.")
                self.assertEqual(response.data, {"end_at": [message]})
                self.assertNotIn("session_end_after_start", str(response.data))
        self.assertFalse(TutoringSession.objects.exists())

    def test_model_time_errors_are_field_specific_without_constraint_names(self):
        for minutes, message in ((0, "End time must be after the start time."),
                                 (-1, "End time must be after the start time."),
                                 (29, "Sessions must be 30–90 minutes long."),
                                 (91, "Sessions must be 30–90 minutes long.")):
            row = TutoringSession(tutor=self.user, course=self.course, topic="Topic", start_at=self.start,
                end_at=self.start + timedelta(minutes=minutes), meeting_url=self.session_data["meeting_url"])
            with self.assertRaises(ValidationError) as caught:
                row.full_clean()
            self.assertEqual(caught.exception.message_dict, {"end_at": [message]})

    def test_unexpected_model_constraint_details_are_not_returned_by_api(self):
        error = ValidationError({"__all__": ['Constraint "internal_constraint_name" is violated.']})
        with patch("tutoring.sessions.TutoringSession.full_clean", side_effect=error):
            response = self.submit()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data, {"non_field_errors": ["Check the session details and try again."]})
        self.assertFalse(TutoringSession.objects.exists())

    def test_start_must_be_strictly_future_including_recheck_after_lock(self):
        with patch("tutoring.sessions.timezone.now", return_value=self.now):
            for start in (self.now, self.now - timedelta(minutes=1)):
                self.assertEqual(self.submit(start_at=start.isoformat(), end_at=(start + timedelta(minutes=30)).isoformat()).status_code, 400)
        with patch("tutoring.sessions.timezone.now", return_value=self.start):
            self.assertEqual(self.submit().status_code, 400)

    def test_datetimes_must_include_timezone_and_offsets_are_supported(self):
        for field in ("start_at", "end_at"):
            self.assertEqual(self.submit(**{field: "2030-01-02T12:00:00"}).status_code, 400)
        offset_start = self.start.astimezone(datetime_timezone(timedelta(hours=-5)))
        self.assertEqual(self.submit(start_at=offset_start.isoformat(),
            end_at=(offset_start + timedelta(minutes=60)).isoformat()).status_code, 201)

    def test_meet_url_rejects_other_hosts_credentials_ports_and_empty_paths(self):
        invalid = (
            "", "http://meet.google.com/example", "https://evil.example/meeting",
            "https://meet.google.com.evil.example/meeting", "https://sub.meet.google.com/meeting",
            "https://meet.google.com./meeting", "https://user@meet.google.com/meeting",
            "https://user:secret@meet.google.com/meeting", "https://meet.google.com:443/meeting",
            "https://meet.google.com:8443/meeting", "https://meet.google.com", "https://meet.google.com/",
            "https://meet.google.com/?meeting=x", "https://meet.google.com/%20", "https://meet.google.com/a b",
        )
        for value in invalid:
            self.assertEqual(self.submit(meeting_url=value).status_code, 400)
        self.assertFalse(TutoringSession.objects.exists())

    def test_nonempty_meet_path_with_query_is_accepted_without_google_contact(self):
        self.assertEqual(self.submit(meeting_url="https://meet.google.com/not-an-existing-meeting?example=1").status_code, 201)

    def test_overlap_and_under_15_minute_gaps_are_rejected_in_both_directions(self):
        self.session()
        for start_minutes, end_minutes in ((0, 60), (10, 40), (-10, 70), (30, 90), (-40, -10), (70, 100), (74, 104), (-44, -14)):
            self.assertEqual(self.submit(start_at=(self.start + timedelta(minutes=start_minutes)).isoformat(),
                end_at=(self.start + timedelta(minutes=end_minutes)).isoformat()).status_code, 400)
        self.assertEqual(TutoringSession.objects.count(), 1)

    def test_exactly_15_minutes_gap_is_valid_before_and_after(self):
        original = self.session()
        for start_minutes, end_minutes in ((-45, -15), (75, 105)):
            self.assertEqual(self.submit(start_at=(self.start + timedelta(minutes=start_minutes)).isoformat(),
                end_at=(self.start + timedelta(minutes=end_minutes)).isoformat()).status_code, 201)
            # Check each boundary with one existing session, independently of
            # the new two-per-day capacity rule.
            TutoringSession.objects.exclude(pk=original.pk).delete()

    def test_one_second_short_of_gap_is_rejected(self):
        self.session()
        start = self.start + timedelta(minutes=75, seconds=-1)
        self.assertEqual(self.submit(start_at=start.isoformat(), end_at=(start + timedelta(minutes=30)).isoformat()).status_code, 400)

    def test_schedule_conflict_is_per_tutor_across_courses(self):
        self.session()
        course = Course.objects.create(university=self.university, code="SECOND", title="Second")
        self.application(course=course, status="approved")
        self.assertEqual(self.submit(course=course.pk).status_code, 400)
        UniversityMembership.objects.create(user=self.other, university=self.university,
            university_email="other@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.application(user=self.other, status="approved")
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.other)))
        self.assertEqual(self.submit().status_code, 201)

    def test_cancelled_sessions_do_not_block_and_history_includes_past_cancelled(self):
        cancelled = self.session(status="cancelled")
        historical = self.session(start_at=self.now - timedelta(days=1), end_at=self.now - timedelta(days=1, minutes=-60))
        self.assertEqual(self.submit().status_code, 201)
        browse = self.api.get(self.url)
        self.assertEqual(len(browse.data), 1)
        mine = self.api.get(self.mine_url)
        self.assertEqual(len(mine.data), 3)
        self.assertTrue({cancelled.pk, historical.pk}.issubset({row["id"] for row in mine.data}))

    def test_history_survives_approval_course_and_domain_changes(self):
        row = self.session()
        self.approval.delete()
        Course.objects.filter(pk=self.course.pk).update(is_active=False)
        self.domain.delete()
        response = self.api.get(self.mine_url, {"tutor": self.other.pk})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [row.pk])
        self.assertNotIn("meeting_url", response.data[0])

    def test_cross_university_browsing_has_exact_filters_and_no_private_fields(self):
        own = self.session()
        domain = UniversityEmailDomain.objects.create(university=self.other_university, domain="students.other.edu")
        UniversityMembership.objects.create(user=self.other, university=self.other_university,
            university_email="other@" + domain.domain, email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        other_course = Course.objects.create(university=self.other_university, code="CS 101", title=self.course.title)
        self.application(user=self.other, course=other_course, status="approved")
        other_session = self.session(tutor=self.other, course=other_course)
        response = self.api.get(self.url)
        self.assertEqual({row["id"] for row in response.data}, {own.pk, other_session.pk})
        for row in response.data:
            self.assertEqual(set(row), BROWSE_FIELDS | {"tutor_rating_average", "tutor_rating_count", "confirmed_seats"})
            self.assertNotIn("@", row["tutor_name"])
            self.assertNotIn("meet.google.com", str(row))
        self.assertEqual([row["id"] for row in self.api.get(self.url, {"course": self.course.pk}).data], [own.pk])
        self.assertEqual([row["id"] for row in self.api.get(self.url, {"university": self.other_university.pk}).data], [other_session.pk])
        self.assertEqual(self.api.get(self.url, {"course": self.course.pk, "university": self.other_university.pk}).data, [])
        self.assertEqual([row["id"] for row in self.api.get(self.mine_url, {"tutor": self.other.pk}).data], [own.pk])

    def test_browse_rechecks_tutor_validity_independently_of_viewer(self):
        UniversityEmailDomain.objects.create(university=self.other_university, domain="students.other.edu")
        UniversityMembership.objects.create(user=self.other, university=self.other_university,
            university_email="viewer@students.other.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.other)))
        self.session()
        self.assertEqual(len(self.api.get(self.url).data), 1)
        for model, pk, field in (
            (User, self.user.pk, "is_active"), (User, self.user.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
            (University, self.university.pk, "is_active"), (UniversityEmailDomain, self.domain.pk, "is_active"),
            (Course, self.course.pk, "is_active"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            self.assertEqual(self.api.get(self.url).data, [])
            model.objects.filter(pk=pk).update(**{field: True})
        TutorCourseApproval.objects.filter(pk=self.approval.pk).update(status="rejected")
        self.assertEqual(self.api.get(self.url).data, [])
        TutorCourseApproval.objects.filter(pk=self.approval.pk).update(status="approved")
        UniversityMembership.objects.filter(pk=self.membership.pk).update(university=self.other_university)
        self.assertEqual(self.api.get(self.url).data, [])

    def test_browse_rejects_unapproved_tutor_domain_and_hides_ongoing_session(self):
        self.session(start_at=self.now - timedelta(minutes=5), end_at=self.now + timedelta(minutes=55))
        self.assertEqual(self.api.get(self.url).data, [])
        self.session()
        UniversityMembership.objects.filter(pk=self.membership.pk).update(university_email="tutor@sub.students.example.edu")
        # Owner history remains readable, but the viewer also needs eligibility.
        self.assertEqual(self.api.get(self.url).status_code, 403)
        self.assertEqual(len(self.api.get(self.mine_url).data), 2)

    def test_invalid_filter_ids_are_controlled(self):
        for field in ("course", "university"):
            for value in ("abc", "", "0", "-1", str(2**64)):
                self.assertEqual(self.api.get(self.url, {field: value}).status_code, 400)
            self.assertEqual(self.api.get(self.url, {field: 999999}).data, [])

    def test_browse_query_count_does_not_grow_per_session(self):
        self.session()
        with CaptureQueriesContext(connection) as baseline:
            self.assertEqual(len(self.api.get(self.url).data), 1)
        for index in range(1, 11):
            self.session(start_at=self.start + timedelta(days=index), end_at=self.start + timedelta(days=index, minutes=60))
        with CaptureQueriesContext(connection) as many:
            self.assertEqual(len(self.api.get(self.url).data), 11)
        self.assertEqual(len(many), len(baseline))

    def test_tutor_full_name_is_public_and_empty_name_never_falls_back_to_email(self):
        self.session()
        self.assertEqual(self.api.get(self.url).data[0]["tutor_name"], "Tutor")
        User.objects.filter(pk=self.user.pk).update(first_name="Example", last_name="Tutor")
        self.assertEqual(self.api.get(self.url).data[0]["tutor_name"], "Example Tutor")

    def test_model_validation_and_database_status_and_end_constraints(self):
        row = TutoringSession(tutor=self.user, course=self.course, topic="Topic",
            start_at=self.start.replace(tzinfo=None), end_at=(self.start + timedelta(minutes=60)).replace(tzinfo=None),
            meeting_url=self.session_data["meeting_url"])
        with self.assertRaises(ValidationError):
            row.full_clean()
        for changes in ({"status": "unknown"}, {"end_at": self.start}, {"end_at": self.start - timedelta(minutes=1)}):
            with self.assertRaises(IntegrityError), transaction.atomic():
                self.session(**changes)
        self.session()
        with self.assertRaises(ProtectedError):
            self.course.delete()

    def test_admin_cannot_edit_or_add_but_allows_individual_delete_confirmation(self):
        row = self.session()
        reviewer = User.objects.create_superuser("reviewer@example.com")
        self.client.force_login(reviewer)
        change = reverse("admin:tutoring_tutoringsession_change", args=[row.pk])
        self.assertEqual(self.client.get(change).status_code, 200)
        self.assertEqual(self.client.post(change, {"topic": "Changed"}).status_code, 403)
        self.assertEqual(self.client.get(reverse("admin:tutoring_tutoringsession_add")).status_code, 403)
        self.assertEqual(self.client.get(reverse("admin:tutoring_tutoringsession_delete", args=[row.pk])).status_code, 200)
        row.refresh_from_db()
        self.assertEqual(row.topic, "Algorithms")
        self.assertIsNone(admin.site._registry[TutoringSession].actions)

    def test_no_edit_delete_or_cancellation_endpoints(self):
        for method in (self.api.put, self.api.patch, self.api.delete):
            self.assertEqual(method(self.url, {}, format="json").status_code, 405)
        self.assertEqual(self.api.post(self.mine_url, {}, format="json").status_code, 405)

    def test_eligibility_and_approval_are_rechecked_inside_creation(self):
        with patch("tutoring.sessions.require_university_eligibility", side_effect=ValidationError("Eligibility changed")):
            self.assertEqual(self.submit().status_code, 400)
        self.assertFalse(TutoringSession.objects.exists())


class SessionConcurrencyTests(TransactionTestCase):
    def check_concurrent(self, different_courses):
        user = User.objects.create_user("concurrent@example.com", email_verified=True)
        university = University.objects.create(name="Concurrent University")
        UniversityEmailDomain.objects.create(university=university, domain="students.example.edu")
        UniversityMembership.objects.create(user=user, university=university,
            university_email="tutor@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        course = Course.objects.create(university=university, code="CS101", title="Computing")
        second = Course.objects.create(university=university, code="CS102", title="More Computing") if different_courses else course
        for item in {course, second}:
            TutorCourseApproval.objects.create(user=user, course=item, grade="A", supporting_explanation="Self-reported", status="approved")
        access = str(AccessToken.for_user(user))
        start = timezone.now() + timedelta(days=2)
        barrier = Barrier(2)

        def submit(course_id):
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + access)
                barrier.wait(timeout=10)
                return client.post(reverse("tutoring:sessions"), {
                    "course": course_id, "topic": "Concurrent session", "start_at": start.isoformat(),
                    "end_at": (start + timedelta(minutes=30)).isoformat(),
                    "meeting_url": "https://meet.google.com/concurrency-example",
                }, format="json").status_code
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            statuses = list(executor.map(submit, (course.pk, second.pk)))
        self.assertEqual(sorted(statuses), [201, 400])
        self.assertEqual(TutoringSession.objects.count(), 1)

    def test_concurrent_conflicts_same_course(self):
        self.check_concurrent(different_courses=False)

    def test_concurrent_conflicts_different_courses(self):
        self.check_concurrent(different_courses=True)
