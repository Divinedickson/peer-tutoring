from rest_framework import generics, serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .serializers import VerifyEmailSerializer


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
