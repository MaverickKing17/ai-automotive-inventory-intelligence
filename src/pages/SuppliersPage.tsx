import React, { useRef, useState } from 'react';
import { Building2, Edit3, Plus, X } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad, formatCanadianPostalCode, PROVINCIAL_TAX_PRESETS } from '../data/canadianConfig';
import { CanadianProvince, Supplier } from '../types/inventory';

const PROVINCES = Object.keys(PROVINCIAL_TAX_PRESETS) as CanadianProvince[];

function parseStrictNumber(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return NaN;
  return Number(trimmed);
}

export const SuppliersPage: React.FC = () => {
  const { state, can, addOrUpdateSupplier } = useInventoryStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const [form, setForm] = useState({
    name: '',
    accountNumber: '',
    contactName: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    province: 'ON' as CanadianProvince,
    postalCode: '',
    leadTimeDaysInput: '2',
    paymentTerms: 'Net 30',
    minimumOrderCadInput: '150',
    isActive: true,
  });

  const openNew = () => {
    setEditing(null);
    setError(null);
    submittingRef.current = false;
    setIsSubmitting(false);
    setForm({
      name: '',
      accountNumber: '',
      contactName: '',
      phone: '',
      email: '',
      address: '',
      city: 'Toronto',
      province: state.settings.province,
      postalCode: '',
      leadTimeDaysInput: '2',
      paymentTerms: 'Net 30',
      minimumOrderCadInput: '150',
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setError(null);
    submittingRef.current = false;
    setIsSubmitting(false);
    setForm({
      name: s.name,
      accountNumber: s.accountNumber,
      contactName: s.contactName,
      phone: s.phone,
      email: s.email,
      address: s.address,
      city: s.city,
      province: s.province,
      postalCode: s.postalCode,
      leadTimeDaysInput: String(s.leadTimeDays),
      paymentTerms: s.paymentTerms,
      minimumOrderCadInput: String(s.minimumOrderCad),
      isActive: s.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      const { leadTimeDaysInput, minimumOrderCadInput, ...rest } = form;
      const res = addOrUpdateSupplier({
        ...rest,
        id: editing?.id,
        leadTimeDays: parseStrictNumber(leadTimeDaysInput),
        minimumOrderCad: parseStrictNumber(minimumOrderCadInput),
        postalCode: formatCanadianPostalCode(form.postalCode),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setModalOpen(false);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-slate-100">
            Canadian Parts Suppliers
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Configure distributor lead times, trade account numbers, payment terms, and minimum order values in CAD.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          disabled={!can('EDIT_SUPPLIER')}
          className="px-3.5 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Supplier
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {state.suppliers.map((sup) => {
          const skuCount = state.products.filter(
            (p) => p.supplierId === sup.id && p.status !== 'Archived'
          ).length;
          return (
            <div
              key={sup.id}
              className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Building2 className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="font-mono">{sup.accountNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sup.paymentTerms}</span>
                    {sup.isDemoData && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-amber-400">DEMO DATA</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-base font-display font-semibold text-slate-100 mt-1">
                    {sup.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => openEdit(sup)}
                  disabled={!can('EDIT_SUPPLIER')}
                  className="p-1.5 rounded border border-[#2A3344] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
                  title="Edit supplier"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="text-xs text-slate-400 space-y-1">
                <div>
                  {sup.address}, {sup.city}, {sup.province} {sup.postalCode}
                </div>
                <div>
                  {sup.phone} · {sup.email}
                </div>
              </div>

              <div className="pt-3 border-t border-[#1E2532] grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-slate-400">Lead Time</div>
                  <div className="font-mono tabular-nums text-cyan-400 font-semibold mt-0.5">
                    {sup.leadTimeDays} day(s)
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Min Order</div>
                  <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                    {formatCad(sup.minimumOrderCad)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Assigned SKUs</div>
                  <div className="font-mono tabular-nums text-slate-200 mt-0.5">{skuCount}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#222936] pb-3">
              <h2 className="text-lg font-display font-semibold text-slate-100">
                {editing ? 'Edit Supplier' : 'Add Supplier'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {error}
              </div>
            )}

            <form noValidate onSubmit={handleSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Supplier Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Account #</label>
                  <input
                    type="text"
                    value={form.accountNumber}
                    onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Lead Time (Days, 0–365) *</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    step={1}
                    required
                    value={form.leadTimeDaysInput}
                    onChange={(e) =>
                      setForm({ ...form, leadTimeDaysInput: e.target.value })
                    }
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 font-mono text-slate-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Street Address</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">City</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Province</label>
                  <select
                    value={form.province}
                    onChange={(e) => setForm({ ...form, province: e.target.value as CanadianProvince })}
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-slate-100"
                  >
                    {PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Postal Code</label>
                  <input
                    type="text"
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                    placeholder="L4K 0A7"
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Min Order (CAD)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.minimumOrderCadInput}
                    onChange={(e) =>
                      setForm({ ...form, minimumOrderCadInput: e.target.value })
                    }
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 font-mono text-slate-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Phone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-slate-100"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-[#222936]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-md border border-[#2D3648] text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-md bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? 'Saving...' : 'Save Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
