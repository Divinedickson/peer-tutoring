from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin
from django.core.exceptions import PermissionDenied
from django.db.models import ProtectedError
from django.http import Http404
from django.template.response import TemplateResponse
from django.urls import reverse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .deletion import DeletionChanged, confirmation_value, delete_account, deletion_plan
from .forms import UserChangeForm, UserCreationForm
from .models import User


@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    # Single-account deletion is an explicit superuser operation. Standalone
    # tutoring admins keep their read-only deletion policies.
    form = UserChangeForm
    add_form = UserCreationForm
    list_display = ("email", "first_name", "last_name", "is_staff", "email_verified")
    list_filter = DjangoUserAdmin.list_filter + ("email_verified",)
    search_fields = ("email", "first_name", "last_name")
    ordering = ("email",)

    def has_delete_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_staff and request.user.is_superuser

    def get_actions(self, request):
        actions = super().get_actions(request)
        actions.pop("delete_selected", None)
        return actions

    def delete_queryset(self, request, queryset):
        raise PermissionDenied("Use the individual account confirmation page.")

    @method_decorator(csrf_protect)
    @method_decorator(require_http_methods(["GET", "POST"]))
    def delete_view(self, request, object_id, extra_context=None):
        if not self.has_delete_permission(request):
            raise PermissionDenied
        user = self.get_object(request, object_id)
        if user is None:
            raise Http404
        error = None
        if request.method == "POST":
            try:
                display, user_id = delete_account(
                    request.user, user.pk, request.POST.get("confirmation", ""),
                    lambda obj: self.log_deletions(request, [obj]),
                )
            except User.DoesNotExist:
                raise Http404 from None
            except DeletionChanged as exc:
                error = str(exc)
            except ProtectedError:
                error = "A protected relationship changed. Nothing was deleted; review the account again."
            else:
                return self.response_delete(request, display, str(user_id))
            try:
                user.refresh_from_db()
            except User.DoesNotExist:
                raise Http404 from None
        plan = deletion_plan(user)
        context = {
            **self.admin_site.each_context(request),
            "title": "Permanently delete account",
            "opts": self.model._meta, "original": user, "object": user,
            **plan, "confirmation": confirmation_value(request.user, user, plan),
            "error": error,
            "users_url": reverse("admin:accounts_user_changelist"),
            "change_url": reverse("admin:accounts_user_change", args=[user.pk]),
        }
        return TemplateResponse(request, "admin/accounts/user/delete_confirmation.html", context,
                                status=409 if error else 200)

    fieldsets = (
        (None, {"fields": ("email", "password")}),
        ("Personal info", {"fields": ("first_name", "last_name", "email_verified")}),
        (
            "Permissions",
            {"fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")},
        ),
        ("Important dates", {"fields": ("last_login", "date_joined")}),
    )
    add_fieldsets = (
        (
            None,
            {"classes": ("wide",), "fields": ("email", "first_name", "last_name", "password1", "password2")},
        ),
    )
