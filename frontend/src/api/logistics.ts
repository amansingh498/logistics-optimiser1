import { Node, Edge, Vehicle, VRPSolution, ValidationReport, DistanceMatrixResult, RoutesGeometryResponse } from '../types';

export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

export async function checkBackendHealth(): Promise<{ status: string; engine?: string }> {
  const response = await fetch(`${API_BASE}/health`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

function getErrorMessage(errorBody: string, fallback: string) {
  try {
    const errorData = JSON.parse(errorBody);
    const detail = errorData.detail;
    if (typeof detail === 'string') return detail;
    if (detail?.message && Array.isArray(detail.errors)) {
      return `${detail.message}\n${detail.errors.join('\n')}`;
    }
    if (detail?.message) return detail.message;
  } catch {
    // Keep fallback handling below for non-JSON responses.
  }
  return errorBody || fallback;
}

export async function validateScenario(nodes: Node[], vehicles: Vehicle[]): Promise<ValidationReport> {
  const response = await fetch(`${API_BASE}/validate-scenario`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nodes, vehicles }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(getErrorMessage(errorBody, 'Validation failed'));
  }

  return response.json();
}

export interface MatrixMLOptions {
  use_ml_eta?: boolean;
  departure_hour?: number;
  day_of_week?: number;
  weather?: string;
}

export async function buildDistanceMatrix(
  nodes: Node[],
  mlOptions?: MatrixMLOptions
): Promise<DistanceMatrixResult> {
  const response = await fetch(`${API_BASE}/distance-matrix`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nodes,
      provider: 'osrm',
      fallback: true,
      use_ml_eta: mlOptions?.use_ml_eta ?? false,
      departure_hour: mlOptions?.departure_hour ?? 9,
      day_of_week: mlOptions?.day_of_week ?? 1,
      weather: mlOptions?.weather ?? 'clear',
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(getErrorMessage(errorBody, 'Failed to build distance matrix'));
  }

  return response.json();
}

export async function solveVRP(
  nodes: Node[],
  edges: Edge[],
  vehicles: Vehicle[],
  depots: number[],
  customers: number[],
  warehouses: number[],
  strategy: 'GREEDY_ONLY' | 'GREEDY_2OPT' | 'METAHEURISTIC' = 'GREEDY_2OPT'
): Promise<VRPSolution> {
  const response = await fetch(`${API_BASE}/optimize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nodes,
      edges,
      vehicles,
      depots,
      customers,
      warehouses,
      return_to_depot: true,
      w_distance: 1.0,
      w_time: 0.5,
      w_cost: 0.3,
      strategy,
      respect_time_windows: true,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(getErrorMessage(errorBody, 'Failed to solve VRP'));
  }

  return response.json();
}

export async function compareVRP(
  nodes: Node[],
  edges: Edge[],
  vehicles: Vehicle[],
  depots: number[],
  customers: number[],
  warehouses: number[],
  strategy: 'GREEDY_2OPT' | 'METAHEURISTIC' = 'METAHEURISTIC'
): Promise<[VRPSolution, VRPSolution]> {
  const response = await fetch(`${API_BASE}/compare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nodes,
      edges,
      vehicles,
      depots,
      customers,
      warehouses,
      return_to_depot: true,
      w_distance: 1.0,
      w_time: 0.5,
      w_cost: 0.3,
      strategy,
      respect_time_windows: true,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(getErrorMessage(errorBody, 'Failed to compare VRP'));
  }

  return response.json();
}

export async function fetchRoutesGeometry(
  routes: { vehicle_id: number; stops: Node[] }[],
  provider: 'osrm' | 'straight_line' = 'osrm'
): Promise<RoutesGeometryResponse> {
  // 1. Try backend API endpoint first
  try {
    const response = await fetch(`${API_BASE}/routes-geometry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routes, provider }),
    });

    if (response.ok) {
      return await response.json();
    }
  } catch (err) {
    // Backend offline or unreachable
  }

  // 2. Direct browser OSRM query if backend returned 404 or is restarting
  if (provider === 'osrm') {
    try {
      const osrmResults = await Promise.all(
        routes.map(async (r) => {
          if (r.stops.length < 2) {
            return {
              vehicle_id: r.vehicle_id,
              coordinates: r.stops.map((s) => [s.lat, s.lon] as [number, number]),
              distance_km: 0,
              duration_min: 0,
              steps: [],
              provider: 'none' as const,
            };
          }

          const coordsStr = r.stops.map((s) => `${s.lon.toFixed(6)},${s.lat.toFixed(6)}`).join(';');
          const url = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);

          try {
            const res = await fetch(url, { signal: controller.signal });
            clearTimeout(timer);
            const data = await res.json();
            if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
              const rData = data.routes[0];
              const coords = rData.geometry.coordinates.map((c: [number, number]) => [c[1], c[0]] as [number, number]);
              return {
                vehicle_id: r.vehicle_id,
                coordinates: coords,
                distance_km: Math.round((rData.distance / 1000) * 10) / 10,
                duration_min: Math.round(rData.duration / 60),
                steps: [],
                provider: 'osrm' as const,
              };
            }
          } catch {
            clearTimeout(timer);
          }

          // Local straight line for this route if OSRM query failed
          return {
            vehicle_id: r.vehicle_id,
            coordinates: r.stops.map((s) => [s.lat, s.lon] as [number, number]),
            distance_km: 0,
            duration_min: 0,
            steps: [],
            provider: 'straight_line' as const,
          };
        })
      );

      return { routes: osrmResults, warnings: [] };
    } catch {
      // Fall through to straight-line fallback below
    }
  }

  // 3. Guaranteed straight-line fallback
  return {
    routes: routes.map((r) => {
      let totalDist = 0;
      for (let i = 0; i + 1 < r.stops.length; i++) {
        const a = r.stops[i];
        const b = r.stops[i + 1];
        const latKm = (a.lat - b.lat) * 111.32;
        const lonKm = (a.lon - b.lon) * 111.32 * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
        totalDist += Math.sqrt(latKm * latKm + lonKm * lonKm);
      }
      return {
        vehicle_id: r.vehicle_id,
        coordinates: r.stops.map((s) => [s.lat, s.lon] as [number, number]),
        distance_km: Math.round(totalDist * 10) / 10,
        duration_min: Math.round(totalDist * 1.5),
        steps: [],
        provider: 'straight_line' as const,
      };
    }),
    warnings: [],
  };
}
