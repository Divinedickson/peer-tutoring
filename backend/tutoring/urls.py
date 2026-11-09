from django.urls import path

from .views import ApplicationView, CourseListView
from .session_views import SessionView, MySessionView
from .booking_views import BookingView, MyBookingView, CancelBookingView

app_name = "tutoring"
urlpatterns = [
    path("bookings/", BookingView.as_view(), name="bookings"),
    path("bookings/mine/", MyBookingView.as_view(), name="bookings-mine"),
    path("bookings/<int:booking_id>/cancel/", CancelBookingView.as_view(), name="booking-cancel"),
    path("sessions/", SessionView.as_view(), name="sessions"),
    path("sessions/mine/", MySessionView.as_view(), name="sessions-mine"),
    path("courses/", CourseListView.as_view(), name="courses"),
    path("applications/", ApplicationView.as_view(), name="applications"),
]
