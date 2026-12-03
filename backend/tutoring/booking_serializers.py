from collections.abc import Mapping

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework import serializers

from .bookings import create_booking
from .attendance_serializers import AttendanceSerializer
from .join_serializers import JoinClickSerializer
from .models import Booking, Course, TutoringSession
from .ratings import rating_eligible


class BookingSubmissionSerializer(serializers.Serializer):
    session = serializers.IntegerField(min_value=1, max_value=9223372036854775807)

    def to_internal_value(self, data):
        if isinstance(data, Mapping) and set(data) != {"session"}:
            raise serializers.ValidationError({"non_field_errors": ["Submit only session."]})
        return super().to_internal_value(data)

    def create(self, validated_data):
        try:
            return create_booking(self.context["request"].user, validated_data["session"])
        except DjangoValidationError as error:
            # Do not expose SQL/constraint details from a model constraint check.
            raise serializers.ValidationError({"non_field_errors": [
                "Booking unavailable. Check eligibility, availability, and your commitments.",
            ]}) from None
        except (TutoringSession.DoesNotExist, Course.DoesNotExist):
            raise serializers.ValidationError({"session": "Select an available session."}) from None


class BookingHistorySerializer(AttendanceSerializer, JoinClickSerializer):
    can_rate = serializers.SerializerMethodField()

    def get_can_rate(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.pk == obj.student_id
                    and not obj.session_already_rated and rating_eligible(obj, timezone.now()))

    session_status = serializers.CharField(source="session.status", read_only=True)
    session_type = serializers.CharField(source="session.session_type", read_only=True)
    capacity = serializers.IntegerField(source="session.capacity", read_only=True)
    course = serializers.IntegerField(source="session.course_id", read_only=True)
    course_code = serializers.CharField(source="session.course.code", read_only=True)
    course_title = serializers.CharField(source="session.course.title", read_only=True)
    tutor = serializers.IntegerField(source="session.tutor_id", read_only=True)
    tutor_name = serializers.SerializerMethodField()
    topic = serializers.CharField(source="session.topic", read_only=True)
    start_at = serializers.DateTimeField(source="session.start_at", read_only=True)
    end_at = serializers.DateTimeField(source="session.end_at", read_only=True)
    meeting_url = serializers.CharField(source="session.meeting_url", read_only=True)

    def get_tutor_name(self, obj):
        return obj.session.tutor.get_full_name().strip() or "Tutor"

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if (instance.status != "confirmed" or not self.context.get("student_eligible")
                or not instance.tutor_access or instance.session.status != "scheduled"
                or not instance.session.start_at <= timezone.now() < instance.session.end_at):
            data.pop("meeting_url", None)
        return data

    class Meta:
        model = Booking
        fields = ("id", "session", "status", "session_status", "course", "course_code", "course_title",
                  "tutor", "tutor_name", "topic", "start_at", "end_at", "created_at", "updated_at", "cancelled_at", "meeting_url",
                  "session_type", "capacity", "rating", "rated_at", "can_rate") + AttendanceSerializer.Meta.fields[1:] + JoinClickSerializer.Meta.fields
        read_only_fields = fields
