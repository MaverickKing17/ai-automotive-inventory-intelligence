import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ClipboardList, ShieldCheck } from 'lucide-react';
import { DraftPoLineSeed } from '../components/modals/CreatePoModal';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad } from '../data/canadianConfig';
import {
  computeReplenishmentRecommendations,
  computeReservationBlockedReplenishment,
  formatAduDisplay,
} from '../services/inventoryEngine';

interface ReplenishmentPageProps {
  onCreateDraftPo: (supplierId: string, lines: DraftPoLineSeed[], locationId?: string) => void;
}

export const ReplenishmentPage: React.FC<ReplenishmentPageProps> = ({ onCreateDraftPo }) => {
  const { state, visibleProducts, can } = useInventoryStore();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionError, setSelectionError] = useState<string | null>(null);

  const locationMap = useMemo(
    () => new Map(state.locations.map((loc) => [loc.id, `${loc.code} (${loc.name})`])),
    [state.locations]
  );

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

  const reservationBlockedItems = useMemo(
    () => computeReservationBlockedReplenishment(visibleProducts, state.purchaseOrders),
    [visibleProducts, state.purchaseOrders]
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

  const selectedLocations = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of selectedRecommendations) {
      map.set(r.locationId, locationMap.get(r.locationId) ?? r.locationId);
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [selectedRecommendations, locationMap]);

  const multiSupplierSelected = selectedSuppliers.length > 1;
  const multiLocationSelected = selectedLocations.length > 1;
  const selectionConflictMessage = useMemo(() => {
    if (!multiSupplierSelected && !multiLocationSelected) return null;
    const parts: string[] = [];
    if (multiSupplierSelected) {
      parts.push(
        `belong to ${selectedSuppliers.length} suppliers (${selectedSuppliers
          .map((s) => s.name)
          .join(', ')})`
      );
    }
    if (multiLocationSelected) {
      parts.push(
        `span ${selectedLocations.length} receiving locations (${selectedLocations
          .map((l) => l.label)
          .join(', ')})`
      );
    }
    return `Selected parts ${parts.join(
      ' and '
    )}. Each purchase order is scoped to one supplier and one receiving location—uncheck mismatched items or use the per-supplier & location Draft PO buttons below.`;
  }, [multiSupplierSelected, multiLocationSelected, selectedSuppliers, selectedLocations]);

  const toggleSelect = (productId: string) => {
    setSelectionError(null);
    setSelectedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const handleDraftForGroup = (supplierId: string, locationId: string) => {
    const items = recommendations.filter(
      (r) => r.supplierId === supplierId && r.locationId === locationId
    );
    if (items.length === 0) return;
    setSelectionError(null);
    setSelectedIds([]);
    onCreateDraftPo(
      supplierId,
      items.map((r) => ({
        productId: r.productId,
        orderedQty: r.recommendedOrderQty,
        unitCostCad: r.unitCostCad,
      })),
      locationId
    );
  };

  const handleDraftSelected = () => {
    if (selectedRecommendations.length === 0) return;
    if (multiSupplierSelected || multiLocationSelected) {
      setSelectionError(selectionConflictMessage);
      return;
    }
    setSelectionError(null);
    const supId = selectedSuppliers[0].id;
    const locId = selectedLocations[0].id;
    const lines = selectedRecommendations.map((r) => ({
      productId: r.productId,
      orderedQty: r.recommendedOrderQty,
      unitCostCad: r.unitCostCad,
    }));
    setSelectedIds([]);
    onCreateDraftPo(supId, lines, locId);
  };

  const totalRecommendedSpend = recommendations.reduce(
    (s, r) => s + r.estimatedLineCostCad,
    0
  );

  const supplierLocationGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        supplierId: string;
        supplierName: string;
        locationId: string;
        locationLabel: string;
        count: number;
        totalCad: number;
      }
    >();
    for (const r of recommendations) {
      const key = `${r.supplierId}::${r.locationId}`;
      const prev = map.get(key) ?? {
        supplierId: r.supplierId,
        supplierName: r.supplierName,
        locationId: r.locationId,
        locationLabel: locationMap.get(r.locationId) ?? r.locationId,
        count: 0,
        totalCad: 0,
      };
      map.set(key, {
        ...prev,
        count: prev.count + 1,
        totalCad: prev.totalCad + r.estimatedLineCostCad,
      });
    }
    return Array.from(map.entries());
  }, [recommendations, locationMap]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Replenishment Intelligence
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Order triggers evaluate effective available stock (available + reliable non-overdue on order) against reorder point. Order quantities use Physical Stock Target Basis: Target Stock − (On Hand + Reliable On Order + Draft/Approved POs), excluding overdue at-risk POs from primary netting while displaying both with and without at-risk quantities.
          </p>
        </div>

        {selectedRecommendations.length > 0 && (
          <button
            type="button"
            onClick={handleDraftSelected}
            disabled={!can('CREATE_PO')}
            className={`px-4 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 ${
              multiSupplierSelected || multiLocationSelected
                ? 'bg-amber-500/20 border border-amber-500/50 text-amber-300 hover:bg-amber-500/30'
                : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            {multiSupplierSelected && multiLocationSelected
              ? `Cannot Combine ${selectedSuppliers.length} Suppliers & ${selectedLocations.length} Locations (${selectedRecommendations.length})`
              : multiSupplierSelected
              ? `Cannot Combine ${selectedSuppliers.length} Suppliers (${selectedRecommendations.length} selected)`
              : multiLocationSelected
              ? `Cannot Combine ${selectedLocations.length} Locations (${selectedRecommendations.length} selected)`
              : `Draft PO for ${selectedSuppliers[0].name} · ${selectedLocations[0].label} (${selectedRecommendations.length})`}
          </button>
        )}
      </div>

      {(selectionError || selectionConflictMessage) && (
        <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{selectionError ?? selectionConflictMessage}</span>
        </div>
      )}

      {/* Human-Approval Safeguard Banner */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg px-4 py-3 flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2.5 text-slate-300">
          <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>
            Purchasing control rule: Recommendations create <strong>Draft Purchase Orders</strong>{' '}
            only (grouped by supplier &amp; receiving location). Orders are never placed or charged automatically without human manager approval.
          </span>
        </div>
        <span className="font-mono tabular-nums text-cyan-300 shrink-0">
          Est. Total: {formatCad(totalRecommendedSpend)} CAD
        </span>
      </div>

      {/* Supplier + Location Quick-Draft Strip */}
      {supplierLocationGroups.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {supplierLocationGroups.map(([groupKey, info]) => (
            <div
              key={groupKey}
              className="bg-[#12161E] border border-[#222936] rounded-lg p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-100 truncate">
                  {info.supplierName}
                </div>
                <div className="text-[11px] text-cyan-400 truncate mt-0.5">
                  {info.locationLabel}
                </div>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                  {info.count} SKU(s) · {formatCad(info.totalCad)} CAD
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDraftForGroup(info.supplierId, info.locationId)}
                disabled={!can('CREATE_PO')}
                className="px-3 py-1.5 rounded text-xs font-semibold bg-[#18202C] border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                Draft PO
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Low + Excess Reservation-Blocked Items (Never ordered into over-max bin) */}
      {reservationBlockedItems.length > 0 && (
        <div className="bg-[#12161E] border border-amber-500/40 rounded-lg p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Low Available + Excess On Hand ({reservationBlockedItems.length}) — Resolve reservations first
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Physical inventory already exceeds Max Stock Level on these SKUs, so ordering is withheld to avoid compounding overstock. Audit and release stale job reservations before placing a PO.
          </p>
          <div className="divide-y divide-[#1E2532] border border-[#1E2532] rounded-md bg-[#0B0E13]">
            {reservationBlockedItems.map((b) => (
              <div
                key={b.productId}
                className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-cyan-400">{b.sku}</span>
                    <span className="font-medium text-slate-100">{b.productName}</span>
                    <span className="text-amber-400 font-semibold">Low Stock</span>
                    <span className="text-slate-600">+</span>
                    <span className="text-cyan-400 font-semibold">Excess Stock</span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {locationMap.get(b.locationId) ?? b.locationId} · On Hand {b.quantityOnHand} (Max{' '}
                    {b.maxStockLevel}) · Reserved {b.reservedQuantity} · Available {b.availableQuantity} (ROP{' '}
                    {b.reorderPoint}) · On Order {b.quantityOnOrder}
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-amber-300 whitespace-nowrap shrink-0">
                  Resolve reservations first (Rec. Qty: 0)
                </span>
              </div>
            ))}
          </div>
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
                <th className="py-3 px-2.5">Supplier / Location</th>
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
                    All active orderable SKUs are currently covered by effective inventory and committed POs.
                  </td>
                </tr>
              ) : (
                recommendations.map((r) => {
                  const hasReliableAdu =
                    r.forecastConfidence === 'High' || r.forecastConfidence === 'Medium';
                  return (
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
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-cyan-300">{r.reliableOnOrderQty}</div>
                        {r.atRiskInboundQty > 0 && (
                          <div className="text-[11px] text-amber-300">
                            +{r.atRiskInboundQty} overdue at risk
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-2.5 text-right font-mono tabular-nums ${
                          r.quantityDraftOrApproved > 0 ? 'text-amber-300 font-medium' : 'text-slate-500'
                        }`}
                      >
                        {r.quantityDraftOrApproved}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-200">
                          ROP {r.reorderPoint}
                          {r.ropBelowLeadTimeDemand && (
                            <span className="ml-1 text-amber-300 font-semibold">(&lt; LTD)</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Safety {r.safetyStockLevel} · Target {r.maxStockLevel}
                        </div>
                        {hasReliableAdu && r.leadTimeDemand !== null && (
                          <div className="text-[11px] text-slate-500">
                            LTD {r.leadTimeDemand.toFixed(1)} · Sug. ROP {r.suggestedReorderPoint}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {hasReliableAdu ? (
                          <>
                            <div className="text-slate-200">{formatAduDisplay(r.averageDailyUsage)}/d</div>
                            <div className="text-[11px] text-slate-400">
                              {r.estimatedDaysRemaining !== null
                                ? `${r.estimatedDaysRemaining}d cover`
                                : 'No cover est.'}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-slate-500">—</div>
                            <div className="text-[11px] text-amber-400/80 font-sans">
                              Static rule (insufficient data)
                            </div>
                          </>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {formatCad(r.unitCostCad)}
                      </td>
                      <td className="py-3 px-2.5 text-slate-300">
                        <div className="truncate max-w-[150px]">{r.supplierName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {r.leadTimeDays}d lead · {locationMap.get(r.locationId) ?? r.locationId}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-cyan-300">{r.recommendedOrderQty}</div>
                        {r.atRiskInboundQty > 0 && (
                          <div className="text-[11px] text-amber-300 font-normal">
                            {r.recommendedOrderQtyWithAtRisk} w/ at-risk
                          </div>
                        )}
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
                            onCreateDraftPo(
                              r.supplierId,
                              [
                                {
                                  productId: r.productId,
                                  orderedQty: r.recommendedOrderQty,
                                  unitCostCad: r.unitCostCad,
                                },
                              ],
                              r.locationId
                            );
                          }}
                          className="px-2.5 py-1 rounded text-[11px] font-medium border border-cyan-500/40 bg-[#18202C] text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-40 transition-colors"
                        >
                          Draft PO
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
