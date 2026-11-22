from rest_framework import serializers


class MessageField(serializers.CharField):
    def to_internal_value(self, data):
        # CharField normally coerces numbers; the chat contract requires text.
        if not isinstance(data, str):
            self.fail("invalid")
        return super().to_internal_value(data)


class ChatSerializer(serializers.Serializer):
    message = MessageField(required=True, allow_blank=False, trim_whitespace=True)
