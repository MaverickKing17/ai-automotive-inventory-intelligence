import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Eye, Upload, X } from 'lucide-react';
import { useInventoryStore } from '../../context/InventoryStore';
import { formatCad } from '../../data/canadianConfig';
import {
  CSV_TEMPLATE_HEADERS,
  downloadTextFile,
  parseProductsCsv,
} from '../../services/csvUtils';

interface ImportCsvModalProps {
  open: boolean;
  onClose: () => void;
}

export const ImportCsvModal: React.FC<ImportCsvModalProps> = ({ open, onClose }) => {
  const { state, importProductsBatch } = useInventoryStore();
  const [csvText, setCsvText] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const resetModalState = () => {
    setCsvText('');
    setPreviewOpen(false);
    setError(null);
    setStatusMsg(null);
    submittingRef.current = false;
    setIsSubmitting(false);
  };

  useEffect(() => {
    resetModalState();
  }, [open]);

  const handleClose = () => {
    resetModalState();
    onClose();
  };

  const targetLocationId =
    state.activeLocationId !== 'ALL'
      ? state.activeLocationId
      : state.locations[0]?.id ?? 'loc-north-york';

  const parsed = useMemo(
    () =>
      parseProductsCsv(
        csvText,
        state.settings.shopId,
        targetLocationId,
        state.suppliers,
        state.settings.isDemoDataset
      ),
    [
      csvText,
      state.settings.shopId,
      targetLocationId,
      state.suppliers,
      state.settings.isDemoDataset,
    ]
  );

  const previewSummary = useMemo(() => {
    const ledgerSkus = new Set(state.products.map((p) => p.sku.toUpperCase()));
    const seenInCsv = new Set<string>();
    const rowsToImport: typeof parsed.products = [];
    const skippedDuplicates: { sku: string; name: string; reason: string }[] = [];

    for (const prod of parsed.products) {
      const sku = prod.sku.toUpperCase();
      if (ledgerSkus.has(sku)) {
        skippedDuplicates.push({
          sku,
          name: prod.name,
          reason: 'Duplicate SKU already exists in inventory ledger',
        });
        continue;
      }
      if (seenInCsv.has(sku)) {
        skippedDuplicates.push({
          sku,
          name: prod.name,
          reason: 'Duplicate SKU repeated within CSV',
        });
        continue;
      }
      seenInCsv.add(sku);
      rowsToImport.push(prod);
    }

    return { rowsToImport, skippedDuplicates };
  }, [parsed.products, state.products]);

  if (!open) return null;

  const supplierMap = new Map(state.suppliers.map((s) => [s.id, s.name]));
  const locationMap = new Map(state.locations.map((l) => [l.id, `${l.code} (${l.name})`]));

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setPreviewOpen(false);
        setStatusMsg(null);
        setError(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePreview = () => {
    setError(null);
    setStatusMsg(null);
    if (!csvText.trim()) {
      setError('Paste CSV rows or upload a CSV file before previewing.');
      setPreviewOpen(false);
      return;
    }
    setPreviewOpen(true);
  };

  const handleConfirmImport = () => {
    if (submittingRef.current) return;
    setError(null);
    if (!previewOpen) {
      setError('Preview the parsed rows before confirming import.');
      return;
    }
    if (previewSummary.rowsToImport.length === 0) {
      setError(
        parsed.errors[0] ||
          'No new valid SKUs found to import after skipping duplicates and invalid rows.'
      );
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const res = importProductsBatch(previewSummary.rowsToImport);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCsvText('');
      setPreviewOpen(false);
      if (res.noOp || res.count === 0) {
        setStatusMsg(
          res.message ?? 'Duplicate import skipped (no-op): SKUs already exist in the ledger.'
        );
      } else {
        setStatusMsg(
          `Imported ${res.count} new SKU(s) into the inventory ledger with opening stock movements.`
        );
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-4xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#222936] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-semibold text-slate-100">
              Import Inventory CSV
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Paste CSV data or upload a file, inspect the row-by-row preview, and confirm before writing to the ledger.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 text-slate-400 hover:text-slate-100 rounded-md"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}
          {statusMsg && (
            <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-[#2D3648] bg-[#161B25] text-xs font-medium text-slate-200 hover:border-cyan-500/50 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-cyan-400" />
              <span>Upload CSV File</span>
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() =>
                downloadTextFile('bayledger_blank_template.csv', `${CSV_TEMPLATE_HEADERS}\n`)
              }
              className="inline-flex items-center gap-1.5 text-xs text-cyan-400 hover:text-cyan-300"
            >
              <Download className="w-3.5 h-3.5" />
              Download blank template
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              CSV Content (Header + Product Rows)
            </label>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setPreviewOpen(false);
                setError(null);
                setStatusMsg(null);
              }}
              placeholder={`${CSV_TEMPLATE_HEADERS}\nPaste CSV header and rows here, or upload a .csv file above...`}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md p-3 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Preview Panel */}
          {previewOpen && (
            <div className="space-y-3 bg-[#0D1117] border border-[#262E3D] rounded-md p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-[#1E2532] pb-2">
                <span className="font-semibold text-slate-100">Import Preview</span>
                <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                  <span className="text-emerald-400">
                    To Import: {previewSummary.rowsToImport.length}
                  </span>
                  <span className="text-amber-400">
                    Skipped (Duplicates): {previewSummary.skippedDuplicates.length}
                  </span>
                  <span className={parsed.errors.length > 0 ? 'text-rose-400' : 'text-slate-400'}>
                    Row Errors: {parsed.errors.length}
                  </span>
                </div>
              </div>

              {parsed.errors.length > 0 && (
                <div className="p-3 rounded bg-rose-500/10 border border-rose-500/30 space-y-1.5">
                  <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Per-Row Validation Errors ({parsed.errors.length})
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-[11px] font-mono text-rose-200">
                    {parsed.errors.map((errText, idx) => (
                      <li key={`${idx}-${errText}`}>{errText}</li>
                    ))}
                  </ul>
                </div>
              )}

              {previewSummary.skippedDuplicates.length > 0 && (
                <div className="p-3 rounded bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                  <div className="text-xs font-semibold text-amber-300">
                    Skipped Duplicate SKUs ({previewSummary.skippedDuplicates.length})
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-[11px] font-mono text-amber-200">
                    {previewSummary.skippedDuplicates.map((dup, idx) => (
                      <li key={`${dup.sku}-${idx}`}>
                        {dup.sku} ({dup.name}) — {dup.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {previewSummary.rowsToImport.length > 0 ? (
                <div className="overflow-x-auto border border-[#1E2532] rounded">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-[#151B26] text-slate-400 border-b border-[#1E2532]">
                        <th className="py-2 px-3">SKU</th>
                        <th className="py-2 px-2">Product Name</th>
                        <th className="py-2 px-2">Category</th>
                        <th className="py-2 px-2">Unit</th>
                        <th className="py-2 px-2 text-right">On Hand</th>
                        <th className="py-2 px-2 text-right">Reserved</th>
                        <th className="py-2 px-2 text-right">Cost (CAD)</th>
                        <th className="py-2 px-2">Location</th>
                        <th className="py-2 px-3">Supplier</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2532]">
                      {previewSummary.rowsToImport.map((item) => (
                        <tr key={item.sku}>
                          <td className="py-2 px-3 font-mono text-cyan-400 whitespace-nowrap">{item.sku}</td>
                          <td className="py-2 px-2 text-slate-200">{item.name}</td>
                          <td className="py-2 px-2 text-slate-300 whitespace-nowrap">{item.category}</td>
                          <td className="py-2 px-2 text-slate-300 whitespace-nowrap">{item.unitOfMeasure}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-100">
                            {item.quantityOnHand}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-400">
                            {item.reservedQuantity}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                            {formatCad(item.purchaseCostCad)}
                          </td>
                          <td className="py-2 px-2 text-slate-300">
                            <div className="whitespace-nowrap">{item.storageLocation}</div>
                            <div className="text-[10px] text-slate-500">
                              {locationMap.get(item.locationId) ?? item.locationId}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-slate-300">
                            {supplierMap.get(item.supplierId) ?? 'Unknown'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  No new valid rows ready to import.
                </p>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-[#222936] flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 border border-[#2D3648] hover:bg-[#1A202C]"
            >
              {statusMsg ? 'Done' : 'Cancel'}
            </button>

            {!previewOpen ? (
              <button
                type="button"
                onClick={handlePreview}
                disabled={!csvText.trim()}
                className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" />
                Preview Import
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={previewSummary.rowsToImport.length === 0 || isSubmitting}
                className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isSubmitting
                  ? 'Importing...'
                  : `Confirm Import (${previewSummary.rowsToImport.length} SKU(s))`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
