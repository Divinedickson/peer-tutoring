from django.db.models import Q
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.authentication import VerifiedJWTAuthentication
from universities.eligibility import require_university_eligibility
from .models import Course, TutorCourseApproval
from .serializers import CourseSerializer, ApplicationResponseSerializer, ApplicationSubmissionSerializer


class UniversityEligible(BasePermission):
    message = "Check your student school details and verify your school email before continuing."

    def has_permission(self, request, view):
        try:
            require_university_eligibility(request.user)
        except DjangoValidationError:
            return False
        return True


class TutoringView(APIView):
    authentication_classes = (VerifiedJWTAuthentication,)
    permission_classes = (IsAuthenticated,)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


class CourseListView(TutoringView):
    http_method_names = ["get"]

    def get(self, request):
        courses = Course.objects.filter(Q(university__isnull=True) | Q(university__is_active=True), is_active=True).select_related("university")
        if "university" in request.query_params:
            university_id = serializers.IntegerField(min_value=1, max_value=9223372036854775807).run_validation(
                request.query_params["university"])
            courses = courses.filter(Q(university_id=university_id) | Q(university__isnull=True))
        return Response(CourseSerializer(courses, many=True).data)


class ApplicationView(TutoringView):
    permission_classes = (IsAuthenticated, UniversityEligible)
    http_method_names = ["get", "post"]

    def get(self, request):
        applications = TutorCourseApproval.objects.filter(user=request.user)
        return Response(ApplicationResponseSerializer(applications, many=True).data)

    def post(self, request):
        serializer = ApplicationSubmissionSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        application = serializer.save()
        return Response(ApplicationResponseSerializer(application).data, status=201)
