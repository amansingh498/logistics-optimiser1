import pytest


def test_save_load_list_config_flow(client, sample_valid_scenario):
    scenario_name = "TDD Scenario Test"
    save_payload = {
        "name": scenario_name,
        "nodes": sample_valid_scenario["nodes"],
        "vehicles": sample_valid_scenario["vehicles"],
    }

    # 1. Save config
    res_save = client.post("/save-config", json=save_payload)
    assert res_save.status_code == 200
    assert "saved successfully" in res_save.json()["message"]

    # 2. List configs
    res_list = client.get("/list-configs")
    assert res_list.status_code == 200
    configs = res_list.json()
    assert scenario_name in configs

    # 3. Load config
    res_load = client.get(f"/load-config/{scenario_name}")
    assert res_load.status_code == 200
    loaded = res_load.json()
    assert len(loaded["nodes"]) == len(sample_valid_scenario["nodes"])
    assert len(loaded["vehicles"]) == len(sample_valid_scenario["vehicles"])


def test_save_empty_name_fails(client, sample_valid_scenario):
    save_payload = {
        "name": "   ",
        "nodes": sample_valid_scenario["nodes"],
        "vehicles": sample_valid_scenario["vehicles"],
    }
    res = client.post("/save-config", json=save_payload)
    assert res.status_code == 400


def test_load_nonexistent_config_returns_404(client):
    res = client.get("/load-config/non_existent_scenario_xyz_123")
    assert res.status_code == 404
