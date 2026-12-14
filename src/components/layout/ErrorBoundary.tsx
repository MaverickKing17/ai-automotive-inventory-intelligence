import React from 'react';
import { AlertTriangle, Download, RefreshCw, RotateCcw } from 'lucide-react';
import { createDemoState } from '../../data/demoData';
import { downloadTextFile } from '../../services/csvUtils';
import {
  BACKUP_STORAGE_KEY,
  persistStateToStorage,
  STORAGE_KEY,
} from '../../services/statePersistence';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  resetError: string | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      resetError: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('BayLedger ErrorBoundary caught error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleExportRaw = () => {
    let raw = '';
    try {
      raw =
        window.localStorage.getItem(STORAGE_KEY) ??
        window.localStorage.getItem(BACKUP_STORAGE_KEY) ??
        '';
    } catch {
      raw = '';
    }
    downloadTextFile(
      'bayledger-error-backup.json',
      raw || JSON.stringify({ error: this.state.errorMessage }, null, 2),
      'application/json;charset=utf-8;'
    );
  };

  private handleResetToDemo = () => {
    const fresh = createDemoState();
    const res = persistStateToStorage(fresh);
    if (!res.ok) {
      this.setState({ resetError: res.error });
      return;
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#0B0E13] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#12161E] border border-rose-500/40 rounded-lg p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h1 className="text-lg font-display font-semibold text-slate-100">
                BayLedger Encountered a Runtime Error
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                Rendering was halted safely to prevent data corruption. You can reload the page, export your stored ledger JSON, or reset storage to the demo dataset.
              </p>
            </div>
          </div>

          <div className="p-3 rounded bg-[#0B0E13] border border-[#222936] text-xs font-mono text-rose-300 break-words">
            {this.state.errorMessage}
          </div>

          {this.state.resetError && (
            <div className="p-3 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {this.state.resetError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleExportRaw}
              className="px-4 py-2 rounded-md text-xs font-medium border border-[#2D3648] bg-[#141923] text-slate-200 hover:border-cyan-500/50 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export Raw State
            </button>
            <button
              type="button"
              onClick={this.handleResetToDemo}
              className="px-4 py-2 rounded-md text-xs font-medium border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Demo Data
            </button>
          </div>
        </div>
      </div>
    );
  }
}
