import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad, formatDateCA } from '../data/canadianConfig';
import { downloadTextFile, exportProductsToCsv } from '../services/csvUtils';
import {
  computeDashboardMetrics,
  computeForecasts,
  getAvailableQuantity,
} from '../services/inventoryEngine';

export const ReportsPage: React.FC = () => {
  const { state, visibleProducts } = useInventoryStore();

  const metrics90 = useMemo(
    () =>
      computeDashboardMetrics(
        visibleProducts,
        state.movements,
        state.suppliers,
        state.purchaseOrders,
        90,
        'ALL'
      ),
    [visibleProducts, state.movements, state.suppliers, state.purchaseOrders]
  );

  const forecasts = useMemo(
    () => computeForecasts(visibleProducts, state.movements, state.purchaseOrders, 90, state.suppliers),
    [visibleProducts, state.movements, state.purchaseOrders, state.suppliers]
  );

  const slowMovingItems = useMemo(() => {
    const prodMap = new Map(visibleProducts.map((p) => [p.id, p]));
    return forecasts
      .filter((f) => f.daysDormant !== null && f.daysDormant >= 90)
      .map((f) => {
        const p = prodMap.get(f.productId)!;
        return {
          sku: p.sku,
          name: p.name,
          category: p.category,
          onHand: p.quantityOnHand,
          valueCad: p.quantityOnHand * p.purchaseCostCad,
          daysDormant: f.daysDormant ?? 0,
          dormancySinceDate: f.dormancySinceDate ?? p.createdAt.slice(0, 10),
        };
      });
  }, [forecasts, visibleProducts]);

  const activeLocationLabel = useMemo(() => {
    if (state.activeLocationId === 'ALL') return 'All Locations';
    const loc = state.locations.find((l) => l.id === state.activeLocationId);
    return loc ? `${loc.name} (${loc.code})` : state.activeLocationId;
  }, [state.activeLocationId, state.locations]);

  const poTaxSummary = useMemo(() => {
    let openPreTax = 0;
    let openTax = 0;
    let gstTax = 0;
    let pstTax = 0;
    let hstTax = 0;
    let qstTax = 0;
    let openCount = 0;
    let draftPreTax = 0;
    let draftCount = 0;
    let receivedPreTax = 0;
    let receivedCount = 0;

    const cfg = state.settings.taxConfig;

    for (const po of state.purchaseOrders) {
      if (state.activeLocationId !== 'ALL' && po.locationId !== state.activeLocationId) {
        continue;
      }
      if (po.status === 'Cancelled') continue;

      if (po.status === 'Ordered' || po.status === 'Partially Received') {
        const remainingSub = po.lines.reduce(
          (s, l) => s + Math.max(0, l.orderedQty - l.receivedQty) * l.unitCostCad,
          0
        );
        openPreTax += remainingSub;
        openTax += remainingSub * po.taxRate;
        const scale = cfg.totalRate > 0 ? po.taxRate / cfg.totalRate : 0;
        gstTax += remainingSub * cfg.gstRate * scale;
        pstTax += remainingSub * cfg.pstRate * scale;
        hstTax += remainingSub * cfg.hstRate * scale;
        qstTax += remainingSub * cfg.qstRate * scale;
        openCount++;
      } else if (po.status === 'Draft' || po.status === 'Approved') {
        const sub = po.lines.reduce((s, l) => s + l.orderedQty * l.unitCostCad, 0);
        draftPreTax += sub;
        draftCount++;
      } else if (po.status === 'Received') {
        const sub = po.lines.reduce((s, l) => s + l.orderedQty * l.unitCostCad, 0);
        receivedPreTax += sub;
        receivedCount++;
      }
    }

    return {
      openPreTax,
      openTax,
      openGrandTotal: openPreTax + openTax,
      gstTax,
      pstTax,
      hstTax,
      qstTax,
      openCount,
      draftPreTax,
      draftCount,
      receivedPreTax,
      receivedCount,
    };
  }, [state.purchaseOrders, state.activeLocationId, state.settings.taxConfig]);

  const exportValuationReport = () => {
    const csv = exportProductsToCsv(
      visibleProducts.filter((p) => p.status !== 'Archived'),
      state.suppliers
    );
    downloadTextFile(
      `bayledger_valuation_${state.settings.province}_${new Date().toISOString().slice(0, 10)}.csv`,
      csv
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Inventory & Purchasing Reports
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Canadian CAD valuation, category turnover, dormant stock exposure, and provincial tax summaries for{' '}
            {activeLocationLabel}.
          </p>
        </div>

        <button
          type="button"
          onClick={exportValuationReport}
          className="px-3.5 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          Export Valuation CSV
        </button>
      </div>

      {/* Financial & Tax Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-1">
          <div className="text-xs text-slate-400">
            Inventory Valuation at Cost (Point-in-time · {activeLocationLabel})
          </div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {formatCad(metrics90.totalInventoryValueCad)}
          </div>
          <div className="text-xs text-slate-400 font-mono">
            Retail Value: {formatCad(metrics90.totalRetailValueCad)}
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>90-Day Repair Parts COGS &amp; Turnover</span>
            <span
              className={`font-mono text-[11px] font-semibold ${
                metrics90.turnoverStatus === 'Computed'
                  ? 'text-emerald-400'
                  : metrics90.turnoverStatus === 'Preliminary'
                  ? 'text-amber-400'
                  : 'text-slate-500'
              }`}
            >
              {metrics90.turnoverStatus}
            </span>
          </div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-cyan-400">
            {formatCad(metrics90.cogsInRangeCad)}
          </div>
          <div className="text-xs text-slate-400 font-mono">
            {metrics90.periodTurnoverRatio !== null
              ? `${metrics90.periodTurnoverRatio}× in 90 days`
              : 'Unavailable'}{' '}
            ·{' '}
            {metrics90.annualizedTurnover !== null
              ? `${metrics90.annualizedTurnover}× annualized extrapolation`
              : 'Annualized extrapolation unavailable'}
          </div>
          <div className="text-[11px] text-rose-300/90 font-mono">
            Shrinkage / write-offs (90d, excluded from COGS): {formatCad(metrics90.shrinkageInRangeCad)}
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-1.5">
          <div className="text-xs text-slate-400">
            Active PO Commitments ({state.settings.taxConfig.label})
          </div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-amber-300">
            {formatCad(poTaxSummary.openGrandTotal)}
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            Pre-tax {formatCad(poTaxSummary.openPreTax)} · Tax on ordered value (not tax paid):{' '}
            {formatCad(poTaxSummary.openTax)}
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            Split: GST {formatCad(poTaxSummary.gstTax)} · HST {formatCad(poTaxSummary.hstTax)} · PST/RST{' '}
            {formatCad(poTaxSummary.pstTax)} · QST {formatCad(poTaxSummary.qstTax)}
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            Period: Open POs as of {formatDateCA(new Date().toISOString(), state.settings.dateFormat, state.settings.timezone)} ({poTaxSummary.openCount} Ordered/Partial · {activeLocationLabel})
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            Excluded from commitments: Draft/Approved {formatCad(poTaxSummary.draftPreTax)} ({poTaxSummary.draftCount}) · Received {formatCad(poTaxSummary.receivedPreTax)} ({poTaxSummary.receivedCount})
          </div>
        </div>
      </div>

      {/* Turnover Methodology Transparency Card */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#222936] pb-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-100">
              Inventory Turnover Calculation & Period Documentation
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Formula: Repair Parts COGS (Repair Consumption only, excluding damaged write-offs/shrinkage) ÷ Average Inventory Value for the corresponding 90-day period.
            </p>
          </div>
          <span
            className={`text-xs font-mono font-semibold ${
              metrics90.turnoverStatus === 'Computed'
                ? 'text-emerald-400'
                : metrics90.turnoverStatus === 'Preliminary'
                ? 'text-amber-400'
                : 'text-slate-400'
            }`}
          >
            Status: {metrics90.turnoverStatus}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs font-mono tabular-nums">
          <div>
            <div className="text-slate-400 font-sans">Beginning Value (90d ago)</div>
            <div className="text-slate-100 text-sm font-semibold mt-0.5">
              {formatCad(metrics90.beginningInventoryValueCad)}
            </div>
          </div>
          <div>
            <div className="text-slate-400 font-sans">Ending Value (Current)</div>
            <div className="text-slate-100 text-sm font-semibold mt-0.5">
              {formatCad(metrics90.totalInventoryValueCad)}
            </div>
          </div>
          <div>
            <div className="text-slate-400 font-sans">Average Inventory Value</div>
            <div className="text-cyan-300 text-sm font-semibold mt-0.5">
              {formatCad(metrics90.averageInventoryValueCad)}
            </div>
          </div>
          <div>
            <div className="text-slate-400 font-sans">90-Day Repair COGS</div>
            <div className="text-slate-100 text-sm font-semibold mt-0.5">
              {formatCad(metrics90.cogsInRangeCad)}
            </div>
          </div>
          <div>
            <div className="text-slate-400 font-sans">Shrinkage / Write-Offs (90d)</div>
            <div className="text-rose-300 text-sm font-semibold mt-0.5">
              {formatCad(metrics90.shrinkageInRangeCad)}
            </div>
          </div>
        </div>

        <div className="text-xs font-mono text-slate-400 bg-[#0B0E13] border border-[#1E2532] rounded px-3 py-2">
          {metrics90.turnoverMethodologyNote}
        </div>
      </div>

      {/* Category Breakdown Table */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#222936]">
          <h2 className="text-sm font-display font-semibold text-slate-100">
            Valuation & Unit Density by Category
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#171C26] border-b border-[#222936] text-[11px] text-slate-400">
                <th className="py-2.5 px-4">Part Category</th>
                <th className="py-2.5 px-3 text-right">Active SKUs</th>
                <th className="py-2.5 px-3 text-right">Units On Hand</th>
                <th className="py-2.5 px-3 text-right">Available Units</th>
                <th className="py-2.5 px-4 text-right">Cost Valuation (CAD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2532]">
              {metrics90.categoryValuation.map((cat) => {
                const prods = visibleProducts.filter(
                  (p) => p.status !== 'Archived' && p.category === cat.category
                );
                const avail = prods.reduce((s, p) => s + getAvailableQuantity(p), 0);
                return (
                  <tr key={cat.category} className="hover:bg-[#171C26]">
                    <td className="py-2.5 px-4 font-medium text-slate-200">{cat.category}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                      {prods.length}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {cat.units}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-cyan-400">
                      {avail}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-100 font-semibold">
                      {formatCad(cat.valueCad)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slow Moving Report */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#222936] flex items-center justify-between">
          <h2 className="text-sm font-display font-semibold text-slate-100">
            Slow-Moving & Long-Dormant Exposure (90+ Days Without Consumption)
          </h2>
          <span className="text-xs font-mono text-amber-400">
            {formatCad(metrics90.slowMovingValueCad)} CAD Tied Up
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#171C26] border-b border-[#222936] text-[11px] text-slate-400">
                <th className="py-2.5 px-4">SKU</th>
                <th className="py-2.5 px-3">Part Name</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">Consumption Dormancy</th>
                <th className="py-2.5 px-3 text-right">On Hand</th>
                <th className="py-2.5 px-4 text-right">Capital Tied Up (CAD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2532]">
              {slowMovingItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No SKUs with stock on hand have exceeded 90 days without repair consumption.
                  </td>
                </tr>
              ) : (
                slowMovingItems.map((item) => (
                  <tr key={item.sku} className="hover:bg-[#171C26]">
                    <td className="py-2.5 px-4 font-mono text-cyan-400">{item.sku}</td>
                    <td className="py-2.5 px-3 text-slate-200">{item.name}</td>
                    <td className="py-2.5 px-3 text-slate-400">{item.category}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-400">
                      {item.daysDormant}d · no consumption since {item.dormancySinceDate}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {item.onHand}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-100 font-semibold">
                      {formatCad(item.valueCad)}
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
