from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import close_old_connections
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Booking, TutorCourseApproval, TutoringSession
from .joins import join_booking, join_tutor_session
from . import tests_bookings
from .tests import TutoringFixture
from universities.models import UniversityEmailDomain, UniversityMembership


class JoinClickTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.application(status="approved")
        self.now = timezone.now()
        self.session = TutoringSession.objects.create(tutor=self.user, course=self.course, topic="Join testing",
            session_type="group", start_at=self.now - timedelta(minutes=5), end_at=self.now + timedelta(minutes=25),
            meeting_url="https://meet.google.com/test-placeholder")
        UniversityEmailDomain.objects.create(university=self.other_university, domain="other.example.edu")
        self.student_membership = UniversityMembership.objects.create(user=self.other, university=self.other_university,
            university_email="student@other.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.booking = Booking.objects.create(student=self.other, session=self.session)
        Booking.objects.filter(pk=self.booking.pk).update(created_at=self.session.start_at - timedelta(minutes=1))

    def api_for(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    def join(self, side, now=None, data=None, user=None):
        path = f"bookings/{self.booking.pk}" if side == "student" else f"sessions/{self.session.pk}"
        client = self.api_for(user or (self.other if side == "student" else self.user))
        with patch("django.utils.timezone.now", return_value=now or self.now):
            return client.post(f"/api/tutoring/{path}/join/", {} if data is None else data, format="json")

    def test_both_orders_repeats_and_history_refresh(self):
        for first in ("student", "tutor"):
            with self.subTest(first=first):
                Booking.objects.filter(pk=self.booking.pk).update(student_join_clicked_at=None)
                TutoringSession.objects.filter(pk=self.session.pk).update(tutor_join_clicked_at=None)
                second = "tutor" if first == "student" else "student"
                response = self.join(first)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data["meeting_url"], self.session.meeting_url)
                history = self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]
                self.assertFalse(history["both_join_clicked"])
                self.assertFalse(history["can_confirm_attendance"])
                self.assertIsNone(history[f"{'tutor' if first == 'student' else 'student'}_join_clicked_at"])
                self.assertEqual(self.join(second, self.now + timedelta(seconds=1)).status_code, 200)
                self.assertEqual(self.join(first, self.now + timedelta(seconds=2)).data["join_clicked_at"], response.data["join_clicked_at"])
                refreshed = self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]
                self.assertTrue(refreshed["both_join_clicked"])
                self.assertTrue(refreshed["can_confirm_attendance"])
                self.assertFalse(refreshed["attendance_confirmed"])
                self.assertIsNone(refreshed["student_attendance_confirmed_at"])
                self.assertIsNone(refreshed["tutor_attendance_confirmed_at"])
                roster = self.api_for(self.user).get("/api/tutoring/sessions/mine/").data[0]["bookings"]
                self.assertTrue(roster[0]["both_join_clicked"])
                self.assertTrue(roster[0]["can_confirm_attendance"])

    def test_early_attendance_requires_both_recorded_clicks_in_either_order(self):
        url = f"/api/tutoring/bookings/{self.booking.pk}/confirm-attendance/"
        for first in ("student", "tutor"):
            with self.subTest(first=first):
                Booking.objects.filter(pk=self.booking.pk).update(student_join_clicked_at=None,
                    student_attendance_confirmed_at=None, tutor_attendance_confirmed_at=None,
                    rating=None, rated_at=None)
                TutoringSession.objects.filter(pk=self.session.pk).update(tutor_join_clicked_at=None)
                for user in (self.other, self.user):
                    self.assertEqual(self.api_for(user).post(url, {}, format="json").status_code, 400)
                self.assertEqual(self.join(first).status_code, 200)
                for user in (self.other, self.user):
                    self.assertEqual(self.api_for(user).post(url, {}, format="json").status_code, 400)
                self.assertEqual(self.join("tutor" if first == "student" else "student").status_code, 200)
                users = (self.other, self.user) if first == "student" else (self.user, self.other)
                for index, user in enumerate(users):
                    response = self.api_for(user).post(url, {}, format="json")
                    self.assertEqual(response.status_code, 200)
                    self.assertFalse(response.data["can_confirm_attendance"])
                    if index == 0:
                        self.assertFalse(self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]["can_rate"])
                        self.assertEqual(self.api_for(self.other).post(
                            f"/api/tutoring/bookings/{self.booking.pk}/rating/", {"rating": 5}, format="json").status_code, 400)
                self.booking.refresh_from_db()
                saved = (self.booking.student_attendance_confirmed_at, self.booking.tutor_attendance_confirmed_at)
                for user in users:
                    self.assertEqual(self.api_for(user).post(url, {}, format="json").status_code, 200)
                self.booking.refresh_from_db()
                self.assertEqual(saved, (self.booking.student_attendance_confirmed_at, self.booking.tutor_attendance_confirmed_at))
                self.assertTrue(self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]["attendance_confirmed"])
                roster = self.api_for(self.user).get("/api/tutoring/sessions/mine/").data[0]["bookings"]
                self.assertTrue(roster[0]["attendance_confirmed"])
                self.assertTrue(self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]["can_rate"])
                self.assertEqual(self.api_for(self.other).post(
                    f"/api/tutoring/bookings/{self.booking.pk}/rating/", {"rating": 5}, format="json").status_code, 200)
                self.assertEqual(self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]["rating"], 5)

    def test_both_clicks_do_not_override_cancellation_or_ownership(self):
        self.join("student")
        self.join("tutor")
        url = f"/api/tutoring/bookings/{self.booking.pk}/confirm-attendance/"
        stranger = get_user_model().objects.create_user("unrelated@example.com", email_verified=True)
        self.assertEqual(self.api_for(stranger).post(url, {}, format="json").status_code, 404)
        self.assertEqual(APIClient().post(url, {}, format="json").status_code, 401)
        for session_status, booking_status in (("scheduled", "cancelled"), ("cancelled", "confirmed")):
            TutoringSession.objects.filter(pk=self.session.pk).update(status=session_status)
            Booking.objects.filter(pk=self.booking.pk).update(status=booking_status)
            for user in (self.other, self.user):
                self.assertEqual(self.api_for(user).post(url, {}, format="json").status_code, 400)
            self.assertFalse(self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]["can_confirm_attendance"])

    def test_group_students_and_late_booking_are_independent(self):
        self.assertEqual(self.join("tutor").status_code, 200)
        third = get_user_model().objects.create_user("third@example.com", email_verified=True)
        UniversityMembership.objects.create(user=third, university=self.other_university,
            university_email="third@other.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        other_booking = Booking.objects.create(student=third, session=self.session)
        self.assertEqual(self.join("student").status_code, 200)
        roster = self.api_for(self.user).get("/api/tutoring/sessions/mine/").data[0]["bookings"]
        states = {row["id"]: row for row in roster}
        self.assertTrue(states[self.booking.pk]["both_join_clicked"])
        self.assertFalse(states[other_booking.pk]["both_join_clicked"])
        self.assertTrue(states[self.booking.pk]["can_confirm_attendance"])
        self.assertFalse(states[other_booking.pk]["can_confirm_attendance"])
        other_url = f"/api/tutoring/bookings/{other_booking.pk}/confirm-attendance/"
        for user in (self.user, third):
            self.assertEqual(self.api_for(user).post(other_url, {}, format="json").status_code, 400)
        first_url = f"/api/tutoring/bookings/{self.booking.pk}/confirm-attendance/"
        for user in (self.user, self.other):
            self.assertEqual(self.api_for(user).post(first_url, {}, format="json").status_code, 200)
        self.assertTrue(self.api_for(self.other).get("/api/tutoring/bookings/mine/").data[0]["can_rate"])
        self.assertFalse(self.api_for(third).get("/api/tutoring/bookings/mine/").data[0]["can_rate"])
        self.assertIsNotNone(states[other_booking.pk]["tutor_join_clicked_at"])
        self.assertEqual(self.api_for(third).post(f"/api/tutoring/bookings/{other_booking.pk}/join/", {}, format="json").status_code, 200)
        self.assertTrue(self.api_for(third).get("/api/tutoring/bookings/mine/").data[0]["both_join_clicked"])
        self.assertTrue(self.api_for(third).get("/api/tutoring/bookings/mine/").data[0]["can_confirm_attendance"])
        for user in (self.user, third):
            self.assertEqual(self.api_for(user).post(other_url, {}, format="json").status_code, 200)

    def test_window_exact_boundaries_and_repeat_after_end(self):
        for side in ("student", "tutor"):
            self.assertEqual(self.join(side, self.session.start_at - timedelta(microseconds=1)).status_code, 400)
            self.assertEqual(self.join(side, self.session.start_at).status_code, 200)
            self.assertEqual(self.join(side, self.session.end_at - timedelta(microseconds=1)).status_code, 200)
            self.assertEqual(self.join(side, self.session.end_at).status_code, 400)
            self.assertEqual(self.join(side, self.session.end_at + timedelta(seconds=1)).status_code, 400)
        self.booking.refresh_from_db()
        self.session.refresh_from_db()
        self.assertEqual(self.booking.student_join_clicked_at, self.session.start_at)
        self.assertEqual(self.session.tutor_join_clicked_at, self.session.start_at)

    def test_ownership_authentication_payload_and_methods(self):
        stranger = get_user_model().objects.create_user("stranger@example.com", email_verified=True)
        for side in ("student", "tutor"):
            self.assertEqual(self.join(side, user=stranger).status_code, 404)
            self.assertEqual(self.join(side, data={"join_clicked_at": self.now.isoformat()}).status_code, 400)
        self.assertEqual(self.join("student", user=self.user).status_code, 404)
        self.assertEqual(self.join("tutor", user=self.other).status_code, 404)
        for path in (f"bookings/{self.booking.pk}", f"sessions/{self.session.pk}"):
            self.assertEqual(APIClient().post(f"/api/tutoring/{path}/join/", {}, format="json").status_code, 401)
            self.assertEqual(self.api_for(self.user).get(f"/api/tutoring/{path}/join/").status_code, 405)

    def test_current_eligibility_approval_and_cancellations(self):
        self.student_membership.email_verified = False
        self.student_membership.save()
        self.assertEqual(self.join("student").status_code, 400)
        self.student_membership.email_verified = True
        self.student_membership.save()
        self.domain.is_active = False
        self.domain.save()
        for side in ("student", "tutor"):
            self.assertEqual(self.join(side).status_code, 400)
        self.domain.is_active = True
        self.domain.save()
        TutorCourseApproval.objects.filter(user=self.user).update(status="rejected")
        for side in ("student", "tutor"):
            self.assertEqual(self.join(side).status_code, 400)
        TutorCourseApproval.objects.filter(user=self.user).update(status="approved")
        Booking.objects.filter(pk=self.booking.pk).update(status="cancelled")
        self.assertEqual(self.join("student").status_code, 400)
        TutoringSession.objects.filter(pk=self.session.pk).update(status="cancelled")
        self.assertEqual(self.join("tutor").status_code, 400)
        self.booking.refresh_from_db()
        self.session.refresh_from_db()
        self.assertIsNone(self.booking.student_join_clicked_at)
        self.assertIsNone(self.session.tutor_join_clicked_at)

    def test_expired_unbooked_tutor_session_cannot_join(self):
        self.booking.delete()
        self.assertEqual(self.join("tutor", self.session.start_at + timedelta(minutes=10)).status_code, 400)


class JoinConcurrencyTests(TransactionTestCase):
    setUp = tests_bookings.BookingConcurrencyTests.setUp
    person = tests_bookings.BookingConcurrencyTests.person
    course_for = tests_bookings.BookingConcurrencyTests.course_for
    session = tests_bookings.BookingConcurrencyTests.session

    def test_repeated_simultaneous_clicks_keep_one_first_timestamp(self):
        now = timezone.now()
        self.target.start_at, self.target.end_at = now - timedelta(minutes=1), now + timedelta(minutes=29)
        self.target.save()
        booking = Booking.objects.create(student=self.student, session=self.target)
        for side in ("student", "tutor"):
            barrier = Barrier(2)

            def click(_):
                close_old_connections()
                try:
                    barrier.wait(timeout=10)
                    return (join_booking(self.student, booking.pk) if side == "student"
                            else join_tutor_session(self.tutor, self.target.pk))[1]
                finally:
                    close_old_connections()

            with ThreadPoolExecutor(max_workers=2) as executor:
                timestamps = list(executor.map(click, range(2)))
            self.assertEqual(timestamps[0], timestamps[1])
