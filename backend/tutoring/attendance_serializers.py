from django.utils import timezone
from rest_framework import serializers

from .models import Booking
from .join_serializers import JoinClickSerializer
from .attendance import attendance_window_open


class AttendanceSerializer(serializers.ModelSerializer):
    attendance_confirmed = serializers.BooleanField(read_only=True)
    can_confirm_attendance = serializers.SerializerMethodField()

    def get_can_confirm_attendance(self, obj):
        request = self.context.get("request")
        if request is None or obj.status != "confirmed" or obj.session.status == "cancelled" or not attendance_window_open(obj, timezone.now()):
            return False
        if request.user.pk == obj.student_id:
            return obj.student_attendance_confirmed_at is None
        if request.user.pk == obj.session.tutor_id:
            return obj.tutor_attendance_confirmed_at is None
        return False

    class Meta:
        model = Booking
        fields = ("id", "student_attendance_confirmed_at", "tutor_attendance_confirmed_at",
                  "attendance_confirmed", "can_confirm_attendance")
        read_only_fields = fields


class TutorAttendeeSerializer(AttendanceSerializer, JoinClickSerializer):
    student_name = serializers.SerializerMethodField()

    def get_student_name(self, obj):
        return obj.student.get_full_name().strip() or "Student"

    class Meta(AttendanceSerializer.Meta):
        fields = AttendanceSerializer.Meta.fields + ("student_name", "status") + JoinClickSerializer.Meta.fields
        read_only_fields = fields
