from collections.abc import Mapping
from datetime import datetime

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers

from .models import Course, TutoringSession
from .sessions import create_tutoring_session, valid_tutor_sessions
from .attendance_serializers import TutorAttendeeSerializer
from .validators import validate_google_meet_url, validate_session_times


class AwareDateTimeField(serializers.DateTimeField):
    def to_internal_value(self, data):
        try:
            parsed = data if isinstance(data, datetime) else parse_datetime(data) if isinstance(data, str) else None
        except ValueError:
            parsed = None
        if parsed is not None and timezone.is_naive(parsed):
            raise serializers.ValidationError("Include a timezone offset or Z.")
        return super().to_internal_value(data)


class SessionSubmissionSerializer(serializers.Serializer):
    course = serializers.PrimaryKeyRelatedField(queryset=Course.objects.all())
    session_type = serializers.ChoiceField(choices=TutoringSession.Type.choices, required=False,
                                         default=TutoringSession.Type.ONE_ON_ONE)
    topic = serializers.CharField(max_length=255, allow_blank=False)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    start_at = AwareDateTimeField()
    end_at = AwareDateTimeField()
    meeting_url = serializers.URLField(max_length=2048, validators=[validate_google_meet_url])

    def to_internal_value(self, data):
        if isinstance(data, Mapping) and set(data) - set(self.fields):
            raise serializers.ValidationError({"non_field_errors": ["Submit only the supported session fields."]})
        return super().to_internal_value(data)

    def validate(self, attrs):
        try:
            validate_session_times(attrs["start_at"], attrs["end_at"])
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from None
        return attrs

    def create(self, validated_data):
        try:
            return create_tutoring_session(self.context["request"].user, **validated_data)
        except DjangoValidationError as error:
            # Field checks above provide actionable errors. Unexpected model
            # validation (including named constraints from full_clean) is private.
            if hasattr(error, "message_dict"):
                raise serializers.ValidationError({"non_field_errors": [
                    "Check the session details and try again.",
                ]}) from None
            raise serializers.ValidationError({"non_field_errors": error.messages}) from None
        except Course.DoesNotExist:
            raise serializers.ValidationError({"course": "Select an existing active course."}) from None


class SessionBrowseSerializer(serializers.ModelSerializer):
    capacity = serializers.IntegerField(read_only=True)
    tutor_name = serializers.SerializerMethodField()
    course_code = serializers.CharField(source="course.code", read_only=True)
    course_title = serializers.CharField(source="course.title", read_only=True)
    university = serializers.IntegerField(source="course.university_id", read_only=True, allow_null=True)
    university_name = serializers.CharField(source="course.university.name", read_only=True, default=None, allow_null=True)

    def get_tutor_name(self, obj):
        return obj.tutor.get_full_name().strip() or "Tutor"

    class Meta:
        model = TutoringSession
        fields = ("id", "tutor", "tutor_name", "course", "course_code", "course_title",
                  "university", "university_name", "topic", "description", "start_at", "end_at", "status",
                  "session_type", "capacity")
        read_only_fields = fields


class SessionDiscoverySerializer(SessionBrowseSerializer):
    confirmed_seats = serializers.IntegerField(read_only=True)
    tutor_rating_average = serializers.FloatField(read_only=True, allow_null=True)
    tutor_rating_count = serializers.IntegerField(read_only=True)

    class Meta(SessionBrowseSerializer.Meta):
        fields = SessionBrowseSerializer.Meta.fields + ("tutor_rating_average", "tutor_rating_count", "confirmed_seats")
        read_only_fields = fields


class SessionOwnerSerializer(SessionBrowseSerializer):
    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get("request")
        in_window = (instance.status == "scheduled" and getattr(instance, "history_status", "scheduled") == "scheduled"
                     and instance.start_at <= timezone.now() < instance.end_at)
        allowed = bool(request and request.user.pk == instance.tutor_id and in_window)
        if allowed:
            # History annotates this in one query, avoiding per-session lookups.
            allowed = getattr(instance, "tutor_access", None)
            if allowed is None:
                allowed = valid_tutor_sessions().filter(pk=instance.pk).exists()
        if not allowed:
            data.pop("meeting_url", None)
        return data

    class Meta(SessionBrowseSerializer.Meta):
        fields = SessionBrowseSerializer.Meta.fields + ("meeting_url", "created_at", "updated_at", "cancellation_reason", "cancelled_at")
        read_only_fields = fields


class SessionHistorySerializer(SessionOwnerSerializer):
    confirmed_seats = serializers.IntegerField(read_only=True)
    # Only the owner's history uses the derived label. Creation/cancellation
    # responses retain their stored status and existing response fields.
    status = serializers.CharField(source="history_status", read_only=True)
    bookings = TutorAttendeeSerializer(many=True, read_only=True)

    class Meta(SessionOwnerSerializer.Meta):
        fields = SessionOwnerSerializer.Meta.fields + ("bookings", "confirmed_seats")
        read_only_fields = fields
