"""Deployment boundaries; no real provider requests or development data writes."""
import json
import os
import runpy
from pathlib import Path
from unittest.mock import MagicMock, patch

from django.core.mail import EmailMessage
from django.http import HttpResponse
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient

from accounts.jwt_views import set_refresh_cookie
from .email_backend import ResendEmailBackend


class DeploymentTests(SimpleTestCase):
    def test_production_settings_and_local_defaults(self):
        env = {"DJANGO_SECRET_KEY": "test-only", "POSTGRES_DB": "test",
               "POSTGRES_USER": "test", "POSTGRES_PASSWORD": "test",
               "POSTGRES_HOST": "localhost", "POSTGRES_PORT": "5433"}
        path = Path(__file__).with_name("settings.py")
        with patch.dict(os.environ, env, clear=True):
            local = runpy.run_path(str(path))
        self.assertFalse(local["CSRF_COOKIE_SECURE"])
        self.assertIsNone(local["SECURE_PROXY_SSL_HEADER"])
        env.update(DJANGO_DEBUG="false", DJANGO_ALLOWED_HOSTS=" api.example.org, example.org ",
                   DJANGO_CSRF_TRUSTED_ORIGINS="https://app.example.org")
        with patch.dict(os.environ, env, clear=True):
            production = runpy.run_path(str(path))
        self.assertEqual(production["ALLOWED_HOSTS"], ["api.example.org", "example.org"])
        self.assertTrue(production["SECURE_SSL_REDIRECT"])
        self.assertTrue(production["SESSION_COOKIE_SECURE"])
        self.assertTrue(production["CSRF_COOKIE_SECURE"])
        self.assertEqual(production["SECURE_PROXY_SSL_HEADER"], ("HTTP_X_FORWARDED_PROTO", "https"))
        self.assertIn("CompressedManifest", production["STORAGES"]["staticfiles"]["BACKEND"])

    @override_settings(DEBUG=False, SECURE_SSL_REDIRECT=True,
                       SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
                       CSRF_COOKIE_SECURE=True, CSRF_TRUSTED_ORIGINS=["https://app.example.org"])
    def test_proxy_csrf_and_api_no_cache(self):
        client = APIClient(enforce_csrf_checks=True)
        response = client.get("/api/accounts/csrf/", HTTP_X_FORWARDED_PROTO="https")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.cookies["csrftoken"]["secure"])
        token = response.data["csrfToken"]
        for origin, csrf, expected in [("https://app.example.org", token, 204),
                                       ("https://untrusted.example.org", token, 403),
                                       ("https://app.example.org", "", 403)]:
            response = client.post("/api/accounts/logout/", {}, format="json",
                HTTP_X_FORWARDED_PROTO="https", HTTP_ORIGIN=origin, HTTP_X_CSRFTOKEN=csrf)
            self.assertEqual(response.status_code, expected)
            if expected == 204:
                cookie = response.cookies["refresh_token"]
                self.assertEqual(cookie["max-age"], 0)
                self.assertEqual(cookie["path"], "/api/accounts/")
                self.assertEqual(cookie["domain"], "")
                self.assertTrue(cookie["secure"])
                self.assertTrue(cookie["httponly"])
            for header in ("Cache-Control", "CDN-Cache-Control", "Vercel-CDN-Cache-Control"):
                self.assertEqual(response[header], "no-store")

    @override_settings(DEBUG=False)
    def test_refresh_cookie_is_secure_and_host_only(self):
        response = HttpResponse()
        set_refresh_cookie(response, "test-placeholder")
        cookie = response.cookies["refresh_token"]
        self.assertTrue(cookie["secure"])
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["path"], "/api/accounts/")
        self.assertEqual(cookie["domain"], "")
        self.assertEqual(cookie["samesite"], "Lax")


@override_settings(RESEND_API_KEY="test-placeholder", EMAIL_TIMEOUT=10)
class HTTPEmailTests(SimpleTestCase):
    @patch("config.email_backend.build_opener")
    def test_individual_plaintext_delivery(self, opener):
        response = MagicMock(status=200)
        response.read.return_value = b'{"id":"test-message"}'
        opener.return_value.open.return_value.__enter__.return_value = response
        messages = [EmailMessage("Subject", "Body", "sender@example.org", [recipient])
                    for recipient in ["first@example.org", "second@example.org"]]
        self.assertEqual(ResendEmailBackend().send_messages(messages), 2)
        self.assertEqual(opener.return_value.open.call_count, 2)
        for call, message in zip(opener.return_value.open.call_args_list, messages):
            request = call.args[0]
            self.assertEqual(request.full_url, "https://api.resend.com/emails")
            self.assertEqual(json.loads(request.data)["to"], message.to)
            self.assertEqual(call.kwargs["timeout"], 10)

    @patch("config.email_backend.build_opener")
    def test_provider_failure_is_sanitized(self, opener):
        opener.return_value.open.side_effect = OSError("private provider details")
        message = EmailMessage("Subject", "Body", "sender@example.org", ["student@example.org"])
        with self.assertRaisesRegex(RuntimeError, "^Email delivery failed\\.$"):
            ResendEmailBackend().send_messages([message])
        self.assertEqual(ResendEmailBackend(fail_silently=True).send_messages([message]), 0)

    @patch("config.email_backend.build_opener")
    def test_invalid_provider_response(self, opener):
        response = MagicMock(status=200)
        response.read.return_value = b'{}'
        opener.return_value.open.return_value.__enter__.return_value = response
        with self.assertRaises(RuntimeError):
            ResendEmailBackend().send_messages([
                EmailMessage("Subject", "Body", "sender@example.org", ["student@example.org"])])
