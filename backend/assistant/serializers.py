from rest_framework import serializers
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


class CourseIdField(serializers.IntegerField):
    def to_internal_value(self, data):
        if type(data) is not int:
            self.fail("invalid")
        return super().to_internal_value(data)


class SearchContextSerializer(serializers.Serializer):
    candidate_course_ids = serializers.ListField(child=CourseIdField(min_value=1, max_value=9223372036854775807), max_length=10, default=list)
    timezone = serializers.CharField(max_length=100, default="UTC")
    date = serializers.DateField(required=False, allow_null=True)
    awaiting_course_name = serializers.BooleanField(default=False)
    unknown_course = serializers.CharField(max_length=100, required=False)

    def validate_date(self, value):
        if value is not None and value.year == 9999:
            raise serializers.ValidationError("Choose an earlier date.")
        return value

    def validate_timezone(self, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise serializers.ValidationError("Choose a valid time zone.") from None
        return value

    def validate_candidate_course_ids(self, value):
        if len(value) != len(set(value)):
            raise serializers.ValidationError("Course selections must be unique.")
        return value


class MessageField(serializers.CharField):
    def to_internal_value(self, data):
        # CharField normally coerces numbers; the chat contract requires text.
        if not isinstance(data, str):
            self.fail("invalid")
        return super().to_internal_value(data)


class ChatSerializer(serializers.Serializer):
    message = MessageField(required=True, allow_blank=False, trim_whitespace=True, max_length=2000)
    context = SearchContextSerializer(required=False)
