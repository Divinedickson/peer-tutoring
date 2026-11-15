from django.conf import settings
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import JSONParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from .jwt_views import PublicAuthenticationView
from .student_serializers import StudentResendSerializer, StudentTokenSerializer
from .student_signup import INVALID, register_student, resend_student, verify_student


class StudentSignupThrottle(ScopedRateThrottle):
    def get_rate(self):
        return {"student_register": "10/hour", "student_verify": "30/hour", "student_resend": "10/hour"}[self.scope]


class PublicStudentView(PublicAuthenticationView):
    http_method_names = ["post"]
    parser_classes = (JSONParser,)
    throttle_classes = (StudentSignupThrottle,)

    def initial(self, request, *args, **kwargs):
        # No cookie authentication or session creation. JSON-only prevents form
        # POSTs; reject foreign browser origins without changing auth endpoints.
        origin = request.headers.get("Origin")
        allowed = {settings.FRONTEND_ORIGIN.rstrip("/"), f"{request.scheme}://{request.get_host()}"}
        if origin is not None and origin not in allowed:
            raise PermissionDenied("Origin not allowed.")
        super().initial(request, *args, **kwargs)


class StudentRegisterView(PublicStudentView):
    throttle_scope = "student_register"

    def post(self, request):
        return Response(register_student(request.data, request.headers.get("Idempotency-Key")), status=201)


class VerifyStudentEmailView(PublicStudentView):
    throttle_scope = "student_verify"

    def post(self, request):
        serializer = StudentTokenSerializer(data=request.data)
        if not serializer.is_valid():
            raise ValidationError({"token": INVALID})
        return Response(verify_student(serializer.validated_data["token"]))


class StudentResendView(PublicStudentView):
    throttle_scope = "student_resend"

    def post(self, request):
        serializer = StudentResendSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resend_student(serializer.validated_data["email"])
        return Response({"detail": "If this address belongs to an eligible unverified student account, a verification link will be sent."})
