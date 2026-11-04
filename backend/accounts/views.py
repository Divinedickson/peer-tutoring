from django.db import transaction
from rest_framework import generics, serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .serializers import RegisterResponseSerializer, RegisterSerializer, VerifyEmailSerializer
from .emails import safely_send_registration_verification_email


class RegisterView(generics.CreateAPIView):
    # Keep these public flows independent of access JWT validity.
    authentication_classes = ()
    serializer_class = RegisterSerializer
    permission_classes = (AllowAny,)

    def perform_create(self, serializer):
        user = serializer.save()
        transaction.on_commit(lambda: safely_send_registration_verification_email(user))

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        response_serializer = RegisterResponseSerializer(
            serializer.instance, context=self.get_serializer_context()
        )
        return Response(response_serializer.data, status=status.HTTP_201_CREATED)


class VerifyEmailView(generics.GenericAPIView):
    authentication_classes = ()
    serializer_class = VerifyEmailSerializer
    permission_classes = (AllowAny,)

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        # Recheck eligibility in the update so concurrent reuse cannot succeed.
        updated = type(user).objects.filter(
            pk=user.pk, email=user.email, is_active=True, email_verified=False
        ).update(email_verified=True)
        if not updated:
            raise serializers.ValidationError(
                {"token": "Invalid or expired email verification token."}
            )
        return Response({"detail": "Email verified successfully."}, status=status.HTTP_200_OK)
