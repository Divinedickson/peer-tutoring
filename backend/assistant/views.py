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
}
EXACT_QUESTIONS = {
    "how do i become a tutor?": "become_tutor",
    "how do i book a tutoring session?": "book_session",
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
        self.context = serializer.validated_data.get("context", {})
        self.zone = ZoneInfo(self.context.get("timezone", "UTC"))
        self.day = self.context.get("date")
        self.awaiting_course_name = self.context.get("awaiting_course_name", False)
        self.unknown_course = self.context.get("unknown_course")
        if self.day and self.day < timezone.now().astimezone(self.zone).date():
            self.day = None
        dismissal = re.fullmatch(r"(?:no[ ,.!]*)?(?:never\s*mind|forget it)(?:[ ,.!]*(?:thanks|thank you))?[.!]*", message, re.IGNORECASE)
        if dismissal:
            self.day = None
            self.awaiting_course_name, self.unknown_course = False, None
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
        # Normalize only the local discovery matcher, leaving FAQ/model input
        # intact. Full matching prevents a named course from becoming unfiltered.
        broad_message = " ".join(message.casefold().split()).rstrip(" .!?,;:/\\…")
        broad = re.fullmatch(
            r"(?:find tutoring sessions|what are available tutoring sessions|"
            r"what tutoring sessions are available|show me available tutoring sessions|"
            r"any course(?:\s*,?\s*please)?|show me what[’']s available)"
            r"(?: for (?P<course>.+))?", broad_message,
        )
        if broad:
            return self.search_sessions(request, term=broad.group("course"))
        ordinal = re.fullmatch(r"(?:the\s+)?(first|second|third|fourth|fifth|\d+)(?:\s+one)?", message, re.IGNORECASE)
        if ordinal:
            words = {"first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5}
            index = words.get(ordinal[1].lower()) or int(ordinal[1])
            ids = self.context.get("candidate_course_ids", [])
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
            return self.search_sessions(request)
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
        choice = EXACT_QUESTIONS.get(message.casefold())
        if (choice is None and self.awaiting_course_name and len(message) <= 100
                and re.fullmatch(r"[\w +&'-]+", message)
                and not re.match(r"(?:who|what|how|can|could|find|show|help)\b", message, re.IGNORECASE)):
            return self.search_sessions(request, message, full_name=True)
        if choice is None:
            ids = self.context.get("candidate_course_ids", [])
            courses = self.active_courses().in_bulk(ids) if ids else {}
            context = {"timezone": str(self.zone), "today": timezone.now().astimezone(self.zone).date().isoformat(),
                "date": self.day.isoformat() if self.day else None,
                "candidates": [{"code": courses[pk].code, "title": courses[pk].title} if pk in courses else None for pk in ids]}
            choice = classify_question(message, context=context)
        if isinstance(choice, dict) and choice.get("choice") == "rank_tutors":
            return self.rank_tutors(request, choice.get("course_code"))
        if isinstance(choice, dict) and choice.get("choice") == "search_sessions":
            if choice.get("date"):
                self.day = datetime.strptime(choice["date"], "%Y-%m-%d").date()
            if choice.get("candidate_index") is not None:
                return self.search_sessions(request, course_id=self.context["candidate_course_ids"][choice["candidate_index"] - 1])
            return self.search_sessions(request, choice["course_code"])
        if choice == "clarify":
            return self.reply("Which of the listed courses would you like to search?" if self.context.get("candidate_course_ids")
                else "Would you like to find a session, learn how to book, or apply to become a tutor?")
        reply = APPROVED_REPLIES.get(choice, SERVICE_REPLY)
        return self.reply(reply)

    def reply(self, text, ids=None):
        data = {"reply": text}
        if "context" in self.request.data or ids is not None:
            data["context"] = {"candidate_course_ids": self.context.get("candidate_course_ids", []) if ids is None else ids,
                               "timezone": str(self.zone)}
            if self.day:
                data["context"]["date"] = self.day.isoformat()
            if self.awaiting_course_name:
                data["context"]["awaiting_course_name"] = True
            if self.unknown_course:
                data["context"]["unknown_course"] = self.unknown_course
        return Response(data)

    def active_courses(self):
        return Course.objects.filter(is_active=True).filter(Q(university__isnull=True) | Q(university__is_active=True))

    def search_sessions(self, request, term=None, course_id=None, full_name=False):
        if not UniversityEligible().has_permission(request, self):
            return Response({"reply": UniversityEligible.message}, status=403,
                            headers={"Cache-Control": "no-store"})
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
                return self.reply("Which course would you like?\n\n" + "\n".join(
                    f"{index}. {course.code} - {course.title}" for index, course in enumerate(matches, 1)),
                    ids=[course.pk for course in matches])
            if matches:
                selected_course = matches[0]
                course_id = selected_course.pk
            else:
                self.unknown_course = term[:100]
                self.awaiting_course_name = not full_name
                next_step = ("You can browse Courses for the subjects currently supported." if full_name
                             else "What is the full course name?")
                return self.reply(f"I couldn't find {term} in the course catalog. {next_step}", ids=[])
        sessions = sessions_for_viewer(request.user).filter(
            Q(session_type="group", confirmed_seats__lt=4)
            | Q(session_type="one_on_one", confirmed_seats__lt=1)
        )
        if course_id is not None:
            sessions = sessions.filter(course_id=course_id)
        elif term:
            sessions = sessions.none()
        if self.day:
            start = datetime.combine(self.day, time.min, self.zone)
            end = datetime.combine(self.day + timedelta(days=1), time.min, self.zone)
            sessions = sessions.filter(start_at__gte=start, start_at__lt=end)
        sessions = sessions.order_by("start_at", "pk")[:3]
        lines = [
            f"{row.course.code} - {row.course.title}\n"
            f"Tutor: {row.tutor.get_full_name().strip() or 'Tutor'}\n"
            f"Starts: {row.start_at.astimezone(self.zone).strftime('%Y-%m-%d %H:%M %Z')} ({self.zone})"
            for row in sessions
        ]
        empty = (f"No available sessions for {selected_course.code} - {selected_course.title} match your search. "
                 if selected_course else "No available sessions match your search. ")
        reply = "\n\n".join(lines) if lines else empty + "Try a different course or date."
        ids = ([course_id] if course_id is not None else []) if "context" in request.data else None
        return self.reply(reply + "\n\nOpen Find a Tutor to book. Availability may change. Narrow your search by course name or code.", ids=ids)

    def rank_tutors(self, request, term):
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

