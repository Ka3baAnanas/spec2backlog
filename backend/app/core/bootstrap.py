from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.auth import hash_password, normalize_email
from app.core.config import settings
from app.core.db import SessionLocal
from app.domain.models import User


def ensure_admin_account() -> None:
    email_value = settings.admin_email.strip()
    password = settings.admin_password.get_secret_value()
    if not email_value and not password:
        return
    if not email_value or not password:
        raise RuntimeError("Set both ADMIN_EMAIL and ADMIN_PASSWORD to create the initial admin.")
    if len(password) > 128:
        raise RuntimeError("ADMIN_PASSWORD must be no longer than 128 characters.")
    try:
        email = normalize_email(email_value)
    except ValueError as exc:
        raise RuntimeError("ADMIN_EMAIL must be a valid email address.") from exc

    with SessionLocal() as db:
        existing = db.scalar(select(User).where(User.email == email))
        if existing:
            if existing.role != "admin":
                raise RuntimeError(
                    "ADMIN_EMAIL belongs to a non-admin account. Configure a different email."
                )
            return

        db.add(
            User(
                name=email.partition("@")[0][:120],
                email=email,
                password_hash=hash_password(password),
                role="admin",
            )
        )
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            existing = db.scalar(select(User).where(User.email == email))
            if existing and existing.role == "admin":
                return
            raise RuntimeError("Could not create the configured initial admin account.") from exc
