from fastapi import APIRouter, Depends
from sqlmodel import col, func, select

from app.api.deps import SessionDep, require_manager_or_admin
from app.models import MetricsPublic, User

router = APIRouter(prefix="/metrics", tags=["metrics"])


@router.get("/", dependencies=[Depends(require_manager_or_admin)])
def read_metrics(session: SessionDep) -> MetricsPublic:
    statement = select(
        func.count(), func.count().filter(col(User.is_active))
    ).select_from(User)
    total_users, active_users = session.exec(statement).one()
    return MetricsPublic(total_users=total_users, active_users=active_users)
