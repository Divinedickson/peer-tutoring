from django.contrib import admin, messages
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import transaction
from django.http import HttpResponseRedirect
from django.utils import timezone

from universities.eligibility import require_university_eligibility
from .models import Booking, Course, TutorCourseApproval, TutoringSession


@admin.register(Course)
class CourseAdmin(admin.ModelAdmin):
    list_display = ("code", "title", "university", "is_active")
    list_filter = ("university", "is_active")
    search_fields = ("code", "title", "university__name")
    list_select_related = ("university",)
    readonly_fields = ("created_at", "updated_at")


@admin.register(TutorCourseApproval)
class TutorCourseApprovalAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "course", "grade", "status", "submitted_at", "reviewed_by", "reviewed_at")
    list_filter = ("status", "grade", "course__university")
    search_fields = ("user__email", "course__code", "course__title")
    list_select_related = ("user", "course", "reviewed_by")
    readonly_fields = ("user", "course", "grade", "supporting_explanation", "submitted_at", "reviewed_at", "reviewed_by")
    actions = None

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        with transaction.atomic():
            course = Course.objects.select_for_update().get(pk=obj.course_id)
            previous = TutorCourseApproval.objects.select_for_update().get(pk=obj.pk)
            if obj.status == TutorCourseApproval.Status.APPROVED:
                if not course.is_active:
                    raise ValidationError("An inactive course cannot be approved.")
                require_university_eligibility(obj.user, university_id=course.university_id, lock=True)
            if obj.status == TutorCourseApproval.Status.PENDING:
                if previous.status != TutorCourseApproval.Status.PENDING:
                    raise ValidationError("Reviewed applications cannot be reset to pending.")
                obj.reviewed_by = None
                obj.reviewed_at = None
            else:
                obj.reviewed_by = request.user
                obj.reviewed_at = timezone.now()
            super().save_model(request, obj, form, change)

    def changeform_view(self, request, object_id=None, form_url="", extra_context=None):
        try:
            return super().changeform_view(request, object_id, form_url, extra_context)
        except ValidationError:
            # A concurrent eligibility change after form validation must roll
            # back the admin save/log and show a controlled message, not a 500.
            messages.error(request, "Review not saved. Check current course and applicant eligibility/status.")
            return HttpResponseRedirect(request.path)


@admin.register(TutoringSession)
class TutoringSessionAdmin(admin.ModelAdmin):
    list_display = ("id", "tutor", "course", "topic", "session_type", "capacity", "start_at", "end_at", "status")
    list_filter = ("status", "session_type", "course__university")
    search_fields = ("topic", "course__code", "tutor__email")
    list_select_related = ("tutor", "course")
    readonly_fields = tuple(field.name for field in TutoringSession._meta.fields) + ("capacity",)
    actions = None
    delete_confirmation_template = "admin/tutoring/tutoringsession/delete_confirmation.html"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return super().has_delete_permission(request, obj)

    def delete_view(self, request, object_id, extra_context=None):
        if request.method == "POST":
            obj = self.get_object(request, object_id)
            if obj is not None and self.has_delete_permission(request, obj):
                # Match booking creation's course -> users -> session order.
                # The normal deletion collector rechecks PROTECT after locks,
                # so a booking created since confirmation prevents deletion.
                with transaction.atomic():
                    Course.objects.order_by("pk").select_for_update(of=("self",)).filter(pk=obj.course_id).first()
                    get_user_model().objects.order_by("pk").select_for_update(of=("self",)).filter(pk=obj.tutor_id).first()
                    TutoringSession.objects.order_by("pk").select_for_update(of=("self",)).filter(pk=obj.pk).first()
                    return super().delete_view(request, object_id, extra_context)
        return super().delete_view(request, object_id, extra_context)


@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):
    list_display = ("id", "student", "session", "status", "created_at", "cancelled_at")
    list_filter = ("status", "session__course__university")
    search_fields = ("student__email", "session__topic", "session__course__code")
    list_select_related = ("student", "session")
    readonly_fields = tuple(field.name for field in Booking._meta.fields)
    actions = None

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
