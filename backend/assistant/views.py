import re
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo
from django.utils import timezone
from tutoring.models import Course

from django.db.models import Avg, Count, Q
from accounts.authentication import VerifiedJWTAuthentication
from tutoring.sessions import sessions_for_viewer, valid_tutor_sessions
from tutoring.models import Booking
from tutoring.views import UniversityEligible
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import ChatSerializer
from .classifier import classify_question

SERVICE_REPLY = "I couldn't interpret that request right now. Open Find a Tutor to browse, or try Find sessions for followed by a course name or code."
APPROVED_REPLIES = {
    "greeting": "Hi! I can help you find tutoring sessions, learn how to book, or learn how to become a tutor.",
    "thanks": "You're welcome! Let me know if you need help finding sessions, booking, or applying to become a tutor.",
    "unsupported_app": "I don't have the answer to that StudyCircle question yet. I can help you find sessions, book a spot, or apply to become a tutor.",
    "off_topic": "I can help with StudyCircle: finding tutoring sessions, booking a spot, or applying to become a tutor.",
    "service_unavailable": SERVICE_REPLY,
    "become_tutor": (
        "Open Become a Tutor, select a course, and submit your application. "
        "An admin must approve it before you can create sessions for that course."
    ),
    "book_session": (
        "Open Find a Tutor and search by course name, course code, or tutor name. "
        "Choose an available session and select Book session. "
        "After confirmation, you can find it in My Bookings."
    ),
    "booking_status": "Open My Bookings and find the course, topic and time you booked. A Confirmed booking status means it went through. If it isn't listed, refresh bookings to check.",
    "meeting_link": "Open the relevant booking in My Bookings. Join meeting appears from the scheduled start until the session ends, when your booking is confirmed and meeting access is still eligible. Before then, check the Join available at time shown on the booking.",
    "join_window": "You can join from the scheduled start until just before the end. Your booking must be confirmed and the session scheduled; both you and the tutor must remain verified and eligible, with the tutor approved for that active course. Check the time in My Bookings and refresh bookings when it starts.",
    "cancel_booking": "Open My Bookings, choose Cancel booking on your confirmed booking, and confirm. You can cancel before the scheduled end, even if your university eligibility has changed. The cancelled booking stays in your history.",
    "confirm_attendance": "After the session ends, open My Bookings and select Confirm attendance on your confirmed booking. Cancelled bookings or sessions cannot be confirmed. The tutor confirms separately; attendance is complete once both have confirmed.",
    "application_pending": "Pending means your tutor application is awaiting admin review. Open Become a Tutor and check Your course applications for its status. You can create sessions for that course after approval.",
}
GUIDANCE_TOPICS = {
    "become_tutor": "tutor_application", "application_pending": "tutor_application",
    "book_session": "booking", "booking_status": "booking", "cancel_booking": "booking",
    "meeting_link": "meeting", "join_window": "meeting", "confirm_attendance": "attendance",
}
EXACT_QUESTIONS = {
    "how do i become a tutor?": "become_tutor",
    "how do i book a tutoring session?": "book_session",
    "how i know if my booking went through?": "booking_status",
    "where's my google meet link?": "meeting_link",
    "why can't i join yet?": "join_window",
    "can i cancel my booking?": "cancel_booking",
    "how do i confirm my attendance?": "confirm_attendance",
    "what does pending mean?": "pending_status",
}


class ChatView(APIView):
    # Authenticate before validation, model calls, or database searches.
    authentication_classes = (VerifiedJWTAuthentication,)
    permission_classes = (IsAuthenticated,)
    parser_classes = (JSONParser,)
    http_method_names = ["post"]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response

    def post(self, request):
        serializer = ChatSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = serializer.validated_data["message"]
        self.message = message
        self.context = dict(serializer.validated_data.get("context", {}))
        self.guidance_topic = self.context.get("guidance_topic")
        self.displayed_session_ids = self.context.get("displayed_session_ids", [])
        self.awaiting_session_reference = self.context.get("awaiting_session_reference", False)
        self.zone = ZoneInfo(self.context.get("timezone", "UTC"))
        self.day = self.context.get("date")
        self.awaiting_course_name = self.context.get("awaiting_course_name", False)
        self.unknown_course = self.context.get("unknown_course")
        self.broad_search = self.context.get("broad_search", False)
        if self.day and self.day < timezone.now().astimezone(self.zone).date():
            self.day = None
        self.time_from = self.context.get("time_from")
        self.time_until = self.context.get("time_until")
        if not self.day:
            self.time_from = self.time_until = None
        self.search_active = self.context.get("search_active", bool(
            self.context.get("candidate_course_ids") or self.awaiting_course_name))
        # Only unambiguous shortcuts precede the model. Natural language,
        # including time preferences and dismissals, reaches it with context.
        if re.fullmatch(r"(?:the\s+)?(?:first|second|third|fourth|fifth|\d+)(?:\s+one)?", message, re.IGNORECASE):
            return self.local_response(request, message)
        if message.casefold().replace("’", "'") in EXACT_QUESTIONS:
            return self.local_response(request, message)
        if re.fullmatch(r"[A-Za-z]{1,12}[- ]?\d{1,6}[A-Za-z]?", message):
            self.clear_search()
            return self.search_sessions(request, message)
        if (re.fullmatch(r"[A-Z]{2,10}", message)
                or re.fullmatch(r"find sessions for\s+[A-Z]{1,12}[- ]?\d{1,6}[A-Z]?", message, re.IGNORECASE)):
            if self.awaiting_course_name and re.fullmatch(r"[A-Z]{2,10}", message):
                return self.search_sessions(request, message, full_name=True)
            self.clear_search()
            return self.local_response(request, message)
        ids = self.context.get("candidate_course_ids", [])
        courses = self.active_courses().in_bulk(ids) if ids else {}
        # Client-held IDs are references, never permission to reveal a record.
        sessions = (self.bookable_sessions(request.user).in_bulk(self.displayed_session_ids)
                    if self.displayed_session_ids and UniversityEligible().has_permission(request, self) else {})
        now = timezone.now().astimezone(self.zone)
        context = {
            "timezone": str(self.zone), "today": now.date().isoformat(), "now": now.isoformat(),
            "date": self.day.isoformat() if self.day else None,
            "time_from": self.time_from, "time_until": self.time_until,
            "search_active": self.search_active,
            "broad_search": self.broad_search,
            "assistant_question": self.context.get("last_question"),
            "guidance_topic": self.guidance_topic,
            "awaiting_course_name": self.awaiting_course_name, "unknown_course": self.unknown_course,
            "candidates": [{"code": courses[pk].code, "title": courses[pk].title} if pk in courses else None for pk in ids],
            "displayed_sessions": [{"course_code": sessions[pk].course.code, "course_title": sessions[pk].course.title,
                                    "start_at": sessions[pk].start_at.astimezone(self.zone).isoformat()}
                                   if pk in sessions else None for pk in self.displayed_session_ids],
            "awaiting_session_reference": self.awaiting_session_reference,
        }
        action = classify_question(message, context=context)
        if action == "service_unavailable":
            local = self.local_response(request, message)
            return local if local is not None else self.reply(SERVICE_REPLY)
        return self.execute_action(request, action)

    def clear_search(self):
        self.guidance_topic = None
        self.day = self.time_from = self.time_until = None
        self.awaiting_course_name, self.unknown_course = False, None
        self.search_active = False
        self.broad_search = False
        self.context["candidate_course_ids"] = []
        self.clear_results()

    def clear_results(self):
        self.displayed_session_ids = []
        self.awaiting_session_reference = False

    def execute_action(self, request, decision):
        action = decision["action"]
        if action in GUIDANCE_TOPICS or action == "pending_status":
            return self.guidance_reply(action)
        if action not in ("greeting", "thanks", "clarify"):
            self.guidance_topic = None
        if action == "session_time":
            return self.session_time(request, decision["session_index"], decision["date"])
        if action == "dismiss_search":
            self.clear_search()
            return self.reply("No problem!", ids=[])
        if action == "rank_tutors":
            self.clear_search()
            return self.rank_tutors(request, decision["course_code"])
        if action in ("start_search", "browse_sessions", "refine_search", "provide_course_name", "select_course"):
            self.clear_results()
            # A whole-name reply answers the pending question even if the model
            # labels it a new search. Preserve its date and finish clarification.
            standalone_answer = self.awaiting_course_name and decision["course_code"] and (
                " ".join(self.message.split()).strip(".!?").casefold() == decision["course_code"].casefold())
            full_name = (action == "provide_course_name" or standalone_answer
                         or (action == "refine_search" and bool(self.unknown_course)))
            if action in ("start_search", "browse_sessions") and not standalone_answer:
                self.clear_search()
            self.search_active = True
            if decision["date"]:
                day = datetime.strptime(decision["date"], "%Y-%m-%d").date()
                if day != self.day:
                    self.time_from = self.time_until = None
                self.day = day
            if decision["time_from"] is not None or decision["time_until"] is not None:
                self.time_from, self.time_until = decision["time_from"], decision["time_until"]
            ids = self.context.get("candidate_course_ids", [])
            if action == "select_course":
                return self.search_sessions(request, course_id=ids[decision["candidate_index"] - 1])
            if decision["course_code"]:
                return self.search_sessions(request, decision["course_code"], full_name=full_name)
            if action == "refine_search" and ids:
                if len(ids) == 1:
                    return self.search_sessions(request, course_id=ids[0])
                return self.reply("Which of the listed courses would you like to search with that time preference?")
            return self.search_sessions(request, broad=action == "browse_sessions" or (action == "refine_search" and self.broad_search))
        if action == "clarify_time":
            return self.reply("Do you mean later today, or would you like to pause the search?")
        if action == "clarify":
            question = ("Which of the listed courses would you like to search?" if self.context.get("candidate_course_ids")
                        else "What course or tutoring task would you like help with?")
            return self.reply(question)
        return self.reply(APPROVED_REPLIES.get(action, SERVICE_REPLY))

    def local_response(self, request, message):
        """Existing deterministic commands are an outage fallback, not the intent router."""
        previous_day = self.day
        dismissal = re.fullmatch(r"(?:no[ ,.!]*)?(?:never\s*mind|forget it)(?:[ ,.!]*(?:thanks|thank you))?[.!]*", message, re.IGNORECASE)
        if dismissal:
            self.clear_search()
            return self.reply("No problem!", ids=[])
        message = re.sub(r"^(?:no[ ,]*)?never\s*mind\s*[,!.]\s*", "", message, flags=re.IGNORECASE)
        if self.unknown_course and re.fullmatch(r"that(?: is|'s) the full course name[.!]*", message, re.IGNORECASE):
            self.awaiting_course_name = False
            return self.reply(f"I couldn't find {self.unknown_course} in the catalog. You can browse Courses for the subjects currently supported.", ids=[])
        # Only complete social messages are handled locally. A question is never
        # discarded just because it starts with a greeting or thanks.
        social = re.fullmatch(r"(hi|hello|hey|thanks|thank\s+you)[\s!.,?]*", message, re.IGNORECASE)
        if social:
            label = "thanks" if social.group(1).casefold().startswith("thank") else "greeting"
            return self.reply(APPROVED_REPLIES[label])
        # Strip punctuated courtesy prefixes so canonical questions/commands
        # still work without a provider call, including during an outage.
        message = re.sub(r"^(?:(?:hi|hello|hey|thanks|thank\s+you)[!.,]+\s*)+", "", message, flags=re.IGNORECASE)
        if re.search(r"\btomorrow\b", message, re.IGNORECASE):
            self.day = timezone.now().astimezone(self.zone).date() + timedelta(days=1)
            message = re.sub(r"\btomorrow\b", "", message, flags=re.IGNORECASE).strip(" ,.!?")
        dated = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", message)
        if dated:
            try:
                self.day = datetime.strptime(dated[1], "%Y-%m-%d").date()
                if self.day < timezone.now().astimezone(self.zone).date() or self.day.year == 9999:
                    raise ValueError()
            except ValueError:
                return Response({"reply": "Please choose a valid date today or later."})
            prefix = re.sub(r"\bon\s*$", "", message[:dated.start()], flags=re.IGNORECASE)
            message = prefix.rstrip(" ,") + " " + message[dated.end():].lstrip(" ,")
        if self.day != previous_day:
            self.time_from = self.time_until = None
        # Normalize only the local discovery matcher, leaving FAQ/model input
        # intact. Full matching prevents a named course from becoming unfiltered.
        broad_message = " ".join(message.casefold().split()).rstrip(" .!?,;:/\\…")
        broad = re.fullmatch(
            r"(?:find tutoring sessions|find available tutors|what are available tutoring sessions|"
            r"what tutoring sessions are available|show me available tutoring sessions|"
            r"any course(?:\s*,?\s*please)?|show me what[’']s available)"
            r"(?: for (?P<course>.+))?", broad_message,
        )
        if broad:
            return self.search_sessions(request, term=broad.group("course"), broad=not broad.group("course"))
        ordinal = re.fullmatch(r"(?:the\s+)?(first|second|third|fourth|fifth|\d+)(?:\s+one)?", message, re.IGNORECASE)
        if ordinal:
            words = {"first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5}
            index = words.get(ordinal[1].lower()) or int(ordinal[1])
            ids = self.context.get("candidate_course_ids", [])
            if self.awaiting_session_reference or (self.displayed_session_ids and len(ids) <= 1):
                return self.session_time(request, index)
            if not ids:
                return self.reply("Which course are you looking for? Enter a course name or code.")
            if not 1 <= index <= len(ids):
                return self.reply("Which course would you like? Choose from the last list or give a course name or code.")
            return self.search_sessions(request, course_id=ids[index - 1])
        if self.day and not message.strip(" .!?,;/"):
            ids = self.context.get("candidate_course_ids", [])
            if len(ids) == 1:
                return self.search_sessions(request, course_id=ids[0])
            if ids:
                return self.reply("Which of the listed courses would you like on that date?")
            return self.search_sessions(request, broad=self.broad_search)
        rating = re.fullmatch(r"(?:who is|who's) the (?:highest|best)[ -]rated (.+?) tutor[?! .]*", message, re.IGNORECASE)
        if rating:
            return self.rank_tutors(request, rating[1].strip())
        # Learning intent extracts a subject, rather than enumerating subjects.
        learning = re.fullmatch(r"(?:how\s+)?(?:can|could)\s+i\s+learn\s+(.+?)[.!?]*", message, re.IGNORECASE)
        if learning:
            return self.search_sessions(request, learning[1].strip())
        if re.fullmatch(r"can\s+i\s+(?:be|become)\s+a\s+tutor[.!?]*", message, re.IGNORECASE):
            return self.reply(APPROVED_REPLIES["become_tutor"])
        # A named course replaces pending choices; ordinal/date replies above
        # retain them. Recognize bare catalog terms and code-shaped replies.
        term = message.strip(" .!?,;/")
        if (re.fullmatch(r"[A-Z]{2,10}(?:[- ]?\d{1,4}[A-Z]?)?", term)
                or (self.context.get("candidate_course_ids") and re.fullmatch(r"[\w +&'-]+", term)
                    and self.active_courses().filter(Q(code__iexact=term) | Q(title__icontains=term)).exists())):
            return self.search_sessions(request, term)
        tutor = re.fullmatch(r"find (?:me )?(?:a |an )?(.+?) tutor[.!?]*", message, re.IGNORECASE)
        if tutor:
            return self.search_sessions(request, tutor[1].strip())
        search = re.fullmatch(r"find sessions for\s+(.+)", message, flags=re.IGNORECASE)
        if search:
            return self.search_sessions(request, search.group(1).strip())
        choice = EXACT_QUESTIONS.get(message.casefold().replace("’", "'"))
        if (choice is None and self.awaiting_course_name and len(message) <= 100
                and re.fullmatch(r"[\w +&'-]+", message)
                and not re.match(r"(?:who|what|how|can|could|find|show|help)\b", message, re.IGNORECASE)):
            return self.search_sessions(request, message, full_name=True)
        if choice:
            return self.guidance_reply(choice)
        return None

    def guidance_reply(self, action):
        if action == "pending_status":
            if self.guidance_topic != "tutor_application":
                return self.reply("Where do you see Pending: on a tutor application, attendance confirmation, or somewhere else?")
            action = "application_pending"
        self.guidance_topic = GUIDANCE_TOPICS.get(action)
        return self.reply(APPROVED_REPLIES[action])

    def reply(self, text, ids=None):
        data = {"reply": text}
        if "context" in self.request.data or ids is not None:
            data["context"] = {"candidate_course_ids": self.context.get("candidate_course_ids", []) if ids is None else ids,
                               "displayed_session_ids": self.displayed_session_ids,
                               "timezone": str(self.zone), "search_active": self.search_active}
            if self.awaiting_session_reference:
                data["context"]["awaiting_session_reference"] = True
            if self.guidance_topic:
                data["context"]["guidance_topic"] = self.guidance_topic
            if "?" in text:
                data["context"]["last_question"] = text.split("?", 1)[0][:399] + "?"
            if self.time_from:
                data["context"]["time_from"] = self.time_from
            if self.time_until:
                data["context"]["time_until"] = self.time_until
            if self.day:
                data["context"]["date"] = self.day.isoformat()
            if self.awaiting_course_name:
                data["context"]["awaiting_course_name"] = True
            if self.unknown_course:
                data["context"]["unknown_course"] = self.unknown_course
            if self.broad_search:
                data["context"]["broad_search"] = True
        return Response(data)

    def active_courses(self):
        return Course.objects.filter(is_active=True).filter(Q(university__isnull=True) | Q(university__is_active=True))

    def bookable_sessions(self, user):
        return sessions_for_viewer(user).filter(
            Q(session_type="group", confirmed_seats__lt=4)
            | Q(session_type="one_on_one", confirmed_seats__lt=1)
        )

    def session_time(self, request, index=None, questioned_date=None):
        if not UniversityEligible().has_permission(request, self):
            return Response({"reply": UniversityEligible.message}, status=403)
        ids = self.displayed_session_ids
        if not ids:
            self.awaiting_session_reference = False
            return self.reply("I don't have a displayed session to refer to. Ask me to find sessions, or open Find a Tutor.")
        if index is None and len(ids) == 1:
            index = 1
        if index is None or not 1 <= index <= len(ids):
            self.awaiting_session_reference = True
            return self.reply("Which session do you mean? Reply with its number from the last results.")
        self.awaiting_session_reference = False
        # Recheck current visibility/eligibility/capacity. Never trust dates,
        # course IDs, or personal data supplied in the drawer's context.
        session = self.bookable_sessions(request.user).filter(pk=ids[index - 1]).first()
        if session is None:
            return self.reply("That session is no longer available to browse. Search again or check My Bookings if you've booked it.")
        start = session.start_at.astimezone(self.zone)
        today = timezone.now().astimezone(self.zone).date()
        relative = {0: "today, ", 1: "tomorrow, ", -1: "yesterday, "}.get((start.date() - today).days, "")
        clock = start.strftime("%I:%M").lstrip("0") + (" a.m." if start.hour < 12 else " p.m.")
        answer = ("Yes. " if questioned_date == start.date().isoformat() else "No. ") if questioned_date else ""
        return self.reply(answer + f"{session.course.code} - {session.course.title} starts {relative}"
                          f"{start.strftime('%B')} {start.day}, {start.year}, at {clock} {start.strftime('%Z')} ({self.zone}).")

    def search_sessions(self, request, term=None, course_id=None, full_name=False, broad=False):
        self.guidance_topic = None
        self.clear_results()
        if not UniversityEligible().has_permission(request, self):
            return Response({"reply": UniversityEligible.message}, status=403,
                            headers={"Cache-Control": "no-store"})
        self.search_active = True
        # Missing extraction is not permission to search across subjects.
        # Only the explicit browse action/local broad command may omit a filter.
        if not term and course_id is None and not broad:
            self.broad_search = False
            return self.reply("Which course are you looking for? Enter a course name or code.", ids=[])
        self.broad_search = bool(broad and not term and course_id is None)
        courses = self.active_courses()
        # A resolved/new request replaces prior clarification, not just its IDs.
        self.awaiting_course_name, self.unknown_course = False, None
        selected_course = None
        if course_id is not None:
            selected_course = courses.filter(pk=course_id).first()
            if selected_course is None:
                return self.reply("That course is no longer available. Which course would you like to search instead?", ids=[])
        elif term:
            matches = courses.filter(Q(code__iexact=term) | Q(title__icontains=term)).order_by("code", "pk")
            exact = matches.filter(code__iexact=term)
            matches = list((exact if exact.exists() else matches)[:11])
            if len(matches) > 10:
                return self.reply("Several courses match. Please narrow your search by course name or code.", ids=[])
            if len(matches) > 1:
                date_note = f"Searching on {self.day.isoformat()} ({self.zone}).\n\n" if self.day else ""
                return self.reply(date_note + "Which course would you like?\n\n" + "\n".join(
                    f"{index}. {course.code} - {course.title}" for index, course in enumerate(matches, 1)),
                    ids=[course.pk for course in matches])
            if matches:
                selected_course = matches[0]
                course_id = selected_course.pk
            else:
                self.unknown_course = term[:100]
                self.awaiting_course_name = not full_name
                if full_name:
                    self.search_active = False
                    return self.reply(f"I couldn’t find {term} in the course catalog. You can browse Courses for supported subjects.", ids=[])
                return self.reply(f"I couldn't find {term} in the course catalog. What is the full course name?", ids=[])
        sessions = self.bookable_sessions(request.user)
        if course_id is not None:
            sessions = sessions.filter(course_id=course_id)
        elif term:
            sessions = sessions.none()
        if self.day:
            start = datetime.combine(self.day, time.fromisoformat(self.time_from) if self.time_from else time.min, self.zone)
            end = (datetime.combine(self.day, time.fromisoformat(self.time_until), self.zone) if self.time_until
                   else datetime.combine(self.day + timedelta(days=1), time.min, self.zone))
            sessions = sessions.filter(start_at__gte=start, start_at__lt=end)
        sessions = sessions.order_by("start_at", "pk")[:3]
        lines = self.session_result_lines(sessions)
        self.displayed_session_ids = [row.pk for row in sessions]
        date_note = f" on {self.day.isoformat()} ({self.zone})" if self.day else ""
        scope = f" for {selected_course.code} - {selected_course.title}" if selected_course else ""
        empty = f"No available sessions{scope}{date_note} match your search. "
        reply = "\n\n".join(lines) if lines else empty + "Try a different course or date."
        ids = ([course_id] if course_id is not None else []) if "context" in request.data else None
        return self.reply(reply + "\n\nOpen Find a Tutor to book. Availability may change. Narrow your search by course name or code.", ids=ids)

    def session_result_lines(self, sessions):
        return [
            f"{index}. {row.course.code} - {row.course.title}\n"
            f"Tutor: {row.tutor.get_full_name().strip() or 'Tutor'}\n"
            f"Starts: {row.start_at.astimezone(self.zone).strftime('%Y-%m-%d %H:%M %Z')} ({self.zone})"
            for index, row in enumerate(sessions, 1)
        ]

    def rank_tutors(self, request, term):
        self.clear_results()
        if not UniversityEligible().has_permission(request, self):
            return Response({"reply": UniversityEligible.message}, status=403)
        self.awaiting_course_name, self.unknown_course = False, None
        if not term:
            return self.reply("Which subject or course would you like tutor ratings for?", ids=[])
        courses = self.active_courses().filter(Q(code__iexact=term) | Q(title__icontains=term))
        names = list(courses.order_by("code").values_list("code", "title"))
        if not names:
            self.awaiting_course_name, self.unknown_course = True, term[:100]
            return self.reply(f"I couldn't find {term} in the catalog, so I can't rank tutors for it. What is the full course name?", ids=[])
        # Historical sessions, without availability/capacity filters. Reuse
        # current exact-course approval and user/university/domain eligibility.
        sessions = valid_tutor_sessions().filter(course__in=courses, end_at__lte=timezone.now())
        ratings = Booking.objects.filter(session__in=sessions, status="confirmed", rating__isnull=False,
            student_attendance_confirmed_at__isnull=False, tutor_attendance_confirmed_at__isnull=False)
        ranked = ratings.order_by().values("session__tutor_id", "session__tutor__first_name", "session__tutor__last_name").annotate(
            average=Avg("rating"), count=Count("pk")).order_by("-average", "session__tutor_id")
        rows = list(ranked)
        scope = "Scope: recorded student ratings for " + "; ".join(f"{code} - {title}" for code, title in names) + ", among currently eligible tutors approved for those courses."
        if not rows:
            return self.reply("There aren't enough recorded ratings to rank tutors for this subject reliably. " + scope
                + " Ratings do not indicate current availability. Open Find a Tutor to check sessions.", ids=[])
        top = [row for row in rows if row["average"] == rows[0]["average"]]
        lines = [f"{(row['session__tutor__first_name'] + ' ' + row['session__tutor__last_name']).strip() or 'Tutor'}: {row['average']:.2f}/5 ({row['count']} ratings)" for row in top[:3]]
        heading = "Highest recorded average" + (f" (tied across {len(top)} tutors; showing up to 3)" if len(top) > 1 else "")
        return self.reply(heading + ":\n" + "\n".join(lines) + "\n\n" + scope
            + " Small rating counts may not be representative. This is not a ranking of current availability; open Find a Tutor to check sessions.", ids=[])

