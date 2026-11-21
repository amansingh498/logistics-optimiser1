import { Node, Vehicle, VRPSolution, Edge } from '../types';

export function solveVRPLocally(
  nodes: Node[],
  vehicles: Vehicle[],
  depots: number[],
  customers: number[],
  customEdges?: Edge[]
): VRPSolution {
  const startTime = performance.now();
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // Build distance metric lookup
  const edgeDistanceMap = new Map<string, number>();
  if (customEdges && customEdges.length > 0) {
    for (const e of customEdges) {
      edgeDistanceMap.set(`${e.from_node}->${e.to_node}`, e.distance_km);
    }
  }

  function getDistance(aId: number, bId: number): number {
    if (aId === bId) return 0;
    const direct = edgeDistanceMap.get(`${aId}->${bId}`);
    if (direct !== undefined) return direct;
    const reverse = edgeDistanceMap.get(`${bId}->${aId}`);
    if (reverse !== undefined) return reverse;

    const n1 = nodeMap.get(aId);
    const n2 = nodeMap.get(bId);
    if (!n1 || !n2) return 10.0;

    const latKm = (n1.lat - n2.lat) * 111.32;
    const lonKm = (n1.lon - n2.lon) * 111.32 * Math.cos(((n1.lat + n2.lat) / 2) * (Math.PI / 180));
    return Math.sqrt(latKm * latKm + lonKm * lonKm);
  }

  const unvisited = new Set(customers);
  const routes: VRPSolution['routes'] = [];
  let totalDistanceKm = 0;
  let totalTimeMin = 0;

  for (const vehicle of vehicles) {
    if (unvisited.size === 0) break;

    const depotId = vehicle.depot_id;
    let currentStop = depotId;
    let currentLoad = 0;
    let currentRouteDist = 0;
    const stops: number[] = [depotId];

    while (unvisited.size > 0) {
      let nearestCandidate: number | null = null;
      let minDistance = Infinity;

      for (const candidateId of unvisited) {
        const candidateNode = nodeMap.get(candidateId);
        if (!candidateNode) continue;

        const demand = Math.max(0, candidateNode.demand);
        if (currentLoad + demand > vehicle.capacity) continue;

        const distToCand = getDistance(currentStop, candidateId);
        const distReturn = getDistance(candidateId, depotId);

        if (currentRouteDist + distToCand + distReturn > vehicle.max_range_km) continue;

        if (distToCand < minDistance) {
          minDistance = distToCand;
          nearestCandidate = candidateId;
        }
      }

      if (nearestCandidate === null) break;

      const candDemand = Math.max(0, nodeMap.get(nearestCandidate)?.demand || 0);
      currentLoad += candDemand;
      currentRouteDist += minDistance;
      stops.push(nearestCandidate);
      unvisited.delete(nearestCandidate);
      currentStop = nearestCandidate;
    }

    if (stops.length > 1) {
      const returnDist = getDistance(currentStop, depotId);
      currentRouteDist += returnDist;
      stops.push(depotId);

      routes.push({
        vehicle_id: vehicle.id,
        stops,
        total_distance_km: currentRouteDist,
        load: currentLoad,
        feasible: true,
      });

      totalDistanceKm += currentRouteDist;
      totalTimeMin += currentRouteDist * 1.5;
    }
  }

  const isComplete = unvisited.size === 0;

  return {
    total_distance_km: totalDistanceKm,
    total_time_min: totalTimeMin,
    routes,
    algorithm_used: 'Greedy Heuristic (Client Fallback)',
    is_complete: isComplete,
    execution_time_ms: performance.now() - startTime,
  };
}
