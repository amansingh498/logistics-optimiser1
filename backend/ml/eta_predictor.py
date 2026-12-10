"""
ML Travel-Time / ETA Predictor for Urban Road Networks.

Primary Training Source:
  Real NYC TLC Yellow Taxi Trip Records (`backend/ml/data/nyc_tlc_sample.csv`),
  which provides empirical trip distances, pickup/dropoff timestamps, congestion
  surcharge / airport flags, and zone IDs.

Fallback:
  If no real CSV dataset is present, falls back to a clearly labelled synthetic
  Delhi-NCR corridor generator so unit tests and offline containers still run.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import math

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split


ML_DIR = Path(__file__).resolve().parent
DEFAULT_MODEL_PATH = ML_DIR / "eta_model.joblib"
DEFAULT_NYC_DATA_PATH = ML_DIR / "data" / "nyc_tlc_sample.csv"

WEATHER_MAP: Dict[str, int] = {
    "clear": 0,
    "heatwave": 1,
    "rain": 2,
    "fog": 3,
}

ZONE_MAP: Dict[str, int] = {
    "highway": 0,
    "arterial": 1,
    "urban_core": 2,
}


@dataclass
class ETAMetrics:
    mae_min: float
    rmse_min: float
    r2: float
    n_train: int
    n_test: int
    dataset_source: str = "synthetic_fallback"


def load_real_nyc_tlc_dataset(csv_path: Path = DEFAULT_NYC_DATA_PATH) -> Tuple[np.ndarray, np.ndarray]:
    """Load and featurize real NYC TLC Yellow Taxi trip records."""
    df = pd.read_csv(csv_path)
    pickup = pd.to_datetime(df["tpep_pickup_datetime"], errors="coerce")
    dropoff = pd.to_datetime(df["tpep_dropoff_datetime"], errors="coerce")
    duration_min = (dropoff - pickup).dt.total_seconds() / 60.0
    distance_km = pd.to_numeric(df["trip_distance"], errors="coerce") * 1.60934

    valid = (
        duration_min.notna()
        & distance_km.notna()
        & (distance_km >= 0.3)
        & (distance_km <= 60.0)
        & (duration_min >= 1.0)
        & (duration_min <= 120.0)
    )
    df = df.loc[valid].copy()
    duration_min = duration_min.loc[valid].to_numpy(dtype=float)
    distance_km = distance_km.loc[valid].to_numpy(dtype=float)
    pickup = pickup.loc[valid]

    # Filter out extreme speed outliers (> 100 km/h or < 2 km/h)
    speed_kmh = distance_km / (duration_min / 60.0)
    speed_mask = (speed_kmh >= 2.0) & (speed_kmh <= 100.0)
    df = df.loc[speed_mask]
    duration_min = duration_min[speed_mask]
    distance_km = distance_km[speed_mask]
    pickup = pickup.loc[speed_mask]

    hour = pickup.dt.hour.to_numpy(dtype=float)
    dow = pickup.dt.dayofweek.to_numpy(dtype=float)
    is_peak = (((hour >= 8) & (hour <= 11)) | ((hour >= 17) & (hour <= 21))).astype(float)

    # Infer zone from airport_fee / congestion_surcharge / distance
    airport_fee = pd.to_numeric(df.get("airport_fee", 0.0), errors="coerce").fillna(0.0).to_numpy(dtype=float)
    congestion = pd.to_numeric(df.get("congestion_surcharge", 0.0), errors="coerce").fillna(0.0).to_numpy(dtype=float)
    zone_id = np.where(
        (airport_fee > 0) | (distance_km >= 18.0),
        0.0,  # highway / airport expressway
        np.where(congestion > 0, 2.0, 1.0),  # urban_core vs arterial
    )
    base_speed = np.where(zone_id == 0, 50.0, np.where(zone_id == 1, 35.0, 24.0))
    free_flow_min = (distance_km / base_speed) * 60.0
    weather_id = np.zeros(len(distance_km), dtype=float)  # clear baseline in historical logs

    X = np.column_stack([
        distance_km,
        free_flow_min,
        hour,
        np.sin(2 * np.pi * hour / 24.0),
        np.cos(2 * np.pi * hour / 24.0),
        dow,
        is_peak,
        weather_id,
        zone_id,
    ])
    return X, duration_min


def _traffic_multiplier(
    hour: np.ndarray,
    dow: np.ndarray,
    weather_id: np.ndarray,
    zone_id: np.ndarray,
) -> np.ndarray:
    """Synthetic congestion multiplier (used ONLY when real trip CSV is unavailable)."""
    is_weekend = (dow >= 5).astype(float)
    morning_peak = np.exp(-0.5 * ((hour - 9.2) / 1.4) ** 2)
    evening_peak = np.exp(-0.5 * ((hour - 18.5) / 1.7) ** 2)
    peak_intensity = (0.55 * morning_peak + 0.72 * evening_peak) * (1.0 - 0.45 * is_weekend)
    zone_factor = np.where(zone_id == 2, 1.32, np.where(zone_id == 1, 1.15, 0.92))
    weather_factor = np.where(
        weather_id == 3, 1.42, np.where(weather_id == 2, 1.30, np.where(weather_id == 1, 1.07, 1.0))
    )
    return zone_factor * (1.0 + peak_intensity) * weather_factor


def generate_synthetic_delhi_ncr_trips(n_samples: int = 8000, seed: int = 42) -> Tuple[np.ndarray, np.ndarray]:
    """Synthetic fallback generator when real trip records are not present."""
    rng = np.random.default_rng(seed)
    distance_km = rng.uniform(0.5, 45.0, size=n_samples)
    zone_id = rng.choice([0, 1, 2], size=n_samples, p=[0.25, 0.45, 0.30])
    base_speed_kmh = np.where(zone_id == 0, 55.0, np.where(zone_id == 1, 40.0, 28.0))
    free_flow_min = (distance_km / base_speed_kmh) * 60.0
    hour = rng.integers(0, 24, size=n_samples).astype(float)
    dow = rng.integers(0, 7, size=n_samples).astype(float)
    weather_id = rng.choice([0, 1, 2, 3], size=n_samples, p=[0.60, 0.15, 0.15, 0.10])
    mult = _traffic_multiplier(hour, dow, weather_id, zone_id)
    noise = rng.normal(1.0, 0.08, size=n_samples)
    actual_time_min = np.clip(free_flow_min * mult * noise, 0.5, None)
    is_peak = (((hour >= 8) & (hour <= 11)) | ((hour >= 17) & (hour <= 21))).astype(float)

    X = np.column_stack([
        distance_km,
        free_flow_min,
        hour,
        np.sin(2 * np.pi * hour / 24.0),
        np.cos(2 * np.pi * hour / 24.0),
        dow,
        is_peak,
        weather_id,
        zone_id,
    ])
    return X, actual_time_min


def train_and_save_model(
    model_path: Path = DEFAULT_MODEL_PATH,
    data_path: Path = DEFAULT_NYC_DATA_PATH,
    force_synthetic: bool = False,
) -> ETAMetrics:
    if not force_synthetic and data_path.exists():
        X, y = load_real_nyc_tlc_dataset(data_path)
        source = f"NYC TLC Yellow Taxi Trip Data ({len(X)} clean records)"
    else:
        X, y = generate_synthetic_delhi_ncr_trips(n_samples=8000, seed=42)
        source = "Synthetic Delhi-NCR Corridor Simulation (8,000 trips, fallback)"

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

    model = HistGradientBoostingRegressor(
        max_iter=150,
        max_depth=6,
        learning_rate=0.08,
        random_state=42,
    )
    model.fit(X_train, y_train)

    preds = np.clip(model.predict(X_test), 0.5, None)
    mae = float(mean_absolute_error(y_test, preds))
    rmse = float(math.sqrt(mean_squared_error(y_test, preds)))
    r2 = float(r2_score(y_test, preds))

    metrics = ETAMetrics(
        mae_min=round(mae, 3),
        rmse_min=round(rmse, 3),
        r2=round(r2, 4),
        n_train=len(X_train),
        n_test=len(X_test),
        dataset_source=source,
    )

    model_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "metrics": asdict(metrics)}, model_path)
    return metrics


class ETAPredictor:
    """Lazy-loading singleton wrapper around the trained ETA model."""

    def __init__(self, model_path: Path = DEFAULT_MODEL_PATH):
        self.model_path = model_path
        self._model: Optional[HistGradientBoostingRegressor] = None
        self.metrics: Optional[ETAMetrics] = None

    def ensure_loaded(self) -> None:
        if self._model is not None:
            return
        if not self.model_path.exists():
            self.metrics = train_and_save_model(self.model_path)
        bundle = joblib.load(self.model_path)
        self._model = bundle["model"]
        raw_metrics = bundle.get("metrics")
        if isinstance(raw_metrics, dict):
            self.metrics = ETAMetrics(**raw_metrics)
        else:
            self.metrics = raw_metrics

    @staticmethod
    def infer_zone(distance_km: float) -> str:
        if distance_km >= 18.0:
            return "highway"
        if distance_km >= 6.0:
            return "arterial"
        return "urban_core"

    def predict_batch(
        self,
        distances_km: List[float],
        free_flow_times_min: Optional[List[float]] = None,
        hour_of_day: int = 9,
        day_of_week: int = 1,
        weather: str = "clear",
        zone_types: Optional[List[str]] = None,
    ) -> List[Dict[str, float]]:
        self.ensure_loaded()
        assert self._model is not None

        n = len(distances_km)
        if n == 0:
            return []

        w_id = WEATHER_MAP.get(weather.strip().lower(), 0)
        h = float(max(0, min(23, hour_of_day)))
        d = float(max(0, min(6, day_of_week)))
        is_peak = 1.0 if ((8 <= h <= 11) or (17 <= h <= 21)) else 0.0
        sin_h = math.sin(2 * math.pi * h / 24.0)
        cos_h = math.cos(2 * math.pi * h / 24.0)

        dists = np.asarray(distances_km, dtype=float)
        if zone_types is None:
            z_ids = np.asarray([ZONE_MAP[self.infer_zone(dist)] for dist in dists], dtype=float)
        else:
            z_ids = np.asarray([ZONE_MAP.get(z, 1) for z in zone_types], dtype=float)

        if free_flow_times_min is None:
            base_speed = np.where(z_ids == 0, 50.0, np.where(z_ids == 1, 35.0, 24.0))
            ff_times = (dists / base_speed) * 60.0
        else:
            ff_times = np.asarray(free_flow_times_min, dtype=float)

        X = np.column_stack([
            dists,
            ff_times,
            np.full(n, h),
            np.full(n, sin_h),
            np.full(n, cos_h),
            np.full(n, d),
            np.full(n, is_peak),
            np.full(n, float(w_id)),
            z_ids,
        ])

        pred_times = np.clip(self._model.predict(X), 0.5, None)
        # Apply weather adjustment factor when non-clear weather is requested on real baseline data
        weather_mult = {0: 1.0, 1: 1.06, 2: 1.24, 3: 1.35}.get(w_id, 1.0)
        if self.metrics and "NYC TLC" in self.metrics.dataset_source:
            pred_times = pred_times * weather_mult

        results: List[Dict[str, float]] = []
        for idx in range(n):
            ff = max(0.5, float(ff_times[idx]))
            pt = float(pred_times[idx])
            congestion_factor = round(max(0.8, pt / ff), 3)
            results.append({
                "predicted_time_min": round(pt, 2),
                "free_flow_time_min": round(ff, 2),
                "congestion_factor": congestion_factor,
            })
        return results


eta_predictor = ETAPredictor()


if __name__ == "__main__":
    m = train_and_save_model()
    print(
        f"Trained ETA model ({m.dataset_source}) -> "
        f"MAE: {m.mae_min} min, RMSE: {m.rmse_min} min, R2: {m.r2} "
        f"(train={m.n_train}, test={m.n_test})"
    )
