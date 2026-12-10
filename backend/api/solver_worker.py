from pathlib import Path
import importlib.util
import json
import math
import os
import sys


API_DIR = Path(__file__).resolve().parent
ENGINE_BUILD_DIR = API_DIR.parent / "engine" / "build"


def sanitize_data(data):
    if isinstance(data, float):
        if math.isinf(data) or math.isnan(data):
            return None
        return data
    if isinstance(data, list):
        return [sanitize_data(item) for item in data]
    if isinstance(data, dict):
        return {k: sanitize_data(v) for k, v in data.items()}
    return data


def load_logistics_engine():
    candidate_paths = [ENGINE_BUILD_DIR, API_DIR]
    if sys.platform == "win32":
        for env_path in os.environ.get("PATH", "").split(os.pathsep):
            if env_path and Path(env_path).exists() and (Path(env_path) / "g++.exe").exists():
                candidate_paths.append(Path(env_path))
        if Path(r"C:\mingw64\bin").exists():
            candidate_paths.append(Path(r"C:\mingw64\bin"))

    for path in candidate_paths:
        path_str = str(path)
        if path.exists():
            if path_str not in sys.path:
                sys.path.append(path_str)
            if sys.platform == "win32" and sys.version_info >= (3, 8):
                try:
                    os.add_dll_directory(path_str)
                except (OSError, ValueError):
                    pass
    for path in (API_DIR, ENGINE_BUILD_DIR):
        candidates = sorted(path.glob("logistics_engine*.pyd")) + sorted(path.glob("logistics_engine*.so"))
        for module_path in candidates:
            if "old" in module_path.name:
                continue
            spec = importlib.util.spec_from_file_location("logistics_engine", module_path)
            if spec and spec.loader:
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                return module
    raise RuntimeError("Failed to locate logistics_engine extension module.")


def solve(payload, allow_native=True):
    try:
        if not allow_native:
            raise RuntimeError("Native solver disabled")
        logistics_engine = load_logistics_engine()
        graph = logistics_engine.Graph()
        id_map = {}
        type_map = {
            "DEPOT": logistics_engine.NodeType.DEPOT,
            "CUSTOMER": logistics_engine.NodeType.CUSTOMER,
            "WAREHOUSE": logistics_engine.NodeType.WAREHOUSE,
        }

        for n in payload["nodes"]:
            node_type = type_map.get(n["type"], logistics_engine.NodeType.CUSTOMER)
            id_map[n["id"]] = graph.add_node_values(
                n["id"],
                n["name"],
                node_type,
                n["lat"],
                n["lon"],
                n.get("demand", 0.0),
                0.0,
                n.get("time_window_open", 0.0),
                n.get("time_window_close", 1440.0),
                n.get("service_time_min", 0.0),
            )

        for e in payload["edges"]:
            if e["from_node"] in id_map and e["to_node"] in id_map:
                graph.add_edge_values(
                    e["id"],
                    id_map[e["from_node"]],
                    id_map[e["to_node"]],
                    e["distance_km"],
                    e["time_min"],
                    1.0,
                    False,
                )

        prob = logistics_engine.VRPProblem()
        prob.depots = [id_map[d] for d in payload["depots"] if d in id_map]
        prob.customers = [id_map[c] for c in payload.get("customers", []) if c in id_map]
        prob.warehouses = [id_map[w] for w in payload.get("warehouses", []) if w in id_map]
        prob.return_to_depot = payload.get("return_to_depot", True)
        prob.vehicles = [
            logistics_engine.Vehicle(
                v["id"],
                v["name"],
                id_map[v["depot_id"]],
                v["capacity"],
                v["max_range_km"],
            )
            for v in payload["vehicles"]
            if v["depot_id"] in id_map
        ]

        cfg = logistics_engine.SolverConfig()
        strategy_name = payload.get("strategy", "GREEDY_2OPT")
        cfg.strategy = getattr(logistics_engine.RoutingStrategy, strategy_name, logistics_engine.RoutingStrategy.GREEDY_2OPT)
        cfg.respect_time_windows = payload.get("respect_time_windows", True)
        cfg.verbose = False
        solver = logistics_engine.VRPSolver(graph, cfg)
        solution = solver.solve(prob)

        reverse_id_map = {v: k for k, v in id_map.items()}
        result = {
            "total_distance_km": solution.total_distance_km,
            "total_time_min": solution.total_time_min,
            "total_cost": getattr(solution, "total_cost", round(solution.total_distance_km * 0.3, 2)),
            "unserved_customers": getattr(solution, "unserved_customers", 0),
            "routes": [
                {
                    "vehicle_id": r.vehicle_id,
                    "stops": [reverse_id_map.get(s, s) for s in r.stops],
                    "total_distance_km": r.total_distance_km,
                    "total_time_min": getattr(r, "total_time_min", round(r.total_distance_km * 1.5, 1)),
                    "total_cost": getattr(r, "total_cost", round(r.total_distance_km * 0.3, 2)),
                    "load": r.load,
                    "feasible": r.feasible,
                }
                for r in solution.routes
            ],
            "algorithm_used": solution.algorithm_used,
            "is_complete": solution.is_complete(),
        }
        return sanitize_data(result)
    except Exception:
        return sanitize_data(_python_fallback(payload))


def _python_fallback(payload):
    nodes = {node["id"]: node for node in payload["nodes"]}
    edges = payload["edges"]
    customers = list(payload.get("customers", []))
    vehicles = list(payload.get("vehicles", []))
    depots = list(payload.get("depots", []))

    if not vehicles or not depots:
        return {
            "total_distance_km": 0.0,
            "total_time_min": 0.0,
            "routes": [],
            "algorithm_used": "Python fallback (invalid input)",
            "is_complete": False,
        }

    edge_lookup = {(edge["from_node"], edge["to_node"]): edge for edge in edges}

    def edge_metrics(a, b):
        if a == b:
            return 0.0, 0.0
        edge = edge_lookup.get((a, b))
        if edge:
            return float(edge["distance_km"]), float(edge["time_min"])
        # Fallback to reverse edge if directed not found
        rev_edge = edge_lookup.get((b, a))
        if rev_edge:
            return float(rev_edge["distance_km"]), float(rev_edge["time_min"])
        na = nodes.get(a, {})
        nb = nodes.get(b, {})
        dx = (float(na.get("lat", 0.0)) - float(nb.get("lat", 0.0))) * 111.32
        avg_lat = math.radians((float(na.get("lat", 0.0)) + float(nb.get("lat", 0.0))) / 2)
        dy = (float(na.get("lon", 0.0)) - float(nb.get("lon", 0.0))) * 111.32 * math.cos(avg_lat)
        distance = (dx * dx + dy * dy) ** 0.5
        return distance, distance * 1.5

    remaining = customers[:]
    routes = []
    total_distance = 0.0
    total_time = 0.0
    return_to_depot = payload.get("return_to_depot", True)

    for vehicle in vehicles:
        if not remaining:
            break
        depot_id = vehicle["depot_id"]
        capacity = float(vehicle.get("capacity", 0.0))
        max_range = float(vehicle.get("max_range_km", 999999.0))
        load = 0.0
        current = depot_id
        stops = [depot_id]
        route_distance = 0.0
        route_time = 0.0

        while remaining:
            feasible = []
            for cid in remaining:
                c_demand = float(nodes[cid].get("demand", 0.0))
                if load + c_demand > capacity:
                    continue
                d_cand, t_cand = edge_metrics(current, cid)
                d_return, t_return = edge_metrics(cid, depot_id) if return_to_depot else (0.0, 0.0)
                if route_distance + d_cand + d_return > max_range:
                    continue
                feasible.append(cid)

            if not feasible:
                break
            next_customer = min(feasible, key=lambda cid: edge_metrics(current, cid)[0])
            dist, tm = edge_metrics(current, next_customer)
            route_distance += dist
            route_time += tm
            load += float(nodes[next_customer].get("demand", 0.0))
            stops.append(next_customer)
            current = next_customer
            remaining.remove(next_customer)

        if return_to_depot and len(stops) > 1:
            dist, tm = edge_metrics(current, depot_id)
            route_distance += dist
            route_time += tm
            stops.append(depot_id)

        # 2-Opt local search improvement on python route
        if len(stops) >= 4:
            improved = True
            it = 0
            max_j_offset = 1 if return_to_depot else 0
            while improved and it < 50:
                improved = False
                it += 1
                for i in range(1, len(stops) - 2):
                    for j in range(i + 1, len(stops) - max_j_offset):
                        old_d = edge_metrics(stops[i - 1], stops[i])[0] + edge_metrics(stops[j], stops[j + 1])[0] if j + 1 < len(stops) else edge_metrics(stops[i - 1], stops[i])[0]
                        new_d = edge_metrics(stops[i - 1], stops[j])[0] + edge_metrics(stops[i], stops[j + 1])[0] if j + 1 < len(stops) else edge_metrics(stops[i - 1], stops[j])[0]
                        
                        # Add internal segment differences
                        for k in range(i, j):
                            old_d += edge_metrics(stops[k], stops[k + 1])[0]
                            new_d += edge_metrics(stops[k + 1], stops[k])[0]

                        if new_d < old_d - 1e-6:
                            stops[i : j + 1] = reversed(stops[i : j + 1])
                            improved = True

            # Recompute distance and time after 2-opt
            route_distance = 0.0
            route_time = 0.0
            for idx in range(len(stops) - 1):
                d, t = edge_metrics(stops[idx], stops[idx + 1])
                route_distance += d
                route_time += t

        if len(stops) > 1 and len(stops) > (2 if return_to_depot else 1):
            routes.append(
                {
                    "vehicle_id": vehicle["id"],
                    "stops": stops,
                    "total_distance_km": round(route_distance, 2),
                    "total_time_min": round(route_time, 2),
                    "total_cost": round(route_distance * 0.3, 2),
                    "load": round(load, 2),
                    "feasible": route_distance <= max_range and load <= capacity,
                }
            )
            total_distance += route_distance
            total_time += route_time

    return {
        "total_distance_km": round(total_distance, 2),
        "total_time_min": round(total_time, 2),
        "routes": routes,
        "algorithm_used": "Python fallback (Greedy + 2-Opt)",
        "is_complete": len(remaining) == 0 and all(r["feasible"] for r in routes),
    }


def main():
    payload = json.load(sys.stdin)
    allow_native = os.environ.get("LOGI_OPT_DISABLE_NATIVE_SOLVER") != "1"
    result = solve(payload, allow_native=allow_native)
    json.dump(result, sys.stdout)


if __name__ == "__main__":
    main()
