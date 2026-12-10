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
    <div className="solution-panel">
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '8px'}}>
        <h3 style={{margin: 0}}>Optimization Results</h3>
        <div style={{fontSize: '0.8rem', color: 'var(--text-muted)'}}>
          Algo: <strong>{solution.algorithm_used}</strong> | Time: <strong>{solution.execution_time_ms?.toFixed(1)}ms</strong>
        </div>
      </div>

      {baseline && distDeltaPct !== null && (
        <div className="baseline-compare-banner">
          <div className="baseline-compare-title">
            <strong>Benchmark vs. Naive Greedy Baseline</strong>
            <span>{baseline.algorithm_used} → {solution.algorithm_used}</span>
          </div>
          <div className="baseline-compare-stats">
            <div>
              <span>Total Distance</span>
              <strong>
                {baseline.total_distance_km.toFixed(1)} → {solution.total_distance_km.toFixed(1)} km{' '}
                <em className={distDeltaPct <= 0 ? 'delta-good' : 'delta-warn'}>
                  ({distDeltaPct <= 0 ? '' : '+'}{distDeltaPct.toFixed(1)}%)
                </em>
              </strong>
            </div>
            <div>
              <span>Vehicles Used</span>
              <strong>
                {baseline.routes.length} → {solution.routes.length}{' '}
                {vehDelta !== null && vehDeltaPct !== null && (
                  <em className={vehDelta <= 0 ? 'delta-good' : 'delta-warn'}>
                    ({vehDeltaPct <= 0 ? '' : '+'}{vehDeltaPct.toFixed(0)}%)
                  </em>
                )}
              </strong>
            </div>
            <div>
              <span>Unserved Stops</span>
              <strong>
                {baseline.unserved_customers ?? 0} → {solution.unserved_customers ?? 0}
              </strong>
            </div>
          </div>
        </div>
      )}

      <div className="metrics">
        <div className="metric-item">
          <label>Total Distance</label>
          <span>{solution.total_distance_km.toFixed(1)} <small>km</small></span>
        </div>
        <div className="metric-item">
          <label>Est. Travel Time</label>
          <span>{solution.total_time_min.toFixed(0)} <small>min</small></span>
        </div>
        <div className="metric-item">
          <label>Routes</label>
          <span>{solution.routes.length}</span>
        </div>
        <div className="metric-item">
          <label>Status</label>
          <span style={{color: solution.is_complete ? 'var(--success)' : 'var(--error)'}}>
            {solution.is_complete ? 'Complete' : 'Incomplete'}
          </span>
        </div>
      </div>

      <div className="routes-grid" style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: '20px'}}>
        {solution.routes.map((route, idx) => {
          const vehicle = getVehicle(route.vehicle_id);
          const loadPercentage = vehicle ? (route.load / vehicle.capacity) * 100 : 0;
          const routeColor = getVehicleColor(route.vehicle_id);
          
          return (
            <div key={idx} className="route-card" style={{borderLeft: `4px solid ${routeColor}`}}>
              <div className="route-header">
                <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                  <span className="route-vehicle-badge" style={{background: routeColor, color: '#ffffff'}}>V{route.vehicle_id}</span>
                  <div>
                    <div style={{fontSize: '0.9rem', fontWeight: 700}}>{vehicle?.name || `Vehicle ${route.vehicle_id}`}</div>
                    <div style={{fontSize: '0.75rem', color: 'var(--text-muted)'}}>ID: {route.vehicle_id}</div>
                  </div>
                </div>
                <div style={{textAlign: 'right'}}>
                  <div style={{fontSize: '0.9rem', fontWeight: 700}}>{route.total_distance_km.toFixed(1)} km</div>
                  {!route.feasible && <div style={{color: 'var(--error)', fontSize: '0.7rem', fontWeight: 800}}>INFEASIBLE</div>}
                </div>
              </div>

              {/* Load Bar */}
              <div style={{marginBottom: '16px'}}>
                <div style={{display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '4px'}}>
                  <span>Capacity Utilization</span>
                  <span>{route.load.toFixed(0)} / {vehicle?.capacity || '??'} units ({loadPercentage.toFixed(0)}%)</span>
                </div>
                <div style={{width: '100%', height: '6px', background: 'var(--bg-muted)', borderRadius: '3px', overflow: 'hidden'}}>
                  <div style={{
                    width: `${Math.min(loadPercentage, 100)}%`, 
                    height: '100%', 
                    background: loadPercentage > 100 ? 'var(--error)' : 'var(--success)',
                    transition: 'width 0.5s ease'
                  }} />
                </div>
              </div>

              {/* Path Steps */}
              <div className="route-timeline" style={{position: 'relative', paddingLeft: '20px'}}>
                <div style={{
                  position: 'absolute', left: '4px', top: '10px', bottom: '10px', 
                  width: '2px', background: routeColor, opacity: 0.35, zIndex: 0
                }} />
                
                {route.stops.map((stopId, sIdx) => {
                  const node = getNode(stopId);
                  const isDepot = node?.type === 'DEPOT';
                  return (
                    <div key={sIdx} style={{position: 'relative', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '10px'}}>
                      <div style={{
                        width: '10px', height: '10px', borderRadius: '50%', 
                        background: isDepot ? routeColor : 'var(--bg-panel)', 
                        border: `2px solid ${routeColor}`,
                        position: 'relative', zIndex: 1, left: '-20px', flexShrink: 0
                      }} />
                      <div className="path-step" style={{
                        flex: 1, fontSize: '0.85rem', padding: '6px 10px',
                        background: isDepot ? 'var(--primary-soft)' : 'var(--glass-strong)',
                        border: '1px solid var(--border)',
                        borderRadius: '6px',
                        fontWeight: isDepot ? 700 : 400
                      }}>
                        {node?.name || `Stop ${stopId}`}
                        {node?.demand ? <span style={{fontSize: '0.7rem', color: 'var(--text-muted)', marginLeft: '8px'}}>Demand: {node.demand}</span> : null}
                        {!isDepot && (node?.time_window_open !== undefined || node?.time_window_close !== undefined) && (
                          <span style={{fontSize: '0.7rem', color: 'var(--text-muted)', marginLeft: '8px'}}>
                            TW {formatMinToHHMM(node?.time_window_open ?? 0)}–{formatMinToHHMM(node?.time_window_close ?? 1440)}
                          </span>
                        )}
                      </div>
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
