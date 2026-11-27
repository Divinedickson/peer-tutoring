from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.db import close_old_connections
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken
from tutoring.models import Course, TutoringSession, Booking

User = get_user_model()
SETTINGS = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])

class Fixture:
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("delete@example.com", password="test password", email_verified=True)
        self.other = User.objects.create_user("other@example.com", email_verified=True)
        self.third = User.objects.create_user("third@example.com", email_verified=True)
        self.course = Course.objects.create(code="DELETE101", title="Deletion test")
        self.refresh = RefreshToken.for_user(self.user)
        self.token = str(self.refresh.access_token)
        self.api = APIClient()
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.token)

    def session(self, tutor):
        start = timezone.now() + timedelta(days=1)
        return TutoringSession.objects.create(tutor=tutor, course=self.course, topic="Review", session_type="group",
            start_at=start, end_at=start + timedelta(hours=1), meeting_url="https://meet.google.com/test-only")

    def delete(self, **changes):
        return self.api.post("/api/accounts/delete/", {"password": "test password", "confirm": True, **changes}, format="json")


@override_settings(**SETTINGS)
class SelfDeletionTests(Fixture, TestCase):
    def test_password_confirmation_ownership_and_throttle(self):
        session = self.session(self.user)
        booking = Booking.objects.create(student=self.other, session=session)
        for data in ({"password": "incorrect"}, {"confirm": False}, {"user": self.other.pk}, {"password": ""}, {"confirm": None}):
            self.assertEqual(self.delete(**data).status_code, 400)
            self.assertTrue(User.objects.filter(pk=self.user.pk).exists())
        self.assertEqual(self.delete().status_code, 429)
        booking.refresh_from_db(); session.refresh_from_db()
        self.assertEqual((booking.status, session.status), ("confirmed", "scheduled"))
        self.api.credentials()
        self.assertEqual(self.delete().status_code, 401)

    def test_student_only_frees_seat_preserves_others_and_revokes_both_devices(self):
        session = self.session(self.other)
        Booking.objects.create(student=self.user, session=session)
        retained = Booking.objects.create(student=self.third, session=session)
        second_refresh = RefreshToken.for_user(self.user)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            response = self.delete()
        self.assertEqual(response.status_code, 204)
        self.assertEqual(callbacks, [])
        self.assertEqual(response.cookies["refresh_token"]["max-age"], 0)
        self.assertTrue(Booking.objects.filter(pk=retained.pk).exists())
        self.assertEqual(session.bookings.count(), 1)
        self.assertTrue(User.objects.filter(pk=self.other.pk).exists())
        for refresh in (self.refresh, second_refresh):
            device = APIClient(enforce_csrf_checks=True)
            self.assertEqual(device.get("/api/accounts/me/", HTTP_AUTHORIZATION="Bearer " + str(refresh.access_token)).status_code, 401)
            csrf = device.get("/api/accounts/csrf/").data["csrfToken"]
            device.cookies["refresh_token"] = str(refresh)
            self.assertEqual(device.post("/api/accounts/refresh/", {}, HTTP_X_CSRFTOKEN=csrf).status_code, 401)
        self.assertEqual(self.delete().status_code, 401)

    def test_both_roles_individual_notifications_and_removed_history(self):
        hosted = self.session(self.user)
        for student in (self.other, self.third):
            Booking.objects.create(student=student, session=hosted)
        Booking.objects.create(student=self.other, session=hosted, status="cancelled", cancelled_at=timezone.now())
        elsewhere = self.session(self.other)
        Booking.objects.create(student=self.user, session=elsewhere)
        retained = Booking.objects.create(student=self.third, session=elsewhere)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            self.assertEqual(self.delete().status_code, 204)
        self.assertEqual(len(callbacks), 2)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual({m.to[0] for m in mail.outbox}, {self.other.email, self.third.email})
        for message in mail.outbox:
            self.assertEqual(len(message.to), 1)
            self.assertIn("/tutors", message.body)
            self.assertNotIn("/my-bookings", message.body)
            self.assertIn("removed", message.body)
        self.assertFalse(TutoringSession.objects.filter(pk=hosted.pk).exists())
        self.assertFalse(Booking.objects.filter(session_id=hosted.pk).exists())
        self.assertTrue(Booking.objects.filter(pk=retained.pk).exists())
        self.assertEqual(self.delete().status_code, 401)
        self.assertEqual(len(mail.outbox), 2)

    def test_rollback_discards_notifications_and_keeps_records(self):
        session = self.session(self.user)
        booking = Booking.objects.create(student=self.other, session=session)
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with patch.object(User, "delete", side_effect=RuntimeError("test rollback")):
                with self.assertLogs("accounts.deletion_views", level="ERROR"):
                    self.assertEqual(self.delete().status_code, 503)
        self.assertEqual(callbacks, [])
        session.refresh_from_db(); booking.refresh_from_db()
        self.assertEqual((session.status, booking.status), ("scheduled", "confirmed"))
        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())

    def test_delivery_failure_does_not_undo_deletion(self):
        Booking.objects.create(student=self.other, session=self.session(self.user))
        with patch("tutoring.emails.send_mail", side_effect=RuntimeError("private mail failure")):
            with self.assertLogs("tutoring.emails", level="ERROR") as logs:
                with self.captureOnCommitCallbacks(execute=True):
                    self.assertEqual(self.delete().status_code, 204)
        self.assertNotIn("private mail failure", str(logs.output))
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())


@override_settings(**SETTINGS)
class ConcurrentSelfDeletionTests(Fixture, TransactionTestCase):
    def test_simultaneous_requests_send_once(self):
        Booking.objects.create(student=self.other, session=self.session(self.user))
        barrier = Barrier(2)
        def run():
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + self.token)
                barrier.wait(timeout=10)
                return client.post("/api/accounts/delete/", {"password": "test password", "confirm": True}, format="json").status_code
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: run(), range(2)))
        self.assertIn(204, results)
        self.assertTrue(all(r in (204, 401) for r in results), results)
        self.assertEqual(len(mail.outbox), 1)
