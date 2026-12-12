import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  DollarSign,
  PackageX,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
import { CategoryValuationChart, ConsumptionPurchaseChart } from '../components/charts/SvgCharts';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad, formatDateCA } from '../data/canadianConfig';
import { computeDashboardMetrics, getMovementTypeLabel } from '../services/inventoryEngine';
import { NavSection, PartCategory } from '../types/inventory';

interface OverviewDashboardPageProps {
  onNavigate: (nav: NavSection) => void;
}

const DATE_RANGES = [
  { label: 'Last 14 Days', days: 14 },
  { label: 'Last 30 Days', days: 30 },
  { label: 'Last 60 Days', days: 60 },
  { label: 'Last 90 Days', days: 90 },
];

const CATEGORIES: (PartCategory | 'ALL')[] = [
  'ALL',
  'Engine Oil',
  'Filters',
  'Brake Pads',
  'Brake Rotors',
  'Batteries',
  'Spark Plugs',
  'Fluids',
  'Wipers',
  'Belts',
  'Replacement Components',
];

export const OverviewDashboardPage: React.FC<OverviewDashboardPageProps> = ({ onNavigate }) => {
  const { state, visibleProducts } = useInventoryStore();
  const [dateRangeDays, setDateRangeDays] = useState(30);
  const [categoryFilter, setCategoryFilter] = useState<PartCategory | 'ALL'>('ALL');

  const metrics = useMemo(
    () =>
      computeDashboardMetrics(
        visibleProducts,
        state.movements,
        state.suppliers,
        state.purchaseOrders,
        dateRangeDays,
        categoryFilter
      ),
    [visibleProducts, state.movements, state.suppliers, state.purchaseOrders, dateRangeDays, categoryFilter]
  );

  const visibleProductIds = useMemo(
    () =>
      new Set(
        visibleProducts
          .filter((p) => categoryFilter === 'ALL' || p.category === categoryFilter)
          .map((p) => p.id)
      ),
    [visibleProducts, categoryFilter]
  );

  const recentMovements = useMemo(
    () =>
      state.movements
        .filter((m) => visibleProductIds.has(m.productId))
        .slice(0, 7),
    [state.movements, visibleProductIds]
  );

  const totalHealthSkus =
    metrics.healthDistribution.healthy +
    metrics.healthDistribution.lowStock +
    metrics.healthDistribution.outOfStock +
    metrics.healthDistribution.excess;

  const pct = (n: number) => (totalHealthSkus > 0 ? Math.round((n / totalHealthSkus) * 100) : 0);

  return (
    <div className="space-y-6">
      {/* Header + Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Executive Inventory Overview
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Real-time deterministic valuation, stock health, purchasing flow, and consumption across{' '}
            {state.settings.shopName}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#12161E] border border-[#222936] rounded-md">
            {DATE_RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                onClick={() => setDateRangeDays(r.days)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  dateRangeDays === r.days
                    ? 'bg-[#1D2432] text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as PartCategory | 'ALL')}
            aria-label="Filter dashboard by category"
            className="bg-[#12161E] border border-[#222936] rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Categories' : c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Inventory Value</span>
            <DollarSign className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {formatCad(metrics.totalInventoryValueCad)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            Retail Est. {formatCad(metrics.totalRetailValueCad)} · CAD
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active SKUs & Physical Units</span>
            <Boxes className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {metrics.totalActiveSkus}{' '}
            <span className="text-sm font-normal text-slate-400">SKUs</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            {metrics.totalUnitsOnHand.toLocaleString('en-CA')} total units on hand
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Stockout & Low-Stock Alerts</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-3 font-mono tabular-nums">
            <span className="text-2xl font-semibold text-amber-400">{metrics.lowStockCount}</span>
            <span className="text-xs text-slate-400">low</span>
            <span className="text-slate-600">·</span>
            <span className="text-2xl font-semibold text-rose-400">{metrics.outOfStockCount}</span>
            <span className="text-xs text-slate-400">out</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('replenishment')}
            className="mt-1.5 text-[11px] text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
          >
            {metrics.replenishmentCount} SKU(s) require replenishment
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Annualized Turnover & Slow Stock</span>
            <RefreshCw className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {metrics.annualizedTurnover !== null ? `${metrics.annualizedTurnover}×` : 'N/A'}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            Slow-moving (90d+): {formatCad(metrics.slowMovingValueCad)}
          </div>
        </div>
      </div>

      {/* Secondary Operational Metrics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-400">Consumption ({dateRangeDays}d)</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-slate-100 mt-1">
              {formatCad(metrics.cogsInRangeCad)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-400">Purchased ({dateRangeDays}d)</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-amber-300 mt-1">
              {formatCad(metrics.purchasingInRangeCad)}
            </div>
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4 lg:col-span-2 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-200">Inventory Health Distribution</span>
            <div className="flex flex-wrap gap-4 font-mono text-[11px] text-slate-400">
              <span className="text-emerald-400">
                Healthy: {metrics.healthDistribution.healthy} ({pct(metrics.healthDistribution.healthy)}%)
              </span>
              <span className="text-amber-400">
                Low: {metrics.healthDistribution.lowStock} ({pct(metrics.healthDistribution.lowStock)}%)
              </span>
              <span className="text-rose-400">
                Out: {metrics.healthDistribution.outOfStock} ({pct(metrics.healthDistribution.outOfStock)}%)
              </span>
              <span className="text-cyan-400">
                Excess: {metrics.healthDistribution.excess} ({pct(metrics.healthDistribution.excess)}%)
              </span>
            </div>
          </div>
          <div className="h-2.5 w-full rounded-sm bg-[#1A202B] overflow-hidden flex">
            <div
              className="bg-emerald-500 h-full"
              style={{ width: `${pct(metrics.healthDistribution.healthy)}%` }}
            />
            <div
              className="bg-amber-500 h-full"
              style={{ width: `${pct(metrics.healthDistribution.lowStock)}%` }}
            />
            <div
              className="bg-rose-500 h-full"
              style={{ width: `${pct(metrics.healthDistribution.outOfStock)}%` }}
            />
            <div
              className="bg-cyan-500 h-full"
              style={{ width: `${pct(metrics.healthDistribution.excess)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-[#12161E] border border-[#222936] rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-100">
                Consumption vs. Purchasing Trends ({dateRangeDays} Days)
              </h2>
              <p className="text-xs text-slate-400">
                CAD value of repair job part consumption compared against supplier stock receipts.
              </p>
            </div>
          </div>
          <ConsumptionPurchaseChart data={metrics.dailyMovementSeries} />
        </div>

        <div className="lg:col-span-5 bg-[#12161E] border border-[#222936] rounded-lg p-5">
          <div className="mb-3">
            <h2 className="text-sm font-display font-semibold text-slate-100">
              Capital Allocation by Part Category
            </h2>
            <p className="text-xs text-slate-400">
              Physical on-hand valuation at recorded purchase cost (CAD).
            </p>
          </div>
          <CategoryValuationChart items={metrics.categoryValuation} />
        </div>
      </div>

      {/* Bottom Operational Split: Recent Movements & Actionable Shortcuts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#222936] flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-slate-100">
              Recent Stock Movements
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('movements')}
              className="text-xs text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
            >
              View Full Ledger
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#171C26] text-[11px] text-slate-400 border-b border-[#222936]">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-3">SKU</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3 text-right">Delta</th>
                  <th className="py-2.5 px-4">Reference / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2532]">
                {recentMovements.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No recent movements in this filter.
                    </td>
                  </tr>
                ) : (
                  recentMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-[#171C26]">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {formatDateCA(m.occurredAt, state.settings.dateFormat, state.settings.timezone)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-cyan-400 whitespace-nowrap">
                        {m.sku}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                        {getMovementTypeLabel(m.type)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                          m.quantityDelta > 0 ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-2.5 px-4 text-slate-400 truncate max-w-[260px]">
                        {m.referenceCode ? `${m.referenceCode} · ` : ''}
                        {m.reason}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-display font-semibold text-slate-100">
            Priority Actions
          </h2>
          <div className="space-y-2.5 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('replenishment')}
              className="w-full p-3 rounded-md bg-[#0D1117] border border-[#242B38] hover:border-cyan-500/50 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <div className="font-medium text-slate-100">Review Reorder Recommendations</div>
                <div className="text-slate-400 mt-0.5">
                  {metrics.replenishmentCount} SKU(s) below reorder threshold or safety runway
                </div>
              </div>
              <ShoppingCart className="w-4 h-4 text-cyan-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('intelligence')}
              className="w-full p-3 rounded-md bg-[#0D1117] border border-[#242B38] hover:border-cyan-500/50 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <div className="font-medium text-slate-100">Inspect Slow-Moving & Alerts</div>
                <div className="text-slate-400 mt-0.5">
                  {formatCad(metrics.slowMovingValueCad)} dormant 90+ days
                </div>
              </div>
              <PackageX className="w-4 h-4 text-amber-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('forecasting')}
              className="w-full p-3 rounded-md bg-[#0D1117] border border-[#242B38] hover:border-cyan-500/50 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <div className="font-medium text-slate-100">View Consumption Forecasts</div>
                <div className="text-slate-400 mt-0.5">
                  Usage rates, stockout dates & confidence scoring
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-cyan-400 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
