import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Boxes,
  ClipboardList,
  DollarSign,
  PackageX,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
import { CategoryValuationChart, ConsumptionPurchaseChart } from '../components/charts/SvgCharts';
import { DraftPoLineSeed } from '../components/modals/CreatePoModal';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad, formatDateCA } from '../data/canadianConfig';
import {
  computeDashboardMetrics,
  computeInventoryAlerts,
  computeReplenishmentRecommendations,
  getMovementTypeLabel,
  InventoryAlertItem,
} from '../services/inventoryEngine';
import { NavSection, PartCategory, StockHealthStatus } from '../types/inventory';

interface OverviewDashboardPageProps {
  onNavigate: (nav: NavSection) => void;
  onOpenFilteredInventory: (statusFilter: StockHealthStatus | 'ALL', productId?: string | null) => void;
  onOpenRecordMovement: (productId: string | null) => void;
  onCreateDraftPo: (supplierId: string, lines: DraftPoLineSeed[], locationId?: string) => void;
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

type AlertTab = 'ALL' | 'Out of Stock' | 'Low Stock' | 'Low — covered by inbound' | 'Excess Stock';

export const OverviewDashboardPage: React.FC<OverviewDashboardPageProps> = ({
  onNavigate,
  onOpenFilteredInventory,
  onOpenRecordMovement,
  onCreateDraftPo,
}) => {
  const { state, visibleProducts, can } = useInventoryStore();
  const [dateRangeDays, setDateRangeDays] = useState(30);
  const [categoryFilter, setCategoryFilter] = useState<PartCategory | 'ALL'>('ALL');
  const [alertTab, setAlertTab] = useState<AlertTab>('ALL');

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

  const categoryFilteredProducts = useMemo(
    () =>
      visibleProducts.filter(
        (p) => p.status !== 'Archived' && (categoryFilter === 'ALL' || p.category === categoryFilter)
      ),
    [visibleProducts, categoryFilter]
  );

  const visibleProductIds = useMemo(
    () => new Set(categoryFilteredProducts.map((p) => p.id)),
    [categoryFilteredProducts]
  );

  const alerts = useMemo(
    () =>
      computeInventoryAlerts(
        categoryFilteredProducts,
        state.movements,
        state.suppliers,
        state.purchaseOrders
      ),
    [categoryFilteredProducts, state.movements, state.suppliers, state.purchaseOrders]
  );

  const filteredAlerts = useMemo(
    () => (alertTab === 'ALL' ? alerts : alerts.filter((a) => a.badges.includes(alertTab))),
    [alerts, alertTab]
  );

  const replenishmentMap = useMemo(() => {
    const recs = computeReplenishmentRecommendations(
      categoryFilteredProducts,
      state.movements,
      state.suppliers,
      state.purchaseOrders
    );
    return new Map(recs.map((r) => [r.productId, r]));
  }, [categoryFilteredProducts, state.movements, state.suppliers, state.purchaseOrders]);

  const isCatFiltered = categoryFilter !== 'ALL';
  const catScopeSuffix = isCatFiltered ? ` — ${categoryFilter} only` : '';

  const recentMovements = useMemo(
    () =>
      state.movements
        .filter((m) => visibleProductIds.has(m.productId))
        .slice()
        .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
        .slice(0, 7),
    [state.movements, visibleProductIds]
  );

  const totalHealthSkus = metrics.totalActiveSkus;
  const totalHealthSegmentSum =
    metrics.healthDistribution.healthy +
    metrics.healthDistribution.lowStock +
    metrics.healthDistribution.lowCoveredByInbound +
    metrics.healthDistribution.outOfStock +
    metrics.healthDistribution.excess;
  const hasDualLowExcess = totalHealthSegmentSum > totalHealthSkus;

  const pct = (n: number) => (totalHealthSkus > 0 ? Math.round((n / totalHealthSkus) * 100) : 0);

  const handleQuickDraftPo = (alert: InventoryAlertItem) => {
    const rec = replenishmentMap.get(alert.product.id);
    if (!rec || rec.recommendedOrderQty <= 0) return;
    onCreateDraftPo(
      alert.product.supplierId,
      [
        {
          productId: alert.product.id,
          orderedQty: rec.recommendedOrderQty,
          unitCostCad: alert.product.purchaseCostCad,
        },
      ],
      alert.product.locationId
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Executive Inventory Overview
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Real-time valuation, available vs. reserved stock balances, interactive alerts, and consumption across{' '}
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
            <span>
              {isCatFiltered ? `Inventory Value — ${categoryFilter} only` : 'Total Inventory Value'}{' '}
              <span className="text-[10px] text-slate-500">(Point-in-time)</span>
            </span>
            <DollarSign className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {formatCad(metrics.totalInventoryValueCad)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            Point-in-time · Retail Est. {formatCad(metrics.totalRetailValueCad)} · Avg {formatCad(metrics.averageInventoryValueCad)}
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Active SKUs & Physical Units{catScopeSuffix}{' '}
              <span className="text-[10px] text-slate-500">(Point-in-time)</span>
            </span>
            <Boxes className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {metrics.totalActiveSkus}{' '}
            <span className="text-sm font-normal text-slate-400">SKUs</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            Point-in-time · {metrics.totalUnitsOnHand.toLocaleString('en-CA')} on hand ·{' '}
            <span className="text-amber-300">{metrics.totalReservedUnits}</span> res ·{' '}
            <span className="text-cyan-400">{metrics.totalAvailableUnits}</span> avail
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Stockout & Low-Stock Alerts{catScopeSuffix}{' '}
              <span className="text-[10px] text-slate-500">(Point-in-time)</span>
            </span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-2.5 font-mono tabular-nums">
            <button
              type="button"
              onClick={() => onOpenFilteredInventory('Low Stock')}
              title="Open Low-Stock inventory records"
              className="inline-flex items-baseline gap-1.5 hover:underline focus:outline-none"
            >
              <span className="text-2xl font-semibold text-amber-400">{metrics.lowStockCount}</span>
              <span className="text-xs text-slate-400">low</span>
            </button>
            <span className="text-slate-600">·</span>
            <button
              type="button"
              onClick={() => onOpenFilteredInventory('Low — covered by inbound')}
              title="Open Low — covered by inbound inventory records"
              className="inline-flex items-baseline gap-1 hover:underline focus:outline-none"
            >
              <span className="text-lg font-semibold text-sky-400">
                {metrics.lowCoveredByInboundCount}
              </span>
              <span className="text-xs text-slate-400">covered</span>
            </button>
            <span className="text-slate-600">·</span>
            <button
              type="button"
              onClick={() => onOpenFilteredInventory('Out of Stock')}
              title="Open Out-of-Stock inventory records"
              className="inline-flex items-baseline gap-1.5 hover:underline focus:outline-none"
            >
              <span className="text-2xl font-semibold text-rose-400">{metrics.outOfStockCount}</span>
              <span className="text-xs text-slate-400">out</span>
            </button>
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
            <span>Inventory Turnover ({dateRangeDays}d Window){catScopeSuffix}</span>
            <RefreshCw className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2.5 font-mono tabular-nums">
            <span className="text-2xl font-semibold text-slate-100">
              {metrics.periodTurnoverRatio !== null
                ? `${metrics.periodTurnoverRatio}× in ${dateRangeDays} days`
                : 'Unavailable'}
            </span>
            <span
              className={`text-[11px] font-medium ${
                metrics.turnoverStatus === 'Computed'
                  ? 'text-emerald-400'
                  : metrics.turnoverStatus === 'Preliminary'
                  ? 'text-amber-400'
                  : 'text-slate-500'
              }`}
            >
              {metrics.turnoverStatus}
            </span>
          </div>
          <div
            className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums"
            title={metrics.turnoverMethodologyNote}
          >
            {metrics.annualizedTurnover !== null
              ? `${metrics.annualizedTurnover}× annualized extrapolation · Slow (point-in-time 90d+): ${formatCad(
                  metrics.slowMovingValueCad
                )}`
              : `Slow (point-in-time 90d+ no usage): ${formatCad(metrics.slowMovingValueCad)}`}
          </div>
        </div>
      </div>

      {/* Secondary Operational Metrics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4 grid grid-cols-3 gap-3 items-center">
          <div>
            <div className="text-xs text-slate-400">
              Repair COGS ({dateRangeDays}d){catScopeSuffix}
            </div>
            <div className="text-base font-mono font-semibold tabular-nums text-slate-100 mt-1">
              {formatCad(metrics.cogsInRangeCad)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">
              Shrinkage / write-offs ({dateRangeDays}d){catScopeSuffix}
            </div>
            <div className="text-base font-mono font-semibold tabular-nums text-rose-300 mt-1">
              {formatCad(metrics.shrinkageInRangeCad)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-400">
              Received ({dateRangeDays}d){catScopeSuffix}
            </div>
            <div className="text-base font-mono font-semibold tabular-nums text-amber-300 mt-1">
              {formatCad(metrics.purchasingInRangeCad)}
            </div>
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4 lg:col-span-2 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-200">
              Inventory Health Distribution{catScopeSuffix}{' '}
              <span className="text-slate-500 font-normal">(Point-in-time · click to filter ledger)</span>
            </span>
            <div className="flex flex-wrap gap-4 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => onOpenFilteredInventory('Healthy')}
                className="text-emerald-400 hover:underline"
              >
                Healthy: {metrics.healthDistribution.healthy} ({pct(metrics.healthDistribution.healthy)}%)
              </button>
              <button
                type="button"
                onClick={() => onOpenFilteredInventory('Low Stock')}
                className="text-amber-400 hover:underline"
              >
                Low: {metrics.healthDistribution.lowStock} ({pct(metrics.healthDistribution.lowStock)}%)
              </button>
              <button
                type="button"
                onClick={() => onOpenFilteredInventory('Low — covered by inbound')}
                className="text-sky-400 hover:underline"
              >
                Low — covered by inbound: {metrics.healthDistribution.lowCoveredByInbound} (
                {pct(metrics.healthDistribution.lowCoveredByInbound)}%)
              </button>
              <button
                type="button"
                onClick={() => onOpenFilteredInventory('Out of Stock')}
                className="text-rose-400 hover:underline"
              >
                Out: {metrics.healthDistribution.outOfStock} ({pct(metrics.healthDistribution.outOfStock)}%)
              </button>
              <button
                type="button"
                onClick={() => onOpenFilteredInventory('Excess Stock')}
                className="text-cyan-400 hover:underline"
              >
                Excess: {metrics.healthDistribution.excess} ({pct(metrics.healthDistribution.excess)}%)
              </button>
            </div>
          </div>
          <div className="h-2.5 w-full rounded-sm bg-[#1A202B] overflow-hidden flex">
            <button
              type="button"
              aria-label="Filter Healthy inventory"
              onClick={() => onOpenFilteredInventory('Healthy')}
              className="bg-emerald-500 hover:bg-emerald-400 h-full transition-colors"
              style={{
                width: `${
                  totalHealthSegmentSum > 0
                    ? (metrics.healthDistribution.healthy / totalHealthSegmentSum) * 100
                    : 0
                }%`,
              }}
            />
            <button
              type="button"
              aria-label="Filter Low Stock inventory"
              onClick={() => onOpenFilteredInventory('Low Stock')}
              className="bg-amber-500 hover:bg-amber-400 h-full transition-colors"
              style={{
                width: `${
                  totalHealthSegmentSum > 0
                    ? (metrics.healthDistribution.lowStock / totalHealthSegmentSum) * 100
                    : 0
                }%`,
              }}
            />
            <button
              type="button"
              aria-label="Filter Low covered by inbound inventory"
              onClick={() => onOpenFilteredInventory('Low — covered by inbound')}
              className="bg-sky-500 hover:bg-sky-400 h-full transition-colors"
              style={{
                width: `${
                  totalHealthSegmentSum > 0
                    ? (metrics.healthDistribution.lowCoveredByInbound / totalHealthSegmentSum) * 100
                    : 0
                }%`,
              }}
            />
            <button
              type="button"
              aria-label="Filter Out of Stock inventory"
              onClick={() => onOpenFilteredInventory('Out of Stock')}
              className="bg-rose-500 hover:bg-rose-400 h-full transition-colors"
              style={{
                width: `${
                  totalHealthSegmentSum > 0
                    ? (metrics.healthDistribution.outOfStock / totalHealthSegmentSum) * 100
                    : 0
                }%`,
              }}
            />
            <button
              type="button"
              aria-label="Filter Excess Stock inventory"
              onClick={() => onOpenFilteredInventory('Excess Stock')}
              className="bg-cyan-500 hover:bg-cyan-400 h-full transition-colors"
              style={{
                width: `${
                  totalHealthSegmentSum > 0
                    ? (metrics.healthDistribution.excess / totalHealthSegmentSum) * 100
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Turnover Basis: {metrics.turnoverMethodologyNote}
            {hasDualLowExcess
              ? ` · Percentages use ${totalHealthSkus} unique active SKUs (dual Low+Excess SKUs carry both badges)`
              : ''}
          </div>
        </div>
      </div>

      {/* Interactive Inventory Alerts */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#222936] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-100">
              Interactive Inventory Alerts ({filteredAlerts.length}){catScopeSuffix}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Point-in-time alert snapshot. Select any alert to open its filtered ledger record and transaction history.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0E13] border border-[#222936] rounded-md self-start">
            {(
              [
                { key: 'ALL', label: `All (${alerts.length})` },
                { key: 'Out of Stock', label: `Out (${metrics.outOfStockCount})` },
                { key: 'Low Stock', label: `Low (${metrics.lowStockCount})` },
                {
                  key: 'Low — covered by inbound',
                  label: `Low — inbound (${metrics.lowCoveredByInboundCount})`,
                },
                { key: 'Excess Stock', label: `Excess (${metrics.excessStockCount})` },
              ] as { key: AlertTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setAlertTab(tab.key)}
                className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                  alertTab === tab.key
                    ? 'bg-[#1D2432] text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No inventory alerts in this filter.
          </div>
        ) : (
          <div className="divide-y divide-[#1E2532]">
            {filteredAlerts.map((alert) => {
              const rec = replenishmentMap.get(alert.product.id);
              const hasOrderRec = Boolean(rec && rec.recommendedOrderQty > 0);
              const badgeColor = (
                b: 'Out of Stock' | 'Low Stock' | 'Low — covered by inbound' | 'Excess Stock'
              ) =>
                b === 'Out of Stock'
                  ? 'text-rose-400'
                  : b === 'Low Stock'
                  ? 'text-amber-400'
                  : b === 'Low — covered by inbound'
                  ? 'text-sky-400'
                  : 'text-cyan-400';

              return (
                <div
                  key={alert.id}
                  onClick={() => onOpenFilteredInventory(alert.alertType, alert.product.id)}
                  className="p-4 hover:bg-[#161C27] cursor-pointer transition-colors"
                >
                  <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
                    <div className="space-y-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        {alert.badges.map((badge, idx) => (
                          <React.Fragment key={badge}>
                            {idx > 0 && <span className="text-slate-600">+</span>}
                            <span className={`font-semibold ${badgeColor(badge)}`}>{badge}</span>
                          </React.Fragment>
                        ))}
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-cyan-400">{alert.product.sku}</span>
                        <span className="font-semibold text-slate-100">{alert.product.name}</span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#0B0E13] border border-[#1E2532] rounded-md px-3 py-2 font-mono tabular-nums">
                        <div>
                          <div className="text-[10px] text-slate-500 font-sans">Current Qty</div>
                          <div className="text-slate-100">
                            {alert.product.quantityOnHand} on hand{' '}
                            <span className="text-slate-400">
                              ({alert.availableQuantity} avail / {alert.product.reservedQuantity} res)
                            </span>
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500 font-sans">
                            {(alert.badges.includes('Low Stock') ||
                              alert.badges.includes('Low — covered by inbound')) &&
                            alert.badges.includes('Excess Stock')
                              ? 'Reorder Point / Max Stock'
                              : alert.alertType === 'Excess Stock'
                              ? 'Max Stock Level'
                              : 'Reorder Point'}
                          </div>
                          <div className="text-slate-200">
                            {(alert.badges.includes('Low Stock') ||
                              alert.badges.includes('Low — covered by inbound')) &&
                            alert.badges.includes('Excess Stock')
                              ? `${alert.product.reorderPoint} ROP / ${alert.product.maxStockLevel} max`
                              : alert.alertType === 'Excess Stock'
                              ? `${alert.product.maxStockLevel} max`
                              : `${alert.product.reorderPoint} ROP (Min ${alert.product.minStockThreshold})`}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500 font-sans">On Order</div>
                          <div className="text-cyan-300">{alert.quantityOnOrder} unit(s)</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500 font-sans">Primary Supplier</div>
                          <div className="text-slate-200 font-sans truncate">
                            {alert.supplierName} ({alert.supplierLeadDays}d)
                          </div>
                        </div>
                      </div>

                      <div className="text-xs text-cyan-300">
                        <span className="text-slate-400">Recommended Next Action: </span>
                        {alert.recommendedAction}
                      </div>

                      {alert.recentMovements.length > 0 && (
                        <div className="text-[11px] text-slate-400 space-y-1">
                          <div className="text-slate-500 font-medium">Relevant Movement History:</div>
                          <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono">
                            {alert.recentMovements.map((m) => (
                              <span key={m.id}>
                                {formatDateCA(m.occurredAt, state.settings.dateFormat, state.settings.timezone)}{' '}
                                · {getMovementTypeLabel(m.type)} (
                                {m.quantityDelta > 0
                                  ? `+${m.quantityDelta}`
                                  : m.quantityDelta === 0
                                  ? m.type === 'STOCK_RESERVATION'
                                    ? `Res ${m.absoluteQuantity}`
                                    : m.absoluteQuantity
                                  : m.quantityDelta}
                                )
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div
                      className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenFilteredInventory(alert.alertType, alert.product.id)}
                        className="px-3 py-1.5 rounded text-xs font-medium border border-[#2D3648] bg-[#161B25] text-slate-200 hover:border-cyan-500/50 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Open in Ledger
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={!can('RECORD_MOVEMENT')}
                        onClick={() => onOpenRecordMovement(alert.product.id)}
                        className="px-2.5 py-1.5 rounded text-xs font-medium border border-[#2D3648] bg-[#161B25] text-slate-200 hover:border-cyan-500/50 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        Move
                      </button>
                      {alert.badges.includes('Excess Stock') ? (
                        alert.badges.includes('Low Stock') ||
                        alert.badges.includes('Low — covered by inbound') ? (
                          <button
                            type="button"
                            disabled
                            title="Bin already exceeds Max Stock due to reservations — resolve reservations first"
                            className="px-2.5 py-1.5 rounded text-xs font-medium border border-[#242B38] bg-[#0D1117] text-amber-300/90 cursor-not-allowed inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            Resolve reservations first
                          </button>
                        ) : null
                      ) : alert.badges.includes('Low — covered by inbound') ? (
                        <button
                          type="button"
                          disabled
                          title="Low — covered by inbound"
                          className="px-2.5 py-1.5 rounded text-xs font-medium border border-sky-500/30 bg-[#0D1117] text-sky-400 cursor-not-allowed inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          Low — covered by inbound
                        </button>
                      ) : hasOrderRec ? (
                        <button
                          type="button"
                          disabled={!can('CREATE_PO')}
                          onClick={() => handleQuickDraftPo(alert)}
                          className="px-2.5 py-1.5 rounded text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <ClipboardList className="w-3 h-3" />
                          Draft PO
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          title="Covered by inbound/committed stock"
                          className="px-2.5 py-1.5 rounded text-xs font-medium border border-[#242B38] bg-[#0D1117] text-slate-400 cursor-not-allowed inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          Covered by inbound/committed stock
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-[#12161E] border border-[#222936] rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-100">
                Consumption vs. Purchasing Trends ({dateRangeDays} Days){catScopeSuffix}
              </h2>
              <p className="text-xs text-slate-400">
                CAD value of repair job part consumption (COGS) compared against supplier stock receipts.
              </p>
            </div>
          </div>
          <ConsumptionPurchaseChart data={metrics.dailyMovementSeries} />
        </div>

        <div className="lg:col-span-5 bg-[#12161E] border border-[#222936] rounded-lg p-5">
          <div className="mb-3">
            <h2 className="text-sm font-display font-semibold text-slate-100">
              Capital Allocation by Part Category{catScopeSuffix}
            </h2>
            <p className="text-xs text-slate-400">
              Point-in-time physical on-hand valuation at recorded purchase cost (CAD).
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
              Recent Stock Movements{catScopeSuffix}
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
                          m.quantityDelta > 0
                            ? 'text-emerald-400'
                            : m.quantityDelta < 0
                            ? 'text-amber-400'
                            : 'text-cyan-400'
                        }`}
                      >
                        {m.quantityDelta > 0
                          ? `+${m.quantityDelta}`
                          : m.quantityDelta === 0
                          ? m.type === 'STOCK_RESERVATION'
                            ? `Res (${m.absoluteQuantity})`
                            : m.type === 'RESERVATION_RELEASE'
                            ? `Rel (${m.absoluteQuantity})`
                            : `Xfer (${m.absoluteQuantity})`
                          : m.quantityDelta}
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
                  {formatCad(metrics.slowMovingValueCad)} dormant 90+ days without consumption (point-in-time{catScopeSuffix})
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
