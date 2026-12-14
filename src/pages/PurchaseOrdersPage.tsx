import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, PackageCheck, Send, XCircle } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad, formatDateCA, resolvePoTaxConfig } from '../data/canadianConfig';
import { createUniqueId } from '../services/inventoryEngine';
import { PurchaseOrder, PurchaseOrderStatus } from '../types/inventory';

interface PurchaseOrdersPageProps {
  onCreatePo: () => void;
}

const PO_STATUS_FILTERS: (PurchaseOrderStatus | 'ALL')[] = [
  'ALL',
  'Draft',
  'Approved',
  'Ordered',
  'Partially Received',
  'Received',
  'Cancelled',
];

export const PurchaseOrdersPage: React.FC<PurchaseOrdersPageProps> = ({ onCreatePo }) => {
  const { state, can, transitionPoStatus, cancelPoRemainder, receivePoQuantities } =
    useInventoryStore();
  const [statusFilter, setStatusFilter] = useState<PurchaseOrderStatus | 'ALL'>('ALL');
  const [receivingPo, setReceivingPo] = useState<PurchaseOrder | null>(null);
  const [receiveInputs, setReceiveInputs] = useState<Record<string, string>>({});
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [receiveNotice, setReceiveNotice] = useState<string | null>(null);
  const [receiveIdempotencyKey, setReceiveIdempotencyKey] = useState('');
  const [isReceiving, setIsReceiving] = useState(false);
  const receivingRef = useRef(false);
  const [pendingPoId, setPendingPoId] = useState<string | null>(null);
  const transitioningRef = useRef(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filteredPos = useMemo(() => {
    return state.purchaseOrders.filter((po) => {
      if (state.activeLocationId !== 'ALL' && po.locationId !== state.activeLocationId) {
        return false;
      }
      if (statusFilter !== 'ALL' && po.status !== statusFilter) return false;
      return true;
    });
  }, [state.purchaseOrders, state.activeLocationId, statusFilter]);

  const handleStatusChange = (poId: string, nextStatus: PurchaseOrderStatus) => {
    if (transitioningRef.current) return;
    transitioningRef.current = true;
    setPendingPoId(poId);
    try {
      const res = transitionPoStatus(poId, nextStatus);
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: `Purchase order updated to ${nextStatus}.` });
      }
    } finally {
      transitioningRef.current = false;
      setPendingPoId(null);
    }
  };

  const handleCancelRemainder = (po: PurchaseOrder) => {
    if (transitioningRef.current) return;
    transitioningRef.current = true;
    setPendingPoId(po.id);
    try {
      const res = cancelPoRemainder(po.id);
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({
          type: 'ok',
          text: `Cancelled ${res.cancelledUnits} unreceived unit(s) on ${po.poNumber} (${formatCad(
            res.releasedValueCad
          )} CAD pre-tax on-order released).`,
        });
      }
    } finally {
      transitioningRef.current = false;
      setPendingPoId(null);
    }
  };

  const openReceiveModal = (po: PurchaseOrder) => {
    const initial: Record<string, string> = {};
    for (const line of po.lines) {
      const prod = state.products.find((p) => p.id === line.productId);
      const isArchived = prod?.status === 'Archived';
      const remaining = Math.max(0, Math.round((line.orderedQty - line.receivedQty) * 1e6) / 1e6);
      initial[line.id] = isArchived ? '0' : String(remaining);
    }
    setReceiveInputs(initial);
    setReceiveError(null);
    setReceiveNotice(null);
    setReceiveIdempotencyKey(createUniqueId('rcv-idem'));
    receivingRef.current = false;
    setIsReceiving(false);
    setReceivingPo(po);
  };

  const submitReceiving = (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingPo || receivingRef.current) return;
    receivingRef.current = true;
    setIsReceiving(true);
    setReceiveError(null);
    setReceiveNotice(null);
    try {
      const numericMap: Record<string, number> = {};
      for (const line of receivingPo.lines) {
        const raw = (receiveInputs[line.id] ?? '').trim();
        numericMap[line.id] = raw === '' ? NaN : Number(raw);
      }
      const res = receivePoQuantities(receivingPo.id, numericMap, receiveIdempotencyKey);
      if (!res.ok) {
        setReceiveError(res.error);
        setFeedback({ type: 'err', text: res.error });
        return;
      }
      if (res.noOp) {
        const msg =
          res.message ?? 'Duplicate receipt ignored (no-op): shipment quantities were already posted.';
        setReceiveNotice(msg);
        setFeedback({ type: 'ok', text: msg });
        return;
      }
      const skippedText =
        res.skippedArchivedSkus && res.skippedArchivedSkus.length > 0
          ? ` (Archived SKU(s) skipped: ${res.skippedArchivedSkus.join(', ')}.)`
          : '';
      setFeedback({
        type: 'ok',
        text: `Received stock against ${receivingPo.poNumber} and posted PURCHASE_RECEIVED ledger entries.${skippedText}`,
      });
      setReceivingPo(null);
    } finally {
      receivingRef.current = false;
      setIsReceiving(false);
    }
  };

  const statusTextColor = (s: PurchaseOrderStatus) => {
    switch (s) {
      case 'Draft':
        return 'text-slate-300';
      case 'Approved':
        return 'text-cyan-300';
      case 'Ordered':
        return 'text-cyan-400';
      case 'Partially Received':
        return 'text-amber-400';
      case 'Received':
        return 'text-emerald-400';
      case 'Cancelled':
        return 'text-rose-400';
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">Purchase Orders</h1>
          <p className="text-sm text-slate-400 mt-1">
            Review draft recommendations, approve supplier orders, and receive partial or full shipments into the ledger.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreatePo}
          disabled={!can('CREATE_PO')}
          className="px-3.5 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <ClipboardList className="w-3.5 h-3.5" />
          Create Purchase Order
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center justify-between ${
            feedback.type === 'err'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-100">
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#12161E] border border-[#222936] rounded-lg w-fit">
        {PO_STATUS_FILTERS.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              statusFilter === status
                ? 'bg-[#1D2432] text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {status === 'ALL' ? 'All Orders' : status}
          </button>
        ))}
      </div>

      {filteredPos.length === 0 ? (
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-12 text-center">
          <p className="text-sm font-medium text-slate-300">No purchase orders in this view</p>
          <p className="text-xs text-slate-500 mt-1">
            Create a draft PO manually or approve replenishment recommendations.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPos.map((po) => {
            const subtotalCents = po.lines.reduce(
              (s, l) => s + Math.round(l.orderedQty * l.unitCostCad * 100),
              0
            );
            const taxCents = Math.round(subtotalCents * po.taxRate);
            const subtotal = subtotalCents / 100;
            const tax = taxCents / 100;
            const total = (subtotalCents + taxCents) / 100;
            const remainingPreTaxCents = po.lines.reduce(
              (s, l) =>
                s + Math.round(Math.max(0, l.orderedQty - l.receivedQty) * l.unitCostCad * 100),
              0
            );
            const remainingTaxCents = Math.round(remainingPreTaxCents * po.taxRate);
            const remainingPreTax = remainingPreTaxCents / 100;
            const remainingTotal = (remainingPreTaxCents + remainingTaxCents) / 100;
            const poTaxCfg = resolvePoTaxConfig(po, state.locations, state.settings.taxConfig);
            const supplier = state.suppliers.find((s) => s.id === po.supplierId);
            const belowMinimum =
              (po.status === 'Draft' || po.status === 'Approved') &&
              Boolean(supplier && supplier.minimumOrderCad > 0 && subtotal < supplier.minimumOrderCad);

            return (
              <div
                key={po.id}
                className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#222936] pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5 text-sm">
                      <span className="font-mono font-semibold text-cyan-400">{po.poNumber}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusTextColor(po.status)}`}>
                        {po.status}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-200 font-medium">{po.supplierName}</span>
                    </div>
                    <div className="text-xs text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        Created{' '}
                        <span className="font-mono">
                          {formatDateCA(po.createdAt, state.settings.dateFormat, state.settings.timezone)}
                        </span>{' '}
                        by {po.createdBy}
                      </span>
                      <span>·</span>
                      <span>
                        ETA <span className="font-mono text-slate-200">{po.expectedDeliveryDate}</span>
                      </span>
                      <span>·</span>
                      <span>Source: {po.source}</span>
                      {po.isDemoData && (
                        <>
                          <span>·</span>
                          <span className="text-amber-400 font-mono">DEMO DATA</span>
                        </>
                      )}
                    </div>
                    {po.notes && <p className="text-xs text-slate-400 pt-1">{po.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {po.status === 'Draft' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(po.id, 'Approved')}
                          disabled={!can('APPROVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve PO
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(po.id, 'Cancelled')}
                          disabled={!can('APPROVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-medium border border-[#2D3648] text-slate-300 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </>
                    )}
                    {po.status === 'Approved' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(po.id, 'Ordered')}
                          disabled={!can('APPROVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Mark Ordered with Supplier
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(po.id, 'Cancelled')}
                          disabled={!can('APPROVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-medium border border-[#2D3648] text-slate-300 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </>
                    )}
                    {po.status === 'Ordered' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openReceiveModal(po)}
                          disabled={!can('RECEIVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          Receive Stock
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(po.id, 'Cancelled')}
                          disabled={!can('APPROVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-medium border border-[#2D3648] text-slate-300 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </>
                    )}
                    {po.status === 'Partially Received' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openReceiveModal(po)}
                          disabled={!can('RECEIVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          Receive Stock
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancelRemainder(po)}
                          disabled={!can('APPROVE_PO') || pendingPoId === po.id}
                          className="px-3 py-1.5 rounded-md text-xs font-medium border border-[#2D3648] text-slate-300 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel Remainder
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Line Items */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="text-[11px] text-slate-400 border-b border-[#1E2532]">
                        <th className="py-2 pr-3">SKU</th>
                        <th className="py-2 px-3">Part Description</th>
                        <th className="py-2 px-3 text-right">Ordered</th>
                        <th className="py-2 px-3 text-right">Received</th>
                        <th className="py-2 px-3 text-right">Remaining</th>
                        <th className="py-2 px-3 text-right">Unit Cost</th>
                        <th className="py-2 pl-3 text-right">Line Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1A202B]">
                      {po.lines.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2 pr-3 font-mono text-cyan-400">{l.sku}</td>
                          <td className="py-2 px-3 text-slate-200">{l.productName}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-200">
                            {l.orderedQty}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-400">
                            {l.receivedQty}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-400">
                            {Math.max(0, Math.round((l.orderedQty - l.receivedQty) * 1e6) / 1e6)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                            {formatCad(l.unitCostCad)}
                          </td>
                          <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-100">
                            {formatCad(l.orderedQty * l.unitCostCad)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 text-xs border-t border-[#1E2532]">
                  <div className="space-y-1">
                    {belowMinimum && supplier && (
                      <span className="text-amber-300 block">
                        Below supplier minimum order ({formatCad(supplier.minimumOrderCad)} CAD)
                      </span>
                    )}
                    {po.status === 'Partially Received' && (
                      <span className="text-amber-300/90 font-mono block">
                        Remaining Open Commitment: {formatCad(remainingPreTax)} pre-tax ·{' '}
                        {formatCad(remainingTotal)} CAD incl. tax
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap justify-end gap-6 font-mono tabular-nums ml-auto">
                    <span className="text-slate-400">
                      Subtotal: <strong className="text-slate-200">{formatCad(subtotal)}</strong>
                    </span>
                    <span className="text-slate-400">
                      {poTaxCfg.label}:{' '}
                      <strong className="text-slate-200">{formatCad(tax)}</strong>
                    </span>
                    <span className="text-slate-300">
                      Total: <strong className="text-cyan-400">{formatCad(total)} CAD</strong>
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Receive Shipment Modal */}
      {receivingPo && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-xl p-6 space-y-4">
            <div>
              <h2 className="text-lg font-display font-semibold text-slate-100">
                Receive Shipment · {receivingPo.poNumber}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Receiving units creates PURCHASE_RECEIVED ledger transactions and increases on-hand stock.
              </p>
            </div>

            <form noValidate onSubmit={submitReceiving} className="space-y-4">
              {receiveError && (
                <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {receiveError}
                </div>
              )}
              {receiveNotice && (
                <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  {receiveNotice}
                </div>
              )}
              {receivingPo.lines.some((line) => {
                const rem = Math.max(0, Math.round((line.orderedQty - line.receivedQty) * 1e6) / 1e6);
                const prod = state.products.find((p) => p.id === line.productId);
                return rem > 0 && prod?.status === 'Archived';
              }) && (
                <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    One or more remaining lines belong to an archived SKU and will be skipped (0
                    receivable). Other non-archived lines can still be received normally.
                  </span>
                </div>
              )}
              <div className="divide-y divide-[#222936] border border-[#222936] rounded-md">
                {receivingPo.lines.map((line) => {
                  const remaining = Math.max(
                    0,
                    Math.round((line.orderedQty - line.receivedQty) * 1e6) / 1e6
                  );
                  const prod = state.products.find((p) => p.id === line.productId);
                  const isArchived = prod?.status === 'Archived';
                  return (
                    <div
                      key={line.id}
                      className="p-3 flex items-center justify-between gap-4 bg-[#0D1117]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-cyan-400">{line.sku}</span>
                          {isArchived && remaining > 0 && (
                            <span className="text-[11px] font-medium text-amber-300">
                              Archived SKU — skipped
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-200 truncate">{line.productName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Ordered {line.orderedQty} · Already received {line.receivedQty} · Remaining{' '}
                          {remaining} · Cost {formatCad(line.unitCostCad)}
                        </div>
                      </div>
                      <input
                        type="number"
                        step="any"
                        disabled={remaining === 0 || isArchived}
                        value={receiveInputs[line.id] ?? '0'}
                        onChange={(e) =>
                          setReceiveInputs({
                            ...receiveInputs,
                            [line.id]: e.target.value,
                          })
                        }
                        className="w-24 bg-[#12161E] border border-[#2A3344] rounded-md px-2.5 py-1.5 text-sm font-mono tabular-nums text-slate-100 text-right disabled:opacity-50"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setReceivingPo(null);
                    setReceiveError(null);
                    setReceiveNotice(null);
                  }}
                  className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 border border-[#2D3648]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReceiving}
                  className="px-4 py-2 rounded-md text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isReceiving ? 'Posting Receipt...' : 'Confirm Receipt & Update Ledger'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
