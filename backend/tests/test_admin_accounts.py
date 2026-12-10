from uuid import uuid4

from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select

from app.core.auth import hash_password, verify_password
from app.core.bootstrap import ensure_admin_account
from app.core.config import settings
from app.core.db import SessionLocal
from app.core.email import MailServiceNotConfigured
from app.domain.models import (
    BacklogItem,
    ContextPack,
    Document,
    GenerationTrace,
    GlossaryTerm,
    Link,
    Project,
    ProjectAccess,
    Question,
    ReviewEvent,
    RunEvent,
    Section,
    User,
)
from app.main import app


def test_admin_bootstrap_and_account_creation(monkeypatch):
    suffix = uuid4().hex
    admin_email = f"admin-{suffix}@example.test"
    admin_password = f"secure-admin-password-{suffix}"
    sent_passwords = {}
    monkeypatch.setattr(
        "app.api.v1.auth_routes.send_account_password",
        lambda email, password: sent_passwords.__setitem__(email, password),
    )
    monkeypatch.setattr(settings, "admin_email", admin_email)
    monkeypatch.setattr(settings, "admin_password", SecretStr(admin_password))

    with TestClient(app) as admin_client:
        login = admin_client.post(
            "/api/v1/auth/login",
            json={"email": admin_email, "password": admin_password},
        )
        assert login.status_code == 200, login.text
        assert login.json()["role"] == "admin"

        ensure_admin_account()
        with SessionLocal() as db:
            admins = db.scalars(select(User).where(User.email == admin_email)).all()
            assert len(admins) == 1
            assert admins[0].role == "admin"
            assert verify_password(admin_password, admins[0].password_hash)

        created_accounts = {}
        for role in ("product_owner", "developer"):
            email = f"{role}-{suffix}@example.test"
            response = admin_client.post(
                "/api/v1/admin/users",
                json={"email": email.upper(), "role": role},
            )
            assert response.status_code == 201, response.text
            assert response.json()["email"] == email
            assert response.json()["role"] == role
            assert "password" not in response.json()
            created_accounts[role] = response.json()
            with TestClient(app) as account_client:
                account_login = account_client.post(
                    "/api/v1/auth/login",
                    json={"email": email, "password": sent_passwords[email]},
                )
                assert account_login.status_code == 200
            with SessionLocal() as db:
                created_user = db.get(User, response.json()["id"])
                assert created_user is not None
                assert verify_password(sent_passwords[email], created_user.password_hash)

        assert {
            account["id"] for account in admin_client.get("/api/v1/admin/users").json()
        } >= {account["id"] for account in created_accounts.values()}

        duplicate = admin_client.post(
            "/api/v1/admin/users",
            json={
                "email": f"PRODUCT_OWNER-{suffix}@example.test",
                "role": "product_owner",
            },
        )
        assert duplicate.status_code == 409

        developer = created_accounts["developer"]
        updated = admin_client.put(
            f"/api/v1/admin/users/{developer['id']}",
            json={"role": "product_owner"},
        )
        assert updated.status_code == 200, updated.text
        assert updated.json()["email"] == developer["email"]
        assert updated.json()["role"] == "product_owner"

        rejected_credentials_update = admin_client.put(
            f"/api/v1/admin/users/{developer['id']}",
            json={
                "email": f"updated-{suffix}@example.test",
                "password": "updated-account-password",
                "role": "product_owner",
            },
        )
        assert rejected_credentials_update.status_code == 422
        with TestClient(app) as account_client:
            updated_login = account_client.post(
                "/api/v1/auth/login",
                json={
                    "email": developer["email"],
                    "password": sent_passwords[developer["email"]],
                },
            )
            assert updated_login.status_code == 200
            assert updated_login.json()["role"] == "product_owner"

        admin_login = admin_client.post(
            "/api/v1/auth/login",
            json={"email": admin_email, "password": admin_password},
        )
        assert admin_login.status_code == 200
        assert admin_login.json()["role"] == "admin"

        assert admin_client.delete(f"/api/v1/admin/users/{developer['id']}").status_code == 204
        assert admin_client.delete(f"/api/v1/admin/users/{login.json()['id']}").status_code == 404

        owner = created_accounts["product_owner"]
        with SessionLocal() as db:
            db.add(Project(name="Owned project", owner_id=owner["id"]))
            db.commit()
        blocked_role_change = admin_client.put(
            f"/api/v1/admin/users/{owner['id']}",
            json={"role": "developer"},
        )
        assert blocked_role_change.status_code == 409
        assert admin_client.delete(f"/api/v1/admin/users/{owner['id']}").status_code == 204


def test_deleting_product_owner_removes_owned_project_data(monkeypatch, tmp_path):
    suffix = uuid4().hex
    admin_email = f"admin-{suffix}@example.test"
    admin_password = f"secure-admin-password-{suffix}"
    monkeypatch.setattr(
        "app.api.v1.auth_routes.send_account_password",
        lambda _email, _password: None,
    )
    monkeypatch.setattr(settings, "admin_email", admin_email)
    monkeypatch.setattr(settings, "admin_password", SecretStr(admin_password))

    cleared_projects = []
    monkeypatch.setattr(
        "app.modules.project_deletion.clear_knowledge",
        cleared_projects.append,
    )

    with TestClient(app) as admin_client:
        login = admin_client.post(
            "/api/v1/auth/login",
            json={"email": admin_email, "password": admin_password},
        )
        assert login.status_code == 200, login.text

        owner = admin_client.post(
            "/api/v1/admin/users",
            json={
                "email": f"owner-{suffix}@example.test",
                "role": "product_owner",
            },
        )
        developer = admin_client.post(
            "/api/v1/admin/users",
            json={
                "email": f"developer-{suffix}@example.test",
                "role": "developer",
            },
        )
        assert owner.status_code == developer.status_code == 201
        owner_id = owner.json()["id"]
        developer_id = developer.json()["id"]

        document_path = tmp_path / "owned-specification.docx"
        document_path.write_text("test specification", encoding="utf-8")
        with SessionLocal() as db:
            project = Project(name="Owned project", owner_id=owner_id)
            unrelated_project = Project(name="Unrelated project")
            db.add_all([project, unrelated_project])
            db.flush()
            section = Section(project_id=project.id, title="Requirements")
            document = Document(project_id=project.id, path=str(document_path))
            db.add_all([section, document])
            db.flush()
            db.add_all(
                [
                    Link(
                        project_id=project.id,
                        source_id=section.id,
                        target_id=section.id,
                    ),
                    GlossaryTerm(project_id=project.id, term="example"),
                    ContextPack(project_id=project.id, section_id=section.id),
                    BacklogItem(project_id=project.id, source_section_id=section.id),
                    Question(
                        project_id=project.id,
                        section_id=section.id,
                        text="A project question",
                    ),
                    GenerationTrace(project_id=project.id, section_id=section.id),
                    RunEvent(project_id=project.id, stage="prepare", type="started"),
                    ReviewEvent(project_id=project.id, action="approved"),
                    ProjectAccess(user_id=developer_id, project_id=project.id),
                    ProjectAccess(user_id=developer_id, project_id=unrelated_project.id),
                ]
            )
            project_id = project.id
            unrelated_project_id = unrelated_project.id
            db.commit()

        deleted = admin_client.delete(f"/api/v1/admin/users/{owner_id}")
        assert deleted.status_code == 204, deleted.text

        with SessionLocal() as db:
            assert db.get(User, owner_id) is None
            assert db.get(User, developer_id) is not None
            assert db.get(Project, project_id) is None
            assert db.get(Project, unrelated_project_id) is not None
            assert db.get(ProjectAccess, (developer_id, unrelated_project_id)) is not None
            for model in (
                Link,
                GlossaryTerm,
                ContextPack,
                BacklogItem,
                Question,
                GenerationTrace,
                RunEvent,
                ReviewEvent,
                Section,
                Document,
            ):
                assert not db.scalars(
                    select(model).where(model.project_id == project_id)
                ).all()
            assert db.get(ProjectAccess, (developer_id, project_id)) is None
        assert not document_path.exists()
        assert cleared_projects == [project_id]


def test_admin_account_creation_requires_admin_and_registration_cannot_create_admin():
    anonymous = TestClient(app)
    payload = {
        "email": "new-user@example.test",
        "role": "developer",
    }
    assert anonymous.post("/api/v1/admin/users", json=payload).status_code == 401

    owner_email = f"owner-{uuid4().hex}@example.test"
    with SessionLocal() as db:
        db.add(
            User(
                email=owner_email,
                name="Owner",
                password_hash=hash_password("owner-password-123"),
                role="product_owner",
            )
        )
        db.commit()

    owner = TestClient(app)
    login = owner.post(
        "/api/v1/auth/login",
        json={"email": owner_email, "password": "owner-password-123"},
    )
    assert login.status_code == 200, login.text
    assert owner.post("/api/v1/admin/users", json=payload).status_code == 403

    registration = anonymous.post(
        "/api/v1/auth/register",
        json={
            "name": "Admin",
            "email": "public-admin@example.test",
            "password": "public-admin-password",
            "role": "admin",
        },
    )
    assert registration.status_code == 404


def test_account_is_not_created_when_email_is_not_configured(monkeypatch):
    suffix = uuid4().hex
    admin_email = f"admin-{suffix}@example.test"
    monkeypatch.setattr(settings, "admin_email", admin_email)
    monkeypatch.setattr(settings, "admin_password", SecretStr("secure-admin-password"))

    def email_not_configured(_email, _password):
        raise MailServiceNotConfigured

    monkeypatch.setattr("app.api.v1.auth_routes.send_account_password", email_not_configured)

    with TestClient(app) as client:
        login = client.post(
            "/api/v1/auth/login",
            json={"email": admin_email, "password": "secure-admin-password"},
        )
        assert login.status_code == 200
        account_email = f"user-{suffix}@example.test"
        response = client.post(
            "/api/v1/admin/users",
            json={"email": account_email, "role": "developer"},
        )
        assert response.status_code == 503

    with SessionLocal() as db:
        assert db.scalar(select(User.id).where(User.email == account_email)) is None


def test_admin_bootstrap_accepts_short_password(monkeypatch):
    admin_email = f"admin-{uuid4().hex}@example.test"
    admin_password = "admin"
    monkeypatch.setattr(settings, "admin_email", admin_email)
    monkeypatch.setattr(settings, "admin_password", SecretStr(admin_password))

    with TestClient(app) as client:
        login = client.post(
            "/api/v1/auth/login",
            json={"email": admin_email, "password": admin_password},
        )
        assert login.status_code == 200, login.text
        assert login.json()["role"] == "admin"
