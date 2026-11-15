from collections.abc import Mapping

from django.contrib.auth import get_user_model, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from universities.models import UniversityMembership
from universities.serializers import RequiredConfirmationField

User = get_user_model()


class StudentRegistrationSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=1024)
    password_confirm = serializers.CharField(write_only=True, trim_whitespace=False, max_length=1024)
    university = serializers.IntegerField(min_value=1, max_value=9223372036854775807)
    current_student_confirmed = RequiredConfirmationField()
    age_18_or_older_confirmed = RequiredConfirmationField()
    student_year = serializers.ChoiceField(choices=UniversityMembership.StudentYear.choices, required=False, default="", allow_blank=True)

    def to_internal_value(self, data):
        if not isinstance(data, Mapping) or set(data) - set(self.fields):
            raise serializers.ValidationError({"non_field_errors": ["Submit only the supported student registration fields."]})
        return super().to_internal_value(data)

    def validate(self, attrs):
        attrs["email"] = User.objects.normalize_email(attrs["email"])
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError({"password_confirm": "Passwords must match."})
        candidate = User(email=attrs["email"], first_name=attrs["first_name"], last_name=attrs["last_name"])
        try:
            password_validation.validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as error:
            raise serializers.ValidationError({"password": error.messages}) from None
        return attrs


class StudentTokenSerializer(serializers.Serializer):
    token = serializers.CharField(allow_blank=False, trim_whitespace=False, max_length=4096)


class StudentResendSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
