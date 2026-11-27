from .password_reset import PasswordResetRequestView, PasswordResetConfirmView
from django.urls import path

from .deletion_views import DeleteAccountView
from .views import VerifyEmailView
from .jwt_views import CSRFView, LoginView, RefreshView, LogoutView, MeView
from .student_views import StudentRegisterView, VerifyStudentEmailView, StudentResendView


app_name = "accounts"

urlpatterns = [
    path("password-reset/", PasswordResetRequestView.as_view(), name="password-reset"),
    path("password-reset/confirm/", PasswordResetConfirmView.as_view(), name="password-reset-confirm"),
    path("delete/", DeleteAccountView.as_view(), name="delete-account"),
    path("student-register/", StudentRegisterView.as_view(), name="student-register"),
    path("verify-student-email/", VerifyStudentEmailView.as_view(), name="verify-student-email"),
    path("student-resend-verification/", StudentResendView.as_view(), name="student-resend-verification"),
    path("csrf/", CSRFView.as_view(), name="csrf"),
    path("login/", LoginView.as_view(), name="login"),
    path("refresh/", RefreshView.as_view(), name="refresh"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("me/", MeView.as_view(), name="me"),
    path("verify-email/", VerifyEmailView.as_view(), name="verify-email"),
]
