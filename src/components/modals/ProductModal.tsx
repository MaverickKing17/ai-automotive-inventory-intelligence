import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  CreateProductInput,
  ProductNumericField,
  useInventoryStore,
  validateProductValues,
} from '../../context/InventoryStore';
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

type NumericInputStrings = Record<ProductNumericField, string>;

function parseStrictNumber(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return NaN;
  return Number(trimmed);
}

export const ProductModal: React.FC<ProductModalProps> = ({ open, editingProduct, onClose }) => {
  const { state, addProduct, updateProduct } = useInventoryStore();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<ProductNumericField, string>>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const [form, setForm] = useState<Omit<CreateProductInput, ProductNumericField>>({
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
    supplierId: state.suppliers[0]?.id ?? '',
    storageLocation: '',
  });

  const [numStrings, setNumStrings] = useState<NumericInputStrings>({
    quantityOnHand: '0',
    reservedQuantity: '0',
    minStockThreshold: '4',
    reorderPoint: '8',
    safetyStockLevel: '4',
    maxStockLevel: '24',
    purchaseCostCad: '0',
    sellingPriceCad: '0',
  });

  useEffect(() => {
    if (!open) {
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }
    setError(null);
    setFieldErrors({});
    submittingRef.current = false;
    setIsSubmitting(false);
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
        supplierId: editingProduct.supplierId,
        storageLocation: editingProduct.storageLocation,
      });
      setNumStrings({
        quantityOnHand: String(editingProduct.quantityOnHand),
        reservedQuantity: String(editingProduct.reservedQuantity),
        minStockThreshold: String(editingProduct.minStockThreshold),
        reorderPoint: String(editingProduct.reorderPoint),
        safetyStockLevel: String(editingProduct.safetyStockLevel),
        maxStockLevel: String(editingProduct.maxStockLevel),
        purchaseCostCad: String(editingProduct.purchaseCostCad),
        sellingPriceCad: String(editingProduct.sellingPriceCad),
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
        supplierId: state.suppliers[0]?.id ?? '',
        storageLocation: '',
      });
      setNumStrings({
        quantityOnHand: '0',
        reservedQuantity: '0',
        minStockThreshold: '4',
        reorderPoint: '8',
        safetyStockLevel: '4',
        maxStockLevel: '24',
        purchaseCostCad: '0',
        sellingPriceCad: '0',
      });
    }
  }, [open, editingProduct, state.activeLocationId, state.locations, state.suppliers]);

  if (!open) return null;

  const hasMovementHistory = Boolean(
    editingProduct && state.movements.some((m) => m.productId === editingProduct.id)
  );

  const setNumField = (key: ProductNumericField, value: string) => {
    setNumStrings((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    setFieldErrors({});

    if (!form.name.trim() || !form.sku.trim()) {
      setError('Product name and SKU are required.');
      return;
    }

    const parsedNumbers = {
      quantityOnHand: editingProduct
        ? editingProduct.quantityOnHand
        : parseStrictNumber(numStrings.quantityOnHand),
      reservedQuantity: editingProduct
        ? editingProduct.reservedQuantity
        : parseStrictNumber(numStrings.reservedQuantity),
      minStockThreshold: parseStrictNumber(numStrings.minStockThreshold),
      reorderPoint: parseStrictNumber(numStrings.reorderPoint),
      safetyStockLevel: parseStrictNumber(numStrings.safetyStockLevel),
      maxStockLevel: parseStrictNumber(numStrings.maxStockLevel),
      purchaseCostCad: parseStrictNumber(numStrings.purchaseCostCad),
      sellingPriceCad: parseStrictNumber(numStrings.sellingPriceCad),
    };

    const validation = validateProductValues(parsedNumbers);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      setError(validation.error);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      if (editingProduct) {
        const {
          sku: _omitSku,
          locationId: _omitLocationId,
          unitOfMeasure: formUnit,
          ...editableMeta
        } = form;
        const {
          quantityOnHand: _omitOnHand,
          reservedQuantity: _omitReserved,
          ...editableThresholdsAndCosts
        } = parsedNumbers;

        const res = updateProduct(editingProduct.id, {
          ...editableMeta,
          ...editableThresholdsAndCosts,
          ...(hasMovementHistory ? {} : { unitOfMeasure: formUnit }),
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        onClose();
      } else {
        const res = addProduct({
          ...form,
          ...parsedNumbers,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        onClose();
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const inputBorderClass = (field: ProductNumericField) =>
    fieldErrors[field]
      ? 'border-rose-500 focus:border-rose-400'
      : 'border-[#2A3344] focus:border-cyan-500';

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

        <form noValidate onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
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
                disabled={hasMovementHistory}
                value={form.unitOfMeasure}
                onChange={(e) =>
                  setForm({ ...form, unitOfMeasure: e.target.value as UnitOfMeasure })
                }
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 disabled:opacity-60 focus:outline-none focus:border-cyan-500"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              {hasMovementHistory && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Unit locked because movement history exists for this SKU.
                </p>
              )}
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
                disabled={Boolean(editingProduct)}
                value={form.locationId}
                onChange={(e) => setForm({ ...form, locationId: e.target.value })}
                className="w-full bg-[#0D1117] border border-[#2A3344] rounded-md px-3 py-2 text-sm text-slate-100 disabled:opacity-60 focus:outline-none focus:border-cyan-500"
              >
                {state.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.code} · {loc.name}
                  </option>
                ))}
              </select>
              {editingProduct && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Single-quantity prototype: each SKU belongs to one shop location (use Shelf / Bin Change to relabel its storage bin).
                </p>
              )}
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
                  step="1"
                  disabled={Boolean(editingProduct)}
                  value={numStrings.quantityOnHand}
                  onChange={(e) => setNumField('quantityOnHand', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 disabled:opacity-50 focus:outline-none ${inputBorderClass(
                    'quantityOnHand'
                  )}`}
                />
                {fieldErrors.quantityOnHand && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.quantityOnHand}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {editingProduct ? 'Reserved (Locked)' : 'Opening Reserved'}
                </label>
                <input
                  type="number"
                  step="1"
                  disabled={Boolean(editingProduct)}
                  value={numStrings.reservedQuantity}
                  onChange={(e) => setNumField('reservedQuantity', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 disabled:opacity-50 focus:outline-none ${inputBorderClass(
                    'reservedQuantity'
                  )}`}
                />
                {fieldErrors.reservedQuantity && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.reservedQuantity}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Min Threshold</label>
                <input
                  type="number"
                  step="1"
                  value={numStrings.minStockThreshold}
                  onChange={(e) => setNumField('minStockThreshold', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none ${inputBorderClass(
                    'minStockThreshold'
                  )}`}
                />
                {fieldErrors.minStockThreshold && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.minStockThreshold}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Reorder Point</label>
                <input
                  type="number"
                  step="1"
                  value={numStrings.reorderPoint}
                  onChange={(e) => setNumField('reorderPoint', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none ${inputBorderClass(
                    'reorderPoint'
                  )}`}
                />
                {fieldErrors.reorderPoint && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.reorderPoint}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Safety Stock</label>
                <input
                  type="number"
                  step="1"
                  value={numStrings.safetyStockLevel}
                  onChange={(e) => setNumField('safetyStockLevel', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none ${inputBorderClass(
                    'safetyStockLevel'
                  )}`}
                />
                {fieldErrors.safetyStockLevel && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.safetyStockLevel}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Max Stock Level</label>
                <input
                  type="number"
                  step="1"
                  value={numStrings.maxStockLevel}
                  onChange={(e) => setNumField('maxStockLevel', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none ${inputBorderClass(
                    'maxStockLevel'
                  )}`}
                />
                {fieldErrors.maxStockLevel && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.maxStockLevel}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Purchase Cost (CAD)</label>
                <input
                  type="number"
                  step="0.01"
                  value={numStrings.purchaseCostCad}
                  onChange={(e) => setNumField('purchaseCostCad', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none ${inputBorderClass(
                    'purchaseCostCad'
                  )}`}
                />
                {fieldErrors.purchaseCostCad && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.purchaseCostCad}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Selling Price (CAD)</label>
                <input
                  type="number"
                  step="0.01"
                  value={numStrings.sellingPriceCad}
                  onChange={(e) => setNumField('sellingPriceCad', e.target.value)}
                  className={`w-full bg-[#0D1117] border rounded-md px-2.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none ${inputBorderClass(
                    'sellingPriceCad'
                  )}`}
                />
                {fieldErrors.sellingPriceCad && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.sellingPriceCad}</p>
                )}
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
              disabled={isSubmitting}
              className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSubmitting
                ? 'Saving...'
                : editingProduct
                ? 'Save Changes'
                : 'Add Part to Ledger'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
