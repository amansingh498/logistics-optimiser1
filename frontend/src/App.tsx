import { useState, useEffect } from 'react';
import {
  Compass,
  Play,
  Loader2,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Route as RouteIcon,
  MapPin,
  Truck,
  Database,
  RefreshCw,
  Check,
  X,
  ExternalLink,
} from 'lucide-react';
import './App.css';
import { Node, Vehicle, Edge, VRPSolution, ValidationReport } from './types';
import { API_BASE, checkBackendHealth, solveVRP, compareVRP, validateScenario, buildDistanceMatrix } from './api/logistics';
import { saveConfig, loadConfig, listConfigs } from './api/db';
import { solveVRPLocally } from './utils/localSolver';
import { DELHI_NCR_PRESET, generateDelhi200StopScenario } from './data/delhiNcrPreset';
import { NodeList } from './components/NodeList';
import { VehicleList } from './components/VehicleList';
import { SolutionPanel } from './components/SolutionPanel';
import { RouteMap } from './components/RouteMap';
import { DataImportPanel } from './components/DataImportPanel';
import { ValidationPanel } from './components/ValidationPanel';

const DEFAULT_NODES: Node[] = [
  { id: 0, name: 'Central Depot', type: 'DEPOT', lat: 28.61, lon: 77.20, demand: 0, time_window_open: 0, time_window_close: 1440, service_time_min: 0 },
  { id: 1, name: 'Warehouse North', type: 'WAREHOUSE', lat: 28.65, lon: 77.21, demand: 0, time_window_open: 0, time_window_close: 1440, service_time_min: 0 },
  { id: 2, name: 'Customer A', type: 'CUSTOMER', lat: 28.67, lon: 77.23, demand: 30, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
  { id: 3, name: 'Customer B', type: 'CUSTOMER', lat: 28.62, lon: 77.18, demand: 25, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
  { id: 4, name: 'Customer C', type: 'CUSTOMER', lat: 28.68, lon: 77.19, demand: 40, time_window_open: 540, time_window_close: 900, service_time_min: 10 },
];

const DEFAULT_VEHICLES: Vehicle[] = [
  { id: 0, name: 'Heavy Truck', depot_id: 0, capacity: 80, max_range_km: 300 },
  { id: 1, name: 'Light Van', depot_id: 0, capacity: 50, max_range_km: 200 },
];

function App() {
  const [nodes, setNodes] = useState<Node[]>(DEFAULT_NODES);
  const [vehicles, setVehicles] = useState<Vehicle[]>(DEFAULT_VEHICLES);
  const [configName, setConfigName] = useState('Default Scenario');
  const [selectedPreset, setSelectedPreset] = useState('default');
  const [savedConfigs, setSavedConfigs] = useState<string[]>([]);

  const [solution, setSolution] = useState<VRPSolution | null>(null);
  const [baselineSolution, setBaselineSolution] = useState<VRPSolution | null>(null);
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);

  const [isInspectorCollapsed, setIsInspectorCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<'routes' | 'locations' | 'fleet' | 'data'>('routes');

  const [matrixStatus, setMatrixStatus] = useState('Matrix initializing...');
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [backendState, setBackendState] = useState<'checking' | 'online' | 'sleeping'>('checking');
  const [solveError, setSolveError] = useState<string | null>(null);
  const [solveNotice, setSolveNotice] = useState<string | null>(null);

  const [strategy, setStrategy] = useState<'GREEDY_2OPT' | 'METAHEURISTIC'>('METAHEURISTIC');
  const [useMlEta, setUseMlEta] = useState(true);
  const [departureHour, setDepartureHour] = useState(9);
  const [weather, setWeather] = useState<'clear' | 'rain' | 'fog' | 'heatwave'>('clear');

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = window.localStorage.getItem('routeforge-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const customerCount = nodes.filter((n) => n.type === 'CUSTOMER').length;
  const totalDemand = nodes.filter((n) => n.type === 'CUSTOMER').reduce((s, n) => s + Math.max(0, n.demand), 0);
  const totalCapacity = vehicles.reduce((s, v) => s + Math.max(0, v.capacity), 0);

  useEffect(() => {
    fetchConfigs();
    let active = true;
    checkBackendHealth()
      .then(() => {
        if (active) setBackendState('online');
      })
      .catch(() => {
        if (active) setBackendState('sleeping');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem('routeforge-theme', theme);
  }, [theme]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      runValidation(false);
      if (nodes.length >= 2) {
        prepareDistanceMatrix();
      }
    }, 350);
    return () => window.clearTimeout(timeoutId);
  }, [nodes, useMlEta, departureHour, weather]);

  const fetchConfigs = async () => {
    try {
      const names = await listConfigs();
      setSavedConfigs(names);
    } catch {
      // Ignore if backend is offline
    }
  };

  const handlePresetChange = async (value: string) => {
    setSelectedPreset(value);
    setSolution(null);
    setBaselineSolution(null);
    setSolveError(null);
    setSolveNotice(null);

    if (value === 'default') {
      setNodes(DEFAULT_NODES);
      setVehicles(DEFAULT_VEHICLES);
      setConfigName('Default Scenario');
    } else if (value === 'delhi-ncr') {
      setNodes(DELHI_NCR_PRESET.nodes);
      setVehicles(DELHI_NCR_PRESET.vehicles);
      setConfigName('Delhi-NCR Dispatch (20 stops)');
    } else if (value === 'delhi-200') {
      const preset = generateDelhi200StopScenario();
      setNodes(preset.nodes);
      setVehicles(preset.vehicles);
      setConfigName('Delhi-NCR 200-Stop Scale');
    } else if (value.startsWith('saved:')) {
      const name = value.slice(6);
      try {
        const data = await loadConfig(name);
        setNodes(data.nodes);
        setVehicles(data.vehicles);
        setConfigName(name);
      } catch (err: any) {
        setSolveError(`Failed to load "${name}": ${err.message}`);
      }
    }
  };

  const handleSave = async () => {
    const name = configName.trim();
    if (!name) return setSolveError('Enter a scenario name before saving.');
    try {
      await saveConfig(name, nodes, vehicles);
      setConfigName(name);
      setSolveNotice(`Saved scenario "${name}".`);
      fetchConfigs();
    } catch (err: any) {
      setSolveError(`Save failed: ${err.message}`);
    }
  };

  const handleImport = (data: { nodes: Node[]; vehicles: Vehicle[]; warnings: string[] }, mode: 'replace' | 'append') => {
    if (mode === 'replace') {
      setNodes(data.nodes);
      setVehicles(data.vehicles);
    } else {
      const nodeIdMap = new Map<number, number>();
      const usedNodeIds = new Set(nodes.map((n) => n.id));
      let nextNodeId = Math.max(0, ...nodes.map((n) => n.id)) + 1;

      const importedNodes = data.nodes.map((n) => {
        let id = n.id;
        if (usedNodeIds.has(id)) {
          while (usedNodeIds.has(nextNodeId)) nextNodeId += 1;
          id = nextNodeId;
        }
        usedNodeIds.add(id);
        nodeIdMap.set(n.id, id);
        return { ...n, id };
      });

      const usedVehIds = new Set(vehicles.map((v) => v.id));
      let nextVehId = Math.max(0, ...vehicles.map((v) => v.id)) + 1;
      const importedVehicles = data.vehicles.map((v) => {
        let id = v.id;
        if (usedVehIds.has(id)) {
          while (usedVehIds.has(nextVehId)) nextVehId += 1;
          id = nextVehId;
        }
        usedVehIds.add(id);
        return { ...v, id, depot_id: nodeIdMap.get(v.depot_id) ?? v.depot_id };
      });

      setNodes([...nodes, ...importedNodes]);
      setVehicles([...vehicles, ...importedVehicles]);
    }
    setSolution(null);
    setBaselineSolution(null);
    setActiveTab('routes');
  };

  const buildStraightLineEdges = () => {
    const dynamicEdges: Edge[] = [];
    let eid = 0;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const n1 = nodes[i], n2 = nodes[j];
        const latKm = (n1.lat - n2.lat) * 111.32;
        const lonKm = (n1.lon - n2.lon) * 111.32 * Math.cos(((n1.lat + n2.lat) / 2) * (Math.PI / 180));
        const dist = Math.sqrt(latKm * latKm + lonKm * lonKm);
        dynamicEdges.push({ id: eid++, from_node: n1.id, to_node: n2.id, distance_km: dist, time_min: dist * 1.5 });
      }
    }
    return dynamicEdges;
  };

  const runValidation = async (showNotice: boolean) => {
    setValidating(true);
    try {
      const report = await validateScenario(nodes, vehicles);
      setValidationReport(report);
      if (showNotice) {
        if (report.is_valid) setSolveNotice('Scenario validation passed.');
        else setSolveError(`Validation failed: ${report.errors.join(' · ')}`);
      }
      return report;
    } catch {
      return null;
    } finally {
      setValidating(false);
    }
  };

  const prepareDistanceMatrix = async () => {
    if (nodes.length < 2) {
      setMatrixStatus('Need >= 2 locations');
      return [];
    }
    setLoadingMatrix(true);
    setMatrixStatus('Building matrix...');
    try {
      const matrix = await buildDistanceMatrix(nodes, {
        use_ml_eta: useMlEta,
        departure_hour: departureHour,
        day_of_week: 1,
        weather,
      });
      const mlTag = matrix.ml_eta_applied
        ? ` · ML ETA (${departureHour}:00, ${weather})`
        : '';
      const providerName = matrix.provider === 'osrm' ? 'OSRM Road' : 'Euclidean';
      setMatrixStatus(`${providerName} · ${matrix.edges.length} edges${mlTag}`);
      setBackendState('online');
      return matrix.edges;
    } catch {
      const fallbackEdges = buildStraightLineEdges();
      setMatrixStatus(`Local Euclidean · ${fallbackEdges.length} edges`);
      return fallbackEdges;
    } finally {
      setLoadingMatrix(false);
    }
  };

  const handleSolve = async () => {
    setSolveError(null);
    setSolveNotice(null);
    const depots = nodes.filter((n) => n.type === 'DEPOT').map((n) => n.id);
    const customers = nodes.filter((n) => n.type === 'CUSTOMER').map((n) => n.id);
    const warehouses = nodes.filter((n) => n.type === 'WAREHOUSE').map((n) => n.id);

    if (depots.length === 0 || customers.length === 0 || vehicles.length === 0) {
      setSolveError('At least 1 depot, 1 customer, and 1 vehicle are required.');
      return;
    }

    setLoading(true);
    try {
      const report = await runValidation(false);
      if (report && !report.is_valid) {
        setSolveError(`Validation failed: ${report.errors.join(' · ')}`);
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
      } catch {
        try {
          result = await solveVRP(nodes, dynamicEdges, vehicles, depots, customers, warehouses, strategy);
        } catch (solveErr: any) {
          result = solveVRPLocally(nodes, vehicles, depots, customers, dynamicEdges);
          setSolveNotice(`Solved locally (${solveErr.message})`);
        }
      }

      setBaselineSolution(baseline);
      setSolution(result);
      setActiveTab('routes');
    } catch (err: any) {
      setSolveError(err.message || 'Optimization failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="console-shell" data-theme={theme}>
      <header className="console-topbar">
        <div className="topbar-brand-group">
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => setIsInspectorCollapsed(!isInspectorCollapsed)}
            title={isInspectorCollapsed ? 'Show Inspector' : 'Hide Inspector'}
          >
            {isInspectorCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          </button>
          <div className="brand-mark">
            <span className="brand-icon"><Compass size={14} /></span>
            <span>RouteForge</span>
          </div>
          <span className={`status-pill ${validationReport?.is_valid === false ? 'invalid' : ''}`}>
            <span className="status-dot" />
            {validationReport?.is_valid === false ? 'Needs fixes' : 'Ready'}
          </span>
        </div>

        <div className="topbar-controls">
          <select
            className="select-sm"
            value={selectedPreset}
            onChange={(e) => handlePresetChange(e.target.value)}
            title="Scenario preset"
          >
            <option value="default">Default (5 stops)</option>
            <option value="delhi-ncr">Delhi-NCR (20 stops)</option>
            <option value="delhi-200">Delhi-NCR (200 stops)</option>
            {savedConfigs.length > 0 && (
              <optgroup label="Saved Scenarios">
                {savedConfigs.map((name) => (
                  <option key={name} value={`saved:${name}`}>{name}</option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            className="select-sm"
            value={strategy}
            onChange={(e) => setStrategy(e.target.value as 'GREEDY_2OPT' | 'METAHEURISTIC')}
            title="Optimization solver"
          >
            <option value="METAHEURISTIC">SA Metaheuristic + DP</option>
            <option value="GREEDY_2OPT">2-Opt + Held-Karp DP</option>
          </select>

          <div className="control-divider" />

          <label className={`ml-toggle-chip ${useMlEta ? 'active' : ''}`} title="Adjust travel times with NYC TLC ML ETA model">
            <input type="checkbox" checked={useMlEta} onChange={(e) => setUseMlEta(e.target.checked)} />
            <span>ML ETA</span>
          </label>

          {useMlEta && (
            <>
              <select
                className="select-sm tabular-nums"
                value={departureHour}
                onChange={(e) => setDepartureHour(Number(e.target.value))}
              >
                <option value={8}>08:00 Peak</option>
                <option value={9}>09:00 Peak</option>
                <option value={13}>13:00 Midday</option>
                <option value={18}>18:00 Peak</option>
                <option value={22}>22:00 Night</option>
              </select>
              <select
                className="select-sm"
                value={weather}
                onChange={(e) => setWeather(e.target.value as 'clear' | 'rain' | 'fog' | 'heatwave')}
              >
                <option value="clear">Clear</option>
                <option value="rain">Rain</option>
                <option value="fog">Fog</option>
                <option value="heatwave">Heatwave</option>
              </select>
            </>
          )}

          <div className="control-divider" />

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSolve}
            disabled={loading}
          >
            {loading ? <Loader2 size={13} className="spin" /> : <Play size={13} />}
            {loading ? 'Optimizing...' : 'Optimize Routes'}
          </button>

          <a
            className="btn btn-secondary"
            href={API_BASE}
            target="_blank"
            rel="noreferrer"
            title={`Open backend API (${API_BASE})`}
            style={{ textDecoration: 'none' }}
          >
            <span>API</span>
            <ExternalLink size={12} />
          </a>

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      <div className="workspace-split">
        <aside className={`inspector-pane ${isInspectorCollapsed ? 'collapsed' : ''}`}>
          <div className="inspector-tabs">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'routes' ? 'active' : ''}`}
              onClick={() => setActiveTab('routes')}
            >
              <RouteIcon size={13} /> Routes
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'locations' ? 'active' : ''}`}
              onClick={() => setActiveTab('locations')}
            >
              <MapPin size={13} /> Stops ({nodes.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'fleet' ? 'active' : ''}`}
              onClick={() => setActiveTab('fleet')}
            >
              <Truck size={13} /> Fleet ({vehicles.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'data' ? 'active' : ''}`}
              onClick={() => setActiveTab('data')}
            >
              <Database size={13} /> Data
            </button>
          </div>

          <div className="inspector-body">
            {backendState !== 'online' && (
              <div className="alert-banner info">
                <span>
                  {backendState === 'checking'
                    ? 'Connecting to backend...'
                    : 'Backend is deployed on Render free tier and may take ~30–50s to start on the first request.'}{' '}
                  <a href={API_BASE} target="_blank" rel="noreferrer" className="inline-api-link">
                    Open API <ExternalLink size={11} />
                  </a>
                </span>
              </div>
            )}

            {solveError && (
              <div className="alert-banner error">
                <span>{solveError}</span>
                <button type="button" className="alert-close" onClick={() => setSolveError(null)}>
                  <X size={13} />
                </button>
              </div>
            )}

            {solveNotice && (
              <div className="alert-banner success">
                <span>{solveNotice}</span>
                <button type="button" className="alert-close" onClick={() => setSolveNotice(null)}>
                  <X size={13} />
                </button>
              </div>
            )}

            {activeTab === 'routes' && (
              <>
                <div className="kpi-grid-4 tabular-nums">
                  <div className="kpi-card">
                    <div className="kpi-label">Stops</div>
                    <div className="kpi-value">{customerCount}</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Fleet</div>
                    <div className="kpi-value">{vehicles.length}</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Demand</div>
                    <div className="kpi-value">{totalDemand.toFixed(0)}</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Capacity</div>
                    <div className="kpi-value">{totalCapacity.toFixed(0)}</div>
                  </div>
                </div>

                {solution ? (
                  <SolutionPanel
                    solution={solution}
                    baseline={baselineSolution}
                    nodes={nodes}
                    vehicles={vehicles}
                  />
                ) : (
                  <div className="empty-state">
                    Select a scenario preset or configure stops, then click <strong>Optimize Routes</strong> to run the solver and compare against the Naive Greedy baseline.
                  </div>
                )}
              </>
            )}

            {activeTab === 'locations' && (
              <NodeList
                nodes={nodes}
                onAdd={(n) => setNodes([...nodes, n])}
                onRemove={(id) => {
                  setNodes(nodes.filter((n) => n.id !== id));
                  setVehicles(vehicles.filter((v) => v.depot_id !== id));
                }}
              />
            )}

            {activeTab === 'fleet' && (
              <VehicleList
                vehicles={vehicles}
                nodes={nodes}
                onAdd={(v) => setVehicles([...vehicles, v])}
                onRemove={(id) => setVehicles(vehicles.filter((v) => v.id !== id))}
              />
            )}

            {activeTab === 'data' && (
              <>
                <div className="panel-card">
                  <div className="panel-card-title">Scenario Persistence</div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      className="input-sm"
                      style={{ flex: 1 }}
                      value={configName}
                      onChange={(e) => setConfigName(e.target.value)}
                      placeholder="Scenario name"
                    />
                    <button type="button" className="btn btn-primary" onClick={handleSave}>
                      <Check size={13} /> Save
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: 1 }}
                      onClick={() => prepareDistanceMatrix()}
                      disabled={loadingMatrix}
                    >
                      <RefreshCw size={13} className={loadingMatrix ? 'spin' : ''} /> Rebuild Matrix
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: 1 }}
                      onClick={() => runValidation(true)}
                      disabled={validating}
                    >
                      {validating ? 'Checking...' : 'Validate'}
                    </button>
                  </div>
                </div>

                <ValidationPanel report={validationReport} />
                <DataImportPanel onImport={handleImport} />
              </>
            )}
          </div>

          <div className="inspector-footer tabular-nums">
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {matrixStatus}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: '22px', padding: '0 7px', fontSize: '11px' }}
              onClick={() => prepareDistanceMatrix()}
              disabled={loadingMatrix}
            >
              <RefreshCw size={11} className={loadingMatrix ? 'spin' : ''} />
            </button>
          </div>
        </aside>

        <main className="map-viewport">
          <RouteMap nodes={nodes} vehicles={vehicles} solution={solution} />
        </main>
      </div>
    </div>
  );
}

export default App;
