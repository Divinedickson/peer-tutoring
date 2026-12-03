from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.functions import Trim, Upper
from django.utils import timezone
from datetime import datetime

from .validators import validate_google_meet_url, validate_session_times

from universities.eligibility import require_university_eligibility


class Course(models.Model):
    university = models.ForeignKey("universities.University", on_delete=models.PROTECT, related_name="courses", null=True, blank=True, help_text="Leave blank for a shared course available across universities.")
    code = models.CharField(max_length=50)
    title = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("university__name", "code")
        constraints = [
            models.UniqueConstraint(models.F("university"), Upper(Trim("code")),
                                    name="unique_course_code_per_university"),
            models.UniqueConstraint(Upper(Trim("code")), condition=models.Q(university__isnull=True),
                                    name="unique_shared_course_code"),
        ]

    def clean_fields(self, exclude=None):
        self.code = (self.code or "").strip().upper()
        super().clean_fields(exclude=exclude)

    def save(self, *args, **kwargs):
        self.code = (self.code or "").strip().upper()
        return super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.code}: {self.title}"


class TutorCourseApproval(models.Model):
    class Grade(models.TextChoices):
        B_PLUS = "B+", "B+"
        A_MINUS = "A-", "A-"
        A = "A", "A"
        A_PLUS = "A+", "A+"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tutor_applications")
    course = models.ForeignKey(Course, on_delete=models.PROTECT, related_name="tutor_applications")
    grade = models.CharField(max_length=2, choices=Grade.choices)
    supporting_explanation = models.TextField(help_text="Self-reported explanation, not independently verified proof.")
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PENDING)
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                    null=True, blank=True, related_name="reviewed_tutor_applications")
    review_note = models.TextField(blank=True)

    class Meta:
        ordering = ("-submitted_at", "-pk")
        constraints = [
            models.UniqueConstraint(fields=("user", "course"), name="unique_tutor_application_user_course"),
            models.CheckConstraint(condition=models.Q(grade__in=("B+", "A-", "A", "A+")),
                                   name="valid_tutor_application_grade"),
            models.CheckConstraint(condition=models.Q(status__in=("pending", "approved", "rejected")),
                                   name="valid_tutor_application_status"),
        ]

    def clean(self):
        super().clean()
        self.supporting_explanation = (self.supporting_explanation or "").strip()
        if not self.supporting_explanation:
            raise ValidationError({"supporting_explanation": "A supporting explanation is required."})
        if self.status == self.Status.APPROVED and self.user_id and self.course_id:
            course = Course.objects.get(pk=self.course_id)
            if not course.is_active:
                raise ValidationError("An inactive course cannot be approved.")
            require_university_eligibility(self.user, university_id=course.university_id)

    def __str__(self):
        return f"Application {self.pk} for {self.course} ({self.status})"


class TutoringSession(models.Model):
    class Type(models.TextChoices):
        ONE_ON_ONE = "one_on_one", "One-on-one"
        GROUP = "group", "Group"

    class Status(models.TextChoices):
        SCHEDULED = "scheduled", "Scheduled"
        CANCELLED = "cancelled", "Cancelled"

    tutor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tutor_sessions")
    course = models.ForeignKey(Course, on_delete=models.PROTECT, related_name="sessions")
    topic = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    session_type = models.CharField(max_length=10, choices=Type.choices, default=Type.ONE_ON_ONE)
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    meeting_url = models.URLField(max_length=2048, validators=[validate_google_meet_url])
    tutor_join_clicked_at = models.DateTimeField(null=True, blank=True, editable=False)
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.SCHEDULED)
    cancellation_reason = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("start_at", "pk")
        constraints = [
            models.CheckConstraint(condition=models.Q(session_type__in=("one_on_one", "group")), name="valid_tutoring_session_type"),
            models.CheckConstraint(condition=models.Q(status__in=("scheduled", "cancelled")), name="valid_tutoring_session_status"),
            models.CheckConstraint(condition=models.Q(end_at__gt=models.F("start_at")), name="session_end_after_start"),
        ]
        indexes = [
            models.Index(fields=("tutor", "status", "start_at"), name="session_tutor_schedule_idx"),
            models.Index(fields=("status", "start_at"), name="session_browse_idx"),
        ]

    @property
    def capacity(self):
        # Capacity is fixed by type, never an independently editable value.
        return 4 if self.session_type == self.Type.GROUP else 1

    def clean(self):
        super().clean()
        self.topic = (self.topic or "").strip()
        if not self.topic:
            raise ValidationError({"topic": "A topic is required."})
        times = (self.start_at, self.end_at)
        if all(isinstance(value, datetime) for value in times):
            if any(timezone.is_naive(value) for value in times):
                raise ValidationError("Session times must include timezone information.")
            validate_session_times(self.start_at, self.end_at)

    def __str__(self):
        # Do not expose a private meeting URL or the user's email in labels.
        return f"Session {self.pk}: {self.topic}"


class Booking(models.Model):
    class Status(models.TextChoices):
        CONFIRMED = "confirmed", "Confirmed"
        CANCELLED = "cancelled", "Cancelled"

    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="student_bookings")
    session = models.ForeignKey(TutoringSession, on_delete=models.PROTECT, related_name="bookings")
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.CONFIRMED)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    student_attendance_confirmed_at = models.DateTimeField(null=True, blank=True)
    student_join_clicked_at = models.DateTimeField(null=True, blank=True, editable=False)
    tutor_attendance_confirmed_at = models.DateTimeField(null=True, blank=True)
    rating = models.PositiveSmallIntegerField(null=True, blank=True)
    rated_at = models.DateTimeField(null=True, blank=True)

    @property
    def attendance_confirmed(self):
        return self.student_attendance_confirmed_at is not None and self.tutor_attendance_confirmed_at is not None

    class Meta:
        ordering = ("-created_at", "-pk")
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=("confirmed", "cancelled")), name="valid_booking_status"),
            models.CheckConstraint(condition=models.Q(rating__isnull=True) | models.Q(rating__gte=1, rating__lte=5), name="booking_rating_1_to_5"),
            models.UniqueConstraint(fields=("student", "session"), condition=models.Q(rating__isnull=False), name="one_rating_per_student_session"),
            models.UniqueConstraint(fields=("student", "session"), condition=models.Q(status="confirmed"), name="one_confirmed_booking_per_student_session"),
        ]

    def __str__(self):
        return f"Booking {self.pk} for session {self.session_id} ({self.status})"
