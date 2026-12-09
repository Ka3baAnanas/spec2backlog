from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.auth import (
    DeveloperAssignments,
    LoginRequest,
    RegisterRequest,
    UserOut,
)
from app.core.auth import (
    SESSION_COOKIE_NAME,
    SESSION_MAX_AGE,
    create_session_token,
    get_current_user,
    hash_password,
    normalize_email,
    require_product_owner,
    verify_password,
)
from app.core.config import settings
from app.core.db import get_db
from app.domain.models import Project, ProjectAccess, User

router = APIRouter(prefix="/api/v1", tags=["authentication and user access"])


def set_session_cookie(response: Response, user: User) -> None:
    response.set_cookie(
        SESSION_COOKIE_NAME,
        create_session_token(user.id),
        max_age=SESSION_MAX_AGE,
        httponly=True,
        secure=settings.auth_cookie_secure,
        samesite="lax",
        path="/",
    )


def serialize_user(db: Session, user: User) -> UserOut:
    project_ids = db.scalars(
        select(ProjectAccess.project_id).where(ProjectAccess.user_id == user.id)
    ).all()
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,
        assigned_project_ids=list(project_ids),
    )


@router.post("/auth/login", response_model=UserOut)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    try:
        email = normalize_email(payload.email)
    except ValueError as exc:
        raise HTTPException(401, "Email or password is incorrect.") from exc
    user = db.scalar(select(User).where(User.email == email))
    if (
        not user
        or not user.is_active
        or user.role != payload.role
        or not verify_password(payload.password, user.password_hash)
    ):
        raise HTTPException(401, "Email or password is incorrect.")
    set_session_cookie(response, user)
    return serialize_user(db, user)


@router.post("/auth/register", response_model=UserOut, status_code=201)
def register(payload: RegisterRequest, response: Response, db: Session = Depends(get_db)):
    try:
        email = normalize_email(payload.email)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists.")
    name = payload.name.strip()
    if not name:
        raise HTTPException(422, "Name is required.")
    user = User(
        name=name,
        email=email,
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    set_session_cookie(response, user)
    return serialize_user(db, user)


@router.post("/auth/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        httponly=True,
        secure=settings.auth_cookie_secure,
        samesite="lax",
        path="/",
    )


@router.get("/auth/me", response_model=UserOut)
def current_user(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return serialize_user(db, user)


@router.get("/users", response_model=list[UserOut])
def list_users(
    _owner: User = Depends(require_product_owner),
    db: Session = Depends(get_db),
):
    users = db.scalars(
        select(User)
        .where(User.role == "developer")
        .order_by(User.email)
    ).all()
    return [serialize_user(db, user) for user in users]


@router.put("/projects/{project_id}/developers", response_model=list[UserOut])
def set_project_developers(
    project_id: str,
    payload: DeveloperAssignments,
    owner: User = Depends(require_product_owner),
    db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(404, "project not found")
    if project.owner_id != owner.id:
        raise HTTPException(404, "project not found")
    requested_ids = set(payload.developer_ids)
    developers = db.scalars(
        select(User).where(
            User.id.in_(requested_ids),
            User.role == "developer",
            User.is_active,
        )
    ).all() if requested_ids else []
    if {developer.id for developer in developers} != requested_ids:
        raise HTTPException(422, "Assignments can include active Developer accounts only.")

    db.query(ProjectAccess).filter(ProjectAccess.project_id == project_id).delete(
        synchronize_session=False
    )
    db.add_all(
        ProjectAccess(user_id=developer.id, project_id=project_id)
        for developer in developers
    )
    db.commit()
    return [serialize_user(db, developer) for developer in developers]
