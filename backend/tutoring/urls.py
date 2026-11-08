from django.urls import path

from .views import ApplicationView, CourseListView
from .session_views import SessionView, MySessionView

app_name = "tutoring"
urlpatterns = [
    path("sessions/", SessionView.as_view(), name="sessions"),
    path("sessions/mine/", MySessionView.as_view(), name="sessions-mine"),
    path("courses/", CourseListView.as_view(), name="courses"),
    path("applications/", ApplicationView.as_view(), name="applications"),
]
