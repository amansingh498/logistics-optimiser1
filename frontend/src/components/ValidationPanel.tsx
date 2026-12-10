import React from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { ValidationReport } from '../types';

interface ValidationPanelProps {
  report: ValidationReport | null;
}

export const ValidationPanel: React.FC<ValidationPanelProps> = ({ report }) => {
  if (!report) return null;

  return (
    <section className={`validation-card ${report.is_valid ? 'valid' : 'invalid'}`}>
      <div className="validation-top">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          {report.is_valid ? <CheckCircle2 size={14} color="var(--success)" /> : <AlertCircle size={14} color="var(--danger)" />}
          {report.is_valid ? 'Scenario Validated' : 'Validation Issues'}
        </span>
        <span className="tabular-nums" style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 500 }}>
          {report.errors.length} errors · {report.warnings.length} warnings
        </span>
      </div>

      {report.errors.length > 0 && (
        <div className="validation-list">
          <strong>Errors</strong>
          <ul>
            {report.errors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        </div>
      )}

      {report.warnings.length > 0 && (
        <div className="validation-list">
          <strong>Warnings</strong>
          <ul>
            {report.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
};
