import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ClipboardList, ShieldCheck } from 'lucide-react';
import { DraftPoLineSeed } from '../components/modals/CreatePoModal';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad } from '../data/canadianConfig';
import { computeReplenishmentRecommendations } from '../services/inventoryEngine';

interface ReplenishmentPageProps {
  onCreateDraftPo: (supplierId: string, lines: DraftPoLineSeed[]) => void;
}

export const ReplenishmentPage: React.FC<ReplenishmentPageProps> = ({ onCreateDraftPo }) => {
  const { state, visibleProducts, can } = useInventoryStore();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionError, setSelectionError] = useState<string | null>(null);

  const recommendations = useMemo(
    () =>
      computeReplenishmentRecommendations(
        visibleProducts,
        state.movements,
        state.suppliers,
        state.purchaseOrders
      ),
    [visibleProducts, state.movements, state.suppliers, state.purchaseOrders]
  );

  // Clear selection whenever PO state changes or recommended items disappear
  useEffect(() => {
    setSelectedIds([]);
    setSelectionError(null);
  }, [state.purchaseOrders]);

  useEffect(() => {
    const activeIds = new Set(recommendations.map((r) => r.productId));
    setSelectedIds((prev) => prev.filter((id) => activeIds.has(id)));
  }, [recommendations]);

  const selectedRecommendations = useMemo(
    () => recommendations.filter((r) => selectedIds.includes(r.productId)),
    [recommendations, selectedIds]
  );

  const selectedSuppliers = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of selectedRecommendations) {
      map.set(r.supplierId, r.supplierName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [selectedRecommendations]);

  const multiSupplierSelected = selectedSuppliers.length > 1;
  const multiSupplierMessage = multiSupplierSelected
    ? `Selected parts belong to ${selectedSuppliers.length} suppliers: ${selectedSuppliers
        .map((s) => s.name)
        .join(', ')}. Each purchase order is for one supplier—uncheck items from other suppliers or use the per-supplier Draft PO buttons below.`
    : null;

  const toggleSelect = (productId: string) => {
    setSelectionError(null);
    setSelectedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const handleDraftForSupplier = (supplierId: string) => {
    const items = recommendations.filter((r) => r.supplierId === supplierId);
    if (items.length === 0) return;
    setSelectionError(null);
    setSelectedIds([]);
    onCreateDraftPo(
      supplierId,
      items.map((r) => ({
        productId: r.productId,
        orderedQty: r.recommendedOrderQty,
        unitCostCad: r.unitCostCad,
      }))
    );
  };

  const handleDraftSelected = () => {
    if (selectedRecommendations.length === 0) return;
    if (selectedSuppliers.length > 1) {
      setSelectionError(multiSupplierMessage);
      return;
    }
    setSelectionError(null);
    const supId = selectedSuppliers[0].id;
    const lines = selectedRecommendations.map((r) => ({
      productId: r.productId,
      orderedQty: r.recommendedOrderQty,
      unitCostCad: r.unitCostCad,
    }));
    setSelectedIds([]);
    onCreateDraftPo(supId, lines);
  };

  const totalRecommendedSpend = recommendations.reduce(
    (s, r) => s + r.estimatedLineCostCad,
    0
  );

  const supplierGroups = useMemo(() => {
    const map = new Map<string, { supplierName: string; count: number; totalCad: number }>();
    for (const r of recommendations) {
      const prev = map.get(r.supplierId) ?? {
        supplierName: r.supplierName,
        count: 0,
        totalCad: 0,
      };
      map.set(r.supplierId, {
        supplierName: r.supplierName,
        count: prev.count + 1,
        totalCad: prev.totalCad + r.estimatedLineCostCad,
      });
    }
    return Array.from(map.entries());
  }, [recommendations]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Replenishment Intelligence
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Suggested order quantities derived from effective stock (available + on order), draft/approved POs, safety thresholds, and supplier lead times.
          </p>
        </div>

        {selectedRecommendations.length > 0 && (
          <button
            type="button"
            onClick={handleDraftSelected}
            disabled={!can('CREATE_PO')}
            className={`px-4 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 ${
              multiSupplierSelected
                ? 'bg-amber-500/20 border border-amber-500/50 text-amber-300 hover:bg-amber-500/30'
                : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            {multiSupplierSelected
              ? `Cannot Combine ${selectedSuppliers.length} Suppliers (${selectedRecommendations.length} selected)`
              : `Draft PO for ${selectedSuppliers[0].name} (${selectedRecommendations.length})`}
          </button>
        )}
      </div>

      {(selectionError || multiSupplierMessage) && (
        <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{selectionError ?? multiSupplierMessage}</span>
        </div>
      )}

      {/* Human-Approval Safeguard Banner */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg px-4 py-3 flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2.5 text-slate-300">
          <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>
            Purchasing control rule: Recommendations create <strong>Draft Purchase Orders</strong>{' '}
            only. Orders are never placed or charged automatically without human manager approval.
          </span>
        </div>
        <span className="font-mono tabular-nums text-cyan-300 shrink-0">
          Est. Total: {formatCad(totalRecommendedSpend)} CAD
        </span>
      </div>

      {/* Supplier Quick-Draft Strip */}
      {supplierGroups.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {supplierGroups.map(([supId, info]) => (
            <div
              key={supId}
              className="bg-[#12161E] border border-[#222936] rounded-lg p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-100 truncate">
                  {info.supplierName}
                </div>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                  {info.count} SKU(s) · {formatCad(info.totalCad)} CAD
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDraftForSupplier(supId)}
                disabled={!can('CREATE_PO')}
                className="px-3 py-1.5 rounded text-xs font-semibold bg-[#18202C] border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                Draft PO
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Recommendations Table */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#171C26] border-b border-[#222936] text-[11px] font-medium text-slate-400">
                <th className="py-3 px-3 w-8">Sel</th>
                <th className="py-3 px-3">SKU / Part</th>
                <th className="py-3 px-2.5">Urgency</th>
                <th className="py-3 px-2.5 text-right">Available / Stock</th>
                <th className="py-3 px-2.5 text-right">On Order</th>
                <th className="py-3 px-2.5 text-right">On draft/approved POs</th>
                <th className="py-3 px-2.5 text-right">ROP / Safety / Target</th>
                <th className="py-3 px-2.5 text-right">ADU / Cover</th>
                <th className="py-3 px-2.5 text-right">Unit Cost</th>
                <th className="py-3 px-2.5">Supplier / Lead</th>
                <th className="py-3 px-2.5 text-right">Rec. Qty</th>
                <th className="py-3 px-3 text-right">Est. Cost (CAD)</th>
                <th className="py-3 px-3">Why Recommended</th>
                <th className="py-3 px-3 text-right">Draft PO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2532]">
              {recommendations.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-12 text-center text-slate-400">
                    All active SKUs are currently covered by effective inventory and committed POs.
                  </td>
                </tr>
              ) : (
                recommendations.map((r) => (
                  <tr key={r.productId} className="hover:bg-[#171C26]">
                    <td className="py-3 px-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(r.productId)}
                        onChange={() => toggleSelect(r.productId)}
                        aria-label={`Select ${r.sku}`}
                        className="rounded border-slate-600 bg-[#0B0E13]"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-mono text-[11px] text-cyan-400">{r.sku}</div>
                      <div className="text-slate-100 font-medium line-clamp-1 max-w-[180px]">
                        {r.productName}
                      </div>
                    </td>
                    <td className="py-3 px-2.5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          r.urgency === 'Critical'
                            ? 'text-rose-400'
                            : r.urgency === 'Recommended'
                            ? 'text-amber-400'
                            : 'text-cyan-400'
                        }`}
                      >
                        {r.urgency}
                      </span>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-100">{r.availableQuantity} avail</div>
                      <div className="text-[11px] text-slate-400">
                        {r.currentStock} on hand · {r.reservedQuantity} res
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-cyan-300">
                      {r.quantityOnOrder}
                    </td>
                    <td
                      className={`py-3 px-2.5 text-right font-mono tabular-nums ${
                        r.quantityDraftOrApproved > 0 ? 'text-amber-300 font-medium' : 'text-slate-500'
                      }`}
                    >
                      {r.quantityDraftOrApproved}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-200">ROP {r.reorderPoint}</div>
                      <div className="text-[11px] text-slate-400">
                        Safety {r.safetyStockLevel} · Target {r.maxStockLevel}
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-200">{r.averageDailyUsage.toFixed(2)}/d</div>
                      <div className="text-[11px] text-slate-400">
                        {r.estimatedDaysRemaining !== null
                          ? `${r.estimatedDaysRemaining}d cover`
                          : 'No cover est.'}
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {formatCad(r.unitCostCad)}
                    </td>
                    <td className="py-3 px-2.5 text-slate-300">
                      <div className="truncate max-w-[150px]">{r.supplierName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {r.leadTimeDays}d lead
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-cyan-300">
                      {r.recommendedOrderQty}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-100 whitespace-nowrap">
                      {formatCad(r.estimatedLineCostCad)}
                    </td>
                    <td className="py-3 px-3 text-[11px] text-slate-400 max-w-[240px]">
                      {r.rationale}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!can('CREATE_PO')}
                        onClick={() => {
                          setSelectionError(null);
                          setSelectedIds([]);
                          onCreateDraftPo(r.supplierId, [
                            {
                              productId: r.productId,
                              orderedQty: r.recommendedOrderQty,
                              unitCostCad: r.unitCostCad,
                            },
                          ]);
                        }}
                        className="px-2.5 py-1 rounded text-[11px] font-medium border border-cyan-500/40 bg-[#18202C] text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-40 transition-colors"
                      >
                        Draft PO
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
