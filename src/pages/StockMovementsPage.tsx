import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Download, Search } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad, formatDateCA } from '../data/canadianConfig';
import { downloadTextFile } from '../services/csvUtils';
import { getMovementTypeLabel } from '../services/inventoryEngine';
import { StockMovementType } from '../types/inventory';

interface StockMovementsPageProps {
  onOpenRecordMovement: () => void;
}

const TYPE_FILTERS: (StockMovementType | 'ALL')[] = [
  'ALL',
  'PURCHASE_RECEIVED',
  'REPAIR_CONSUMED',
  'STOCK_RESERVATION',
  'RESERVATION_RELEASE',
  'SUPPLIER_RETURN',
  'CUSTOMER_RETURN',
  'INVENTORY_TRANSFER',
  'STOCK_ADJUSTMENT',
  'DAMAGED_WRITEOFF',
];

export const StockMovementsPage: React.FC<StockMovementsPageProps> = ({
  onOpenRecordMovement,
}) => {
  const { state, can } = useInventoryStore();
  const [tab, setTab] = useState<'ledger' | 'audit'>('ledger');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<StockMovementType | 'ALL'>('ALL');

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.movements
      .filter((m) => {
        if (state.activeLocationId !== 'ALL' && m.locationId !== state.activeLocationId) {
          return false;
        }
        if (typeFilter !== 'ALL' && m.type !== typeFilter) return false;
        if (!q) return true;
        return (
          m.sku.toLowerCase().includes(q) ||
          m.productName.toLowerCase().includes(q) ||
          m.reason.toLowerCase().includes(q) ||
          m.userName.toLowerCase().includes(q) ||
          (m.referenceCode ?? '').toLowerCase().includes(q)
        );
      })
      .slice()
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  }, [state.movements, state.activeLocationId, typeFilter, search]);

  const sortedAuditLogs = useMemo(
    () =>
      state.auditLogs
        .slice()
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    [state.auditLogs]
  );

  const handleExportMovements = () => {
    const headers = [
      'Timestamp',
      'SKU',
      'Product',
      'Type',
      'Delta',
      'PreviousOnHand',
      'NewOnHand',
      'UnitCostCAD',
      'ValueImpactCAD',
      'Reference',
      'User',
      'Reason',
    ];
    const rows = filteredMovements.map((m) =>
      [
        m.occurredAt,
        m.sku,
        `"${m.productName.replace(/"/g, '""')}"`,
        getMovementTypeLabel(m.type),
        m.quantityDelta,
        m.previousOnHand,
        m.newOnHand,
        m.unitCostCad.toFixed(2),
        (Math.round(m.quantityDelta * m.unitCostCad * 100) / 100).toFixed(2),
        m.referenceCode ?? '',
        m.userName,
        `"${m.reason.replace(/"/g, '""')}"`,
      ].join(',')
    );
    downloadTextFile(
      `bayledger_movements_${new Date().toISOString().slice(0, 10)}.csv`,
      [headers.join(','), ...rows].join('\n')
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Stock Movements & Audit Ledger
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Append-only local transaction trail recording every physical receipt, repair consumption, return, bin change, and adjustment.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportMovements}
            className="px-3 py-2 rounded-md text-xs font-medium border border-[#2D3648] bg-[#141923] text-slate-200 hover:border-cyan-500/50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Ledger CSV
          </button>
          <button
            type="button"
            onClick={onOpenRecordMovement}
            disabled={!can('RECORD_MOVEMENT')}
            className="px-3.5 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Record Movement
          </button>
        </div>
      </div>

      {/* Mode Switch + Filters */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-[#12161E] border border-[#222936] rounded-lg p-3.5">
        <div className="flex items-center gap-1 p-1 bg-[#0B0E13] rounded-md border border-[#222936] self-start">
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'ledger' ? 'bg-[#1D2432] text-cyan-300' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Stock Transactions ({filteredMovements.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'audit' ? 'bg-[#1D2432] text-cyan-300' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            System Audit Log ({state.auditLogs.length})
          </button>
        </div>

        {tab === 'ledger' && (
          <div className="flex flex-col sm:flex-row gap-2.5 flex-1 lg:max-w-xl">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search SKU, repair order, PO #, user, or notes..."
                className="w-full bg-[#0B0E13] border border-[#283142] rounded-md pl-9 pr-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as StockMovementType | 'ALL')}
              aria-label="Filter by transaction type"
              className="bg-[#0B0E13] border border-[#283142] rounded-md px-3 py-2 text-xs text-slate-200"
            >
              {TYPE_FILTERS.map((t) => (
                <option key={t} value={t}>
                  {t === 'ALL' ? 'All Transaction Types' : getMovementTypeLabel(t)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {tab === 'ledger' ? (
        <div className="bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#171C26] border-b border-[#222936] text-[11px] font-medium text-slate-400">
                  <th className="py-3 px-4">Date & Time</th>
                  <th className="py-3 px-3">Product / SKU</th>
                  <th className="py-3 px-3">Transaction Type</th>
                  <th className="py-3 px-3 text-right">Qty Delta</th>
                  <th className="py-3 px-3 text-right">Balance (Prev → New)</th>
                  <th className="py-3 px-3 text-right">Value Impact</th>
                  <th className="py-3 px-3">Reference</th>
                  <th className="py-3 px-3">User</th>
                  <th className="py-3 px-4">Reason / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2532] text-xs">
                {filteredMovements.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 px-4 text-center text-slate-400">
                      No stock movements match the active filter.
                    </td>
                  </tr>
                ) : (
                  filteredMovements.map((m) => {
                    const valueImpact = Math.round(m.quantityDelta * m.unitCostCad * 100) / 100;
                    return (
                      <tr key={m.id} className="hover:bg-[#171C26] transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {formatDateCA(
                            m.occurredAt,
                            state.settings.dateFormat,
                            state.settings.timezone,
                            true
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-mono text-[11px] text-cyan-400">{m.sku}</div>
                          <div className="text-slate-200 line-clamp-1 max-w-[220px]">
                            {m.productName}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-300 whitespace-nowrap">
                          {getMovementTypeLabel(m.type)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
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
                              ? `Reserve (${m.absoluteQuantity})`
                              : m.type === 'RESERVATION_RELEASE'
                              ? `Release (${m.absoluteQuantity})`
                              : `Bin (${m.absoluteQuantity})`
                            : m.quantityDelta}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          <div>
                            {m.previousOnHand} → <strong className="text-slate-100">{m.newOnHand}</strong>
                          </div>
                          {m.previousReserved !== undefined &&
                            m.newReserved !== undefined &&
                            m.previousReserved !== m.newReserved && (
                              <div className="text-[10px] text-amber-300/90">
                                Res {m.previousReserved} → {m.newReserved}
                              </div>
                            )}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            valueImpact > 0
                              ? 'text-emerald-400'
                              : valueImpact < 0
                              ? 'text-amber-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {valueImpact > 0
                            ? `+${formatCad(valueImpact)}`
                            : valueImpact < 0
                            ? `-${formatCad(Math.abs(valueImpact))}`
                            : formatCad(0)}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                          {m.referenceCode || '—'}
                        </td>
                        <td className="py-3 px-3 text-slate-300 whitespace-nowrap">{m.userName}</td>
                        <td className="py-3 px-4 text-slate-400 max-w-[260px]">{m.reason}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-[#12161E] border border-[#222936] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#171C26] border-b border-[#222936] text-[11px] font-medium text-slate-400">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-3">User / Role</th>
                  <th className="py-3 px-3">Action</th>
                  <th className="py-3 px-3">Entity</th>
                  <th className="py-3 px-4">Audit Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2532] text-xs">
                {sortedAuditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#171C26]">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {formatDateCA(
                        log.timestamp,
                        state.settings.dateFormat,
                        state.settings.timezone,
                        true
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-200 whitespace-nowrap">
                      {log.userName} <span className="text-slate-500">· {log.userRole}</span>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-cyan-400 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-3 text-slate-400 whitespace-nowrap">{log.entityType}</td>
                    <td className="py-3 px-4 text-slate-300">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
