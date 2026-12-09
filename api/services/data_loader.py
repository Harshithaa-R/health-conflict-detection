import os
from pathlib import Path

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[2]
_configured_data_dir = Path(
    os.environ.get("DATA_PROCESSED_DIR", str(PROJECT_ROOT / "data" / "processed"))
)
DATA_PROCESSED_DIR = (
    _configured_data_dir
    if _configured_data_dir.is_absolute()
    else PROJECT_ROOT / _configured_data_dir
)


def _load_processed_file(filename: str) -> pd.DataFrame:
    path = DATA_PROCESSED_DIR / filename
    if not path.is_file():
        raise FileNotFoundError(f"Required processed dataset is missing: {path}")
    return pd.read_csv(path)


FEATURES = _load_processed_file("final_features.csv")
CONFLICTS = _load_processed_file("measurement_conflicts.csv")
RELIABILITY = _load_processed_file("reliability_scored_records.csv")
RESOLVED = _load_processed_file("resolved_maternal_records.csv")