"""General guidance never looks up or claims a user's actual booking status."""
import io
import json
import os
from unittest import skipUnless
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from .tests import authenticated_client
from .tests_search import model_action
from .views import APPROVED_REPLIES
from .classifier import classify_question


@override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="test-model")
class GuidanceTests(SimpleTestCase):
    cases = (
        ("How I know if my booking went through?", "Did my reservaton succeed?", "booking_status"),
        ("Where’s my Google Meet link?", "Where can I get the video call URL?", "meeting_link"),
        ("Why can’t I join yet?", "When am I allowed into the call?", "join_window"),
        ("Can I cancel my booking?", "How do I undo my reservaton?", "cancel_booking"),
        ("How do I confirm my attendance?", "Where do I mark that I attended?", "confirm_attendance"),
        ("What does Pending mean?", "Why is my tutor applicaton still awaiting review?", "application_pending"),
    )

    def setUp(self):
        self.client = authenticated_client()

    def ask(self, message, context=None):
        response = self.client.post("/api/assistant/chat/", {
            "message": message, "context": context or {"timezone": "America/New_York"},
        }, format="json")
        self.assertEqual(response.status_code, 200)
        return response.data

    def provider(self, action):
        return io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop", "message": {
            "content": json.dumps(model_action(action)),
        }}]}).encode())

    @patch("assistant.classifier.urlopen")
    def test_six_exact_questions_work_without_provider(self, provider):
        for question, _, action in self.cases:
            with self.subTest(action=action):
                context = {"guidance_topic": "tutor_application"} if action == "application_pending" else None
                self.assertEqual(self.ask(question, context)["reply"], APPROVED_REPLIES[action])
        provider.assert_not_called()

    @patch("assistant.classifier.urlopen")
    def test_paraphrases_and_typos_use_validated_model_actions(self, provider):
        # Mocked transport tests action validation/execution, not model accuracy.
        for _, paraphrase, action in self.cases:
            with self.subTest(action=action):
                provider.return_value = self.provider(action)
                data = self.ask(paraphrase)
                self.assertEqual(data["reply"], APPROVED_REPLIES[action])
                payload = json.loads(provider.call_args.args[0].data)
                self.assertNotIn(paraphrase, payload["messages"][0]["content"])
                self.assertIn(action, payload["response_format"]["json_schema"]["schema"]["properties"]["action"]["enum"])

    @patch("assistant.classifier.urlopen")
    def test_meeting_followup_sends_topic_and_keeps_general_answer(self, provider):
        first = self.ask("Where’s my Google Meet link?")
        self.assertEqual(first["context"]["guidance_topic"], "meeting")
        provider.return_value = self.provider("join_window")
        second = self.ask("It won't let me in yet, why?", first["context"])
        self.assertEqual(second["reply"], APPROVED_REPLIES["join_window"])
        prompt = json.loads(provider.call_args.args[0].data)["messages"][0]["content"]
        self.assertIn('"guidance_topic": "meeting"', prompt)

    def test_pending_is_clarified_unless_application_context(self):
        for context in ({}, {"guidance_topic": "attendance"}, {"guidance_topic": "meeting"}):
            data = self.ask("What does Pending mean?", context)
            self.assertIn("Where do you see Pending", data["reply"])
            self.assertNotEqual(data["reply"], APPROVED_REPLIES["application_pending"])
        first = self.ask("How do I become a tutor?")
        self.assertEqual(self.ask("What does Pending mean?", first["context"])["reply"], APPROVED_REPLIES["application_pending"])

    @patch("assistant.classifier.urlopen")
    def test_pending_clarification_answer_and_invalid_model_fields(self, provider):
        first = self.ask("What does Pending mean?")
        provider.return_value = self.provider("application_pending")
        self.assertEqual(self.ask("On my application", first["context"])["reply"], APPROVED_REPLIES["application_pending"])
        prompt = json.loads(provider.call_args.args[0].data)["messages"][0]["content"]
        self.assertIn("Where do you see Pending", prompt)
        provider.return_value = io.BytesIO(json.dumps({"choices": [{"message": {"content": json.dumps(
            model_action("meeting_link", course_code="Python"))}}]}).encode())
        self.assertNotEqual(self.ask("My Python meeting link?")["reply"], APPROVED_REPLIES["meeting_link"])

    def test_context_rejects_unknown_guidance_topic(self):
        response = self.client.post("/api/assistant/chat/", {"message": "Hi", "context": {"guidance_topic": "secret"}}, format="json")
        self.assertEqual(response.status_code, 400)


@skipUnless(os.environ.get("STUDYCIRCLE_LIVE_ASSISTANT") == "1", "Opt-in live Groq check")
class LiveGuidanceTests(SimpleTestCase):
    def test_paraphrases_and_context(self):
        cases = [(text, action, {}) for _, text, action in GuidanceTests.cases]
        cases.extend((
            ("It won't let me in yet, why?", "join_window", {"guidance_topic": "meeting"}),
            ("What does Pending mean?", "pending_status", {"guidance_topic": "attendance"}),
            ("Find available tutors", "browse_sessions", {}),
        ))
        for index, (message, expected, context) in enumerate(cases):
            with self.subTest(case=index):
                decision = classify_question(message, context=context)
                self.assertIsInstance(decision, dict)
                self.assertEqual(decision["action"], expected)
