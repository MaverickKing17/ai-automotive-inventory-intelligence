import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Plus, Trash2, X } from 'lucide-react';
import { useInventoryStore } from '../../context/InventoryStore';
import { formatCad } from '../../data/canadianConfig';
import { createUniqueId, MAX_COST_CAD, MAX_QUANTITY } from '../../services/inventoryEngine';
import { PurchaseOrder } from '../../types/inventory';

export interface DraftPoLineSeed {
  productId: string;
  orderedQty: number;
  unitCostCad: number;
}

interface DraftPoLineInput {
  productId: string;
  orderedQty: string;
  unitCostCad: string;
}

interface CreatePoModalProps {
  open: boolean;
  initialSupplierId?: string;
  initialLocationId?: string;
  initialLines?: DraftPoLineSeed[];
  source?: PurchaseOrder['source'];
  onClose: () => void;
  onCreated?: (poNumber: string) => void;
}

function parseStrictNumber(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return NaN;
  return Number(trimmed);
}

function getSafeLeadTimeDays(leadTimeDays?: number): number {
  if (
    typeof leadTimeDays === 'number' &&
    Number.isFinite(leadTimeDays) &&
    leadTimeDays >= 0 &&
    leadTimeDays <= 365
  ) {
    return leadTimeDays;
  }
  return 3;
}

export const CreatePoModal: React.FC<CreatePoModalProps> = ({
  open,
  initialSupplierId,
  initialLocationId,
  initialLines,
  source = 'Manual',
  onClose,
  onCreated,
}) => {
  const { state, createPurchaseOrder } = useInventoryStore();
  const activeProducts = state.products.filter((p) => p.status !== 'Archived');

  const [supplierId, setSupplierId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftPoLineInput[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      submittingRef.current = false;
      setIsSubmitting(false);
      setNotice(null);
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setError(null);
    setNotice(null);
    submittingRef.current = false;
    setIsSubmitting(false);
    setIdempotencyKey(createUniqueId('po-idem'));
    const supId = initialSupplierId || state.suppliers[0]?.id || '';
    setSupplierId(supId);
    const sup = state.suppliers.find((s) => s.id === supId);
    const lead = getSafeLeadTimeDays(sup?.leadTimeDays);
    const eta = new Date(Date.now() + lead * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setExpectedDeliveryDate(eta);
    setLocationId(
      initialLocationId ||
        (state.activeLocationId !== 'ALL'
          ? state.activeLocationId
          : state.locations[0]?.id ?? 'loc-north-york')
    );
    setNotes(
      source === 'Replenishment Recommendation'
        ? 'Draft generated from BayLedger replenishment recommendations for human review.'
        : ''
    );

    if (initialLines && initialLines.length > 0) {
      setLines(
        initialLines.map((l) => ({
          productId: l.productId,
          orderedQty: String(l.orderedQty),
          unitCostCad: String(l.unitCostCad),
        }))
      );
    } else {
      setLines([{ productId: '', orderedQty: '', unitCostCad: '' }]);
    }
  }, [
    open,
    initialSupplierId,
    initialLocationId,
    initialLines,
    source,
    state.activeLocationId,
    state.locations,
    state.suppliers,
  ]);

  if (!open) return null;

  const subtotalCents = lines.reduce((s, l) => {
    const qty = parseStrictNumber(l.orderedQty);
    const cost = parseStrictNumber(l.unitCostCad);
    if (
      !Number.isFinite(qty) ||
      qty <= 0 ||
      qty > MAX_QUANTITY ||
      !Number.isFinite(cost) ||
      cost < 0 ||
      cost > MAX_COST_CAD
    ) {
      return s;
    }
    return s + Math.round(qty * cost * 100);
  }, 0);
  const subtotal = subtotalCents / 100;
  const taxCents = Math.round(subtotalCents * state.settings.taxConfig.totalRate);
  const taxAmount = taxCents / 100;
  const total = (subtotalCents + taxCents) / 100;
  const selectedSupplier = state.suppliers.find((s) => s.id === supplierId);
  const selectedLocation = state.locations.find((loc) => loc.id === locationId);
  const supplierMinimumCad = selectedSupplier?.minimumOrderCad ?? 0;
  const belowSupplierMinimum =
    Boolean(selectedSupplier) &&
    Number.isFinite(supplierMinimumCad) &&
    supplierMinimumCad > 0 &&
    subtotal < supplierMinimumCad;

  const lineMismatches = lines.map((l) => {
    const prod = activeProducts.find((p) => p.id === l.productId);
    if (!prod) {
      return { supplierMismatch: null as string | null, locationMismatch: null as string | null };
    }
    const prodSupplierName =
      state.suppliers.find((s) => s.id === prod.supplierId)?.name ?? prod.supplierId;
    const prodLocCode =
      state.locations.find((loc) => loc.id === prod.locationId)?.code ?? prod.locationId;
    const supplierMismatch =
      supplierId && prod.supplierId !== supplierId
        ? `Assigned supplier is ${prodSupplierName} (PO supplier: ${selectedSupplier?.name ?? supplierId}).`
        : null;
    const locationMismatch =
      locationId && prod.locationId !== locationId
        ? `Assigned shop location is ${prodLocCode} (PO receiving location: ${selectedLocation?.code ?? locationId}).`
        : null;
    return { supplierMismatch, locationMismatch };
  });
  const mismatchCount = lineMismatches.filter(
    (m) => m.supplierMismatch !== null || m.locationMismatch !== null
  ).length;

  const handleAddLine = () => {
    setLines([...lines, { productId: '', orderedQty: '', unitCostCad: '' }]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = createPurchaseOrder({
        supplierId,
        locationId,
        expectedDeliveryDate,
        notes,
        source,
        idempotencyKey,
        lines: lines.map((l) => ({
          productId: l.productId,
          orderedQty: parseStrictNumber(l.orderedQty),
          unitCostCad: parseStrictNumber(l.unitCostCad),
        })),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.noOp) {
        setNotice(
          res.message ?? `Duplicate submission ignored (no-op): ${res.po.poNumber} was already created.`
        );
        return;
      }
      onCreated?.(res.po.poNumber);
      onClose();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#222936] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-semibold text-slate-100">
              Create Draft Purchase Order
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Creates a Draft PO for manager review and approval before ordering.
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

        <form noValidate onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
              {notice}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">Supplier *</label>
              <select
                value={supplierId}
                onChange={(e) => {
                  const supId = e.target.value;
                  setSupplierId(supId);
                  const sup = state.suppliers.find((s) => s.id === supId);
                  if (sup) {
                    const safeLead = getSafeLeadTimeDays(sup.leadTimeDays);
                    setExpectedDeliveryDate(
                      new Date(Date.now() + safeLead * 24 * 60 * 60 * 1000)
                        .toISOString()
                        .slice(0, 10)
                    );
                  }
                }}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100"
              >
                {state.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.leadTimeDays}d lead · {s.paymentTerms})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Expected Delivery *
              </label>
              <input
                type="date"
                required
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Receiving Location
              </label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100"
              >
                {state.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.code} · {loc.city}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">Order Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery dock instructions or repair order priority..."
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-300">Order Line Items</h3>
              <button
                type="button"
                onClick={handleAddLine}
                className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line
              </button>
            </div>

            <div className="border border-[#222936] rounded-md divide-y divide-[#222936]">
              {lines.map((line, index) => {
                const qtyNum = parseStrictNumber(line.orderedQty);
                const costNum = parseStrictNumber(line.unitCostCad);
                const lineSubtotal =
                  Number.isFinite(qtyNum) &&
                  qtyNum > 0 &&
                  qtyNum <= MAX_QUANTITY &&
                  Number.isFinite(costNum) &&
                  costNum >= 0 &&
                  costNum <= MAX_COST_CAD
                    ? qtyNum * costNum
                    : 0;
                const mismatch = lineMismatches[index];
                return (
                  <div key={`${index}`} className="p-3 space-y-2 bg-[#0D1117]">
                    <div className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-12 sm:col-span-6">
                        <select
                          value={line.productId}
                          onChange={(e) => {
                            const prod = activeProducts.find((p) => p.id === e.target.value);
                            const next = [...lines];
                            next[index] = {
                              ...next[index],
                              productId: e.target.value,
                              unitCostCad: prod ? String(prod.purchaseCostCad) : '',
                            };
                            setLines(next);
                          }}
                          className="w-full bg-[#12161E] border border-[#2A3344] rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                        >
                          <option value="">Select automotive part (SKU)...</option>
                          {activeProducts.map((p) => {
                            const locCode =
                              state.locations.find((loc) => loc.id === p.locationId)?.code ??
                              p.locationId;
                            const supName =
                              state.suppliers.find((s) => s.id === p.supplierId)?.name ??
                              p.supplierId;
                            return (
                              <option key={p.id} value={p.id}>
                                {p.sku} — {p.name} ({locCode} · {supName})
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <input
                          type="number"
                          step="any"
                          placeholder="Qty"
                          value={line.orderedQty}
                          onChange={(e) => {
                            const next = [...lines];
                            next[index] = {
                              ...next[index],
                              orderedQty: e.target.value,
                            };
                            setLines(next);
                          }}
                          aria-label="Order quantity"
                          className="w-full bg-[#12161E] border border-[#2A3344] rounded-md px-2 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                        />
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Cost"
                          value={line.unitCostCad}
                          onChange={(e) => {
                            const next = [...lines];
                            next[index] = {
                              ...next[index],
                              unitCostCad: e.target.value,
                            };
                            setLines(next);
                          }}
                          aria-label="Unit cost CAD"
                          className="w-full bg-[#12161E] border border-[#2A3344] rounded-md px-2 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-1 text-right text-xs font-mono tabular-nums text-slate-200">
                        {formatCad(lineSubtotal)}
                      </div>
                      <div className="col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((_, idx) => idx !== index))}
                          className="p-1 text-slate-500 hover:text-rose-400"
                          aria-label="Remove line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {(mismatch?.supplierMismatch || mismatch?.locationMismatch) && (
                      <div className="text-[11px] text-amber-300 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          {[mismatch.supplierMismatch, mismatch.locationMismatch]
                            .filter(Boolean)
                            .join(' ')}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {mismatchCount > 0 && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {mismatchCount} line item(s) mismatch the selected PO supplier or receiving
                location. Change the PO supplier/location or remove mismatched SKUs before saving.
              </span>
            </div>
          )}

          {belowSupplierMinimum && selectedSupplier && (
            <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Below supplier minimum order of{' '}
                <strong>{formatCad(supplierMinimumCad)} CAD</strong> for {selectedSupplier.name}{' '}
                (current pre-tax subtotal: {formatCad(subtotal)} CAD). Saving this draft PO is still
                permitted.
              </span>
            </div>
          )}

          <div className="bg-[#0D1117] border border-[#222936] rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="text-slate-400">
              Provincial Tax Applied:{' '}
              <span className="text-slate-200 font-medium">{state.settings.taxConfig.label}</span>
            </div>
            <div className="flex items-center gap-6 font-mono tabular-nums">
              <div>
                <span className="text-slate-400">Subtotal: </span>
                <span className="text-slate-200">{formatCad(subtotal)}</span>
              </div>
              <div>
                <span className="text-slate-400">Tax: </span>
                <span className="text-slate-200">{formatCad(taxAmount)}</span>
              </div>
              <div>
                <span className="text-slate-400">Total: </span>
                <span className="text-cyan-400 font-semibold">{formatCad(total)} CAD</span>
              </div>
            </div>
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
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Saving Draft...' : 'Save Draft Purchase Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
