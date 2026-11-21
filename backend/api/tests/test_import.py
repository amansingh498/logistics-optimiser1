import base64
import pytest


def test_import_data_csv(client):
    depots_csv = "id,name,lat,lon\n0,Main Depot,28.6139,77.2090\n"
    orders_csv = "id,name,lat,lon,demand\n1,Customer 1,28.65,77.21,15.0\n"
    vehicles_csv = "id,name,depot_id,capacity,max_range_km\n0,Van Alpha,0,80.0,300.0\n"

    payload = {
        "depots": {
            "filename": "depots.csv",
            "content_base64": base64.b64encode(depots_csv.encode("utf-8")).decode("utf-8"),
        },
        "orders": {
            "filename": "orders.csv",
            "content_base64": base64.b64encode(orders_csv.encode("utf-8")).decode("utf-8"),
        },
        "vehicles": {
            "filename": "vehicles.csv",
            "content_base64": base64.b64encode(vehicles_csv.encode("utf-8")).decode("utf-8"),
        },
    }

    response = client.post("/import-data", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert len(data["nodes"]) == 2  # 1 depot + 1 order
    assert len(data["vehicles"]) == 1
    assert data["nodes"][0]["type"] == "DEPOT"
    assert data["nodes"][1]["type"] == "CUSTOMER"


def test_import_data_invalid_base64(client):
    payload = {
        "depots": {
            "filename": "depots.csv",
            "content_base64": "invalid!@#$base64",
        }
    }
    response = client.post("/import-data", json=payload)
    assert response.status_code == 400


def test_import_data_unsupported_extension(client):
    payload = {
        "depots": {
            "filename": "depots.pdf",
            "content_base64": base64.b64encode(b"hello").decode("utf-8"),
        }
    }
    response = client.post("/import-data", json=payload)
    assert response.status_code == 400
    assert "only .csv and .xlsx" in response.json()["detail"]
