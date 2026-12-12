import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { CreateProductInput, useInventoryStore } from '../../context/InventoryStore';
import { PartCategory, Product, UnitOfMeasure } from '../../types/inventory';

const CATEGORIES: PartCategory[] = [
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

const UNITS: UnitOfMeasure[] = [
  'Each',
  'Set',
  'Pair',
  'Litre',
  'Quart',
  'Jug (3.78L)',
  'Drum (205L)',
  'Box',
];

interface ProductModalProps {
  open: boolean;
  editingProduct: Product | null;
  onClose: () => void;
}

export const ProductModal: React.FC<ProductModalProps> = ({ open, editingProduct, onClose }) => {
  const { state, addProduct, updateProduct } = useInventoryStore();
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<CreateProductInput>({
    name: '',
    sku: '',
    manufacturerPartNumber: '',
    brand: '',
    category: 'Filters',
    description: '',
    compatibleVehicles: '',
    unitOfMeasure: 'Each',
    metricEquivalent: '',
    imperialEquivalent: '',
    locationId: state.locations[0]?.id ?? 'loc-north-york',
    quantityOnHand: 0,
    reservedQuantity: 0,
    minStockThreshold: 4,
    reorderPoint: 8,
    safetyStockLevel: 4,
    maxStockLevel: 24,
    supplierId: state.suppliers[0]?.id ?? '',
    purchaseCostCad: 0,
    sellingPriceCad: 0,
    storageLocation: '',
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingProduct) {
      setForm({
        name: editingProduct.name,
        sku: editingProduct.sku,
        manufacturerPartNumber: editingProduct.manufacturerPartNumber,
        brand: editingProduct.brand,
        category: editingProduct.category,
        description: editingProduct.description,
        compatibleVehicles: editingProduct.compatibleVehicles,
        unitOfMeasure: editingProduct.unitOfMeasure,
        metricEquivalent: editingProduct.metricEquivalent ?? '',
        imperialEquivalent: editingProduct.imperialEquivalent ?? '',
        locationId: editingProduct.locationId,
        quantityOnHand: editingProduct.quantityOnHand,
        reservedQuantity: editingProduct.reservedQuantity,
        minStockThreshold: editingProduct.minStockThreshold,
        reorderPoint: editingProduct.reorderPoint,
        safetyStockLevel: editingProduct.safetyStockLevel,
        maxStockLevel: editingProduct.maxStockLevel,
        supplierId: editingProduct.supplierId,
        purchaseCostCad: editingProduct.purchaseCostCad,
        sellingPriceCad: editingProduct.sellingPriceCad,
        storageLocation: editingProduct.storageLocation,
      });
    } else {
      setForm({
        name: '',
        sku: '',
        manufacturerPartNumber: '',
        brand: '',
        category: 'Filters',
        description: '',
        compatibleVehicles: '',
        unitOfMeasure: 'Each',
        metricEquivalent: '',
        imperialEquivalent: '',
        locationId:
          state.activeLocationId !== 'ALL'
            ? state.activeLocationId
            : state.locations[0]?.id ?? 'loc-north-york',
        quantityOnHand: 0,
        reservedQuantity: 0,
        minStockThreshold: 4,
        reorderPoint: 8,
        safetyStockLevel: 4,
        maxStockLevel: 24,
        supplierId: state.suppliers[0]?.id ?? '',
        purchaseCostCad: 0,
        sellingPriceCad: 0,
        storageLocation: '',
      });
    }
  }, [open, editingProduct, state.activeLocationId, state.locations, state.suppliers]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (editingProduct) {
      const res = updateProduct(editingProduct.id, form);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onClose();
    } else {
      const res = addProduct(form);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#222936] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-semibold text-slate-100">
              {editingProduct ? `Edit Part · ${editingProduct.sku}` : 'Add Automotive Part'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {editingProduct
                ? 'On-hand and reserved quantities are protected and can only change through Stock Movements.'
                : 'Register a physical SKU into the shop inventory ledger.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-100 rounded-md"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Synthetic Oil Filter 5W-30 Spin-On"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">SKU *</label>
              <input
                type="text"
                required
                disabled={Boolean(editingProduct)}
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                placeholder="e.g., FLT-OIL-8812"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm font-mono text-slate-100 disabled:opacity-60 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Manufacturer Part Number
              </label>
              <input
                type="text"
                value={form.manufacturerPartNumber}
                onChange={(e) => setForm({ ...form, manufacturerPartNumber: e.target.value })}
                placeholder="e.g., WIX-51348"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Brand</label>
              <input
                type="text"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                placeholder="e.g., Akebono, Bosch, WIX"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as PartCategory })}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Unit of Measurement
              </label>
              <select
                value={form.unitOfMeasure}
                onChange={(e) =>
                  setForm({ ...form, unitOfMeasure: e.target.value as UnitOfMeasure })
                }
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Primary Supplier
              </label>
              <select
                value={form.supplierId}
                onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {state.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.leadTimeDays}d lead)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Shop Location
              </label>
              <select
                value={form.locationId}
                onChange={(e) => setForm({ ...form, locationId: e.target.value })}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {state.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.code} · {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Storage Bin / Rack
              </label>
              <input
                type="text"
                value={form.storageLocation}
                onChange={(e) => setForm({ ...form, storageLocation: e.target.value })}
                placeholder="e.g., Aisle 2 — Shelf C04"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Compatible Vehicle Information
              </label>
              <input
                type="text"
                value={form.compatibleVehicles}
                onChange={(e) => setForm({ ...form, compatibleVehicles: e.target.value })}
                placeholder="e.g., Honda CR-V, Civic 1.5T, Toyota RAV4 (2018–2025)"
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">Description</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#222936]">
            <h3 className="text-xs font-semibold text-slate-300 mb-3">
              Stock Levels, Thresholds & Canadian Pricing (CAD)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {editingProduct ? 'On Hand (Locked)' : 'Opening On Hand'}
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={Boolean(editingProduct)}
                  value={form.quantityOnHand}
                  onChange={(e) =>
                    setForm({ ...form, quantityOnHand: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {editingProduct ? 'Reserved (Locked)' : 'Opening Reserved'}
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={Boolean(editingProduct)}
                  value={form.reservedQuantity}
                  onChange={(e) =>
                    setForm({ ...form, reservedQuantity: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Min Threshold</label>
                <input
                  type="number"
                  min={0}
                  value={form.minStockThreshold}
                  onChange={(e) =>
                    setForm({ ...form, minStockThreshold: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Reorder Point</label>
                <input
                  type="number"
                  min={0}
                  value={form.reorderPoint}
                  onChange={(e) =>
                    setForm({ ...form, reorderPoint: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Safety Stock</label>
                <input
                  type="number"
                  min={0}
                  value={form.safetyStockLevel}
                  onChange={(e) =>
                    setForm({ ...form, safetyStockLevel: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Max Stock Level</label>
                <input
                  type="number"
                  min={0}
                  value={form.maxStockLevel}
                  onChange={(e) =>
                    setForm({ ...form, maxStockLevel: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Purchase Cost (CAD)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.purchaseCostCad}
                  onChange={(e) =>
                    setForm({ ...form, purchaseCostCad: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Selling Price (CAD)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.sellingPriceCad}
                  onChange={(e) =>
                    setForm({ ...form, sellingPriceCad: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#222936] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 border border-[#2D3648] hover:bg-[#1A202C]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              {editingProduct ? 'Save Changes' : 'Add Part to Ledger'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
