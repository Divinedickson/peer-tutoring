import re
from datetime import timezone

from django.db.models import Q
from accounts.authentication import VerifiedJWTAuthentication
from tutoring.sessions import sessions_for_viewer
from tutoring.views import UniversityEligible
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import ChatSerializer
from .classifier import classify_question

SERVICE_REPLY = "The assistant service is temporarily unavailable. Please try again shortly. You can also open Find a Tutor to browse sessions."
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
        # Only complete social messages are handled locally. A question is never
        # discarded just because it starts with a greeting or thanks.
        social = re.fullmatch(r"(hi|hello|hey|thanks|thank\s+you)[\s!.,?]*", message, re.IGNORECASE)
        if social:
            label = "thanks" if social.group(1).casefold().startswith("thank") else "greeting"
            return Response({"reply": APPROVED_REPLIES[label]})
        # Strip punctuated courtesy prefixes so canonical questions/commands
        # still work without a provider call, including during an outage.
        message = re.sub(r"^(?:(?:hi|hello|hey|thanks|thank\s+you)[!.,]+\s*)+", "", message, flags=re.IGNORECASE)
        search = re.fullmatch(r"find sessions for\s+(.+)", message, flags=re.IGNORECASE)
        if search:
            return self.search_sessions(request, search.group(1).strip())
        if message.casefold() == "find tutoring sessions":
            return Response({"reply": "Which course would you like tutoring for? Send Find sessions for followed by your course code."})
        choice = EXACT_QUESTIONS.get(message.casefold())
        if choice is None:
            choice = classify_question(message)
        if isinstance(choice, dict) and choice.get("choice") == "search_sessions":
            if choice["course_code"] is None:
                return Response({"reply": "Which course would you like tutoring for? Please provide its course code."})
            return self.search_sessions(request, choice["course_code"])
        reply = APPROVED_REPLIES.get(choice, SERVICE_REPLY)
        return Response({"reply": reply})

    def search_sessions(self, request, term):
        if not UniversityEligible().has_permission(request, self):
            return Response({"reply": UniversityEligible.message}, status=403,
                            headers={"Cache-Control": "no-store"})
        sessions = sessions_for_viewer(request.user).filter(
            Q(course__code__iexact=term) | Q(course__title__icontains=term),
        ).filter(
            Q(session_type="group", confirmed_seats__lt=4)
            | Q(session_type="one_on_one", confirmed_seats__lt=1)
        ).order_by("start_at", "pk")[:3]
        lines = [
            f"{row.course.code} - {row.course.title}\n"
            f"Tutor: {row.tutor.get_full_name().strip() or 'Tutor'}\n"
            f"Starts: {row.start_at.astimezone(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}"
            for row in sessions
        ]
        reply = ("\n\n".join(lines) if lines else "No available sessions match that course.")
        return Response({"reply": reply + "\n\nOpen Find a Tutor to book. Availability may change."},
                        headers={"Cache-Control": "no-store"})

