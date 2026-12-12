import React, { useState } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { useInventoryStore } from '../../context/InventoryStore';
import { downloadTextFile, parseProductsCsv } from '../../services/csvUtils';

const SAMPLE_CSV = `SKU,Name,ManufacturerPartNumber,Brand,Category,CompatibleVehicles,UnitOfMeasure,QuantityOnHand,ReservedQuantity,MinStockThreshold,ReorderPoint,SafetyStockLevel,MaxStockLevel,PurchaseCostCAD,SellingPriceCAD,StorageLocation,Supplier
FLT-TRN-201,Automatic Transmission Filter Kit,WIX-58840,WIX Filters,Filters,Ford F-150 10R80 (2018-2024),Each,6,0,3,5,2,14,42.50,84.00,Aisle 1 — Bin C02,NAPA Auto Parts
WPR-BM-22IN,Winter-Duty Beam Wiper Blade 22" (550mm),BOS-22A,Bosch ICON,Wipers,Universal 22" Driver/Passenger,Each,12,0,6,10,5,30,18.90,35.00,Aisle 4 — Rack W03,Carquest Auto Parts`;

interface ImportCsvModalProps {
  open: boolean;
  onClose: () => void;
}

export const ImportCsvModal: React.FC<ImportCsvModalProps> = ({ open, onClose }) => {
  const { state, importProductsBatch } = useInventoryStore();
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!open) return null;

  const targetLocationId =
    state.activeLocationId !== 'ALL'
      ? state.activeLocationId
      : state.locations[0]?.id ?? 'loc-north-york';

  const parsed = parseProductsCsv(
    csvText,
    state.settings.shopId,
    targetLocationId,
    state.suppliers,
    state.settings.isDemoDataset
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setStatusMsg(null);
        setError(null);
      }
    };
    reader.readAsText(file);
  };

  const handleImport = () => {
    setError(null);
    if (parsed.products.length === 0) {
      setError(parsed.errors[0] || 'No valid product rows found to import.');
      return;
    }
    const res = importProductsBatch(parsed.products);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setStatusMsg(`Imported ${res.count} new SKU(s) into the inventory ledger.`);
    setTimeout(() => {
      onClose();
      setStatusMsg(null);
    }, 900);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-2xl flex flex-col">
        <div className="px-6 py-4 border-b border-[#222936] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-semibold text-slate-100">
              Import Inventory CSV
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Bulk-add physical automotive SKUs. Duplicate SKUs already in the ledger are skipped.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-100 rounded-md"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}
          {statusMsg && (
            <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {statusMsg}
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
              onClick={() => downloadTextFile('bayledger_import_template.csv', SAMPLE_CSV)}
              className="inline-flex items-center gap-1.5 text-xs text-cyan-400 hover:text-cyan-300"
            >
              <Download className="w-3.5 h-3.5" />
              Download Sample CSV Template
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              CSV Content Preview / Editor
            </label>
            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 bg-[#0D1117] border border-[#222936] rounded-md px-3 py-2">
            <span>
              Parsed <strong className="text-slate-100 font-mono">{parsed.products.length}</strong>{' '}
              valid row(s)
            </span>
            {parsed.errors.length > 0 && (
              <span className="text-amber-400">{parsed.errors.length} warning(s)</span>
            )}
          </div>

          <div className="pt-3 border-t border-[#222936] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 border border-[#2D3648]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImport}
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              Import {parsed.products.length} SKU(s)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
