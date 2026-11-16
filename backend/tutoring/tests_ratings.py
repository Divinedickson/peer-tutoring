from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, close_old_connections, transaction
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from .models import Booking, Course, TutoringSession
from .ratings import submit_rating, with_tutor_ratings
from .tests import TutoringFixture
from universities.models import University


class RatingTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.end = timezone.now() - timedelta(minutes=1)
        self.session = TutoringSession.objects.create(tutor=self.other, course=self.course, topic="Ratings",
            start_at=self.end - timedelta(hours=1), end_at=self.end, meeting_url="https://meet.google.com/test",
            session_type="group")
        self.booking = Booking.objects.create(student=self.user, session=self.session,
            student_attendance_confirmed_at=self.end, tutor_attendance_confirmed_at=self.end)
        self.url = reverse("tutoring:booking-rating", args=[self.booking.pk])

    def rate(self, rating=4):
        return self.api.post(self.url, {"rating": rating}, format="json")

    def history(self):
        return self.api.get(reverse("tutoring:bookings-mine")).data[0]

    def test_save_history_and_duplicate_preserve_original(self):
        self.assertTrue(self.history()["can_rate"])
        first = self.rate()
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data["rating"], 4)
        self.assertIsNotNone(first.data["rated_at"])
        self.assertFalse(first.data["can_rate"])
        self.assertEqual(self.rate(1).status_code, 400)
        history = self.history()
        self.assertEqual((history["rating"], history["rated_at"]), (4, first.data["rated_at"]))

    def test_authentication_ownership_and_methods(self):
        self.api.credentials()
        self.assertEqual(self.rate().status_code, 401)
        stranger = get_user_model().objects.create_user("outsider@example.com", email_verified=True, is_staff=True)
        for user in (self.other, stranger):
            self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(user)))
            self.assertEqual(self.rate().status_code, 404)
        self.assertEqual(self.api.get(self.url).status_code, 405)

    def test_each_attendance_confirmation_required(self):
        for field in ("student_attendance_confirmed_at", "tutor_attendance_confirmed_at"):
            setattr(self.booking, field, None)
            self.booking.save()
            self.assertFalse(self.history()["can_rate"])
            self.assertEqual(self.rate().status_code, 400)
            setattr(self.booking, field, self.end)
        self.booking.save()
        self.assertEqual(self.rate().status_code, 200)

    def test_end_boundary(self):
        with patch("tutoring.ratings.timezone.now", return_value=self.end - timedelta(microseconds=1)):
            self.assertFalse(self.history()["can_rate"])
            self.assertEqual(self.rate().status_code, 400)
        with patch("tutoring.ratings.timezone.now", return_value=self.end):
            self.assertEqual(self.rate().status_code, 200)

    def test_one_on_one_and_minimum_stars_without_current_university_eligibility(self):
        self.session.session_type = "one_on_one"
        self.session.save()
        self.membership.delete()
        self.assertTrue(self.history()["can_rate"])
        self.assertEqual(self.rate(1).status_code, 200)
        self.assertEqual(self.history()["rating"], 1)

    def test_cancelled_booking_and_session_rejected(self):
        self.booking.status = "cancelled"
        self.booking.save()
        self.assertFalse(self.history()["can_rate"])
        self.assertEqual(self.rate().status_code, 400)
        self.booking.status = "confirmed"
        self.booking.save()
        self.session.status = "cancelled"
        self.session.save()
        self.assertFalse(self.history()["can_rate"])
        self.assertEqual(self.rate().status_code, 400)

    def test_invalid_input_and_server_owned_fields(self):
        for rating in (0, 6, -1, 2.5, "5", True, None):
            with self.subTest(rating=rating):
                self.assertEqual(self.rate(rating).status_code, 400)
        for data in ({}, {"rating": 5, "student": self.other.pk}, {"rating": 5, "rated_at": self.end.isoformat()}, {"rating": 5, "review": "text"}):
            self.assertEqual(self.api.post(self.url, data, format="json").status_code, 400)

    def test_group_ratings_are_independent(self):
        student = get_user_model().objects.create_user("second@example.com", email_verified=True)
        second = Booking.objects.create(student=student, session=self.session)
        self.assertEqual(self.rate(5).status_code, 200)
        self.url = reverse("tutoring:booking-rating", args=[second.pk])
        self.assertEqual(self.rate().status_code, 404)
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(student)))
        self.assertEqual(self.rate().status_code, 400)
        second.student_attendance_confirmed_at = second.tutor_attendance_confirmed_at = self.end
        second.save()
        self.assertEqual(self.rate(3).status_code, 200)
        result = with_tutor_ratings(TutoringSession.objects.all()).get(pk=self.session.pk)
        self.assertEqual((result.tutor_rating_average, result.tutor_rating_count), (4, 2))

    def test_database_range_and_uniqueness_across_booking_records(self):
        self.assertEqual(self.rate().status_code, 200)
        for invalid in (0, 6):
            with self.assertRaises(IntegrityError), transaction.atomic():
                Booking.objects.filter(pk=self.booking.pk).update(rating=invalid)
        self.booking.refresh_from_db()
        self.booking.status = "cancelled"
        self.booking.save()
        replacement = Booking.objects.create(student=self.user, session=self.session,
            student_attendance_confirmed_at=self.end, tutor_attendance_confirmed_at=self.end)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Booking.objects.filter(pk=replacement.pk).update(rating=5)
        self.url = reverse("tutoring:booking-rating", args=[replacement.pk])
        self.assertEqual(self.rate().status_code, 400)
        self.assertFalse(self.history()["can_rate"])

    def test_uniqueness_race_returns_controlled_error_and_transaction_survives(self):
        with patch("tutoring.ratings.Booking.save", side_effect=IntegrityError("private SQL details")):
            response = self.rate()
        self.assertEqual(response.status_code, 400)
        self.assertNotIn("SQL", str(response.data))
        self.assertIsNone(self.history()["rating"])

    def test_aggregation_across_sessions_and_courses_and_zero_ratings(self):
        self.rate(5)
        course = Course.objects.create(university=self.university, code="TEST102", title="Other course")
        past = TutoringSession.objects.create(tutor=self.other, course=course, topic="Past", start_at=self.session.start_at,
            end_at=self.end, meeting_url="https://meet.google.com/test")
        Booking.objects.create(student=self.user, session=past, rating=1, rated_at=self.end)
        self.application(status="approved")
        upcoming = TutoringSession.objects.create(tutor=self.user, course=self.course, topic="Upcoming",
            start_at=timezone.now() + timedelta(days=1), end_at=timezone.now() + timedelta(days=1, hours=1),
            meeting_url="https://meet.google.com/test")
        row = self.api.get(reverse("tutoring:sessions")).data[0]
        self.assertEqual((row["tutor_rating_average"], row["tutor_rating_count"]), (None, 0))
        self.assertNotIn("rating", row)
        self.assertNotIn("rated_at", row)
        result = with_tutor_ratings(TutoringSession.objects.all()).get(pk=self.session.pk)
        self.assertEqual((result.tutor_rating_average, result.tutor_rating_count), (3, 2))
        # Browse reports the current tutor's full historical aggregate.
        past.tutor = self.user
        past.save()
        row = self.api.get(reverse("tutoring:sessions")).data[0]
        self.assertEqual(row["id"], upcoming.pk)
        self.assertEqual((row["tutor_rating_average"], row["tutor_rating_count"]), (1, 1))


class ConcurrentRatingTests(TransactionTestCase):
    def test_concurrent_submissions_save_only_one_rating(self):
        User = get_user_model()
        student = User.objects.create_user("student@example.com")
        tutor = User.objects.create_user("tutor@example.com")
        university = University.objects.create(name="Concurrent Ratings University")
        course = Course.objects.create(university=university, code="TEST101", title="Test")
        end = timezone.now() - timedelta(minutes=1)
        session = TutoringSession.objects.create(tutor=tutor, course=course, topic="Concurrent ratings",
            start_at=end - timedelta(hours=1), end_at=end, meeting_url="https://meet.google.com/test")
        booking = Booking.objects.create(student=student, session=session,
            student_attendance_confirmed_at=end, tutor_attendance_confirmed_at=end)
        barrier = Barrier(2)

        def rate(value):
            close_old_connections()
            try:
                user = User.objects.get(pk=student.pk)
                barrier.wait(timeout=10)
                try:
                    return submit_rating(user, booking.pk, value).rating
                except ValidationError:
                    return None
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(rate, value) for value in (1, 5)]
            results = [future.result(timeout=30) for future in futures]
        saved = [value for value in results if value is not None]
        self.assertEqual(len(saved), 1)
        booking.refresh_from_db()
        self.assertEqual(booking.rating, saved[0])
        self.assertIsNotNone(booking.rated_at)
