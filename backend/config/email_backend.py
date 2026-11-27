"""Optional HTTPS transport for the app's individual plain-text emails."""
import json
from urllib.request import HTTPRedirectHandler, Request, build_opener
from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Never forward provider credentials to a redirect target.


class ResendEmailBackend(BaseEmailBackend):
    def send_messages(self, email_messages):
        sent = 0
        for message in email_messages or []:
            try:
                # All current app send paths send one plain-text message per person.
                if (not settings.RESEND_API_KEY or len(message.to) != 1 or message.cc or message.bcc
                        or message.attachments or getattr(message, "alternatives", None)
                        or message.content_subtype != "plain"):
                    raise ValueError()
                message.message()  # Django validates mail headers before transport.
                payload = {"from": message.from_email, "to": message.to,
                           "subject": message.subject, "text": message.body}
                if message.reply_to:
                    payload["reply_to"] = message.reply_to
                request = Request("https://api.resend.com/emails", method="POST",
                    data=json.dumps(payload).encode("utf-8"), headers={
                        "Authorization": "Bearer " + settings.RESEND_API_KEY,
                        "Content-Type": "application/json", "User-Agent": "StudyCircle/1.0"})
                with build_opener(NoRedirect()).open(request, timeout=settings.EMAIL_TIMEOUT) as response:
                    if not 200 <= response.status < 300 or not json.loads(response.read(65536)).get("id"):
                        raise ValueError()
                sent += 1
            except Exception:
                # Neither provider response bodies nor message/key data enter errors.
                if not self.fail_silently:
                    raise RuntimeError("Email delivery failed.") from None
        return sent
