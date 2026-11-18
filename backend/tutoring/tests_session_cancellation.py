from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.core import mail
from django.db import close_old_connections, connection
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from .models import Booking, TutoringSession
from .tests import TutoringFixture
from . import tests_bookings


class TutorCancellationTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.start = timezone.now() + timedelta(days=2)
        self.target = TutoringSession.objects.create(tutor=self.user, course=self.course,
            topic="Example", start_at=self.start, end_at=self.start + timedelta(hours=1),
            meeting_url="https://meet.google.com/example-placeholder")
        self.url = reverse("tutoring:session-cancel", args=[self.target.pk])

    def cancel(self, data=None):
        return self.api.post(self.url, {"reason": " Schedule changed "} if data is None else data, format="json")

    def test_without_booking_and_owner_history(self):
        before = timezone.now()
        response = self.cancel()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "cancelled")
        self.assertEqual(self.target.cancellation_reason, "Schedule changed")
        self.assertGreaterEqual(self.target.cancelled_at, before)
        self.assertLessEqual(self.target.cancelled_at, timezone.now())
        self.assertFalse(Booking.objects.exists())
        self.assertEqual(self.api.get(reverse("tutoring:sessions-mine")).data, [{**response.data, "bookings": [], "confirmed_seats": 0}])
        self.assertEqual(self.api.get(reverse("tutoring:sessions")).data, [])

    def test_cancels_confirmed_booking_preserves_earlier_cancelled_history(self):
        old_time = timezone.now() - timedelta(days=1)
        old = Booking.objects.create(student=self.other, session=self.target, status="cancelled", cancelled_at=old_time)
        old_updated = old.updated_at
        current = Booking.objects.create(student=self.other, session=self.target)
        self.assertEqual(self.cancel().status_code, 200)
        self.target.refresh_from_db()
        current.refresh_from_db()
        old.refresh_from_db()
        self.assertEqual(current.status, "cancelled")
        self.assertEqual(current.cancelled_at, self.target.cancelled_at)
        self.assertEqual(old.cancelled_at, old_time)
        self.assertEqual(old.updated_at, old_updated)
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.other)))
        history = self.api.get(reverse("tutoring:bookings-mine"))
        self.assertEqual(history.status_code, 200)
        self.assertEqual(len(history.data), 2)
        for row in history.data:
            self.assertEqual(row["status"], "cancelled")
            self.assertEqual(row["session_status"], "cancelled")
            self.assertNotIn("meeting_url", row)

    def test_owner_only_and_missing_share_404_even_without_reason(self):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.other)))
        other = self.cancel({})
        missing = self.api.post(reverse("tutoring:session-cancel", args=[999999]), {}, format="json")
        self.assertEqual(other.status_code, 404)
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(other.data, missing.data)
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "scheduled")

    def test_requires_jwt_and_only_post(self):
        for method in (self.api.get, self.api.put, self.api.patch, self.api.delete):
            self.assertEqual(method(self.url).status_code, 405)
        for header in (None, "Bearer invalid"):
            self.api.credentials(**({} if header is None else {"HTTP_AUTHORIZATION": header}))
            self.assertEqual(self.cancel().status_code, 401)

    def test_initial_reason_required_and_cannot_override_server_fields(self):
        for data in ({}, {"reason": " \n "}, {"reason": None}, {"reason": 123}, []):
            self.assertEqual(self.cancel(data).status_code, 400)
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "scheduled")
        self.assertIsNone(self.target.cancelled_at)
        self.assertEqual(self.cancel({"reason": "Changed", "status": "scheduled",
            "cancelled_at": "2000-01-01T00:00:00Z", "tutor": self.other.pk}).status_code, 200)
        self.target.refresh_from_db()
        self.assertEqual(self.target.tutor_id, self.user.pk)
        self.assertEqual(self.target.status, "cancelled")
        self.assertGreater(self.target.cancelled_at.year, 2000)

    def test_initial_cutoff_at_start_and_after_but_just_before_allowed(self):
        booking = Booking.objects.create(student=self.other, session=self.target)
        for now in (self.start, self.start + timedelta(seconds=1)):
            with patch("tutoring.sessions.timezone.now", return_value=now):
                self.assertEqual(self.cancel().status_code, 400)
        booking.refresh_from_db()
        self.target.refresh_from_db()
        self.assertEqual(booking.status, "confirmed")
        self.assertEqual(self.target.status, "scheduled")
        with patch("tutoring.sessions.timezone.now", return_value=self.start - timedelta(microseconds=1)):
            self.assertEqual(self.cancel().status_code, 200)

    def test_repeat_after_start_preserves_reason_timestamps_and_booking(self):
        booking = Booking.objects.create(student=self.other, session=self.target)
        first = self.cancel()
        booking.refresh_from_db()
        original = (booking.cancelled_at, booking.updated_at)
        with patch("tutoring.sessions.timezone.now", return_value=self.start + timedelta(days=1)):
            for data in ({}, {"reason": "Replacement"}, {"reason": " "}):
                response = self.cancel(data)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data, first.data)
        booking.refresh_from_db()
        self.assertEqual((booking.cancelled_at, booking.updated_at), original)

    def test_lost_eligibility_and_revoked_approval_do_not_prevent_cancellation(self):
        self.application(status="rejected")
        self.membership.delete()
        self.course.is_active = False
        self.course.save()
        self.domain.delete()
        self.assertEqual(self.cancel().status_code, 200)


class TutorCancellationConcurrencyTests(TransactionTestCase):
    # Reuse fixture construction without inheriting or rerunning booking tests.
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
                response = client.post(url, data, format="json")
                return response.status_code, response.data
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            return list(executor.map(submit, operations))

    def test_booking_racing_cancellation_never_leaves_confirmed_booking(self):
        cancelled, booked = self.run_race([
            (self.tutor, reverse("tutoring:session-cancel", args=[self.target.pk]), {"reason": "Unavailable"}),
            (self.student, reverse("tutoring:bookings"), {"session": self.target.pk}),
        ])
        self.assertEqual(cancelled[0], 200)
        self.assertIn(booked[0], (201, 400))
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "cancelled")
        self.assertFalse(Booking.objects.filter(session=self.target, status="confirmed").exists())
        for booking in Booking.objects.filter(session=self.target):
            self.assertEqual(booking.cancelled_at, self.target.cancelled_at)

    def test_concurrent_repeats_return_same_saved_cancellation(self):
        self.target.session_type = "group"
        self.target.save()
        booking = Booking.objects.create(student=self.student, session=self.target)
        Booking.objects.create(student=self.student2, session=self.target)
        url = reverse("tutoring:session-cancel", args=[self.target.pk])
        results = self.run_race([(self.tutor, url, {"reason": reason}) for reason in ("First reason", "Second reason")])
        self.assertEqual([result[0] for result in results], [200, 200])
        self.assertEqual(results[0][1], results[1][1])
        booking.refresh_from_db()
        self.target.refresh_from_db()
        self.assertEqual(booking.cancelled_at, self.target.cancelled_at)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual({tuple(message.to) for message in mail.outbox},
                         {(self.student.email,), (self.student2.email,)})

    def test_delivery_runs_after_real_commit_and_failure_keeps_http_success(self):
        booking = Booking.objects.create(student=self.student, session=self.target)
        observed = []

        def fail_after_commit(*args, **kwargs):
            observed.append((connection.in_atomic_block, connection.get_autocommit(),
                             Booking.objects.get(pk=booking.pk).status))
            raise RuntimeError("Private transport detail")

        client = APIClient()
        client.force_authenticate(self.tutor)
        with patch("tutoring.emails.send_mail", side_effect=fail_after_commit) as send:
            with self.assertLogs("tutoring.emails", level="ERROR"):
                response = client.post(reverse("tutoring:session-cancel", args=[self.target.pk]),
                                       {"reason": "Changed"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(observed, [(False, True, "cancelled")])
        send.assert_called_once()
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "cancelled")
