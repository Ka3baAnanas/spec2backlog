from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.v1.auth import (
    AdminAccountCreate,
    AdminAccountUpdate,
    DeveloperAssignments,
    LoginRequest,
    UserOut,
)
from app.core.auth import (
    SESSION_COOKIE_NAME,
    SESSION_MAX_AGE,
    create_session_token,
    get_current_user,
    hash_password,
    normalize_email,
    require_admin,
    require_product_owner,
    verify_password,
)
from app.core.config import settings
from app.core.db import get_db
from app.domain.models import Project, ProjectAccess, User
from app.modules.project_deletion import cleanup_project_artifacts, delete_project_records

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
        or not verify_password(payload.password, user.password_hash)
    ):
        raise HTTPException(401, "Email or password is incorrect.")
    set_session_cookie(response, user)
    return serialize_user(db, user)


@router.post("/admin/users", response_model=UserOut, status_code=201)
def create_account(
    payload: AdminAccountCreate,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    try:
        email = normalize_email(payload.email)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists.")

    user = User(
        name=email.partition("@")[0][:120],
        email=email,
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if db.scalar(select(User.id).where(User.email == email)):
            raise HTTPException(409, "An account with this email already exists.") from exc
        raise
    db.refresh(user)
    return serialize_user(db, user)


@router.get("/admin/users", response_model=list[UserOut])
def list_managed_accounts(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    users = db.scalars(
        select(User)
        .where(User.role.in_(("product_owner", "developer")))
        .order_by(User.email)
    ).all()
    return [serialize_user(db, user) for user in users]


@router.put("/admin/users/{user_id}", response_model=UserOut)
def update_account(
    user_id: str,
    payload: AdminAccountUpdate,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user or user.role not in {"product_owner", "developer"}:
        raise HTTPException(404, "account not found")
    try:
        email = normalize_email(payload.email)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if db.scalar(select(User.id).where(User.email == email, User.id != user.id)):
        raise HTTPException(409, "An account with this email already exists.")
    if user.role == "product_owner" and payload.role == "developer":
        owned_project_id = db.scalar(
            select(Project.id).where(Project.owner_id == user.id).limit(1)
        )
        if owned_project_id:
            raise HTTPException(
                409,
                "This Product Owner owns projects. Handle those projects before changing the role.",
            )
    if user.role != payload.role:
        db.execute(delete(ProjectAccess).where(ProjectAccess.user_id == user.id))
    user.email = email
    user.name = email.partition("@")[0][:120]
    user.role = payload.role
    if payload.password:
        user.password_hash = hash_password(payload.password)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if db.scalar(select(User.id).where(User.email == email, User.id != user.id)):
            raise HTTPException(409, "An account with this email already exists.") from exc
        raise
    db.refresh(user)
    return serialize_user(db, user)


@router.delete("/admin/users/{user_id}", status_code=204)
def delete_account(
    user_id: str,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user or user.role not in {"product_owner", "developer"}:
        raise HTTPException(404, "account not found")
    project_artifacts: list[tuple[str, list[str]]] = []
    if user.role == "product_owner":
        owned_projects = db.scalars(
            select(Project).where(Project.owner_id == user.id)
        ).all()
        project_artifacts = [
            (project.id, delete_project_records(db, project))
            for project in owned_projects
        ]
    db.execute(delete(ProjectAccess).where(ProjectAccess.user_id == user.id))
    db.delete(user)
    db.commit()
    for project_id, document_paths in project_artifacts:
        cleanup_project_artifacts(project_id, document_paths)
    return Response(status_code=204)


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
