def test_predict_eta_peak_vs_offpeak(client):
    res_peak = client.post(
        "/predict-eta",
        json={
            "distances_km": [10.0, 25.0],
            "hour_of_day": 9,
            "day_of_week": 1,
            "weather": "rain",
        },
    )
    assert res_peak.status_code == 200
    peak_data = res_peak.json()
    assert len(peak_data["predictions"]) == 2
    assert peak_data["model_metrics"]["r2"] > 0.50

    res_night = client.post(
        "/predict-eta",
        json={
            "distances_km": [10.0, 25.0],
            "hour_of_day": 23,
            "day_of_week": 6,
            "weather": "clear",
        },
    )
    assert res_night.status_code == 200
    night_data = res_night.json()

    assert peak_data["predictions"][0]["predicted_time_min"] > night_data["predictions"][0]["predicted_time_min"]


def test_distance_matrix_with_ml_eta(client):
    nodes = [
        {"id": 0, "name": "Hub", "type": "DEPOT", "lat": 28.61, "lon": 77.20, "demand": 0},
        {"id": 1, "name": "Stop", "type": "CUSTOMER", "lat": 28.68, "lon": 77.28, "demand": 15},
    ]
    res = client.post(
        "/distance-matrix",
        json={
            "nodes": nodes,
            "provider": "straight_line",
            "use_ml_eta": True,
            "departure_hour": 18,
            "weather": "fog",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ml_eta_applied"] is True
    assert len(body["edges"]) == 2
    assert body["edges"][0]["congestion_factor"] > 1.0


def test_optimize_endpoint_with_metaheuristic_and_time_windows(client):
    nodes = [
        {"id": 0, "name": "Depot", "type": "DEPOT", "lat": 28.61, "lon": 77.20, "demand": 0, "time_window_open": 0, "time_window_close": 1440},
        {"id": 1, "name": "C1", "type": "CUSTOMER", "lat": 28.64, "lon": 77.22, "demand": 20, "time_window_open": 0, "time_window_close": 600, "service_time_min": 10},
        {"id": 2, "name": "C2", "type": "CUSTOMER", "lat": 28.67, "lon": 77.25, "demand": 25, "time_window_open": 0, "time_window_close": 600, "service_time_min": 10},
    ]
    edges = [
        {"id": 0, "from_node": 0, "to_node": 1, "distance_km": 4.0, "time_min": 8.0},
        {"id": 1, "from_node": 1, "to_node": 0, "distance_km": 4.0, "time_min": 8.0},
        {"id": 2, "from_node": 1, "to_node": 2, "distance_km": 5.0, "time_min": 10.0},
        {"id": 3, "from_node": 2, "to_node": 1, "distance_km": 5.0, "time_min": 10.0},
        {"id": 4, "from_node": 0, "to_node": 2, "distance_km": 8.0, "time_min": 16.0},
        {"id": 5, "from_node": 2, "to_node": 0, "distance_km": 8.0, "time_min": 16.0},
    ]
    vehicles = [{"id": 0, "name": "Van", "depot_id": 0, "capacity": 60, "max_range_km": 200}]

    res = client.post(
        "/optimize",
        json={
            "nodes": nodes,
            "edges": edges,
            "vehicles": vehicles,
            "depots": [0],
            "customers": [1, 2],
            "warehouses": [],
            "strategy": "METAHEURISTIC",
            "respect_time_windows": True,
        },
    )
    assert res.status_code == 200
    sol = res.json()
    assert sol["is_complete"] is True
    assert len(sol["routes"]) == 1
