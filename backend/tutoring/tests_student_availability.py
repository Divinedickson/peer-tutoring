from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from universities.models import UniversityMembership
from .models import Booking, TutoringSession
from .scheduling import lock_users
from .tests import TutoringFixture


class StudentAvailabilityTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.application(status="approved")
        self.student = self.other
        UniversityMembership.objects.create(user=self.student, university=self.university,
            university_email="student@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.start = timezone.now() + timedelta(days=1)
        self.end = self.start + timedelta(hours=1)
        self.session = TutoringSession.objects.create(tutor=self.user, course=self.course,
            topic="Student visibility", session_type="group", start_at=self.start, end_at=self.end,
            meeting_url="https://meet.google.com/test")
        self.authenticate(self.student)

    def authenticate(self, user):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))

    def browse(self):
        response = self.api.get(reverse("tutoring:sessions"))
        self.assertEqual(response.status_code, 200)
        return [row["id"] for row in response.data]

    def book(self):
        response = self.api.post(reverse("tutoring:bookings"), {"session": self.session.pk}, format="json")
        self.assertEqual(response.status_code, 201)
        return Booking.objects.get(pk=response.data["id"])

    def cancel(self, booking):
        return self.api.post(reverse("tutoring:booking-cancel", args=[booking.pk]), {}, format="json")

    def history(self):
        return self.api.get(reverse("tutoring:bookings-mine")).data[0]

    def test_group_is_hidden_only_from_booked_student_and_reappears_after_cancellation(self):
        self.assertEqual(self.browse(), [self.session.pk])
        booking = self.book()
        for _ in range(2):  # A fresh GET/reload retains the server-side exclusion.
            self.assertEqual(self.browse(), [])
        other = get_user_model().objects.create_user("viewer@example.com", email_verified=True)
        UniversityMembership.objects.create(user=other, university=self.university,
            university_email="viewer@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.authenticate(other)
        self.assertEqual(self.browse(), [self.session.pk])
        self.authenticate(self.student)
        self.assertEqual(self.cancel(booking).status_code, 200)
        for _ in range(2):
            self.assertEqual(self.browse(), [self.session.pk])
        self.book()
        self.assertEqual(self.browse(), [])

    def test_cancel_after_booking_cutoff_does_not_reopen_discovery(self):
        for kind, cutoff in (("group", timedelta(minutes=10)), ("one_on_one", timedelta())):
            self.session.session_type = kind
            self.session.save()
            booking = self.book()
            with patch("tutoring.bookings.timezone.now", return_value=self.start + cutoff):
                self.assertEqual(self.cancel(booking).status_code, 200)
                self.assertEqual(self.browse(), [])

    def test_cancelled_or_ineligible_session_does_not_reappear(self):
        booking = self.book()
        self.session.status = "cancelled"
        self.session.save()
        self.cancel(booking)
        self.assertEqual(self.browse(), [])
        self.session.status = "scheduled"
        self.session.save()
        self.course.is_active = False
        self.course.save()
        self.assertEqual(self.browse(), [])

    def test_cancel_and_student_meeting_url_exact_end_boundary(self):
        booking = self.book()
        with patch("tutoring.bookings.timezone.now", return_value=self.end - timedelta(microseconds=1)):
            self.assertIn("meeting_url", self.history())
        for now in (self.end, self.end + timedelta(seconds=1)):
            with patch("tutoring.bookings.timezone.now", return_value=now):
                response = self.cancel(booking)
                self.assertEqual(response.status_code, 400)
                self.assertIn("session ends", str(response.data))
                self.assertNotIn("meeting_url", self.history())
                self.assertEqual(self.history()["status"], "confirmed")
        booking.refresh_from_db()
        self.assertIsNone(booking.cancelled_at)
        with patch("tutoring.bookings.timezone.now", return_value=self.end - timedelta(microseconds=1)):
            self.assertEqual(self.cancel(booking).status_code, 200)
        booking.refresh_from_db()
        original = booking.cancelled_at
        with patch("tutoring.bookings.timezone.now", return_value=self.end + timedelta(seconds=1)):
            self.assertEqual(self.cancel(booking).status_code, 200)
        booking.refresh_from_db()
        self.assertEqual(booking.cancelled_at, original)

    def test_end_cutoff_checked_after_waiting_for_locks(self):
        booking = self.book()
        clock = {"now": self.end - timedelta(microseconds=1)}
        def acquire_then_advance(*ids):
            users = lock_users(*ids)
            clock["now"] = self.end
            return users
        with patch("tutoring.bookings.timezone.now", side_effect=lambda: clock["now"]), \
                patch("tutoring.bookings.lock_users", side_effect=acquire_then_advance):
            self.assertEqual(self.cancel(booking).status_code, 400)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "confirmed")

    def test_completed_booking_still_supports_attendance_and_rating(self):
        booking = self.book()
        attendance_url = reverse("tutoring:booking-confirm-attendance", args=[booking.pk])
        with patch("tutoring.bookings.timezone.now", return_value=self.end):
            self.assertEqual(self.cancel(booking).status_code, 400)
            self.assertTrue(self.history()["can_confirm_attendance"])
            self.assertEqual(self.api.post(attendance_url, {}, format="json").status_code, 200)
            self.authenticate(self.user)
            self.assertEqual(self.api.post(attendance_url, {}, format="json").status_code, 200)
            self.authenticate(self.student)
            self.assertTrue(self.history()["can_rate"])
            rating = self.api.post(reverse("tutoring:booking-rating", args=[booking.pk]), {"rating": 5}, format="json")
            self.assertEqual(rating.status_code, 200)
            self.assertEqual(self.history()["rating"], 5)
            self.assertNotIn("meeting_url", self.history())
            self.assertEqual(self.history()["id"], booking.pk)
