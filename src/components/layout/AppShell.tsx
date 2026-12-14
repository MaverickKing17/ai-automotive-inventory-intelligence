import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  LayoutDashboard,
  Menu,
  PackagePlus,
  Plus,
  RefreshCw,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { useInventoryStore } from '../../context/InventoryStore';
import { NavSection } from '../../types/inventory';
import { SiteFooter } from './SiteFooter';

interface AppShellProps {
  activeNav: NavSection;
  onNavigate: (nav: NavSection) => void;
  onOpenAddProduct: () => void;
  onOpenRecordMovement: () => void;
  onOpenImportCsv: () => void;
  onOpenCreatePo: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'movements', label: 'Stock Movements', icon: ArrowLeftRight },
  { id: 'intelligence', label: 'Intelligence', icon: AlertTriangle },
  { id: 'forecasting', label: 'Forecasting', icon: TrendingUp },
  { id: 'replenishment', label: 'Replenishment', icon: SlidersHorizontal },
  { id: 'purchase_orders', label: 'Purchase Orders', icon: ShoppingCart },
  { id: 'suppliers', label: 'Suppliers', icon: Building2 },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeNav,
  onNavigate,
  onOpenAddProduct,
  onOpenRecordMovement,
  onOpenImportCsv,
  onOpenCreatePo,
  children,
}) => {
  const {
    state,
    activeUser,
    setActiveLocation,
    can,
    storageError,
    crossTabConflict,
    retryStorageSave,
    reloadFromStorage,
  } = useInventoryStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeNav)?.label ?? 'Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#10141C] border-r border-[#222936]">
      <div className="px-5 py-5 border-b border-[#222936]">
        <div className="text-lg font-display font-bold tracking-tight text-slate-100 whitespace-nowrap">
          BayLedger
        </div>
        <p className="mt-1 text-xs text-slate-400 leading-snug">
          Know Your Parts. Anticipate Demand. Control Inventory.
        </p>
      </div>

      <div className="px-4 py-3 border-b border-[#222936] space-y-2">
        <label className="block text-[11px] font-medium text-slate-400" htmlFor="shop-loc-select">
          Shop Location Scope
        </label>
        <select
          id="shop-loc-select"
          value={state.activeLocationId}
          onChange={(e) => setActiveLocation(e.target.value)}
          className="w-full bg-[#161B25] border border-[#283142] rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
        >
          <option value="ALL">All Locations ({state.locations.length})</option>
          {state.locations.map((loc) => (
            <option key={loc.id} value={loc.id}>
              {loc.code} · {loc.city}
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 text-left ${
                active
                  ? 'bg-cyan-500/12 text-cyan-300'
                  : 'text-slate-300 hover:bg-[#171D28] hover:text-slate-100'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#222936] space-y-2.5">
        <div className="text-xs text-slate-300 font-medium truncate">
          {state.settings.shopName}
        </div>
        <div className="text-[11px] text-slate-400 leading-relaxed">
          <span>{state.settings.city}, {state.settings.province}</span>
          <span aria-hidden="true"> · </span>
          <span className="font-mono">{state.settings.currency}</span>
          <span aria-hidden="true"> · </span>
          <span>{state.settings.taxConfig.province} Tax</span>
        </div>
        <div className="pt-1 border-t border-[#1D2330] text-[11px] text-slate-400 flex items-center justify-between gap-2">
          <span className="truncate">{activeUser.name}</span>
          <span className="text-cyan-400/90 shrink-0">{activeUser.role}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B0E13] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 p-2 text-slate-400 hover:text-slate-100"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, max 2 primary CTA buttons on right */}
        <header className="sticky top-0 z-30 bg-[#0B0E13]/95 backdrop-blur-sm border-b border-[#222936] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-md text-slate-300 hover:bg-[#171D28]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                {state.settings.shopName}
              </span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-slate-100 truncate">
                {currentNavLabel}
              </span>
              {state.settings.isDemoDataset && (
                <>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs font-mono text-amber-400 whitespace-nowrap shrink-0">
                    DEMO DATA
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenRecordMovement}
              disabled={!can('RECORD_MOVEMENT')}
              className="px-3.5 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Record Movement
            </button>
            <button
              type="button"
              onClick={onOpenCreatePo}
              disabled={!can('CREATE_PO')}
              className="hidden sm:inline-flex px-3.5 py-2 rounded-md text-xs font-medium border border-[#2D3648] bg-[#141923] text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Create Purchase Order
            </button>
          </div>
        </header>

        {/* Secondary Workspace Action Strip for quick access to all 4 prominent actions */}
        <div className="bg-[#0F131B] border-b border-[#1E2532] px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-400">
            <span>Prototype Ledger (Local Storage)</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {state.settings.measurementSystem === 'metric' ? 'Metric (L / mm)' : 'Imperial (qt / in)'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{state.settings.taxConfig.label}</span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onOpenAddProduct}
              disabled={!can('EDIT_PRODUCT')}
              className="inline-flex items-center gap-1.5 text-cyan-400 hover:text-cyan-300 disabled:opacity-40 font-medium whitespace-nowrap shrink-0"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              Add Product
            </button>
            <button
              type="button"
              onClick={onOpenImportCsv}
              disabled={!can('IMPORT_CSV')}
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-cyan-300 disabled:opacity-40 font-medium whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Inventory
            </button>
            <button
              type="button"
              onClick={onOpenCreatePo}
              disabled={!can('CREATE_PO')}
              className="sm:hidden inline-flex items-center gap-1.5 text-slate-300 hover:text-cyan-300 disabled:opacity-40 font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Create PO
            </button>
          </div>
        </div>

        {(storageError || crossTabConflict) && (
          <div className="px-4 sm:px-6 pt-3 space-y-2 max-w-[1440px] w-full mx-auto">
            {crossTabConflict && (
              <div
                role="alert"
                className="px-4 py-3 rounded-md bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Another browser tab updated BayLedger inventory data. Saves are paused to prevent silently overwriting changes in the other tab.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => reloadFromStorage()}
                  className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-semibold hover:bg-amber-400 inline-flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reload Latest Data
                </button>
              </div>
            )}

            {storageError && (
              <div
                role="alert"
                className="px-4 py-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{storageError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => retryStorageSave()}
                  className="px-3 py-1.5 rounded border border-rose-400/50 bg-rose-500/20 text-rose-100 font-semibold hover:bg-rose-500/30 inline-flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Save
                </button>
              </div>
            )}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
        <SiteFooter onNavigate={onNavigate} />
      </div>
    </div>
  );
};
