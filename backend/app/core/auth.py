import base64
import hashlib
import hmac
import secrets
import time

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.domain.models import (
    BacklogItem,
    Link,
    Project,
    ProjectAccess,
    Question,
    Section,
    User,
)

SESSION_COOKIE_NAME = "spec2backlog_session"
SESSION_MAX_AGE = 60 * 60 * 12
PASSWORD_ITERATIONS = 310_000


def normalize_email(email: str) -> str:
    normalized = email.strip().lower()
    if "@" not in normalized or normalized.startswith("@") or normalized.endswith("@"):
        raise ValueError("Enter a valid email address.")
    return normalized


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PASSWORD_ITERATIONS)
    return "$".join(
        (
            "pbkdf2_sha256",
            str(PASSWORD_ITERATIONS),
            base64.urlsafe_b64encode(salt).decode(),
            base64.urlsafe_b64encode(digest).decode(),
        )
    )


def verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, iterations, salt_text, digest_text = encoded.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        salt = base64.urlsafe_b64decode(salt_text)
        expected = base64.urlsafe_b64decode(digest_text)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(iterations))
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def create_session_token(user_id: str) -> str:
    expires_at = int(time.time()) + SESSION_MAX_AGE
    payload = f"{user_id}.{expires_at}"
    signature = hmac.new(
        settings.auth_session_secret.encode(), payload.encode(), hashlib.sha256
    ).hexdigest()
    return f"{payload}.{signature}"


def user_id_from_session(token: str | None) -> str | None:
    if not token:
        return None
    try:
        user_id, expires_text, signature = token.split(".", 2)
        payload = f"{user_id}.{expires_text}"
        expected = hmac.new(
            settings.auth_session_secret.encode(), payload.encode(), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(signature, expected) or int(expires_text) <= time.time():
            return None
        return user_id
    except (ValueError, TypeError):
        return None


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    user_id = user_id_from_session(request.cookies.get(SESSION_COOKIE_NAME))
    user = db.get(User, user_id) if user_id else None
    if not user or not user.is_active:
        raise HTTPException(401, "Please sign in to continue.")
    return user


def require_product_owner(user: User = Depends(get_current_user)) -> User:
    if user.role != "product_owner":
        raise HTTPException(403, "This action is restricted to Product Owners.")
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "This action is restricted to Administrators.")
    return user


def ensure_project_access(db: Session, user: User, project_id: str) -> Project:
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(404, "project not found")
    if user.role == "product_owner" and project.owner_id == user.id:
        return project
    if (
        user.role == "developer"
        and db.get(ProjectAccess, (user.id, project_id))
    ):
        return project
    raise HTTPException(404, "project not found")


def ensure_owned_project(db: Session, user: User, project_id: str) -> Project:
    project = ensure_project_access(db, user, project_id)
    if user.role != "product_owner":
        raise HTTPException(403, "This action is restricted to Product Owners.")
    return project


def require_owned_project(
    project_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Project:
    return ensure_owned_project(db, user, project_id)


def require_project_access(
    project_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Project:
    return ensure_project_access(db, user, project_id)


def require_section_access(
    section_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Section:
    section = db.get(Section, section_id)
    if not section:
        raise HTTPException(404, "section not found")
    ensure_project_access(db, user, section.project_id)
    return section


def require_item_access(
    item_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BacklogItem:
    item = db.get(BacklogItem, item_id)
    if not item:
        raise HTTPException(404, "backlog item not found")
    ensure_project_access(db, user, item.project_id)
    return item


def require_owned_section(
    section_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Section:
    section = db.get(Section, section_id)
    if not section:
        raise HTTPException(404, "section not found")
    ensure_owned_project(db, user, section.project_id)
    return section


def require_owned_item(
    item_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BacklogItem:
    item = db.get(BacklogItem, item_id)
    if not item:
        raise HTTPException(404, "backlog item not found")
    ensure_owned_project(db, user, item.project_id)
    return item


def require_owned_question(
    question_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Question:
    question = db.get(Question, question_id)
    if not question:
        raise HTTPException(404, "question not found")
    ensure_owned_project(db, user, question.project_id)
    return question


def require_owned_link(
    link_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Link:
    link = db.get(Link, link_id)
    if not link:
        raise HTTPException(404, "link not found")
    ensure_owned_project(db, user, link.project_id)
    return link
