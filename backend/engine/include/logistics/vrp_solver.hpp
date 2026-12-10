#pragma once
#include <logistics/vrp.hpp>
#include <functional>

namespace logistics {

// ─── VRP Solver (DAA Focused) ───────────────────────────────────────────────
//
// Algorithmic Paradigms Used:
//  1. Single-Source Shortest Path (SSSP): Dijkstra's Algorithm [O(E log V)]
//  2. Greedy Strategy: Nearest-Neighbour Construction [O(N²)]
//  3. Dynamic Programming: Held-Karp Algorithm for TSP Route Optimization [O(2ⁿ n²)]
//  4. Local Search / Iterative Improvement: 2-opt Optimization [O(N²)]
//
// This solver strictly follows standard Design and Analysis of Algorithms (DAA)
// techniques to find a feasible solution for the Vehicle Routing Problem.
// ─────────────────────────────────────────────────────────────────────────────

enum class RoutingStrategy {
    GREEDY_ONLY,
    GREEDY_2OPT,
    METAHEURISTIC
};

struct SolverConfig {
    RoutingStrategy strategy = RoutingStrategy::GREEDY_2OPT;
    int    max_2opt_iterations = 100;   // per route
    int    sa_iterations       = 2500;  // base SA iterations (scales with N)
    double time_budget_ms      = 0.0;   // optional wall-clock time budget (0 = iteration cap)
    double sa_initial_temp     = 50.0;
    double sa_cooling_rate     = 0.997;
    bool   enable_load_balance = true;
    bool   respect_time_windows = true;
    bool   verbose             = false;
};

class VRPSolver {
public:
    VRPSolver(const Graph& graph, SolverConfig cfg = {});

    // Main entry point
    VRPSolution solve(const VRPProblem& problem);

    // Expose the distance matrix (useful for debugging / REST layer)
    const DistanceMatrix& distance_matrix() const { return dm_; }

private:
    // ── Phase 1: initial solution ─────────────────────────────────────────
    VRPSolution nearest_neighbour(const VRPProblem& prob);

    // ── Phase 2: improvement ──────────────────────────────────────────────
    void two_opt(Route& route, const VRPProblem& prob);
    
    // Dynamic Programming: Held-Karp for optimal TSP sequence in short routes
    void held_karp(Route& route, const VRPProblem& prob, const Vehicle* vehicle = nullptr);

    void load_balance(VRPSolution& sol, const VRPProblem& prob);
    void simulated_annealing(VRPSolution& sol, const VRPProblem& prob);
    void insert_unserved(VRPSolution& sol, std::vector<NodeId>& unvisited, const VRPProblem& prob);

    // ── Helpers ───────────────────────────────────────────────────────────
    double route_cost(const Route& r) const;
    void   compute_route_metrics(Route& r) const;
    bool   check_time_window(const Route& r, const VRPProblem& prob) const;
    bool   check_vehicle_range(const Route& r, const Vehicle& v) const;
    void   verify_route_feasibility(Route& r, const Vehicle& v, const VRPProblem& prob) const;

    const Vehicle* find_vehicle(const VRPProblem& prob, VehicleId vid) const;

    const Graph&   graph_;
    SolverConfig   cfg_;
    DistanceMatrix dm_;
};

} // namespace logistics
