import pytest
from main import (
    routes_geometry,
    RoutesGeometryRequest,
    RouteLegQuery,
    NodeModel,
    _format_maneuver_instruction,
    _straight_line_route,
)


def test_format_maneuver_instruction():
    step1 = {
        "maneuver": {"type": "turn", "modifier": "left"},
        "name": "MG Road",
        "distance": 450.0,
    }
    assert _format_maneuver_instruction(step1) == "Turn left onto MG Road"

    step2 = {
        "maneuver": {"type": "depart"},
        "name": "",
        "distance": 0.0,
    }
    assert _format_maneuver_instruction(step2) == "Depart from stop"

    step3 = {
        "maneuver": {"type": "arrive"},
        "name": "",
        "distance": 0.0,
    }
    assert _format_maneuver_instruction(step3) == "Arrive at destination"


def test_straight_line_route():
    stops = [
        NodeModel(id=0, name="Depot", type="DEPOT", lat=28.6139, lon=77.2090),
        NodeModel(id=1, name="Customer 1", type="CUSTOMER", lat=28.6320, lon=77.2195),
        NodeModel(id=0, name="Depot", type="DEPOT", lat=28.6139, lon=77.2090),
    ]
    coords, dist_km, dur_min, steps = _straight_line_route(stops)
    assert len(coords) == 3
    assert coords[0] == [28.6139, 77.2090]
    assert coords[1] == [28.6320, 77.2195]
    assert dist_km > 0
    assert dur_min > 0
    assert len(steps) == 2


def test_routes_geometry_straight_line():
    req = RoutesGeometryRequest(
        routes=[
            RouteLegQuery(
                vehicle_id=1,
                stops=[
                    NodeModel(id=0, name="Depot", type="DEPOT", lat=28.6139, lon=77.2090),
                    NodeModel(id=1, name="Customer 1", type="CUSTOMER", lat=28.6320, lon=77.2195),
                    NodeModel(id=0, name="Depot", type="DEPOT", lat=28.6139, lon=77.2090),
                ],
            )
        ],
        provider="straight_line",
    )
    res = routes_geometry(req)
    assert len(res.routes) == 1
    route_geo = res.routes[0]
    assert route_geo.vehicle_id == 1
    assert route_geo.provider == "straight_line"
    assert len(route_geo.coordinates) == 3
    assert route_geo.coordinates[0] == [28.6139, 77.2090]
    assert route_geo.distance_km > 0
    assert route_geo.duration_min > 0
    assert len(route_geo.steps) == 2


def test_routes_geometry_osrm_fallback_offline():
    req = RoutesGeometryRequest(
        routes=[
            RouteLegQuery(
                vehicle_id=2,
                stops=[
                    NodeModel(id=0, name="Depot", type="DEPOT", lat=28.6139, lon=77.2090),
                    NodeModel(id=2, name="Customer 2", type="CUSTOMER", lat=28.5355, lon=77.3910),
                    NodeModel(id=0, name="Depot", type="DEPOT", lat=28.6139, lon=77.2090),
                ],
            )
        ],
        provider="osrm",
    )
    res = routes_geometry(req)
    assert len(res.routes) == 1
    route_geo = res.routes[0]
    assert route_geo.vehicle_id == 2
    assert route_geo.provider in ("osrm", "straight_line_fallback")
    assert len(route_geo.coordinates) >= 3
    assert route_geo.distance_km > 0


def test_routes_geometry_empty():
    req = RoutesGeometryRequest(routes=[], provider="straight_line")
    res = routes_geometry(req)
    assert res.routes == []
