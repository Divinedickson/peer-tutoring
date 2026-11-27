"""Opt-in browser integration on the separate test DB, with Vite running."""
import os
import subprocess
from pathlib import Path
from unittest import skipUnless
from django.contrib.auth import get_user_model
from django.core import mail
from django.test import LiveServerTestCase, override_settings

@skipUnless(os.environ.get('STUDYCIRCLE_BROWSER_TESTS') == '1', 'Opt-in browser integration; requires Vite and Playwright')
@override_settings(CSRF_TRUSTED_ORIGINS=['http://127.0.0.1:5178'], EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class PasswordResetBrowserTests(LiveServerTestCase):
    def test_disposable_account_reset_and_sign_in(self):
        user = get_user_model().objects.create_user('browser-reset@example.com', password='Browser-original-572!', email_verified=True)
        script = Path(__file__).resolve().parents[2] / 'frontend/tests/password-reset-live.browser.mjs'
        process = subprocess.Popen(['node', str(script)], env={**os.environ, 'DJANGO_TEST_URL': self.live_server_url}, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            marker = process.stdout.readline().strip()
            self.assertEqual(marker, 'RESET_EMAIL_READY')
            self.assertEqual(len(mail.outbox), 1)
            link = next(line for line in mail.outbox[0].body.splitlines() if line.startswith('http'))
            output, error = process.communicate(link + '\n', timeout=120)
            # Do not dump browser errors which might include a sensitive URL.
            self.assertEqual(process.returncode, 0, 'Browser reset/sign-in failed. Completed stages: ' + ', '.join(line for line in output.splitlines() if line in ['LINK_RECEIVED', 'PASSWORD_SAVED']))
            self.assertIn('PASS real Django reset', output)
            user.refresh_from_db()
            self.assertTrue(user.check_password('Browser-changed-582!'))
            self.assertFalse(user.check_password('Browser-original-572!'))
        finally:
            if process.poll() is None:
                process.kill()
                process.communicate()
