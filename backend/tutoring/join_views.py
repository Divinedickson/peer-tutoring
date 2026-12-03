from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from .joins import join_booking, join_tutor_session
from .models import Booking, TutoringSession
from .views import TutoringView


class JoinView(TutoringView):
    http_method_names = ["post"]

    def post(self, request, **kwargs):
        if request.data != {}:
            raise ValidationError("Submit an empty object. Join times are recorded by the server.")
        try:
            url, clicked_at = self.join(request.user, kwargs[self.lookup_url_kwarg])
        except (Booking.DoesNotExist, TutoringSession.DoesNotExist):
            raise NotFound("Session or booking not found.") from None
        except DjangoValidationError as error:
            raise ValidationError({"detail": error.messages}) from None
        return Response({"meeting_url": url, "join_clicked_at": clicked_at})


class JoinBookingView(JoinView):
    lookup_url_kwarg = "booking_id"
    join = staticmethod(join_booking)


class JoinSessionView(JoinView):
    lookup_url_kwarg = "session_id"
    join = staticmethod(join_tutor_session)
