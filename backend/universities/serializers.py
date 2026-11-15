from collections.abc import Mapping

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers

from .models import University, UniversityMembership


class UniversityDirectorySerializer(serializers.ModelSerializer):
    email_domains = serializers.SlugRelatedField(
        source="approved_domains", many=True, read_only=True, slug_field="domain",
    )

    class Meta:
        model = University
        fields = ("id", "name", "is_active", "email_domains")
        read_only_fields = fields


class UniversityVerificationSerializer(serializers.Serializer):
    token = serializers.CharField(write_only=True, allow_blank=False, trim_whitespace=False)


class RequiredConfirmationField(serializers.BooleanField):
    def to_internal_value(self, data):
        if data is not True:
            raise serializers.ValidationError("Explicit confirmation with true is required.")
        return True


class MembershipSubmissionSerializer(serializers.Serializer):
    university = serializers.PrimaryKeyRelatedField(queryset=University.objects.all())
    university_email = serializers.EmailField(max_length=254)
    current_student_confirmed = RequiredConfirmationField(required=True)
    age_18_or_older_confirmed = RequiredConfirmationField(required=True)

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unknown = set(data) - set(self.fields)
            if unknown:
                raise serializers.ValidationError({
                    "non_field_errors": ["Submit only the four supported membership fields."],
                })
        return super().to_internal_value(data)

    def create(self, validated_data):
        user = self.context["request"].user
        if UniversityMembership.objects.filter(user=user).exists():
            raise serializers.ValidationError({"non_field_errors": ["You already have a membership."]})
        membership = UniversityMembership(
            user=user, **validated_data,
            eligibility_confirmed_at=timezone.now(),
            email_verified=False, verified_at=None,
        )
        try:
            # full_clean normalizes email and checks exact active-domain approval,
            # relationships, one-to-one uniqueness, and the LOWER email constraint.
            membership.full_clean()
        except DjangoValidationError:
            raise serializers.ValidationError({"non_field_errors": [
                "Use a unique university email at an approved active domain of the selected active university.",
            ]}) from None
        try:
            # Catch outside the inner savepoint so callers can still query after
            # a concurrent insert violates either database uniqueness constraint.
            with transaction.atomic():
                membership.save()
        except IntegrityError:
            raise serializers.ValidationError({"non_field_errors": [
                "A membership or university email already exists, or the selected university is unavailable.",
            ]}) from None
        return membership


class MembershipResponseSerializer(serializers.ModelSerializer):
    class Meta:
        model = UniversityMembership
        fields = (
            "id", "university", "university_email", "email_verified", "verified_at", "student_year",
            "current_student_confirmed", "age_18_or_older_confirmed",
            "eligibility_confirmed_at", "created_at", "updated_at",
        )
        read_only_fields = fields
