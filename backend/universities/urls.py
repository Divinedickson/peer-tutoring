from django.urls import path

from .views import MembershipView, SendMembershipVerificationView, VerifyMembershipEmailView

app_name = "universities"

urlpatterns = [
    path("membership/", MembershipView.as_view(), name="membership"),
    path("membership/send-verification/", SendMembershipVerificationView.as_view(), name="send-verification"),
    path("membership/verify-email/", VerifyMembershipEmailView.as_view(), name="verify-email"),
]
