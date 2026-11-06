from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.authentication import VerifiedJWTAuthentication

from .models import UniversityMembership
from .serializers import MembershipResponseSerializer, MembershipSubmissionSerializer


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
