import React from 'react';
import { VRPSolution, Node, Vehicle } from '../types';
import { getVehicleColor } from '../utils/vehicleColors';

interface SolutionPanelProps {
  solution: VRPSolution;
  baseline?: VRPSolution | null;
  nodes: Node[];
  vehicles: Vehicle[];
}

function formatMinToHHMM(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = Math.floor(mins % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const SolutionPanel: React.FC<SolutionPanelProps> = ({ solution, baseline, nodes, vehicles }) => {
  const getNode = (id: number) => nodes.find((n) => n.id === id);
  const getVehicle = (id: number) => vehicles.find((v) => v.id === id);

  const distDeltaPct =
    baseline && baseline.total_distance_km > 0
      ? ((solution.total_distance_km - baseline.total_distance_km) / baseline.total_distance_km) * 100
      : null;
  const vehDelta = baseline ? solution.routes.length - baseline.routes.length : null;
  const vehDeltaPct =
    baseline && baseline.routes.length > 0
      ? ((solution.routes.length - baseline.routes.length) / baseline.routes.length) * 100
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {baseline && distDeltaPct !== null && (
        <div className="baseline-card">
          <div className="baseline-card-header">
            <span>Benchmark vs. Naive Greedy</span>
            <span className="baseline-card-sub tabular-nums">
              {solution.execution_time_ms ? `${solution.execution_time_ms.toFixed(1)} ms` : ''}
            </span>
          </div>
          <div className="baseline-metrics tabular-nums">
            <div className="baseline-metric-item">
              <span>Distance</span>
              <strong>
                {baseline.total_distance_km.toFixed(1)} → {solution.total_distance_km.toFixed(1)} km{' '}
                <em className={distDeltaPct <= 0 ? 'delta-good' : 'delta-warn'}>
                  ({distDeltaPct <= 0 ? '' : '+'}{distDeltaPct.toFixed(1)}%)
                </em>
              </strong>
            </div>
            <div className="baseline-metric-item">
              <span>Vehicles</span>
              <strong>
                {baseline.routes.length} → {solution.routes.length}{' '}
                {vehDelta !== null && vehDeltaPct !== null && (
                  <em className={vehDelta <= 0 ? 'delta-good' : 'delta-warn'}>
                    ({vehDeltaPct <= 0 ? '' : '+'}{vehDeltaPct.toFixed(0)}%)
                  </em>
                )}
              </strong>
            </div>
            <div className="baseline-metric-item">
              <span>Unserved</span>
              <strong>
                {baseline.unserved_customers ?? 0} → {solution.unserved_customers ?? 0}
              </strong>
            </div>
          </div>
        </div>
      )}

      <div className="kpi-grid-4 tabular-nums">
        <div className="kpi-card">
          <div className="kpi-label">Distance</div>
          <div className="kpi-value">{solution.total_distance_km.toFixed(1)} km</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Travel Time</div>
          <div className="kpi-value">{solution.total_time_min.toFixed(0)} m</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Routes</div>
          <div className="kpi-value">{solution.routes.length}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Status</div>
          <div className="kpi-value" style={{ color: solution.is_complete ? 'var(--success)' : 'var(--danger)' }}>
            {solution.is_complete ? 'Complete' : 'Partial'}
          </div>
        </div>
      </div>

      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
        Solver: <strong style={{ color: 'var(--text-secondary)' }}>{solution.algorithm_used}</strong>
      </div>

      <div className="routes-stack">
        {solution.routes.map((route, idx) => {
          const vehicle = getVehicle(route.vehicle_id);
          const loadPercentage = vehicle ? (route.load / vehicle.capacity) * 100 : 0;
          const routeColor = getVehicleColor(route.vehicle_id);

          return (
            <div key={idx} className="route-card" style={{ borderLeftColor: routeColor }}>
              <div className="route-card-header">
                <div className="route-vehicle-title">
                  <span className="route-badge tabular-nums" style={{ background: routeColor }}>
                    V{route.vehicle_id}
                  </span>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700 }}>
                      {vehicle?.name || `Vehicle ${route.vehicle_id}`}
                    </div>
                    <div className="tabular-nums" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {route.stops.length} stops · {route.feasible ? 'Feasible' : 'Infeasible'}
                    </div>
                  </div>
                </div>
                <div className="tabular-nums" style={{ textAlign: 'right', fontWeight: 700, fontSize: '12px' }}>
                  {route.total_distance_km.toFixed(1)} km
                </div>
              </div>

              <div className="route-load-bar-wrap">
                <div className="route-load-meta tabular-nums">
                  <span>Load</span>
                  <span>
                    {route.load.toFixed(0)} / {vehicle?.capacity || '?'} ({loadPercentage.toFixed(0)}%)
                  </span>
                </div>
                <div className="route-load-track">
                  <div
                    className="route-load-fill"
                    style={{
                      width: `${Math.min(loadPercentage, 100)}%`,
                      background: loadPercentage > 100 ? 'var(--danger)' : 'var(--accent)',
                    }}
                  />
                </div>
              </div>

              <div className="route-stops-list">
                {route.stops.map((stopId, sIdx) => {
                  const node = getNode(stopId);
                  const isDepot = node?.type === 'DEPOT';
                  return (
                    <div key={sIdx} className={`route-stop-row ${isDepot ? 'depot' : ''}`}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {node?.name || `Stop ${stopId}`}
                      </span>
                      <span className="route-stop-meta tabular-nums">
                        {node?.demand ? `${node.demand}u` : ''}
                        {!isDepot && (node?.time_window_open !== undefined || node?.time_window_close !== undefined)
                          ? ` · ${formatMinToHHMM(node?.time_window_open ?? 0)}–${formatMinToHHMM(node?.time_window_close ?? 1440)}`
                          : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
