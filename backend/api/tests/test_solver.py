import pytest
import solver_worker


def test_solve_vrp_endpoint(client, sample_solver_payload):
    response = client.post("/solve", json=sample_solver_payload)
    assert response.status_code == 200
    data = response.json()
    assert "total_distance_km" in data
    assert "routes" in data
    assert len(data["routes"]) > 0
    assert data["is_complete"] is True
    assert data["total_distance_km"] > 0
    assert "execution_time_ms" in data


def test_compare_vrp_endpoint(client, sample_solver_payload):
    response = client.post("/compare", json=sample_solver_payload)
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, list)
    assert len(data) == 2
    res_greedy, res_opt = data[0], data[1]
    assert res_opt["total_distance_km"] <= res_greedy["total_distance_km"] + 1e-4
    assert res_opt["is_complete"] is True


def test_solve_invalid_scenario_returns_400(client, sample_solver_payload):
    # Remove depot
    payload = dict(sample_solver_payload)
    payload["nodes"] = [n for n in payload["nodes"] if n["type"] != "DEPOT"]
    response = client.post("/solve", json=payload)
    assert response.status_code == 400


def test_python_fallback_solver_direct(sample_solver_payload):
    result = solver_worker.solve(sample_solver_payload, allow_native=False)
    assert result["is_complete"] is True
    assert result["total_distance_km"] > 0
    assert "Python fallback" in result["algorithm_used"]
    assert len(result["routes"]) > 0
