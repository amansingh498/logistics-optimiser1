import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { ImportFiles, importScenarioData } from '../api/importData';
import { ImportedScenarioData } from '../types';

interface DataImportPanelProps {
  onImport: (data: ImportedScenarioData, mode: 'replace' | 'append') => void;
}

export const DataImportPanel: React.FC<DataImportPanelProps> = ({ onImport }) => {
  const [files, setFiles] = useState<ImportFiles>({});
  const [mode, setMode] = useState<'replace' | 'append'>('replace');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updateFile = (key: keyof ImportFiles, fileList: FileList | null) => {
    setFiles({ ...files, [key]: fileList?.[0] || null });
    setErrorMsg(null);
  };

  const handleImport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!files.depots && !files.orders && !files.vehicles) {
      setErrorMsg('Select at least one CSV or XLSX file.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const imported = await importScenarioData(files);
      onImport(imported, mode);
    } catch (error: any) {
      setErrorMsg(error.message || 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="panel-card" onSubmit={handleImport}>
      <div className="panel-card-title">Import CSV / XLSX</div>

      <label className="file-input-label">
        Depots File
        <input type="file" accept=".csv,.xlsx" onChange={(event) => updateFile('depots', event.target.files)} />
      </label>
      <label className="file-input-label">
        Orders File
        <input type="file" accept=".csv,.xlsx" onChange={(event) => updateFile('orders', event.target.files)} />
      </label>
      <label className="file-input-label">
        Vehicles File
        <input type="file" accept=".csv,.xlsx" onChange={(event) => updateFile('vehicles', event.target.files)} />
      </label>

      <div className="field-group">
        <label>Import Mode</label>
        <select className="select-sm" value={mode} onChange={(event) => setMode(event.target.value as 'replace' | 'append')}>
          <option value="replace">Replace current scenario</option>
          <option value="append">Append to current scenario</option>
        </select>
      </div>

      {errorMsg && (
        <div className="alert-banner error" style={{ padding: '6px 10px' }}>
          <span>{errorMsg}</span>
        </div>
      )}

      <button type="submit" className="btn btn-primary" disabled={loading}>
        <Upload size={14} /> {loading ? 'Importing...' : 'Import Scenario'}
      </button>

      <div className="import-help">
        Columns: depots (name, lat, lon), orders (name, lat, lon, demand), vehicles (name, capacity, max_range_km, depot_id).
      </div>
    </form>
  );
};
