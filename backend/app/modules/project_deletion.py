from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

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
)
from app.modules.knowledge.service import clear_knowledge


def delete_project_records(db: Session, project: Project) -> list[str]:
    documents = db.scalars(
        select(Document).where(Document.project_id == project.id)
    ).all()
    document_paths = [document.path for document in documents if document.path]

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
        db.execute(
            delete(model).where(model.project_id == project.id),
            execution_options={"synchronize_session": False},
        )
    db.execute(
        delete(ProjectAccess).where(ProjectAccess.project_id == project.id),
        execution_options={"synchronize_session": False},
    )
    db.delete(project)
    return document_paths


def cleanup_project_artifacts(project_id: str, document_paths: list[str]) -> None:
    clear_knowledge(project_id)
    for document_path in document_paths:
        Path(document_path).unlink(missing_ok=True)
