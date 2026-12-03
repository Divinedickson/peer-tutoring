from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta
from threading import Barrier
from zoneinfo import ZoneInfo

from django.db import close_old_connections
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from .models import Course, TutorCourseApproval, TutoringSession
from .tests import TutoringFixture
from . import tests_bookings

NY = ZoneInfo("America/New_York")


def future_monday():
    day = timezone.now().astimezone(NY).date() + timedelta(days=21)
    return datetime.combine(day - timedelta(days=day.weekday()), time.min, tzinfo=NY)


class SessionLimitTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.application(status="approved")
        self.second = Course.objects.create(university=self.university, code="OTHER", title="Other course")
        self.application(course=self.second, status="approved")
        self.monday = future_monday()
        self.url = reverse("tutoring:sessions")

    def seed(self, start, **changes):
        data = dict(tutor=self.user, course=self.course, topic="Example", start_at=start,
            end_at=start + timedelta(minutes=30), meeting_url="https://meet.google.com/placeholder")
        data.update(changes)
        return TutoringSession.objects.create(**data)

    def submit(self, start, course=None):
        return self.api.post(self.url, {"course": (course or self.course).pk, "topic": "Example",
            "start_at": start.isoformat(), "end_at": (start + timedelta(minutes=30)).isoformat(),
            "meeting_url": "https://meet.google.com/placeholder"}, format="json")

    def test_daily_limit_across_courses_and_clear_error(self):
        self.assertEqual(self.submit(self.monday + timedelta(hours=9)).status_code, 201)
        self.assertEqual(self.submit(self.monday + timedelta(hours=12), self.second).status_code, 201)
        self.assertEqual(self.submit(self.monday + timedelta(hours=15)).status_code, 201)
        self.assertEqual(self.submit(self.monday + timedelta(hours=18)).status_code, 201)
        response = self.submit(self.monday + timedelta(hours=21))
        self.assertEqual(response.status_code, 400)
        self.assertIn("4 sessions per calendar day", str(response.data))
        self.assertEqual(TutoringSession.objects.count(), 4)

    def test_weekly_limit_across_courses_and_clear_error(self):
        for day in range(3):
            for hour in (9, 12, 15, 18):
                self.assertEqual(self.submit(self.monday + timedelta(days=day, hours=hour),
                    self.course if hour == 9 else self.second).status_code, 201)
        response = self.submit(self.monday + timedelta(days=3, hours=9))
        self.assertEqual(response.status_code, 400)
        self.assertIn("12 sessions per Monday-Sunday calendar week", str(response.data))
        self.assertEqual(TutoringSession.objects.count(), 12)

    def test_day_boundaries_use_new_york_not_utc_or_request_offset(self):
        self.seed(self.monday + timedelta(hours=9))
        self.seed(self.monday + timedelta(hours=12))
        self.seed(self.monday + timedelta(hours=15))
        self.seed(self.monday + timedelta(hours=18))
        # UTC has already moved to Tuesday, but New York is still Monday.
        late = (self.monday + timedelta(hours=23)).astimezone(ZoneInfo("UTC"))
        self.assertEqual(self.submit(late).status_code, 400)
        self.assertEqual(self.submit((self.monday + timedelta(days=1)).astimezone(ZoneInfo("UTC"))).status_code, 201)

    def test_week_boundary_is_monday_midnight_new_york(self):
        for day in range(3):
            for hour in (9, 12, 15, 18):
                self.seed(self.monday + timedelta(days=day, hours=hour))
        # Monday in UTC is still Sunday in New York and belongs to the full week.
        sunday = (self.monday + timedelta(days=6, hours=23)).astimezone(ZoneInfo("UTC"))
        self.assertEqual(self.submit(sunday).status_code, 400)
        self.assertEqual(self.submit(self.monday + timedelta(days=7)).status_code, 201)

    def test_session_counts_by_start_even_when_end_crosses_day_and_week(self):
        sunday = self.monday + timedelta(days=6, hours=23, minutes=45)
        self.seed(sunday)
        self.seed(sunday - timedelta(hours=9))
        self.seed(sunday - timedelta(hours=12))
        self.assertEqual(self.submit(sunday - timedelta(hours=3)).status_code, 201)
        self.assertEqual(self.submit(sunday - timedelta(hours=6)).status_code, 400)
        self.assertEqual(self.submit(self.monday + timedelta(days=7, hours=1)).status_code, 201)

    def test_cancelled_sessions_excluded_and_tutor_cancellation_frees_daily_slot(self):
        first = self.seed(self.monday + timedelta(hours=9))
        self.seed(self.monday + timedelta(hours=12))
        self.seed(self.monday + timedelta(hours=15))
        self.seed(self.monday + timedelta(hours=18))
        candidate = self.monday + timedelta(hours=21)
        self.assertEqual(self.submit(candidate).status_code, 400)
        response = self.api.post(reverse("tutoring:session-cancel", args=[first.pk]), {"reason": "Schedule changed"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.submit(candidate).status_code, 201)

    def test_tutor_cancellation_frees_weekly_slot(self):
        rows = [self.seed(self.monday + timedelta(days=day, hours=hour)) for day in range(3) for hour in (9, 12, 15, 18)]
        candidate = self.monday + timedelta(days=3, hours=9)
        self.assertEqual(self.submit(candidate).status_code, 400)
        self.assertEqual(self.api.post(reverse("tutoring:session-cancel", args=[rows[0].pk]),
            {"reason": "Schedule changed"}, format="json").status_code, 200)
        self.assertEqual(self.submit(candidate).status_code, 201)

    def test_other_tutors_do_not_consume_capacity(self):
        for hour in (9, 12, 15):
            self.seed(self.monday + timedelta(hours=hour), tutor=self.other)
        self.assertEqual(self.submit(self.monday + timedelta(hours=9)).status_code, 201)

    def test_day_boundaries_on_spring_and_fall_dst_transitions(self):
        year = timezone.now().year + 1
        march = datetime(year, 3, 8, tzinfo=NY)
        november = datetime(year, 11, 1, tzinfo=NY)
        for base in (march, november):
            sunday = base + timedelta(days=(6 - base.weekday()) % 7)
            self.seed(sunday + timedelta(minutes=15))
            self.seed(sunday + timedelta(hours=12))
            self.seed(sunday + timedelta(hours=15))
            self.seed(sunday + timedelta(hours=18))
            self.assertEqual(self.submit((sunday + timedelta(hours=23)).astimezone(ZoneInfo("UTC"))).status_code, 400)
            self.assertEqual(self.submit((sunday + timedelta(days=1)).astimezone(ZoneInfo("UTC"))).status_code, 201)

    def test_week_boundaries_across_dst_changes(self):
        year = timezone.now().year + 1
        for base in (datetime(year, 3, 8, tzinfo=NY), datetime(year, 11, 1, tzinfo=NY)):
            sunday = base + timedelta(days=(6 - base.weekday()) % 7)
            monday = sunday - timedelta(days=6)
            for day in range(3):
                for hour in (9, 12, 15, 18):
                    self.seed(monday + timedelta(days=day, hours=hour))
            self.assertEqual(self.submit((sunday + timedelta(hours=23)).astimezone(ZoneInfo("UTC"))).status_code, 400)
            self.assertEqual(self.submit((sunday + timedelta(days=1)).astimezone(ZoneInfo("UTC"))).status_code, 201)


class SessionLimitConcurrencyTests(TransactionTestCase):
    setUp = tests_bookings.BookingConcurrencyTests.setUp
    person = tests_bookings.BookingConcurrencyTests.person
    course_for = tests_bookings.BookingConcurrencyTests.course_for
    session = tests_bookings.BookingConcurrencyTests.session

    def compete(self, weekly):
        TutoringSession.objects.all().delete()
        TutorCourseApproval.objects.create(user=self.tutor, course=self.course2, grade="A",
            supporting_explanation="Self-reported", status="approved")
        monday = future_monday()
        seeds = [(day, hour) for day in range(2) for hour in (9, 12, 15, 18)] + [(2, 9), (2, 12), (2, 15)] if weekly else [(0, 9), (0, 12), (0, 15)]
        for day, hour in seeds:
            start = monday + timedelta(days=day, hours=hour)
            TutoringSession.objects.create(tutor=self.tutor, course=self.course, topic="Existing", start_at=start,
                end_at=start + timedelta(minutes=30), meeting_url="https://meet.google.com/placeholder")
        barrier = Barrier(2)

        def submit(index):
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.tutor)))
                start = monday + (timedelta(days=3 + index, hours=9) if weekly else timedelta(hours=18 + 3 * index))
                barrier.wait(timeout=10)
                response = client.post(reverse("tutoring:sessions"), {"course": (self.course, self.course2)[index].pk,
                    "topic": "Last slot", "start_at": start.isoformat(), "end_at": (start + timedelta(minutes=30)).isoformat(),
                    "meeting_url": "https://meet.google.com/placeholder"}, format="json")
                return response.status_code, str(response.data) if response.status_code == 400 else "created"
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(submit, range(2)))
        self.assertEqual(sorted(status for status, _ in results), [201, 400])
        error = next(message for status, message in results if status == 400)
        self.assertIn("12 sessions per Monday-Sunday calendar week" if weekly else "4 sessions per calendar day", error)
        self.assertEqual(TutoringSession.objects.filter(tutor=self.tutor, status="scheduled").count(), 12 if weekly else 4)

    def test_competing_for_last_daily_slot_across_courses(self):
        self.compete(weekly=False)

    def test_competing_for_last_weekly_slot_across_courses(self):
        self.compete(weekly=True)
