from collections.abc import Mapping

from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import NotFound, ValidationError
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Count, Exists, OuterRef, Prefetch, Q

from .models import Booking, TutoringSession
from .session_serializers import SessionDiscoverySerializer, SessionHistorySerializer, SessionOwnerSerializer, SessionSubmissionSerializer
from .session_history import tutor_session_history
from .sessions import browsable_sessions, cancel_tutoring_session
from .views import TutoringView, UniversityEligible
from .ratings import with_tutor_ratings


class SessionView(TutoringView):
    permission_classes = (IsAuthenticated, UniversityEligible)
    http_method_names = ["get", "post"]

    def get(self, request):
        sessions = with_tutor_ratings(browsable_sessions()).alias(
            viewer_booked=Exists(Booking.objects.filter(
                session_id=OuterRef("pk"), student=request.user, status="confirmed",
            )),
        ).filter(viewer_booked=False)
        for parameter, field in (("course", "course_id"), ("university", "course__university_id")):
            if parameter in request.query_params:
                value = serializers.IntegerField(min_value=1, max_value=9223372036854775807).run_validation(request.query_params[parameter])
                sessions = sessions.filter(**{field: value})
        return Response(SessionDiscoverySerializer(sessions, many=True).data)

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
        sessions = tutor_session_history(request.user).annotate(
            confirmed_seats=Count("bookings", filter=Q(bookings__status="confirmed")),
        ).prefetch_related(
            Prefetch("bookings", queryset=Booking.objects.select_related("student", "session")),
        )
        return Response(SessionHistorySerializer(sessions, many=True, context={"request": request}).data)


class CancelSessionView(TutoringView):
    http_method_names = ["post"]

    def post(self, request, session_id):
        try:
            reason = request.data.get("reason") if isinstance(request.data, Mapping) else None
            session = cancel_tutoring_session(request.user, session_id, reason)
        except TutoringSession.DoesNotExist:
            raise NotFound("Session not found.") from None
        except DjangoValidationError as error:
            raise ValidationError({"detail": error.messages}) from None
        return Response(SessionOwnerSerializer(session).data)
