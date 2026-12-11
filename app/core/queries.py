"""Database helpers shared by several pages."""

from collections.abc import Iterable
from typing import Optional

from sqlmodel import Session, col, select

from app.core.models import Activity


def multisport_parents(
    session: Session, parent_ids: Iterable[Optional[int]]
) -> dict[int, Activity]:
    """Map multisport parent id → the parent activity covering the whole event."""
    ids = {parent_id for parent_id in parent_ids if parent_id}
    if not ids:
        return {}
    parents = session.exec(select(Activity).where(col(Activity.id).in_(ids))).all()
    return {parent.id: parent for parent in parents if parent.id is not None}


def multisport_parent_sports(
    session: Session, parent_ids: Iterable[Optional[int]]
) -> dict[int, str]:
    """Map multisport parent id → its sport, used to label the legs of an event."""
    parents = multisport_parents(session, parent_ids)
    return {parent_id: parent.sport.value for parent_id, parent in parents.items()}


def multisport_event_ids(session: Session, activity: Activity) -> list[int]:
    """The ids of a whole multisport event: its parent first, then its legs.

    ``activity`` may be the parent or one of its legs; any other activity is its own event.
    """
    root_id = activity.parent_id or activity.id
    if root_id is None:
        return []
    legs = session.exec(select(Activity.id).where(Activity.parent_id == root_id)).all()
    return [root_id, *(leg for leg in legs if leg is not None)]
