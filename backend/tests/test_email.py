import ssl

from pydantic import SecretStr

from app.core.config import settings
from app.core.email import send_account_password


def test_account_email_contains_html_logo_and_plain_text_fallback(monkeypatch):
    sent = {}
    monkeypatch.setattr(settings, "mail_service_owner", "sender@example.test")
    monkeypatch.setattr(settings, "mail_service_password", SecretStr("app-password"))

    class SMTPStub:
        def __init__(self, host, port, timeout):
            assert (host, port, timeout) == ("smtp.gmail.com", 587, 20)

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def starttls(self, context):
            assert isinstance(context, ssl.SSLContext)

        def login(self, username, password):
            assert username == "sender@example.test"
            assert password == "app-password"

        def send_message(self, message):
            sent["message"] = message
            return {}

    monkeypatch.setattr("app.core.email.smtplib.SMTP", SMTPStub)

    send_account_password("person@example.test", "safe&temporary<password>")

    message = sent["message"]
    assert message["Subject"] == "Your Spec2Backlog account is ready"
    plain_text = message.get_body(
        preferencelist=("plain",)
    ).get_content()
    assert "Password: safe&temporary<password>" in plain_text
    assert "Temporary password" not in plain_text
    html_part = next(part for part in message.walk() if part.get_content_type() == "text/html")
    logo_part = next(part for part in message.walk() if part.get_content_type() == "image/svg+xml")
    html = html_part.get_content()
    assert "Welcome aboard" in html
    assert "PASSWORD" in html
    assert "TEMPORARY PASSWORD" not in html
    assert "safe&amp;temporary&lt;password&gt;" in html
    assert "cid:ey-logo" in html
    assert logo_part["Content-ID"] == "<ey-logo>"
