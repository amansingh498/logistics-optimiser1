#include <logistics/vrp_solver.hpp>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <iostream>
#include <random>
#include <stdexcept>
#include <unordered_set>
#include <numeric>
#include <map>

namespace logistics {

// ─── Constructor ─────────────────────────────────────────────────────────────

VRPSolver::VRPSolver(const Graph& graph, SolverConfig cfg)
    : graph_(graph), cfg_(std::move(cfg))
{
    // Algorithmic Base: Single-Source Shortest Path (SSSP)
    // We use Dijkstra's algorithm to compute the distance matrix.
    // Complexity: O(V * (E + V log V)) for all-pairs.
    DijkstraSolver dijk(graph_);
    dm_ = dijk.all_pairs();

    if (cfg_.verbose)
        std::cout << "[DAA Solver] Distance matrix computed using Dijkstra.\n";
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const Vehicle* VRPSolver::find_vehicle(const VRPProblem& prob, VehicleId vid) const {
    for (const auto& v : prob.vehicles) {
        if (v.id == vid) return &v;
    }
    return nullptr;
}

double VRPSolver::route_cost(const Route& r) const {
    double total = 0.0;
    for (std::size_t i = 0; i + 1 < r.stops.size(); ++i) {
        Cost c = dm_.get_cost(r.stops[i], r.stops[i + 1]);
        if (c >= INF) return INF;
        total += c;
    }
    return total;
}

// ─── Compute aggregate metrics for a route ───────────────────────────────────

void VRPSolver::compute_route_metrics(Route& r) const {
    r.total_distance_km = 0.0;
    r.total_time_min    = 0.0;
    r.total_cost        = 0.0;
    bool valid = true;

    for (std::size_t i = 0; i + 1 < r.stops.size(); ++i) {
        NodeId a = r.stops[i], b = r.stops[i + 1];
        Cost c = dm_.get_cost(a, b);
        if (c >= INF) {
            valid = false;
        }
        r.total_distance_km += dm_.get_distance(a, b);
        r.total_time_min    += dm_.get_time(a, b);
        r.total_cost        += c;
    }

    if (!valid) {
        r.feasible = false;
    }
}

// ─── Range check ─────────────────────────────────────────────────────────────

bool VRPSolver::check_vehicle_range(const Route& r, const Vehicle& v) const {
    double dist = 0.0;
    for (std::size_t i = 0; i + 1 < r.stops.size(); ++i) {
        double d = dm_.get_distance(r.stops[i], r.stops[i + 1]);
        if (d >= INF) return false;
        dist += d;
    }
    return dist <= v.max_range_km + 1e-6;
}

// ─── Full route verification ─────────────────────────────────────────────────

void VRPSolver::verify_route_feasibility(Route& r, const Vehicle& v, const VRPProblem& prob) const {
    compute_route_metrics(r);

    if (r.total_cost >= INF || r.total_distance_km >= INF) {
        r.feasible = false;
        return;
    }

    // Check capacity
    double load = 0.0;
    for (std::size_t i = 0; i < r.stops.size(); ++i) {
        NodeId node_id = r.stops[i];
        if (graph_.node(node_id).type == NodeType::CUSTOMER) {
            load += graph_.node(node_id).demand;
        }
    }
    r.load = load;
    if (load > v.capacity + 1e-6) {
        r.feasible = false;
        return;
    }

    // Check range
    if (r.total_distance_km > v.max_range_km + 1e-6) {
        r.feasible = false;
        return;
    }

    // Check time windows if enabled
    if (cfg_.respect_time_windows && !check_time_window(r, prob)) {
        r.feasible = false;
        return;
    }

    r.feasible = true;
}

// ─── Time-window feasibility check ───────────────────────────────────────────

bool VRPSolver::check_time_window(const Route& r, const VRPProblem& prob) const {
    (void)prob;
    if (r.stops.empty()) return true;

    double clock = graph_.node(r.stops.front()).time_window_open;
    for (std::size_t i = 0; i + 1 < r.stops.size(); ++i) {
        NodeId a = r.stops[i], b = r.stops[i + 1];
        Cost time_ab = dm_.get_time(a, b);
        if (time_ab >= INF) return false;

        double arrival = clock + time_ab;
        const Node& nb = graph_.node(b);
        if (arrival > nb.time_window_close + 1e-6) return false;

        double service_start = std::max(arrival, nb.time_window_open);
        clock = service_start + nb.service_time_min;
    }
    return true;
}

// ─── Algorithmic Phase 1: Greedy Construction ────────────────────────────────
//
// Paradigm: Greedy Choice Property
// Technique: Nearest Neighbour Heuristic with Capacity, Range & Reachability
// Complexity: O(Vehicles * Customers²)

VRPSolution VRPSolver::nearest_neighbour(const VRPProblem& prob) {
    VRPSolution sol;
    sol.algorithm_used = "Greedy-Construction + 2-Opt (DAA)";

    std::unordered_set<NodeId> unvisited(prob.customers.begin(),
                                          prob.customers.end());

    for (const Vehicle& v : prob.vehicles) {
        if (unvisited.empty()) break;

        Route route;
        route.vehicle_id = v.id;
        route.stops.push_back(v.depot_id);

        NodeId current = v.depot_id;
        double load    = 0.0;
        double current_dist = 0.0;

        while (!unvisited.empty()) {
            NodeId best      = -1;
            Cost   best_cost = INF;

            // Greedy choice: pick closest unvisited customer satisfying capacity & range
            for (NodeId c : unvisited) {
                double demand = graph_.node(c).demand;
                if (load + demand > v.capacity + 1e-6) continue;

                Cost cost_to_c = dm_.get_cost(current, c);
                if (cost_to_c >= INF) continue;

                double dist_to_c = dm_.get_distance(current, c);
                double return_dist = prob.return_to_depot ? dm_.get_distance(c, v.depot_id) : 0.0;
                if (prob.return_to_depot && dm_.get_cost(c, v.depot_id) >= INF) continue;

                // Check range limit
                if (current_dist + dist_to_c + return_dist > v.max_range_km + 1e-6) continue;

                // Time window check (if enabled)
                if (cfg_.respect_time_windows) {
                    Route test_r = route;
                    test_r.stops.push_back(c);
                    if (prob.return_to_depot) test_r.stops.push_back(v.depot_id);
                    if (!check_time_window(test_r, prob)) continue;
                }

                if (cost_to_c < best_cost) {
                    best_cost = cost_to_c;
                    best      = c;
                }
            }

            if (best == -1) break;

            route.stops.push_back(best);
            load += graph_.node(best).demand;
            current_dist += dm_.get_distance(current, best);
            unvisited.erase(best);
            current = best;
        }

        // If no customer could be served by this vehicle, skip emitting empty route
        if (route.stops.size() == 1) {
            continue;
        }

        if (prob.return_to_depot) {
            if (dm_.get_cost(current, v.depot_id) < INF) {
                route.stops.push_back(v.depot_id);
            } else {
                route.feasible = false;
            }
        }

        route.load = load;
        verify_route_feasibility(route, v, prob);
        sol.routes.push_back(std::move(route));
    }

    sol.unserved_customers = static_cast<int>(unvisited.size());
    return sol;
}

// ─── Algorithmic Phase 2: Iterative Improvement (2-opt) ──────────────────────
//
// Paradigm: Local Search / Optimization
// Technique: Edge-Exchange (Asymmetric & Directed Graph Aware)
// Complexity: O(Iterations * N²)

void VRPSolver::two_opt(Route& route, const VRPProblem& prob) {
    auto& stops = route.stops;
    if (stops.size() < 4) return;

    const Vehicle* v = find_vehicle(prob, route.vehicle_id);
    bool improved = true;
    int iterations = 0;
    int max_j_offset = prob.return_to_depot ? 1 : 0;

    while (improved && iterations < cfg_.max_2opt_iterations) {
        improved = false;
        ++iterations;

        for (int i = 1; i < (int)stops.size() - 2; ++i) {
            for (int j = i + 1; j < (int)stops.size() - max_j_offset; ++j) {
                Cost old_boundary = dm_.get_cost(stops[i - 1], stops[i]);
                Cost new_boundary = dm_.get_cost(stops[i - 1], stops[j]);
                if (new_boundary >= INF) continue;

                // Asymmetric segment cost evaluation:
                // old: (s_i -> s_{i+1} -> ... -> s_j)
                // new: (s_j -> s_{j-1} -> ... -> s_i)
                Cost old_seg = 0.0;
                Cost new_seg = 0.0;
                bool seg_valid = true;

                for (int k = i; k < j; ++k) {
                    Cost fwd = dm_.get_cost(stops[k], stops[k + 1]);
                    Cost rev = dm_.get_cost(stops[k + 1], stops[k]);
                    if (rev >= INF) {
                        seg_valid = false;
                        break;
                    }
                    old_seg += fwd;
                    new_seg += rev;
                }
                if (!seg_valid) continue;

                if (j + 1 < (int)stops.size()) {
                    Cost fwd_end = dm_.get_cost(stops[j], stops[j + 1]);
                    Cost new_end = dm_.get_cost(stops[i], stops[j + 1]);
                    if (new_end >= INF) continue;
                    old_boundary += fwd_end;
                    new_boundary += new_end;
                }

                Cost d_current = old_boundary + old_seg;
                Cost d_new = new_boundary + new_seg;

                if (d_new < d_current - 1e-9) {
                    std::reverse(stops.begin() + i, stops.begin() + j + 1);

                    bool feasible = true;
                    if (cfg_.respect_time_windows && !check_time_window(route, prob)) {
                        feasible = false;
                    }
                    if (feasible && v && !check_vehicle_range(route, *v)) {
                        feasible = false;
                    }

                    if (!feasible) {
                        std::reverse(stops.begin() + i, stops.begin() + j + 1);
                    } else {
                        improved = true;
                        if (cfg_.verbose) {
                            std::cout << "[2-Opt] Improvement: " << d_current << " -> " << d_new << "\n";
                        }
                    }
                }
            }
        }
    }

    if (v) {
        verify_route_feasibility(route, *v, prob);
    } else {
        compute_route_metrics(route);
    }
}

// ─── Algorithmic Phase 3: Dynamic Programming (Held-Karp) ────────────────────
//
// Paradigm: Dynamic Programming (Optimal Substructure)
// Technique: Held-Karp Algorithm for exact TSP optimization on route clusters
// Complexity: O(2ⁿ * n²) - Used for routes with 2 <= n <= 12 stops

void VRPSolver::held_karp(Route& route, const VRPProblem& prob, const Vehicle* vehicle) {
    auto& stops = route.stops;
    if (stops.size() < 4) return;

    int first_cust = 1;
    int last_cust = prob.return_to_depot ? static_cast<int>(stops.size()) - 2 : static_cast<int>(stops.size()) - 1;
    int m = last_cust - first_cust + 1;

    // Exact TSP via Held-Karp DP for small stop counts
    if (m < 2 || m > 12) return;

    NodeId start_depot = stops.front();
    NodeId end_depot = prob.return_to_depot ? stops.back() : -1;

    std::vector<NodeId> customers(stops.begin() + first_cust, stops.begin() + last_cust + 1);

    int num_states = 1 << m;
    std::vector<std::vector<Cost>> dp(num_states, std::vector<Cost>(m, INF));
    std::vector<std::vector<int>> parent(num_states, std::vector<int>(m, -1));

    // Base cases: start depot -> customer i
    for (int i = 0; i < m; ++i) {
        Cost c = dm_.get_cost(start_depot, customers[i]);
        if (c < INF) {
            dp[1 << i][i] = c;
        }
    }

    // DP transitions
    for (int mask = 1; mask < num_states; ++mask) {
        for (int u = 0; u < m; ++u) {
            if (!(mask & (1 << u))) continue;
            Cost cur_c = dp[mask][u];
            if (cur_c >= INF) continue;

            for (int v = 0; v < m; ++v) {
                if (mask & (1 << v)) continue;
                Cost edge_c = dm_.get_cost(customers[u], customers[v]);
                if (edge_c >= INF) continue;

                int next_mask = mask | (1 << v);
                Cost cand_c = cur_c + edge_c;
                if (cand_c < dp[next_mask][v]) {
                    dp[next_mask][v] = cand_c;
                    parent[next_mask][v] = u;
                }
            }
        }
    }

    // Close tour back to depot
    int full_mask = num_states - 1;
    int best_last = -1;
    Cost best_total = INF;

    for (int u = 0; u < m; ++u) {
        if (dp[full_mask][u] >= INF) continue;
        Cost closing_cost = prob.return_to_depot ? dm_.get_cost(customers[u], end_depot) : 0.0;
        if (closing_cost >= INF) continue;

        Cost total = dp[full_mask][u] + closing_cost;
        if (total < best_total) {
            best_total = total;
            best_last = u;
        }
    }

    if (best_last == -1) return;

    Cost current_cost = route_cost(route);
    if (best_total >= current_cost - 1e-9) return;

    // Reconstruct optimal tour sequence
    std::vector<int> order;
    order.reserve(m);
    int curr_mask = full_mask;
    int curr_node = best_last;

    while (curr_node != -1) {
        order.push_back(curr_node);
        int p = parent[curr_mask][curr_node];
        curr_mask ^= (1 << curr_node);
        curr_node = p;
    }
    std::reverse(order.begin(), order.end());

    std::vector<NodeId> new_stops;
    new_stops.reserve(stops.size());
    new_stops.push_back(start_depot);
    for (int idx : order) {
        new_stops.push_back(customers[idx]);
    }
    if (prob.return_to_depot) {
        new_stops.push_back(end_depot);
    }

    Route cand_route = route;
    cand_route.stops = new_stops;

    bool feasible = true;
    if (cfg_.respect_time_windows && !check_time_window(cand_route, prob)) {
        feasible = false;
    }
    if (feasible && vehicle && !check_vehicle_range(cand_route, *vehicle)) {
        feasible = false;
    }

    if (feasible) {
        route.stops = std::move(new_stops);
        if (vehicle) {
            verify_route_feasibility(route, *vehicle, prob);
        } else {
            compute_route_metrics(route);
        }
        if (cfg_.verbose) {
            std::cout << "[Held-Karp DP] Tour optimized from " << current_cost << " to " << best_total << "\n";
        }
    }
}

// ─── Load Rebalancing ────────────────────────────────────────────────────────

void VRPSolver::load_balance(VRPSolution& sol, const VRPProblem& prob) {
    if (sol.routes.size() < 2) return;

    bool improved = true;
    for (int iter = 0; iter < 40 && improved; ++iter) {
        improved = false;

        // Try relocating any customer from route a to route b if it reduces cost or empties a route
        for (size_t a = 0; a < sol.routes.size(); ++a) {
            Route& ra = sol.routes[a];
            const Vehicle* va = find_vehicle(prob, ra.vehicle_id);
            if (!va || ra.stops.size() <= 2) continue;

            int a_start = 1;
            int a_end = prob.return_to_depot ? (int)ra.stops.size() - 2 : (int)ra.stops.size() - 1;

            for (int p = a_start; p <= a_end; ++p) {
                NodeId cust = ra.stops[p];
                if (graph_.node(cust).type != NodeType::CUSTOMER) continue;
                double demand = graph_.node(cust).demand;

                for (size_t b = 0; b < sol.routes.size(); ++b) {
                    if (a == b) continue;
                    Route& rb = sol.routes[b];
                    const Vehicle* vb = find_vehicle(prob, rb.vehicle_id);
                    if (!vb || rb.load + demand > vb->capacity + 1e-6) continue;

                    int b_end = prob.return_to_depot ? (int)rb.stops.size() - 1 : (int)rb.stops.size();
                    for (int ins = 1; ins <= b_end; ++ins) {
                        Route test_a = ra;
                        Route test_b = rb;

                        test_a.stops.erase(test_a.stops.begin() + p);
                        test_b.stops.insert(test_b.stops.begin() + ins, cust);

                        verify_route_feasibility(test_a, *va, prob);
                        verify_route_feasibility(test_b, *vb, prob);

                        if (test_a.feasible && test_b.feasible) {
                            Cost old_cost = ra.total_cost + rb.total_cost;
                            Cost new_cost = test_a.total_cost + test_b.total_cost;

                            bool empties_a = (test_a.stops.size() <= 2);
                            if (new_cost < old_cost - 1e-4 || empties_a) {
                                ra = std::move(test_a);
                                rb = std::move(test_b);
                                two_opt(ra, prob);
                                two_opt(rb, prob);
                                improved = true;
                                break;
                            }
                        }
                    }
                    if (improved) break;
                }
                if (improved) break;
            }
            if (improved) break;
        }

        // Prune any empty routes that have no customers
        sol.routes.erase(
            std::remove_if(sol.routes.begin(), sol.routes.end(), [&](const Route& r) {
                int cust_count = 0;
                for (NodeId sid : r.stops) {
                    if (graph_.node(sid).type == NodeType::CUSTOMER) cust_count++;
                }
                return cust_count == 0;
            }),
            sol.routes.end()
        );
    }
}

// ─── Insert Unserved Customers (Cheapest Feasible Insertion) ─────────────────

void VRPSolver::insert_unserved(VRPSolution& sol, std::vector<NodeId>& unvisited, const VRPProblem& prob) {
    if (unvisited.empty()) return;

    // Track used vehicles
    std::unordered_set<VehicleId> used_vehicles;
    for (const auto& r : sol.routes) {
        used_vehicles.insert(r.vehicle_id);
    }

    bool inserted_any = true;
    while (inserted_any && !unvisited.empty()) {
        inserted_any = false;

        for (auto it = unvisited.begin(); it != unvisited.end();) {
            NodeId cust = *it;
            double demand = graph_.node(cust).demand;

            int best_route_idx = -1;
            int best_pos = -1;
            Cost best_delta = INF;

            // 1. Try inserting into existing routes
            for (int r_idx = 0; r_idx < (int)sol.routes.size(); ++r_idx) {
                const Route& r = sol.routes[r_idx];
                const Vehicle* v = find_vehicle(prob, r.vehicle_id);
                if (!v || r.load + demand > v->capacity + 1e-6) continue;

                int max_pos = prob.return_to_depot ? (int)r.stops.size() - 1 : (int)r.stops.size();
                for (int pos = 1; pos <= max_pos; ++pos) {
                    Route cand = r;
                    cand.stops.insert(cand.stops.begin() + pos, cust);
                    verify_route_feasibility(cand, *v, prob);
                    if (cand.feasible) {
                        Cost delta = cand.total_cost - r.total_cost;
                        if (delta < best_delta) {
                            best_delta = delta;
                            best_route_idx = r_idx;
                            best_pos = pos;
                        }
                    }
                }
            }

            if (best_route_idx != -1) {
                Route& target = sol.routes[best_route_idx];
                const Vehicle* v = find_vehicle(prob, target.vehicle_id);
                target.stops.insert(target.stops.begin() + best_pos, cust);
                if (v) verify_route_feasibility(target, *v, prob);
                it = unvisited.erase(it);
                inserted_any = true;
                continue;
            }

            // 2. Try spawning a route on an unused vehicle
            bool spawned = false;
            for (const Vehicle& v : prob.vehicles) {
                if (used_vehicles.count(v.id)) continue;
                if (demand > v.capacity + 1e-6) continue;

                Route cand;
                cand.vehicle_id = v.id;
                cand.stops.push_back(v.depot_id);
                cand.stops.push_back(cust);
                if (prob.return_to_depot) cand.stops.push_back(v.depot_id);
                verify_route_feasibility(cand, v, prob);
                if (cand.feasible) {
                    used_vehicles.insert(v.id);
                    sol.routes.push_back(std::move(cand));
                    it = unvisited.erase(it);
                    inserted_any = true;
                    spawned = true;
                    break;
                }
            }
            if (!spawned) {
                ++it;
            }
        }
    }
    sol.unserved_customers = static_cast<int>(unvisited.size());
}

// ─── Algorithmic Phase 4: Metaheuristic (Simulated Annealing) ──────────────────
//
// Paradigm: Metaheuristic Local Search (Relocate + Swap + Intra-Route 2-Opt)
// Escapes local minima using Metropolis acceptance criterion exp(-delta / T).

void VRPSolver::simulated_annealing(VRPSolution& sol, const VRPProblem& prob) {
    if (sol.routes.empty()) return;

    // Hierarchical Solomon objective: minimize vehicle count first, then route cost
    constexpr double VEHICLE_PENALTY = 1000.0;
    auto compute_total_obj = [&](const VRPSolution& s) -> double {
        double c = 0.0;
        for (const auto& r : s.routes) c += r.total_cost;
        c += VEHICLE_PENALTY * static_cast<double>(s.routes.size());
        return c;
    };

    auto try_eliminate_smallest_route = [&](VRPSolution& s) -> bool {
        if (s.routes.size() <= 1) return false;
        // Find route with fewest customers
        int smallest_idx = -1;
        std::size_t min_stops = std::numeric_limits<std::size_t>::max();
        for (int i = 0; i < (int)s.routes.size(); ++i) {
            if (s.routes[i].stops.size() < min_stops) {
                min_stops = s.routes[i].stops.size();
                smallest_idx = i;
            }
        }
        if (smallest_idx == -1) return false;

        VRPSolution trial = s;
        Route victim = trial.routes[smallest_idx];
        trial.routes.erase(trial.routes.begin() + smallest_idx);

        for (NodeId sid : victim.stops) {
            if (graph_.node(sid).type != NodeType::CUSTOMER) continue;
            double demand = graph_.node(sid).demand;
            int best_r = -1;
            int best_pos = -1;
            Cost best_delta = INF;

            for (int r_idx = 0; r_idx < (int)trial.routes.size(); ++r_idx) {
                const Route& r = trial.routes[r_idx];
                const Vehicle* v = find_vehicle(prob, r.vehicle_id);
                if (!v || r.load + demand > v->capacity + 1e-6) continue;
                int max_pos = prob.return_to_depot ? (int)r.stops.size() - 1 : (int)r.stops.size();
                for (int pos = 1; pos <= max_pos; ++pos) {
                    Route cand = r;
                    cand.stops.insert(cand.stops.begin() + pos, sid);
                    verify_route_feasibility(cand, *v, prob);
                    if (cand.feasible) {
                        Cost delta = cand.total_cost - r.total_cost;
                        if (delta < best_delta) {
                            best_delta = delta;
                            best_r = r_idx;
                            best_pos = pos;
                        }
                    }
                }
            }
            if (best_r == -1) return false; // cannot eliminate this route
            Route& target = trial.routes[best_r];
            const Vehicle* tv = find_vehicle(prob, target.vehicle_id);
            target.stops.insert(target.stops.begin() + best_pos, sid);
            if (tv) verify_route_feasibility(target, *tv, prob);
        }

        s = std::move(trial);
        return true;
    };

    try_eliminate_smallest_route(sol);

    VRPSolution current = sol;
    VRPSolution best = sol;
    double current_obj = compute_total_obj(current);
    double best_obj = current_obj;

    std::mt19937 rng(42);
    std::uniform_real_distribution<double> prob_dist(0.0, 1.0);

    int scaled_iters = std::max(cfg_.sa_iterations, 150 * static_cast<int>(prob.customers.size()));
    bool use_time_budget = cfg_.time_budget_ms > 0.0;
    int max_iters = use_time_budget ? 1000000 : scaled_iters;
    double cooling = use_time_budget
        ? cfg_.sa_cooling_rate
        : std::pow(0.05 / std::max(1.0, cfg_.sa_initial_temp), 1.0 / std::max(1, scaled_iters));

    double temp = cfg_.sa_initial_temp;
    auto t_start = std::chrono::steady_clock::now();

    for (int iter = 0; iter < max_iters; ++iter) {
        if (use_time_budget && (iter & 31) == 0) {
            double elapsed_ms = std::chrono::duration<double, std::milli>(
                std::chrono::steady_clock::now() - t_start
            ).count();
            if (elapsed_ms >= cfg_.time_budget_ms) break;
        }
        if (!use_time_budget && temp <= 0.05) break;
        if (current.routes.empty()) break;

        if ((iter % 150) == 75 && current.routes.size() >= 2) {
            if (try_eliminate_smallest_route(current)) {
                current_obj = compute_total_obj(current);
                if (current_obj < best_obj - 1e-6) {
                    best_obj = current_obj;
                    best = current;
                }
                continue;
            }
        }

        int num_routes = static_cast<int>(current.routes.size());
        int move_type = (num_routes >= 2) ? static_cast<int>(rng() % 3) : 2;

        if (move_type == 0 && num_routes >= 2) {
            // Inter-route Relocate: move 1 customer from route a to route b
            int a = static_cast<int>(rng() % num_routes);
            int b = static_cast<int>(rng() % num_routes);
            if (a == b) continue;

            Route& ra = current.routes[a];
            Route& rb = current.routes[b];
            int a_end = prob.return_to_depot ? (int)ra.stops.size() - 2 : (int)ra.stops.size() - 1;
            if (a_end < 1) continue;

            int p = 1 + static_cast<int>(rng() % a_end);
            NodeId cust = ra.stops[p];
            if (graph_.node(cust).type != NodeType::CUSTOMER) continue;

            const Vehicle* va = find_vehicle(prob, ra.vehicle_id);
            const Vehicle* vb = find_vehicle(prob, rb.vehicle_id);
            if (!va || !vb) continue;
            if (rb.load + graph_.node(cust).demand > vb->capacity + 1e-6) continue;

            int b_end = prob.return_to_depot ? (int)rb.stops.size() - 1 : (int)rb.stops.size();
            int ins = 1 + static_cast<int>(rng() % b_end);

            Route test_a = ra;
            Route test_b = rb;
            test_a.stops.erase(test_a.stops.begin() + p);
            test_b.stops.insert(test_b.stops.begin() + ins, cust);

            verify_route_feasibility(test_a, *va, prob);
            verify_route_feasibility(test_b, *vb, prob);
            if (!test_a.feasible || !test_b.feasible) continue;

            bool empties_a = (test_a.stops.size() <= (prob.return_to_depot ? 2u : 1u));
            double delta = (test_a.total_cost + test_b.total_cost) - (ra.total_cost + rb.total_cost);
            if (empties_a) delta -= VEHICLE_PENALTY;

            if (delta < -1e-6 || prob_dist(rng) < std::exp(-delta / std::max(0.05, temp))) {
                ra = std::move(test_a);
                rb = std::move(test_b);
                if (empties_a) {
                    current.routes.erase(current.routes.begin() + a);
                }
                current_obj = compute_total_obj(current);
                if (current_obj < best_obj - 1e-6) {
                    best_obj = current_obj;
                    best = current;
                }
            }
        } else if (move_type == 1 && num_routes >= 2) {
            // Inter-route Swap: swap 1 customer between route a and route b
            int a = static_cast<int>(rng() % num_routes);
            int b = static_cast<int>(rng() % num_routes);
            if (a == b) continue;

            Route& ra = current.routes[a];
            Route& rb = current.routes[b];
            int a_end = prob.return_to_depot ? (int)ra.stops.size() - 2 : (int)ra.stops.size() - 1;
            int b_end = prob.return_to_depot ? (int)rb.stops.size() - 2 : (int)rb.stops.size() - 1;
            if (a_end < 1 || b_end < 1) continue;

            int pa = 1 + static_cast<int>(rng() % a_end);
            int pb = 1 + static_cast<int>(rng() % b_end);
            NodeId ca = ra.stops[pa];
            NodeId cb = rb.stops[pb];
            if (graph_.node(ca).type != NodeType::CUSTOMER || graph_.node(cb).type != NodeType::CUSTOMER) continue;

            const Vehicle* va = find_vehicle(prob, ra.vehicle_id);
            const Vehicle* vb = find_vehicle(prob, rb.vehicle_id);
            if (!va || !vb) continue;

            Route test_a = ra;
            Route test_b = rb;
            std::swap(test_a.stops[pa], test_b.stops[pb]);

            verify_route_feasibility(test_a, *va, prob);
            verify_route_feasibility(test_b, *vb, prob);
            if (!test_a.feasible || !test_b.feasible) continue;

            double delta = (test_a.total_cost + test_b.total_cost) - (ra.total_cost + rb.total_cost);
            if (delta < -1e-6 || prob_dist(rng) < std::exp(-delta / std::max(0.05, temp))) {
                ra = std::move(test_a);
                rb = std::move(test_b);
                current_obj = compute_total_obj(current);
                if (current_obj < best_obj - 1e-6) {
                    best_obj = current_obj;
                    best = current;
                }
            }
        } else {
            // Intra-route 2-Opt reversal move
            int a = static_cast<int>(rng() % num_routes);
            Route& ra = current.routes[a];
            int a_end = prob.return_to_depot ? (int)ra.stops.size() - 2 : (int)ra.stops.size() - 1;
            if (a_end < 2) continue;

            int i = 1 + static_cast<int>(rng() % a_end);
            int j = 1 + static_cast<int>(rng() % a_end);
            if (i == j) continue;
            if (i > j) std::swap(i, j);

            const Vehicle* va = find_vehicle(prob, ra.vehicle_id);
            if (!va) continue;

            Route test_a = ra;
            std::reverse(test_a.stops.begin() + i, test_a.stops.begin() + j + 1);
            verify_route_feasibility(test_a, *va, prob);
            if (!test_a.feasible) continue;

            double delta = test_a.total_cost - ra.total_cost;
            if (delta < -1e-6 || prob_dist(rng) < std::exp(-delta / std::max(0.05, temp))) {
                ra = std::move(test_a);
                current_obj = compute_total_obj(current);
                if (current_obj < best_obj - 1e-6) {
                    best_obj = current_obj;
                    best = current;
                }
            }
        }

        temp *= cooling;
    }

    sol = std::move(best);
}

// ─── Main Solve ──────────────────────────────────────────────────────────────

VRPSolution VRPSolver::solve(const VRPProblem& prob) {
    if (prob.vehicles.empty())
        throw std::invalid_argument("No vehicles defined in VRP problem");
    if (prob.customers.empty())
        throw std::invalid_argument("No customers defined in VRP problem");

    // Phase 1: Greedy Approximation Construction
    VRPSolution sol = nearest_neighbour(prob);

    if (cfg_.strategy == RoutingStrategy::GREEDY_ONLY) {
        sol.algorithm_used = "Greedy Nearest-Neighbour (Baseline)";
    } 
    else if (cfg_.strategy == RoutingStrategy::GREEDY_2OPT) {
        sol.algorithm_used = "Greedy + 2-Opt + Held-Karp DP (DAA)";
        // Phase 2: Iterative Improvement using Local Search & Phase 3: Exact DP
        for (Route& r : sol.routes) {
            const Vehicle* v = find_vehicle(prob, r.vehicle_id);
            two_opt(r, prob);
            held_karp(r, prob, v);
        }

        if (cfg_.enable_load_balance && sol.routes.size() > 1) {
            load_balance(sol, prob);
        }
    }
    else if (cfg_.strategy == RoutingStrategy::METAHEURISTIC) {
        sol.algorithm_used = "Simulated Annealing + 2-Opt + Held-Karp DP (Metaheuristic)";

        if (sol.unserved_customers > 0) {
            std::unordered_set<NodeId> served;
            for (const auto& r : sol.routes) {
                for (NodeId sid : r.stops) {
                    if (graph_.node(sid).type == NodeType::CUSTOMER) served.insert(sid);
                }
            }
            std::vector<NodeId> unvisited;
            for (NodeId cid : prob.customers) {
                if (!served.count(cid)) unvisited.push_back(cid);
            }
            insert_unserved(sol, unvisited, prob);
        }

        for (Route& r : sol.routes) {
            const Vehicle* v = find_vehicle(prob, r.vehicle_id);
            two_opt(r, prob);
            held_karp(r, prob, v);
        }
        if (cfg_.enable_load_balance && sol.routes.size() > 1) {
            load_balance(sol, prob);
        }

        simulated_annealing(sol, prob);

        for (Route& r : sol.routes) {
            const Vehicle* v = find_vehicle(prob, r.vehicle_id);
            two_opt(r, prob);
            held_karp(r, prob, v);
        }
    }

    sol.total_distance_km = 0;
    sol.total_time_min    = 0;
    sol.total_cost        = 0;
    for (const Route& r : sol.routes) {
        sol.total_distance_km += r.total_distance_km;
        sol.total_time_min    += r.total_time_min;
        sol.total_cost        += r.total_cost;
    }

    return sol;
}

} // namespace logistics
