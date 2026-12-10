# RouteForge — ML-Enhanced Vehicle Routing & Fleet Logistics Optimizer

RouteForge is a **Vehicle Routing Problem with Time Windows (VRPTW)** and **ML ETA Prediction** system for multi-depot dispatching, fleet sizing, and urban logistics (benchmarked on **Solomon 25- & 100-customer VRPTW**, **Google OR-Tools**, and **Delhi-NCR** topologies up to **200 stops**).

It combines a **C++17 Optimization Engine** (Dijkstra + Held-Karp DP + Asymmetric 2-Opt + Simulated Annealing with Route Elimination), a **scikit-learn ML Travel-Time Predictor** trained on real **NYC TLC Yellow Taxi Trip** data, a **FastAPI microservice**, and a **React 19 + Leaflet dispatch workspace**.

![RouteForge Dispatch Console Demo](docs/demo.gif)

---

## ⚡ Empirical Benchmarks & Gap to Optimal

> **Note on Solomon Objective**: Standard Solomon VRPTW benchmarks use a hierarchical objective—**minimize vehicle count first, then total distance**. Both metrics (plus any unserved stops) are reported explicitly below.

### 1. Solomon VRPTW Benchmarks (Equal 500 ms Time Budget)

| Instance | Best-Known Optimal | Naive Greedy | RouteForge (`METAHEURISTIC` SA) | Google OR-Tools (GLS, 500 ms) |
| :--- | :---: | :---: | :---: | :---: |
| **C101-25** | 3 veh / 191.30 km | 6 veh / 370.23 km (`+93.5%`) | **3 veh / 191.81 km (`+0.27%`)** | 3 veh / 191.81 km (`+0.27%`) |
| **R101-25** | 8 veh / 617.10 km | 12 veh / 907.44 km (`+47.1%`) | **8 veh / 633.33 km (`+2.63%`)** | 8 veh / 632.80 km (`+2.54%`) |
| **C101-100** | 10 veh / 828.94 km | 21 veh / 1697.19 km (`+104.7%`) | 11 veh / 889.02 km (`+7.25%`) | **10 veh / 854.31 km (`+3.06%`)** |
| **R101-100** | 19 veh / 1650.80 km | 25 veh / 1621.90 km (22 unserved) | 20 veh / 1624.87 km (**2 unserved**) | *No feasible solution in 500 ms* |
| **RC101-100** | 14 veh / 1696.95 km | 25 veh / 2549.12 km (6 unserved) | 17 veh / 1858.03 km (**2 unserved**) | *No feasible solution in 500 ms* |

* **25-Customer Average**: RouteForge `METAHEURISTIC` matches OR-Tools on **vehicle count** (`3/3` on C101-25, `8/8` on R101-25) with an average distance gap of **+1.45%** (`+0.27%` / `+2.63%`) in 500 ms.
* **100-Customer**: On `C101-100`, `METAHEURISTIC` cuts fleet size from `21` → `11` vehicles (`+1` vs optimal, `+7.25%` distance gap). On tight-window `R101-100` & `RC101-100` (capped at 25 vehicles without penalty disjunctions), `METAHEURISTIC` cuts unserved stops from `22 → 2` and `6 → 2`, respectively.

### 2. Scalability & Runtime (10 to 200 Stops, 500 ms Budget)

| Problem Size | Naive Greedy | `GREEDY_2OPT` + DP | `METAHEURISTIC` (500 ms cap) | Distance Savings vs. Naive |
| :--- | :---: | :---: | :---: | :---: |
| **10 stops** | 92.72 km (0.16 ms) | 90.00 km (1.47 ms) | **90.00 km** | **$-2.93\%$** |
| **25 stops** | 170.03 km (0.74 ms) | 164.28 km (8.71 ms) | **164.28 km** | **$-3.38\%$** |
| **50 stops** | 300.40 km (3.03 ms) | 275.92 km (6.41 ms) | **270.53 km** | **$-9.94\%$** |
| **100 stops** | 528.31 km (16.39 ms) | 454.91 km (46.60 ms) | **454.91 km** | **$-13.89\%$** |
| **200 stops** | 831.22 km (105.60 ms) | 789.03 km (104.40 ms) | **789.03 km** | **$-5.08\%$** |

*Note*: At 100–200 stops, deterministic `2-Opt` + `Held-Karp` + `load_balance` already finds a strong local optimum in `< 105 ms`; within a 500 ms budget, random 1-point SA perturbations do not improve further without larger-neighborhood ruin-and-recreate (Shaw removal).

### 3. Multi-Corridor Fleet Consolidation (C++ Native Suite)
* **Fleet Sizing & Multi-Corridor**: **$4 \to 3$ vehicles ($-25.0\%$ fewer vehicles)** and **$-19.4\%$ shorter total distance** ($50.0\text{ km} \to 40.3\text{ km}$).
* **Asymmetric Highway Corridor**: **$-26.7\%$ shorter total distance** ($101.0\text{ km} \to 74.0\text{ km}$) with directed U-turn penalties.

---

## 🤖 ML Travel-Time / ETA Predictor

RouteForge includes a `HistGradientBoostingRegressor` ([eta_predictor.py](backend/ml/eta_predictor.py)) trained on **real NYC TLC Yellow Taxi Trip records** (`backend/ml/data/nyc_tlc_sample.csv`, 14,576 cleaned trips after filtering distance/duration/speed outliers):
* **Features**: `distance_km`, `free_flow_time_min`, `hour_of_day` + cyclical $\sin/\cos$ encoding, `day_of_week`, `is_peak_hour`, `weather` (`clear`, `heatwave`, `rain`, `fog`), and `zone_type` (`highway`, `arterial`, `urban_core`).
* **Real-World Holdout Metrics** (`11,660` train / `2,916` test):
  * **MAE**: `3.62 min`
  * **RMSE**: `5.38 min`
  * **$R^2$**: `0.6631`
* **Offline/CI Fallback**: If no real trip CSV is present, the trainer automatically falls back to a clearly labelled synthetic 8,000-trip corridor simulation (`dataset_source="Synthetic Delhi-NCR Corridor Simulation (fallback)"`) so CI and fresh Docker containers still run cleanly.

Predicted travel times and congestion factors feed directly into `/distance-matrix` edge weights before invoking `/optimize`.

---

## 📐 Complexity & Runtime Analysis

| Component | Time Complexity | Space Complexity | Notes |
| :--- | :---: | :---: | :--- |
| **All-Pairs Shortest Path (Dijkstra)** | $O(V \cdot (E + V \log V))$ | $O(V^2)$ | Precomputes directed distance/time/cost matrix |
| **Greedy Construction (VRPTW)** | $O(K \cdot N^2)$ | $O(N)$ | $K$ vehicles, $N$ customers; checks capacity, range, time windows |
| **Asymmetric 2-Opt Local Search** | $O(I \cdot N^2)$ | $O(1)$ | Directed segment reversal verification ($I \le 100$) |
| **Held-Karp Exact TSP DP** | $O(2^m \cdot m^2)$ | $O(2^m \cdot m)$ | Exact optimality for route clusters with $m \le 12$ stops |
| **Simulated Annealing Metaheuristic** | $O(\min(T, \text{budget}) \cdot N)$ | $O(K \cdot N)$ | Scaled iterations ($\max(2500, 150N)$) or wall-clock `time_budget_ms` |
| **ML ETA Batch Inference** | $O(\|E\| \cdot D)$ | $O(\|E\|)$ | Vectorized tree inference across all matrix edges (< 5 ms for 200 stops) |

---

## 🏗️ System Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                       React 19 Frontend                      │
│  • Direct-to-Workspace Dispatch Control Center & Leaflet Map │
│  • Delhi-NCR (20 stops) & 200-Stop Stress Test Presets       │
│  • ML ETA Controls (Departure Hour + Weather) & Time Windows │
│  • Stop Sequence Badges & Turn-by-Turn Maneuver Drawer       │
└──────────────────────────────┬───────────────────────────────┘
                               │ HTTP / JSON
┌──────────────────────────────▼───────────────────────────────┐
│                      FastAPI Backend Service                 │
│  • /optimize, /solve & /compare endpoints                    │
│  • /predict-eta (scikit-learn HistGradientBoostingRegressor) │
│  • /distance-matrix (OSRM + ML ETA + Euclidean Fallback)     │
│  • /routes-geometry (Full GeoJSON polyline curves)           │
└──────────────────────────────┬───────────────────────────────┘
                               │ pybind11 Native Bridge
┌──────────────────────────────▼───────────────────────────────┐
│                    C++17 Logistics Engine                    │
│  • Directed Graph & Dijkstra All-Pairs Matrix                │
│  • VRPTW Arrival / Wait / Service Time Window Validator      │
│  • Held-Karp Exact DP + Asymmetric 2-Opt + SA Metaheuristic  │
└──────────────────────────────────────────────────────────────┘
```

---

## 🚀 Quick Start

### Option A: Docker Compose
```bash
docker compose up --build
```
* Frontend: `http://localhost:5173`
* Backend API & Swagger Docs: `http://localhost:8000/docs`

### Option B: Manual Local Setup

#### 1. Build the Native C++ Engine
```powershell
cd backend/engine
mkdir build
cd build
cmake .. -G "MinGW Makefiles"
cmake --build .
copy logistics_engine.*.pyd ..\..\api\
```

#### 2. Run the Backend API & ML Pipeline
```powershell
cd backend/api
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
python ..\ml\eta_predictor.py
python main.py
```

#### 3. Launch the Frontend
```powershell
cd frontend
npm install
npm run dev
```

---

## 🧪 Tests & CI

Every push and pull request runs the automated **GitHub Actions CI** workflow ([.github/workflows/ci.yml](.github/workflows/ci.yml)):

```powershell
# 1. C++ Native Unit Tests (16/16 passing)
.\backend\engine\build\test_engine.exe

# 2. C++ & Solomon/OR-Tools/Scale Benchmarks
.\backend\engine\build\benchmark_runner.exe
python backend/benchmarks/solomon_benchmark.py

# 3. FastAPI + ML ETA Pytest Suite (27/27 passing)
python -m pytest backend/api/tests -v

# 4. Frontend TypeScript & Vite Production Build
npm run build --prefix frontend
```

---

## 🌐 Deployment (Render Docker + Cloudflare Pages)

* **Backend (Render)**: Deployed via [render.yaml](render.yaml) using the multi-stage [Dockerfile](Dockerfile) (`runtime: docker`), which compiles `logistics_engine.*.so` natively on Linux, pre-trains the ML ETA model, and binds Uvicorn to `$PORT`.
* **Frontend (Cloudflare Pages / Static)**: Build `frontend/` with `npm run build` (output `dist/`) and set `VITE_API_BASE_URL` to your Render service URL.

---

## 📄 License
Licensed under the [MIT License](LICENSE).
