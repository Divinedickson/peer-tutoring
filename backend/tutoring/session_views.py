from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import TutoringSession
from .session_serializers import SessionBrowseSerializer, SessionOwnerSerializer, SessionSubmissionSerializer
from .sessions import browsable_sessions
from .views import TutoringView, UniversityEligible


class SessionView(TutoringView):
    permission_classes = (IsAuthenticated, UniversityEligible)
    http_method_names = ["get", "post"]

    def get(self, request):
        sessions = browsable_sessions()
        for parameter, field in (("course", "course_id"), ("university", "course__university_id")):
            if parameter in request.query_params:
                value = serializers.IntegerField(min_value=1, max_value=9223372036854775807).run_validation(request.query_params[parameter])
                sessions = sessions.filter(**{field: value})
        return Response(SessionBrowseSerializer(sessions, many=True).data)

    def post(self, request):
        serializer = SessionSubmissionSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        session = serializer.save()
        return Response(SessionOwnerSerializer(session).data, status=201)


class MySessionView(TutoringView):
    # JWT/account validity still applies, but university eligibility/approval
    # changes must not hide a tutor's own history or private meeting details.
    http_method_names = ["get"]

    def get(self, request):
        sessions = TutoringSession.objects.filter(tutor=request.user).select_related(
            "tutor", "course__university",
        ).order_by("-start_at", "-pk")
        return Response(SessionOwnerSerializer(sessions, many=True).data)
