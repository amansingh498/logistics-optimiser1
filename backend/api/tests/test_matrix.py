import pytest


def test_straight_line_matrix(client, sample_valid_scenario):
    payload = {
        "nodes": sample_valid_scenario["nodes"],
        "provider": "straight_line",
        "fallback": True,
    }
    response = client.post("/distance-matrix", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["provider"] == "straight_line"
    # For 4 nodes, directed edges without self-loops = 4 * 3 = 12 edges
    assert len(data["edges"]) == 12
    for edge in data["edges"]:
        assert edge["distance_km"] > 0
        assert edge["time_min"] > 0
        assert edge["from_node"] != edge["to_node"]


def test_matrix_less_than_two_nodes(client):
    payload = {
        "nodes": [{"id": 0, "name": "Solo Depot", "type": "DEPOT", "lat": 28.0, "lon": 77.0, "demand": 0.0}],
        "provider": "straight_line",
    }
    response = client.post("/distance-matrix", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["edges"] == []
    assert len(data["warnings"]) > 0


def test_invalid_provider_returns_400(client, sample_valid_scenario):
    payload = {
        "nodes": sample_valid_scenario["nodes"],
        "provider": "teleportation",
    }
    response = client.post("/distance-matrix", json=payload)
    assert response.status_code == 400
