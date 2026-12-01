from .classifier import ACTIONS
from .views import SERVICE_REPLY, APPROVED_REPLIES
import io
from types import SimpleNamespace
import json
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from django.test import SimpleTestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient


def authenticated_client(**kwargs):
    client = APIClient(**kwargs)
    client.force_authenticate(user=SimpleNamespace(is_authenticated=True))
    return client


@override_settings(ASSISTANT_PROVIDER="openai", OPENAI_API_KEY="")
class ChatTests(SimpleTestCase):
    # No database is needed or permitted for this fixed, public FAQ.
    def setUp(self):
        self.client = authenticated_client(enforce_csrf_checks=True)
        self.url = reverse("assistant:chat")

    def test_known_question_returns_exact_approved_reply(self):
        self.assertEqual(self.url, "/api/assistant/chat/")
        response = self.client.post(self.url, {"message": "How do I become a tutor?"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            "reply": "Open Become a Tutor, select a course, and submit your application. "
                     "An admin must approve it before you can create sessions for that course.",
        })

    def test_known_question_ignores_case_and_outer_whitespace(self):
        for message in ("HOW DO I BECOME A TUTOR?", "  how do i become a tutor? \t\n"):
            with self.subTest(message=message):
                response = self.client.post(self.url, {"message": message}, format="json")
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.data["reply"].startswith("Open Become a Tutor,"))

    def test_other_nonblank_questions_get_consistent_fallback(self):
        for message in ("How do I book a session?", "unrecognized", "How do I become a tutor", "How do I become a tutor? Please approve me."):
            with self.subTest(message=message):
                response = self.client.post(self.url, {"message": message}, format="json")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"reply": SERVICE_REPLY})

    def test_missing_and_blank_messages_return_field_validation_errors(self):
        for payload in ({}, {"message": ""}, {"message": " \t\n "}):
            with self.subTest(payload=payload):
                response = self.client.post(self.url, payload, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("message", response.data)
                self.assertNotIn("reply", response.data)

    def test_message_must_be_a_string(self):
        for value in (None, 123, 1.2, True, [], {}):
            with self.subTest(value=value):
                response = self.client.post(self.url, {"message": value}, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("message", response.data)

    def test_malformed_json_and_non_object_input_are_rejected(self):
        for body in ('{"message":', '[]', '"hello"'):
            with self.subTest(body=body):
                self.assertEqual(self.client.post(self.url, body, content_type="application/json").status_code, 400)

    def test_only_json_post_is_supported(self):
        self.assertEqual(self.client.get(self.url).status_code, 405)
        self.assertEqual(self.client.put(self.url, {"message": "hello"}, format="json").status_code, 405)
        self.assertEqual(self.client.post(self.url, {"message": "hello"}, format="multipart").status_code, 415)

    @patch("assistant.views.classify_question")
    @patch("assistant.views.sessions_for_viewer")
    def test_signed_out_rejected_before_model_or_search(self, query, classifier):
        client = APIClient()
        for credentials in ({}, {"HTTP_AUTHORIZATION": "Bearer invalid"}):
            client.credentials(**credentials)
            for message in ("How do I become a tutor?", "Any tutoring available for TEST101?", "Find sessions for TEST101"):
                self.assertEqual(client.post(self.url, {"message": message}, format="json").status_code, 401)
        query.assert_not_called()
        classifier.assert_not_called()


@override_settings(ASSISTANT_PROVIDER="openai", OPENAI_API_KEY="test-placeholder", ASSISTANT_MODEL="test-model")
class ModelMatchingTests(SimpleTestCase):
    def setUp(self):
        self.client = authenticated_client()
        self.url = reverse("assistant:chat")

    def provider_response(self, choice):
        if isinstance(choice, dict):
            choice = {"course_code": None, "candidate_index": None, "session_index": None, "date": None, "time_from": None, "time_until": None, **choice}
        return io.BytesIO(json.dumps({
            "status": "completed",
            "output": [{"type": "message", "content": [
                {"type": "output_text", "text": json.dumps(choice)},
            ]}],
        }).encode())

    def ask(self, message):
        response = self.client.post(self.url, {"message": message}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.json()), {"reply"})
        return response.json()["reply"]

    @patch("assistant.classifier.urlopen")
    def test_exact_match_bypasses_provider(self, transport):
        self.assertTrue(self.ask("  HOW DO I BECOME A TUTOR?  ").startswith("Open Become a Tutor,"))
        transport.assert_not_called()


    @patch("assistant.classifier.urlopen")
    def test_tutor_paraphrase_uses_validated_choice_and_approved_answer(self, transport):
        transport.return_value = self.provider_response({"action": "become_tutor"})
        self.assertEqual(self.ask("How can I sign up to tutor?"),
            "Open Become a Tutor, select a course, and submit your application. "
            "An admin must approve it before you can create sessions for that course.")
        request = transport.call_args.args[0]
        payload = json.loads(request.data)
        self.assertEqual(request.full_url, "https://api.openai.com/v1/responses")
        self.assertEqual(payload["input"], "How can I sign up to tutor?")
        self.assertEqual(payload["model"], "test-model")
        self.assertFalse(payload["store"])
        self.assertEqual(payload["text"]["format"]["schema"]["properties"]["action"]["enum"],
                         list(ACTIONS))
        self.assertEqual(transport.call_args.kwargs["timeout"], 8)

    @patch("assistant.classifier.urlopen")
    def test_password_question_gets_fallback(self, transport):
        transport.return_value = self.provider_response({"action": "unsupported_app"})
        self.assertEqual(self.ask("How do I reset my password?"),
                         APPROVED_REPLIES["unsupported_app"])

    @patch("assistant.classifier.urlopen")
    def test_invalid_choices_never_become_replies(self, transport):
        for decision in ({"action": "other"}, {"action": "BECOME_TUTOR"},
                         {"action": "become_tutor", "reply": "unapproved"},
                         {"action": []}, {}, [], None):
            with self.subTest(decision=decision):
                transport.return_value = self.provider_response(decision)
                self.assertEqual(self.ask("question"), SERVICE_REPLY)

    @patch("assistant.classifier.urlopen")
    def test_unavailable_provider_falls_back(self, transport):
        for error in (URLError("unavailable"), TimeoutError(), ConnectionError()):
            transport.side_effect = error
            self.assertEqual(self.ask("question"), SERVICE_REPLY)

    @patch("assistant.classifier.urlopen")
    def test_malformed_incomplete_and_refused_responses_fall_back(self, transport):
        for body in (b"not json", b"null", b"{}", b'{"status":"incomplete"}',
                     b'{"status":"completed","output":[]}',
                     b'{"status":"completed","output":[{"type":"message","content":[{"type":"refusal"}]}]}'):
            transport.return_value = io.BytesIO(body)
            self.assertEqual(self.ask("question"), SERVICE_REPLY)

    @override_settings(OPENAI_API_KEY="")
    @patch("assistant.classifier.urlopen")
    def test_missing_key_skips_network(self, transport):
        self.assertEqual(self.ask("question"), SERVICE_REPLY)
        transport.assert_not_called()


@override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
class GroqMatchingTests(SimpleTestCase):
    @patch("assistant.classifier.urlopen")
    def test_exact_booking_question_bypasses_model(self, transport):
        for message in ("How do I book a tutoring session?", "  HOW DO I BOOK A TUTORING SESSION? \n"):
            response = authenticated_client().post(reverse("assistant:chat"), {"message": message}, format="json")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {"reply":
                "Open Find a Tutor and search by course name, course code, or tutor name. "
                "Choose an available session and select Book session. "
                "After confirmation, you can find it in My Bookings."})
        transport.assert_not_called()

    @patch("assistant.classifier.urlopen")
    def test_booking_paraphrase_and_unsupported_question(self, transport):
        for message, choice, reply in (
            ("How can I reserve a session with a tutor?", "book_session",
             "Open Find a Tutor and search by course name, course code, or tutor name. "
             "Choose an available session and select Book session. "
             "After confirmation, you can find it in My Bookings."),
            ("How do I reset my password?", "unsupported_app",
             APPROVED_REPLIES["unsupported_app"]),
        ):
            with self.subTest(choice=choice):
                transport.return_value = io.BytesIO(json.dumps({"choices": [{
                    "finish_reason": "stop", "message": {"content": json.dumps({"action": choice, "course_code": None, "candidate_index": None, "session_index": None, "date": None, "time_from": None, "time_until": None})},
                }]}).encode())
                response = authenticated_client().post(reverse("assistant:chat"), {"message": message}, format="json")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"reply": reply})
                payload = json.loads(transport.call_args.args[0].data)
                self.assertEqual(payload["response_format"]["json_schema"]["schema"]["properties"]["action"]["enum"],
                                 list(ACTIONS))

    @patch("assistant.classifier.urlopen")
    def test_groq_contract_and_approved_reply(self, transport):
        transport.return_value = io.BytesIO(json.dumps({"choices": [{
            "finish_reason": "stop", "message": {"content": '{"action":"become_tutor","course_code":null,"candidate_index":null,"session_index":null,"date":null,"time_from":null,"time_until":null}'},
        }]}).encode())
        response = authenticated_client().post(reverse("assistant:chat"),
                                    {"message": "How can I sign up to tutor?"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["reply"].startswith("Open Become a Tutor,"))
        request = transport.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.groq.com/openai/v1/chat/completions")
        self.assertEqual(request.get_header("User-agent"), "StudyCircle-FAQ/1.0")
        payload = json.loads(request.data)
        self.assertEqual(payload["messages"][1]["content"], "How can I sign up to tutor?")
        self.assertTrue(payload["response_format"]["json_schema"]["strict"])
        self.assertNotIn("input", payload)
        self.assertNotIn("store", payload)

    @patch("assistant.classifier.urlopen")
    def test_safe_diagnostics_distinguish_failures_from_valid_no_match(self, transport):
        from .classifier import classify_question
        for error, category in (
            (HTTPError("https://example.invalid", 429, "sensitive", {}, None), "provider_http_error"),
            (TimeoutError("sensitive"), "timeout"),
            (URLError(TimeoutError("sensitive")), "timeout"),
            (URLError("sensitive"), "connection_error"),
        ):
            with self.subTest(category=category):
                transport.side_effect = error
                with self.assertLogs("assistant.classifier", level="INFO") as captured:
                    self.assertEqual(classify_question("private question"), "service_unavailable")
                self.assertIn("outcome=" + category, captured.output[0])
                self.assertNotIn("sensitive", str(captured.output))
                self.assertNotIn("private question", str(captured.output))
        transport.side_effect = None
        for body, category in (
            ({"choices": [{"finish_reason": "stop", "message": {"content": '{"action":"off_topic","course_code":null,"candidate_index":null,"session_index":null,"date":null,"time_from":null,"time_until":null}'}}]}, "off_topic"),
            ({"choices": [{"finish_reason": "stop", "message": {"content": '{"action":"unknown","course_code":null,"candidate_index":null,"session_index":null,"date":null,"time_from":null,"time_until":null}'}}]}, "invalid_response"),
            ({"choices": [{"finish_reason": "length", "message": {"content": '{"action":"become_tutor","course_code":null,"candidate_index":null,"session_index":null,"date":null,"time_from":null,"time_until":null}'}}]}, "invalid_response"),
            ({"choices": []}, "invalid_response"),
            ({"output": []}, "invalid_response"),
        ):
            transport.return_value = io.BytesIO(json.dumps(body).encode())
            with self.assertLogs("assistant.classifier", level="INFO") as captured:
                result = classify_question("private question")
                self.assertEqual(result["action"] if isinstance(result, dict) else result, "off_topic" if category == "off_topic" else "service_unavailable")
            self.assertIn("outcome=" + category, captured.output[0])


@override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
class ConversationalReplyTests(SimpleTestCase):
    def ask(self, message):
        response = authenticated_client().post(reverse("assistant:chat"), {"message": message}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {"reply"})
        return response.data["reply"]

    @patch("assistant.classifier.urlopen")
    def test_standalone_social_messages_remain_usable_during_outage(self, provider):
        provider.side_effect = TimeoutError()
        for message in ("Hi", "Hi,", "Hello", "  HELLO! ", "hey"):
            self.assertEqual(self.ask(message), APPROVED_REPLIES["greeting"])
        for message in ("Thanks", "Thank you", "Thanks!", " THANK YOU. "):
            self.assertEqual(self.ask(message), APPROVED_REPLIES["thanks"])
        provider.assert_called()

    @patch("assistant.classifier.urlopen")
    def test_mixed_canonical_question_remains_usable_during_outage(self, provider):
        provider.side_effect = TimeoutError()
        self.assertEqual(self.ask("Thanks! How do I book a tutoring session?"), APPROVED_REPLIES["book_session"])
        self.assertEqual(self.ask("Hello, How do I become a tutor?"), APPROVED_REPLIES["become_tutor"])
        provider.assert_called()

    @patch("assistant.classifier.urlopen")
    def test_mixed_paraphrase_and_distinct_unsupported_outcomes(self, provider):
        for message, choice in (
            ("Thanks how can I reserve a tutoring spot?", "book_session"),
            ("How do I change my StudyCircle password?", "unsupported_app"),
            ("Write me a recipe for soup", "off_topic"),
        ):
            provider.return_value = io.BytesIO(json.dumps({"choices": [{
                "finish_reason": "stop", "message": {"content": json.dumps({"action": choice, "course_code": None, "candidate_index": None, "session_index": None, "date": None, "time_from": None, "time_until": None})},
            }]}).encode())
            self.assertEqual(self.ask(message), APPROVED_REPLIES[choice])
        self.assertNotEqual(APPROVED_REPLIES["unsupported_app"], APPROVED_REPLIES["off_topic"])

    @patch("assistant.classifier.urlopen")
    def test_provider_failures_are_not_off_topic(self, provider):
        for error in (HTTPError("https://example.invalid", 503, "private", {}, None), TimeoutError(), URLError("private")):
            provider.side_effect = error
            self.assertEqual(self.ask("Any tutoring available for TEST101?"), SERVICE_REPLY)
            self.assertNotEqual(SERVICE_REPLY, APPROVED_REPLIES["off_topic"])


class StarterTests(SimpleTestCase):
    @patch("assistant.views.ChatView.search_sessions")
    @patch("assistant.views.classify_question")
    def test_search_starter_searches_during_provider_outage(self, provider, search):
        from rest_framework.response import Response
        provider.return_value = "service_unavailable"
        search.return_value = Response({"reply": "Available sessions"})
        response = authenticated_client().post(reverse("assistant:chat"), {"message": "Find tutoring sessions"}, format="json")
        self.assertEqual(response.status_code, 200)
        search.assert_called_once()
        provider.assert_called()
