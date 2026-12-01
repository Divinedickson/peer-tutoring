"""Mixed-subject execution checks, plus opt-in synthetic live Groq probes."""
import io
import json
import os
from datetime import timedelta
from unittest import skipUnless
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone

from tutoring.models import Course, TutoringSession
from tutoring.tests import TutoringFixture
from universities.models import UniversityMembership
from .classifier import classify_question
from .views import ChatView
from .tests_search import model_action


class MixedSubjectFixture(TutoringFixture):
    def setUp(self):
        super().setUp()
        self.python = Course.objects.create(code="PY101", title="Introduction to Programming with Python")
        self.chemistry = Course.objects.create(code="CHEM101", title="Chemistry I")
        self.finance = Course.objects.create(code="FIN101", title="Introduction to Finance")
        self.start = (timezone.now() + timedelta(days=1)).replace(hour=14, minute=0, second=0, microsecond=0)
        for offset, course in enumerate((self.chemistry, self.python)):
            self.application(course=course, status="approved")
            TutoringSession.objects.create(tutor=self.user, course=course, topic="Review",
                start_at=self.start + timedelta(hours=offset * 2),
                end_at=self.start + timedelta(hours=offset * 2 + 1),
                meeting_url="https://meet.google.com/format-only")
        UniversityMembership.objects.create(user=self.other, university=self.university,
            university_email="viewer@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.api.force_authenticate(self.other)

    def trace_request(self, message, context=None):
        trace = {"action": None, "filters": [], "query_course_ids": [], "result_course_ids": []}
        original_search, original_lines = ChatView.search_sessions, ChatView.session_result_lines

        def classify(*args, **kwargs):
            trace["action"] = classify_question(*args, **kwargs)
            return trace["action"]

        def search(view, request, *args, **kwargs):
            trace["filters"].append({"term": args[0] if args else kwargs.get("term"),
                "course_id": kwargs.get("course_id"), "broad": kwargs.get("broad", False),
                "date": view.day.isoformat() if view.day else None})
            return original_search(view, request, *args, **kwargs)

        def lines(view, sessions):
            def course_filters(node):
                if getattr(getattr(getattr(node, "lhs", None), "target", None), "attname", None) == "course_id":
                    if type(getattr(node, "rhs", None)) is int:
                        trace["query_course_ids"].append(node.rhs)
                for child in getattr(node, "children", []):
                    course_filters(child)
            course_filters(sessions.query.where)
            rows = list(sessions)  # Actual final queryset, after catalog and availability filters.
            trace["result_course_ids"] = [row.course_id for row in rows]
            return original_lines(view, rows)

        with patch("assistant.views.classify_question", side_effect=classify), \
                patch.object(ChatView, "search_sessions", search), \
                patch.object(ChatView, "session_result_lines", lines):
            response = self.api.post("/api/assistant/chat/", {
                "message": message, "context": context or {"timezone": "America/New_York"},
            }, format="json")
        self.assertEqual(response.status_code, 200)
        return response.data, trace


@override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
class NamedSubjectTests(MixedSubjectFixture):
    def ask(self, message, action, context=None):
        payload = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(action)}}]}
        with patch("assistant.classifier.urlopen", return_value=io.BytesIO(json.dumps(payload).encode())):
            return self.trace_request(message, context)

    def test_reported_named_subjects_resolve_before_searching(self):
        python, trace = self.ask("I need a python tutor", model_action(course_code="python"))
        self.assertEqual(trace["query_course_ids"], [self.python.pk])
        self.assertEqual(trace["result_course_ids"], [self.python.pk])
        self.assertEqual(python["context"]["candidate_course_ids"], [self.python.pk])
        # New Finance request must replace the previous Python selection.
        finance, trace = self.ask("I need a finance tutor", model_action(course_code="finance"), python["context"])
        self.assertEqual(trace["query_course_ids"], [self.finance.pk])
        self.assertEqual(trace["result_course_ids"], [])
        self.assertEqual(finance["context"]["candidate_course_ids"], [self.finance.pk])
        self.assertIn("No available sessions for FIN101", finance["reply"])
        self.assertNotIn("Chemistry", finance["reply"])
        self.assertNotIn("Python", finance["reply"])

    def test_missing_subject_and_unresolved_catalog_term_cannot_browse(self):
        for message in ("I need a python tutor", "I need a finance tutor"):
            data, trace = self.ask(message, model_action(), {"candidate_course_ids": [self.chemistry.pk]})
            self.assertEqual(trace["result_course_ids"], [])
            self.assertEqual(data["context"]["candidate_course_ids"], [])
            self.assertEqual(data["reply"], "Which course are you looking for? Enter a course name or code.")
        self.finance.delete()
        data, trace = self.ask("I need a finance tutor", model_action(course_code="finance"))
        self.assertEqual(trace["query_course_ids"], [])
        self.assertEqual(trace["result_course_ids"], [])
        self.assertIn("finance in the course catalog", data["reply"])
        self.assertIn("full course name", data["reply"])

    def test_refinement_cannot_broaden_an_unresolved_or_absent_subject(self):
        for context in ({"timezone": "UTC"}, {"unknown_course": "Finance", "awaiting_course_name": True}):
            data, trace = self.ask("How about tomorrow?", model_action("refine_search", date=self.start.date().isoformat()), context)
            self.assertEqual(trace["result_course_ids"], [])
            self.assertNotIn("Starts:", data["reply"])
        data, trace = self.ask("I need a finance tutor", model_action("refine_search", "finance"),
            {"candidate_course_ids": [self.python.pk], "timezone": "UTC"})
        self.assertEqual(trace["query_course_ids"], [self.finance.pk])
        self.assertEqual(trace["result_course_ids"], [])
        self.assertEqual(data["context"]["candidate_course_ids"], [self.finance.pk])

    def test_python_options_are_only_matching_course_ids(self):
        second = Course.objects.create(code="PY201", title="Data Structures with Python")
        data, trace = self.ask("Could I get some help studying Python?", model_action(course_code="Python"))
        self.assertEqual(data["context"]["candidate_course_ids"], [self.python.pk, second.pk])
        self.assertEqual(trace["result_course_ids"], [])
        selected, trace = self.trace_request("1", data["context"])
        self.assertEqual(trace["query_course_ids"], [self.python.pk])
        self.assertEqual(trace["result_course_ids"], [self.python.pk])
        self.assertNotIn("Chemistry", selected["reply"])

    def test_only_explicit_browse_can_return_mixed_subjects(self):
        data, trace = self.ask("What are available sessions?", model_action("browse_sessions"))
        self.assertEqual(trace["query_course_ids"], [])
        self.assertEqual(trace["result_course_ids"], [self.chemistry.pk, self.python.pk])
        self.assertTrue(trace["filters"][0]["broad"])
        self.assertTrue(data["context"]["broad_search"])
        data, trace = self.ask("How about tomorrow?", model_action("refine_search", date=self.start.date().isoformat()), data["context"])
        self.assertEqual(trace["result_course_ids"], [self.chemistry.pk, self.python.pk])
        self.assertTrue(data["context"]["broad_search"])
        data, trace = self.ask("I need a finance tutor", model_action(course_code="finance"), data["context"])
        self.assertFalse(data["context"].get("broad_search", False))
        self.assertEqual(trace["query_course_ids"], [self.finance.pk])
        self.assertEqual(trace["result_course_ids"], [])
        data, trace = self.ask("How about tomorrow?", model_action("refine_search", date=self.start.date().isoformat()), data["context"])
        self.assertEqual(trace["query_course_ids"], [self.finance.pk])
        self.assertEqual(trace["result_course_ids"], [])


@skipUnless(os.environ.get("STUDYCIRCLE_LIVE_ASSISTANT") == "1", "Opt-in live Groq check")
class LiveSubjectReproductionTests(MixedSubjectFixture):
    def test_reported_requests(self):
        context = None
        for label, message in (("python", "I need a python tutor"), ("finance", "I need a finance tutor")):
            data, trace = self.trace_request(message, context)
            print(json.dumps({"probe": label, "fixture_courses": {
                "python": self.python.pk, "chemistry": self.chemistry.pk, "finance": self.finance.pk}, **trace}))
            self.assertEqual(trace["action"]["action"], "start_search")
            expected = self.python.pk if label == "python" else self.finance.pk
            self.assertEqual(trace["query_course_ids"], [expected])
            self.assertEqual(trace["result_course_ids"], [self.python.pk] if label == "python" else [])
            context = data["context"]

    def test_unseen_paraphrases_and_options(self):
        for label, message, expected in (
            ("python_paraphrase", "Could you connect me with someone to help with python?", self.python.pk),
            ("finance_paraphrase", "I'm hoping to get support in finance", self.finance.pk),
            ("broad", "What are available sessions?", None),
        ):
            _, trace = self.trace_request(message)
            print(json.dumps({"probe": label, **trace}))
            self.assertEqual(trace["query_course_ids"], [expected] if expected else [])
            self.assertEqual(trace["result_course_ids"], [self.python.pk] if label == "python_paraphrase"
                else [] if label == "finance_paraphrase" else [self.chemistry.pk, self.python.pk])
        second = Course.objects.create(code="PY201", title="Data Structures with Python")
        data, trace = self.trace_request("I need a python tutor")
        self.assertEqual(data["context"]["candidate_course_ids"], [self.python.pk, second.pk])
        self.assertEqual(trace["result_course_ids"], [])

    def test_unknown_subject_replaces_previous_choices(self):
        second = Course.objects.create(code="PY201", title="Data Structures with Python")
        self.finance.delete()
        data, trace = self.trace_request("I need a finance tutor", {"timezone": "America/New_York",
            "candidate_course_ids": [self.python.pk, second.pk], "last_question": "Which course would you like?"})
        print(json.dumps({"probe": "finance_not_in_catalog", **trace}))
        self.assertEqual(data["context"]["candidate_course_ids"], [])
        self.assertIn("finance", data["reply"].lower())
        self.assertIn("catalog", data["reply"])
        self.assertEqual(trace["result_course_ids"], [])
