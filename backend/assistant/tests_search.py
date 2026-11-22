from .views import SERVICE_REPLY, APPROVED_REPLIES
import io
import json
from django.test import override_settings
from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone
from tutoring.tests import TutoringFixture
from tutoring.models import Booking, TutoringSession


class SessionSearchTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.course.code = "TEST101"
        self.course.save()
        self.user.first_name = "Test"
        self.user.last_name = "Tutor"
        self.user.save()
        self.application(status="approved")
        self.start = timezone.now() + timedelta(days=1)
        self.row = TutoringSession.objects.create(
            tutor=self.user, course=self.course, topic="Example",
            start_at=self.start, end_at=self.start + timedelta(hours=1),
            meeting_url="https://meet.google.com/private-example",
        )

    def search(self, message="Find sessions for TEST101"):
        return self.api.post("/api/assistant/chat/", {"message": message}, format="json")

    @patch("assistant.views.classify_question")
    def test_available_session_uses_live_data_without_model_or_private_fields(self, classifier):
        response = self.search()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {"reply"})
        for text in ("TEST101", self.course.title, "Test Tutor", "UTC", "Find a Tutor"):
            self.assertIn(text, response.data["reply"])
        self.assertIn("\nTutor: Test Tutor\nStarts:", response.data["reply"])
        self.assertNotIn(self.row.meeting_url, response.data["reply"])
        self.assertNotIn(self.user.email, response.data["reply"])
        self.assertEqual(response["Cache-Control"], "no-store")
        classifier.assert_not_called()

    def test_full_session_is_excluded(self):
        Booking.objects.create(student=self.other, session=self.row)
        self.assertIn("No available sessions", self.search().data["reply"])

    def test_no_matches(self):
        self.assertIn("No available sessions", self.search("Find sessions for MISSING999").data["reply"])

    def test_signed_out_and_invalid_token_search(self):
        for credentials in ({}, {"HTTP_AUTHORIZATION": "Bearer invalid"}):
            self.api.credentials(**credentials)
            response = self.search()
            self.assertEqual(response.status_code, 401)
            self.assertIn("detail", response.data)
            self.assertNotIn("TEST101", str(response.data))

    def test_university_eligibility_required(self):
        self.membership.email_verified = False
        self.membership.save()
        self.assertEqual(self.search().status_code, 403)

    def test_own_booking_hidden_even_with_group_seats_remaining(self):
        self.row.session_type = "group"
        self.row.save()
        Booking.objects.create(student=self.user, session=self.row)
        self.assertIn("No available sessions", self.search().data["reply"])

    def test_at_most_three_and_invalid_tutor_excluded(self):
        for offset in range(1, 5):
            TutoringSession.objects.create(
                tutor=self.user, course=self.course, topic="More",
                start_at=self.start + timedelta(days=offset),
                end_at=self.start + timedelta(days=offset, hours=1),
                meeting_url="https://meet.google.com/private-example",
            )
        self.assertEqual(self.search().data["reply"].count("Starts:"), 3)
        self.domain.is_active = False
        self.domain.save()
        # The same active-domain requirement applies to the viewer.
        self.assertEqual(self.search().status_code, 403)

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_natural_search_and_faq_routing(self, transport):
        def respond(choice, code=None):
            transport.return_value = io.BytesIO(json.dumps({"choices": [{
                "finish_reason": "stop", "message": {"content": json.dumps({"choice": choice, "course_code": code})},
            }]}).encode())

        respond("search_sessions", "test101")
        response = self.search("Any tutoring available for TEST101?")
        self.assertEqual(response.status_code, 200)
        self.assertIn("TEST101", response.data["reply"])
        self.assertIn("Starts:", response.data["reply"])

        respond("book_session")
        response = self.search("How can I reserve a tutoring spot?")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["reply"].startswith("Open Find a Tutor and search"))

        respond("search_sessions")
        response = self.search("Any tutoring available?")
        self.assertIn("Which course", response.data["reply"])

        self.api.credentials()
        respond("search_sessions", "TEST101")
        self.assertEqual(self.search("Any tutoring available for TEST101?").status_code, 401)

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_invalid_or_invented_course_code_never_searches(self, transport):
        for code in ("OTHER123", "TEST101; DROP TABLE", "T" * 100, 123, [], ""):
            transport.return_value = io.BytesIO(json.dumps({"choices": [{
                "finish_reason": "stop", "message": {"content": json.dumps({"choice": "search_sessions", "course_code": code})},
            }]}).encode())
            with patch("assistant.views.sessions_for_viewer") as query:
                response = self.search("Any tutoring available for TEST101?")
                self.assertEqual(response.data["reply"], SERVICE_REPLY)
                query.assert_not_called()

    @patch("assistant.views.classify_question")
    def test_courtesy_prefix_keeps_live_search(self, classifier):
        response = self.search("Thanks! Find sessions for TEST101")
        self.assertEqual(response.status_code, 200)
        self.assertIn("Starts:", response.data["reply"])
        classifier.assert_not_called()
