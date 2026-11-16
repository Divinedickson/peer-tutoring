from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Exists, OuterRef
from rest_framework.response import Response
from rest_framework.exceptions import NotFound, ValidationError

from universities.eligibility import require_university_eligibility
from .booking_serializers import BookingHistorySerializer, BookingSubmissionSerializer
from .bookings import cancel_booking
from .models import Booking
from .sessions import valid_tutor_sessions
from .views import TutoringView
from .attendance import confirm_attendance
from .attendance_serializers import AttendanceSerializer
from .ratings import submit_rating
from .rating_serializers import RatingSubmissionSerializer


def booking_history(user):
    return Booking.objects.filter(student=user).select_related(
        "session__course", "session__tutor",
    ).annotate(
        tutor_access=Exists(valid_tutor_sessions().filter(pk=OuterRef("session_id"))),
        session_already_rated=Exists(Booking.objects.filter(
            student_id=OuterRef("student_id"), session_id=OuterRef("session_id"), rating__isnull=False,
        )),
    )


def response_context(request):
    try:
        require_university_eligibility(request.user)
        eligible = True
    except DjangoValidationError:
        eligible = False
    return {"request": request, "student_eligible": eligible}


class BookingView(TutoringView):
    http_method_names = ["post"]

    def post(self, request):
        serializer = BookingSubmissionSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        booking = serializer.save()
        result = booking_history(request.user).get(pk=booking.pk)
        return Response(BookingHistorySerializer(result, context=response_context(request)).data, status=201)


class MyBookingView(TutoringView):
    http_method_names = ["get"]

    def get(self, request):
        return Response(BookingHistorySerializer(
            booking_history(request.user), many=True, context=response_context(request),
        ).data)


class CancelBookingView(TutoringView):
    http_method_names = ["post"]

    def post(self, request, booking_id):
        try:
            booking = cancel_booking(request.user, booking_id)
        except Booking.DoesNotExist:
            raise NotFound("Booking not found.") from None
        except DjangoValidationError:
            raise ValidationError({"detail": "Unable to cancel the booking. Please try again."}) from None
        result = booking_history(request.user).get(pk=booking.pk)
        # Cancelled records never grant meeting access. No eligibility check is
        # needed to serialize the owner's cancellation result.
        return Response(BookingHistorySerializer(result, context={"student_eligible": False}).data)


class ConfirmAttendanceView(TutoringView):
    http_method_names = ["post"]

    def post(self, request, booking_id):
        if request.data != {}:
            raise ValidationError({"detail": "Submit an empty object; your confirmation side and time are set by the server."})
        try:
            booking = confirm_attendance(request.user, booking_id)
        except Booking.DoesNotExist:
            raise NotFound("Booking not found.") from None
        except DjangoValidationError as error:
            raise ValidationError({"detail": error.messages}) from None
        return Response(AttendanceSerializer(booking, context={"request": request}).data)


class RateBookingView(TutoringView):
    http_method_names = ["post"]

    def post(self, request, booking_id):
        serializer = RatingSubmissionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            booking = submit_rating(request.user, booking_id, serializer.validated_data["rating"])
        except Booking.DoesNotExist:
            raise NotFound("Booking not found.") from None
        except DjangoValidationError as error:
            raise ValidationError({"detail": error.messages}) from None
        result = booking_history(request.user).get(pk=booking.pk)
        return Response(BookingHistorySerializer(result, context=response_context(request)).data)
