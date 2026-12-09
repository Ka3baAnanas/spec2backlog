from getpass import getpass

from sqlalchemy import select

from app.core.auth import hash_password, normalize_email
from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.core.schema import ensure_postgres_project_owner_column, prepare_sqlite_schema
from app.domain import models  # noqa: F401
from app.domain.models import Project, User


def main() -> None:
    prepare_sqlite_schema(settings.database_url)
    Base.metadata.create_all(engine)
    ensure_postgres_project_owner_column(engine)
    email = normalize_email(input("Product Owner email: "))
    password = getpass("Password (at least 8 characters): ")
    if len(password) < 8:
        raise SystemExit("Password must contain at least 8 characters.")

    with SessionLocal() as db:
        if db.scalar(select(User.id).where(User.email == email)):
            raise SystemExit("An account with this email already exists.")
        user = User(email=email, password_hash=hash_password(password), role="product_owner")
        db.add(user)
        db.flush()
        db.query(Project).filter(Project.owner_id.is_(None)).update(
            {Project.owner_id: user.id},
            synchronize_session=False,
        )
        db.commit()
    print(f"Product Owner account created for {email}.")


if __name__ == "__main__":
    main()
