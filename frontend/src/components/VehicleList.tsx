import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Vehicle, Node } from '../types';

interface VehicleListProps {
  vehicles: Vehicle[];
  nodes: Node[];
  onAdd: (vehicle: Vehicle) => void;
  onRemove: (id: number) => void;
}

export const VehicleList: React.FC<VehicleListProps> = ({ vehicles, nodes, onAdd, onRemove }) => {
  const [newVehicle, setNewVehicle] = useState<Partial<Vehicle>>({
    name: '',
    depot_id: nodes.find((n) => n.type === 'DEPOT')?.id || 0,
    capacity: 80,
    max_range_km: 300,
    speed_kmh: 60,
    cost_per_km: 1.0,
  });

  const depots = nodes.filter((n) => n.type === 'DEPOT');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVehicle.name?.trim() || newVehicle.depot_id === undefined) return;

    const vehicle: Vehicle = {
      id: Math.max(0, ...vehicles.map((v) => v.id)) + 1,
      name: newVehicle.name.trim(),
      depot_id: Number(newVehicle.depot_id),
      capacity: Number(newVehicle.capacity),
      max_range_km: Number(newVehicle.max_range_km),
      speed_kmh: Number(newVehicle.speed_kmh),
      cost_per_km: Number(newVehicle.cost_per_km),
    };

    onAdd(vehicle);
    setNewVehicle({ ...newVehicle, name: '' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <form className="panel-card" onSubmit={handleSubmit}>
        <div className="panel-card-title">Add Vehicle</div>
        <div className="form-grid-2">
          <div className="field-group">
            <label>Vehicle Name</label>
            <input
              className="input-sm"
              placeholder="e.g. Delhi Van 5"
              value={newVehicle.name}
              onChange={(e) => setNewVehicle({ ...newVehicle, name: e.target.value })}
            />
          </div>
          <div className="field-group">
            <label>Assigned Depot</label>
            <select
              className="select-sm"
              value={newVehicle.depot_id}
              onChange={(e) => setNewVehicle({ ...newVehicle, depot_id: Number(e.target.value) })}
            >
              {depots.length === 0 && <option value="">No depots available</option>}
              {depots.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field-group">
            <label>Capacity (units)</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              value={newVehicle.capacity}
              onChange={(e) => setNewVehicle({ ...newVehicle, capacity: Number(e.target.value) })}
            />
          </div>
          <div className="field-group">
            <label>Max Range (km)</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              value={newVehicle.max_range_km}
              onChange={(e) => setNewVehicle({ ...newVehicle, max_range_km: Number(e.target.value) })}
            />
          </div>
        </div>

        <button type="submit" className="btn btn-primary">
          <Plus size={14} /> Add Vehicle
        </button>
      </form>

      <div className="panel-card">
        <div className="panel-card-title">Active Fleet ({vehicles.length})</div>
        <ul className="entity-list">
          {vehicles.map((vehicle) => (
            <li key={vehicle.id} className="entity-item">
              <div className="entity-main">
                <strong>{vehicle.name}</strong>
                <span className="tabular-nums">
                  {nodes.find((n) => n.id === vehicle.depot_id)?.name || 'Depot'} · Cap {vehicle.capacity} · Range {vehicle.max_range_km} km
                </span>
              </div>
              <button
                type="button"
                className="btn-remove"
                onClick={() => onRemove(vehicle.id)}
                aria-label={`Remove ${vehicle.name}`}
              >
                <Trash2 size={12} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
