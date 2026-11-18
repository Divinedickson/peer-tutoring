from datetime import datetime, timedelta, timezone as datetime_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.db import transaction
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

from .models import Booking, TutoringSession
from .sessions import cancel_tutoring_session
from .tests import TutoringFixture


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   FRONTEND_ORIGIN="https://study.example/", TIME_ZONE="America/New_York")
class CancellationEmailTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.user.first_name, self.user.last_name = "Example", "Tutor"
        self.user.save()
        self.student2 = get_user_model().objects.create_user("second@example.com")
        self.start = timezone.now() + timedelta(days=2)
        self.target = TutoringSession.objects.create(
            tutor=self.user, course=self.course, topic="Review concepts", session_type="group",
            start_at=self.start, end_at=self.start + timedelta(hours=1),
            meeting_url="https://meet.google.com/test-placeholder")
        self.url = reverse("tutoring:session-cancel", args=[self.target.pk])

    def cancel(self):
        return self.api.post(self.url, {"reason": " Schedule changed "}, format="json")

    def test_individual_group_messages_only_for_confirmed_students(self):
        old_time = timezone.now() - timedelta(days=1)
        old = Booking.objects.create(student=self.user, session=self.target,
                                     status="cancelled", cancelled_at=old_time)
        for student in (self.other, self.student2):
            Booking.objects.create(student=student, session=self.target)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            self.assertEqual(self.cancel().status_code, 200)
            self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(len(callbacks), 2)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual({tuple(message.to) for message in mail.outbox},
                         {(self.other.email,), (self.student2.email,)})
        for message in mail.outbox:
            self.assertEqual(message.cc, [])
            self.assertEqual(message.bcc, [])
            for value in ("Example Tutor", str(self.course), self.target.topic,
                          "Schedule changed", "https://study.example/my-bookings",
                          "Timezone: America/New_York"):
                self.assertIn(value, message.body)
            self.assertNotIn(self.target.meeting_url, message.body)
            for person in (self.user, self.other, self.student2):
                self.assertNotIn(person.email, message.body)
        old.refresh_from_db()
        self.assertEqual(old.cancelled_at, old_time)

    def test_one_on_one_and_repeat_send_once(self):
        self.target.session_type = "one_on_one"
        self.target.save()
        Booking.objects.create(student=self.other, session=self.target)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            first = self.cancel()
            second = self.api.post(self.url, {}, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.data, first.data)
        self.assertEqual(len(callbacks), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_no_confirmed_bookings_no_messages(self):
        Booking.objects.create(student=self.other, session=self.target,
                               status="cancelled", cancelled_at=timezone.now())
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            self.assertEqual(self.cancel().status_code, 200)
        self.assertEqual(callbacks, [])
        self.assertEqual(len(mail.outbox), 0)

    def test_outer_rollback_discards_messages_and_cancellation(self):
        booking = Booking.objects.create(student=self.other, session=self.target)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with self.assertRaises(RuntimeError), transaction.atomic():
                cancel_tutoring_session(self.user, self.target.pk, "Changed")
                raise RuntimeError("Roll back outer transaction")
        self.assertEqual(callbacks, [])
        self.assertEqual(len(mail.outbox), 0)
        self.target.refresh_from_db()
        booking.refresh_from_db()
        self.assertEqual(self.target.status, "scheduled")
        self.assertEqual(booking.status, "confirmed")

    def test_failure_keeps_success_continues_other_student_and_logs_no_private_data(self):
        for student in (self.other, self.student2):
            Booking.objects.create(student=student, session=self.target)
        with patch("tutoring.emails.send_mail", side_effect=[RuntimeError("private backend detail"), 1]) as send:
            with self.assertLogs("tutoring.emails", level="ERROR") as logs:
                with self.captureOnCommitCallbacks(execute=True):
                    self.assertEqual(self.cancel().status_code, 200)
            self.assertEqual(send.call_count, 2)
            with self.captureOnCommitCallbacks(execute=True) as repeat:
                self.assertEqual(self.cancel().status_code, 200)
            self.assertEqual(repeat, [])
            self.assertEqual(send.call_count, 2)
        self.assertEqual(len(logs.output), 1)
        for value in ("private backend detail", self.other.email, "Schedule changed"):
            self.assertNotIn(value, logs.output[0])
        self.assertIn(f"session_id={self.target.pk}", logs.output[0])
        self.target.refresh_from_db()
        self.assertEqual(self.target.status, "cancelled")
        self.assertEqual(Booking.objects.filter(status="cancelled").count(), 2)

    def test_zero_deliveries_is_logged_without_failing_cancellation(self):
        Booking.objects.create(student=self.other, session=self.target)
        with patch("tutoring.emails.send_mail", return_value=0):
            with self.assertLogs("tutoring.emails", level="ERROR"):
                with self.captureOnCommitCallbacks(execute=True):
                    self.assertEqual(self.cancel().status_code, 200)

    def test_scheduled_times_have_date_zone_and_dst_offset(self):
        # Future fixed dates test both sides of DST without waiting or relying
        # on the operating system's locale/current timezone.
        Booking.objects.create(student=self.other, session=self.target)
        for month, expected in ((1, "10:00 EST (UTC-0500)"), (7, "11:00 EDT (UTC-0400)")):
            with self.subTest(month=month):
                self.target.start_at = datetime(2099, month, 10, 15, tzinfo=datetime_timezone.utc)
                self.target.end_at = self.target.start_at + timedelta(hours=1)
                self.target.status = "scheduled"
                self.target.save()
                Booking.objects.update(status="confirmed")
                with self.captureOnCommitCallbacks(execute=True):
                    self.cancel()
                self.assertIn(f"2099-{month:02}-10 {expected}", mail.outbox[-1].body)

    def test_rejected_cancellation_registers_no_messages(self):
        Booking.objects.create(student=self.other, session=self.target)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            self.assertEqual(self.api.post(self.url, {}, format="json").status_code, 400)
        self.assertEqual(callbacks, [])
        self.assertEqual(len(mail.outbox), 0)
