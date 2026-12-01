"""Action execution tests; the opt-in suite additionally exercises real Groq."""
import io
import json
import os
from datetime import datetime, timedelta, timezone
from unittest import skipUnless
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from tutoring.models import Course, TutoringSession
from tutoring.tests import TutoringFixture
from .classifier import classify_question, validate_decision
from .tests_search import model_action


@override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
class ActionRoutingTests(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.first = Course.objects.create(code="PY101", title="Python fundamentals")
        self.second = Course.objects.create(code="PY201", title="Python data structures")
        self.now = datetime(2027, 1, 4, 17, 30, tzinfo=timezone.utc)  # 12:30 New York

    def ask(self, message, context, action):
        result = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(action)}}]}
        with patch("assistant.classifier.urlopen", return_value=io.BytesIO(json.dumps(result).encode())) as provider:
            with patch("django.utils.timezone.now", return_value=self.now):
                response = self.api.post("/api/assistant/chat/", {"message": message, "context": context}, format="json")
        self.assertEqual(response.status_code, 200)
        if provider.called:
            prompt = json.loads(provider.call_args.args[0].data)["messages"][0]["content"]
            # These test paraphrases are not supplied as classifier examples.
            self.assertNotIn(message, prompt)
            self.assertNotIn(self.user.email, prompt)
        return response.data, provider

    def choices(self):
        data, _ = self.ask("Could someone coach me in Python?", {"timezone": "America/New_York"}, model_action(course_code="Python"))
        self.assertEqual(data["context"]["candidate_course_ids"], [self.first.pk, self.second.pk])
        self.assertEqual(data["context"]["last_question"], "Which course would you like?")
        return data["context"]

    def test_defer_search_clears_context_but_time_preference_retains_it(self):
        context = self.choices()
        data, provider = self.ask("I\u2019ll look another time", context, model_action("dismiss_search"))
        provider.assert_called_once()
        self.assertFalse(data["context"]["search_active"])
        self.assertEqual(data["context"]["candidate_course_ids"], [])
        self.assertNotIn("last_question", data["context"])
        data, provider = self.ask("2", data["context"], model_action("clarify"))
        provider.assert_not_called()
        self.assertEqual(data["reply"], "Which course are you looking for? Enter a course name or code.")
        data, provider = self.ask("anything later this afternoon?", context,
            model_action("refine_search", date="2027-01-04", time_from="12:30", time_until="18:00"))
        self.assertTrue(data["context"]["search_active"])
        self.assertEqual(data["context"]["candidate_course_ids"], context["candidate_course_ids"])
        self.assertEqual(data["reply"].count("?"), 1)
        prompt = json.loads(provider.call_args.args[0].data)["messages"][0]["content"]
        self.assertIn('"assistant_question": "Which course would you like?"', prompt)
        self.assertIn("Python fundamentals", prompt)
        # The retained preference is executed when the student selects a course.
        self.application(course=self.second, status="approved")
        for hour in (17, 20, 23):  # before lower bound, in afternoon, exact upper bound
            start = self.now.replace(hour=hour, minute=0)
            TutoringSession.objects.create(tutor=self.user, course=self.second, topic="Review",
                start_at=start, end_at=start + timedelta(hours=1), meeting_url="https://meet.google.com/format-only")
        chosen, provider = self.ask("2", data["context"], model_action("clarify"))
        provider.assert_not_called()
        self.assertEqual(chosen["reply"].count("Starts:"), 1)
        self.assertIn("2027-01-04 15:00 EST", chosen["reply"])
        self.assertEqual(chosen["context"]["candidate_course_ids"], [self.second.pk])

    def test_new_subject_resets_filters_and_ambiguous_action_keeps_choices(self):
        context = self.choices()
        context.update(date="2027-01-04", time_from="12:30", time_until="18:00")
        data, _ = self.ask("I'm not sure which option fits", context, model_action("clarify"))
        self.assertEqual(data["reply"].count("?"), 1)
        self.assertEqual(data["context"]["candidate_course_ids"], context["candidate_course_ids"])
        bio = Course.objects.create(code="BIO101", title="Biology")
        data, _ = self.ask("Actually Biology would be more helpful", context, model_action(course_code="Biology"))
        self.assertEqual(data["context"]["candidate_course_ids"], [bio.pk])
        self.assertNotIn("date", data["context"])
        self.assertNotIn("time_from", data["context"])

    def test_full_name_answer_and_confirmation_use_question_context(self):
        data, _ = self.ask("CRK", {"timezone": "UTC"}, model_action("clarify"))
        self.assertTrue(data["context"]["awaiting_course_name"])
        data, _ = self.ask("Christian Religious Knowledge", data["context"],
            model_action("refine_search", "Christian Religious Knowledge"))
        self.assertIn("Christian Religious Knowledge", data["reply"])
        self.assertNotIn("What is the full", data["reply"])
        data, _ = self.ask("That title is already complete", data["context"],
            model_action("refine_search", "Christian Religious Knowledge"))
        self.assertIn("Christian Religious Knowledge", data["reply"])
        self.assertNotIn("What is the full", data["reply"])

    def test_code_command_with_natural_time_preference_reaches_provider(self):
        data, provider = self.ask("Find sessions for PY101 later this afternoon", {"timezone": "America/New_York"},
            model_action(course_code="PY101", date="2027-01-04", time_from="12:30", time_until="18:00"))
        provider.assert_called_once()
        self.assertIn("No available sessions for PY101", data["reply"])
        self.assertEqual(data["context"]["time_until"], "18:00")


class ActionValidationTests(SimpleTestCase):
    def test_invalid_actions_cannot_select_stale_ids_or_apply_invalid_filters(self):
        context = {"today": "2027-01-04", "candidates": []}
        for action in (
            model_action("select_course", candidate_index=1),
            model_action("select_course", candidate_index=True),
            model_action("dismiss_search", course_code="Python"),
            model_action("browse_sessions", course_code="Python"),
            model_action("refine_search", date="2027-02-30"),
            model_action("refine_search", date="2027-01-04", time_from="24:00"),
            model_action("refine_search", date="2027-01-04", time_from="18:00", time_until="12:00"),
            model_action("refine_search", time_from="12:00"),
            model_action(course_code="Invented101"),
        ):
            with self.subTest(action=action):
                self.assertEqual(validate_decision(action, "Python", context), "service_unavailable")


@skipUnless(os.environ.get("STUDYCIRCLE_LIVE_ASSISTANT") == "1", "Opt-in live Groq check")
class LiveGroqActionsTests(SimpleTestCase):
    def test_unprompted_paraphrases(self):
        context = {"timezone": "America/New_York", "today": "2027-01-04", "now": "2027-01-04T12:30:00-05:00",
            "date": None, "time_from": None, "time_until": None, "search_active": True,
            "assistant_question": "Which course would you like?", "awaiting_course_name": False, "unknown_course": None,
            "candidates": [{"code": "PY101", "title": "Python fundamentals"}, {"code": "PY201", "title": "Python data structures"}]}
        probes = [
            ("I\u2019ll look another time", "dismiss_search"),
            ("anything later this afternoon?", "refine_search"),
            ("Let's put this search aside for now", "dismiss_search"),
            ("Could we aim for an evening slot instead?", "refine_search"),
            ("The latter course sounds like the right fit", "select_course"),
            ("What's involved in offering tutoring myself?", "become_tutor"),
            ("Which Biology tutor gets the strongest student ratings?", "rank_tutors"),
        ]
        for index, (message, expected) in enumerate(probes, 1):
            with self.subTest(probe=index, expected=expected):
                result = classify_question(message, context)
                self.assertIsInstance(result, dict)
                self.assertEqual(result["action"], expected)
                if expected == "refine_search":
                    self.assertEqual(result["date"], "2027-01-04")
                    self.assertIsNotNone(result["time_from"])
                    self.assertIsNotNone(result["time_until"])
                if expected == "select_course":
                    self.assertEqual(result["candidate_index"], 2)
