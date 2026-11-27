from collections.abc import Mapping

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers

from universities.eligibility import require_university_eligibility
from .models import Course, TutorCourseApproval


class CourseSerializer(serializers.ModelSerializer):
    university_name = serializers.CharField(source="university.name", read_only=True, default=None, allow_null=True)

    class Meta:
        model = Course
        fields = ("id", "university", "university_name", "code", "title")
        read_only_fields = fields


class ApplicationSubmissionSerializer(serializers.Serializer):
    course = serializers.PrimaryKeyRelatedField(queryset=Course.objects.all())
    grade = serializers.ChoiceField(choices=TutorCourseApproval.Grade.choices)
    supporting_explanation = serializers.CharField(allow_blank=False)

    def to_internal_value(self, data):
        if isinstance(data, Mapping) and set(data) - set(self.fields):
            raise serializers.ValidationError({"non_field_errors": ["Submit only course, grade, and supporting_explanation."]})
        return super().to_internal_value(data)

    def create(self, validated_data):
        user = self.context["request"].user
        try:
            with transaction.atomic():
                course = Course.objects.select_for_update().get(pk=validated_data["course"].pk)
                if not course.is_active:
                    raise serializers.ValidationError({"course": "Select an active course."})
                require_university_eligibility(user, university_id=course.university_id, lock=True)
                application = TutorCourseApproval(
                    user=user, course=course, grade=validated_data["grade"],
                    supporting_explanation=validated_data["supporting_explanation"],
                    status=TutorCourseApproval.Status.PENDING,
                )
                application.full_clean()
                try:
                    with transaction.atomic():
                        application.save()
                except IntegrityError:
                    raise serializers.ValidationError({"non_field_errors": ["An application for this course already exists."]}) from None
                return application
        except (DjangoValidationError, Course.DoesNotExist):
            raise serializers.ValidationError({"non_field_errors": [
                "Check current university eligibility, course university, and whether you already applied.",
            ]}) from None


class ApplicationResponseSerializer(serializers.ModelSerializer):
    class Meta:
        model = TutorCourseApproval
        fields = ("id", "course", "grade", "supporting_explanation", "status",
                  "submitted_at", "reviewed_at", "review_note")
        read_only_fields = fields
