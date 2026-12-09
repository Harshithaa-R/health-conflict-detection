from fastapi import APIRouter, Depends

from api.routers.auth import require_roles
from api.services.data_loader import CONFLICTS, RELIABILITY

router = APIRouter(
    prefix="/admin",
    tags=["Administration"],
    dependencies=[Depends(require_roles("admin"))],
)


@router.get("/reference-data")
def reference_data():
    locations = (
        CONFLICTS.groupby("district", dropna=True)
        .agg(
            villages=("village", "nunique"),
            patients=("patient_id", "nunique"),
        )
        .reset_index()
        .sort_values("district")
        .to_dict(orient="records")
    )
    cadres = sorted(RELIABILITY["cadre"].dropna().astype(str).unique().tolist())
    return {
        "districts": locations,
        "cadres": cadres,
        "source": "Currently loaded project dataset",
        "mutable": False,
        "note": "The project has no authoritative clinic, village, or CHW directory integration. This reference view is read-only and reflects only the loaded dataset.",
    }
