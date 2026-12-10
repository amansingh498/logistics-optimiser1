import { useState, useEffect } from 'react';
import './App.css';
import { Node, Vehicle, Edge, VRPSolution, ValidationReport } from './types';
import { solveVRP, compareVRP, validateScenario, buildDistanceMatrix } from './api/logistics';
import { saveConfig, loadConfig, listConfigs } from './api/db';
import { solveVRPLocally } from './utils/localSolver';
import { DELHI_NCR_PRESET, generateDelhi200StopScenario } from './data/delhiNcrPreset';
import { NodeList } from './components/NodeList';
import { VehicleList } from './components/VehicleList';
import { SolutionPanel } from './components/SolutionPanel';
import { RouteMap } from './components/RouteMap';
import { DataImportPanel } from './components/DataImportPanel';
import { ValidationPanel } from './components/ValidationPanel';

function App() {
  const [nodes, setNodes] = useState<Node[]>([
    { id: 0, name: 'Central Depot', type: 'DEPOT', lat: 28.61, lon: 77.20, demand: 0 },
    { id: 1, name: 'Warehouse North', type: 'WAREHOUSE', lat: 28.65, lon: 77.21, demand: 0 },
    { id: 2, name: 'Customer A', type: 'CUSTOMER', lat: 28.67, lon: 77.23, demand: 30 },
    { id: 3, name: 'Customer B', type: 'CUSTOMER', lat: 28.62, lon: 77.18, demand: 25 },
    { id: 4, name: 'Customer C', type: 'CUSTOMER', lat: 28.68, lon: 77.19, demand: 40 },
  ]);

  const [vehicles, setVehicles] = useState<Vehicle[]>([
    { id: 0, name: 'Heavy Truck', depot_id: 0, capacity: 80, max_range_km: 300 },
    { id: 1, name: 'Light Van', depot_id: 0, capacity: 50, max_range_km: 200 },
  ]);

  const [configName, setConfigName] = useState('Default Scenario');
  const [savedConfigs, setSavedConfigs] = useState<string[]>([]);
  const [solution, setSolution] = useState<VRPSolution | null>(null);
  const [baselineSolution, setBaselineSolution] = useState<VRPSolution | null>(null);
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [resultsCollapsed, setResultsCollapsed] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [activeView, setActiveView] = useState<'optimize' | 'scenario'>('optimize');
  const [matrixStatus, setMatrixStatus] = useState('Road matrix initializing...');
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [solveError, setSolveError] = useState<string | null>(null);
  const [solveNotice, setSolveNotice] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<'GREEDY_2OPT' | 'METAHEURISTIC'>('METAHEURISTIC');
  const [useMlEta, setUseMlEta] = useState(true);
  const [departureHour, setDepartureHour] = useState(9);
  const [weather, setWeather] = useState<'clear' | 'rain' | 'fog' | 'heatwave'>('clear');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const savedTheme = window.localStorage.getItem('routeforge-theme');
    return savedTheme === 'dark' ? 'dark' : 'light';
  });
  const depotCount = nodes.filter((node) => node.type === 'DEPOT').length;
  const customerCount = nodes.filter((node) => node.type === 'CUSTOMER').length;
  const totalDemand = nodes
    .filter((node) => node.type === 'CUSTOMER')
    .reduce((sum, node) => sum + Math.max(0, node.demand), 0);
  const totalCapacity = vehicles.reduce((sum, vehicle) => sum + Math.max(0, vehicle.capacity), 0);

  useEffect(() => {
    fetchConfigs();
  }, []);

  useEffect(() => {
    window.localStorage.setItem('routeforge-theme', theme);
  }, [theme]);

  // Automatically validate and build road travel matrix when nodes change
  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      runValidation(false);
      if (nodes.length >= 2) {
        prepareDistanceMatrix();
      }
    }, 350);
    return () => window.clearTimeout(timeoutId);
  }, [nodes]);

  const fetchConfigs = async () => {
    try {
      const names = await listConfigs();
      setSavedConfigs(names);
    } catch (e) {
      console.error(e);
    }
  };

  const handleSave = async () => {
    const name = configName.trim();
    if (!name) return alert('Enter a name');

    try {
      await saveConfig(name, nodes, vehicles);
      setConfigName(name);
      alert('Saved!');
      fetchConfigs();
    } catch (error: any) {
      alert(`Save failed: ${error.message}`);
    }
  };

  const handleLoad = async (name: string) => {
    if (!name) return;

    try {
      const data = await loadConfig(name);
      setNodes(data.nodes);
      setVehicles(data.vehicles);
      setConfigName(name);
      setSolution(null);
      setValidationReport(null);
      setMatrixStatus('Road matrix not built yet');
      setResultsCollapsed(false);
    } catch (error: any) {
      alert(`Load failed: ${error.message}`);
    }
  };

  const handleAddNode = (node: Node) => setNodes([...nodes, node]);
  const handleRemoveNode = (id: number) => {
    setNodes(nodes.filter(n => n.id !== id));
    setVehicles(vehicles.filter(v => v.depot_id !== id));
  };
  const handleAddVehicle = (vehicle: Vehicle) => setVehicles([...vehicles, vehicle]);
  const handleRemoveVehicle = (id: number) => setVehicles(vehicles.filter(v => v.id !== id));

  const runValidation = async (showAlert: boolean) => {
    setValidating(true);
    try {
      const report = await validateScenario(nodes, vehicles);
      setValidationReport(report);
      if (showAlert) {
        alert(report.is_valid ? 'Scenario validation passed.' : `Scenario has errors:\n${report.errors.join('\n')}`);
      }
      return report;
    } catch (error: any) {
      if (showAlert) alert(`Validation failed: ${error.message}`);
      return null;
    } finally {
      setValidating(false);
    }
  };

  const handleImport = (data: { nodes: Node[]; vehicles: Vehicle[]; warnings: string[] }, mode: 'replace' | 'append') => {
    if (mode === 'replace') {
      setNodes(data.nodes);
      setVehicles(data.vehicles);
    } else {
      const nodeIdMap = new Map<number, number>();
      const usedNodeIds = new Set(nodes.map((node) => node.id));
      let nextNodeId = Math.max(0, ...nodes.map((node) => node.id)) + 1;

      const importedNodes = data.nodes.map((node) => {
        let id = node.id;
        if (usedNodeIds.has(id)) {
          while (usedNodeIds.has(nextNodeId)) nextNodeId += 1;
          id = nextNodeId;
        }
        usedNodeIds.add(id);
        nodeIdMap.set(node.id, id);
        return { ...node, id };
      });

      const usedVehicleIds = new Set(vehicles.map((vehicle) => vehicle.id));
      let nextVehicleId = Math.max(0, ...vehicles.map((vehicle) => vehicle.id)) + 1;

      const importedVehicles = data.vehicles.map((vehicle) => {
        let id = vehicle.id;
        if (usedVehicleIds.has(id)) {
          while (usedVehicleIds.has(nextVehicleId)) nextVehicleId += 1;
          id = nextVehicleId;
        }
        usedVehicleIds.add(id);

        return {
          ...vehicle,
          id,
          depot_id: nodeIdMap.get(vehicle.depot_id) ?? vehicle.depot_id,
        };
      });

      setNodes([...nodes, ...importedNodes]);
      setVehicles([...vehicles, ...importedVehicles]);
    }

    setSolution(null);
    setMatrixStatus('Road matrix not built yet');
    if (data.warnings.length > 0) {
      alert(`Imported with warnings:\n${data.warnings.join('\n')}`);
    }
  };

  const buildStraightLineEdges = () => {
    const dynamicEdges: Edge[] = [];
    let eid = 0;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const n1 = nodes[i], n2 = nodes[j];
        const latKm = (n1.lat - n2.lat) * 111.32;
        const lonKm = (n1.lon - n2.lon) * 111.32 * Math.cos(((n1.lat + n2.lat) / 2) * Math.PI / 180);
        const dist = Math.sqrt((latKm * latKm) + (lonKm * lonKm));
        dynamicEdges.push({ id: eid++, from_node: n1.id, to_node: n2.id, distance_km: dist, time_min: dist * 1.5 });
      }
    }
    return dynamicEdges;
  };

  const prepareScenarioParts = () => {
    const depots = nodes.filter(n => n.type === 'DEPOT').map(n => n.id);
    const customers = nodes.filter(n => n.type === 'CUSTOMER').map(n => n.id);
    const warehouses = nodes.filter(n => n.type === 'WAREHOUSE').map(n => n.id);

    return { depots, customers, warehouses };
  };

  const prepareDistanceMatrix = async () => {
    if (nodes.length < 2) {
      setMatrixStatus('Need at least 2 locations to build matrix');
      return [];
    }
    setLoadingMatrix(true);
    setMatrixStatus('Building road travel matrix...');
    try {
      const matrix = await buildDistanceMatrix(nodes, {
        use_ml_eta: useMlEta,
        departure_hour: departureHour,
        day_of_week: 1,
        weather,
      });
      const mlTag = matrix.ml_eta_applied
        ? ` + ML ETA (${departureHour}:00, ${weather}${matrix.ml_metrics ? `, R²=${matrix.ml_metrics.r2}` : ''})`
        : '';
      if (matrix.provider === 'osrm') {
        setMatrixStatus(`🛣️ OSRM road travel matrix (${matrix.edges.length} edges)${mlTag}`);
      } else if (matrix.provider === 'straight_line_fallback') {
        setMatrixStatus(`📏 Estimated travel matrix (${matrix.edges.length} edges)${mlTag}`);
      } else {
        setMatrixStatus(`Using ${matrix.provider.replaceAll('_', ' ')} matrix (${matrix.edges.length} edges)${mlTag}`);
      }
      return matrix.edges;
    } catch (error: any) {
      const fallbackEdges = buildStraightLineEdges();
      setMatrixStatus(`📏 Using local straight-line fallback (${fallbackEdges.length} directed edges)`);
      console.warn('Distance matrix service unavailable; using local fallback:', error);
      return fallbackEdges;
    } finally {
      setLoadingMatrix(false);
    }
  };

  const handleSolve = async () => {
    setSolveError(null);
    setSolveNotice(null);
    const { depots, customers, warehouses } = prepareScenarioParts();
    if (depots.length === 0 || customers.length === 0 || vehicles.length === 0) {
      setSolveError('Scenario setup incomplete: at least 1 depot, 1 customer, and 1 vehicle are required to optimize routes.');
      return;
    }

    setLoading(true);
    try {
      const report = await runValidation(false);
      if (report && !report.is_valid) {
        setSolveError(`Scenario validation failed:\n• ${report.errors.join('\n• ')}`);
        return;
      }

      const dynamicEdges = await prepareDistanceMatrix();
      let result: VRPSolution;
      let baseline: VRPSolution | null = null;
      try {
        const [greedyRes, optRes] = await compareVRP(
          nodes,
          dynamicEdges,
          vehicles,
          depots,
          customers,
          warehouses,
          strategy
        );
        baseline = greedyRes;
        result = optRes;
        const distPct =
          greedyRes.total_distance_km > 0
            ? (((optRes.total_distance_km - greedyRes.total_distance_km) / greedyRes.total_distance_km) * 100).toFixed(1)
            : '0.0';
        const vehDelta = optRes.routes.length - greedyRes.routes.length;
        setSolveNotice(
          `Optimized ${result.routes.length} routes (${result.total_distance_km.toFixed(1)} km, ${distPct}% distance & ${vehDelta <= 0 ? vehDelta : `+${vehDelta}`} vehicles vs. Greedy baseline) using ${result.algorithm_used}.`
        );
      } catch (backendError: any) {
        console.warn('Backend compare unavailable, trying /optimize or local fallback:', backendError);
        try {
          result = await solveVRP(nodes, dynamicEdges, vehicles, depots, customers, warehouses, strategy);
          setSolveNotice(`Optimized ${result.routes.length} vehicle routes (${result.total_distance_km.toFixed(1)} km) using ${result.algorithm_used}.`);
        } catch (solveErr: any) {
          result = solveVRPLocally(nodes, vehicles, depots, customers, dynamicEdges);
          setSolveNotice(`Solved using local heuristic fallback (backend API returned: ${solveErr.message})`);
        }
      }

      setBaselineSolution(baseline);
      setSolution(result);
      setResultsCollapsed(false);
    } catch (err: any) {
      console.error('Solve error:', err);
      setSolveError(`Optimization error: ${err.message || 'Unknown solver failure'}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-container" data-theme={theme}>
      <aside className={`sidebar ${isSidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-content">
          <nav className="sidebar-nav">
            <button className={`nav-button ${activeView === 'optimize' ? 'active' : ''}`} onClick={() => setActiveView('optimize')}>
              Optimize
            </button>
            <button className={`nav-button ${activeView === 'scenario' ? 'active' : ''}`} onClick={() => setActiveView('scenario')}>
              Scenario Setup
            </button>
          </nav>

          <div className="scenario-summary">
            <div>
              <span>Locations</span>
              <strong>{nodes.length}</strong>
            </div>
            <div>
              <span>Customers</span>
              <strong>{customerCount}</strong>
            </div>
            <div>
              <span>Vehicles</span>
              <strong>{vehicles.length}</strong>
            </div>
          </div>
        </div>
      </aside>

      <main className="main-viewport">
        <header className="top-toolbar">
          <div className="toolbar-left">
            <button
              className="toolbar-toggle-btn"
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              title={isSidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            >
              {isSidebarCollapsed ? 'Menu' : 'Hide'}
            </button>
          </div>
          <div className="toolbar-product-name">RouteForge</div>
          <div className="toolbar-right">
            <button
              className="theme-toggle-btn"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              <span className="theme-toggle-icon">{theme === 'dark' ? '☀' : '☾'}</span>
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>

        {activeView === 'scenario' ? (
          <section className="scenario-page">
            <div className="scenario-page-header">
              <div>
                <h2>Scenario Setup</h2>
                <p>Configure depots, customer time windows, fleet capacity, or import CSV/XLSX data.</p>
              </div>

              <div className="scenario-actions">
                <input
                  className="scenario-input"
                  value={configName}
                  onChange={e => setConfigName(e.target.value)}
                  placeholder="Scenario Name"
                />
                <button className="btn-primary" onClick={handleSave}>Save</button>
                <select className="toolbar-select" onChange={e => handleLoad(e.target.value)} value="">
                  <option value="">Load Scenario...</option>
                  {savedConfigs.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
                <button
                  className="btn-secondary"
                  onClick={() => prepareDistanceMatrix()}
                  disabled={loadingMatrix}
                  title="Compute real road distances using OSRM or straight-line fallback"
                >
                  {loadingMatrix ? 'Building...' : '🛣️ Road Matrix'}
                </button>
                <button className="btn-secondary" onClick={() => runValidation(true)} disabled={validating}>
                  {validating ? 'Checking...' : 'Validate'}
                </button>
              </div>
            </div>

            <div className="scenario-kpis">
              <div>
                <span>Depots</span>
                <strong>{depotCount}</strong>
              </div>
              <div>
                <span>Customers</span>
                <strong>{customerCount}</strong>
              </div>
              <div>
                <span>Total Demand</span>
                <strong>{totalDemand.toFixed(0)}</strong>
              </div>
              <div>
                <span>Fleet Capacity</span>
                <strong>{totalCapacity.toFixed(0)}</strong>
              </div>
            </div>

            <div className="scenario-grid">
              <div className="scenario-column">
                <DataImportPanel onImport={handleImport} />
                <NodeList nodes={nodes} onAdd={handleAddNode} onRemove={handleRemoveNode} />
              </div>
              <div className="scenario-column">
                <VehicleList vehicles={vehicles} nodes={nodes} onAdd={handleAddVehicle} onRemove={handleRemoveVehicle} />
                <ValidationPanel report={validationReport} />
              </div>
            </div>
          </section>
        ) : (
          <section className="optimize-page">
            <div className="optimize-page-header">
              <div>
                <h2>Dispatch Control Center</h2>
                <p>{configName}</p>
              </div>
              <div className="optimize-header-actions">
                <div className="optimize-status">
                  {validationReport?.is_valid === false ? 'Needs scenario fixes' : 'Ready'}
                </div>
                <button
                  className="btn-secondary"
                  onClick={() => prepareDistanceMatrix()}
                  disabled={loadingMatrix}
                  title="Compute real road distances using OSRM or straight-line fallback"
                >
                  {loadingMatrix ? 'Building...' : '🛣️ Rebuild Matrix'}
                </button>
                <button className="btn-secondary" onClick={() => runValidation(true)} disabled={validating}>
                  {validating ? 'Checking...' : 'Validate'}
                </button>
                <button className="btn-primary" onClick={handleSolve} disabled={loading}>
                  {loading ? (
                    <>
                      <span className="spinner-mini" style={{ display: 'inline-block', width: '12px', height: '12px', border: '2px solid #ffffff', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', marginRight: '6px' }}></span>
                      Optimizing...
                    </>
                  ) : (
                    '⚡ Optimize Routes'
                  )}
                </button>
              </div>
            </div>

            <div className="dispatch-controls-strip">
              <div className="control-group">
                <span className="control-label">Presets</span>
                <button
                  className="btn-secondary btn-compact"
                  onClick={() => {
                    setNodes(DELHI_NCR_PRESET.nodes);
                    setVehicles(DELHI_NCR_PRESET.vehicles);
                    setConfigName('Delhi-NCR Dispatch (20 stops)');
                    setSolution(null);
                    setSolveError(null);
                    setSolveNotice(null);
                  }}
                  title="Load realistic 20-stop Delhi-NCR multi-depot scenario"
                >
                  🇮🇳 Delhi-NCR (20)
                </button>
                <button
                  className="btn-secondary btn-compact"
                  onClick={() => {
                    const preset = generateDelhi200StopScenario();
                    setNodes(preset.nodes);
                    setVehicles(preset.vehicles);
                    setConfigName('Delhi-NCR 200-Stop Scale');
                    setSolution(null);
                    setSolveError(null);
                    setSolveNotice(null);
                  }}
                  title="Load 200-stop stress-test benchmark across Delhi-NCR"
                >
                  🚀 200-Stop Scale
                </button>
              </div>

              <div className="control-group">
                <span className="control-label">Solver</span>
                <select
                  className="toolbar-select"
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as 'GREEDY_2OPT' | 'METAHEURISTIC')}
                  title="Routing optimization algorithm"
                >
                  <option value="METAHEURISTIC">Metaheuristic (SA + 2-Opt + DP)</option>
                  <option value="GREEDY_2OPT">Greedy + 2-Opt + DP</option>
                </select>
              </div>

              <div className="control-group">
                <label className="ml-eta-toggle">
                  <input type="checkbox" checked={useMlEta} onChange={(e) => setUseMlEta(e.target.checked)} />
                  <span>ML ETA Predictor</span>
                </label>
                {useMlEta && (
                  <>
                    <select
                      className="toolbar-select"
                      style={{ minWidth: '125px' }}
                      value={departureHour}
                      onChange={(e) => setDepartureHour(Number(e.target.value))}
                      title="Departure hour for ML traffic prediction"
                    >
                      <option value={8}>08:00 (Peak)</option>
                      <option value={9}>09:00 (Peak)</option>
                      <option value={13}>13:00 (Off-Peak)</option>
                      <option value={18}>18:00 (Peak)</option>
                      <option value={22}>22:00 (Night)</option>
                    </select>
                    <select
                      className="toolbar-select"
                      style={{ minWidth: '115px' }}
                      value={weather}
                      onChange={(e) => setWeather(e.target.value as 'clear' | 'rain' | 'fog' | 'heatwave')}
                      title="Weather condition for ML ETA prediction"
                    >
                      <option value="clear">☀️ Clear</option>
                      <option value="rain">🌧️ Rain</option>
                      <option value="fog">🌫️ Fog</option>
                      <option value="heatwave">🌡️ Heatwave</option>
                    </select>
                  </>
                )}
              </div>
            </div>

            {solveError && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid #ef4444',
                borderRadius: '8px',
                padding: '12px 16px',
                marginBottom: '16px',
                color: '#dc2626',
                fontSize: '0.88rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}>
                <div style={{ whiteSpace: 'pre-line' }}>⚠️ {solveError}</div>
                <button onClick={() => setSolveError(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 800, color: '#dc2626' }}>✕</button>
              </div>
            )}

            {solveNotice && (
              <div style={{
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid #10b981',
                borderRadius: '8px',
                padding: '10px 16px',
                marginBottom: '16px',
                color: '#059669',
                fontSize: '0.88rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}>
                <div>✅ {solveNotice}</div>
                <button onClick={() => setSolveNotice(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 800, color: '#059669' }}>✕</button>
              </div>
            )}

            <div className="scenario-kpis">
              <div>
                <span>Locations</span>
                <strong>{nodes.length}</strong>
              </div>
              <div>
                <span>Vehicles</span>
                <strong>{vehicles.length}</strong>
              </div>
              <div>
                <span>Total Demand</span>
                <strong>{totalDemand.toFixed(0)}</strong>
              </div>
              <div>
                <span>Fleet Capacity</span>
                <strong>{totalCapacity.toFixed(0)}</strong>
              </div>
            </div>

            <section className="map-panel">
              <RouteMap nodes={nodes} vehicles={vehicles} solution={solution} />
            </section>

            <div className="matrix-note">{matrixStatus}</div>

            <ValidationPanel report={validationReport} />

            {solution && (
              <section className="results-container">
                <div className="collapsible-header" onClick={() => setResultsCollapsed(!resultsCollapsed)} style={{ marginBottom: '20px', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}>
                  <h2 style={{ margin: 0 }}>Optimization Results</h2>
                  <span className={`toggle-icon ${!resultsCollapsed ? 'open' : ''}`}>v</span>
                </div>

                <div className={`collapsible-content ${resultsCollapsed ? 'collapsed' : ''}`}>
                  <SolutionPanel solution={solution} baseline={baselineSolution} nodes={nodes} vehicles={vehicles} />
                </div>
              </section>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
