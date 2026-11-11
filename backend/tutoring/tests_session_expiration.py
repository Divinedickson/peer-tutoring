from datetime import timedelta
from unittest.mock import patch

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from universities.models import UniversityMembership
from .models import Booking, TutoringSession
from .tests import TutoringFixture


class SessionExpirationTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.application(status="approved")
        self.start = timezone.now() + timedelta(days=2)
        self.cutoff = self.start + timedelta(minutes=10)
        self.url = reverse("tutoring:sessions-mine")
        UniversityMembership.objects.create(user=self.other, university=self.university,
            university_email="participant@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        # Construct access credentials before freezing the server's audit clock.
        self.tutor_access = str(AccessToken.for_user(self.user))
        self.student_access = str(AccessToken.for_user(self.other))

    def session(self, **changes):
        data = dict(tutor=self.user, course=self.course, topic="Expiration example",
            start_at=self.start, end_at=self.start + timedelta(hours=1),
            meeting_url="https://meet.google.com/history-placeholder")
        return TutoringSession.objects.create(**{**data, **changes})

    def history(self, now):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.tutor_access)
        with patch("tutoring.session_history.timezone.now", return_value=now):
            response = self.api.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        return {row["id"]: row for row in response.data}

    def book(self, session, now):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.student_access)
        with patch("tutoring.bookings.timezone.now", return_value=now):
            response = self.api.post(reverse("tutoring:bookings"), {"session": session.pk}, format="json")
        return response

    def cancel(self, booking_id, now):
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.student_access)
        with patch("tutoring.bookings.timezone.now", return_value=now):
            response = self.api.post(reverse("tutoring:booking-cancel", args=[booking_id]), {}, format="json")
        self.assertEqual(response.status_code, 200)
        return response

    def test_empty_sessions_expire_exactly_at_cutoff_for_both_types(self):
        rows = [self.session(session_type=kind) for kind in ("one_on_one", "group")]
        before = self.history(self.cutoff - timedelta(microseconds=1))
        at = self.history(self.cutoff)
        later = self.history(self.cutoff + timedelta(days=1))
        for row in rows:
            self.assertEqual(before[row.pk]["status"], "scheduled")
            self.assertEqual(at[row.pk]["status"], "expired")
            self.assertEqual(later[row.pk]["status"], "expired")
            row.refresh_from_db()
            self.assertEqual(row.status, "scheduled")
            self.assertIsNone(row.cancelled_at)
            self.assertEqual(at[row.pk]["updated_at"], before[row.pk]["updated_at"])
        self.assertEqual(TutoringSession.objects.count(), 2)

    def test_confirmed_at_cutoff_keeps_session_scheduled_and_meeting_access(self):
        for kind in ("one_on_one", "group"):
            row = self.session(session_type=kind, start_at=self.start, end_at=self.start + timedelta(hours=1))
            response = self.book(row, self.start - timedelta(minutes=1))
            self.assertEqual(response.status_code, 201)
            self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "scheduled")
            self.assertEqual(self.history(self.cutoff + timedelta(days=1))[row.pk]["status"], "scheduled")
            self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.student_access)
            with patch("tutoring.session_history.timezone.now", return_value=self.cutoff):
                history = self.api.get(reverse("tutoring:bookings-mine")).data
            self.assertIn("meeting_url", next(item for item in history if item["id"] == response.data["id"]))
            # Avoid a second fixture booking conflicting with the first session.
            self.start += timedelta(days=1)
            self.cutoff = self.start + timedelta(minutes=10)

    def test_last_booking_cancelled_before_or_exactly_at_cutoff_expires(self):
        for offset in (timedelta(microseconds=-1), timedelta()):
            row = self.session(session_type="group")
            booked = self.book(row, self.start - timedelta(minutes=1))
            self.assertEqual(booked.status_code, 201)
            self.cancel(booked.data["id"], self.cutoff + offset)
            self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "expired")
            self.assertEqual(self.history(self.cutoff + timedelta(days=1))[row.pk]["status"], "expired")
        self.assertEqual(Booking.objects.count(), 2)

    def test_later_cancellation_cannot_retroactively_expire_session_without_earlier_history_read(self):
        row = self.session(session_type="group")
        booked = self.book(row, self.start + timedelta(minutes=5))
        self.assertEqual(booked.status_code, 201)
        cancelled = self.cancel(booked.data["id"], self.cutoff + timedelta(microseconds=1))
        self.assertEqual(self.history(self.cutoff + timedelta(days=1))[row.pk]["status"], "scheduled")
        self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "scheduled")
        self.assertEqual(Booking.objects.get(pk=booked.data["id"]).status, "cancelled")
        self.assertNotIn("meeting_url", cancelled.data)
        # Repeated student cancellation retains the original audit boundary.
        repeated = self.cancel(booked.data["id"], self.cutoff + timedelta(days=2))
        self.assertEqual(repeated.data, cancelled.data)
        self.assertEqual(self.history(self.cutoff + timedelta(days=3))[row.pk]["status"], "scheduled")

    def test_group_with_one_remaining_booking_at_cutoff_does_not_expire(self):
        row = self.session(session_type="group")
        first = self.book(row, self.start - timedelta(minutes=1))
        self.assertEqual(first.status_code, 201)
        # Seed a second participant whose account remains distinct from tutor.
        from django.contrib.auth import get_user_model
        second_student = get_user_model().objects.create_user("secondparticipant@example.com", email_verified=True)
        with patch("tutoring.session_history.timezone.now", return_value=self.start):
            second = Booking.objects.create(student=second_student, session=row)
        self.cancel(first.data["id"], self.cutoff - timedelta(seconds=1))
        self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "scheduled")
        second.status = "cancelled"
        second.cancelled_at = self.cutoff + timedelta(seconds=1)
        second.save(update_fields=("status", "cancelled_at"))
        self.assertEqual(self.history(self.cutoff + timedelta(days=1))[row.pk]["status"], "scheduled")

    def test_rebooking_before_cutoff_counts_only_the_replacement_at_cutoff(self):
        row = self.session(session_type="group")
        first = self.book(row, self.start - timedelta(minutes=1))
        self.assertEqual(first.status_code, 201)
        self.cancel(first.data["id"], self.start + timedelta(minutes=2))
        replacement = self.book(row, self.start + timedelta(minutes=3))
        self.assertEqual(replacement.status_code, 201)
        self.assertNotEqual(first.data["id"], replacement.data["id"])
        self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "scheduled")
        self.cancel(replacement.data["id"], self.cutoff - timedelta(microseconds=1))
        self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "expired")

    def test_explicit_tutor_cancellation_remains_cancelled(self):
        row = self.session(session_type="group")
        booked = self.book(row, self.start - timedelta(minutes=2))
        self.assertEqual(booked.status_code, 201)
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.tutor_access)
        with patch("tutoring.sessions.timezone.now", return_value=self.start - timedelta(minutes=1)):
            response = self.api.post(reverse("tutoring:session-cancel", args=[row.pk]), {"reason": "Unavailable"}, format="json")
        self.assertEqual(response.status_code, 200)
        history = self.history(self.cutoff + timedelta(days=1))[row.pk]
        self.assertEqual(history["status"], "cancelled")
        self.assertEqual(history["cancelled_at"], response.data["cancelled_at"])
        self.assertEqual(history["cancellation_reason"], "Unavailable")

    def test_booking_created_after_cutoff_does_not_rewrite_historical_occupancy(self):
        row = self.session(session_type="group")
        # The booking API rejects this time; simulate a legacy/imported row.
        with patch("tutoring.session_history.timezone.now", return_value=self.cutoff + timedelta(seconds=1)):
            Booking.objects.create(student=self.other, session=row)
        self.assertEqual(self.history(self.cutoff + timedelta(days=1))[row.pk]["status"], "expired")

    def test_missing_legacy_cancellation_time_does_not_assume_empty_at_cutoff(self):
        row = self.session()
        Booking.objects.create(student=self.other, session=row, status="cancelled")
        self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "scheduled")

    def test_history_preserves_ownership_authentication_and_lost_eligibility_access(self):
        own = self.session()
        other = self.session(tutor=self.other)
        self.membership.delete()
        self.assertEqual(set(self.history(self.cutoff)), {own.pk})
        self.assertEqual(self.history(self.cutoff)[own.pk]["status"], "expired")
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.student_access)
        with patch("tutoring.session_history.timezone.now", return_value=self.cutoff):
            response = self.api.get(self.url, {"tutor": self.user.pk})
        self.assertEqual([row["id"] for row in response.data], [other.pk])
        self.api.credentials()
        self.assertEqual(self.api.get(self.url).status_code, 401)

    def test_history_does_not_change_booking_windows_or_reopen_expired_sessions(self):
        row = self.session(session_type="group")
        self.assertEqual(self.history(self.cutoff)[row.pk]["status"], "expired")
        self.assertEqual(self.book(row, self.cutoff).status_code, 400)
        with patch("tutoring.session_history.timezone.now", return_value=self.cutoff):
            self.assertEqual(self.api.get(reverse("tutoring:sessions")).data, [])
        row.session_type = "one_on_one"
        row.save(update_fields=("session_type",))
        self.assertEqual(self.history(self.start)[row.pk]["status"], "scheduled")
        self.assertEqual(self.book(row, self.start).status_code, 400)

    def test_history_uses_one_query_for_rows_and_occupancy_without_writes(self):
        self.session()
        with CaptureQueriesContext(connection) as first:
            self.history(self.cutoff)
        for index in range(6):
            row = self.session(topic=f"History {index}")
            Booking.objects.create(student=self.other, session=row, status="cancelled", cancelled_at=self.cutoff + timedelta(seconds=1))
        with CaptureQueriesContext(connection) as many:
            self.assertEqual(len(self.history(self.cutoff)), 7)
        self.assertEqual(len(many), len(first))
        for query in many:
            self.assertTrue(query["sql"].lstrip().upper().startswith("SELECT"))
