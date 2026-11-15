from django.shortcuts import get_object_or_404
from django.db import transaction
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.authentication import VerifiedJWTAuthentication

from .models import University, UniversityEmailDomain, UniversityMembership
from .serializers import MembershipResponseSerializer, MembershipSubmissionSerializer
from .serializers import UniversityVerificationSerializer
from .serializers import UniversityDirectorySerializer
from .emails import send_membership_verification_email
from .throttles import UniversityVerificationThrottle
from .tokens import (
    INVALID_TOKEN_MESSAGE, InvalidUniversityVerificationToken,
    eligible_membership, validate_university_verification_token,
)


class UniversityDirectoryView(APIView):
    # Signup must work anonymously, even with an old/invalid Authorization header.
    authentication_classes = ()
    permission_classes = (AllowAny,)
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        universities = University.objects.filter(is_active=True).order_by("name", "pk").prefetch_related(
            Prefetch("email_domains", queryset=UniversityEmailDomain.objects.filter(is_active=True),
                     to_attr="approved_domains"),
        )
        # Return the complete public directory, not a first page of schools.
        response = Response(UniversityDirectorySerializer(universities, many=True).data)
        response["Cache-Control"] = "public, max-age=60"
        return response


class MembershipView(APIView):
    authentication_classes = (VerifiedJWTAuthentication,)
    permission_classes = (IsAuthenticated,)
    http_method_names = ["get", "post"]

    def get(self, request):
        membership = get_object_or_404(UniversityMembership, user=request.user)
        return Response(MembershipResponseSerializer(membership).data)

    def post(self, request):
        serializer = MembershipSubmissionSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        membership = serializer.save()
        return Response(MembershipResponseSerializer(membership).data, status=201)


class MembershipVerificationBase(APIView):
    authentication_classes = (VerifiedJWTAuthentication,)
    permission_classes = (IsAuthenticated,)
    http_method_names = ["post"]
    throttle_classes = (UniversityVerificationThrottle,)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


class SendMembershipVerificationView(MembershipVerificationBase):
    throttle_scope = "university_verification_send"

    def post(self, request):
        membership = UniversityMembership.objects.filter(user=request.user).first()
        if not eligible_membership(membership, request.user):
            return Response({"detail": "No eligible unverified membership is available."}, status=400)
        try:
            # Do not log backend exception details or echo message/token contents.
            send_membership_verification_email(membership)
        except Exception:
            return Response({"detail": "Unable to send verification email. Please try again later."}, status=503)
        return Response({"detail": "University verification email sent."})


class VerifyMembershipEmailView(MembershipVerificationBase):
    throttle_scope = "university_verification_verify"

    def post(self, request):
        serializer = UniversityVerificationSerializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
            with transaction.atomic():
                membership = validate_university_verification_token(
                    serializer.validated_data["token"], request.user, lock=True,
                )
                now = timezone.now()
                updated = UniversityMembership.objects.filter(
                    pk=membership.pk, user=request.user, email_verified=False,
                ).update(email_verified=True, verified_at=now, updated_at=now)
                if not updated:
                    raise InvalidUniversityVerificationToken()
        except (InvalidUniversityVerificationToken, ValidationError):
            return Response({"detail": INVALID_TOKEN_MESSAGE}, status=400)
        return Response({"detail": "University email verified successfully."})
