import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useInventoryStore } from '../../context/InventoryStore';
import { createUniqueId, previewStockMovement } from '../../services/inventoryEngine';
import { StockMovement, StockMovementType } from '../../types/inventory';

const MOVEMENT_TYPES: { value: StockMovementType; label: string; hint: string }[] = [
  {
    value: 'PURCHASE_RECEIVED',
    label: 'Purchase Received (+)',
    hint: 'Increases physical stock from supplier delivery.',
  },
  {
    value: 'REPAIR_CONSUMED',
    label: 'Consumed on Repair Job (−)',
    hint: 'Deducts physical stock used on a vehicle repair work order.',
  },
  {
    value: 'STOCK_RESERVATION',
    label: 'Reserve for Repair Job',
    hint: 'Allocates available stock to a repair job without changing physical on-hand count.',
  },
  {
    value: 'RESERVATION_RELEASE',
    label: 'Release Reservation',
    hint: 'Returns previously reserved units back to available stock.',
  },
  {
    value: 'SUPPLIER_RETURN',
    label: 'Supplier Return (−)',
    hint: 'Deducts stock returned to distributor under RMA/credit.',
  },
  {
    value: 'CUSTOMER_RETURN',
    label: 'Customer Return (+)',
    hint: 'Restocks unopened parts returned by a customer.',
  },
  {
    value: 'INVENTORY_TRANSFER',
    label: 'Shelf / Bin Change (Full SKU Relabel)',
    hint: 'Relabels storage bin/shelf within this SKU’s assigned shop location (single-quantity prototype; stock cannot be split across shops).',
  },
  {
    value: 'STOCK_ADJUSTMENT',
    label: 'Stock Adjustment (+/−)',
    hint: 'Reconciles physical cycle count variance.',
  },
  {
    value: 'DAMAGED_WRITEOFF',
    label: 'Damaged / Written-Off (−)',
    hint: 'Removes unsellable, spoiled, or damaged stock.',
  },
];

interface MovementModalProps {
  open: boolean;
  preselectedProductId?: string | null;
  onClose: () => void;
}

function parseStrictNumber(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return NaN;
  return Number(trimmed);
}

export const MovementModal: React.FC<MovementModalProps> = ({
  open,
  preselectedProductId,
  onClose,
}) => {
  const { state, visibleProducts, recordMovement } = useInventoryStore();
  const activeProducts = useMemo(
    () => visibleProducts.filter((p) => p.status !== 'Archived'),
    [visibleProducts]
  );

  const [productId, setProductId] = useState('');
  const [type, setType] = useState<StockMovementType>('REPAIR_CONSUMED');
  const [quantityInput, setQuantityInput] = useState('1');
  const [adjustmentDirection, setAdjustmentDirection] = useState<'increase' | 'decrease'>('decrease');
  const [releaseReservedInput, setReleaseReservedInput] = useState('0');
  const [releaseManuallyEdited, setReleaseManuallyEdited] = useState(false);
  const [referenceType, setReferenceType] = useState<StockMovement['referenceType']>('REPAIR_ORDER');
  const [referenceCode, setReferenceCode] = useState('');
  const [destinationLocation, setDestinationLocation] = useState('');
  const [reason, setReason] = useState('');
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
    setIdempotencyKey(createUniqueId('mov-idem'));
    const initialId =
      preselectedProductId && activeProducts.some((p) => p.id === preselectedProductId)
        ? preselectedProductId
        : activeProducts[0]?.id ?? '';
    const initialProd = activeProducts.find((p) => p.id === initialId);
    const initialReserved = initialProd?.reservedQuantity ?? 0;

    setProductId(initialId);
    setType('REPAIR_CONSUMED');
    setQuantityInput('1');
    setAdjustmentDirection('decrease');
    setReleaseReservedInput(String(Math.min(1, initialReserved)));
    setReleaseManuallyEdited(false);
    setReferenceType('REPAIR_ORDER');
    setReferenceCode('');
    setDestinationLocation('');
    setReason('');
  }, [open, preselectedProductId, activeProducts]);

  useEffect(() => {
    if (type === 'PURCHASE_RECEIVED' || type === 'SUPPLIER_RETURN') {
      setReferenceType('PO');
    } else if (
      type === 'REPAIR_CONSUMED' ||
      type === 'STOCK_RESERVATION' ||
      type === 'RESERVATION_RELEASE'
    ) {
      setReferenceType('REPAIR_ORDER');
    } else if (type === 'INVENTORY_TRANSFER') {
      setReferenceType('TRANSFER');
    } else if (type === 'STOCK_ADJUSTMENT' || type === 'DAMAGED_WRITEOFF') {
      setReferenceType('CYCLE_COUNT');
    } else {
      setReferenceType('NONE');
    }
  }, [type]);

  if (!open) return null;

  const selectedProduct = state.products.find((p) => p.id === productId);
  const parsedQty = parseStrictNumber(quantityInput);
  const isDeductionType =
    type === 'REPAIR_CONSUMED' ||
    type === 'SUPPLIER_RETURN' ||
    type === 'DAMAGED_WRITEOFF' ||
    (type === 'STOCK_ADJUSTMENT' && adjustmentDirection === 'decrease');

  const showReleaseInput =
    Boolean(selectedProduct) && isDeductionType && (selectedProduct?.reservedQuantity ?? 0) > 0;
  const parsedRelease = showReleaseInput ? parseStrictNumber(releaseReservedInput) : 0;

  const selectedProductLoc = selectedProduct
    ? state.locations.find((l) => l.id === selectedProduct.locationId)
    : undefined;

  const preview = selectedProduct
    ? previewStockMovement(
        selectedProduct,
        {
          type,
          quantity: parsedQty,
          adjustmentDirection,
          releaseReserved: parsedRelease,
          destinationLocation: type === 'INVENTORY_TRANSFER' ? destinationLocation : undefined,
          locationId: selectedProduct.locationId,
        },
        state.locations
      )
    : null;

  const qtyValidForDisplay = Number.isFinite(parsedQty) && parsedQty > 0;
  const releaseValidForDisplay = !showReleaseInput || (Number.isFinite(parsedRelease) && parsedRelease >= 0);
  const projectionValidForDisplay = qtyValidForDisplay && releaseValidForDisplay;
  const blockReason = preview?.error ?? null;

  const handleProductChange = (nextId: string) => {
    setProductId(nextId);
    const nextProd = activeProducts.find((p) => p.id === nextId);
    const nextReserved = nextProd?.reservedQuantity ?? 0;
    if (type === 'INVENTORY_TRANSFER') {
      setQuantityInput(String(nextProd?.quantityOnHand ?? 0));
      setReleaseReservedInput('0');
    } else if (type === 'REPAIR_CONSUMED') {
      setReleaseReservedInput(
        Number.isFinite(parsedQty) && parsedQty > 0
          ? String(Math.min(parsedQty, nextReserved))
          : '0'
      );
    } else {
      setReleaseReservedInput('0');
    }
    setReleaseManuallyEdited(false);
  };

  const handleTypeChange = (nextType: StockMovementType) => {
    setType(nextType);
    const reserved = selectedProduct?.reservedQuantity ?? 0;
    if (nextType === 'INVENTORY_TRANSFER') {
      setQuantityInput(String(selectedProduct?.quantityOnHand ?? 0));
      setReleaseReservedInput('0');
    } else {
      if (type === 'INVENTORY_TRANSFER') {
        setQuantityInput('1');
      }
      if (nextType === 'REPAIR_CONSUMED') {
        const effectiveQty = type === 'INVENTORY_TRANSFER' ? 1 : parsedQty;
        setReleaseReservedInput(
          Number.isFinite(effectiveQty) && effectiveQty > 0
            ? String(Math.min(effectiveQty, reserved))
            : '0'
        );
      } else {
        setReleaseReservedInput('0');
      }
    }
    setReleaseManuallyEdited(false);
  };

  const handleQuantityChange = (val: string) => {
    setQuantityInput(val);
    if (type === 'REPAIR_CONSUMED' && !releaseManuallyEdited) {
      const nextQty = parseStrictNumber(val);
      const reserved = selectedProduct?.reservedQuantity ?? 0;
      if (Number.isFinite(nextQty) && nextQty > 0) {
        setReleaseReservedInput(String(Math.min(nextQty, reserved)));
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = recordMovement({
        productId,
        type,
        quantity: parsedQty,
        adjustmentDirection,
        releaseReserved: parsedRelease,
        referenceType,
        referenceCode,
        destinationLocation,
        reason,
        idempotencyKey,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.noOp) {
        setNotice(
          res.message ?? 'Duplicate submission ignored (no-op): stock movement was already posted.'
        );
        return;
      }
      onClose();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-xl flex flex-col">
        <div className="px-6 py-4 border-b border-[#222936] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-semibold text-slate-100">
              Record Stock Movement
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Every inventory change writes an auditable transaction record and updates ledger balances.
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

        <form noValidate onSubmit={handleSubmit} className="p-6 space-y-4">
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

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Automotive Part (SKU) *
            </label>
            <select
              required
              value={productId}
              onChange={(e) => handleProductChange(e.target.value)}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name} (On Hand: {p.quantityOnHand})
                </option>
              ))}
            </select>
          </div>

          {selectedProduct && preview && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-3 p-3 rounded-md bg-[#0D1117] border border-[#222936] text-xs">
                <div>
                  <div className="text-slate-400">On Hand</div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-slate-100 mt-0.5">
                    {preview.previousOnHand} →{' '}
                    <span
                      className={
                        !projectionValidForDisplay
                          ? 'text-slate-400'
                          : preview.newOnHand < 0 || preview.newOnHand < preview.newReserved
                          ? 'text-rose-400'
                          : 'text-slate-100'
                      }
                    >
                      {projectionValidForDisplay ? preview.newOnHand : '—'}
                    </span>{' '}
                    <span className="text-[11px] font-normal text-slate-400">
                      {selectedProduct.unitOfMeasure}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Reserved</div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-slate-200 mt-0.5">
                    {preview.previousReserved} →{' '}
                    <span
                      className={
                        !projectionValidForDisplay
                          ? 'text-slate-400'
                          : preview.newReserved < 0 || preview.newReserved > preview.newOnHand
                          ? 'text-rose-400'
                          : 'text-amber-300'
                      }
                    >
                      {projectionValidForDisplay ? preview.newReserved : '—'}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Available</div>
                  <div
                    className={`font-mono tabular-nums text-sm font-semibold mt-0.5 ${
                      !projectionValidForDisplay
                        ? 'text-slate-400'
                        : blockReason
                        ? 'text-rose-400'
                        : preview.newAvailable <= selectedProduct.reorderPoint
                        ? 'text-amber-400'
                        : 'text-cyan-400'
                    }`}
                  >
                    {preview.previousAvailable} →{' '}
                    {projectionValidForDisplay ? preview.newAvailable : '—'}
                  </div>
                </div>
              </div>

              {blockReason && (
                <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {blockReason}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Transaction Type *
              </label>
              <select
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as StockMovementType)}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {MOVEMENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                {MOVEMENT_TYPES.find((t) => t.value === type)?.hint}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {type === 'INVENTORY_TRANSFER' ? 'Quantity (Full SKU On Hand)' : 'Quantity *'}
              </label>
              <input
                type="number"
                step="any"
                required
                disabled={type === 'INVENTORY_TRANSFER'}
                value={quantityInput}
                onChange={(e) => handleQuantityChange(e.target.value)}
                aria-label="Quantity"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm font-mono tabular-nums text-slate-100 disabled:opacity-60 focus:outline-none focus:border-cyan-500"
              />
              {type === 'INVENTORY_TRANSFER' && selectedProduct && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Single-quantity prototype: applies to all {selectedProduct.quantityOnHand}{' '}
                  {selectedProduct.unitOfMeasure} on hand in{' '}
                  {selectedProductLoc ? `${selectedProductLoc.code}` : selectedProduct.locationId}.
                </p>
              )}
            </div>
          </div>

          {type === 'STOCK_ADJUSTMENT' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Adjustment Direction
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAdjustmentDirection('increase');
                    setReleaseReservedInput('0');
                    setReleaseManuallyEdited(false);
                  }}
                  className={`flex-1 py-2 rounded-md text-xs font-medium border ${
                    adjustmentDirection === 'increase'
                      ? 'bg-cyan-500/15 border-cyan-500 text-cyan-300'
                      : 'bg-[#0D1117] border-[#2A3344] text-slate-300'
                  }`}
                >
                  Increase (+{qtyValidForDisplay ? parsedQty : '?'})
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustmentDirection('decrease')}
                  className={`flex-1 py-2 rounded-md text-xs font-medium border ${
                    adjustmentDirection === 'decrease'
                      ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                      : 'bg-[#0D1117] border-[#2A3344] text-slate-300'
                  }`}
                >
                  Decrease (−{qtyValidForDisplay ? parsedQty : '?'})
                </button>
              </div>
            </div>
          )}

          {showReleaseInput && selectedProduct && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-slate-300">
                  Release Reserved Units (of {selectedProduct.reservedQuantity} reserved)
                </label>
                <span className="text-[11px] text-slate-400">
                  {type === 'REPAIR_CONSUMED'
                    ? 'Defaults to min(qty, reserved); change to 0 to keep jobs reserved'
                    : 'Optional explicit reservation release on this deduction'}
                </span>
              </div>
              <input
                type="number"
                min={0}
                max={selectedProduct.reservedQuantity}
                step="any"
                value={releaseReservedInput}
                onChange={(e) => {
                  setReleaseManuallyEdited(true);
                  setReleaseReservedInput(e.target.value);
                }}
                aria-label="Release reserved units"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
          )}

          {type === 'INVENTORY_TRANSFER' && selectedProduct && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-300">
                  New Storage Bin / Shelf ({selectedProductLoc?.code ?? selectedProduct.locationId}) *
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  Current bin: {selectedProduct.storageLocation}
                </span>
              </div>
              <input
                type="text"
                required
                value={destinationLocation}
                onChange={(e) => setDestinationLocation(e.target.value)}
                placeholder="e.g., Aisle 3 — Rack B04"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              <p className="text-[11px] text-slate-400">
                Single-quantity prototype: per-location stock splits are not supported; cross-shop relocation is disabled.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Reference Type
              </label>
              <select
                value={referenceType}
                onChange={(e) =>
                  setReferenceType(e.target.value as StockMovement['referenceType'])
                }
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100"
              >
                <option value="REPAIR_ORDER">Repair Work Order</option>
                <option value="PO">Purchase Order</option>
                <option value="TRANSFER">Bin Change Slip</option>
                <option value="CYCLE_COUNT">Cycle Count</option>
                <option value="NONE">None</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Reference Code (RO / PO #)
              </label>
              <input
                type="text"
                value={referenceCode}
                onChange={(e) => setReferenceCode(e.target.value)}
                placeholder="e.g., RO-8852 or PO-2026-105"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Reason / Audit Notes *
            </label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., 2021 Toyota RAV4 front brake job or supplier delivery check-in"
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="pt-4 border-t border-[#222936] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 border border-[#2D3648] hover:bg-[#1A202C]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!selectedProduct || Boolean(blockReason) || isSubmitting}
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Posting...' : 'Post Transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
