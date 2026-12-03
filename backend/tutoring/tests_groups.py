from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, close_old_connections, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from universities.models import UniversityEmailDomain, UniversityMembership
from .models import Booking, TutorCourseApproval, TutoringSession
from .tests import TutoringFixture
from .tests_session_limits import future_monday
from . import tests_bookings

User = get_user_model()
GROUP_MIGRATION = ("tutoring", "0005_remove_booking_one_confirmed_booking_per_session_and_more")


class GroupSessionTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.application(status="approved")
        self.start = future_monday() + timedelta(hours=9)
        self.students = [self.new_student(index) for index in range(5)]

    def new_student(self, index):
        student = User.objects.create_user(f"groupstudent{index}@example.com", email_verified=True)
        UniversityMembership.objects.create(user=student, university=self.university,
            university_email=f"groupstudent{index}@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        return student

    def authenticate(self, user):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))

    def session(self, **changes):
        data = dict(tutor=self.user, course=self.course, session_type="group", topic="Group example",
            start_at=self.start, end_at=self.start + timedelta(minutes=60),
            meeting_url="https://meet.google.com/group-placeholder")
        data.update(changes)
        return TutoringSession.objects.create(**data)

    def create(self, **changes):
        data = dict(course=self.course.pk, topic="Example", start_at=self.start.isoformat(),
            end_at=(self.start + timedelta(minutes=60)).isoformat(), meeting_url="https://meet.google.com/group-placeholder")
        return self.api.post(reverse("tutoring:sessions"), {**data, **changes}, format="json")

    def book(self, session, student):
        self.authenticate(student)
        return self.api.post(reverse("tutoring:bookings"), {"session": session.pk}, format="json")

    def browse(self):
        return self.api.get(reverse("tutoring:sessions"))

    def test_creation_defaults_to_one_on_one_and_group_has_four_seats(self):
        one = self.create()
        self.assertEqual(one.status_code, 201)
        self.assertEqual((one.data["session_type"], one.data["capacity"]), ("one_on_one", 1))
        start = self.start + timedelta(days=1)
        group = self.create(session_type="group", start_at=start.isoformat(),
            end_at=(start + timedelta(minutes=60)).isoformat())
        self.assertEqual(group.status_code, 201)
        self.assertEqual((group.data["session_type"], group.data["capacity"]), ("group", 4))
        self.assertEqual(TutoringSession.objects.get(pk=group.data["id"]).capacity, 4)
        self.assertEqual(len(self.api.get(reverse("tutoring:sessions-mine")).data), 2)

    def test_invalid_types_and_client_capacity_are_rejected(self):
        for value in ("", "seminar", None, 4):
            self.assertEqual(self.create(session_type=value).status_code, 400)
        for capacity in (1, 4, 10):
            self.assertEqual(self.create(session_type="group", capacity=capacity).status_code, 400)
        self.assertFalse(TutoringSession.objects.exists())

    def test_type_model_validation_and_database_constraint(self):
        row = self.session()
        row.session_type = "invalid"
        with self.assertRaises(ValidationError):
            row.full_clean()
        with self.assertRaises(IntegrityError), transaction.atomic():
            TutoringSession.objects.filter(pk=row.pk).update(session_type="invalid")

    def test_one_on_one_remains_single_seat(self):
        row = self.session(session_type="one_on_one")
        self.assertEqual(self.book(row, self.students[0]).status_code, 201)
        self.assertEqual(self.book(row, self.students[1]).status_code, 400)
        self.assertEqual(Booking.objects.filter(session=row, status="confirmed").count(), 1)
        self.assertEqual(self.browse().data, [])

    def test_upcoming_group_stays_visible_when_full_but_rejects_fifth_booking(self):
        row = self.session()
        for index, student in enumerate(self.students[:4]):
            response = self.book(row, student)
            self.assertEqual(response.status_code, 201)
            self.assertEqual((response.data["session_type"], response.data["capacity"]), ("group", 4))
            self.assertNotIn("meeting_url", response.data)
            self.assertEqual(self.browse().data, [])  # The booked student's view.
            self.authenticate(self.students[4])
            visible = self.browse().data
            self.assertEqual([item["id"] for item in visible], [row.pk])
            for item in visible:
                self.assertEqual(item["capacity"], 4)
                self.assertEqual(item["confirmed_seats"], index + 1)
                self.assertNotIn("bookings", item)
                self.assertNotIn("meeting_url", item)
                self.assertNotIn("email", item)
        self.assertEqual(self.book(row, self.students[4]).status_code, 400)
        self.assertEqual(Booking.objects.filter(session=row, status="confirmed").count(), 4)
        self.authenticate(self.user)
        history = self.api.get(reverse("tutoring:sessions-mine")).data
        self.assertEqual(history[0]["confirmed_seats"], 4)

    def test_same_student_cannot_reserve_multiple_group_seats(self):
        row = self.session()
        self.assertEqual(self.book(row, self.students[0]).status_code, 201)
        self.assertEqual(self.book(row, self.students[0]).status_code, 400)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Booking.objects.create(student=self.students[0], session=row)
        self.assertEqual(Booking.objects.filter(session=row, status="confirmed").count(), 1)

    def test_full_group_visibility_still_requires_upcoming_active_eligible_session(self):
        row = self.session()
        for student in self.students[:4]:
            Booking.objects.create(student=student, session=row)
        self.authenticate(self.students[4])
        self.assertEqual(self.browse().data[0]["confirmed_seats"], 4)
        with patch("tutoring.sessions.timezone.now", return_value=row.start_at):
            self.assertEqual(self.browse().data, [])
        self.domain.is_active = False
        self.domain.save()
        self.assertEqual(self.browse().status_code, 403)
        self.domain.is_active = True
        self.domain.save()
        self.course.is_active = False
        self.course.save()
        self.assertEqual(self.browse().data, [])

    def test_owner_count_excludes_cancelled_bookings_and_reloads_after_cancellation(self):
        row = self.session()
        for student in self.students[:2]:
            Booking.objects.create(student=student, session=row)
        Booking.objects.create(student=self.students[2], session=row,
                               status="cancelled", cancelled_at=timezone.now())
        self.authenticate(self.user)
        url = reverse("tutoring:sessions-mine")
        self.assertEqual(self.api.get(url).data[0]["confirmed_seats"], 2)
        self.api.post(reverse("tutoring:session-cancel", args=[row.pk]), {"reason": "Changed"}, format="json")
        self.assertEqual(self.api.get(url).data[0]["confirmed_seats"], 0)

    def test_student_cancellation_reopens_one_seat_and_allows_rebooking(self):
        row = self.session()
        for student in self.students[:4]:
            self.assertEqual(self.book(row, student).status_code, 201)
        original = Booking.objects.get(session=row, student=self.students[0])
        self.authenticate(self.students[0])
        cancel_url = reverse("tutoring:booking-cancel", args=[original.pk])
        first = self.api.post(cancel_url, {}, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertNotIn("meeting_url", first.data)
        self.assertEqual(self.api.post(cancel_url, {}, format="json").data, first.data)
        self.assertEqual(Booking.objects.filter(session=row, status="confirmed").count(), 3)
        self.assertEqual([item["id"] for item in self.browse().data], [row.pk])
        self.assertEqual(self.browse().data[0]["confirmed_seats"], 3)
        replacement = self.book(row, self.students[0])
        self.assertEqual(replacement.status_code, 201)
        self.assertNotEqual(replacement.data["id"], original.pk)
        self.assertEqual(self.browse().data, [])
        history = self.api.get(reverse("tutoring:bookings-mine")).data
        self.assertEqual(len(history), 2)
        self.assertNotIn("meeting_url", next(item for item in history if item["id"] == original.pk))
        row.refresh_from_db()
        self.assertEqual(row.status, "scheduled")

    def test_tutor_cancellation_cancels_every_confirmed_booking_and_retains_old_times(self):
        row = self.session()
        old_time = timezone.now() - timedelta(days=1)
        old = Booking.objects.create(student=self.students[0], session=row, status="cancelled", cancelled_at=old_time)
        old_updated = old.updated_at
        for student in self.students[:4]:
            self.assertEqual(self.book(row, student).status_code, 201)
        self.authenticate(self.user)
        url = reverse("tutoring:session-cancel", args=[row.pk])
        first = self.api.post(url, {"reason": "Schedule changed"}, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(self.api.post(url, {}, format="json").data, first.data)
        row.refresh_from_db()
        self.assertEqual(row.status, "cancelled")
        self.assertFalse(Booking.objects.filter(session=row, status="confirmed").exists())
        self.assertEqual(Booking.objects.filter(session=row, cancelled_at=row.cancelled_at).count(), 4)
        old.refresh_from_db()
        self.assertEqual((old.cancelled_at, old.updated_at), (old_time, old_updated))
        for student in self.students[:4]:
            self.authenticate(student)
            for item in self.api.get(reverse("tutoring:bookings-mine")).data:
                self.assertEqual(item["status"], "cancelled")
                self.assertNotIn("meeting_url", item)
        self.assertEqual(self.book(row, self.students[4]).status_code, 400)
        self.assertEqual(self.browse().data, [])

    def test_group_cancellation_rolls_back_all_writes_if_a_booking_update_fails(self):
        row = self.session()
        for student in self.students[:2]:
            self.assertEqual(self.book(row, student).status_code, 201)
        original_save = Booking.save
        calls = []

        def fail_second(booking, *args, **kwargs):
            calls.append(booking.pk)
            if len(calls) == 2:
                raise RuntimeError("Simulated update failure")
            return original_save(booking, *args, **kwargs)

        self.authenticate(self.user)
        with patch.object(Booking, "save", autospec=True, side_effect=fail_second):
            with self.assertRaises(RuntimeError):
                self.api.post(reverse("tutoring:session-cancel", args=[row.pk]), {"reason": "Changed"}, format="json")
        row.refresh_from_db()
        self.assertEqual(row.status, "scheduled")
        self.assertIsNone(row.cancelled_at)
        self.assertEqual(Booking.objects.filter(session=row, status="confirmed", cancelled_at=None).count(), 2)

    def test_group_eligibility_and_meeting_access_are_current_and_owned(self):
        row = self.session()
        student = self.students[0]
        self.assertEqual(self.book(row, student).status_code, 201)
        history_url = reverse("tutoring:bookings-mine")
        self.authenticate(self.students[1])
        self.assertEqual(self.api.get(history_url).data, [])
        self.authenticate(student)
        UniversityMembership.objects.filter(user=student).update(email_verified=False)
        self.assertNotIn("meeting_url", self.api.get(history_url).data[0])
        self.assertEqual(self.book(row, student).status_code, 400)
        UniversityMembership.objects.filter(user=student).update(email_verified=True)
        TutorCourseApproval.objects.filter(user=self.user, course=self.course).update(status="rejected")
        self.assertNotIn("meeting_url", self.api.get(history_url).data[0])
        self.assertEqual(self.book(row, self.students[1]).status_code, 400)
        self.assertEqual(self.browse().data, [])

    def test_group_booking_allows_other_approved_universities(self):
        UniversityEmailDomain.objects.create(university=self.other_university, domain="students.other.edu")
        UniversityMembership.objects.filter(user=self.students[0]).update(university=self.other_university,
            university_email="groupstudent@students.other.edu")
        self.assertEqual(self.book(self.session(), self.students[0]).status_code, 201)

    def test_group_seats_do_not_bypass_student_schedule_conflicts(self):
        first = self.session()
        second = self.session(start_at=self.start + timedelta(minutes=30), end_at=self.start + timedelta(minutes=90))
        self.assertEqual(self.book(first, self.students[0]).status_code, 201)
        self.assertEqual(self.book(second, self.students[0]).status_code, 400)
        self.assertEqual(self.book(second, self.students[1]).status_code, 201)

    def test_groups_count_as_one_session_toward_daily_and_weekly_limits(self):
        # Four groups fill the daily limit even if none of their seats are taken.
        self.start = future_monday() + timedelta(hours=8)
        for hour in (0, 2, 4, 6):
            self.session(start_at=self.start + timedelta(hours=hour), end_at=self.start + timedelta(hours=hour + 1))
        start = self.start + timedelta(hours=8)
        response = self.create(session_type="group", start_at=start.isoformat(), end_at=(start + timedelta(hours=1)).isoformat())
        self.assertEqual(response.status_code, 400)
        self.assertIn("4 sessions per calendar day", str(response.data))
        # Deterministic local Monday avoids crossing a week between seed dates.
        TutoringSession.objects.all().delete()
        monday = future_monday()
        for day in range(3):
            for hour in (9, 12, 15, 18):
                start = monday + timedelta(days=day, hours=hour)
                self.session(start_at=start, end_at=start + timedelta(hours=1))
        start = monday + timedelta(days=3, hours=9)
        response = self.create(session_type="group", start_at=start.isoformat(), end_at=(start + timedelta(hours=1)).isoformat())
        self.assertEqual(response.status_code, 400)
        self.assertIn("12 sessions per Monday-Sunday calendar week", str(response.data))

    def test_group_browse_query_count_does_not_grow_per_session_or_booking(self):
        self.session()
        with CaptureQueriesContext(connection) as first:
            self.assertEqual(len(self.browse().data), 1)
        for day in range(1, 7):
            row = self.session(start_at=self.start + timedelta(days=day), end_at=self.start + timedelta(days=day, hours=1))
            for student in self.students[:3]:
                Booking.objects.create(student=student, session=row)
        with CaptureQueriesContext(connection) as many:
            self.assertEqual(len(self.browse().data), 7)
        self.assertEqual(len(many), len(first))


class GroupConcurrencyTests(TransactionTestCase):
    setUp = tests_bookings.BookingConcurrencyTests.setUp
    person = tests_bookings.BookingConcurrencyTests.person
    course_for = tests_bookings.BookingConcurrencyTests.course_for
    session = tests_bookings.BookingConcurrencyTests.session

    def run_race(self, operations):
        barrier = Barrier(2)

        def submit(spec):
            user, url, data = spec
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))
                barrier.wait(timeout=10)
                return client.post(url, data, format="json").status_code
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            return list(executor.map(submit, operations))

    def fill_three(self):
        self.target.session_type = "group"
        self.target.save(update_fields=("session_type",))
        for index in range(3):
            Booking.objects.create(student=self.person(f"filled{index}"), session=self.target)

    def test_two_students_compete_for_last_group_seat(self):
        self.fill_three()
        results = self.run_race([(student, reverse("tutoring:bookings"), {"session": self.target.pk})
            for student in (self.student, self.student2)])
        self.assertEqual(sorted(results), [201, 400])
        self.assertEqual(Booking.objects.filter(session=self.target, status="confirmed").count(), 4)

    def test_group_booking_racing_tutor_cancellation_cancels_every_seat(self):
        self.fill_three()
        cancelled, booked = self.run_race([
            (self.tutor, reverse("tutoring:session-cancel", args=[self.target.pk]), {"reason": "Changed"}),
            (self.student, reverse("tutoring:bookings"), {"session": self.target.pk}),
        ])
        self.assertEqual(cancelled, 200)
        self.assertIn(booked, (201, 400))
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "cancelled")
        self.assertFalse(Booking.objects.filter(session=self.target, status="confirmed").exists())
        for booking in Booking.objects.filter(session=self.target):
            self.assertEqual(booking.cancelled_at, self.target.cancelled_at)


class GroupMigrationTests(TransactionTestCase):
    def test_existing_sessions_and_bookings_remain_one_on_one(self):
        # MigrationExecutor operates only on Django's separate test connection.
        executor = MigrationExecutor(connection)
        latest_targets = executor.loader.graph.leaf_nodes()
        self.addCleanup(lambda: MigrationExecutor(connection).migrate(latest_targets))
        old_target = ("tutoring", "0004_tutoringsession_cancellation_reason_and_more")
        executor.migrate([old_target])
        old_apps = executor.loader.project_state([old_target]).apps
        old_user = old_apps.get_model("accounts", "User")
        tutor = old_user.objects.create(email="migrationtutor@example.com")
        student = old_user.objects.create(email="migrationstudent@example.com")
        university = old_apps.get_model("universities", "University").objects.create(name="Migration University")
        course = old_apps.get_model("tutoring", "Course").objects.create(university=university, code="OLD", title="Legacy")
        start = timezone.now() + timedelta(days=2)
        session = old_apps.get_model("tutoring", "TutoringSession").objects.create(tutor=tutor, course=course,
            topic="Existing session", start_at=start, end_at=start + timedelta(hours=1),
            meeting_url="https://meet.google.com/migration-placeholder")
        booking = old_apps.get_model("tutoring", "Booking").objects.create(student=student, session=session)
        MigrationExecutor(connection).migrate([GROUP_MIGRATION])
        current = TutoringSession.objects.only("id", "session_type").get(pk=session.pk)
        self.assertEqual((current.session_type, current.capacity), ("one_on_one", 1))
        group_apps = MigrationExecutor(connection).loader.project_state([GROUP_MIGRATION]).apps
        self.assertEqual(group_apps.get_model("tutoring", "Booking").objects.get(pk=booking.pk).status, "confirmed")
