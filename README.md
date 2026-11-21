# RouteForge - Production Vehicle Routing & Fleet Logistics Optimizer

RouteForge is a high-performance, production-grade Vehicle Routing Problem (VRP) optimization system designed for real-world dispatching, fleet management, and multi-depot distribution networks.

It combines a **cycle-accurate C++17 algorithm engine**, a **FastAPI microservice**, and an **interactive React 19 Leaflet dispatch workspace**.

---

## ⚡ Empirical Benchmarks vs. Naive Baseline

The RouteForge C++ engine is mathematically benchmarked against naive Nearest-Neighbor (Greedy) heuristics across realistic operational topologies:

| Benchmark Scenario | Naive Baseline Distance | RouteForge Optimizer | Distance Savings | Fleet Size (Naive $\to$ Opt) | Fleet Savings | Solve Time |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Fleet Sizing & Multi-Corridor** | 50.0 km | **40.3 km** | **$-19.4\%$** | $4 \to 3$ vehicles | **$-25.0\%$** | 0.08 ms |
| **Dual-Rail Ladder TSP** | 40.9 km | **33.0 km** | **$-19.4\%$** | $1 \to 1$ vehicle | — | 0.02 ms |
| **Asymmetric Highway Corridor** | 101.0 km | **74.0 km** | **$-26.7\%$** | $1 \to 1$ vehicle | — | 0.01 ms |
| **High-Density Metro Grid** | 157.0 km | **146.0 km** | **$-7.0\%$** | $5 \to 5$ vehicles | — | 1.15 ms |
| **Overall Aggregate** | **348.9 km** | **293.3 km** | **$-15.8\%$** | **$11 \to 10$ vehicles** | **$-9.1\%$** | **< 1.5 ms** |

### Algorithmic Highlights
* **Exact Held-Karp Dynamic Programming (Bitmask $O(2^n n^2)$)**: Used for exact route optimality on clusters up to 18 stops per vehicle.
* **Asymmetric 2-Opt Local Search ($O(n^2)$)**: Evaluates directed edge reversals with U-turn, one-way, and highway penalties.
* **Inter-Route Customer Relocation & Fleet Consolidation**: Actively reassigns orders across routes to eliminate redundant vehicles and minimize overall fleet operating cost.
* **Three-Tier Resilient Fallback**: C++ pybind11 Engine $\to$ Python heuristic fallback $\to$ Client-side TypeScript heuristic fallback.

---

## 🏗️ System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                       React 19 Frontend                     │
│  • Leaflet Interactive Map (OpenStreetMap + Regional Mirror) │
│  • Stop Sequence Badges & Turn-by-Turn Maneuver Drawer      │
│  • Scenario Builder, CSV/XLSX Import & Real-time Validation │
│  • Pure TypeScript Client Solver Fallback                   │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTP / JSON
┌──────────────────────────────▼──────────────────────────────┐
│                      FastAPI Backend Service                │
│  • /solve & /compare endpoints                              │
│  • /distance-matrix (OSRM Driving Tables + Euclidean)       │
│  • /routes-geometry (Full GeoJSON polyline curves)          │
│  • Scenario Validation & SQLite Persistence                 │
└──────────────────────────────┬──────────────────────────────┘
                               │ pybind11 Native Bridge
┌──────────────────────────────▼──────────────────────────────┐
│                    C++17 Logistics Engine                   │
│  • Directed Graph & Adjacency Matrix                        │
│  • Held-Karp Exact TSP + Asymmetric 2-Opt                   │
│  • Multi-Vehicle Relocation & Fleet Sizing                  │
└─────────────────────────────────────────────────────────────┘
```

---

## 🚀 Quick Start Guide

### Prerequisites
* **C++ Compiler**: GCC / MinGW-w64 (supporting C++17)
* **CMake**: 3.16+
* **Python**: 3.8+ (3.11–3.14 supported)
* **Node.js**: 18+ & npm

---

### 1. Build the Native C++ Engine

```powershell
cd backend/engine
mkdir build
cd build
cmake .. -G "MinGW Makefiles"
cmake --build .
```

*This generates the native Python extension `logistics_engine.*.pyd` as well as the unit test and benchmark executables.*

---

### 2. Run the Backend API

```powershell
cd backend/api

# Create and activate virtual environment
python -m venv venv
.\venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Run the server with auto-reload
python main.py
```

*The API will be live at `http://localhost:8000` with Swagger docs at `http://localhost:8000/docs`.*

---

### 3. Launch the Frontend Workspace

```powershell
cd frontend
npm install
npm run dev
```

*Open `http://localhost:5173/` in your browser.*

---

## 🧪 Running Tests & Benchmarks

### 1. C++ Native Unit Tests (14/14 tests)
```powershell
.\backend\engine\build\test_engine.exe
```
*Validates graph building, asymmetric distance lookups, 2-Opt local search, Held-Karp bitmask DP, capacity constraints, and vehicle range limits in ~1.3 ms.*

### 2. C++ Empirical Benchmark Runner
```powershell
.\backend\engine\build\benchmark_runner.exe
```
*Executes the cycle-accurate benchmark comparisons between Naive Greedy and the RouteForge Optimizer.*

### 3. Backend API Test Suite
```powershell
python -m pytest backend/api/tests -v
```
*Tests scenario validation, distance matrix construction, route geometries, solver worker IPC, and configuration persistence.*

### 4. Frontend Type Check & Production Build
```powershell
cd frontend
npm run build
```

---

## 🌐 Production Deployment

### Cloudflare Pages (Frontend)
Set the environment variable in Cloudflare Pages:
```env
VITE_API_BASE_URL=https://your-backend-service.onrender.com
```
Build configuration:
* **Framework**: Vite
* **Build command**: `npm run build`
* **Build output directory**: `dist`

### Render / Linux Container (Backend)
```text
Root Directory: backend/api
Build Command: pip install -r requirements.txt
Start Command: uvicorn main:app --host 0.0.0.0 --port $PORT
```
Set environment variables:
```env
CORS_ORIGINS=https://your-pages-project.pages.dev
OSRM_TIMEOUT_SECONDS=2.5
```

---

## 📄 License
This project is proprietary and developed under Aslan Industries.
