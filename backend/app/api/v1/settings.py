from fastapi import APIRouter, Depends

from app.core.auth import get_current_user
from app.providers.factory import provider_info

router = APIRouter(prefix="/api/v1", tags=["settings"])


@router.get("/settings/providers", dependencies=[Depends(get_current_user)])
def get_providers():
    return provider_info()
