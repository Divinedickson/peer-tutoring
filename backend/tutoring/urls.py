from django.urls import path

from .views import ApplicationView, CourseListView
from .session_views import SessionView, MySessionView, CancelSessionView
from .booking_views import BookingView, MyBookingView, CancelBookingView, ConfirmAttendanceView, RateBookingView
from .join_views import JoinBookingView, JoinSessionView

app_name = "tutoring"
urlpatterns = [
    path("bookings/<int:booking_id>/join/", JoinBookingView.as_view(), name="booking-join"),
    path("sessions/<int:session_id>/join/", JoinSessionView.as_view(), name="session-join"),
    path("bookings/", BookingView.as_view(), name="bookings"),
    path("bookings/mine/", MyBookingView.as_view(), name="bookings-mine"),
    path("bookings/<int:booking_id>/cancel/", CancelBookingView.as_view(), name="booking-cancel"),
    path("bookings/<int:booking_id>/confirm-attendance/", ConfirmAttendanceView.as_view(), name="booking-confirm-attendance"),
    path("bookings/<int:booking_id>/rating/", RateBookingView.as_view(), name="booking-rating"),
    path("sessions/", SessionView.as_view(), name="sessions"),
    path("sessions/mine/", MySessionView.as_view(), name="sessions-mine"),
    path("sessions/<int:session_id>/cancel/", CancelSessionView.as_view(), name="session-cancel"),
    path("courses/", CourseListView.as_view(), name="courses"),
    path("applications/", ApplicationView.as_view(), name="applications"),
]
