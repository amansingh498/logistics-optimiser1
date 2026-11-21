import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Node, Vehicle, VRPSolution, RouteGeometry, TurnStep } from '../types';
import { getVehicleColor } from '../utils/vehicleColors';
import { fetchRoutesGeometry } from '../api/logistics';

interface RouteMapProps {
  nodes: Node[];
  vehicles: Vehicle[];
  solution: VRPSolution | null;
}

function markerClass(type: Node['type']) {
  if (type === 'DEPOT') return 'map-marker depot';
  if (type === 'WAREHOUSE') return 'map-marker warehouse';
  return 'map-marker customer';
}

function markerIcon(node: Node, stopBadge?: { text: string; color: string }) {
  if (stopBadge) {
    return L.divIcon({
      className: `${markerClass(node.type)} sequence-marker`,
      html: `<span style="background: ${stopBadge.color}; border: 2px solid #ffffff; box-shadow: 0 3px 8px rgba(0,0,0,0.35); font-weight: 800;">${stopBadge.text}</span>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -15],
    });
  }

  return L.divIcon({
    className: markerClass(node.type),
    html: `<span>${node.type === 'DEPOT' ? 'D' : node.type === 'WAREHOUSE' ? 'W' : 'C'}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function getManeuverIcon(type?: string): string {
  switch (type) {
    case 'turn': return '↷';
    case 'depart': return '🛫';
    case 'arrive': return '📍';
    case 'continue': return '↑';
    case 'roundabout': return '↻';
    case 'straight': return '→';
    default: return '↳';
  }
}

export const RouteMap: React.FC<RouteMapProps> = ({ nodes, vehicles, solution }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);

  const [routingMode, setRoutingMode] = useState<'road' | 'straight'>('road');
  const [routesGeometry, setRoutesGeometry] = useState<RouteGeometry[] | null>(null);
  const [loadingGeometry, setLoadingGeometry] = useState(false);
  const [geometryError, setGeometryError] = useState<string | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [showDirections, setShowDirections] = useState(false);

  // Initialize Leaflet Map safely with cleanup, reliable tile provider, and ResizeObserver
  useEffect(() => {
    if (!containerRef.current) return;

    // Clean up any stale leaflet ID or instance on the DOM container
    if (mapRef.current) {
      try {
        mapRef.current.remove();
      } catch (e) {
        console.warn('Error removing previous map instance:', e);
      }
      mapRef.current = null;
    }
    if ((containerRef.current as any)._leaflet_id) {
      delete (containerRef.current as any)._leaflet_id;
    }

    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: true,
    }).setView([28.6139, 77.209], 10);

    // Canonical OpenStreetMap raster tiles - 100% free, zero API key required
    const primaryTileLayer = L.tileLayer(
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        crossOrigin: true,
      }
    );

    // Automatic fallback if standard tile endpoint fails
    primaryTileLayer.on('tileerror', (errorEvent: any) => {
      const tile = errorEvent.tile as HTMLImageElement;
      if (tile && !tile.dataset.retried) {
        tile.dataset.retried = 'true';
        const coords = errorEvent.coords;
        tile.src = `https://a.tile.openstreetmap.fr/osmfr/${coords.z}/${coords.x}/${coords.y}.png`;
      }
    });

    primaryTileLayer.addTo(map);

    const layers = L.layerGroup().addTo(map);
    mapRef.current = map;
    layersRef.current = layers;
    setMapInstance(map);

    // Observe container resizing (e.g. switching between Landing and Workspace, or toggling sidebars)
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current) {
          mapRef.current.invalidateSize();
        }
      });
      resizeObserver.observe(containerRef.current);
    }

    // Delayed size invalidations to ensure full layout stabilization
    const t1 = window.setTimeout(() => map.invalidateSize(), 50);
    const t2 = window.setTimeout(() => map.invalidateSize(), 200);
    const t3 = window.setTimeout(() => map.invalidateSize(), 600);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      try {
        map.remove();
      } catch (e) {
        console.warn('Error during map unmount:', e);
      }
      mapRef.current = null;
      layersRef.current = null;
      setMapInstance(null);
      if (containerRef.current && (containerRef.current as any)._leaflet_id) {
        delete (containerRef.current as any)._leaflet_id;
      }
    };
  }, []);

  // Fetch true road geometry from OSRM whenever solution or routingMode changes
  useEffect(() => {
    if (!solution || solution.routes.length === 0) {
      setRoutesGeometry(null);
      setSelectedVehicleId(null);
      return;
    }

    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const routesToFetch = solution.routes
      .map((r) => ({
        vehicle_id: r.vehicle_id,
        stops: r.stops.map((sid) => nodeById.get(sid)).filter((n): n is Node => Boolean(n)),
      }))
      .filter((r) => r.stops.length >= 2);

    if (routesToFetch.length === 0) {
      setRoutesGeometry(null);
      return;
    }

    let isMounted = true;
    setLoadingGeometry(true);
    setGeometryError(null);

    fetchRoutesGeometry(routesToFetch, routingMode === 'road' ? 'osrm' : 'straight_line')
      .then((res) => {
        if (!isMounted) return;
        setRoutesGeometry(res.routes);
        if (res.warnings && res.warnings.length > 0) {
          setGeometryError(res.warnings[0]);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn('Could not fetch road geometries, rendering fallback:', err);
        setGeometryError('Road network service unavailable; falling back to direct paths.');
      })
      .finally(() => {
        if (isMounted) setLoadingGeometry(false);
      });

    return () => {
      isMounted = false;
    };
  }, [solution, nodes, routingMode]);

  // Render Map Layers: Markers, Sequenced Badges, Polylines
  useEffect(() => {
    if (!mapInstance || !layersRef.current) return;
    const map = mapInstance;
    const layers = layersRef.current;

    layers.clearLayers();

    const validNodes = nodes.filter(
      (node) => Number.isFinite(node.lat) && Number.isFinite(node.lon)
    );
    const nodeById = new Map(validNodes.map((node) => [node.id, node]));
    const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
    const bounds = L.latLngBounds([]);

    // Map stop sequence badges per node
    const stopBadges = new Map<number, { text: string; color: string; order: number; vehicleName: string }>();

    if (solution) {
      solution.routes.forEach((route) => {
        const vehicle = vehicleById.get(route.vehicle_id);
        const color = getVehicleColor(route.vehicle_id);
        const vName = vehicle?.name || `Vehicle ${route.vehicle_id}`;

        route.stops.forEach((stopId, idx) => {
          const node = nodeById.get(stopId);
          if (!node) return;

          let badgeText = `${idx}`;
          if (idx === 0 || (idx === route.stops.length - 1 && node.type === 'DEPOT')) {
            badgeText = 'D';
          }

          if (!stopBadges.has(stopId) || stopBadges.get(stopId)!.text === 'D') {
            stopBadges.set(stopId, {
              text: badgeText,
              color,
              order: idx,
              vehicleName: vName,
            });
          }
        });
      });
    }

    // Render node markers
    validNodes.forEach((node) => {
      const latLng: L.LatLngExpression = [node.lat, node.lon];
      bounds.extend(latLng);

      const badge = stopBadges.get(node.id);
      const marker = L.marker(latLng, { icon: markerIcon(node, badge) });

      let popupHtml = `
        <div style="font-family: inherit; font-size: 0.85rem; line-height: 1.4;">
          <strong style="font-size: 0.95rem; display: block; margin-bottom: 4px;">${node.name}</strong>
          <div><strong>Type:</strong> ${node.type}</div>
          <div><strong>Coordinates:</strong> ${node.lat.toFixed(4)}, ${node.lon.toFixed(4)}</div>
      `;

      if (node.type === 'CUSTOMER') {
        popupHtml += `<div><strong>Demand:</strong> ${node.demand.toFixed(0)} units</div>`;
      }

      if (badge && badge.text !== 'D') {
        popupHtml += `
          <div style="margin-top: 6px; padding: 4px 6px; background: rgba(0,0,0,0.06); border-radius: 4px; border-left: 3px solid ${badge.color};">
            <strong>Stop Sequence:</strong> #${badge.order}<br/>
            <strong>Vehicle:</strong> ${badge.vehicleName}
          </div>
        `;
      }

      popupHtml += `</div>`;
      marker.bindPopup(popupHtml).addTo(layers);
    });

    // Render Routes (Road Geometry or Straight Fallback)
    if (solution) {
      solution.routes.forEach((route) => {
        const color = getVehicleColor(route.vehicle_id);
        const vehicle = vehicleById.get(route.vehicle_id);
        const isSelected = selectedVehicleId === null || selectedVehicleId === route.vehicle_id;
        const opacity = isSelected ? (route.feasible ? 0.95 : 0.6) : 0.25;
        const weight = isSelected ? 5 : 3;

        // Try getting road geometry coordinates
        const geo = routesGeometry?.find((g) => g.vehicle_id === route.vehicle_id);
        let polylineCoords: L.LatLngExpression[] = [];

        if (routingMode === 'road' && geo && geo.coordinates.length > 0) {
          polylineCoords = geo.coordinates as L.LatLngExpression[];
        } else {
          // Straight line fallback between stops
          polylineCoords = route.stops
            .map((stopId) => nodeById.get(stopId))
            .filter((node): node is Node => Boolean(node))
            .map((node) => [node.lat, node.lon] as L.LatLngExpression);
        }

        if (polylineCoords.length < 2) return;

        // Casing / Glow background polyline for contrast
        if (isSelected) {
          L.polyline(polylineCoords, {
            color: '#ffffff',
            weight: weight + 3,
            opacity: 0.8,
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(layers);
        }

        const polyline = L.polyline(polylineCoords, {
          color,
          weight,
          opacity,
          lineCap: 'round',
          lineJoin: 'round',
        });

        const providerLabel = geo?.provider === 'osrm' ? 'Turn-by-turn Road Route' : 'Direct Line';
        const routeDistance = geo?.distance_km ?? route.total_distance_km ?? 0;
        const routeDuration = geo?.duration_min ?? route.total_time_min ?? (routeDistance * 1.5);

        polyline.bindPopup(`
          <div style="font-family: inherit; font-size: 0.85rem; line-height: 1.4;">
            <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 6px;">
              <span style="display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: ${color};"></span>
              <strong style="font-size: 0.95rem; color: ${color};">${vehicle?.name || `Vehicle ${route.vehicle_id}`}</strong>
            </div>
            <div><strong>Road Type:</strong> ${providerLabel}</div>
            <div><strong>Distance:</strong> ${routeDistance.toFixed(1)} km</div>
            <div><strong>Est. Time:</strong> ${routeDuration.toFixed(0)} min</div>
            <div><strong>Capacity Utilization:</strong> ${(route.load ?? 0).toFixed(0)} / ${vehicle?.capacity || '?'} (${(((route.load ?? 0) / (vehicle?.capacity || 1)) * 100).toFixed(0)}%)</div>
            <div><strong>Status:</strong> <span style="color: ${route.feasible ? 'var(--success, #16a34a)' : 'var(--error, #dc2626)'}">${route.feasible ? 'Feasible' : 'Infeasible (Over range/capacity)'}</span></div>
          </div>
        `);

        polyline.on('click', () => {
          setSelectedVehicleId(route.vehicle_id);
          setShowDirections(true);
        });

        polyline.addTo(layers);
      });
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }

    window.setTimeout(() => map.invalidateSize(), 0);
  }, [mapInstance, nodes, vehicles, solution, routesGeometry, routingMode, selectedVehicleId]);

  const activeRoute = solution?.routes.find((r) => r.vehicle_id === selectedVehicleId);
  const activeVehicle = vehicles.find((v) => v.id === selectedVehicleId);
  const activeGeometry = routesGeometry?.find((g) => g.vehicle_id === selectedVehicleId);

  return (
    <div className="route-map-shell">
      <div className="route-map-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <h2>Route Map</h2>
          {/* Mode Switch: Road Geometry vs Straight Line */}
          <div className="route-mode-toggle" style={{ pointerEvents: 'auto' }}>
            <button
              className={`mode-btn ${routingMode === 'road' ? 'active' : ''}`}
              onClick={() => setRoutingMode('road')}
              title="Snap routes to actual road network using OSRM"
            >
              🛣️ Road Paths
            </button>
            <button
              className={`mode-btn ${routingMode === 'straight' ? 'active' : ''}`}
              onClick={() => setRoutingMode('straight')}
              title="Draw direct Euclidean connections"
            >
              📏 Direct Lines
            </button>
          </div>
          {loadingGeometry && (
            <span className="route-geo-loading" style={{ pointerEvents: 'auto' }}>
              <span className="spinner-mini"></span> Loading road paths...
            </span>
          )}
        </div>

        {/* Legend */}
        <div className="route-map-legend">
          <span><i className="legend-dot depot"></i>Depot</span>
          <span><i className="legend-dot warehouse"></i>Warehouse</span>
          <span><i className="legend-dot customer"></i>Customer</span>
          {solution?.routes.map((route) => {
            const vehicle = vehicles.find((item) => item.id === route.vehicle_id);
            const isSelected = selectedVehicleId === route.vehicle_id;
            return (
              <span
                key={route.vehicle_id}
                onClick={() => {
                  if (selectedVehicleId === route.vehicle_id) {
                    setSelectedVehicleId(null);
                    setShowDirections(false);
                  } else {
                    setSelectedVehicleId(route.vehicle_id);
                    setShowDirections(true);
                  }
                }}
                style={{
                  cursor: 'pointer',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  background: isSelected ? 'rgba(0,0,0,0.1)' : 'transparent',
                  fontWeight: isSelected ? 800 : 600,
                }}
                title="Click to inspect turn-by-turn directions"
              >
                <i className="legend-line" style={{ background: getVehicleColor(route.vehicle_id) }}></i>
                {vehicle?.name || `Vehicle ${route.vehicle_id}`}
              </span>
            );
          })}
        </div>
      </div>

      {geometryError && (
        <div className="route-map-alert">
          ℹ️ {geometryError}
        </div>
      )}

      {/* Main Leaflet Map Container */}
      <div ref={containerRef} className="route-map"></div>

      {/* Turn-by-Turn Directions Drawer */}
      {showDirections && activeRoute && (
        <div className="turn-directions-drawer">
          <div className="drawer-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                className="vehicle-color-pill"
                style={{ background: getVehicleColor(activeRoute.vehicle_id) }}
              ></span>
              <h3 style={{ margin: 0, fontSize: '0.95rem' }}>
                {activeVehicle?.name || `Vehicle ${activeRoute.vehicle_id}`} Directions
              </h3>
            </div>
            <button className="drawer-close-btn" onClick={() => setShowDirections(false)}>✕</button>
          </div>

          <div className="drawer-metrics">
            <div>
              <span>Road Distance</span>
              <strong>{((activeGeometry?.distance_km ?? activeRoute.total_distance_km) || 0).toFixed(1)} km</strong>
            </div>
            <div>
              <span>Travel Time</span>
              <strong>{((activeGeometry?.duration_min ?? activeRoute.total_time_min) || ((activeGeometry?.distance_km ?? activeRoute.total_distance_km) * 1.5) || 0).toFixed(0)} min</strong>
            </div>
            <div>
              <span>Stops</span>
              <strong>{activeRoute.stops.length}</strong>
            </div>
          </div>

          <div className="directions-steps-list">
            {activeGeometry?.steps && activeGeometry.steps.length > 0 ? (
              activeGeometry.steps.map((step, idx) => (
                <div key={idx} className="direction-step-item">
                  <span className="step-icon">{getManeuverIcon(step.maneuver_type)}</span>
                  <div className="step-content">
                    <div className="step-instruction">{step.instruction}</div>
                    <div className="step-meta">
                      {step.distance_km > 0 && <span>{step.distance_km < 1 ? `${(step.distance_km * 1000).toFixed(0)} m` : `${step.distance_km.toFixed(1)} km`}</span>}
                      {step.duration_min > 0 && <span>• {step.duration_min < 1 ? '< 1 min' : `${step.duration_min.toFixed(0)} min`}</span>}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div style={{ padding: '16px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Turn-by-turn road steps not available for this route. Viewing direct stop sequence:
                <ol style={{ paddingLeft: '20px', marginTop: '10px' }}>
                  {activeRoute.stops.map((sid) => {
                    const node = nodes.find((n) => n.id === sid);
                    return <li key={sid} style={{ marginBottom: '4px' }}>{node?.name || `Stop ${sid}`} ({node?.type})</li>;
                  })}
                </ol>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
