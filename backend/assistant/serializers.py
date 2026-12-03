from rest_framework import serializers
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


class CourseIdField(serializers.IntegerField):
    def to_internal_value(self, data):
        if type(data) is not int:
            self.fail("invalid")
        return super().to_internal_value(data)


class SearchContextSerializer(serializers.Serializer):
    guidance_topic = serializers.ChoiceField(choices=("booking", "meeting", "attendance", "tutor_application"), required=False)
    candidate_course_ids = serializers.ListField(child=CourseIdField(min_value=1, max_value=9223372036854775807), max_length=10, default=list)
    displayed_session_ids = serializers.ListField(child=CourseIdField(min_value=1, max_value=9223372036854775807), max_length=3, default=list)
    awaiting_session_reference = serializers.BooleanField(default=False)
    timezone = serializers.CharField(max_length=100, default="UTC")
    date = serializers.DateField(required=False, allow_null=True)
    awaiting_course_name = serializers.BooleanField(default=False)
    unknown_course = serializers.CharField(max_length=100, required=False)
    last_question = serializers.CharField(max_length=400, required=False)
    search_active = serializers.BooleanField(required=False)
    broad_search = serializers.BooleanField(default=False)
    time_from = serializers.RegexField(r"^(?:[01]\d|2[0-3]):[0-5]\d$", required=False)
    time_until = serializers.RegexField(r"^(?:[01]\d|2[0-3]):[0-5]\d$", required=False)

    def validate(self, data):
        lower, upper = data.get("time_from"), data.get("time_until")
        if (lower or upper) and not data.get("date"):
            raise serializers.ValidationError("A time preference needs a date.")
        if lower and upper and lower >= upper:
            raise serializers.ValidationError("Choose an end time after the start time.")
        return data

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

    def validate_displayed_session_ids(self, value):
        if len(value) != len(set(value)):
            raise serializers.ValidationError("Session references must be unique.")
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
