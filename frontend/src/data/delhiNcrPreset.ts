import { Node, Vehicle } from '../types';

export const DELHI_NCR_PRESET: { nodes: Node[]; vehicles: Vehicle[] } = {
  nodes: [
    { id: 0, name: 'Okhla Phase III Hub (Depot)', type: 'DEPOT', lat: 28.5494, lon: 77.2725, demand: 0, time_window_open: 0, time_window_close: 1440, service_time_min: 0 },
    { id: 1, name: 'Gurugram Cyberhub Depot', type: 'DEPOT', lat: 28.4950, lon: 77.0895, demand: 0, time_window_open: 0, time_window_close: 1440, service_time_min: 0 },
    { id: 2, name: 'Noida Sec-62 Warehouse', type: 'WAREHOUSE', lat: 28.6279, lon: 77.3649, demand: 0, time_window_open: 0, time_window_close: 1440, service_time_min: 0 },
    { id: 3, name: 'Connaught Place', type: 'CUSTOMER', lat: 28.6315, lon: 77.2167, demand: 20, time_window_open: 480, time_window_close: 780, service_time_min: 10 },
    { id: 4, name: 'Saket Select Citywalk', type: 'CUSTOMER', lat: 28.5286, lon: 77.2194, demand: 25, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
    { id: 5, name: 'Karol Bagh Market', type: 'CUSTOMER', lat: 28.6514, lon: 77.1907, demand: 15, time_window_open: 540, time_window_close: 900, service_time_min: 10 },
    { id: 6, name: 'Lajpat Nagar Central', type: 'CUSTOMER', lat: 28.5677, lon: 77.2433, demand: 20, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
    { id: 7, name: 'Dwarka Sector 12', type: 'CUSTOMER', lat: 28.5921, lon: 77.0460, demand: 30, time_window_open: 540, time_window_close: 960, service_time_min: 12 },
    { id: 8, name: 'Vasant Kunj Mall', type: 'CUSTOMER', lat: 28.5419, lon: 77.1552, demand: 18, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
    { id: 9, name: 'Rohini Sector 7', type: 'CUSTOMER', lat: 28.7041, lon: 77.1170, demand: 22, time_window_open: 540, time_window_close: 960, service_time_min: 10 },
    { id: 10, name: 'Noida Sector 18', type: 'CUSTOMER', lat: 28.5708, lon: 77.3271, demand: 25, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
    { id: 11, name: 'Indirapuram Habitat', type: 'CUSTOMER', lat: 28.6415, lon: 77.3714, demand: 20, time_window_open: 540, time_window_close: 900, service_time_min: 10 },
    { id: 12, name: 'Faridabad NIT', type: 'CUSTOMER', lat: 28.3974, lon: 77.3025, demand: 28, time_window_open: 540, time_window_close: 960, service_time_min: 12 },
    { id: 13, name: 'Sohna Road Gurugram', type: 'CUSTOMER', lat: 28.4190, lon: 77.0398, demand: 24, time_window_open: 480, time_window_close: 900, service_time_min: 10 },
    { id: 14, name: 'Hauz Khas Village', type: 'CUSTOMER', lat: 28.5535, lon: 77.1942, demand: 15, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
    { id: 15, name: 'Mayur Vihar Phase 1', type: 'CUSTOMER', lat: 28.6090, lon: 77.2943, demand: 20, time_window_open: 540, time_window_close: 900, service_time_min: 10 },
    { id: 16, name: 'Pitampura TV Tower', type: 'CUSTOMER', lat: 28.6989, lon: 77.1389, demand: 18, time_window_open: 540, time_window_close: 960, service_time_min: 10 },
    { id: 17, name: 'Janakpuri District', type: 'CUSTOMER', lat: 28.6289, lon: 77.0810, demand: 22, time_window_open: 540, time_window_close: 960, service_time_min: 10 },
    { id: 18, name: 'DLF Phase IV Gurugram', type: 'CUSTOMER', lat: 28.4682, lon: 77.0835, demand: 20, time_window_open: 480, time_window_close: 840, service_time_min: 10 },
    { id: 19, name: 'Greater Noida Pari Chowk', type: 'CUSTOMER', lat: 28.4651, lon: 77.5105, demand: 30, time_window_open: 600, time_window_close: 1020, service_time_min: 15 },
  ],
  vehicles: [
    { id: 0, name: 'Delhi Van 1 (Okhla)', depot_id: 0, capacity: 120, max_range_km: 250 },
    { id: 1, name: 'Noida Truck 2 (Okhla)', depot_id: 0, capacity: 140, max_range_km: 300 },
    { id: 2, name: 'Gurugram EV 3', depot_id: 1, capacity: 100, max_range_km: 200 },
    { id: 3, name: 'West Delhi Van 4 (Okhla)', depot_id: 0, capacity: 120, max_range_km: 250 },
  ],
};

export function generateDelhi200StopScenario(): { nodes: Node[]; vehicles: Vehicle[] } {
  const nodes: Node[] = [
    { id: 0, name: 'Okhla Central Hub', type: 'DEPOT', lat: 28.5494, lon: 77.2725, demand: 0, time_window_open: 0, time_window_close: 1440, service_time_min: 0 },
    { id: 1, name: 'Gurugram West Hub', type: 'DEPOT', lat: 28.4950, lon: 77.0895, demand: 0, time_window_open: 0, time_window_close: 1440, service_time_min: 0 },
  ];

  // Deterministic pseudo-random generator for reproducible 200-stop benchmark in UI
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 2; i <= 201; i++) {
    nodes.push({
      id: i,
      name: `NCR Stop #${i - 1}`,
      type: 'CUSTOMER',
      lat: Number((28.42 + rand() * 0.30).toFixed(5)),
      lon: Number((77.03 + rand() * 0.38).toFixed(5)),
      demand: 5 + Math.floor(rand() * 4) * 5,
      time_window_open: 0,
      time_window_close: 1440,
      service_time_min: 5,
    });
  }

  const vehicles: Vehicle[] = [];
  for (let v = 0; v < 20; v++) {
    vehicles.push({
      id: v,
      name: `Fleet-${v + 1}`,
      depot_id: v % 2 === 0 ? 0 : 1,
      capacity: 150,
      max_range_km: 400,
    });
  }

  return { nodes, vehicles };
}
