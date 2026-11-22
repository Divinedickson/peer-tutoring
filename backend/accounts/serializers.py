from django.contrib.auth import get_user_model
from rest_framework import serializers

from .tokens import InvalidEmailVerificationToken, validate_email_verification_token

User = get_user_model()


class VerifyEmailSerializer(serializers.Serializer):
    token = serializers.CharField(write_only=True, allow_blank=False, trim_whitespace=False)

    def validate(self, attrs):
        try:
            attrs["user"] = validate_email_verification_token(attrs["token"])
        except InvalidEmailVerificationToken:
            raise serializers.ValidationError(
                {"token": "Invalid or expired email verification token."}
            ) from None
        return attrs


class RegisterResponseSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("id", "email", "first_name", "last_name", "email_verified")
        read_only_fields = fields
