from collections.abc import Mapping

from rest_framework import serializers


class RatingSubmissionSerializer(serializers.Serializer):
    rating = serializers.IntegerField(min_value=1, max_value=5)

    def to_internal_value(self, data):
        if not isinstance(data, Mapping) or set(data) != {"rating"}:
            raise serializers.ValidationError({"detail": "Submit only rating."})
        if type(data["rating"]) is not int:
            raise serializers.ValidationError({"rating": "Choose a whole-number star rating from 1 to 5."})
        return super().to_internal_value(data)
