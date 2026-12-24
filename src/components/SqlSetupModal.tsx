import { useState } from 'react';
import { Check, Copy, Database, X } from 'lucide-react';
import {
  PHASE_1_SCHEMA_SQL,
  PHASE_2_SCHEMA_SQL,
  PHASE_3_SCHEMA_SQL,
  PHASE_4_SCHEMA_SQL,
  PHASE_5_SCHEMA_SQL,
  PHASE_6_AUDIT_BATCH1_SQL,
  PHASE_7_AUDIT_BATCH2_SQL,
  PHASE_8_AUDIT_BATCH3_SQL,
  PHASE_9_AUDIT_BATCH4_SQL,
  PHASE_10_WORKFLOW_SQL,
  PHASE_11_DPA_PERUBAHAN_SQL,
  PHASE_12_SUMBER_ON_LRA_SQL,
} from '../lib/phase1Sql.ts';

interface SqlSetupModalProps {
  open: boolean;
  onClose: () => void;
}

export function SqlSetupModal({ open, onClose }: SqlSetupModalProps) {
  const [selectedPhase, setSelectedPhase] = useState<
    | 'phase1'
    | 'phase2'
    | 'phase3'
    | 'phase4'
    | 'phase5'
    | 'batch1'
    | 'batch2'
    | 'batch3'
    | 'batch4'
    | 'workflow10'
    | 'dpa11'
    | 'sumber12'
  >('sumber12');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const currentSql =
    selectedPhase === 'phase1'
      ? PHASE_1_SCHEMA_SQL
      : selectedPhase === 'phase2'
        ? PHASE_2_SCHEMA_SQL
        : selectedPhase === 'phase3'
          ? PHASE_3_SCHEMA_SQL
          : selectedPhase === 'phase4'
            ? PHASE_4_SCHEMA_SQL
            : selectedPhase === 'phase5'
              ? PHASE_5_SCHEMA_SQL
              : selectedPhase === 'batch1'
                ? PHASE_6_AUDIT_BATCH1_SQL
                : selectedPhase === 'batch2'
                  ? PHASE_7_AUDIT_BATCH2_SQL
                  : selectedPhase === 'batch3'
                    ? PHASE_8_AUDIT_BATCH3_SQL
                    : selectedPhase === 'batch4'
                      ? PHASE_9_AUDIT_BATCH4_SQL
                      : selectedPhase === 'workflow10'
                        ? PHASE_10_WORKFLOW_SQL
                        : selectedPhase === 'dpa11'
                          ? PHASE_11_DPA_PERUBAHAN_SQL
                          : PHASE_12_SUMBER_ON_LRA_SQL;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentSql);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sql-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#2B3052] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] text-white">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h2 id="sql-modal-title" className="text-base font-semibold text-slate-900 dark:text-white">
                Skrip Migrasi SQL, RLS & RPC Supabase
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Jalankan migrasi 001 s.d. 009 secara berurutan di Supabase Dashboard · SQL Editor
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#252A4B] p-1">
              {(
                [
                  ['phase1', '001 · Fase 1'],
                  ['phase2', '002 · Fase 2'],
                  ['phase3', '003 · Fase 3'],
                  ['phase4', '004 · Fase 4'],
                  ['phase5', '005 · Fase 5'],
                  ['batch1', '006 · Audit B1'],
                  ['batch2', '007 · Audit B2'],
                  ['batch3', '008 · Audit B3'],
                  ['batch4', '009 · Audit B4'],
                  ['workflow10', '010 · Alur Master-LRA-BKU'],
                  ['dpa11', '011 · DPA Perubahan'],
                  ['sumber12', '012 · Sumber di LRA'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedPhase(key)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    selectedPhase === key
                      ? 'bg-white dark:bg-[#1D213B] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0369A1] whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Tersalin' : 'Salin Skrip'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-[#2B3052] p-2 text-slate-500 dark:text-slate-400 transition-colors hover:bg-slate-50 dark:hover:bg-[#242847] hover:text-slate-900 dark:hover:text-white"
              aria-label="Tutup jendela SQL"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="overflow-auto bg-slate-950 p-5">
          <pre className="font-mono text-xs leading-relaxed text-slate-100 whitespace-pre-wrap">
            {currentSql}
          </pre>
        </div>
      </div>
    </div>
  );
}
