"""
Solomon VRPTW (25- & 100-customer) & Google OR-Tools Benchmark Suite.

Evaluates RouteForge's C++17 engine strategies:
  - GREEDY_ONLY (Nearest-Neighbor baseline)
  - GREEDY_2OPT (2-Opt + Held-Karp DP + Inter-Route Relocation)
  - METAHEURISTIC (Scaled Simulated Annealing + Route Elimination + 2-Opt + Held-Karp DP)

against:
  - Google OR-Tools (PATH_CHEAPEST_ARC + GUIDED_LOCAL_SEARCH) at equal time budget
  - Published Solomon best-known optimal solutions (minimizing vehicles first, then distance)

Also runs 10..200-stop scalability benchmarks.
"""

from __future__ import annotations

from pathlib import Path
import importlib.util
import math
import os
import sys
import time
from typing import Any, Dict, List, Optional, Tuple


ROOT_DIR = Path(__file__).resolve().parents[2]
API_DIR = ROOT_DIR / "backend" / "api"
ENGINE_BUILD_DIR = ROOT_DIR / "backend" / "engine" / "build"
DATA_DIR = Path(__file__).resolve().parent / "data"


def load_engine():
    if sys.platform == "win32":
        for p in (Path(r"C:\mingw64\bin"), ENGINE_BUILD_DIR, API_DIR):
            if p.exists():
                try:
                    os.add_dll_directory(str(p))
                except (OSError, ValueError):
                    pass
    for directory in (ENGINE_BUILD_DIR, API_DIR):
        candidates = sorted(directory.glob("logistics_engine*.pyd")) + sorted(directory.glob("logistics_engine*.so"))
        for pyd in candidates:
            if "old" in pyd.name:
                continue
            spec = importlib.util.spec_from_file_location("logistics_engine", pyd)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                return mod
    raise RuntimeError("logistics_engine native module not found. Build C++ engine first.")


def parse_solomon_txt(path: Path, max_customers: Optional[int] = None) -> Tuple[List[Tuple[int, float, float, float, float, float, float]], float, int]:
    lines = path.read_text(encoding="utf-8").splitlines()
    n_veh, cap = 25, 200.0
    rows: List[Tuple[int, float, float, float, float, float, float]] = []
    reading_customers = False

    for i, raw in enumerate(lines):
        s = raw.strip()
        if not s:
            continue
        if s.startswith("NUMBER") and i + 1 < len(lines):
            parts = lines[i + 1].split()
            if len(parts) >= 2:
                n_veh = int(parts[0])
                cap = float(parts[1])
        if s.startswith("CUST NO."):
            reading_customers = True
            continue
        if reading_customers:
            parts = s.split()
            if len(parts) >= 7:
                nid = int(parts[0])
                x, y = float(parts[1]), float(parts[2])
                demand = float(parts[3])
                ready, due, service = float(parts[4]), float(parts[5]), float(parts[6])
                rows.append((nid, x, y, demand, ready, due, service))
                if max_customers is not None and len(rows) >= max_customers + 1:
                    break
    return rows, cap, n_veh


KNOWN_OPTIMAL = {
    "C101-25": {"vehicles": 3, "distance": 191.3},
    "R101-25": {"vehicles": 8, "distance": 617.1},
    "C101-100": {"vehicles": 10, "distance": 828.94},
    "R101-100": {"vehicles": 19, "distance": 1650.80},
    "RC101-100": {"vehicles": 14, "distance": 1696.95},
}


def build_solomon_problem(eng, rows, capacity: float, max_vehicles: int):
    g = eng.Graph()
    id_map = {}
    for nid, x, y, demand, ready, due, service in rows:
        ntype = eng.NodeType.DEPOT if nid == 0 else eng.NodeType.CUSTOMER
        id_map[nid] = g.add_node_values(
            nid, f"N{nid}", ntype, float(y), float(x), float(demand), 0.0, float(ready), float(due), float(service)
        )

    eid = 0
    for i in range(len(rows)):
        for j in range(i + 1, len(rows)):
            ni, nj = rows[i], rows[j]
            dist = math.hypot(ni[1] - nj[1], ni[2] - nj[2])
            g.add_edge_values(eid, id_map[ni[0]], id_map[nj[0]], dist, dist, 1.0, True)
            eid += 1

    prob = eng.VRPProblem()
    prob.depots = [id_map[0]]
    prob.customers = [id_map[r[0]] for r in rows[1:]]
    prob.return_to_depot = True
    prob.vehicles = [
        eng.Vehicle(vid, f"V{vid}", id_map[0], capacity, 10000.0)
        for vid in range(max_vehicles)
    ]
    return g, prob


def solve_with_ortools(rows, capacity: float, max_vehicles: int, time_limit_ms: int = 500) -> Optional[Dict[str, Any]]:
    try:
        from ortools.constraint_solver import pywrapcp, routing_enums_pb2
    except ImportError:
        return None

    t0 = time.perf_counter()
    n = len(rows)
    SCALE = 100  # preserve 2 decimal places in integer routing model

    manager = pywrapcp.RoutingIndexManager(n, max_vehicles, 0)
    routing = pywrapcp.RoutingModel(manager)

    dist_matrix = [
        [int(round(math.hypot(rows[i][1] - rows[j][1], rows[i][2] - rows[j][2]) * SCALE)) for j in range(n)]
        for i in range(n)
    ]

    def distance_cb(from_idx, to_idx):
        return dist_matrix[manager.IndexToNode(from_idx)][manager.IndexToNode(to_idx)]

    transit_idx = routing.RegisterTransitCallback(distance_cb)
    routing.SetArcCostEvaluatorOfAllVehicles(transit_idx)

    # Hierarchical objective: penalize each used vehicle (Solomon standard)
    routing.SetFixedCostOfAllVehicles(1000 * SCALE)

    def demand_cb(from_idx):
        return int(round(rows[manager.IndexToNode(from_idx)][3]))

    demand_idx = routing.RegisterUnaryTransitCallback(demand_cb)
    routing.AddDimensionWithVehicleCapacity(demand_idx, 0, [int(round(capacity))] * max_vehicles, True, "Capacity")

    def time_cb(from_idx, to_idx):
        fn = manager.IndexToNode(from_idx)
        tn = manager.IndexToNode(to_idx)
        return dist_matrix[fn][tn] + int(round(rows[fn][6] * SCALE))

    time_idx = routing.RegisterTransitCallback(time_cb)
    horizon = int(round(rows[0][5] * SCALE))
    routing.AddDimension(time_idx, horizon, horizon, False, "Time")
    time_dim = routing.GetDimensionOrDie("Time")
    for idx, r in enumerate(rows):
        index = manager.NodeToIndex(idx)
        time_dim.CumulVar(index).SetRange(int(round(r[4] * SCALE)), int(round(r[5] * SCALE)))

    search_params = pywrapcp.DefaultRoutingSearchParameters()
    search_params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    search_params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    search_params.time_limit.FromMilliseconds(time_limit_ms)

    solution = routing.SolveWithParameters(search_params)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    if not solution:
        return {"vehicles": 0, "distance": None, "time_ms": round(elapsed_ms, 2)}

    total_dist = 0.0
    used_veh = 0
    for v in range(max_vehicles):
        index = routing.Start(v)
        route_nodes = []
        while not routing.IsEnd(index):
            route_nodes.append(manager.IndexToNode(index))
            prev = index
            index = solution.Value(routing.NextVar(index))
            total_dist += math.hypot(
                rows[manager.IndexToNode(prev)][1] - rows[manager.IndexToNode(index)][1],
                rows[manager.IndexToNode(prev)][2] - rows[manager.IndexToNode(index)][2],
            )
        if len(route_nodes) > 1:
            used_veh += 1

    return {"vehicles": used_veh, "distance": round(total_dist, 2), "time_ms": round(elapsed_ms, 2)}


def run_solomon_suite(eng, time_budget_ms: float = 500.0) -> List[Dict[str, Any]]:
    specs = [
        ("C101-25", DATA_DIR / "C101.txt", 25, 25),
        ("R101-25", DATA_DIR / "R101.txt", 25, 25),
        ("C101-100", DATA_DIR / "C101.txt", None, 25),
        ("R101-100", DATA_DIR / "R101.txt", None, 25),
        ("RC101-100", DATA_DIR / "RC101.txt", None, 25),
    ]
    results = []
    for name, path, max_c, n_veh in specs:
        if not path.exists():
            continue
        rows, cap, file_veh = parse_solomon_txt(path, max_c)
        n_veh = max(n_veh, file_veh)
        g, prob = build_solomon_problem(eng, rows, cap, n_veh)
        opt = KNOWN_OPTIMAL[name]

        row_res: Dict[str, Any] = {"dataset": name, "optimal": opt}
        for strat_name in ("GREEDY_ONLY", "GREEDY_2OPT", "METAHEURISTIC"):
            cfg = eng.SolverConfig()
            cfg.strategy = getattr(eng.RoutingStrategy, strat_name)
            cfg.respect_time_windows = True
            if strat_name == "METAHEURISTIC":
                cfg.time_budget_ms = time_budget_ms
            t0 = time.perf_counter()
            sol = eng.VRPSolver(g, cfg).solve(prob)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            gap_pct = ((sol.total_distance_km - opt["distance"]) / opt["distance"]) * 100.0
            veh_diff = len(sol.routes) - opt["vehicles"]
            row_res[strat_name] = {
                "distance": round(sol.total_distance_km, 2),
                "vehicles": len(sol.routes),
                "veh_diff": veh_diff,
                "unserved": sol.unserved_customers,
                "gap_pct": round(gap_pct, 2),
                "time_ms": round(elapsed_ms, 2),
            }

        ort = solve_with_ortools(rows, cap, n_veh, time_limit_ms=int(time_budget_ms))
        if ort and ort["distance"] is not None:
            ort["gap_pct"] = round(((ort["distance"] - opt["distance"]) / opt["distance"]) * 100.0, 2)
            ort["veh_diff"] = ort["vehicles"] - opt["vehicles"]
        row_res["OR_TOOLS"] = ort
        results.append(row_res)
    return results


def run_scale_benchmark(eng, stop_counts: List[int] = [10, 25, 50, 100, 200], time_budget_ms: float = 500.0) -> List[Dict[str, Any]]:
    import random
    rng = random.Random(42)
    results = []

    for n in stop_counts:
        g = eng.Graph()
        depot_id = g.add_node_values(0, "Depot", eng.NodeType.DEPOT, 28.61, 77.20, 0.0, 0.0, 0.0, 1440.0, 0.0)
        cust_ids = []
        coords = [(28.61, 77.20)]

        for i in range(1, n + 1):
            lat = 28.50 + rng.random() * 0.30
            lon = 77.05 + rng.random() * 0.35
            demand = float(rng.choice([5, 10, 15, 20]))
            cid = g.add_node_values(i, f"C{i}", eng.NodeType.CUSTOMER, lat, lon, demand, 0.0, 0.0, 1440.0, 5.0)
            cust_ids.append(cid)
            coords.append((lat, lon))

        eid = 0
        for i in range(len(coords)):
            for j in range(i + 1, len(coords)):
                dx = (coords[i][0] - coords[j][0]) * 111.32
                dy = (coords[i][1] - coords[j][1]) * 111.32 * math.cos(math.radians(28.61))
                dist = math.hypot(dx, dy)
                g.add_edge_values(eid, i, j, dist, dist * 1.5, 1.0, True)
                eid += 1

        n_vehicles = max(4, (n // 8) + 2)
        prob = eng.VRPProblem()
        prob.depots = [depot_id]
        prob.customers = cust_ids
        prob.return_to_depot = True
        prob.vehicles = [eng.Vehicle(v, f"V{v}", depot_id, 150.0, 500.0) for v in range(n_vehicles)]

        row: Dict[str, Any] = {"stops": n}
        for strat_name in ("GREEDY_ONLY", "GREEDY_2OPT", "METAHEURISTIC"):
            cfg = eng.SolverConfig()
            cfg.strategy = getattr(eng.RoutingStrategy, strat_name)
            if strat_name == "METAHEURISTIC":
                cfg.time_budget_ms = time_budget_ms
            t0 = time.perf_counter()
            sol = eng.VRPSolver(g, cfg).solve(prob)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            row[strat_name] = {
                "distance_km": round(sol.total_distance_km, 2),
                "vehicles": len(sol.routes),
                "unserved": sol.unserved_customers,
                "time_ms": round(elapsed_ms, 2),
            }

        g_dist = row["GREEDY_ONLY"]["distance_km"]
        m_dist = row["METAHEURISTIC"]["distance_km"]
        row["savings_pct"] = round(((m_dist - g_dist) / g_dist) * 100.0, 2) if g_dist > 0 else 0.0
        results.append(row)

    return results


if __name__ == "__main__":
    engine = load_engine()
    print("=== Solomon VRPTW Benchmarks (500ms equal time budget) ===")
    solomon_res = run_solomon_suite(engine, time_budget_ms=500.0)
    for item in solomon_res:
        print(item)
    print("\n=== Scale Benchmarks (10..200 stops, 500ms time budget) ===")
    for item in run_scale_benchmark(engine, time_budget_ms=500.0):
        print(item)
