from django.urls import path

from .views import ApplicationView, CourseListView

app_name = "tutoring"
urlpatterns = [
    path("courses/", CourseListView.as_view(), name="courses"),
    path("applications/", ApplicationView.as_view(), name="applications"),
]
