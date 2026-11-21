import pytest
from fastapi.testclient import TestClient
import sys
from pathlib import Path

# Ensure api directory is in sys.path
API_DIR = Path(__file__).resolve().parent.parent
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from main import app, SessionLocal, Base, engine, SavedConfig


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    Base.metadata.create_all(bind=engine)
    yield
    # Clean up test database entries if needed


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def sample_valid_scenario():
    return {
        "nodes": [
            {"id": 0, "name": "Central Depot", "type": "DEPOT", "lat": 28.61, "lon": 77.20, "demand": 0.0},
            {"id": 1, "name": "Customer 1", "type": "CUSTOMER", "lat": 28.67, "lon": 77.23, "demand": 30.0},
            {"id": 2, "name": "Customer 2", "type": "CUSTOMER", "lat": 28.62, "lon": 77.18, "demand": 25.0},
            {"id": 3, "name": "Customer 3", "type": "CUSTOMER", "lat": 28.68, "lon": 77.19, "demand": 35.0},
        ],
        "vehicles": [
            {"id": 0, "name": "Van 1", "depot_id": 0, "capacity": 100.0, "max_range_km": 200.0},
            {"id": 1, "name": "Van 2", "depot_id": 0, "capacity": 50.0, "max_range_km": 150.0},
        ],
    }


@pytest.fixture
def sample_solver_payload(sample_valid_scenario):
    nodes = sample_valid_scenario["nodes"]
    edges = []
    eid = 0
    for u in nodes:
        for v in nodes:
            if u["id"] != v["id"]:
                dx = (u["lat"] - v["lat"]) * 111.0
                dy = (u["lon"] - v["lon"]) * 111.0
                d = (dx * dx + dy * dy) ** 0.5
                edges.append({
                    "id": eid,
                    "from_node": u["id"],
                    "to_node": v["id"],
                    "distance_km": round(max(1.0, d), 2),
                    "time_min": round(max(1.0, d * 1.5), 2),
                })
                eid += 1

    return {
        "nodes": nodes,
        "edges": edges,
        "depots": [0],
        "customers": [1, 2, 3],
        "warehouses": [],
        "vehicles": sample_valid_scenario["vehicles"],
        "return_to_depot": True,
        "w_distance": 1.0,
        "w_time": 0.5,
        "w_cost": 0.3,
    }
