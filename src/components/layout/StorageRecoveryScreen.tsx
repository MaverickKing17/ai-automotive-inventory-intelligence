import React, { useState } from 'react';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';
import { useInventoryStore } from '../../context/InventoryStore';

export const StorageRecoveryScreen: React.FC = () => {
  const { recoveryInfo, storageError, exportRawRecoveryState, recoverResetToDemo } =
    useInventoryStore();
  const [actionError, setActionError] = useState<string | null>(null);

  if (!recoveryInfo) return null;

  const handleReset = () => {
    setActionError(null);
    const res = recoverResetToDemo();
    if (!res.ok) {
      setActionError(res.error);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0E13] text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-xl w-full bg-[#12161E] border border-amber-500/40 rounded-lg p-6 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-lg font-display font-semibold text-slate-100">
              Stored Ledger Recovery Required
            </h1>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              The saved BayLedger state in browser storage failed schema validation and was{' '}
              <strong className="text-slate-200">not</strong> loaded into the workspace. Your original raw payload has been preserved under backup key{' '}
              <span className="font-mono text-cyan-300">{recoveryInfo.backupKey}</span>.
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded bg-[#0B0E13] border border-rose-500/30 text-xs text-rose-300 space-y-1">
          <div className="font-semibold text-rose-200">Validation Error</div>
          <div className="font-mono break-words">{recoveryInfo.error}</div>
        </div>

        {(actionError || storageError) && (
          <div className="p-3 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {actionError ?? storageError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={exportRawRecoveryState}
            className="px-4 py-2 rounded-md text-xs font-semibold border border-cyan-500/40 bg-[#18202C] text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 transition-colors inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export Raw State
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="px-4 py-2 rounded-md text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Demo Data
          </button>
        </div>
      </div>
    </div>
  );
};
