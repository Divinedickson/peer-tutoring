import uuid
from datetime import timedelta
from unittest.mock import patch

from django.contrib.admin.models import DELETION, LogEntry
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core import mail
from django.db.models import ProtectedError
from django.test import Client, TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
from rest_framework_simplejwt.tokens import RefreshToken
from django.urls import reverse
from django.utils import timezone

from tutoring.models import Booking, Course, TutorCourseApproval, TutoringSession
from universities.models import University, UniversityEmailDomain, UniversityMembership
from .models import StudentSignup

User = get_user_model()


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   EMAIL_VERIFICATION_CONSOLE_COPY=False,
                   PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class UserAdminDeletionTests(TestCase):
    """Exercise the real admin views, not a direct ORM deletion bypass."""

    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser("admin@example.com")
        cls.university = University.objects.create(name="Example University")
        cls.domain = UniversityEmailDomain.objects.create(
            university=cls.university, domain="students.example.edu",
        )
        cls.course = Course.objects.create(
            university=cls.university, code="TEST101", title="Test course",
        )

    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.client.force_login(self.admin)
        # Obtain a real CSRF cookie so permission-denial tests cannot pass
        # merely because a POST failed CSRF validation first.
        self.assertEqual(self.client.get(reverse("admin:index")).status_code, 200)
        self.assertIn("csrftoken", self.client.cookies)
        self.target = User.objects.create_user("fresh@students.example.edu")
        self.url = reverse("admin:accounts_user_delete", args=[self.target.pk])

    def confirm(self, confirmation=None):
        if confirmation is None:
            preview = self.client.get(self.url)
            confirmation = preview.context["confirmation"]
        return self.client.post(self.url, {"confirmation": confirmation},
                                HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value)

    def staff(self, *permissions):
        user = User.objects.create_user("staff@example.com", is_staff=True)
        for label in permissions:
            app, codename = label.split(".")
            user.user_permissions.add(Permission.objects.get(
                content_type__app_label=app, codename=codename,
            ))
        self.client.force_login(user)
        return user

    def session(self, tutor):
        start = timezone.now() - timedelta(hours=2)
        return TutoringSession.objects.create(
            tutor=tutor, course=self.course, topic="Test session",
            start_at=start, end_at=start + timedelta(hours=1),
            meeting_url="https://meet.google.com/format-only-test",
        )

    def membership(self):
        return UniversityMembership.objects.create(
            user=self.target, university=self.university,
            university_email=self.target.email,
        )

    def application(self, user, **kwargs):
        return TutorCourseApproval.objects.create(
            user=user, course=self.course, grade="A",
            supporting_explanation="Self-reported course experience.", **kwargs,
        )

    def receipt(self, membership):
        return StudentSignup.objects.create(
            key=uuid.uuid4(), request_digest="test-receipt", user=self.target,
            membership=membership,
        )

    def test_superuser_reviews_fresh_account_and_confirms_with_csrf_and_audit(self):
        change = self.client.get(reverse("admin:accounts_user_change", args=[self.target.pk]))
        self.assertContains(change, self.url)
        preview = self.client.get(self.url)
        self.assertTemplateUsed(preview, "admin/accounts/user/delete_confirmation.html")
        self.assertFalse(preview.context["protected"])
        self.assertContains(preview, self.target.email)
        self.assertContains(preview, "Keep account")
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())
        self.assertEqual(self.client.post(self.url, {
            "confirmation": preview.context["confirmation"],
        }).status_code, 403)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())
        self.assertRedirects(self.confirm(), reverse("admin:accounts_user_changelist"))
        self.assertFalse(User.objects.filter(pk=self.target.pk).exists())
        self.assertTrue(LogEntry.objects.filter(
            user=self.admin, object_id=str(self.target.pk), action_flag=DELETION,
        ).exists())

    def test_staff_even_with_delete_permission_cannot_use_permanent_flow(self):
        self.staff("accounts.view_user", "accounts.change_user", "accounts.delete_user",
                   "universities.delete_universitymembership", "tutoring.delete_booking")
        change = self.client.get(reverse("admin:accounts_user_change", args=[self.target.pk]))
        self.assertEqual(change.status_code, 200)
        self.assertNotContains(change, self.url)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.confirm("not-authorized").status_code, 403)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())

    def test_staff_without_delete_and_anonymous_users_are_denied(self):
        self.staff("accounts.view_user", "accounts.change_user")
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.confirm("not-authorized").status_code, 403)
        self.client.logout()
        self.assertEqual(self.client.get(self.url).status_code, 302)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())

    def test_bulk_deletion_is_not_available_even_to_superusers(self):
        url = reverse("admin:accounts_user_changelist")
        response = self.client.get(url)
        self.assertNotContains(response, 'value="delete_selected"')
        self.client.post(url, {"action": "delete_selected", "_selected_action": [self.target.pk], "post": "yes"},
                         HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())

    def test_missing_tampered_wrong_account_and_expired_confirmations_do_not_delete(self):
        preview = self.client.get(self.url)
        confirmation = preview.context["confirmation"]
        other = User.objects.create_user("other@example.com")
        other_url = reverse("admin:accounts_user_delete", args=[other.pk])
        other_confirmation = self.client.get(other_url).context["confirmation"]
        for value in ("", confirmation + "tampered", other_confirmation):
            self.assertEqual(self.confirm(value).status_code, 409)
            self.assertTrue(User.objects.filter(pk=self.target.pk).exists())
        with patch("django.core.signing.time.time", return_value=2000000000):
            old = self.client.get(self.url).context["confirmation"]
        with patch("django.core.signing.time.time", return_value=2000000901):
            self.assertEqual(self.confirm(old).status_code, 409)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())

    def test_confirmation_is_bound_to_the_superuser_who_previewed(self):
        confirmation = self.client.get(self.url).context["confirmation"]
        other_admin = User.objects.create_superuser("other-admin@example.com")
        self.client.force_login(other_admin)
        self.assertEqual(self.confirm(confirmation).status_code, 409)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())

    def test_new_booking_after_preview_requires_review_and_new_confirmation(self):
        session = self.session(self.admin)
        confirmation = self.client.get(self.url).context["confirmation"]
        booking = Booking.objects.create(student=self.target, session=session)
        response = self.confirm(confirmation)
        self.assertEqual(response.status_code, 409)
        self.assertContains(response, f"Booking #{booking.pk}", status_code=409)
        self.assertTrue(Booking.objects.filter(pk=booking.pk).exists())
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())
        self.assertEqual(self.confirm(response.context["confirmation"]).status_code, 302)

    def test_student_deletion_removes_history_attendance_ratings_and_signup_only_for_target(self):
        membership = self.membership()
        receipt = self.receipt(membership)
        application = self.application(self.target)
        session = self.session(self.admin)
        session.session_type = "group"
        session.save(update_fields=["session_type"])
        now = timezone.now()
        own = Booking.objects.create(student=self.target, session=session,
                                     student_attendance_confirmed_at=now, tutor_attendance_confirmed_at=now,
                                     rating=4, rated_at=now)
        cancelled = Booking.objects.create(student=self.target, session=session, status="cancelled", cancelled_at=now)
        other = User.objects.create_user("other@students.example.edu")
        other_membership = UniversityMembership.objects.create(
            user=other, university=self.university, university_email=other.email)
        other_booking = Booking.objects.create(student=other, session=session)
        other_application = self.application(other)
        refresh = RefreshToken.for_user(self.target)
        refresh.blacklist()
        outstanding = OutstandingToken.objects.get(user=self.target)
        blacklist_pk = BlacklistedToken.objects.get(token=outstanding).pk
        preview = self.client.get(self.url)
        for booking in (own, cancelled):
            self.assertContains(preview, f"Booking #{booking.pk}:")
        self.assertNotContains(preview, f"Booking #{other_booking.pk}:")
        self.assertNotContains(preview, str(refresh))
        self.assertNotContains(preview, session.meeting_url)
        self.assertEqual(self.confirm().status_code, 302)
        for model, pk in ((User, self.target.pk), (UniversityMembership, membership.pk),
                          (StudentSignup, receipt.pk), (TutorCourseApproval, application.pk),
                          (Booking, own.pk), (Booking, cancelled.pk),
                          (OutstandingToken, outstanding.pk), (BlacklistedToken, blacklist_pk)):
            self.assertFalse(model.objects.filter(pk=pk).exists())
        for model, pk in ((User, other.pk), (UniversityMembership, other_membership.pk),
                          (Booking, other_booking.pk), (TutorCourseApproval, other_application.pk),
                          (TutoringSession, session.pk), (Course, self.course.pk),
                          (University, self.university.pk), (UniversityEmailDomain, self.domain.pk)):
            self.assertTrue(model.objects.filter(pk=pk).exists())

    def test_tutor_deletion_lists_and_deletes_other_students_bookings_on_owned_sessions(self):
        owned = self.session(self.target)
        owned.session_type = "group"
        owned.save(update_fields=["session_type"])
        cancelled_session = self.session(self.target)
        cancelled_session.status = "cancelled"
        cancelled_session.save(update_fields=["status"])
        student = User.objects.create_user("student@example.com")
        student_two = User.objects.create_user("student-two@example.com")
        bookings = [Booking.objects.create(student=student, session=owned),
                    Booking.objects.create(student=student_two, session=owned),
                    Booking.objects.create(student=student, session=cancelled_session, status="cancelled")]
        unrelated_session = self.session(self.admin)
        unrelated_booking = Booking.objects.create(student=student, session=unrelated_session)
        # The same account may tutor its own sessions and attend someone else's.
        own_student_booking = Booking.objects.create(student=self.target, session=unrelated_session)
        application = self.application(self.target)
        preview = self.client.get(self.url)
        self.assertFalse(preview.context["protected"])
        for booking in bookings:
            self.assertContains(preview, f"Booking #{booking.pk}:")
            self.assertContains(preview, f"student #{booking.student_id}")
        self.assertNotContains(preview, f"Booking #{unrelated_booking.pk}:")
        self.assertEqual(self.confirm().status_code, 302)
        self.assertFalse(User.objects.filter(pk=self.target.pk).exists())
        self.assertFalse(TutoringSession.objects.filter(pk__in=[owned.pk, cancelled_session.pk]).exists())
        self.assertFalse(Booking.objects.filter(pk__in=[booking.pk for booking in bookings]).exists())
        self.assertFalse(TutorCourseApproval.objects.filter(pk=application.pk).exists())
        self.assertFalse(Booking.objects.filter(pk=own_student_booking.pk).exists())
        self.assertTrue(User.objects.filter(pk=student.pk).exists())
        self.assertTrue(User.objects.filter(pk=student_two.pk).exists())
        self.assertTrue(TutoringSession.objects.filter(pk=unrelated_session.pk).exists())
        self.assertTrue(Booking.objects.filter(pk=unrelated_booking.pk).exists())
        self.assertEqual(len(mail.outbox), 0)

    def test_standalone_booking_session_and_application_deletion_remains_forbidden(self):
        session = self.session(self.target)
        booking = Booking.objects.create(student=self.admin, session=session)
        application = self.application(self.target)
        for model, record in (("booking", booking), ("tutoringsession", session), ("tutorcourseapproval", application)):
            url = reverse(f"admin:tutoring_{model}_delete", args=[record.pk])
            self.assertEqual(self.client.get(url).status_code, 403)
            self.assertEqual(self.client.post(url, {"post": "yes"},
                HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value).status_code, 403)
            self.assertTrue(type(record).objects.filter(pk=record.pk).exists())

    def test_deletion_failure_rolls_back_bookings_tokens_audit_and_user(self):
        membership = self.membership()
        receipt = self.receipt(membership)
        session = self.session(self.target)
        booking = Booking.objects.create(student=self.admin, session=session)
        refresh = RefreshToken.for_user(self.target)
        token_pk = OutstandingToken.objects.get(jti=refresh["jti"]).pk
        confirmation = self.client.get(self.url).context["confirmation"]
        with patch.object(User, "delete", side_effect=RuntimeError("test rollback")):
            with self.assertRaisesRegex(RuntimeError, "test rollback"):
                self.confirm(confirmation)
        for model, pk in ((User, self.target.pk), (Booking, booking.pk), (TutoringSession, session.pk),
                          (UniversityMembership, membership.pk), (StudentSignup, receipt.pk),
                          (OutstandingToken, token_pk)):
            self.assertTrue(model.objects.filter(pk=pk).exists())
        self.assertFalse(LogEntry.objects.filter(object_id=str(self.target.pk), action_flag=DELETION).exists())

    def test_reviewer_reference_cleared_but_application_decision_and_notes_remain(self):
        reviewed = timezone.now()
        application = self.application(self.admin, status="rejected", reviewed_by=self.target,
                                       reviewed_at=reviewed, review_note="Review retained.")
        preview = self.client.get(self.url)
        self.assertContains(preview, "Reviews to keep with reviewer cleared")
        self.assertEqual(self.confirm().status_code, 302)
        application.refresh_from_db()
        self.assertIsNone(application.reviewed_by_id)
        self.assertEqual(application.status, "rejected")
        self.assertEqual(application.reviewed_at, reviewed)
        self.assertEqual(application.review_note, "Review retained.")

    def test_unexpected_protected_dependency_rolls_back_and_returns_to_review(self):
        session = self.session(self.target)
        booking = Booking.objects.create(student=self.admin, session=session)
        confirmation = self.client.get(self.url).context["confirmation"]
        with patch.object(User, "delete", side_effect=ProtectedError("test protection", [booking])):
            result = self.confirm(confirmation)
        self.assertEqual(result.status_code, 409)
        self.assertContains(result, "Nothing was deleted", status_code=409)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())
        self.assertTrue(Booking.objects.filter(pk=booking.pk).exists())
        self.assertTrue(TutoringSession.objects.filter(pk=session.pk).exists())
        self.assertFalse(LogEntry.objects.filter(object_id=str(self.target.pk), action_flag=DELETION).exists())

    def test_unknown_account_and_unsupported_method_do_not_delete(self):
        self.assertEqual(self.client.get(reverse("admin:accounts_user_delete", args=[99999999])).status_code, 404)
        self.assertEqual(self.client.put(self.url, HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value).status_code, 405)
        self.assertTrue(User.objects.filter(pk=self.target.pk).exists())


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   EMAIL_VERIFICATION_CONSOLE_COPY=False, DEBUG=True,
                   FRONTEND_ORIGIN="http://localhost:5173",
                   PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class SignupAfterAccountDeletionTests(TransactionTestCase):
    def test_freed_school_email_can_register_again_with_new_membership_and_receipt(self):
        administrator = User.objects.create_superuser("admin@example.com")
        university = University.objects.create(name="Example University")
        UniversityEmailDomain.objects.create(university=university, domain="students.example.edu")
        target = User.objects.create_user("fresh@students.example.edu")
        member = UniversityMembership.objects.create(
            user=target, university=university, university_email=target.email)
        receipt = StudentSignup.objects.create(
            key=uuid.uuid4(), request_digest="test-receipt", user=target, membership=member)
        course = Course.objects.create(university=university, code="TEST101", title="Test course")
        start = timezone.now() - timedelta(hours=2)
        session = TutoringSession.objects.create(
            tutor=administrator, course=course, topic="Past session", start_at=start,
            end_at=start + timedelta(hours=1), meeting_url="https://meet.google.com/format-only-test")
        Booking.objects.create(student=target, session=session, status="cancelled")
        client = Client(enforce_csrf_checks=True)
        client.force_login(administrator)
        url = reverse("admin:accounts_user_delete", args=[target.pk])
        preview = client.get(url)
        result = client.post(url, {"confirmation": preview.context["confirmation"]},
                             HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        self.assertEqual(result.status_code, 302)
        key = str(uuid.uuid4())
        payload = {
            "first_name": "New", "last_name": "Student", "email": target.email,
            "password": "New-test-only-passphrase-847!", "password_confirm": "New-test-only-passphrase-847!",
            "university": university.pk, "current_student_confirmed": True,
            "age_18_or_older_confirmed": True,
        }
        api = APIClient()
        response = api.post("/api/accounts/student-register/", payload,
                            format="json", HTTP_IDEMPOTENCY_KEY=key)
        self.assertEqual(response.status_code, 201)
        new_user = User.objects.get(email=target.email)
        self.assertNotEqual(new_user.pk, target.pk)
        self.assertFalse(new_user.email_verified)
        new_membership = UniversityMembership.objects.get(user=new_user)
        self.assertFalse(new_membership.email_verified)
        self.assertEqual(new_membership.university_email, target.email)
        self.assertFalse(StudentSignup.objects.filter(pk=receipt.pk).exists())
        self.assertEqual(StudentSignup.objects.get(user=new_user).response["id"], new_user.pk)
        self.assertEqual(len(mail.outbox), 1)
        # Retry the new signup receipt without recreating or emailing again.
        replay = api.post("/api/accounts/student-register/", payload,
                          format="json", HTTP_IDEMPOTENCY_KEY=key)
        self.assertEqual(replay.status_code, 201)
        self.assertEqual(replay.data, response.data)
        self.assertEqual(len(mail.outbox), 1)
