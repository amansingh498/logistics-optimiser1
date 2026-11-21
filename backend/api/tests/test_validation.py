import pytest


def test_valid_scenario_passes(client, sample_valid_scenario):
    response = client.post("/validate-scenario", json=sample_valid_scenario)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is True
    assert len(data["errors"]) == 0
    assert data["summary"]["depots"] == 1
    assert data["summary"]["orders"] == 3
    assert data["summary"]["vehicles"] == 2


def test_missing_depot_fails_validation(client, sample_valid_scenario):
    scenario = {
        "nodes": [n for n in sample_valid_scenario["nodes"] if n["type"] != "DEPOT"],
        "vehicles": sample_valid_scenario["vehicles"],
    }
    response = client.post("/validate-scenario", json=scenario)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is False
    assert any("depot is required" in err for err in data["errors"])


def test_missing_customers_fails_validation(client, sample_valid_scenario):
    scenario = {
        "nodes": [n for n in sample_valid_scenario["nodes"] if n["type"] == "DEPOT"],
        "vehicles": sample_valid_scenario["vehicles"],
    }
    response = client.post("/validate-scenario", json=scenario)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is False
    assert any("customer/order is required" in err for err in data["errors"])


def test_vehicle_referencing_nonexistent_depot_fails(client, sample_valid_scenario):
    scenario = {
        "nodes": sample_valid_scenario["nodes"],
        "vehicles": [
            {"id": 0, "name": "Ghost Truck", "depot_id": 999, "capacity": 50.0, "max_range_km": 100.0}
        ],
    }
    response = client.post("/validate-scenario", json=scenario)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is False
    assert any("depot_id 999 does not exist" in err for err in data["errors"])


def test_duplicate_node_ids_fails(client, sample_valid_scenario):
    nodes = list(sample_valid_scenario["nodes"])
    nodes.append({"id": 0, "name": "Duplicate Depot", "type": "DEPOT", "lat": 28.0, "lon": 77.0, "demand": 0.0})
    scenario = {"nodes": nodes, "vehicles": sample_valid_scenario["vehicles"]}

    response = client.post("/validate-scenario", json=scenario)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is False
    assert any("Duplicate location id 0" in err for err in data["errors"])


def test_demand_exceeding_fleet_capacity_warns(client, sample_valid_scenario):
    nodes = list(sample_valid_scenario["nodes"])
    nodes[1]["demand"] = 5000.0  # Huge demand
    scenario = {"nodes": nodes, "vehicles": sample_valid_scenario["vehicles"]}

    response = client.post("/validate-scenario", json=scenario)
    assert response.status_code == 200
    data = response.json()
    assert len(data["warnings"]) > 0
    assert any("exceeds" in w for w in data["warnings"])
