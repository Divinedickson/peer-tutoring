from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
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
from .models import Booking, Course, TutorCourseApproval, TutoringSession
from .tests import TutoringFixture

User = get_user_model()
PUBLIC_BOOKING_FIELDS = {"id", "session", "status", "session_status", "course", "course_code", "course_title",
    "tutor", "tutor_name", "topic", "start_at", "end_at", "created_at", "updated_at", "cancelled_at", "session_type", "capacity",
    "student_attendance_confirmed_at", "tutor_attendance_confirmed_at", "attendance_confirmed", "can_confirm_attendance",
    "rating", "rated_at", "can_rate"}


class BookingTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.tutor = self.other
        self.tutor_domain = UniversityEmailDomain.objects.create(university=self.other_university, domain="students.other.edu")
        self.tutor_membership = UniversityMembership.objects.create(user=self.tutor, university=self.other_university,
            university_email="mentor@students.other.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.book_course = Course.objects.create(university=self.other_university, code="TUTOR101", title="Subject")
        self.tutor_approval = self.application(user=self.tutor, course=self.book_course, status="approved")
        self.start = timezone.now() + timedelta(days=2)
        self.target = self.make_session()
        self.url = reverse("tutoring:bookings")
        self.mine = reverse("tutoring:bookings-mine")

    def make_session(self, **changes):
        values = {"tutor": self.tutor, "course": self.book_course, "topic": "Example topic",
            "start_at": self.start, "end_at": self.start + timedelta(minutes=60),
            "meeting_url": "https://meet.google.com/booking-example"}
        values.update(changes)
        return TutoringSession.objects.create(**values)

    def book(self, session=None, **changes):
        return self.api.post(self.url, {"session": (session or self.target).pk, **changes}, format="json")

    def new_student(self):
        user = User.objects.create_user("student2@example.com", email_verified=True)
        UniversityMembership.objects.create(user=user, university=self.university,
            university_email="student2@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        return user

    def authenticate(self, user):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))

    def test_success_is_owned_confirmed_and_cross_university(self):
        response = self.book()
        self.assertEqual(response.status_code, 201)
        row = Booking.objects.get()
        self.assertEqual(row.student_id, self.user.pk)
        self.assertEqual(row.session_id, self.target.pk)
        self.assertEqual(row.status, "confirmed")
        self.assertIsNone(row.cancelled_at)
        self.assertNotEqual(self.membership.university_id, self.tutor_membership.university_id)
        self.assertEqual(set(response.data), PUBLIC_BOOKING_FIELDS | {"meeting_url"})
        self.assertEqual(response.data["meeting_url"], self.target.meeting_url)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertNotIn("@", response.data["tutor_name"])
        self.assertEqual(self.api.get(self.mine).data, [response.data])

    def test_only_session_input_is_accepted(self):
        for field, value in {"student": self.tutor.pk, "student_id": self.tutor.pk,
            "status": "cancelled", "cancelled_at": self.start.isoformat(), "id": 9,
            "created_at": self.start.isoformat(), "updated_at": self.start.isoformat()}.items():
            self.assertEqual(self.book(**{field: value}).status_code, 400)
        for data in ({}, {"session": None}, {"session": "abc"}, {"session": 0}, {"session": 999999}, {"session": 2**64}):
            self.assertEqual(self.api.post(self.url, data, format="json").status_code, 400)
        self.assertFalse(Booking.objects.exists())

    def test_authentication_is_required_for_create_and_history(self):
        for header in (None, "Bearer invalid"):
            self.api.credentials(**({} if header is None else {"HTTP_AUTHORIZATION": header}))
            self.assertEqual(self.book().status_code, 401)
            self.assertEqual(self.api.get(self.mine).status_code, 401)

    def test_self_booking_is_rejected(self):
        self.authenticate(self.tutor)
        self.assertEqual(self.book().status_code, 400)
        self.assertFalse(Booking.objects.exists())

    def test_missing_student_membership_rejects_creation_but_history_stays_visible(self):
        self.membership.delete()
        self.assertEqual(self.book().status_code, 400)
        self.assertEqual(self.api.get(self.mine).status_code, 200)

    def test_student_eligibility_rechecked_and_history_withholds_link(self):
        self.assertEqual(self.book().status_code, 201)
        later = self.make_session(start_at=self.start + timedelta(days=1), end_at=self.start + timedelta(days=1, minutes=60))
        for model, pk, field in (
            (UniversityMembership, self.membership.pk, "email_verified"),
            (UniversityMembership, self.membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.membership.pk, "age_18_or_older_confirmed"),
            (University, self.university.pk, "is_active"), (UniversityEmailDomain, self.domain.pk, "is_active"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            self.assertEqual(self.book(later).status_code, 400)
            history = self.api.get(self.mine)
            self.assertEqual(history.status_code, 200)
            self.assertEqual(len(history.data), 1)
            self.assertNotIn("meeting_url", history.data[0])
            model.objects.filter(pk=pk).update(**{field: True})

    def test_tutor_eligibility_approval_and_course_are_current_for_booking_and_link(self):
        self.assertEqual(self.book().status_code, 201)
        later = self.make_session(start_at=self.start + timedelta(days=1), end_at=self.start + timedelta(days=1, minutes=60))
        for model, pk, field in (
            (User, self.tutor.pk, "is_active"), (User, self.tutor.pk, "email_verified"),
            (UniversityMembership, self.tutor_membership.pk, "email_verified"),
            (UniversityMembership, self.tutor_membership.pk, "current_student_confirmed"),
            (UniversityMembership, self.tutor_membership.pk, "age_18_or_older_confirmed"),
            (University, self.other_university.pk, "is_active"), (UniversityEmailDomain, self.tutor_domain.pk, "is_active"),
            (Course, self.book_course.pk, "is_active"),
        ):
            model.objects.filter(pk=pk).update(**{field: False})
            self.assertEqual(self.book(later).status_code, 400)
            history = self.api.get(self.mine)
            self.assertEqual(history.status_code, 200)
            self.assertNotIn("meeting_url", history.data[0])
            model.objects.filter(pk=pk).update(**{field: True})
        TutorCourseApproval.objects.filter(pk=self.tutor_approval.pk).update(status="rejected")
        self.assertEqual(self.book(later).status_code, 400)
        self.assertNotIn("meeting_url", self.api.get(self.mine).data[0])

    def test_tutor_membership_must_match_course_and_domains_are_exact(self):
        UniversityMembership.objects.filter(pk=self.tutor_membership.pk).update(university=self.university)
        self.assertEqual(self.book().status_code, 400)
        UniversityMembership.objects.filter(pk=self.tutor_membership.pk).update(
            university=self.other_university, university_email="mentor@sub.students.other.edu")
        self.assertEqual(self.book().status_code, 400)
        UniversityMembership.objects.filter(pk=self.tutor_membership.pk).update(university_email="mentor@students.other.edu")
        UniversityMembership.objects.filter(pk=self.membership.pk).update(university_email="student@sub.students.example.edu")
        self.assertEqual(self.book().status_code, 400)

    def test_past_current_or_cancelled_session_is_not_bookable(self):
        with patch("tutoring.bookings.timezone.now", return_value=self.start):
            self.assertEqual(self.book().status_code, 400)
        TutoringSession.objects.filter(pk=self.target.pk).update(start_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.book().status_code, 400)
        TutoringSession.objects.filter(pk=self.target.pk).update(start_at=self.start, status="cancelled")
        self.assertEqual(self.book().status_code, 400)

    def test_filled_session_rejects_duplicate_and_other_student_and_disappears_from_browse(self):
        self.assertIn(self.target.pk, [row["id"] for row in self.api.get(reverse("tutoring:sessions")).data])
        self.assertEqual(self.book().status_code, 201)
        self.assertEqual(self.book().status_code, 400)
        self.authenticate(self.new_student())
        self.assertEqual(self.book().status_code, 400)
        self.assertNotIn(self.target.pk, [row["id"] for row in self.api.get(reverse("tutoring:sessions")).data])
        self.assertEqual(Booking.objects.count(), 1)
        self.authenticate(self.tutor)
        mine = self.api.get(reverse("tutoring:sessions-mine"))
        self.assertEqual([row["id"] for row in mine.data], [self.target.pk])
        self.assertIn("meeting_url", mine.data[0])

    def test_confirmed_booking_conflicts_and_exact_15_minute_gaps_both_directions(self):
        self.assertEqual(self.book().status_code, 201)
        for index, (begin, end, expected) in enumerate((
            (0, 60, 400), (10, 40, 400), (-10, 70, 400), (-44, -14, 400),
            (74, 104, 400), (-45, -15, 201), (75, 105, 201),
        )):
            candidate = self.make_session(start_at=self.start + timedelta(minutes=begin), end_at=self.start + timedelta(minutes=end), topic=f"Candidate {index}")
            self.assertEqual(self.book(candidate).status_code, expected)

    def test_gap_one_second_under_15_minutes_is_rejected(self):
        self.assertEqual(self.book().status_code, 201)
        start = self.start + timedelta(minutes=75, seconds=-1)
        candidate = self.make_session(start_at=start, end_at=start + timedelta(minutes=30))
        self.assertEqual(self.book(candidate).status_code, 400)

    def test_student_scheduled_tutoring_conflicts_with_booking(self):
        own = self.make_session(tutor=self.user, course=self.course)
        self.assertEqual(self.book().status_code, 400)
        own.status = "cancelled"
        own.save()
        self.assertEqual(self.book().status_code, 201)

    def test_session_creation_checks_confirmed_student_bookings_in_reverse_direction(self):
        self.assertEqual(self.book().status_code, 201)
        self.application(status="approved")
        data = {"course": self.course.pk, "topic": "My tutoring", "start_at": self.start.isoformat(),
            "end_at": (self.start + timedelta(minutes=30)).isoformat(), "meeting_url": "https://meet.google.com/own-example"}
        self.assertEqual(self.api.post(reverse("tutoring:sessions"), data, format="json").status_code, 400)
        start = self.start + timedelta(minutes=75)
        data.update(start_at=start.isoformat(), end_at=(start + timedelta(minutes=30)).isoformat())
        self.assertEqual(self.api.post(reverse("tutoring:sessions"), data, format="json").status_code, 201)

    def test_cancelled_booking_retained_does_not_fill_or_block(self):
        cancelled = Booking.objects.create(student=self.user, session=self.target, status="cancelled", cancelled_at=timezone.now())
        self.assertEqual(self.book().status_code, 201)
        history = self.api.get(self.mine)
        self.assertEqual(len(history.data), 2)
        old = next(row for row in history.data if row["id"] == cancelled.pk)
        self.assertNotIn("meeting_url", old)
        self.assertIsNotNone(old["cancelled_at"])

    def test_cancelled_session_preserves_booking_history_but_withholds_link_and_commitment(self):
        self.assertEqual(self.book().status_code, 201)
        TutoringSession.objects.filter(pk=self.target.pk).update(status="cancelled")
        history = self.api.get(self.mine).data
        self.assertEqual(history[0]["status"], "confirmed")
        self.assertEqual(history[0]["session_status"], "cancelled")
        self.assertNotIn("meeting_url", history[0])
        candidate = self.make_session()
        self.assertEqual(self.book(candidate).status_code, 201)

    def test_own_history_only_and_past_confirmed_scheduled_record_remains_visible(self):
        self.assertEqual(self.book().status_code, 201)
        TutoringSession.objects.filter(pk=self.target.pk).update(start_at=timezone.now() - timedelta(days=1),
            end_at=timezone.now() - timedelta(hours=23))
        own = self.api.get(self.mine, {"student": self.tutor.pk}).data
        self.assertEqual(len(own), 1)
        self.assertIn("meeting_url", own[0])  # No extra time cutoff was requested.
        self.authenticate(self.new_student())
        self.assertEqual(self.api.get(self.mine, {"student": self.user.pk}).data, [])

    def test_login_ineligibility_still_blocks_jwt_even_for_history(self):
        self.assertEqual(self.book().status_code, 201)
        for field in ("is_active", "email_verified"):
            User.objects.filter(pk=self.user.pk).update(**{field: False})
            self.assertEqual(self.api.get(self.mine).status_code, 401)
            User.objects.filter(pk=self.user.pk).update(**{field: True})

    def test_database_status_student_session_unique_constraint_and_protect(self):
        confirmed = Booking.objects.create(student=self.user, session=self.target)
        self.assertEqual(confirmed.status, "confirmed")
        self.assertIsNone(confirmed.cancelled_at)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Booking.objects.create(student=self.user, session=self.target)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Booking.objects.create(student=self.user, session=self.target, status="invalid")
        with self.assertRaises(ProtectedError):
            self.target.delete()
        with connection.cursor() as cursor:
            constraints = connection.introspection.get_constraints(cursor, Booking._meta.db_table)
        self.assertNotIn("one_confirmed_booking_per_session", constraints)
        self.assertTrue(constraints["one_confirmed_booking_per_student_session"]["unique"])
        Booking.objects.create(student=self.user, session=self.target, status="cancelled")
        Booking.objects.create(student=self.user, session=self.target, status="cancelled")

    def test_uniqueness_failure_outside_inner_savepoint_is_controlled_and_rolls_back(self):
        original = Booking.full_clean

        def validate_then_compete(booking, *args, **kwargs):
            original(booking, *args, **kwargs)
            Booking.objects.create(student=self.user, session=self.target)

        with patch.object(Booking, "full_clean", autospec=True, side_effect=validate_then_compete):
            self.assertEqual(self.book().status_code, 400)
        # The fixture insert was in the outer request transaction and rolls back
        # too; the separate-connection tests exercise a committed competing row.
        self.assertEqual(Booking.objects.count(), 0)
        self.assertEqual(self.api.get(self.mine).status_code, 200)

    def test_history_query_count_is_not_per_record(self):
        self.assertEqual(self.book().status_code, 201)
        with CaptureQueriesContext(connection) as first:
            self.assertEqual(len(self.api.get(self.mine).data), 1)
        for index in range(1, 6):
            session = self.make_session(start_at=self.start + timedelta(days=index), end_at=self.start + timedelta(days=index, minutes=60))
            Booking.objects.create(student=self.user, session=session)
        with CaptureQueriesContext(connection) as many:
            self.assertEqual(len(self.api.get(self.mine).data), 6)
        self.assertEqual(len(many), len(first))

    def test_admin_readonly_even_for_superuser(self):
        self.assertEqual(self.book().status_code, 201)
        row = Booking.objects.get()
        reviewer = User.objects.create_superuser("reviewer@example.com")
        self.client.force_login(reviewer)
        detail = reverse("admin:tutoring_booking_change", args=[row.pk])
        self.assertEqual(self.client.get(detail).status_code, 200)
        self.assertEqual(self.client.post(detail, {"status": "cancelled"}).status_code, 403)
        self.assertEqual(self.client.get(reverse("admin:tutoring_booking_add")).status_code, 403)
        self.assertEqual(self.client.get(reverse("admin:tutoring_booking_delete", args=[row.pk])).status_code, 403)
        row.refresh_from_db()
        self.assertEqual(row.status, "confirmed")
        self.assertIsNone(admin.site._registry[Booking].actions)

    def test_no_other_write_or_list_all_routes(self):
        self.assertEqual(self.api.get(self.url).status_code, 405)
        self.assertEqual(self.api.post(self.mine, {}, format="json").status_code, 405)
        for method in (self.api.put, self.api.patch, self.api.delete):
            self.assertEqual(method(self.url, {}, format="json").status_code, 405)


    def test_cancel_retains_booking_and_session_removes_link_and_sets_server_time(self):
        self.assertEqual(self.book().status_code, 201)
        booking = Booking.objects.get()
        before = timezone.now()
        response = self.api.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["id"], booking.pk)
        self.assertEqual(response.data["status"], "cancelled")
        self.assertNotIn("meeting_url", response.data)
        self.assertEqual(response["Cache-Control"], "no-store")
        booking.refresh_from_db()
        self.assertGreaterEqual(booking.cancelled_at, before)
        self.assertLessEqual(booking.cancelled_at, timezone.now())
        self.assertEqual(Booking.objects.count(), 1)
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "scheduled")
        self.assertEqual(self.api.get(self.mine).data, [response.data])

    def test_repeat_cancel_preserves_original_time_updated_at_and_response(self):
        self.book()
        booking = Booking.objects.get()
        url = reverse("tutoring:booking-cancel", args=[booking.pk])
        first = self.api.post(url, {}, format="json")
        booking.refresh_from_db()
        first_time, first_updated = booking.cancelled_at, booking.updated_at
        with patch("tutoring.bookings.timezone.now", return_value=timezone.now() + timedelta(days=1)):
            second = self.api.post(url, {}, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.data, first.data)
        booking.refresh_from_db()
        self.assertEqual(booking.cancelled_at, first_time)
        self.assertEqual(booking.updated_at, first_updated)

    def test_cancel_missing_or_other_owner_is_same_404(self):
        self.book()
        booking = Booking.objects.get()
        self.authenticate(self.new_student())
        other = self.api.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {}, format="json")
        missing = self.api.post(reverse("tutoring:booking-cancel", args=[999999]), {}, format="json")
        self.assertEqual(other.status_code, 404)
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(other.data, missing.data)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "confirmed")

    def test_cancel_requires_jwt_and_only_post_is_allowed(self):
        self.book()
        url = reverse("tutoring:booking-cancel", args=[Booking.objects.get().pk])
        for method in (self.api.get, self.api.put, self.api.patch, self.api.delete):
            self.assertEqual(method(url).status_code, 405)
        for header in (None, "Bearer invalid"):
            self.api.credentials(**({} if header is None else {"HTTP_AUTHORIZATION": header}))
            self.assertEqual(self.api.post(url, {}, format="json").status_code, 401)

    def test_cancel_works_after_membership_deletion_or_eligibility_changes(self):
        for field in ("email_verified", "current_student_confirmed", "age_18_or_older_confirmed"):
            self.assertEqual(self.book().status_code, 201)
            booking = Booking.objects.filter(status="confirmed").get()
            UniversityMembership.objects.filter(pk=self.membership.pk).update(**{field: False})
            response = self.api.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {}, format="json")
            self.assertEqual(response.status_code, 200)
            self.assertNotIn("meeting_url", response.data)
            UniversityMembership.objects.filter(pk=self.membership.pk).update(**{field: True})
        self.book()
        booking = Booking.objects.filter(status="confirmed").get()
        self.membership.delete()
        self.assertEqual(self.api.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {}, format="json").status_code, 200)

    def test_cancel_has_no_time_cutoff_or_tutor_validity_requirement(self):
        self.book()
        booking = Booking.objects.get()
        TutoringSession.objects.filter(pk=self.target.pk).update(start_at=timezone.now() - timedelta(days=2),
            end_at=timezone.now() - timedelta(days=1, hours=23))
        Course.objects.filter(pk=self.book_course.pk).update(is_active=False)
        TutorCourseApproval.objects.filter(pk=self.tutor_approval.pk).update(status="rejected")
        self.tutor_domain.delete()
        self.assertEqual(self.api.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {}, format="json").status_code, 200)

    def test_cancel_frees_browse_place_and_allows_rebooking_without_removing_history(self):
        self.book()
        original = Booking.objects.get()
        self.assertEqual(self.api.get(reverse("tutoring:sessions")).data, [])
        self.assertEqual(self.api.post(reverse("tutoring:booking-cancel", args=[original.pk]), {}, format="json").status_code, 200)
        self.assertEqual([row["id"] for row in self.api.get(reverse("tutoring:sessions")).data], [self.target.pk])
        replacement = self.book()
        self.assertEqual(replacement.status_code, 201)
        self.assertNotEqual(replacement.data["id"], original.pk)
        self.assertEqual(Booking.objects.count(), 2)
        self.assertEqual(Booking.objects.filter(status="confirmed").count(), 1)
        history = self.api.get(self.mine).data
        self.assertNotIn("meeting_url", next(row for row in history if row["id"] == original.pk))

    def test_cancel_body_cannot_change_other_records_or_choose_timestamp(self):
        self.book()
        booking = Booking.objects.get()
        response = self.api.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {
            "student": self.tutor.pk, "status": "confirmed", "cancelled_at": "2000-01-01T00:00:00Z",
        }, format="json")
        self.assertEqual(response.status_code, 200)
        booking.refresh_from_db()
        self.assertEqual(booking.student_id, self.user.pk)
        self.assertEqual(booking.status, "cancelled")
        self.assertGreater(booking.cancelled_at.year, 2000)


class BookingConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.university = University.objects.create(name="Concurrency University")
        UniversityEmailDomain.objects.create(university=self.university, domain="students.example.edu")
        # Create student first to exercise an ID order different from role order.
        self.student = self.person("student")
        self.student2 = self.person("student2")
        self.tutor = self.person("tutor")
        self.tutor2 = self.person("tutor2")
        self.course = self.course_for(self.tutor, "FIRST")
        self.course2 = self.course_for(self.tutor2, "SECOND")
        self.start = timezone.now() + timedelta(days=2)
        self.target = self.session(self.tutor, self.course)
        self.target2 = self.session(self.tutor2, self.course2)

    def person(self, label):
        user = User.objects.create_user(label + "@example.com", email_verified=True)
        UniversityMembership.objects.create(user=user, university=self.university,
            university_email=label + "@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        return user

    def course_for(self, user, code):
        course = Course.objects.create(university=self.university, code=code, title="Example")
        TutorCourseApproval.objects.create(user=user, course=course, grade="A", supporting_explanation="Self-reported", status="approved")
        return course

    def session(self, tutor, course):
        return TutoringSession.objects.create(tutor=tutor, course=course, topic="Example", start_at=self.start,
            end_at=self.start + timedelta(minutes=60), meeting_url="https://meet.google.com/concurrency-example")

    def race(self, requests):
        barrier = Barrier(2)

        def submit(spec):
            user, name, data = spec
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))
                barrier.wait(timeout=10)
                return client.post(reverse("tutoring:" + name), data, format="json").status_code
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            result = list(executor.map(submit, requests))
        self.assertEqual(sorted(result), [201, 400])

    def test_two_students_compete_for_one_place(self):
        self.race([(student, "bookings", {"session": self.target.pk}) for student in (self.student, self.student2)])
        self.assertEqual(Booking.objects.count(), 1)

    def test_one_student_books_conflicting_sessions_at_most_once(self):
        self.race([(self.student, "bookings", {"session": session.pk}) for session in (self.target, self.target2)])
        self.assertEqual(Booking.objects.count(), 1)

    def test_conflicting_session_creation_and_booking_same_person(self):
        own_course = self.course_for(self.student, "OWN")
        self.race([
            (self.student, "bookings", {"session": self.target.pk}),
            (self.student, "sessions", {"course": own_course.pk, "topic": "My session", "start_at": self.start.isoformat(),
                "end_at": (self.start + timedelta(minutes=30)).isoformat(), "meeting_url": "https://meet.google.com/own-example"}),
        ])
        self.assertEqual(Booking.objects.count() + TutoringSession.objects.filter(tutor=self.student).count(), 1)

    def test_concurrent_repeat_cancellation_keeps_one_original_timestamp(self):
        booking = Booking.objects.create(student=self.student, session=self.target)
        barrier = Barrier(2)
        access = str(AccessToken.for_user(self.student))

        def cancel():
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + access)
                barrier.wait(timeout=10)
                response = client.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {}, format="json")
                return response.status_code, response.data
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(lambda _: cancel(), range(2)))
        self.assertEqual([status for status, _ in results], [200, 200])
        self.assertEqual(results[0][1], results[1][1])
        booking.refresh_from_db()
        self.assertIsNotNone(booking.cancelled_at)
        self.assertEqual(Booking.objects.count(), 1)

    def test_concurrent_cancellation_and_new_booking_remain_consistent(self):
        booking = Booking.objects.create(student=self.student, session=self.target)
        barrier = Barrier(2)

        def submit(cancel):
            close_old_connections()
            try:
                user = self.student if cancel else self.student2
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))
                barrier.wait(timeout=10)
                url = reverse("tutoring:booking-cancel", args=[booking.pk]) if cancel else reverse("tutoring:bookings")
                response = client.post(url, {} if cancel else {"session": self.target.pk}, format="json")
                return response.status_code
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            cancelled, rebooked = list(executor.map(submit, (True, False)))
        self.assertEqual(cancelled, 200)
        self.assertIn(rebooked, (201, 400))
        booking.refresh_from_db()
        self.assertEqual(booking.status, "cancelled")
        if rebooked == 400:
            client = APIClient()
            client.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.student2)))
            self.assertEqual(client.post(reverse("tutoring:bookings"), {"session": self.target.pk}, format="json").status_code, 201)
        self.assertEqual(Booking.objects.filter(status="confirmed").count(), 1)
