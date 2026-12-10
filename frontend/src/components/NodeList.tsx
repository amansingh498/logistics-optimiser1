import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Node, NodeType } from '../types';

interface NodeListProps {
  nodes: Node[];
  onAdd: (node: Node) => void;
  onRemove: (id: number) => void;
}

function formatHHMM(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = Math.floor(mins % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const NodeList: React.FC<NodeListProps> = ({ nodes, onAdd, onRemove }) => {
  const [search, setSearch] = useState('');
  const [newNode, setNewNode] = useState<Partial<Node>>({
    name: '',
    type: 'CUSTOMER',
    lat: 28.61,
    lon: 77.20,
    demand: 10,
    time_window_open: 0,
    time_window_close: 1440,
    service_time_min: 10,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNode.name?.trim()) return;

    const node: Node = {
      id: Math.max(0, ...nodes.map((n) => n.id)) + 1,
      name: newNode.name.trim(),
      type: newNode.type as NodeType,
      lat: Number(newNode.lat),
      lon: Number(newNode.lon),
      demand: Number(newNode.demand),
      time_window_open: Number(newNode.time_window_open ?? 0),
      time_window_close: Number(newNode.time_window_close ?? 1440),
      service_time_min: Number(newNode.service_time_min ?? 0),
    };

    onAdd(node);
    setNewNode({ ...newNode, name: '' });
  };

  const filteredNodes = nodes.filter((n) =>
    n.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <form className="panel-card" onSubmit={handleSubmit}>
        <div className="panel-card-title">Add Location</div>
        <div className="form-grid-2">
          <div className="field-group">
            <label>Name</label>
            <input
              className="input-sm"
              placeholder="e.g. Connaught Place"
              value={newNode.name}
              onChange={(e) => setNewNode({ ...newNode, name: e.target.value })}
            />
          </div>
          <div className="field-group">
            <label>Type</label>
            <select
              className="select-sm"
              value={newNode.type}
              onChange={(e) => setNewNode({ ...newNode, type: e.target.value as NodeType })}
            >
              <option value="CUSTOMER">Customer</option>
              <option value="DEPOT">Depot</option>
              <option value="WAREHOUSE">Warehouse</option>
            </select>
          </div>
        </div>

        <div className="form-grid-3">
          <div className="field-group">
            <label>Latitude</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              step="0.001"
              value={newNode.lat}
              onChange={(e) => setNewNode({ ...newNode, lat: Number(e.target.value) })}
            />
          </div>
          <div className="field-group">
            <label>Longitude</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              step="0.001"
              value={newNode.lon}
              onChange={(e) => setNewNode({ ...newNode, lon: Number(e.target.value) })}
            />
          </div>
          <div className="field-group">
            <label>Demand</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              value={newNode.demand}
              onChange={(e) => setNewNode({ ...newNode, demand: Number(e.target.value) })}
            />
          </div>
        </div>

        <div className="form-grid-3">
          <div className="field-group">
            <label>TW Open (m)</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              value={newNode.time_window_open}
              onChange={(e) => setNewNode({ ...newNode, time_window_open: Number(e.target.value) })}
            />
          </div>
          <div className="field-group">
            <label>TW Close (m)</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              value={newNode.time_window_close}
              onChange={(e) => setNewNode({ ...newNode, time_window_close: Number(e.target.value) })}
            />
          </div>
          <div className="field-group">
            <label>Service (m)</label>
            <input
              className="input-sm tabular-nums"
              type="number"
              value={newNode.service_time_min}
              onChange={(e) => setNewNode({ ...newNode, service_time_min: Number(e.target.value) })}
            />
          </div>
        </div>

        <button type="submit" className="btn btn-primary">
          <Plus size={14} /> Add Location
        </button>
      </form>

      <div className="panel-card">
        <div className="panel-card-title">
          <span>Locations ({nodes.length})</span>
          <input
            className="input-sm"
            style={{ width: '150px' }}
            placeholder="Filter stops..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <ul className="entity-list">
          {filteredNodes.slice(0, 100).map((node) => (
            <li key={node.id} className="entity-item">
              <div className="entity-main">
                <strong>{node.name}</strong>
                <span className="tabular-nums">
                  {node.lat.toFixed(3)}, {node.lon.toFixed(3)} · Demand {node.demand}
                  {(node.time_window_open !== undefined || node.time_window_close !== undefined) &&
                    ` · ${formatHHMM(node.time_window_open ?? 0)}–${formatHHMM(node.time_window_close ?? 1440)}`}
                </span>
              </div>
              <div className="entity-actions">
                <span className={`type-badge ${node.type.toLowerCase()}`}>{node.type}</span>
                <button
                  type="button"
                  className="btn-remove"
                  onClick={() => onRemove(node.id)}
                  aria-label={`Remove ${node.name}`}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </li>
          ))}
          {filteredNodes.length > 100 && (
            <li className="import-help" style={{ textAlign: 'center', padding: '6px' }}>
              Showing first 100 of {filteredNodes.length} locations.
            </li>
          )}
        </ul>
      </div>
    </div>
  );
};
