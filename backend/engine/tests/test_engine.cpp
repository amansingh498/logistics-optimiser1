#include "test_framework.hpp"
#include <logistics/graph.hpp>
#include <logistics/dijkstra.hpp>
#include <logistics/vrp.hpp>
#include <logistics/vrp_solver.hpp>
#include <cmath>

using namespace logistics;

static Graph create_test_graph() {
    Graph g;
    g.add_node({0, "Central Depot",   NodeType::DEPOT,     28.6139, 77.2090, 0,   0,  0,    1440, 5});
    g.add_node({1, "Warehouse North", NodeType::WAREHOUSE, 28.6500, 77.2100, 0, 200,  360,  1380, 10});
    g.add_node({2, "Customer A",      NodeType::CUSTOMER,  28.6700, 77.2300, 30,  0,  420,  1200, 8});
    g.add_node({3, "Customer B",      NodeType::CUSTOMER,  28.6200, 77.1800, 25,  0,  480,  1020, 6});
    g.add_node({4, "Customer C",      NodeType::CUSTOMER,  28.6800, 77.1900, 40,  0,  540,  1080, 10});
    g.add_node({5, "Customer D",      NodeType::CUSTOMER,  28.5900, 77.1700, 20,  0,  300,  1440, 5});

    int eid = 0;
    auto E = [&](NodeId f, NodeId t, double km, double mins, double cf = 1.0, bool bidir = true) {
        g.add_edge({eid++, f, t, km, mins, cf, bidir});
    };

    E(0, 1,  5.0,  8.0);
    E(0, 2, 12.0, 15.0);
    E(0, 3,  8.0, 10.0);
    E(1, 2,  4.0,  6.0);
    E(1, 4,  9.0, 12.0);
    E(2, 4,  6.0,  8.0);
    E(3, 5,  7.0,  9.0);
    E(4, 5,  5.0,  7.0);

    return g;
}

// ─── 1. Graph Component Unit Tests ──────────────────────────────────────────

TEST_CASE("Graph: Node addition, properties and indexing") {
    Graph g;
    NodeId id0 = g.add_node({0, "Depot", NodeType::DEPOT, 12.34, 56.78, 0.0});
    NodeId id1 = g.add_node({0, "Cust1", NodeType::CUSTOMER, 12.50, 56.90, 15.5});

    ASSERT_EQ(id0, 0);
    ASSERT_EQ(id1, 1);
    ASSERT_EQ(g.node_count(), 2u);

    ASSERT_EQ(g.node(id0).name, "Depot");
    ASSERT_EQ(g.node(id1).name, "Cust1");
    ASSERT_NEAR(g.node(id1).demand, 15.5, 1e-6);
    ASSERT_TRUE(g.has_node(0));
    ASSERT_TRUE(g.has_node(1));
    ASSERT_FALSE(g.has_node(2));
}

TEST_CASE("Graph: Edge addition and directed vs bidirectional") {
    Graph g;
    g.add_node({0, "A", NodeType::DEPOT, 0.0, 0.0});
    g.add_node({1, "B", NodeType::CUSTOMER, 1.0, 1.0});

    // Add directed edge
    g.add_edge({0, 0, 1, 10.0, 15.0, 1.0, false});
    ASSERT_EQ(g.adj(0).size(), 1u);
    ASSERT_EQ(g.adj(1).size(), 0u);

    // Add bidirectional edge
    g.add_edge({1, 1, 0, 12.0, 18.0, 1.0, true});
    ASSERT_EQ(g.adj(1).size(), 1u);
    ASSERT_EQ(g.adj(0).size(), 2u);
}

TEST_CASE("Graph: Invalid node access and edge creation exceptions") {
    Graph g;
    g.add_node({0, "A", NodeType::DEPOT, 0.0, 0.0});

    ASSERT_THROWS(g.node(5), std::out_of_range);
    ASSERT_THROWS(g.adj(5), std::out_of_range);

    // Edge referring to non-existent node
    ASSERT_THROWS(g.add_edge({0, 0, 99, 10.0, 10.0, 1.0, false}), std::invalid_argument);
    ASSERT_THROWS(g.add_edge({1, 99, 0, 10.0, 10.0, 1.0, false}), std::invalid_argument);
}

// ─── 2. Dijkstra Algorithm Unit Tests ───────────────────────────────────────

TEST_CASE("Dijkstra: Single-source shortest path and path reconstruction") {
    Graph g = create_test_graph();
    DijkstraSolver dijk(g);

    auto res = dijk.shortest_path(0, 4);
    ASSERT_TRUE(res.reachable);
    ASSERT_EQ(res.source, 0);
    ASSERT_EQ(res.target, 4);

    // Expected shortest path from 0 to 4: 0 -> 1 -> 2 -> 4 or 0 -> 1 -> 4
    // 0->1 (5km), 1->2 (4km), 2->4 (6km) = 15km
    // 0->1 (5km), 1->4 (9km) = 14km
    ASSERT_NEAR(res.total_distance, 14.0, 1e-6);

    std::vector<NodeId> expected_path = {0, 1, 4};
    ASSERT_EQ(res.path.size(), expected_path.size());
    for (size_t i = 0; i < expected_path.size(); ++i) {
        ASSERT_EQ(res.path[i], expected_path[i]);
    }
}

TEST_CASE("Dijkstra: Multi-objective weighting correctly factors time and cost") {
    Graph g;
    g.add_node({0, "Start", NodeType::DEPOT, 0.0, 0.0});
    g.add_node({1, "End", NodeType::CUSTOMER, 1.0, 1.0});

    // Path 1: Short distance (10km), but slow (60 min)
    g.add_edge({0, 0, 1, 10.0, 60.0, 1.0, false});

    // Path 2 via intermediate node: Longer distance (20km), but highway speed (10 min)
    g.add_node({2, "Highway", NodeType::WAREHOUSE, 0.5, 0.5});
    g.add_edge({1, 0, 2, 10.0, 5.0, 1.0, false});
    g.add_edge({2, 2, 1, 10.0, 5.0, 1.0, false});

    // Weight prioritizing distance: Path 1 should win
    PathWeights w_dist{1.0, 0.0, 0.0};
    DijkstraSolver dijk_dist(g, w_dist);
    auto res_dist = dijk_dist.shortest_path(0, 1);
    ASSERT_NEAR(res_dist.total_distance, 10.0, 1e-6);

    // Weight prioritizing time: Path 2 should win
    PathWeights w_time{0.0, 1.0, 0.0};
    DijkstraSolver dijk_time(g, w_time);
    auto res_time = dijk_time.shortest_path(0, 1);
    ASSERT_NEAR(res_time.total_time, 10.0, 1e-6);
    ASSERT_EQ(res_time.path.size(), 3u); // 0 -> 2 -> 1
}

TEST_CASE("Dijkstra: Disconnected node correctly reported as unreachable with INF") {
    Graph g;
    g.add_node({0, "Island A", NodeType::DEPOT, 0.0, 0.0});
    g.add_node({1, "Island B", NodeType::CUSTOMER, 10.0, 10.0});

    DijkstraSolver dijk(g);
    auto res = dijk.shortest_path(0, 1);
    ASSERT_FALSE(res.reachable);
    ASSERT_TRUE(std::isinf(res.total_cost));
    ASSERT_TRUE(res.path.empty());
}

TEST_CASE("Dijkstra: All-pairs distance matrix consistency") {
    Graph g = create_test_graph();
    DijkstraSolver dijk(g);
    DistanceMatrix dm = dijk.all_pairs();

    ASSERT_EQ(dm.n, static_cast<int>(g.node_count()));
    for (int i = 0; i < dm.n; ++i) {
        ASSERT_NEAR(dm.get_cost(i, i), 0.0, 1e-6);
        ASSERT_NEAR(dm.get_distance(i, i), 0.0, 1e-6);
        ASSERT_NEAR(dm.get_time(i, i), 0.0, 1e-6);
    }
    ASSERT_TRUE(dm.get_distance(0, 1) > 0.0);
    ASSERT_TRUE(dm.get_distance(1, 0) > 0.0);
}

// ─── 3. VRP Solver Unit Tests ───────────────────────────────────────────────

TEST_CASE("VRP: Greedy Nearest-Neighbour respects vehicle capacity bounds") {
    Graph g = create_test_graph();
    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {2, 3}; // Demand 30 + 25 = 55
    // Vehicle capacity 50: Cannot serve both on one route!
    prob.vehicles.push_back({0, "Van-Small", 0, 50.0, 500.0});

    SolverConfig cfg;
    cfg.strategy = RoutingStrategy::GREEDY_ONLY;
    VRPSolver solver(g, cfg);
    VRPSolution sol = solver.solve(prob);

    ASSERT_FALSE(sol.is_complete());
    ASSERT_EQ(sol.unserved_customers, 1);
    ASSERT_EQ(sol.routes.size(), 1u);
    ASSERT_TRUE(sol.routes[0].load <= 50.0);
    ASSERT_TRUE(sol.routes[0].feasible);
}

TEST_CASE("VRP: Vehicle max range limit stops route before exhaustion") {
    Graph g = create_test_graph();
    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {2, 3, 4, 5};
    // Huge capacity (1000) but tiny maximum range (20km total)
    prob.vehicles.push_back({0, "EV-City", 0, 1000.0, 20.0});

    VRPSolver solver(g);
    VRPSolution sol = solver.solve(prob);

    for (const auto& r : sol.routes) {
        ASSERT_TRUE(r.total_distance_km <= 20.0 + 1e-6);
        ASSERT_TRUE(r.feasible);
    }
    ASSERT_TRUE(sol.unserved_customers > 0);
}

TEST_CASE("VRP: Asymmetric 2-Opt verifies directed edge costs before reversal") {
    // Create an asymmetric directed graph where A->B is cheap but B->A is impossible/INF
    Graph g;
    g.add_node({0, "Depot", NodeType::DEPOT, 0.0, 0.0});
    g.add_node({1, "OneWay_1", NodeType::CUSTOMER, 1.0, 0.0, 10.0});
    g.add_node({2, "OneWay_2", NodeType::CUSTOMER, 2.0, 0.0, 10.0});

    // Depot <-> OneWay_1
    g.add_edge({0, 0, 1, 5.0, 5.0, 1.0, true});
    // Depot <-> OneWay_2
    g.add_edge({1, 0, 2, 10.0, 10.0, 1.0, true});
    // Directed OneWay_1 -> OneWay_2 ONLY (reverse is INF!)
    g.add_edge({2, 1, 2, 2.0, 2.0, 1.0, false});

    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {1, 2};
    prob.vehicles.push_back({0, "Truck", 0, 100.0, 200.0});

    SolverConfig cfg;
    cfg.strategy = RoutingStrategy::GREEDY_2OPT;
    VRPSolver solver(g, cfg);
    VRPSolution sol = solver.solve(prob);

    ASSERT_TRUE(sol.is_complete());
    ASSERT_EQ(sol.routes.size(), 1u);
    ASSERT_TRUE(sol.routes[0].feasible);
    // Route must be 0 -> 1 -> 2 -> 0 because 2 -> 1 is impossible (INF)
    std::vector<NodeId> expected = {0, 1, 2, 0};
    ASSERT_EQ(sol.routes[0].stops.size(), expected.size());
    for (size_t i = 0; i < expected.size(); ++i) {
        ASSERT_EQ(sol.routes[0].stops[i], expected[i]);
    }
}

TEST_CASE("VRP: Held-Karp exact DP finds global optimal TSP tour") {
    // 4 points on a 2D line: 0 at x=0, C1 at x=3, C2 at x=1, C3 at x=2
    // Optimal order: 0 -> C2(1) -> C3(2) -> C1(3) -> 0
    Graph g;
    g.add_node({0, "Depot", NodeType::DEPOT, 0.0, 0.0});
    g.add_node({1, "C1", NodeType::CUSTOMER, 3.0, 0.0, 5.0});
    g.add_node({2, "C2", NodeType::CUSTOMER, 1.0, 0.0, 5.0});
    g.add_node({3, "C3", NodeType::CUSTOMER, 2.0, 0.0, 5.0});

    int eid = 0;
    auto add_edge_pair = [&](NodeId u, NodeId v, double d) {
        g.add_edge({eid++, u, v, d, d, 1.0, true});
    };

    add_edge_pair(0, 1, 3.0);
    add_edge_pair(0, 2, 1.0);
    add_edge_pair(0, 3, 2.0);
    add_edge_pair(1, 2, 2.0);
    add_edge_pair(1, 3, 1.0);
    add_edge_pair(2, 3, 1.0);

    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {1, 2, 3};
    prob.vehicles.push_back({0, "Van", 0, 50.0, 200.0});

    SolverConfig cfg;
    cfg.strategy = RoutingStrategy::GREEDY_2OPT;
    VRPSolver solver(g, cfg);
    VRPSolution sol = solver.solve(prob);

    ASSERT_TRUE(sol.is_complete());
    ASSERT_EQ(sol.routes.size(), 1u);
    // Round trip distance must be exactly 1 + 1 + 1 + 3 = 6.0 km
    ASSERT_NEAR(sol.total_distance_km, 6.0, 1e-6);
    ASSERT_TRUE(sol.routes[0].feasible);
}

TEST_CASE("VRP: Open VRP without return to depot") {
    Graph g = create_test_graph();
    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {2, 3};
    prob.return_to_depot = false;
    prob.vehicles.push_back({0, "One-Way", 0, 100.0, 200.0});

    VRPSolver solver(g);
    VRPSolution sol = solver.solve(prob);

    ASSERT_TRUE(sol.is_complete());
    ASSERT_EQ(sol.routes.size(), 1u);
    ASSERT_EQ(sol.routes[0].stops.front(), 0);
    ASSERT_NE(sol.routes[0].stops.back(), 0);
    ASSERT_TRUE(sol.routes[0].feasible);
}

TEST_CASE("VRP: Multi-vehicle load rebalancing maintains fleet feasibility") {
    Graph g = create_test_graph();
    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {2, 3, 4, 5};
    prob.vehicles.push_back({0, "Truck-1", 0, 80.0, 300.0});
    prob.vehicles.push_back({1, "Truck-2", 0, 80.0, 300.0});

    SolverConfig cfg;
    cfg.strategy = RoutingStrategy::GREEDY_2OPT;
    cfg.enable_load_balance = true;

    VRPSolver solver(g, cfg);
    VRPSolution sol = solver.solve(prob);

    ASSERT_TRUE(sol.is_complete());
    for (const auto& r : sol.routes) {
        ASSERT_TRUE(r.feasible);
        ASSERT_TRUE(r.load <= 80.0);
    }
}

TEST_CASE("VRP: Empty vehicle or customer list throws std::invalid_argument") {
    Graph g = create_test_graph();
    VRPSolver solver(g);

    VRPProblem no_vehicles;
    no_vehicles.customers = {2};
    ASSERT_THROWS(solver.solve(no_vehicles), std::invalid_argument);

    VRPProblem no_customers;
    no_customers.vehicles.push_back({0, "Truck", 0, 100.0, 200.0});
    ASSERT_THROWS(solver.solve(no_customers), std::invalid_argument);
}

TEST_CASE("VRPTW: Enforces arrival time windows, waiting, and service durations") {
    Graph g;
    // Depot 0: open [0, 200], service 0
    g.add_node({0, "Depot", NodeType::DEPOT, 0.0, 0.0, 0.0, 0.0, 0.0, 200.0, 0.0});
    // Customer 1: window [40, 60], service 20 min
    g.add_node({1, "Cust1", NodeType::CUSTOMER, 0.1, 0.0, 10.0, 0.0, 40.0, 60.0, 20.0});
    // Customer 2: window [70, 90], service 10 min
    g.add_node({2, "Cust2", NodeType::CUSTOMER, 0.2, 0.0, 10.0, 0.0, 70.0, 90.0, 10.0});

    g.add_edge({0, 0, 1, 10.0, 15.0, 1.0, true});
    g.add_edge({1, 1, 2, 10.0, 15.0, 1.0, true});
    g.add_edge({2, 0, 2, 20.0, 30.0, 1.0, true});

    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {1, 2};
    prob.vehicles.push_back({0, "Van", 0, 100.0, 500.0});

    SolverConfig cfg;
    cfg.strategy = RoutingStrategy::GREEDY_2OPT;
    cfg.respect_time_windows = true;

    VRPSolver solver(g, cfg);
    VRPSolution sol = solver.solve(prob);

    // Depot -> Cust1 (arrives 15, waits until 40, finishes service 60) -> Cust2 (arrives 75 <= 90, finishes 85) -> Depot (arrives 115 <= 200)
    ASSERT_TRUE(sol.is_complete());
    ASSERT_EQ(sol.routes.size(), 1u);
    ASSERT_TRUE(sol.routes[0].feasible);
}

TEST_CASE("VRP: Metaheuristic (Simulated Annealing) matches or improves upon Greedy") {
    Graph g = create_test_graph();
    VRPProblem prob;
    prob.depots = {0};
    prob.customers = {2, 3, 4, 5};
    prob.vehicles.push_back({0, "Truck-1", 0, 80.0, 300.0});
    prob.vehicles.push_back({1, "Truck-2", 0, 80.0, 300.0});

    SolverConfig g_cfg;
    g_cfg.strategy = RoutingStrategy::GREEDY_ONLY;
    VRPSolution g_sol = VRPSolver(g, g_cfg).solve(prob);

    SolverConfig sa_cfg;
    sa_cfg.strategy = RoutingStrategy::METAHEURISTIC;
    VRPSolution sa_sol = VRPSolver(g, sa_cfg).solve(prob);

    ASSERT_TRUE(sa_sol.is_complete());
    ASSERT_TRUE(sa_sol.total_distance_km <= g_sol.total_distance_km + 1e-6);
}

int main() {
    return ::tdd::TestRegistry::instance().run_all();
}
