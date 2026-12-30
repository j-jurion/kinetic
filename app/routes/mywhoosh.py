"""The account's choice to merge MyWhoosh rides with the watch's recording of them."""

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.database import engine
from app.core.ownership import UserSession as Session
from app.integrations import mywhoosh

router = APIRouter()


class MyWhooshSettings(BaseModel):
    merge: bool


@router.get("/mywhoosh/settings")
def get_settings() -> MyWhooshSettings:
    with Session(engine) as session:
        return MyWhooshSettings(merge=mywhoosh.merging_enabled(session))


@router.put("/mywhoosh/settings")
def update_settings(data: MyWhooshSettings) -> MyWhooshSettings:
    """Applies to every import from now on; activities already here are not merged by it."""
    with Session(engine) as session:
        mywhoosh.set_merging(session, data.merge)
    return data
