import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RotateCcw, Shield, UserCheck } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import {
  CANADIAN_POSTAL_REGEX,
  CANADIAN_TIMEZONES,
  formatCanadianPostalCode,
  PROVINCIAL_TAX_PRESETS,
  ROLE_PERMISSIONS,
} from '../data/canadianConfig';
import { CanadianProvince, MeasurementSystem } from '../types/inventory';

const PROVINCES = Object.keys(PROVINCIAL_TAX_PRESETS) as CanadianProvince[];

export const SettingsPage: React.FC = () => {
  const { state, activeUser, can, setActiveUser, updateSettings, addLocation, resetDemoData } =
    useInventoryStore();

  const [shopForm, setShopForm] = useState({
    shopName: state.settings.shopName,
    legalName: state.settings.legalName,
    address: state.settings.address,
    city: state.settings.city,
    province: state.settings.province,
    postalCode: state.settings.postalCode,
    phone: state.settings.phone,
    measurementSystem: state.settings.measurementSystem,
    timezone: state.settings.timezone,
    dateFormat: state.settings.dateFormat,
    taxConfig: state.settings.taxConfig,
  });

  const [newLoc, setNewLoc] = useState({
    name: '',
    code: '',
    address: '',
    city: 'Toronto',
    province: state.settings.province,
    postalCode: '',
  });

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [isSavingShop, setIsSavingShop] = useState(false);
  const [isAddingLocation, setIsAddingLocation] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const savingShopRef = useRef(false);
  const addingLocRef = useRef(false);
  const resettingRef = useRef(false);

  useEffect(() => {
    setShopForm({
      shopName: state.settings.shopName,
      legalName: state.settings.legalName,
      address: state.settings.address,
      city: state.settings.city,
      province: state.settings.province,
      postalCode: state.settings.postalCode,
      phone: state.settings.phone,
      measurementSystem: state.settings.measurementSystem,
      timezone: state.settings.timezone,
      dateFormat: state.settings.dateFormat,
      taxConfig: state.settings.taxConfig,
    });
  }, [state.settings]);

  const handleProvinceChange = (prov: CanadianProvince) => {
    setShopForm({
      ...shopForm,
      province: prov,
      taxConfig: PROVINCIAL_TAX_PRESETS[prov],
    });
  };

  const handleSaveShop = (e: React.FormEvent) => {
    e.preventDefault();
    if (savingShopRef.current) return;
    savingShopRef.current = true;
    setIsSavingShop(true);
    try {
      const formattedPostal = formatCanadianPostalCode(shopForm.postalCode);
      if (!CANADIAN_POSTAL_REGEX.test(formattedPostal)) {
        setFeedback({
          type: 'err',
          text: 'Please enter a valid Canadian postal code (e.g., M3J 2K8).',
        });
        return;
      }

      const res = updateSettings({
        ...shopForm,
        postalCode: formattedPostal,
      });
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error });
        return;
      }
      setFeedback({ type: 'ok', text: 'Canadian shop profile & provincial tax settings saved.' });
    } finally {
      savingShopRef.current = false;
      setIsSavingShop(false);
    }
  };

  const handleAddLocation = (e: React.FormEvent) => {
    e.preventDefault();
    if (addingLocRef.current) return;
    addingLocRef.current = true;
    setIsAddingLocation(true);
    try {
      const res = addLocation({
        ...newLoc,
        postalCode: formatCanadianPostalCode(newLoc.postalCode),
        isPrimary: false,
      });
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error });
        return;
      }
      setNewLoc({
        name: '',
        code: '',
        address: '',
        city: 'Toronto',
        province: state.settings.province,
        postalCode: '',
      });
      setFeedback({ type: 'ok', text: 'Added new shop bay/warehouse location.' });
    } finally {
      addingLocRef.current = false;
      setIsAddingLocation(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Shop Settings, Taxes & Access Control
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Configure Canadian provincial taxes (GST/HST/PST/QST), measurement units, shop locations (single-location SKU assignment in Phase 1), and role permissions.
          </p>
        </div>

        <div className="flex flex-col items-start md:items-end gap-1 self-start md:self-auto">
          <button
            type="button"
            disabled={!can('EDIT_SETTINGS')}
            onClick={() => {
              if (!can('EDIT_SETTINGS')) {
                setFeedback({
                  type: 'err',
                  text: `Role "${activeUser.role}" does not have permission (EDIT_SETTINGS) to reset demo data.`,
                });
                return;
              }
              setResetConfirmOpen(true);
            }}
            className="px-3.5 py-2 rounded-md text-xs font-medium border border-[#2D3648] bg-[#141923] text-slate-200 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Demo Data
          </button>
          {!can('EDIT_SETTINGS') && (
            <span className="text-[11px] text-amber-400/90">
              Requires EDIT_SETTINGS permission (Owner role).
            </span>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs ${
            feedback.type === 'err'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Prototype & Auth Architecture Disclosure */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#222936] pb-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-display font-semibold text-slate-100">
              Role-Based Access Control (Prototype Session Switcher)
            </h2>
          </div>
          <span className="text-xs font-mono text-amber-400">
            LOCAL PROTOTYPE · NO EXTERNAL AUTH CONNECTED
          </span>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Switch active shop personnel roles below to test real permission enforcement across Inventory Editing, Purchase Order Approvals, Stock Adjustments, and Settings. Shop records are isolated by <span className="font-mono text-slate-300">{state.settings.shopId}</span>.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {state.users.map((u) => {
            const active = u.id === activeUser.id;
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => setActiveUser(u.id)}
                className={`p-3.5 rounded-md border text-left transition-colors ${
                  active
                    ? 'bg-cyan-500/10 border-cyan-500/60'
                    : 'bg-[#0D1117] border-[#222936] hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">{u.name}</span>
                  {active && <UserCheck className="w-3.5 h-3.5 text-cyan-400" />}
                </div>
                <div className="text-[11px] font-mono text-cyan-400 mt-1">{u.role}</div>
                <div className="text-[11px] text-slate-500 mt-1 truncate">{u.email}</div>
              </button>
            );
          })}
        </div>

        <div className="text-xs text-slate-400 pt-1">
          Active Role Permissions ({activeUser.role}):{' '}
          <span className="font-mono text-slate-300">
            {ROLE_PERMISSIONS[activeUser.role].join(' · ')}
          </span>
        </div>
      </div>

      {/* Shop Profile & Canadian Tax Configuration */}
      <form
        noValidate
        onSubmit={handleSaveShop}
        className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-5"
      >
        <div className="border-b border-[#222936] pb-3">
          <h2 className="text-base font-display font-semibold text-slate-100">
            Canadian Business Profile & Provincial Tax
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Tax rates apply dynamically to purchase orders and valuation reports—never hardcoded to one province.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Shop Operating Name</label>
            <input
              type="text"
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.shopName}
              onChange={(e) => setShopForm({ ...shopForm, shopName: e.target.value })}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Legal Entity Name</label>
            <input
              type="text"
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.legalName}
              onChange={(e) => setShopForm({ ...shopForm, legalName: e.target.value })}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Business Phone</label>
            <input
              type="text"
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.phone}
              onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Street Address</label>
            <input
              type="text"
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.address}
              onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">City</label>
            <input
              type="text"
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.city}
              onChange={(e) => setShopForm({ ...shopForm, city: e.target.value })}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Postal Code (Canadian)</label>
            <input
              type="text"
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.postalCode}
              onChange={(e) => setShopForm({ ...shopForm, postalCode: e.target.value })}
              placeholder="M3J 2K8"
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 font-mono text-slate-100 disabled:opacity-50"
            />
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Province / Territory & Tax Rule</label>
            <select
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.province}
              onChange={(e) => handleProvinceChange(e.target.value as CanadianProvince)}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            >
              {PROVINCES.map((p) => (
                <option key={p} value={p}>
                  {PROVINCIAL_TAX_PRESETS[p].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Measurement System</label>
            <select
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.measurementSystem}
              onChange={(e) =>
                setShopForm({ ...shopForm, measurementSystem: e.target.value as MeasurementSystem })
              }
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            >
              <option value="metric">Metric Primary (Litres, mm)</option>
              <option value="imperial">Imperial Primary (Quarts, Inches)</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Canadian Timezone</label>
            <select
              disabled={!can('EDIT_SETTINGS')}
              value={shopForm.timezone}
              onChange={(e) => setShopForm({ ...shopForm, timezone: e.target.value })}
              className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100 disabled:opacity-50"
            >
              {CANADIAN_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Tax Breakdown Preview */}
        <div className="bg-[#0D1117] border border-[#222936] rounded-md p-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div>
            <span className="text-slate-400">Configured Tax Rule: </span>
            <strong className="text-slate-100">{shopForm.taxConfig.label}</strong>
          </div>
          <div className="font-mono text-slate-300 flex gap-4">
            <span>GST: {(shopForm.taxConfig.gstRate * 100).toFixed(1)}%</span>
            <span>PST/RST: {(shopForm.taxConfig.pstRate * 100).toFixed(1)}%</span>
            <span>HST: {(shopForm.taxConfig.hstRate * 100).toFixed(1)}%</span>
            <span>QST: {(shopForm.taxConfig.qstRate * 100).toFixed(3)}%</span>
            <span className="text-cyan-400 font-semibold">
              Effective: {(shopForm.taxConfig.totalRate * 100).toFixed(3).replace(/\.000$/, '')}%
            </span>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!can('EDIT_SETTINGS') || isSavingShop}
            className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isSavingShop ? 'Saving...' : 'Save Shop Configuration'}
          </button>
        </div>
      </form>

      {/* Multi-Location Support */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-4">
        <h2 className="text-base font-display font-semibold text-slate-100">
          Multi-Location Bays & Warehouses ({state.locations.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {state.locations.map((loc) => (
            <div
              key={loc.id}
              className="p-3.5 rounded-md bg-[#0D1117] border border-[#222936] text-xs space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">{loc.name}</span>
                <span className="font-mono text-cyan-400">{loc.code}</span>
              </div>
              <div className="text-slate-400">
                {loc.address}, {loc.city}, {loc.province} {loc.postalCode}
              </div>
            </div>
          ))}
        </div>

        {can('EDIT_SETTINGS') && (
          <form noValidate onSubmit={handleAddLocation} className="pt-3 border-t border-[#222936] grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
            <input
              type="text"
              required
              value={newLoc.name}
              onChange={(e) => setNewLoc({ ...newLoc, name: e.target.value })}
              placeholder="Bay / Location Name"
              className="sm:col-span-2 bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100"
            />
            <input
              type="text"
              required
              value={newLoc.code}
              onChange={(e) => setNewLoc({ ...newLoc, code: e.target.value.toUpperCase() })}
              placeholder="Code (e.g. VGN-03)"
              className="bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 font-mono text-slate-100"
            />
            <input
              type="text"
              required
              value={newLoc.postalCode}
              onChange={(e) => setNewLoc({ ...newLoc, postalCode: e.target.value })}
              placeholder="Postal (L4K 1B2)"
              className="bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 font-mono text-slate-100"
            />
            <button
              type="submit"
              disabled={isAddingLocation}
              className="px-3 py-2 rounded-md bg-[#18202C] border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isAddingLocation ? 'Adding...' : 'Add Location'}
            </button>
          </form>
        )}
      </div>

      {resetConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <h2 className="text-base font-display font-semibold text-slate-100">
                  Reset Demo Data
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  This permanently deletes all current inventory, movements, purchase orders and settings in this browser and restores the demo dataset. There is no undo and no backup.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-[#222936] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 border border-[#2D3648] hover:bg-[#1A202C]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => {
                  if (resettingRef.current) return;
                  resettingRef.current = true;
                  setIsResetting(true);
                  try {
                    const res = resetDemoData();
                    setResetConfirmOpen(false);
                    if (!res.ok) {
                      setFeedback({ type: 'err', text: res.error });
                    } else {
                      setFeedback({
                        type: 'ok',
                        text: 'Restored original North York GTA DEMO DATA dataset.',
                      });
                    }
                  } finally {
                    resettingRef.current = false;
                    setIsResetting(false);
                  }
                }}
                className="px-4 py-2 rounded-md text-xs font-semibold bg-rose-500 text-slate-950 hover:bg-rose-400 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isResetting ? 'Resetting...' : 'Delete and reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
