# ─── Stage 1: Build C++17 Logistics Engine & pybind11 Extension ───────────────
FROM python:3.12-slim AS engine-builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/engine ./backend/engine

RUN cmake -S backend/engine -B backend/engine/build -DCMAKE_BUILD_TYPE=Release \
    && cmake --build backend/engine/build --parallel \
    && ./backend/engine/build/test_engine

# ─── Stage 2: Production FastAPI + ML Runtime ────────────────────────────────
FROM python:3.12-slim

WORKDIR /app
COPY backend/api/requirements.txt ./backend/api/requirements.txt
RUN pip install --no-cache-dir -r backend/api/requirements.txt

COPY backend ./backend
COPY --from=engine-builder /app/backend/engine/build/logistics_engine*.so ./backend/api/

# Pre-train ML ETA model into image
RUN python backend/ml/eta_predictor.py

EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--app-dir", "backend/api"]
