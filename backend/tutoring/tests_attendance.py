from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import close_old_connections
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from .attendance import confirm_attendance
from .models import Booking, Course, TutoringSession
from .tests import TutoringFixture
from universities.models import University


class AttendanceTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.end = timezone.now() - timedelta(minutes=1)
        self.session = TutoringSession.objects.create(tutor=self.other, course=self.course, topic="Attendance",
            start_at=self.end - timedelta(hours=1), end_at=self.end, meeting_url="https://meet.google.com/test",
            session_type="group")
        self.booking = Booking.objects.create(student=self.user, session=self.session)
        self.url = reverse("tutoring:booking-confirm-attendance", args=[self.booking.pk])

    def confirm(self, user, data=None):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))
        return self.api.post(self.url, {} if data is None else data, format="json")

    def test_student_then_tutor_and_original_times_survive_repeats(self):
        first = self.confirm(self.user)
        self.assertEqual(first.status_code, 200)
        self.assertIsNotNone(first.data["student_attendance_confirmed_at"])
        self.assertIsNone(first.data["tutor_attendance_confirmed_at"])
        self.assertFalse(first.data["attendance_confirmed"])
        self.assertFalse(first.data["can_confirm_attendance"])
        second = self.confirm(self.other)
        self.assertTrue(second.data["attendance_confirmed"])
        self.booking.refresh_from_db()
        saved = (self.booking.student_attendance_confirmed_at, self.booking.tutor_attendance_confirmed_at, self.booking.updated_at)
        self.confirm(self.user)
        self.confirm(self.other)
        self.booking.refresh_from_db()
        self.assertEqual(saved, (self.booking.student_attendance_confirmed_at, self.booking.tutor_attendance_confirmed_at, self.booking.updated_at))

    def test_tutor_then_student(self):
        first = self.confirm(self.other)
        self.assertIsNone(first.data["student_attendance_confirmed_at"])
        self.assertIsNotNone(first.data["tutor_attendance_confirmed_at"])
        self.assertFalse(first.data["attendance_confirmed"])
        self.assertTrue(self.confirm(self.user).data["attendance_confirmed"])

    def test_early_rejected_and_end_boundary_accepted(self):
        with patch("tutoring.attendance.timezone.now", return_value=self.end - timedelta(microseconds=1)):
            self.assertEqual(self.confirm(self.user).status_code, 400)
            self.assertEqual(self.confirm(self.other).status_code, 400)
        self.booking.refresh_from_db()
        self.assertIsNone(self.booking.student_attendance_confirmed_at)
        self.assertIsNone(self.booking.tutor_attendance_confirmed_at)
        with patch("tutoring.attendance.timezone.now", return_value=self.end):
            self.assertEqual(self.confirm(self.user).status_code, 200)

    def test_cancelled_booking_or_session_rejected_for_both_sides(self):
        self.booking.status = "cancelled"
        self.booking.save()
        for user in (self.user, self.other):
            self.assertEqual(self.confirm(user).status_code, 400)
        self.booking.status = "confirmed"
        self.booking.save()
        self.session.status = "cancelled"
        self.session.save()
        for user in (self.user, self.other):
            self.assertEqual(self.confirm(user).status_code, 400)
        self.booking.refresh_from_db()
        self.assertFalse(self.booking.attendance_confirmed)

    def test_authentication_ownership_and_methods(self):
        self.api.credentials()
        self.assertEqual(self.api.post(self.url, {}, format="json").status_code, 401)
        stranger = get_user_model().objects.create_user("stranger@example.com", email_verified=True, is_staff=True)
        self.assertEqual(self.confirm(stranger).status_code, 404)
        self.assertEqual(self.api.get(self.url).status_code, 405)
        self.url = reverse("tutoring:booking-confirm-attendance", args=[999999])
        self.assertEqual(self.confirm(self.user).status_code, 404)

    def test_clients_cannot_assign_side_or_timestamps(self):
        for data in ({"side": "tutor"}, {"tutor_attendance_confirmed_at": self.end.isoformat()}, {"student": self.other.pk}):
            self.assertEqual(self.confirm(self.user, data).status_code, 400)
        self.booking.refresh_from_db()
        self.assertFalse(self.booking.attendance_confirmed)

    def test_lost_university_eligibility_does_not_prevent_participant_confirmation(self):
        self.membership.delete()
        self.assertEqual(self.confirm(self.user).status_code, 200)
        self.assertEqual(self.confirm(self.other).status_code, 200)

    def test_group_attendees_are_private_and_independent(self):
        second_student = get_user_model().objects.create_user("second@example.com", first_name="Second", email_verified=True)
        second = Booking.objects.create(student=second_student, session=self.session)
        self.confirm(self.user)
        self.confirm(self.other)
        # Tutor can inspect both, but one confirmation never updates another booking.
        response = self.api.get(reverse("tutoring:sessions-mine"))
        self.assertEqual(response.status_code, 200)
        attendees = {row["id"]: row for row in response.data[0]["bookings"]}
        self.assertEqual(len(attendees), 2)
        self.assertTrue(attendees[self.booking.pk]["attendance_confirmed"])
        self.assertFalse(attendees[second.pk]["attendance_confirmed"])
        self.assertTrue(attendees[second.pk]["can_confirm_attendance"])
        self.assertNotIn("email", str(attendees))
        for attendee in attendees.values():
            self.assertNotIn("student", attendee)
            self.assertNotIn("meeting_url", attendee)
        self.confirm(self.user)
        self.assertEqual(self.api.get(reverse("tutoring:sessions-mine")).data, [])
        history = self.api.get(reverse("tutoring:bookings-mine")).data
        self.assertEqual(len(history), 1)
        self.assertNotIn("bookings", history[0])
        self.assertTrue(history[0]["attendance_confirmed"])
        self.url = reverse("tutoring:booking-confirm-attendance", args=[second.pk])
        self.assertEqual(self.confirm(self.user).status_code, 404)

    def test_public_session_serializer_never_exposes_attendees(self):
        from .session_serializers import SessionBrowseSerializer, SessionOwnerSerializer
        for serializer in (SessionBrowseSerializer, SessionOwnerSerializer):
            self.assertNotIn("bookings", serializer(self.session).data)


class ConcurrentAttendanceTests(TransactionTestCase):
    def test_concurrent_participants_and_repeats_preserve_both_first_timestamps(self):
        User = get_user_model()
        student = User.objects.create_user("student@example.com")
        tutor = User.objects.create_user("tutor@example.com")
        university = University.objects.create(name="Concurrency University")
        course = Course.objects.create(university=university, code="TEST101", title="Test")
        end = timezone.now() - timedelta(minutes=1)
        session = TutoringSession.objects.create(tutor=tutor, course=course, topic="Concurrent attendance",
            start_at=end - timedelta(hours=1), end_at=end, meeting_url="https://meet.google.com/test")
        booking = Booking.objects.create(student=student, session=session)
        barrier = Barrier(3)

        def confirm(user_id):
            close_old_connections()
            try:
                user = User.objects.get(pk=user_id)
                barrier.wait(timeout=10)
                row = confirm_attendance(user, booking.pk)
                return row.student_attendance_confirmed_at if user_id == student.pk else row.tutor_attendance_confirmed_at
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = [pool.submit(confirm, user_id) for user_id in (student.pk, student.pk, tutor.pk)]
            results = [future.result(timeout=30) for future in futures]
        self.assertEqual(results[0], results[1])
        booking.refresh_from_db()
        self.assertTrue(booking.attendance_confirmed)
        self.assertEqual(booking.tutor_attendance_confirmed_at, results[2])
