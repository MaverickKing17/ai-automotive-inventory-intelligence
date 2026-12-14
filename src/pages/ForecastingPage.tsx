import React, { useMemo, useState } from 'react';
import { AlertTriangle, TrendingUp } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { computeForecasts, formatAduDisplay } from '../services/inventoryEngine';
import { ForecastConfidence } from '../types/inventory';

const WINDOWS = [
  { label: '30-Day Window (Max: Medium)', days: 30, canReachHigh: false },
  { label: '60-Day Window', days: 60, canReachHigh: true },
  { label: '90-Day Window', days: 90, canReachHigh: true },
  { label: '180-Day Window', days: 180, canReachHigh: true },
];

export const ForecastingPage: React.FC = () => {
  const { state, visibleProducts } = useInventoryStore();
  const [windowDays, setWindowDays] = useState(90);
  const [confidenceFilter, setConfidenceFilter] = useState<ForecastConfidence | 'ALL'>('ALL');

  const forecasts = useMemo(
    () =>
      computeForecasts(
        visibleProducts,
        state.movements,
        state.purchaseOrders,
        windowDays,
        state.suppliers
      ).sort((a, b) => {
        const aDays =
          a.interimStockoutDays ?? a.inboundAdjustedDaysRemaining ?? a.estimatedDaysRemaining;
        const bDays =
          b.interimStockoutDays ?? b.inboundAdjustedDaysRemaining ?? b.estimatedDaysRemaining;
        if (aDays === null && bDays === null) return 0;
        if (aDays === null) return 1;
        if (bDays === null) return -1;
        return aDays - bDays;
      }),
    [visibleProducts, state.movements, state.purchaseOrders, windowDays, state.suppliers]
  );

  const filtered = useMemo(
    () =>
      confidenceFilter === 'ALL'
        ? forecasts
        : forecasts.filter((f) => f.confidence === confidenceFilter),
    [forecasts, confidenceFilter]
  );

  const confidenceColor = (c: ForecastConfidence) => {
    switch (c) {
      case 'High':
        return 'text-emerald-400';
      case 'Medium':
        return 'text-cyan-400';
      case 'Preliminary':
        return 'text-amber-400';
      case 'Unavailable':
        return 'text-slate-500';
    }
  };

  const upcomingShortages = forecasts.filter((f) => {
    if (f.confidence === 'Preliminary' || f.confidence === 'Unavailable') return false;
    if (f.interimStockoutDays !== null && f.interimStockoutDays <= 21) return true;
    return (
      f.inboundAdjustedDaysRemaining !== null &&
      !f.coveredByInboundStock &&
      f.inboundAdjustedDaysRemaining <= 21
    );
  }).length;

  const preliminaryCount = forecasts.filter(
    (f) => f.confidence === 'Preliminary' || f.confidence === 'Unavailable'
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Demand Forecasting &amp; Consumption Runway
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Deterministic consumption rates derived exclusively from post-creation repair job movements across observed calendar days—with lumpiness penalties, lead-time demand, and explicit confidence disclosures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#12161E] border border-[#222936] rounded-md">
            {WINDOWS.map((w) => (
              <button
                key={w.days}
                type="button"
                title={
                  w.canReachHigh
                    ? `${w.days}-day lookback window`
                    : 'Cannot reach High confidence (High requires ≥45d span between events)'
                }
                onClick={() => setWindowDays(w.days)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                  windowDays === w.days
                    ? 'bg-[#1D2432] text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          <select
            value={confidenceFilter}
            onChange={(e) => setConfidenceFilter(e.target.value as ForecastConfidence | 'ALL')}
            aria-label="Filter by forecast confidence"
            className="bg-[#12161E] border border-[#222936] rounded-md px-3 py-2 text-xs text-slate-200"
          >
            <option value="ALL">All Confidence Levels</option>
            <option value="High">
              {windowDays < 45 ? 'High Confidence (Requires ≥45d window)' : 'High Confidence'}
            </option>
            <option value="Medium">Medium Confidence</option>
            <option value="Preliminary">Preliminary Only</option>
            <option value="Unavailable">Unavailable</option>
          </select>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="text-xs text-slate-400">Analysis Basis</div>
          <div className="mt-1 text-lg font-mono font-semibold text-slate-100">
            {windowDays}-Day Movement Window
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {windowDays < 45
              ? 'Max confidence in 30d window is Medium (High requires ≥45d event span). '
              : ''}
            Counts post-creation REPAIR_CONSUMED divided by observed days since creation.
          </div>
        </div>
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="text-xs text-slate-400">Projected Shortages (≤ 21 Days)</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-amber-400">
            {upcomingShortages} SKU(s)
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Day-by-day simulation across max(last arrival, lead + 30d review); overdue POs excluded as at-risk.
          </div>
        </div>
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="text-xs text-slate-400">Low History / Unavailable</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-200">
            {preliminaryCount} SKU(s)
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Flagged honestly (including severely lumpy demand) rather than fabricating accuracy.
          </div>
        </div>
      </div>

      {/* Forecast Table */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#171C26] border-b border-[#222936] text-[11px] font-medium text-slate-400">
                <th className="py-3 px-4">SKU / Part</th>
                <th className="py-3 px-3 text-right">Available</th>
                <th className="py-3 px-3 text-right">On Order</th>
                <th className="py-3 px-3">Observed Window / History</th>
                <th className="py-3 px-3 text-right">Avg Daily / Monthly</th>
                <th className="py-3 px-3 text-right">LTD / Suggested ROP</th>
                <th className="py-3 px-3 text-right">Est. Days Left</th>
                <th className="py-3 px-3">Expected Shortage Date</th>
                <th className="py-3 px-3">Confidence</th>
                <th className="py-3 px-4">Data Limitations &amp; Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2532]">
              {filtered.map((f) => {
                const effectiveDays =
                  f.interimStockoutDays ?? f.inboundAdjustedDaysRemaining ?? f.estimatedDaysRemaining;
                const formatShortEta = (iso: string) =>
                  new Intl.DateTimeFormat('en-CA', {
                    month: 'short',
                    day: 'numeric',
                    timeZone: 'UTC',
                  }).format(new Date(`${iso}T00:00:00Z`));
                const isReliable = f.confidence === 'High' || f.confidence === 'Medium';
                return (
                  <tr key={f.productId} className="hover:bg-[#171C26]">
                    <td className="py-3 px-4">
                      <div className="font-mono text-[11px] text-cyan-400">{f.sku}</div>
                      <div className="text-slate-100 font-medium line-clamp-1 max-w-[210px]">
                        {f.productName}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-100">
                      {f.availableQuantity}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums ${
                        f.quantityOnOrder > 0 ? 'text-cyan-400 font-medium' : 'text-slate-500'
                      }`}
                    >
                      {f.quantityOnOrder}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      <div>
                        {f.totalConsumedInWindow} used ÷ {f.observationDays}d ({f.consumptionEvents}x)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {f.historySpanDays > 0
                          ? `${f.historySpanDays}d active event span`
                          : 'No consumption history'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {!isReliable ? (
                        <div>
                          <div className="text-slate-500">—</div>
                          <div className="text-[11px] text-amber-300/80 font-sans">
                            Insufficient data
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>{formatAduDisplay(f.averageDailyUsage)}/d</div>
                          <div className="text-[11px] text-slate-400">
                            {f.averageMonthlyUsage.toFixed(1)}/mo ({f.observationDays}d)
                          </div>
                        </>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {isReliable && f.leadTimeDemand !== null ? (
                        <div>
                          <div className="text-slate-200">
                            LTD {f.leadTimeDemand.toFixed(1)} ({f.leadTimeDays}d)
                          </div>
                          <div
                            className={`text-[11px] ${
                              f.ropBelowLeadTimeDemand ? 'text-amber-300 font-semibold' : 'text-slate-400'
                            }`}
                          >
                            Sug. ROP {f.suggestedReorderPoint} · Cfg {f.reorderPoint}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500">— (Cfg {f.reorderPoint})</span>
                      )}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                        effectiveDays === null
                          ? 'text-slate-500 font-semibold'
                          : f.coveredByInboundStock
                          ? 'text-emerald-400 font-semibold'
                          : effectiveDays <= 7
                          ? 'text-rose-400 font-semibold'
                          : effectiveDays <= 21
                          ? 'text-amber-400 font-semibold'
                          : 'text-emerald-400 font-semibold'
                      }`}
                    >
                      {f.estimatedDaysRemaining !== null && f.inboundAdjustedDaysRemaining !== null ? (
                        <div>
                          <div>{f.estimatedDaysRemaining}d avail</div>
                          <div
                            className={`text-[11px] font-normal ${
                              f.interimStockoutDays !== null
                                ? 'text-rose-300'
                                : f.overdueInboundAtRisk
                                ? 'text-amber-300'
                                : !f.coveredByInboundStock && f.quantityOnOrder > 0
                                ? 'text-amber-300'
                                : 'text-cyan-400'
                            }`}
                          >
                            {f.interimStockoutDays !== null
                              ? f.interimStockoutDays === 0
                                ? 'Out of stock now'
                                : `Gap in ${f.interimStockoutDays}d`
                              : f.overdueInboundAtRisk
                              ? 'Overdue PO at risk'
                              : `${f.inboundAdjustedDaysRemaining}d w/ inbound`}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {!isReliable ? (
                        <span className="text-slate-500">—</span>
                      ) : f.coveredByInboundStock ? (
                        <span className="font-sans font-medium text-emerald-400">
                          Covered by inbound stock
                        </span>
                      ) : f.interimStockoutDate !== null &&
                        f.nextResolvingArrivalDate !== null &&
                        f.nextResolvingArrivalQty !== null ? (
                        <span className="font-sans text-rose-300 font-medium">
                          {f.interimStockoutDays === 0
                            ? `Shelf stockout today; ${f.nextResolvingArrivalQty} units due ${formatShortEta(
                                f.nextResolvingArrivalDate
                              )}`
                            : `Shelf stockout ~${formatShortEta(f.interimStockoutDate)}; ${
                                f.nextResolvingArrivalQty
                              } units due ${formatShortEta(f.nextResolvingArrivalDate)}`}
                        </span>
                      ) : f.overdueInboundAtRisk ? (
                        <span className="font-sans text-amber-300 font-medium">
                          {f.availableQuantity <= 0
                            ? `Shelf stockout today · Overdue PO at risk (${f.overdueInboundQty}u${
                                f.overdueInboundEtaDate
                                  ? ` due ${formatShortEta(f.overdueInboundEtaDate)}`
                                  : ''
                              })`
                            : `Overdue PO at risk (${f.overdueInboundQty}u${
                                f.overdueInboundEtaDate
                                  ? ` due ${formatShortEta(f.overdueInboundEtaDate)}`
                                  : ''
                              })${f.projectedStockoutDate ? ` · Stockout ${f.projectedStockoutDate}` : ''}`}
                        </span>
                      ) : (
                        f.projectedStockoutDate ?? '—'
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`font-semibold ${confidenceColor(f.confidence)}`}>
                        {f.confidence}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-400 max-w-[300px] space-y-1">
                      {f.ropBelowLeadTimeDemand && f.leadTimeDemand !== null && (
                        <div className="flex items-start gap-1.5 text-amber-300 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>
                            Configured ROP ({f.reorderPoint}) &lt; Lead-Time Demand ({f.leadTimeDemand.toFixed(1)}); suggested ROP is {f.suggestedReorderPoint} (LTD + {f.safetyStockLevel} safety).
                          </span>
                        </div>
                      )}
                      {f.dataQualityWarning && (
                        <div className="flex items-start gap-1.5 text-amber-300/90">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{f.dataQualityWarning}</span>
                        </div>
                      )}
                      {f.seasonalNote && (
                        <div className="flex items-start gap-1.5 text-cyan-300/90">
                          <TrendingUp className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{f.seasonalNote}</span>
                        </div>
                      )}
                      {!f.dataQualityWarning && !f.seasonalNote && !f.ropBelowLeadTimeDemand && (
                        <span className="text-slate-500">
                          {f.consumptionEvents} repair consumption events across {f.historySpanDays}d event span ({f.observationDays}d denominator).
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
