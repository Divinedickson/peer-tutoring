from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth.models import Permission
from django.urls import reverse
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from universities.models import UniversityMembership
from .models import Booking, TutoringSession
from .tests import TutoringFixture


class MeetingAccessTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.approval = self.application(status="approved")
        self.student_membership = UniversityMembership.objects.create(
            user=self.other, university=self.university, university_email="student@students.example.edu",
            email_verified=True, current_student_confirmed=True, age_18_or_older_confirmed=True,
        )
        self.start = timezone.now() + timedelta(days=1)
        self.session = TutoringSession.objects.create(
            tutor=self.user, course=self.course, topic="Practice", start_at=self.start,
            end_at=self.start + timedelta(hours=1), meeting_url="https://meet.google.com/test-only",
        )
        self.booking = Booking.objects.create(student=self.other, session=self.session)
        self.tokens = {user.pk: str(AccessToken.for_user(user)) for user in (self.user, self.other)}

    def history(self, tutor=False):
        user = self.user if tutor else self.other
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + self.tokens[user.pk])
        response = self.api.get(reverse("tutoring:sessions-mine" if tutor else "tutoring:bookings-mine"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        return response.data[0]

    def test_both_histories_enforce_exact_scheduled_window(self):
        for instant, allowed in ((self.start - timedelta(microseconds=1), False), (self.start, True),
                                 (self.session.end_at - timedelta(microseconds=1), True),
                                 (self.session.end_at, False), (self.session.end_at + timedelta(seconds=1), False)):
            with self.subTest(instant=instant), patch("django.utils.timezone.now", return_value=instant):
                for tutor in (False, True):
                    row = self.history(tutor)
                    self.assertEqual("meeting_url" in row, allowed)
                    if allowed:
                        self.assertEqual(row["meeting_url"], self.session.meeting_url)
                    self.assertEqual(row["id"], self.session.pk if tutor else self.booking.pk)

    def test_current_eligibility_and_approval_are_required_for_both_links(self):
        with patch("django.utils.timezone.now", return_value=self.start):
            for obj, field, invalid in ((self.approval, "status", "rejected"),
                                        (self.membership, "email_verified", False),
                                        (self.domain, "is_active", False),
                                        (self.university, "is_active", False),
                                        (self.course, "is_active", False)):
                original = getattr(obj, field)
                type(obj).objects.filter(pk=obj.pk).update(**{field: invalid})
                for tutor in (False, True):
                    self.assertNotIn("meeting_url", self.history(tutor))
                type(obj).objects.filter(pk=obj.pk).update(**{field: original})
            self.student_membership.email_verified = False
            self.student_membership.save()
            self.assertNotIn("meeting_url", self.history())
            self.assertIn("meeting_url", self.history(tutor=True))

    def test_cancelled_bookings_and_sessions_have_no_student_link(self):
        with patch("django.utils.timezone.now", return_value=self.start):
            Booking.objects.filter(pk=self.booking.pk).update(status="cancelled", cancelled_at=self.start)
            self.assertNotIn("meeting_url", self.history())
            TutoringSession.objects.filter(pk=self.session.pk).update(status="cancelled")
            self.assertNotIn("meeting_url", self.history(tutor=True))
            self.assertNotIn("meeting_url", self.history())

    def test_discovery_keeps_two_sessions_from_one_tutor_without_links(self):
        Booking.objects.all().delete()
        second = TutoringSession.objects.create(tutor=self.user, course=self.course, topic="Second practice",
            start_at=self.start + timedelta(hours=2), end_at=self.start + timedelta(hours=3),
            meeting_url=self.session.meeting_url)
        self.api.credentials(HTTP_AUTHORIZATION="Bearer " + str(AccessToken.for_user(self.other)))
        rows = self.api.get(reverse("tutoring:sessions")).data
        self.assertEqual({row["id"] for row in rows}, {self.session.pk, second.pk})
        self.assertTrue(all(row["tutor"] == self.user.pk and "meeting_url" not in row for row in rows))


class SessionAdminDeletionTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.user.is_staff = True
        self.user.save()
        self.user.user_permissions.add(*Permission.objects.filter(
            content_type__app_label="tutoring", codename__in=("view_tutoringsession", "delete_tutoringsession")))
        self.client.force_login(self.user)
        now = timezone.now()
        self.session = TutoringSession.objects.create(tutor=self.user, course=self.course, topic="Disposable",
            start_at=now + timedelta(days=1), end_at=now + timedelta(days=1, hours=1),
            meeting_url="https://meet.google.com/test-only")
        self.url = reverse("admin:tutoring_tutoringsession_delete", args=[self.session.pk])

    def test_authorized_staff_can_confirm_individual_deletion(self):
        self.assertContains(self.client.get(reverse("admin:tutoring_tutoringsession_change", args=[self.session.pk])), self.url)
        response = self.client.get(self.url)
        self.assertContains(response, 'name="post"')
        self.assertTrue(TutoringSession.objects.filter(pk=self.session.pk).exists())
        self.assertEqual(self.client.post(self.url, {"post": "yes"}).status_code, 302)
        self.assertFalse(TutoringSession.objects.filter(pk=self.session.pk).exists())

    def test_staff_without_delete_permission_cannot_delete(self):
        self.user.user_permissions.remove(Permission.objects.get(
            content_type__app_label="tutoring", codename="delete_tutoringsession"))
        for method in (self.client.get, self.client.post):
            self.assertEqual(method(self.url, {"post": "yes"}).status_code, 403)
        self.assertTrue(TutoringSession.objects.filter(pk=self.session.pk).exists())

    def test_bookings_protect_session_even_when_added_after_confirmation(self):
        self.assertEqual(self.client.get(self.url).status_code, 200)
        booking = Booking.objects.create(student=self.other, session=self.session)
        for status in ("confirmed", "cancelled"):
            Booking.objects.filter(pk=booking.pk).update(status=status)
            for method in (self.client.get, self.client.post):
                response = method(self.url, {"post": "yes"})
                self.assertContains(response, "This session has booking records and cannot be deleted.")
                self.assertContains(response, "My Sessions")
                self.assertContains(response, "attendance, and ratings")
                self.assertNotContains(response, 'name="post"')
            self.assertTrue(Booking.objects.filter(pk=booking.pk).exists())
            self.assertTrue(TutoringSession.objects.filter(pk=self.session.pk).exists())

    def test_bulk_delete_remains_disabled(self):
        url = reverse("admin:tutoring_tutoringsession_changelist")
        self.assertNotContains(self.client.get(url), "delete_selected")
        self.client.post(url, {"action": "delete_selected", "_selected_action": [self.session.pk], "post": "yes"})
        self.assertTrue(TutoringSession.objects.filter(pk=self.session.pk).exists())
