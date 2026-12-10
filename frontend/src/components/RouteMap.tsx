import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Route as RouteIcon, Minus, Loader2, Navigation, X, CornerDownRight } from 'lucide-react';
import { Node, Vehicle, VRPSolution, RouteGeometry } from '../types';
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
      html: `<span style="background: ${stopBadge.color}; border: 2px solid #ffffff; box-shadow: 0 2px 6px rgba(0,0,0,0.35); font-weight: 700;">${stopBadge.text}</span>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      popupAnchor: [0, -14],
    });
  }

  return L.divIcon({
    className: markerClass(node.type),
    html: `<span>${node.type === 'DEPOT' ? 'D' : node.type === 'WAREHOUSE' ? 'W' : 'C'}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -13],
  });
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

  useEffect(() => {
    if (!containerRef.current) return;

    if (mapRef.current) {
      try {
        mapRef.current.remove();
      } catch {
        // Ignore cleanup errors
      }
      mapRef.current = null;
    }
    if ((containerRef.current as any)._leaflet_id) {
      delete (containerRef.current as any)._leaflet_id;
    }

    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: true,
    }).setView([28.6139, 77.209], 11);

    const primaryTileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
      crossOrigin: true,
    });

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

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current) mapRef.current.invalidateSize();
      });
      resizeObserver.observe(containerRef.current);
    }

    const t1 = window.setTimeout(() => map.invalidateSize(), 50);
    const t2 = window.setTimeout(() => map.invalidateSize(), 250);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (resizeObserver) resizeObserver.disconnect();
      try {
        map.remove();
      } catch {
        // Ignore cleanup errors
      }
      mapRef.current = null;
      layersRef.current = null;
      setMapInstance(null);
      if (containerRef.current && (containerRef.current as any)._leaflet_id) {
        delete (containerRef.current as any)._leaflet_id;
      }
    };
  }, []);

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
      .catch(() => {
        if (!isMounted) return;
        setGeometryError('Road geometry unavailable; rendering direct paths.');
      })
      .finally(() => {
        if (isMounted) setLoadingGeometry(false);
      });

    return () => {
      isMounted = false;
    };
  }, [solution, nodes, routingMode]);

  useEffect(() => {
    if (!mapInstance || !layersRef.current) return;
    const map = mapInstance;
    const layers = layersRef.current;

    layers.clearLayers();

    const validNodes = nodes.filter((node) => Number.isFinite(node.lat) && Number.isFinite(node.lon));
    const nodeById = new Map(validNodes.map((node) => [node.id, node]));
    const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
    const bounds = L.latLngBounds([]);

    const stopBadges = new Map<number, { text: string; color: string; order: number; vehicleName: string }>();

    if (solution) {
      solution.routes.forEach((route) => {
        const vehicle = vehicleById.get(route.vehicle_id);
        const color = getVehicleColor(route.vehicle_id);
        const vName = vehicle?.name || `Vehicle ${route.vehicle_id}`;

        route.stops.forEach((stopId, idx) => {
          const node = nodeById.get(stopId);
          if (!node) return;
          const badgeText = idx === 0 || (idx === route.stops.length - 1 && node.type === 'DEPOT') ? 'D' : `${idx}`;
          if (!stopBadges.has(stopId) || stopBadges.get(stopId)!.text === 'D') {
            stopBadges.set(stopId, { text: badgeText, color, order: idx, vehicleName: vName });
          }
        });
      });
    }

    validNodes.forEach((node) => {
      const latLng: L.LatLngExpression = [node.lat, node.lon];
      bounds.extend(latLng);
      const badge = stopBadges.get(node.id);
      const marker = L.marker(latLng, { icon: markerIcon(node, badge) });

      let popupHtml = `
        <div style="font-family: inherit; font-size: 12px; line-height: 1.4;">
          <strong style="font-size: 13px; display: block; margin-bottom: 3px;">${node.name}</strong>
          <div>Type: ${node.type}</div>
          <div>Coords: ${node.lat.toFixed(4)}, ${node.lon.toFixed(4)}</div>
      `;
      if (node.type === 'CUSTOMER') {
        popupHtml += `<div>Demand: ${node.demand.toFixed(0)} units</div>`;
      }
      if (badge && badge.text !== 'D') {
        popupHtml += `<div style="margin-top: 4px; font-weight: 600;">Stop #${badge.order} (${badge.vehicleName})</div>`;
      }
      popupHtml += `</div>`;
      marker.bindPopup(popupHtml).addTo(layers);
    });

    if (solution) {
      solution.routes.forEach((route) => {
        const color = getVehicleColor(route.vehicle_id);
        const vehicle = vehicleById.get(route.vehicle_id);
        const isSelected = selectedVehicleId === null || selectedVehicleId === route.vehicle_id;
        const opacity = isSelected ? (route.feasible ? 0.92 : 0.55) : 0.22;
        const weight = isSelected ? 4 : 2.5;

        const geo = routesGeometry?.find((g) => g.vehicle_id === route.vehicle_id);
        const polylineCoords: L.LatLngExpression[] =
          routingMode === 'road' && geo && geo.coordinates.length > 0
            ? (geo.coordinates as L.LatLngExpression[])
            : route.stops
                .map((stopId) => nodeById.get(stopId))
                .filter((node): node is Node => Boolean(node))
                .map((node) => [node.lat, node.lon] as L.LatLngExpression);

        if (polylineCoords.length < 2) return;

        if (isSelected) {
          L.polyline(polylineCoords, {
            color: '#ffffff',
            weight: weight + 2.5,
            opacity: 0.75,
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

        const routeDistance = geo?.distance_km ?? route.total_distance_km ?? 0;
        const routeDuration = geo?.duration_min ?? route.total_time_min ?? routeDistance * 1.5;

        polyline.bindPopup(`
          <div style="font-family: inherit; font-size: 12px; line-height: 1.45;">
            <strong style="color: ${color};">${vehicle?.name || `Vehicle ${route.vehicle_id}`}</strong>
            <div>Distance: ${routeDistance.toFixed(1)} km</div>
            <div>Est. Time: ${routeDuration.toFixed(0)} min</div>
            <div>Load: ${(route.load ?? 0).toFixed(0)} / ${vehicle?.capacity || '?'}</div>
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
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
    }

    window.setTimeout(() => map.invalidateSize(), 0);
  }, [mapInstance, nodes, vehicles, solution, routesGeometry, routingMode, selectedVehicleId]);

  const activeRoute = solution?.routes.find((r) => r.vehicle_id === selectedVehicleId);
  const activeVehicle = vehicles.find((v) => v.id === selectedVehicleId);
  const activeGeometry = routesGeometry?.find((g) => g.vehicle_id === selectedVehicleId);

  return (
    <div className="route-map-shell">
      <div className="map-overlay-bar">
        <div className="map-segmented">
          <button
            type="button"
            className={`map-seg-btn ${routingMode === 'road' ? 'active' : ''}`}
            onClick={() => setRoutingMode('road')}
          >
            <RouteIcon size={13} /> Road Paths
          </button>
          <button
            type="button"
            className={`map-seg-btn ${routingMode === 'straight' ? 'active' : ''}`}
            onClick={() => setRoutingMode('straight')}
          >
            <Minus size={13} /> Direct Lines
          </button>
          {loadingGeometry && (
            <span className="map-seg-btn" style={{ cursor: 'default' }}>
              <Loader2 size={13} className="spin" /> Loading
            </span>
          )}
        </div>

        <div className="map-legend-pill">
          <span className="legend-item"><i className="legend-dot depot" />Depot</span>
          <span className="legend-item"><i className="legend-dot warehouse" />Warehouse</span>
          <span className="legend-item"><i className="legend-dot customer" />Customer</span>
          {solution?.routes.slice(0, 8).map((route) => {
            const vehicle = vehicles.find((item) => item.id === route.vehicle_id);
            const isSelected = selectedVehicleId === route.vehicle_id;
            return (
              <span
                key={route.vehicle_id}
                className="legend-item"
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
                  fontWeight: isSelected ? 700 : 500,
                  textDecoration: isSelected ? 'underline' : 'none',
                }}
              >
                <i className="legend-line" style={{ background: getVehicleColor(route.vehicle_id) }} />
                {vehicle?.name || `V${route.vehicle_id}`}
              </span>
            );
          })}
        </div>
      </div>

      {geometryError && <div className="route-map-alert">{geometryError}</div>}

      <div ref={containerRef} className="route-map" />

      {showDirections && activeRoute && (
        <div className="turn-directions-drawer">
          <div className="drawer-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Navigation size={14} color={getVehicleColor(activeRoute.vehicle_id)} />
              <strong style={{ fontSize: '12px' }}>
                {activeVehicle?.name || `Vehicle ${activeRoute.vehicle_id}`}
              </strong>
            </div>
            <button type="button" className="btn-remove" onClick={() => setShowDirections(false)}>
              <X size={12} />
            </button>
          </div>

          <div className="drawer-metrics tabular-nums">
            <div>
              <span>Distance</span>
              <strong>{((activeGeometry?.distance_km ?? activeRoute.total_distance_km) || 0).toFixed(1)} km</strong>
            </div>
            <div>
              <span>Duration</span>
              <strong>
                {((activeGeometry?.duration_min ?? activeRoute.total_time_min) || ((activeGeometry?.distance_km ?? activeRoute.total_distance_km) * 1.5) || 0).toFixed(0)} min
              </strong>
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
                  <CornerDownRight size={13} style={{ flexShrink: 0, marginTop: '2px', color: 'var(--text-muted)' }} />
                  <div>
                    <div>{step.instruction}</div>
                    <div className="step-meta tabular-nums">
                      {step.distance_km > 0 &&
                        (step.distance_km < 1 ? `${(step.distance_km * 1000).toFixed(0)} m` : `${step.distance_km.toFixed(1)} km`)}
                      {step.duration_min > 0 &&
                        ` · ${step.duration_min < 1 ? '< 1 min' : `${step.duration_min.toFixed(0)} min`}`}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <ol style={{ paddingLeft: '18px', margin: '8px 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
                {activeRoute.stops.map((sid, idx) => {
                  const node = nodes.find((n) => n.id === sid);
                  return (
                    <li key={`${sid}-${idx}`} style={{ marginBottom: '4px' }}>
                      {node?.name || `Stop ${sid}`}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
