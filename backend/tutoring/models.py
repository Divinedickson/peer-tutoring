from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.functions import Trim, Upper

from universities.eligibility import require_university_eligibility


class Course(models.Model):
    university = models.ForeignKey("universities.University", on_delete=models.PROTECT, related_name="courses")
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
