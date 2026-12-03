from .views import SERVICE_REPLY, APPROVED_REPLIES
import io
import json
from django.test import override_settings
from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone
from tutoring.tests import TutoringFixture
from tutoring.models import Booking, TutoringSession
from tutoring.models import Course
from datetime import datetime, timezone as utc_timezone


def model_action(action="start_search", course_code=None, **fields):
    return {"action": action, "course_code": course_code, "candidate_index": None, "session_index": None,
            "date": None, "time_from": None, "time_until": None, **fields}


@override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="")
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

    @patch("assistant.views.classify_question", return_value="service_unavailable")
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

    def test_find_available_tutors_with_and_without_results_and_provider(self):
        for action in (model_action("browse_sessions"), "service_unavailable"):
            with self.subTest(action=action), patch("assistant.views.classify_question", return_value=action):
                payload = {"message": "Find available tutors", "context": {"guidance_topic": "tutor_application"}}
                response = self.api.post("/api/assistant/chat/", payload, format="json")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data["context"]["displayed_session_ids"], [self.row.pk])
                self.assertNotIn("guidance_topic", response.data["context"])
                booking = Booking.objects.create(student=self.other, session=self.row)
                empty = self.api.post("/api/assistant/chat/", payload, format="json")
                self.assertEqual(empty.data["context"]["displayed_session_ids"], [])
                self.assertIn("match your search", empty.data["reply"])
                self.assertIn("different course or date", empty.data["reply"])
                booking.delete()

    def test_no_matches(self):
        self.assertIn("full course name", self.search("Find sessions for MISSING999").data["reply"])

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
                "finish_reason": "stop", "message": {"content": json.dumps(model_action(choice, code))},
            }]}).encode())

        respond("start_search", "test101")
        response = self.search("Any tutoring available for TEST101?")
        self.assertEqual(response.status_code, 200)
        self.assertIn("TEST101", response.data["reply"])
        self.assertIn("Starts:", response.data["reply"])

        respond("book_session")
        response = self.search("How can I reserve a tutoring spot?")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["reply"].startswith("Open Find a Tutor and search"))

        respond("browse_sessions")
        response = self.search("Any tutoring available?")
        self.assertIn("Starts:", response.data["reply"])

        self.api.credentials()
        respond("start_search", "TEST101")
        self.assertEqual(self.search("Any tutoring available for TEST101?").status_code, 401)

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_invalid_or_invented_course_code_never_searches(self, transport):
        for code in ("OTHER123", "TEST101; DROP TABLE", "T" * 100, 123, [], ""):
            transport.return_value = io.BytesIO(json.dumps({"choices": [{
                "finish_reason": "stop", "message": {"content": json.dumps(model_action(course_code=code))},
            }]}).encode())
            with patch("assistant.views.sessions_for_viewer") as query:
                response = self.search("Any tutoring available for TEST101?")
                self.assertEqual(response.data["reply"], SERVICE_REPLY)
                query.assert_not_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_courtesy_prefix_keeps_live_search(self, classifier):
        response = self.search("Thanks! Find sessions for TEST101")
        self.assertEqual(response.status_code, 200)
        self.assertIn("Starts:", response.data["reply"])
        classifier.assert_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_broad_two_message_exchange_and_no_availability(self, classifier):
        for message in ("Find tutoring sessions", "any course please", "any course, please", "show me what's available"):
            response = self.search(message)
            self.assertEqual(response.status_code, 200)
            self.assertIn("TEST101", response.data["reply"])
            self.assertIn("course name or code", response.data["reply"])
        Booking.objects.create(student=self.other, session=self.row)
        self.assertIn("No available sessions", self.search("any course please").data["reply"])
        classifier.assert_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_broad_phrasing_normalization_and_accidental_slash(self, classifier):
        for message in ("what are available tutoring sessions/",
                        "What are available tutoring sessions?",
                        "What tutoring sessions are available?",
                        "Show me available tutoring sessions", "Find tutoring sessions",
                        "  WHAT  are\tavailable\n tutoring sessions?! /  "):
            with self.subTest(message=message):
                response = self.search(message)
                self.assertEqual(response.status_code, 200)
                self.assertIn("TEST101", response.data["reply"])
                self.assertIn("Tutor: Test Tutor", response.data["reply"])
                self.assertIn("Starts:", response.data["reply"])
        Booking.objects.create(student=self.other, session=self.row)
        response = self.search("what are available tutoring sessions/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("No available sessions match your search.", response.data["reply"])
        classifier.assert_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_broad_variations_preserve_course_date_and_booking_guidance(self, classifier):
        self.assertIn("TEST101", self.search("Show me available tutoring sessions for TEST101/").data["reply"])
        self.assertIn("full course name", self.search("Show me available tutoring sessions for OTHER999/").data["reply"])
        date = (self.start + timedelta(days=2)).date().isoformat()
        self.assertIn("No available sessions", self.search(f"What tutoring sessions are available {date}/").data["reply"])
        date = self.start.date().isoformat()
        self.assertIn("TEST101", self.search(f"Find tutoring sessions for TEST101 {date}/").data["reply"])
        self.assertIn("TEST101", self.search(f"What tutoring sessions are available on {date}/").data["reply"])
        self.assertIn("full course name", self.search(f"Find tutoring sessions on {date} for OTHER999/").data["reply"])
        self.assertEqual(self.search("How do I book a tutoring session?").data["reply"], APPROVED_REPLIES["book_session"])
        self.membership.email_verified = False
        self.membership.save()
        self.assertEqual(self.search("what are available tutoring sessions/").status_code, 403)
        classifier.assert_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_python_second_course_tomorrow_in_student_timezone(self, classifier):
        first = Course.objects.create(code="PY101", title="Introduction to Programming with Python")
        second = Course.objects.create(code="PY201", title="Data Structures and Algorithms with Python")
        self.application(course=second, status="approved")
        # UTC Jan 2 is still Jan 1 in New York; tomorrow is local Jan 2.
        now = datetime(2027, 1, 2, 2, tzinfo=utc_timezone.utc)
        self.row.course = second
        self.row.start_at = datetime(2027, 1, 3, 1, tzinfo=utc_timezone.utc)
        self.row.end_at = self.row.start_at + timedelta(hours=1)
        self.row.save()
        with patch("django.utils.timezone.now", return_value=now):
            response = self.api.post("/api/assistant/chat/", {"message": "Find me a Python tutor",
                "context": {"timezone": "America/New_York"}}, format="json")
            self.assertEqual(response.data["context"]["candidate_course_ids"], [first.pk, second.pk])
            self.assertIn("1. PY101", response.data["reply"])
            self.assertIn("2. PY201", response.data["reply"])
            response = self.api.post("/api/assistant/chat/", {"message": "the second one, tomorrow",
                "context": response.data["context"]}, format="json")
            self.assertIn("PY201", response.data["reply"])
            self.assertIn("2027-01-02 20:00 EST", response.data["reply"])
            self.assertNotIn("PY101", response.data["reply"])
            self.row.start_at = datetime(2027, 1, 3, 5, tzinfo=utc_timezone.utc)
            self.row.end_at = self.row.start_at + timedelta(hours=1)
            self.row.save()
            response = self.api.post("/api/assistant/chat/", {"message": "the second one, tomorrow",
                "context": {"candidate_course_ids": [first.pk, second.pk], "timezone": "America/New_York"}}, format="json")
            self.assertIn("No available sessions", response.data["reply"])
        classifier.assert_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_python_dismissal_then_number_does_not_reuse_choices(self, classifier):
        first = Course.objects.create(code="PY101", title="Python fundamentals")
        second = Course.objects.create(code="PY201", title="Python structures")
        choices = self.search("Find me a Python tutor").data
        self.assertEqual(choices["context"]["candidate_course_ids"], [first.pk, second.pk])
        invalid = self.api.post("/api/assistant/chat/", {"message": "3", "context": choices["context"]}, format="json")
        self.assertIn("Choose from the last list", invalid.data["reply"])
        dismissed = self.api.post("/api/assistant/chat/", {
            "message": "nevermind thanks", "context": choices["context"],
        }, format="json")
        self.assertEqual(dismissed.data["context"]["candidate_course_ids"], [])
        with patch("assistant.views.ChatView.search_sessions") as search:
            response = self.api.post("/api/assistant/chat/", {
                "message": "2", "context": dismissed.data["context"],
            }, format="json")
            search.assert_not_called()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["reply"], "Which course are you looking for? Enter a course name or code.")
        self.assertEqual(response.data["context"]["candidate_course_ids"], [])
        self.assertNotIn("last list", response.data["reply"])
        self.assertNotIn("Python", response.data["reply"])
        classifier.assert_called()

    def test_invalid_selections_timezone_and_dates(self):
        for context in ({"candidate_course_ids": [-1]}, {"candidate_course_ids": [True]},
                        {"candidate_course_ids": ["1"]}, {"candidate_course_ids": [1, 1]}, {"timezone": "bad/zone"}):
            self.assertEqual(self.api.post("/api/assistant/chat/", {"message": "the second one", "context": context}, format="json").status_code, 400)
        for ids, reply in (([], "Which course"), ([999999], "no longer available")):
            response = self.api.post("/api/assistant/chat/", {"message": "the first one", "context": {"candidate_course_ids": ids}}, format="json")
            self.assertIn(reply, response.data["reply"])
        self.assertIn("valid date", self.search("Find sessions for TEST101 2027-02-30").data["reply"])
        self.course.is_active = False
        self.course.save()
        response = self.api.post("/api/assistant/chat/", {"message": "the first one",
            "context": {"candidate_course_ids": [self.course.pk]}}, format="json")
        self.assertIn("no longer available", response.data["reply"])

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_broad_results_are_soonest_three_across_courses(self, classifier):
        other_course = Course.objects.create(code="MATH101", title="Mathematics")
        self.application(course=other_course, status="approved")
        for offset in (4, 1, 3, 2):
            start = self.start + timedelta(hours=offset)
            TutoringSession.objects.create(tutor=self.user, course=other_course,
                topic="Review", start_at=start, end_at=start + timedelta(minutes=30),
                meeting_url="https://meet.google.com/format-only")
        reply = self.search("Find tutoring sessions").data["reply"]
        self.assertEqual(reply.count("Starts:"), 3)
        self.assertLess(reply.index("TEST101"), reply.index("MATH101"))
        self.assertNotIn((self.start + timedelta(hours=3)).strftime("%Y-%m-%d %H:%M"), reply)
        classifier.assert_called()

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_model_course_name_is_resolved_against_catalog(self, transport):
        Course.objects.create(code="PY101", title="Python fundamentals")
        Course.objects.create(code="PY201", title="Python structures")
        transport.return_value = io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop",
            "message": {"content": json.dumps(model_action(course_code="Python"))}}]}).encode())
        response = self.search("Could someone help me with Python?")
        self.assertIn("Which course", response.data["reply"])
        self.assertEqual(len(response.data["context"]["candidate_course_ids"]), 2)

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_contextual_paraphrase_selects_catalog_candidate_and_retains_search(self, transport):
        other = Course.objects.create(code="PY101", title="Python basics")
        def decision(**fields):
            value = model_action(**fields)
            transport.return_value = io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop",
                "message": {"content": json.dumps(value)}}]}).encode())
        context = {"candidate_course_ids": [other.pk, self.course.pk], "timezone": "UTC"}
        decision(action="select_course", candidate_index=2, date=self.start.date().isoformat())
        response = self.api.post("/api/assistant/chat/", {"message": "I'd prefer the latter option next day", "context": context}, format="json")
        self.assertIn("TEST101", response.data["reply"])
        self.assertEqual(response.data["context"]["candidate_course_ids"], [self.course.pk])
        self.assertEqual(response.data["context"]["date"], self.start.date().isoformat())
        prompt = json.loads(transport.call_args.args[0].data)["messages"][0]["content"]
        self.assertIn("Python basics", prompt)
        self.assertNotIn(self.user.email, prompt)
        self.assertIn('"timezone": "UTC"', prompt)
        decision(action="clarify")
        clarified = self.api.post("/api/assistant/chat/", {"message": "maybe that one", "context": context}, format="json")
        self.assertEqual(clarified.data["reply"].count("?"), 1)
        self.assertEqual(clarified.data["context"]["candidate_course_ids"], context["candidate_course_ids"])

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_invalid_model_selection_and_date_have_safe_diagnostics(self, transport):
        for fields, reason in (({"candidate_index": 9}, "candidate_index"),
                               ({"candidate_index": True}, "candidate_index"),
                               ({"date": "2027-02-30"}, "date"),
                               ({"course_code": "INVENTED101"}, "ungrounded_course")):
            value = model_action(**fields)
            transport.return_value = io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop",
                "message": {"content": json.dumps(value)}}]}).encode())
            with self.assertLogs("assistant.classifier", level="WARNING") as logs:
                response = self.api.post("/api/assistant/chat/", {"message": "private-question-marker", "context": {
                    "candidate_course_ids": [self.course.pk], "timezone": "UTC"}}, format="json")
            self.assertEqual(response.data["reply"], SERVICE_REPLY)
            self.assertEqual(response.data["context"]["candidate_course_ids"], [self.course.pk])
            self.assertIn("reason=" + reason, " ".join(logs.output))
            self.assertNotIn("private-question-marker", " ".join(logs.output))
            self.assertNotIn("test-placeholder", " ".join(logs.output))

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_failure_categories_and_local_actions_still_work(self, transport):
        from urllib.error import HTTPError
        for error, category in ((TimeoutError(), "timeout"),
                (HTTPError("https://example.invalid", 429, "private detail", {}, None), "provider_http_error")):
            transport.side_effect = error
            with self.assertLogs("assistant.classifier", level="WARNING") as logs:
                response = self.search("Could you help me work out what to do?")
            self.assertIn(category, " ".join(logs.output))
            self.assertNotIn("private detail", " ".join(logs.output))
            self.assertEqual(response.data["reply"], SERVICE_REPLY)
            self.assertIn("Find a Tutor", response.data["reply"])
            transport.reset_mock()
            self.assertIn("TEST101", self.search("Find sessions for TEST101").data["reply"])
            self.assertEqual(self.search("How do I book a tutoring session?").data["reply"], APPROVED_REPLIES["book_session"])
            transport.assert_not_called()

    def test_no_results_suggest_course_or_date_and_date_only_followup_uses_selected_course(self):
        context = {"candidate_course_ids": [self.course.pk], "timezone": "UTC"}
        response = self.api.post("/api/assistant/chat/", {"message": "tomorrow", "context": context}, format="json")
        self.assertIn("TEST101", response.data["reply"])
        Booking.objects.create(student=self.other, session=self.row)
        self.assertIn("different course or date", self.search().data["reply"])

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_learning_subjects_replace_choices_and_keep_short_selections(self, classifier):
        first = Course.objects.create(code="PY101", title="Introduction to Programming with Python")
        second = Course.objects.create(code="PY201", title="Data Structures with Python")
        biology = Course.objects.create(code="BIO101", title="Biology")
        for question in ("Can I learn Python?", "How can I learn Python?"):
            response = self.search(question)
            self.assertEqual(response.data["context"]["candidate_course_ids"], [first.pk, second.pk])
            context = response.data["context"]
            selected = self.api.post("/api/assistant/chat/", {"message": "1", "context": context}, format="json")
            self.assertIn("No available sessions for PY101 - " + first.title, selected.data["reply"])
            self.assertEqual(selected.data["context"]["candidate_course_ids"], [first.pk])
            unknown = self.api.post("/api/assistant/chat/", {"message": "CRK", "context": context}, format="json")
            self.assertIn("CRK", unknown.data["reply"])
            self.assertIn("full course name", unknown.data["reply"])
            self.assertNotIn("No available sessions", unknown.data["reply"])
            self.assertEqual(unknown.data["context"]["candidate_course_ids"], [])
            replacement = self.api.post("/api/assistant/chat/", {"message": "Can I learn Biology?", "context": context}, format="json")
            self.assertIn("BIO101", replacement.data["reply"])
            self.assertEqual(replacement.data["context"]["candidate_course_ids"], [biology.pk])
            guidance = self.api.post("/api/assistant/chat/", {"message": "Can I be a tutor?", "context": context}, format="json")
            self.assertEqual(guidance.data["reply"], APPROVED_REPLIES["become_tutor"])
        classifier.assert_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_full_course_name_exchange_and_dismissals(self, classifier):
        def ask(message, context):
            return self.api.post("/api/assistant/chat/", {"message": message, "context": context}, format="json").data
        data = ask("CRK", {"timezone": "UTC"})
        self.assertTrue(data["context"]["awaiting_course_name"])
        data = ask("Christian Religious Knowledge", data["context"])
        self.assertIn("Christian Religious Knowledge", data["reply"])
        self.assertNotIn("What is the full", data["reply"])
        data = ask("that is the full course name", data["context"])
        self.assertIn("Christian Religious Knowledge", data["reply"])
        self.assertNotIn("?", data["reply"])
        pending = ask("CRK", {})
        data = ask("no never mind thanks", pending["context"])
        self.assertEqual(data["reply"], "No problem!")
        self.assertEqual(data["context"]["candidate_course_ids"], [])
        self.assertNotIn("unknown_course", data["context"])
        self.assertNotIn("awaiting_course_name", data["context"])
        for subject in ("Python", "Biology"):
            first = Course.objects.create(code=subject[:2] + "101", title=subject + " I")
            second = Course.objects.create(code=subject[:2] + "201", title=subject + " II")
            choices = ask("never mind, find me a " + subject + " tutor", pending["context"])
            self.assertEqual(choices["context"]["candidate_course_ids"], [first.pk, second.pk])
            for ordinal, course in (("1", first), ("the second one", second)):
                selected = ask(ordinal, choices["context"])
                self.assertIn(course.title, selected["reply"])
                self.assertEqual(selected["context"]["candidate_course_ids"], [course.pk])
            cleared = ask("no never mind thanks", choices["context"])
            self.assertEqual(cleared["context"]["candidate_course_ids"], [])
        self.assertEqual(self.search("Can I be a tutor?").data["reply"], APPROVED_REPLIES["become_tutor"])
        classifier.assert_called()

    @patch("assistant.views.classify_question", return_value="service_unavailable")
    def test_rating_lookup_uses_subject_history_not_availability(self, classifier):
        self.course.title = "Biology I"
        self.course.save()
        self.row.start_at = timezone.now() - timedelta(hours=2)
        self.row.end_at = timezone.now() - timedelta(hours=1)
        self.row.save()
        booking = Booking.objects.create(student=self.other, session=self.row, rating=4,
            student_attendance_confirmed_at=timezone.now(), tutor_attendance_confirmed_at=timezone.now())
        question = "who is the highest rated biology tutor?"
        reply = self.search(question).data["reply"]
        self.assertIn("Test Tutor: 4.00/5 (1 ratings)", reply)
        self.assertIn("Biology I", reply)
        self.assertIn("not a ranking of current availability", reply)
        self.assertNotIn(self.other.email, reply)
        self.assertNotIn(self.row.meeting_url, reply)
        # A rating for another subject must not inflate the Biology average.
        other = Course.objects.create(code="PY999", title="Python")
        session = TutoringSession.objects.create(tutor=self.user, course=other, topic="Python",
            start_at=self.row.start_at, end_at=self.row.end_at, meeting_url=self.row.meeting_url)
        Booking.objects.create(student=self.other, session=session, rating=5,
            student_attendance_confirmed_at=timezone.now(), tutor_attendance_confirmed_at=timezone.now())
        self.assertIn("4.00/5", self.search(question).data["reply"])
        booking.rating = None
        booking.save()
        self.assertIn("aren't enough recorded ratings", self.search(question).data["reply"])
        booking.rating = 4
        booking.save()
        from tutoring.models import TutorCourseApproval
        TutorCourseApproval.objects.filter(user=self.user, course=self.course).update(status="rejected")
        self.assertIn("aren't enough recorded ratings", self.search(question).data["reply"])
        classifier.assert_called()

    @override_settings(ASSISTANT_PROVIDER="groq", GROQ_API_KEY="test-placeholder", ASSISTANT_MODEL="openai/gpt-oss-20b")
    @patch("assistant.classifier.urlopen")
    def test_model_rating_intent_uses_live_catalog(self, transport):
        transport.return_value = io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop",
            "message": {"content": json.dumps(model_action("rank_tutors", "Biology"))}}]}).encode())
        Course.objects.create(code="BIO101", title="Biology")
        reply = self.search("Which Biology tutor has the best reviews?").data["reply"]
        self.assertIn("aren't enough recorded ratings", reply)
        self.assertIn("BIO101", reply)

    def test_ranking_compares_tutors_and_reports_ties_without_private_data(self):
        from universities.models import UniversityMembership
        self.course.title = "Biology"
        self.course.save()
        self.other.first_name = "Other"
        self.other.last_name = "Tutor"
        self.other.save()
        UniversityMembership.objects.create(user=self.other, university=self.university,
            university_email="other@students.example.edu", email_verified=True,
            current_student_confirmed=True, age_18_or_older_confirmed=True)
        self.application(user=self.other, status="approved")
        self.row.start_at = timezone.now() - timedelta(hours=2)
        self.row.end_at = timezone.now() - timedelta(hours=1)
        self.row.save()
        a = Booking.objects.create(student=self.other, session=self.row, rating=4,
            student_attendance_confirmed_at=timezone.now(), tutor_attendance_confirmed_at=timezone.now())
        other_session = TutoringSession.objects.create(tutor=self.other, course=self.course, topic="Biology",
            start_at=self.row.start_at, end_at=self.row.end_at, meeting_url=self.row.meeting_url)
        Booking.objects.create(student=self.user, session=other_session, rating=5,
            student_attendance_confirmed_at=timezone.now(), tutor_attendance_confirmed_at=timezone.now())
        question = "who is the highest rated biology tutor?"
        reply = self.search(question).data["reply"]
        self.assertIn("Other Tutor: 5.00", reply)
        self.assertNotIn("Test Tutor:", reply)
        a.rating = 5
        a.save()
        self.assertIn("tied across 2 tutors", self.search(question).data["reply"])
        self.other.is_active = False
        self.other.save()
        reply = self.search(question).data["reply"]
        self.assertIn("Test Tutor: 5.00", reply)
        self.assertNotIn("Other Tutor:", reply)
