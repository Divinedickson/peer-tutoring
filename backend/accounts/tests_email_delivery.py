from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

from django.core import mail
from django.core.mail import get_connection
from django.test import SimpleTestCase, override_settings

from config.verification_email import send_verification_mail


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   EMAIL_VERIFICATION_CONSOLE_COPY=False, DEBUG=True)
class VerificationDeliveryTests(SimpleTestCase):
    def send(self):
        return send_verification_mail("Verification", "Existing message and link", "sender@example.com",
                                      ["student@example.com"])

    def test_default_no_console_copy_and_individual_recipient(self):
        with redirect_stdout(StringIO()) as output:
            self.assertEqual(self.send(), 1)
        self.assertEqual(output.getvalue(), "")
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["student@example.com"])

    @override_settings(EMAIL_VERIFICATION_CONSOLE_COPY=True)
    def test_development_opt_in_mirrors_identical_message_once(self):
        with redirect_stdout(StringIO()) as output:
            self.assertEqual(self.send(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(output.getvalue().count(mail.outbox[0].body), 1)

    @override_settings(EMAIL_VERIFICATION_CONSOLE_COPY=True, DEBUG=False)
    def test_production_never_mirrors_even_if_requested(self):
        with redirect_stdout(StringIO()) as output:
            self.send()
        self.assertEqual(output.getvalue(), "")

    @override_settings(EMAIL_VERIFICATION_CONSOLE_COPY=True,
                       EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend")
    def test_console_default_does_not_print_twice(self):
        with redirect_stdout(StringIO()) as output:
            self.assertEqual(self.send(), 1)
        self.assertEqual(output.getvalue().count("Existing message and link"), 1)

    @override_settings(EMAIL_VERIFICATION_CONSOLE_COPY=True)
    def test_transport_failure_still_mirrors_but_does_not_claim_success(self):
        with patch("config.verification_email.send_mail", side_effect=RuntimeError("Delivery failed")):
            with redirect_stdout(StringIO()) as output, self.assertRaises(RuntimeError):
                self.send()
        self.assertIn("Existing message and link", output.getvalue())

    @override_settings(EMAIL_VERIFICATION_CONSOLE_COPY=True)
    def test_console_copy_failure_does_not_change_delivery_result(self):
        with patch("config.verification_email.ConsoleBackend.send_messages", side_effect=RuntimeError("Private detail")):
            with self.assertLogs("config.verification_email", level="ERROR") as logs:
                self.assertEqual(self.send(), 1)
        self.assertNotIn("Private detail", str(logs.output))

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
                       EMAIL_HOST="smtp.example.com", EMAIL_PORT=587,
                       EMAIL_HOST_USER="test-user", EMAIL_HOST_PASSWORD="test-placeholder",
                       EMAIL_USE_TLS=True, EMAIL_USE_SSL=False, EMAIL_TIMEOUT=10)
    def test_smtp_configuration_reaches_transport_without_network(self):
        transport = get_connection()
        self.assertEqual((transport.host, transport.port, transport.username, transport.password,
                          transport.use_tls, transport.use_ssl, transport.timeout),
                         ("smtp.example.com", 587, "test-user", "test-placeholder", True, False, 10))
