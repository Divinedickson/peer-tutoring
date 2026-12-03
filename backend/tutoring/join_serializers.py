from rest_framework import serializers
from .models import Booking


class JoinClickSerializer(serializers.ModelSerializer):
    tutor_join_clicked_at = serializers.DateTimeField(source="session.tutor_join_clicked_at", read_only=True)
    both_join_clicked = serializers.SerializerMethodField()

    def get_both_join_clicked(self, obj):
        return obj.student_join_clicked_at is not None and obj.session.tutor_join_clicked_at is not None

    class Meta:
        model = Booking
        fields = ("student_join_clicked_at", "tutor_join_clicked_at", "both_join_clicked")
        read_only_fields = fields
