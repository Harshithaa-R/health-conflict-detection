from fastapi import APIRouter, Depends

from api.services.data_loader import (
    RELIABILITY
)
from api.routers.auth import require_roles

router = APIRouter(
    prefix="/reliability",
    tags=["Reliability"],
    dependencies=[Depends(require_roles("admin", "clinician", "analyst"))],
)


@router.get("/")
def reliability_scores():
    result = RELIABILITY.groupby("cadre").agg(
        source_reliability=("source_reliability", "mean"),
        records=("source_reliability", "count"),
    ).reset_index()
    return result.to_dict(orient="records")