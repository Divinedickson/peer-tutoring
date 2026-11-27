from datetime import timedelta
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs
from django.contrib.auth import get_user_model, get_user
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class PasswordResetTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user('reset@example.com', password='Original-secret-572!', email_verified=True)
        self.api = APIClient()

    def request_link(self):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.api.post('/api/accounts/password-reset/', {'email': ' RESET@example.com '}, format='json')
        self.assertEqual(response.status_code, 200)
        link = next(line for line in mail.outbox[-1].body.splitlines() if line.startswith('http'))
        return {key: values[0] for key, values in parse_qs(urlsplit(link).query).items()}

    def test_full_flow_single_use_password_and_all_sessions_revoked(self):
        refresh = RefreshToken.for_user(self.user)
        access = str(refresh.access_token)
        self.api.force_login(self.user)
        from django.test import RequestFactory
        session_request = RequestFactory().get("/")
        session_request.session = self.api.session
        link = self.request_link()
        response = self.api.post('/api/accounts/password-reset/confirm/', {**link, 'password': 'Changed-secret-472!'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertFalse(get_user(session_request).is_authenticated)
        self.assertFalse(self.user.check_password('Original-secret-572!'))
        self.assertTrue(self.user.check_password('Changed-secret-472!'))
        self.assertEqual(self.api.post('/api/accounts/password-reset/confirm/', {**link, 'password': 'Other-secret-898!'}, format='json').status_code, 400)
        self.api.credentials(HTTP_AUTHORIZATION='Bearer ' + access)
        self.assertEqual(self.api.get('/api/accounts/me/').status_code, 401)
        self.api.credentials()
        self.api.cookies['refresh_token'] = str(refresh)
        self.assertEqual(self.api.post('/api/accounts/refresh/').status_code, 401)
        self.assertEqual(self.api.post('/api/accounts/login/', {'email': self.user.email, 'password': 'Original-secret-572!'}, format='json').status_code, 401)
        self.assertEqual(self.api.post('/api/accounts/login/', {'email': self.user.email, 'password': 'Changed-secret-472!'}, format='json').status_code, 200)

    def test_private_confirmation_no_unknown_mail(self):
        with self.captureOnCommitCallbacks(execute=True):
            known = self.api.post('/api/accounts/password-reset/', {'email': self.user.email})
            unknown = self.api.post('/api/accounts/password-reset/', {'email': 'absent@example.com'})
        self.assertEqual(known.data, unknown.data)
        self.assertEqual(len(mail.outbox), 1)

    def test_expiry_tampering_and_password_validation(self):
        link = self.request_link()
        path = '/api/accounts/password-reset/confirm/'
        self.assertEqual(self.api.post(path, {**link, 'password': '123'}, format='json').status_code, 400)
        self.assertEqual(self.api.post(path, {**link, 'token': link['token'] + 'x', 'password': 'Valid-secret-728!'}, format='json').status_code, 400)
        with patch.object(default_token_generator, '_now', return_value=default_token_generator._now() + timedelta(hours=2)):
            self.assertEqual(self.api.post(path, {**link, 'password': 'Valid-secret-728!'}, format='json').status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('Original-secret-572!'))

    def test_delivery_failure_keeps_generic_confirmation(self):
        with patch('accounts.password_reset.send_mail', side_effect=RuntimeError()), self.assertLogs('accounts.password_reset', level='ERROR'), self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.api.post('/api/accounts/password-reset/', {'email': self.user.email}).status_code, 200)
