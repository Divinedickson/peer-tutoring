from datetime import timedelta

from django.contrib.auth import authenticate, get_user_model
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from .jwt_views import COOKIE_NAME, COOKIE_PATH

User = get_user_model()
PUBLIC_FIELDS = {"id", "email", "first_name", "last_name", "email_verified"}


class JWTAPITests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.password = "Local-test-only-pass-985!"
        cls.user = User.objects.create_user(
            "jwt@example.com", cls.password, email_verified=True,
            first_name="Test", last_name="User",
        )

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)

    def csrf(self, client=None):
        client = client or self.client
        response = client.get(reverse("accounts:csrf"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertIn("csrftoken", response.cookies)
        return response.data["csrfToken"]

    def post(self, name, data=None, client=None):
        client = client or self.client
        csrf = self.csrf(client)
        response = client.post(reverse("accounts:" + name), data or {},
                               format="json", HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(response["Cache-Control"], "no-store")
        return response

    def login(self, **overrides):
        return self.post("login", {
            "email": self.user.email, "password": self.password, **overrides,
        })

    def assert_cleared(self, response):
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        cookie = response.cookies[COOKIE_NAME]
        self.assertEqual(cookie.value, "")
        self.assertEqual(cookie["max-age"], 0)
        self.assertEqual(cookie["path"], COOKIE_PATH)
        self.assertEqual(cookie["domain"], "")
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")

    def test_login_normalizes_email_and_returns_only_access_and_public_user(self):
        response = self.login(email="  JWT@EXAMPLE.COM \t")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {"access", "user"})
        self.assertEqual(set(response.data["user"]), PUBLIC_FIELDS)
        self.assertEqual(response.data["user"]["id"], self.user.pk)
        self.assertNotIn("sessionid", response.cookies)
        access = AccessToken(response.data["access"])
        self.assertEqual(access["exp"] - access["iat"], 300)
        refresh = RefreshToken(response.cookies[COOKIE_NAME].value)
        self.assertEqual(refresh["exp"] - refresh["iat"], 604800)
        self.assertEqual(OutstandingToken.objects.count(), 1)

    def test_cookie_flags_for_debug_and_production(self):
        for debug in (True, False):
            with self.subTest(debug=debug), override_settings(DEBUG=debug):
                response = self.login()
                cookie = response.cookies[COOKIE_NAME]
                self.assertTrue(cookie["httponly"])
                self.assertEqual(bool(cookie["secure"]), not debug)
                self.assertEqual(cookie["domain"], "")
                self.assertEqual(cookie["path"], COOKIE_PATH)
                self.assertEqual(cookie["samesite"], "Lax")
                self.assertEqual(cookie["max-age"], 604800)
                cleared = self.post("logout")
                self.assert_cleared(cleared)
                self.assertEqual(bool(cleared.cookies[COOKIE_NAME]["secure"]), not debug)

    def test_wrong_and_unknown_credentials_have_same_error_and_issue_no_tokens(self):
        wrong = self.login(password="wrong")
        unknown = self.login(email="missing@example.com")
        self.assertEqual(wrong.status_code, 401)
        self.assertEqual(unknown.status_code, 401)
        self.assertEqual(wrong.data, unknown.data)
        self.assertNotIn(COOKIE_NAME, wrong.cookies)
        self.assertEqual(OutstandingToken.objects.count(), 0)

    def test_unverified_and_inactive_users_cannot_login(self):
        for field in ("email_verified", "is_active"):
            with self.subTest(field=field):
                User.objects.filter(pk=self.user.pk).update(**{field: False})
                response = self.login()
                self.assertEqual(response.status_code, 401)
                self.assertNotIn(COOKIE_NAME, response.cookies)
                User.objects.filter(pk=self.user.pk).update(**{field: True})
        self.assertEqual(OutstandingToken.objects.count(), 0)

    def test_general_django_authentication_still_accepts_unverified_user(self):
        User.objects.filter(pk=self.user.pk).update(email_verified=False)
        self.assertIsNotNone(authenticate(email=self.user.email, password=self.password))

    def test_invalid_login_input_is_controlled(self):
        for data in ({}, {"email": [], "password": {}}, {"email": "", "password": ""}):
            response = self.post("login", data)
            self.assertEqual(response.status_code, 400)
            self.assertNotIn(COOKIE_NAME, response.cookies)

    def test_refresh_rotates_cookie_blacklists_old_and_issues_access(self):
        self.login()
        old = self.client.cookies[COOKIE_NAME].value
        response = self.post("refresh")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), {"access"})
        self.assertEqual(AccessToken(response.data["access"])["token_type"], "access")
        new = response.cookies[COOKIE_NAME].value
        self.assertTrue(new != old, "Refresh credential must rotate")
        self.assertEqual(RefreshToken(new)["token_type"], "refresh")
        self.assertEqual(BlacklistedToken.objects.count(), 1)
        self.client.cookies[COOKIE_NAME] = old
        self.assertEqual(self.post("refresh").status_code, 401)

    def test_refresh_requires_cookie_and_ignores_body_and_authorization(self):
        response = self.login()
        raw = self.client.cookies[COOKIE_NAME].value
        del self.client.cookies[COOKIE_NAME]
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + response.data["access"])
        self.assertEqual(self.post("refresh", {"refresh": raw}).status_code, 401)

    def test_refresh_rechecks_user_eligibility(self):
        for field in ("email_verified", "is_active"):
            with self.subTest(field=field):
                self.login()
                User.objects.filter(pk=self.user.pk).update(**{field: False})
                response = self.post("refresh")
                self.assertEqual(response.status_code, 401)
                self.assertNotIn(COOKIE_NAME, response.cookies)
                User.objects.filter(pk=self.user.pk).update(**{field: True})

    def test_deleted_user_cannot_refresh_or_access(self):
        response = self.login()
        access = response.data["access"]
        self.user.delete()
        self.assertEqual(self.post("refresh").status_code, 401)
        response = self.client.get(reverse("accounts:me"), HTTP_AUTHORIZATION="Bearer " + access)
        self.assertEqual(response.status_code, 401)

    def invalid_refresh_credentials(self):
        expired = RefreshToken.for_user(self.user)
        expired.set_exp(lifetime=timedelta(seconds=-1))
        valid = str(RefreshToken.for_user(self.user))
        header, payload, signature = valid.split(".")
        bad_signature = ("A" if signature[0] != "A" else "B") + signature[1:]
        return ("malformed", str(expired), ".".join((header, payload, bad_signature)),
                str(AccessToken.for_user(self.user)))

    def test_invalid_expired_tampered_and_access_credentials_cannot_refresh(self):
        for raw in self.invalid_refresh_credentials():
            self.client.cookies[COOKIE_NAME] = raw
            response = self.post("refresh")
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response.data, {"detail": "Invalid refresh credentials."})

    def test_logout_revokes_refresh_clears_cookie_and_access_survives(self):
        response = self.login()
        access = response.data["access"]
        raw = self.client.cookies[COOKIE_NAME].value
        self.assert_cleared(self.post("logout"))
        with self.assertRaises(TokenError):
            RefreshToken(raw)
        self.client.cookies[COOKIE_NAME] = raw
        self.assertEqual(self.post("refresh").status_code, 401)
        response = self.client.get(reverse("accounts:me"), HTTP_AUTHORIZATION="Bearer " + access)
        self.assertEqual(response.status_code, 200)

    def test_logout_missing_invalid_expired_and_reused_cookie_always_clears(self):
        self.assert_cleared(self.post("logout"))
        for raw in self.invalid_refresh_credentials():
            self.client.cookies[COOKIE_NAME] = raw
            self.assert_cleared(self.post("logout"))
        self.login()
        raw = self.client.cookies[COOKIE_NAME].value
        self.assert_cleared(self.post("logout"))
        self.client.cookies[COOKIE_NAME] = raw
        self.assert_cleared(self.post("logout"))

    def test_me_returns_only_public_fields_using_bearer_access(self):
        access = self.login().data["access"]
        response = self.client.get(reverse("accounts:me"), HTTP_AUTHORIZATION="Bearer " + access)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), PUBLIC_FIELDS)
        self.assertEqual(response["Cache-Control"], "no-store")

    def test_me_missing_invalid_expired_and_refresh_authentication_returns_401(self):
        self.login()
        expired = AccessToken.for_user(self.user)
        expired.set_exp(lifetime=timedelta(seconds=-1))
        for raw in (None, "invalid", str(expired), self.client.cookies[COOKIE_NAME].value):
            headers = {} if raw is None else {"HTTP_AUTHORIZATION": "Bearer " + raw}
            response = self.client.get(reverse("accounts:me"), **headers)
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response["Cache-Control"], "no-store")

    def test_access_rechecks_active_and_verified_flags_in_database(self):
        access = self.login().data["access"]
        for field in ("email_verified", "is_active"):
            User.objects.filter(pk=self.user.pk).update(**{field: False})
            response = self.client.get(reverse("accounts:me"), HTTP_AUTHORIZATION="Bearer " + access)
            self.assertEqual(response.status_code, 401)
            User.objects.filter(pk=self.user.pk).update(**{field: True})

    def test_csrf_missing_invalid_and_valid_for_all_cookie_post_actions(self):
        for name in ("login", "refresh", "logout"):
            with self.subTest(action=name):
                client = APIClient(enforce_csrf_checks=True)
                if name != "login":
                    self.post("login", {"email": self.user.email, "password": self.password}, client)
                data = {"email": self.user.email, "password": self.password} if name == "login" else {}
                url = reverse("accounts:" + name)
                response = client.post(url, data, format="json")
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response["Cache-Control"], "no-store")
                self.csrf(client)
                response = client.post(url, data, format="json", HTTP_X_CSRFTOKEN="invalid")
                self.assertEqual(response.status_code, 403)
                response = self.post(name, data, client)
                self.assertEqual(response.status_code, 204 if name == "logout" else 200)

    def test_csrf_rejects_untrusted_origin_for_all_post_actions(self):
        for name in ("login", "refresh", "logout"):
            csrf = self.csrf()
            response = self.client.post(reverse("accounts:" + name), {}, format="json",
                                        HTTP_X_CSRFTOKEN=csrf, HTTP_ORIGIN="https://untrusted.invalid")
            self.assertEqual(response.status_code, 403)

    def test_csrf_cookie_required_even_with_header(self):
        csrf = self.csrf()
        del self.client.cookies["csrftoken"]
        for name in ("login", "refresh", "logout"):
            response = self.client.post(reverse("accounts:" + name), {}, format="json",
                                        HTTP_X_CSRFTOKEN=csrf)
            self.assertEqual(response.status_code, 403)

    def test_login_rotates_csrf_secret(self):
        old = self.csrf()
        self.assertEqual(self.login().status_code, 200)
        response = self.client.post(reverse("accounts:logout"), {}, format="json", HTTP_X_CSRFTOKEN=old)
        self.assertEqual(response.status_code, 403)
        self.assert_cleared(self.post("logout"))

    def test_endpoints_reject_other_methods(self):
        access = self.login().data["access"]
        for name in ("csrf", "me"):
            response = self.post(name)
            if name == "me":
                self.assertEqual(response.status_code, 401)
                self.client.credentials(HTTP_AUTHORIZATION="Bearer " + access)
                response = self.post(name)
                self.client.credentials()
            self.assertEqual(response.status_code, 405)
        for name in ("login", "refresh", "logout"):
            self.assertEqual(self.client.get(reverse("accounts:" + name)).status_code, 405)

    def test_public_registration_and_verification_ignore_invalid_bearer(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer invalid")
        self.assertEqual(self.client.post(reverse("accounts:student-register"), {}, format="json").status_code, 400)
        self.assertEqual(self.client.post(reverse("accounts:verify-email"), {}, format="json").status_code, 400)
