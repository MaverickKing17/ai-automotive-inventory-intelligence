import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  ArrowUpDown,
  Download,
  Edit3,
  PackagePlus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad, formatDateCA } from '../data/canadianConfig';
import { downloadTextFile, exportProductsToCsv } from '../services/csvUtils';
import { getAvailableQuantity, getProductStockStatuses } from '../services/inventoryEngine';
import { PartCategory, Product, StockHealthStatus } from '../types/inventory';

interface InventoryLedgerPageProps {
  presetFilter?: {
    statusFilter: StockHealthStatus | 'ALL';
    productId: string | null;
    nonce: number;
  } | null;
  onAddProduct: () => void;
  onEditProduct: (product: Product) => void;
  onRecordMovementFor: (productId: string) => void;
  onImportCsv: () => void;
}

const CATEGORIES: (PartCategory | 'ALL')[] = [
  'ALL',
  'Filters',
  'Brake Pads',
  'Brake Rotors',
  'Spark Plugs',
  'Engine Oil',
  'Batteries',
  'Belts',
  'Fluids',
  'Wipers',
  'Replacement Components',
];

const STATUS_FILTERS: (StockHealthStatus | 'ALL')[] = [
  'ALL',
  'Out of Stock',
  'Low Stock',
  'Low — covered by inbound',
  'Healthy',
  'Excess Stock',
  'Archived',
];

type SortKey = 'name' | 'sku' | 'onHand' | 'available' | 'value';

export const InventoryLedgerPage: React.FC<InventoryLedgerPageProps> = ({
  presetFilter,
  onAddProduct,
  onEditProduct,
  onRecordMovementFor,
  onImportCsv,
}) => {
  const { state, visibleProducts, can, archiveProduct, getOnOrderQty } = useInventoryStore();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<PartCategory | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<StockHealthStatus | 'ALL'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Product | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const archivingRef = useRef(false);

  useEffect(() => {
    if (!presetFilter) return;
    setStatusFilter(presetFilter.statusFilter);
    setCategoryFilter('ALL');
    setSearch('');
    setSelectedProductId(presetFilter.productId ?? null);
  }, [presetFilter?.nonce]);

  const supplierMap = useMemo(
    () => new Map(state.suppliers.map((s) => [s.id, s])),
    [state.suppliers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleProducts
      .filter((p) => {
        const statuses = getProductStockStatuses(p, state.purchaseOrders);
        if (statusFilter === 'ALL' && statuses.includes('Archived')) return false;
        if (statusFilter !== 'ALL' && !statuses.includes(statusFilter)) return false;
        if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.manufacturerPartNumber.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.compatibleVehicles.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
        else if (sortKey === 'sku') cmp = a.sku.localeCompare(b.sku);
        else if (sortKey === 'onHand') cmp = a.quantityOnHand - b.quantityOnHand;
        else if (sortKey === 'available') cmp = getAvailableQuantity(a) - getAvailableQuantity(b);
        else if (sortKey === 'value')
          cmp = a.quantityOnHand * a.purchaseCostCad - b.quantityOnHand * b.purchaseCostCad;
        return sortAsc ? cmp : -cmp;
      });
  }, [visibleProducts, state.purchaseOrders, search, categoryFilter, statusFilter, sortKey, sortAsc]);

  const selectedProduct = useMemo(
    () => visibleProducts.find((p) => p.id === selectedProductId) ?? null,
    [visibleProducts, selectedProductId]
  );

  const selectedMovements = useMemo(() => {
    if (!selectedProduct) return [];
    return state.movements
      .filter((m) => m.productId === selectedProduct.id)
      .slice()
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
      .slice(0, 8);
  }, [selectedProduct, state.movements]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const handleExportCsv = () => {
    const csv = exportProductsToCsv(filtered, state.suppliers);
    downloadTextFile(
      `bayledger_inventory_${new Date().toISOString().slice(0, 10)}.csv`,
      csv
    );
  };

  const handleArchiveClick = (p: Product) => {
    setArchiveError(null);
    if (p.status === 'Archived') {
      if (archivingRef.current) return;
      archivingRef.current = true;
      setIsArchiving(true);
      try {
        const res = archiveProduct(p.id, 'Active');
        if (!res.ok) {
          setFeedback({ type: 'err', text: res.error });
        } else {
          setFeedback({ type: 'ok', text: `${p.sku} restored to Active.` });
        }
      } finally {
        archivingRef.current = false;
        setIsArchiving(false);
      }
      return;
    }
    archivingRef.current = false;
    setIsArchiving(false);
    setArchiveTarget(p);
  };

  const confirmArchive = () => {
    if (!archiveTarget || archivingRef.current) return;
    archivingRef.current = true;
    setIsArchiving(true);
    try {
      const target = archiveTarget;
      const res = archiveProduct(target.id, 'Archived');
      if (!res.ok) {
        setArchiveError(res.error);
        setFeedback({ type: 'err', text: res.error });
        return;
      }
      setArchiveError(null);
      setArchiveTarget(null);
      setFeedback({ type: 'ok', text: `${target.sku} archived.` });
    } finally {
      archivingRef.current = false;
      setIsArchiving(false);
    }
  };

  const statusTone = (status: StockHealthStatus) => {
    switch (status) {
      case 'Out of Stock':
        return 'text-rose-400';
      case 'Low Stock':
        return 'text-amber-400';
      case 'Low — covered by inbound':
        return 'text-sky-400';
      case 'Excess Stock':
        return 'text-cyan-400';
      case 'Archived':
        return 'text-slate-500';
      default:
        return 'text-emerald-400';
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Physical Inventory Ledger
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Authoritative SKU catalogue tracking On Hand, Reserved, Available, and On Order quantities in CAD.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-md text-xs font-medium border border-[#2D3648] bg-[#141923] text-slate-200 hover:border-cyan-500/50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onImportCsv}
            disabled={!can('IMPORT_CSV')}
            className="px-3 py-2 rounded-md text-xs font-medium border border-[#2D3648] bg-[#141923] text-slate-200 hover:border-cyan-500/50 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={onAddProduct}
            disabled={!can('EDIT_PRODUCT')}
            className="px-3.5 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <PackagePlus className="w-3.5 h-3.5" />
            Add Product
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-md border text-xs flex items-center justify-between ${
            feedback.type === 'err'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-[#161C27] border-cyan-500/30 text-cyan-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search and Filter Controls */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU, part name, manufacturer number, brand, or vehicle..."
            className="w-full bg-[#0B0E13] border border-[#283142] rounded-md pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>

        <div className="flex flex-wrap sm:flex-nowrap gap-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as PartCategory | 'ALL')}
            aria-label="Filter by category"
            className="bg-[#0B0E13] border border-[#283142] rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StockHealthStatus | 'ALL')}
            aria-label="Filter by stock status"
            className="bg-[#0B0E13] border border-[#283142] rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          >
            {STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {s === 'ALL' ? 'All Active Statuses' : s}
              </option>
            ))}
          </select>

          {statusFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('ALL');
                setSelectedProductId(null);
              }}
              className="px-3 py-2 rounded-md text-xs font-medium border border-[#2D3648] bg-[#161B25] text-cyan-300 hover:border-cyan-500/50 whitespace-nowrap"
            >
              Clear Filter ({filtered.length})
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Inventory Data Table */}
        <div
          className={`${
            selectedProduct ? 'xl:col-span-8' : 'xl:col-span-12'
          } bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#171C26] border-b border-[#222936] text-[11px] font-medium text-slate-400">
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('sku')}
                      className="inline-flex items-center gap-1 hover:text-slate-100"
                    >
                      SKU / Part
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">Category / Bin</th>
                  <th className="py-3 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('onHand')}
                      className="inline-flex items-center gap-1 hover:text-slate-100"
                    >
                      On Hand
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right">Reserved</th>
                  <th className="py-3 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('available')}
                      className="inline-flex items-center gap-1 hover:text-slate-100"
                    >
                      Available
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right">On Order</th>
                  <th className="py-3 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('value')}
                      className="inline-flex items-center gap-1 hover:text-slate-100"
                    >
                      Cost (CAD)
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">Stock State</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2532] text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 px-4 text-center text-slate-400">
                      <p className="text-sm text-slate-300 font-medium">No matching automotive parts</p>
                      <p className="text-xs text-slate-500 mt-1">
                        Adjust your search or filters, or add a new SKU to the ledger.
                      </p>
                      <button
                        type="button"
                        onClick={onAddProduct}
                        className="mt-4 px-3.5 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                      >
                        Add First Part
                      </button>
                    </td>
                  </tr>
                ) : (
                  filtered.map((p) => {
                    const available = getAvailableQuantity(p);
                    const onOrder = getOnOrderQty(p.id);
                    const statuses = getProductStockStatuses(p, state.purchaseOrders);
                    const isSelected = selectedProduct?.id === p.id;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => setSelectedProductId(p.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-cyan-500/10' : 'hover:bg-[#171C26]'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-mono text-[11px] text-cyan-400">{p.sku}</div>
                          <div className="font-medium text-slate-100 mt-0.5 line-clamp-1">
                            {p.name}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {p.brand} · MPN {p.manufacturerPartNumber}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-300">
                          <div>{p.category}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[150px]">
                            {p.storageLocation}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-100">
                          {p.quantityOnHand}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400">
                          {p.reservedQuantity}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-100">
                          {available}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-cyan-300">
                          {onOrder}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200">
                          {formatCad(p.purchaseCostCad)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {statuses.map((st, idx) => (
                              <React.Fragment key={st}>
                                {idx > 0 && <span className="text-slate-600">+</span>}
                                <span className={`font-medium ${statusTone(st)}`}>{st}</span>
                              </React.Fragment>
                            ))}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500">
                            ROP {p.reorderPoint} · Min {p.minStockThreshold}
                            {statuses.includes('Excess Stock') ? ` · Max ${p.maxStockLevel}` : ''}
                          </div>
                        </td>
                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onRecordMovementFor(p.id)}
                              disabled={!can('RECORD_MOVEMENT') || p.status === 'Archived'}
                              title="Record Stock Movement"
                              className="p-1.5 rounded border border-[#2A3344] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditProduct(p)}
                              disabled={!can('EDIT_PRODUCT')}
                              title="Edit SKU"
                              className="p-1.5 rounded border border-[#2A3344] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleArchiveClick(p)}
                              disabled={!can('ARCHIVE_PRODUCT')}
                              title={p.status === 'Archived' ? 'Restore SKU' : 'Archive SKU'}
                              className="p-1.5 rounded border border-[#2A3344] text-slate-400 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-40"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Product Detail Inspector Panel */}
        {selectedProduct && (
          <div className="xl:col-span-4 bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#222936] pb-3">
              <div>
                <div className="text-xs font-mono text-cyan-400">
                  {selectedProduct.sku} · {selectedProduct.brand}
                </div>
                <h2 className="text-base font-display font-semibold text-slate-100 mt-0.5">
                  {selectedProduct.name}
                </h2>
                <div className="text-[11px] text-slate-400 mt-1">
                  MPN {selectedProduct.manufacturerPartNumber}
                  {selectedProduct.isDemoData && ' · DEMO DATA'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProductId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-100"
                aria-label="Close detail view"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-[#0D1117] border border-[#222936] rounded-md p-3">
              <div>
                <div className="text-slate-400">On Hand</div>
                <div className="font-mono tabular-nums text-base font-semibold text-slate-100">
                  {selectedProduct.quantityOnHand} {selectedProduct.unitOfMeasure}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Available</div>
                <div className="font-mono tabular-nums text-base font-semibold text-cyan-400">
                  {getAvailableQuantity(selectedProduct)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Reserved</div>
                <div className="font-mono tabular-nums text-slate-200">
                  {selectedProduct.reservedQuantity}
                </div>
              </div>
              <div>
                <div className="text-slate-400">On Order</div>
                <div className="font-mono tabular-nums text-cyan-300">
                  {getOnOrderQty(selectedProduct.id)}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Compatible Vehicles</span>
                <span className="text-slate-200 text-right">{selectedProduct.compatibleVehicles}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Measurement</span>
                <span className="text-slate-200 font-mono">
                  {selectedProduct.unitOfMeasure}
                  {state.settings.measurementSystem === 'metric' && selectedProduct.metricEquivalent
                    ? ` (${selectedProduct.metricEquivalent})`
                    : state.settings.measurementSystem === 'imperial' &&
                      selectedProduct.imperialEquivalent
                    ? ` (${selectedProduct.imperialEquivalent})`
                    : ''}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Thresholds (Min / ROP / Safety / Max)</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {selectedProduct.minStockThreshold} / {selectedProduct.reorderPoint} /{' '}
                  {selectedProduct.safetyStockLevel} / {selectedProduct.maxStockLevel}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Supplier</span>
                <span className="text-slate-200 text-right">
                  {supplierMap.get(selectedProduct.supplierId)?.name ?? '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Purchase Cost / Selling Price</span>
                <span className="font-mono tabular-nums text-slate-100">
                  {formatCad(selectedProduct.purchaseCostCad)} /{' '}
                  {formatCad(selectedProduct.sellingPriceCad)}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Inventory Value (On Hand)</span>
                <span className="font-mono tabular-nums text-cyan-300 font-semibold">
                  {formatCad(selectedProduct.quantityOnHand * selectedProduct.purchaseCostCad)} CAD
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Storage Location</span>
                <span className="text-slate-200">{selectedProduct.storageLocation}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Created / Updated</span>
                <span className="font-mono text-slate-400">
                  {formatDateCA(selectedProduct.createdAt, state.settings.dateFormat, state.settings.timezone)} ·{' '}
                  {formatDateCA(selectedProduct.updatedAt, state.settings.dateFormat, state.settings.timezone)}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-[#222936]">
              <div className="text-xs font-semibold text-slate-300 mb-2">
                Recent SKU Transactions
              </div>
              {selectedMovements.length === 0 ? (
                <p className="text-xs text-slate-500">No recorded transactions for this SKU.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {selectedMovements.map((m) => (
                    <div
                      key={m.id}
                      className="text-[11px] bg-[#0D1117] border border-[#1E2532] rounded p-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-200 truncate">{m.reason}</div>
                        <div className="text-slate-500 font-mono">
                          {formatDateCA(
                            m.occurredAt,
                            state.settings.dateFormat,
                            state.settings.timezone
                          )}{' '}
                          · {m.referenceCode ?? m.type}
                        </div>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold shrink-0 ${
                          m.quantityDelta > 0
                            ? 'text-emerald-400'
                            : m.quantityDelta < 0
                            ? 'text-amber-400'
                            : 'text-cyan-400'
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {archiveTarget && (() => {
        const targetOnOrder = getOnOrderQty(archiveTarget.id);
        const hasOpenCommitments = archiveTarget.reservedQuantity > 0 || targetOnOrder > 0;
        return (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-md p-6 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h2 className="text-base font-display font-semibold text-slate-100">
                    Archive Part · {archiveTarget.sku}
                  </h2>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Are you sure you want to archive <strong className="text-slate-100">{archiveTarget.sku}</strong> ({archiveTarget.name})? Archived SKUs are hidden from active ledger counts, replenishment, and new stock movements.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 bg-[#0D1117] border border-[#222936] rounded-md p-3 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-slate-400">On Hand</div>
                  <div className="text-slate-100 font-semibold mt-0.5">
                    {archiveTarget.quantityOnHand}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-400">Reserved</div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      archiveTarget.reservedQuantity > 0 ? 'text-amber-400' : 'text-slate-200'
                    }`}
                  >
                    {archiveTarget.reservedQuantity}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-400">On Order</div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      targetOnOrder > 0 ? 'text-amber-400' : 'text-cyan-300'
                    }`}
                  >
                    {targetOnOrder}
                  </div>
                </div>
              </div>

              {hasOpenCommitments && (
                <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                  <div className="font-semibold text-amber-300">
                    Warning: Active Stock Commitments Detected
                  </div>
                  {archiveTarget.reservedQuantity > 0 && (
                    <p>
                      {archiveTarget.reservedQuantity} unit(s) are currently reserved for repair work orders. Release or consume reserved units before archiving.
                    </p>
                  )}
                  {targetOnOrder > 0 && (
                    <p>
                      {targetOnOrder} unit(s) are currently on order on open purchase orders.
                    </p>
                  )}
                </div>
              )}

              {archiveError && (
                <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {archiveError}
                </div>
              )}

              <div className="pt-3 border-t border-[#222936] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setArchiveError(null);
                    setArchiveTarget(null);
                  }}
                  className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 border border-[#2D3648] hover:bg-[#1A202C]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmArchive}
                  disabled={isArchiving}
                  className="px-4 py-2 rounded-md text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isArchiving ? 'Archiving...' : 'Confirm Archive'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
