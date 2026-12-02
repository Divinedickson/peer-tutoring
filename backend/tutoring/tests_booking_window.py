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


class BookingWindowTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.application(status="approved")
        self.student = self.other
        UniversityMembership.objects.create(user=self.student, university=self.university,
            university_email="participant@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.previous_tutor = get_user_model().objects.create_user("previousmentor@example.com", email_verified=True)
        self.start = timezone.now() + timedelta(days=2)
        self.target = self.session()
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.student)))

    def session(self, **changes):
        data = dict(tutor=self.user, course=self.course, topic="Example", session_type="group",
            start_at=self.start, end_at=self.start + timedelta(minutes=60),
            meeting_url="https://meet.google.com/window-placeholder")
        return TutoringSession.objects.create(**{**data, **changes})

    def book(self):
        return self.api.post(reverse("tutoring:bookings"), {"session": self.target.pk}, format="json")

    def visible(self):
        response = self.api.get(reverse("tutoring:sessions"))
        self.assertEqual(response.status_code, 200)
        for row in response.data:
            self.assertNotIn("meeting_url", row)
        return self.target.pk in [row["id"] for row in response.data]

    def test_group_booking_and_browse_before_at_and_after_start_until_cutoff(self):
        for offset in (timedelta(seconds=-1), timedelta(), timedelta(minutes=5),
                       timedelta(minutes=10, microseconds=-1)):
            with self.subTest(offset=offset), patch("tutoring.bookings.timezone.now", return_value=self.start + offset):
                self.assertTrue(self.visible())
                response = self.book()
                self.assertEqual(response.status_code, 201)
                self.assertEqual("meeting_url" in response.data, offset >= timedelta())
                self.assertFalse(self.visible())  # Own confirmed booking is hidden.
            Booking.objects.filter(session=self.target).delete()

    def test_group_booking_and_browse_reject_exact_cutoff_and_after(self):
        for offset in (timedelta(minutes=10), timedelta(minutes=10, microseconds=1), timedelta(hours=1)):
            with self.subTest(offset=offset), patch("tutoring.bookings.timezone.now", return_value=self.start + offset):
                self.assertFalse(self.visible())
                self.assertEqual(self.book().status_code, 400)
        self.assertFalse(Booking.objects.exists())
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "scheduled")

    def test_one_on_one_still_closes_exactly_at_start(self):
        self.target.session_type = "one_on_one"
        self.target.save(update_fields=("session_type",))
        with patch("tutoring.bookings.timezone.now", return_value=self.start - timedelta(microseconds=1)):
            self.assertTrue(self.visible())
            self.assertEqual(self.book().status_code, 201)
        Booking.objects.filter(session=self.target).delete()
        for offset in (timedelta(), timedelta(minutes=5)):
            with self.subTest(offset=offset), patch("tutoring.bookings.timezone.now", return_value=self.start + offset):
                self.assertFalse(self.visible())
                self.assertEqual(self.book().status_code, 400)

    def test_cutoff_is_rechecked_after_waiting_for_locks(self):
        clock = {"now": self.start + timedelta(minutes=9, seconds=59)}

        def acquire_then_advance(*user_ids):
            users = lock_users(*user_ids)
            clock["now"] = self.start + timedelta(minutes=10)
            return users

        with patch("tutoring.bookings.timezone.now", side_effect=lambda: clock["now"]):
            self.assertTrue(self.visible())
            with patch("tutoring.bookings.lock_users", side_effect=acquire_then_advance):
                self.assertEqual(self.book().status_code, 400)
            self.assertFalse(self.visible())
        self.assertFalse(Booking.objects.exists())

    def test_late_window_does_not_override_capacity_or_cancelled_status(self):
        for index in range(4):
            student = get_user_model().objects.create_user(f"existing{index}@example.com", email_verified=True)
            Booking.objects.create(student=student, session=self.target)
        with patch("tutoring.bookings.timezone.now", return_value=self.start + timedelta(minutes=5)):
            self.assertFalse(self.visible())
            self.assertEqual(self.book().status_code, 400)
            Booking.objects.filter(session=self.target).update(status="cancelled")
            self.target.status = "cancelled"
            self.target.save(update_fields=("status",))
            self.assertFalse(self.visible())
            self.assertEqual(self.book().status_code, 400)

    def commitment(self, kind, start, end):
        row = self.session(tutor=self.student if kind == "teaching" else self.previous_tutor,
            start_at=start, end_at=end)
        if kind == "booking":
            Booking.objects.create(student=self.student, session=row)
        return row

    def remove_commitment(self, row):
        Booking.objects.filter(session__in=(row, self.target)).delete()
        row.delete()

    def test_late_join_uses_remaining_interval_and_15_minute_gap_from_prior_commitment(self):
        now = self.start + timedelta(minutes=5)
        for kind in ("booking", "teaching"):
            for gap, expected in ((timedelta(minutes=15), 201), (timedelta(minutes=15, seconds=-1), 400)):
                end = now - gap
                row = self.commitment(kind, end - timedelta(minutes=30), end)
                with self.subTest(kind=kind, gap=gap), patch("tutoring.bookings.timezone.now", return_value=now):
                    self.assertEqual(self.book().status_code, expected)
                self.remove_commitment(row)
        self.target.refresh_from_db()
        self.assertEqual(self.target.start_at, self.start)

    def test_before_start_still_checks_full_attendance_interval(self):
        # This would have enough separation from a late join, but not from the
        # scheduled start. Future bookings must retain the original gap rule.
        row = self.commitment("booking", self.start - timedelta(minutes=40), self.start - timedelta(minutes=10))
        with patch("tutoring.bookings.timezone.now", return_value=self.start - timedelta(minutes=20)):
            self.assertEqual(self.book().status_code, 400)
        self.assertTrue(Booking.objects.filter(session=row).exists())

    def test_late_join_rejects_overlapping_bookings_and_own_teaching(self):
        now = self.start + timedelta(minutes=5)
        for kind in ("booking", "teaching"):
            row = self.commitment(kind, now - timedelta(minutes=10), now + timedelta(minutes=20))
            with self.subTest(kind=kind), patch("tutoring.bookings.timezone.now", return_value=now):
                self.assertEqual(self.book().status_code, 400)
            self.remove_commitment(row)

    def test_late_join_preserves_15_minute_gap_after_session_end(self):
        now = self.start + timedelta(minutes=5)
        for kind in ("booking", "teaching"):
            for gap, expected in ((timedelta(minutes=15), 201), (timedelta(minutes=15, seconds=-1), 400)):
                start = self.target.end_at + gap
                row = self.commitment(kind, start, start + timedelta(minutes=30))
                with self.subTest(kind=kind, gap=gap), patch("tutoring.bookings.timezone.now", return_value=now):
                    self.assertEqual(self.book().status_code, expected)
                self.remove_commitment(row)

    def test_confirmed_participants_keep_history_and_meeting_access_after_cutoff(self):
        with patch("tutoring.bookings.timezone.now", return_value=self.start - timedelta(minutes=1)):
            response = self.book()
            self.assertEqual(response.status_code, 201)
        booking_id = response.data["id"]
        for offset in (timedelta(minutes=10), timedelta(minutes=30)):
            with self.subTest(offset=offset), patch("tutoring.bookings.timezone.now", return_value=self.start + offset):
                self.assertFalse(self.visible())
                history = self.api.get(reverse("tutoring:bookings-mine"))
                self.assertEqual(history.status_code, 200)
                self.assertEqual(len(history.data), 1)
                self.assertEqual(history.data[0]["id"], booking_id)
                self.assertEqual(history.data[0]["status"], "confirmed")
                self.assertEqual(history.data[0]["meeting_url"], self.target.meeting_url)
        self.assertEqual(Booking.objects.filter(pk=booking_id, status="confirmed").count(), 1)
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "scheduled")
        # Meeting access must still depend on current eligibility after closing.
        UniversityMembership.objects.filter(user=self.student).update(email_verified=False)
        with patch("tutoring.bookings.timezone.now", return_value=self.start + timedelta(minutes=30)):
            self.assertNotIn("meeting_url", self.api.get(reverse("tutoring:bookings-mine")).data[0])
