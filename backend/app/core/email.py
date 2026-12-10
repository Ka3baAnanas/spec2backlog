import logging
import secrets
import smtplib
import ssl
from email.message import EmailMessage
from html import escape
from pathlib import Path

from app.core.config import settings

logger = logging.getLogger(__name__)
EY_LOGO_PATH = Path(__file__).resolve().parents[1] / "assets" / "ey-logo-light.svg"


class MailServiceNotConfigured(Exception):
    pass


class MailDeliveryError(Exception):
    pass


def generate_temporary_password() -> str:
    return secrets.token_urlsafe(24)


def send_account_password(recipient: str, password: str) -> None:
    sender = settings.mail_service_owner.strip()
    app_password = settings.mail_service_password.get_secret_value()
    if not sender or not app_password:
        raise MailServiceNotConfigured("Configure MAIL_SERVICE_OWNER and MAIL_SERVICE_PASSWORD.")

    safe_recipient = escape(recipient)
    safe_password = escape(password)
    message = EmailMessage()
    message["Subject"] = "Your Spec2Backlog account is ready"
    message["From"] = sender
    message["To"] = recipient
    message.set_content(
        "Your Spec2Backlog account is ready.\n\n"
        "Use these credentials to sign in:\n"
        f"Email: {recipient}\n"
        f"Password: {password}\n\n"
        "Keep these credentials private. If you did not expect this account, contact your administrator."
    )
    message.add_alternative(
        f"""\
<!doctype html>
<html lang="en">
  <body style="margin:0;padding:36px 12px;background:#f1f3f5;font-family:Arial,Helvetica,sans-serif;color:#20242a;">
    <span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;">
      Your Spec2Backlog account is ready. Sign in with the details inside.
    </span>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0"
            style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 12px 36px rgba(27,35,45,.10);">
            <tr>
              <td style="height:7px;background:#ffe600;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:26px 38px;border-bottom:1px solid #edf0f2;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="padding-right:14px;vertical-align:middle;">
                      <img src="cid:ey-logo" width="48" height="49" alt="EY"
                        style="display:block;width:48px;height:49px;border:0;">
                    </td>
                    <td style="vertical-align:middle;">
                      <div style="font-size:16px;font-weight:700;letter-spacing:.2px;color:#20242a;">Spec2Backlog</div>
                      <div style="margin-top:4px;font-size:12px;color:#78818a;">Your account details</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:38px 38px 18px;">
                <div style="display:inline-block;padding:7px 11px;border-radius:20px;background:#fff8cc;color:#665a00;font-size:11px;font-weight:700;letter-spacing:1px;">
                  ACCOUNT ACCESS
                </div>
                <h1 style="margin:18px 0 10px;font-size:30px;line-height:1.2;font-weight:700;color:#20242a;">
                  Welcome aboard
                </h1>
                <p style="margin:0;font-size:15px;line-height:1.7;color:#5e6872;">
                  Your Spec2Backlog account is ready. Use the sign-in details below to get started.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 38px 28px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
                  style="border-collapse:separate;border-spacing:0;background:#202832;border-radius:12px;">
                  <tr>
                    <td style="padding:22px 24px 10px;color:#c5cbd1;font-size:11px;font-weight:700;letter-spacing:1.2px;">
                      EMAIL ADDRESS
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:0 24px 20px;color:#ffffff;font-size:16px;line-height:1.5;word-break:break-word;">
                      {safe_recipient}
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:16px 24px 9px;border-top:1px solid #3b444e;color:#c5cbd1;font-size:11px;font-weight:700;letter-spacing:1.2px;">
                      PASSWORD
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:0 24px 22px;color:#ffe600;font-size:18px;line-height:1.5;word-break:break-word;font-family:Consolas,Monaco,monospace;">
                      {safe_password}
                    </td>
                  </tr>
                </table>
                <p style="margin:20px 0 0;font-size:13px;line-height:1.65;color:#68727c;">
                  Keep these credentials private. If you weren’t expecting this account, contact your administrator.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:17px 38px;background:#f7f8f9;color:#89929a;font-size:11px;line-height:1.5;">
                This is an automated account notification from Spec2Backlog.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
""",
        subtype="html",
    )
    html_part = message.get_payload()[-1]
    html_part.add_related(
        EY_LOGO_PATH.read_bytes(),
        maintype="image",
        subtype="svg+xml",
        cid="<ey-logo>",
    )

    try:
        with smtplib.SMTP("smtp.gmail.com", 587, timeout=20) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            smtp.login(sender, app_password)
            refused = smtp.send_message(message)
            if refused:
                raise MailDeliveryError("The recipient address was rejected.")
    except (OSError, smtplib.SMTPException) as exc:
        logger.exception("Could not deliver account credentials.")
        raise MailDeliveryError("Could not deliver account credentials.") from exc
