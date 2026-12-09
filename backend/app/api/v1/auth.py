from typing import Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class AdminAccountCreate(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["product_owner", "developer"]


class AdminAccountUpdate(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str | None = Field(default=None, min_length=8, max_length=128)
    role: Literal["product_owner", "developer"]


class UserOut(BaseModel):
    id: str
    name: str
    email: str
    role: str
    assigned_project_ids: list[str] = []


class DeveloperAssignments(BaseModel):
    developer_ids: list[str]
