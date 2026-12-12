import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useInventoryStore } from '../../context/InventoryStore';
import { getAvailableQuantity } from '../../services/inventoryEngine';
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
    label: 'Inventory Transfer',
    hint: 'Transfers stock bin or shop shelf location with audit record.',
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
  const [quantity, setQuantity] = useState(1);
  const [adjustmentDirection, setAdjustmentDirection] = useState<'increase' | 'decrease'>('decrease');
  const [releaseReserved, setReleaseReserved] = useState(false);
  const [referenceType, setReferenceType] = useState<StockMovement['referenceType']>('REPAIR_ORDER');
  const [referenceCode, setReferenceCode] = useState('');
  const [destinationLocation, setDestinationLocation] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const initialId =
      preselectedProductId && activeProducts.some((p) => p.id === preselectedProductId)
        ? preselectedProductId
        : activeProducts[0]?.id ?? '';
    setProductId(initialId);
    setType('REPAIR_CONSUMED');
    setQuantity(1);
    setAdjustmentDirection('decrease');
    setReleaseReserved(false);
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
  const currentOnHand = selectedProduct?.quantityOnHand ?? 0;
  const currentReserved = selectedProduct?.reservedQuantity ?? 0;
  const currentAvailable = selectedProduct ? getAvailableQuantity(selectedProduct) : 0;

  let delta = 0;
  if (type === 'PURCHASE_RECEIVED' || type === 'CUSTOMER_RETURN') delta = quantity;
  else if (type === 'REPAIR_CONSUMED' || type === 'SUPPLIER_RETURN' || type === 'DAMAGED_WRITEOFF')
    delta = -quantity;
  else if (type === 'STOCK_ADJUSTMENT')
    delta = adjustmentDirection === 'decrease' ? -quantity : quantity;

  const projectedOnHand = currentOnHand + delta;
  let projectedReserved = currentReserved;
  if (type === 'STOCK_RESERVATION') {
    projectedReserved = currentReserved + quantity;
  } else if (type === 'RESERVATION_RELEASE') {
    projectedReserved = currentReserved - quantity;
  } else if (type === 'REPAIR_CONSUMED' && releaseReserved) {
    projectedReserved = Math.max(0, currentReserved - quantity);
  } else {
    projectedReserved = Math.min(currentReserved, Math.max(0, projectedOnHand));
  }
  const projectedAvailable = projectedOnHand - projectedReserved;
  const invalidProjection =
    projectedOnHand < 0 ||
    projectedReserved < 0 ||
    projectedAvailable < 0 ||
    (type === 'STOCK_RESERVATION' && quantity > currentAvailable) ||
    (type === 'RESERVATION_RELEASE' && quantity > currentReserved);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = recordMovement({
      productId,
      type,
      quantity,
      adjustmentDirection,
      releaseReserved,
      referenceType,
      referenceCode,
      destinationLocation,
      reason,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onClose();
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
              Every inventory change writes an immutable transaction and updates ledger balances.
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Automotive Part (SKU) *
            </label>
            <select
              required
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name} (On Hand: {p.quantityOnHand})
                </option>
              ))}
            </select>
          </div>

          {selectedProduct && (
            <div className="grid grid-cols-3 gap-3 p-3 rounded-md bg-[#0D1117] border border-[#222936] text-xs">
              <div>
                <div className="text-slate-400">On Hand</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-100 mt-0.5">
                  {selectedProduct.quantityOnHand} →{' '}
                  <span className={projectedOnHand < 0 ? 'text-rose-400' : 'text-slate-100'}>
                    {projectedOnHand}
                  </span>{' '}
                  <span className="text-[11px] font-normal text-slate-400">
                    {selectedProduct.unitOfMeasure}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-slate-400">Reserved</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-200 mt-0.5">
                  {currentReserved} →{' '}
                  <span className={projectedReserved < 0 ? 'text-rose-400' : 'text-amber-300'}>
                    {projectedReserved}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-slate-400">Available</div>
                <div
                  className={`font-mono tabular-nums text-sm font-semibold mt-0.5 ${
                    invalidProjection
                      ? 'text-rose-400'
                      : projectedAvailable <= selectedProduct.reorderPoint
                      ? 'text-amber-400'
                      : 'text-cyan-400'
                  }`}
                >
                  {currentAvailable} → {projectedAvailable}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Transaction Type *
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as StockMovementType)}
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
              <label className="block text-xs font-medium text-slate-300 mb-1">Quantity *</label>
              <input
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-cyan-500"
              />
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
                  onClick={() => setAdjustmentDirection('increase')}
                  className={`flex-1 py-2 rounded-md text-xs font-medium border ${
                    adjustmentDirection === 'increase'
                      ? 'bg-cyan-500/15 border-cyan-500 text-cyan-300'
                      : 'bg-[#0D1117] border-[#2A3344] text-slate-300'
                  }`}
                >
                  Increase (+{quantity})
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
                  Decrease (−{quantity})
                </button>
              </div>
            </div>
          )}

          {type === 'REPAIR_CONSUMED' && selectedProduct && selectedProduct.reservedQuantity > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={releaseReserved}
                onChange={(e) => setReleaseReserved(e.target.checked)}
                className="rounded border-slate-600 bg-[#0D1117]"
              />
              Also release {Math.min(quantity, selectedProduct.reservedQuantity)} reserved unit(s)
              allocated to this job
            </label>
          )}

          {type === 'INVENTORY_TRANSFER' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Destination Bin / Bay Location *
              </label>
              <input
                type="text"
                required
                value={destinationLocation}
                onChange={(e) => setDestinationLocation(e.target.value)}
                placeholder="e.g., Mississauga Express Bay — Shelf B02"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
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
                <option value="TRANSFER">Transfer Slip</option>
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
              disabled={invalidProjection}
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Post Transaction
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
