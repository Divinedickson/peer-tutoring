from django.contrib import admin

from .models import University, UniversityEmailDomain, UniversityMembership


@admin.register(University)
class UniversityAdmin(admin.ModelAdmin):
    list_display = ("name", "is_active")
    search_fields = ("name",)
    list_filter = ("is_active",)


@admin.register(UniversityEmailDomain)
class UniversityEmailDomainAdmin(admin.ModelAdmin):
    list_display = ("domain", "university", "is_active")
    search_fields = ("domain", "university__name")
    list_filter = ("is_active", "university")
    list_select_related = ("university",)


@admin.register(UniversityMembership)
class UniversityMembershipAdmin(admin.ModelAdmin):
    list_display = ("user", "university", "university_email", "email_verified",
                    "current_student_confirmed", "age_18_or_older_confirmed", "created_at")
    search_fields = ("user__email", "university_email", "university__name")
    list_filter = ("university", "email_verified", "current_student_confirmed",
                   "age_18_or_older_confirmed")
    list_select_related = ("user", "university")
    readonly_fields = ("email_verified", "verified_at", "eligibility_confirmed_at",
                       "created_at", "updated_at")

    def get_readonly_fields(self, request, obj=None):
        # Until a token-based re-verification flow exists, a verified record's
        # identity cannot be reassigned while retaining its verification status.
        fields = super().get_readonly_fields(request, obj)
        return fields + (("user", "university", "university_email") if obj and obj.email_verified else ())
