import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { canPerformAction, PermissionAction } from '../data/canadianConfig';
import { createDemoState } from '../data/demoData';
import { downloadTextFile } from '../services/csvUtils';
import {
  applyStockMovement,
  getAvailableQuantity,
  getQuantityOnOrder,
  isDiscreteUnit,
  MAX_COST_CAD,
  MAX_QUANTITY,
  RecordMovementInput,
} from '../services/inventoryEngine';
import {
  BACKUP_STORAGE_KEY,
  backupCorruptRawState,
  parseAndValidateStoredState,
  persistStateToStorage,
  STORAGE_KEY,
} from '../services/statePersistence';
import {
  AppState,
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderStatus,
  ShopLocation,
  ShopSettings,
  ShopUser,
  StockMovement,
  Supplier,
} from '../types/inventory';

export type ProductNumericField =
  | 'quantityOnHand'
  | 'reservedQuantity'
  | 'minStockThreshold'
  | 'reorderPoint'
  | 'safetyStockLevel'
  | 'maxStockLevel'
  | 'purchaseCostCad'
  | 'sellingPriceCad';

export interface ProductNumericValues {
  quantityOnHand: number;
  reservedQuantity: number;
  minStockThreshold: number;
  reorderPoint: number;
  safetyStockLevel: number;
  maxStockLevel: number;
  purchaseCostCad: number;
  sellingPriceCad: number;
}

export function validateProductValues(
  values: ProductNumericValues
):
  | { valid: true }
  | { valid: false; error: string; fieldErrors: Partial<Record<ProductNumericField, string>> } {
  const fieldErrors: Partial<Record<ProductNumericField, string>> = {};

  const checkCap = (
    key: ProductNumericField,
    label: string,
    max: number,
    unitLabel: string
  ) => {
    const val = values[key];
    if (!Number.isFinite(val) || Number.isNaN(val)) {
      fieldErrors[key] = `${label} must be a valid number.`;
    } else if (val < 0) {
      fieldErrors[key] = `${label} cannot be negative.`;
    } else if (val > max) {
      fieldErrors[key] = `${label} cannot exceed ${max.toLocaleString('en-CA')}${unitLabel}.`;
    }
  };

  checkCap('quantityOnHand', 'Quantity on hand', MAX_QUANTITY, '');
  checkCap('reservedQuantity', 'Reserved quantity', MAX_QUANTITY, '');
  checkCap('minStockThreshold', 'Minimum threshold', MAX_QUANTITY, '');
  checkCap('reorderPoint', 'Reorder point', MAX_QUANTITY, '');
  checkCap('safetyStockLevel', 'Safety stock', MAX_QUANTITY, '');
  checkCap('maxStockLevel', 'Max stock level', MAX_QUANTITY, '');
  checkCap('purchaseCostCad', 'Purchase cost (CAD)', MAX_COST_CAD, ' CAD');
  checkCap('sellingPriceCad', 'Selling price (CAD)', MAX_COST_CAD, ' CAD');

  if (!fieldErrors.quantityOnHand && !fieldErrors.reservedQuantity) {
    if (values.reservedQuantity > values.quantityOnHand) {
      fieldErrors.reservedQuantity = `Reserved quantity (${values.reservedQuantity}) cannot exceed quantity on hand (${values.quantityOnHand}).`;
    }
  }

  if (!fieldErrors.minStockThreshold && !fieldErrors.reorderPoint) {
    if (values.minStockThreshold > values.reorderPoint) {
      fieldErrors.minStockThreshold = `Minimum threshold (${values.minStockThreshold}) must be <= reorder point (${values.reorderPoint}).`;
    }
  }

  if (!fieldErrors.reorderPoint && !fieldErrors.maxStockLevel) {
    if (values.reorderPoint > values.maxStockLevel) {
      fieldErrors.reorderPoint = `Reorder point (${values.reorderPoint}) must be <= max stock level (${values.maxStockLevel}).`;
    }
  }

  if (!fieldErrors.safetyStockLevel && !fieldErrors.maxStockLevel) {
    if (values.safetyStockLevel > values.maxStockLevel) {
      fieldErrors.safetyStockLevel = `Safety stock (${values.safetyStockLevel}) must be <= max stock level (${values.maxStockLevel}).`;
    }
  }

  const orderedErrors = Object.values(fieldErrors).filter(Boolean) as string[];
  if (orderedErrors.length > 0) {
    return { valid: false, error: orderedErrors[0], fieldErrors };
  }
  return { valid: true };
}

export interface StorageRecoveryInfo {
  error: string;
  backupKey: string;
  rawPayload: string;
}

export interface CreateProductInput {
  name: string;
  sku: string;
  manufacturerPartNumber: string;
  brand: string;
  category: Product['category'];
  description: string;
  compatibleVehicles: string;
  unitOfMeasure: Product['unitOfMeasure'];
  metricEquivalent?: string;
  imperialEquivalent?: string;
  locationId: string;
  quantityOnHand: number;
  reservedQuantity: number;
  minStockThreshold: number;
  reorderPoint: number;
  safetyStockLevel: number;
  maxStockLevel: number;
  supplierId: string;
  purchaseCostCad: number;
  sellingPriceCad: number;
  storageLocation: string;
}

export interface CreatePoInput {
  supplierId: string;
  locationId: string;
  expectedDeliveryDate: string;
  notes: string;
  source: PurchaseOrder['source'];
  lines: { productId: string; orderedQty: number; unitCostCad: number }[];
}

interface InventoryContextValue {
  state: AppState;
  activeUser: ShopUser;
  visibleProducts: Product[];
  storageError: string | null;
  crossTabConflict: boolean;
  recoveryInfo: StorageRecoveryInfo | null;
  can: (action: PermissionAction) => boolean;
  setActiveUser: (userId: string) => void;
  setActiveLocation: (locationId: string) => void;
  addProduct: (input: CreateProductInput) => { ok: true; product: Product } | { ok: false; error: string };
  updateProduct: (id: string, patch: Partial<CreateProductInput> & { status?: Product['status'] }) => { ok: true } | { ok: false; error: string };
  archiveProduct: (id: string) => { ok: true } | { ok: false; error: string };
  importProductsBatch: (items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[]) => { ok: true; count: number } | { ok: false; error: string };
  recordMovement: (input: RecordMovementInput) => { ok: true } | { ok: false; error: string };
  createPurchaseOrder: (input: CreatePoInput) => { ok: true; po: PurchaseOrder } | { ok: false; error: string };
  transitionPoStatus: (poId: string, nextStatus: PurchaseOrderStatus) => { ok: true } | { ok: false; error: string };
  receivePoQuantities: (poId: string, receivedByLine: Record<string, number>) => { ok: true } | { ok: false; error: string };
  addOrUpdateSupplier: (supplier: Omit<Supplier, 'id' | 'shopId' | 'isDemoData'> & { id?: string }) => { ok: true } | { ok: false; error: string };
  updateSettings: (patch: Partial<ShopSettings>) => { ok: true } | { ok: false; error: string };
  addLocation: (loc: Omit<ShopLocation, 'id' | 'shopId'>) => { ok: true } | { ok: false; error: string };
  resetDemoData: () => { ok: true } | { ok: false; error: string };
  retryStorageSave: () => { ok: true } | { ok: false; error: string };
  reloadFromStorage: () => { ok: true } | { ok: false; error: string };
  recoverResetToDemo: () => { ok: true } | { ok: false; error: string };
  exportRawRecoveryState: () => void;
  getOnOrderQty: (productId: string) => number;
  getAvailableQty: (product: Product) => number;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

interface BootLoadResult {
  state: AppState;
  lastWrittenRaw: string | null;
  storageError: string | null;
  recoveryInfo: StorageRecoveryInfo | null;
}

function loadInitialBootState(): BootLoadResult {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    const detail = err instanceof Error && err.message ? err.message : 'storage unavailable';
    return {
      state: createDemoState(),
      lastWrittenRaw: null,
      storageError: `Changes not saved — storage full/unavailable (${detail}).`,
      recoveryInfo: null,
    };
  }

  if (raw === null) {
    const fresh = createDemoState();
    const saveRes = persistStateToStorage(fresh);
    return {
      state: fresh,
      lastWrittenRaw: saveRes.ok ? saveRes.serialized : null,
      storageError: saveRes.ok ? null : saveRes.error,
      recoveryInfo: null,
    };
  }

  const validation = parseAndValidateStoredState(raw);
  if (!validation.valid) {
    backupCorruptRawState(raw);
    return {
      state: createDemoState(),
      lastWrittenRaw: null,
      storageError: null,
      recoveryInfo: {
        error: validation.error,
        backupKey: BACKUP_STORAGE_KEY,
        rawPayload: raw,
      },
    };
  }

  return {
    state: validation.state,
    lastWrittenRaw: raw,
    storageError: null,
    recoveryInfo: null,
  };
}

export const InventoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initialBoot] = useState<BootLoadResult>(loadInitialBootState);
  const [state, setState] = useState<AppState>(initialBoot.state);
  const [storageError, setStorageError] = useState<string | null>(initialBoot.storageError);
  const [crossTabConflict, setCrossTabConflict] = useState<boolean>(false);
  const [recoveryInfo, setRecoveryInfo] = useState<StorageRecoveryInfo | null>(
    initialBoot.recoveryInfo
  );

  const stateRef = useRef<AppState>(initialBoot.state);
  const lastWrittenRawRef = useRef<string | null>(initialBoot.lastWrittenRaw);
  const crossTabConflictRef = useRef<boolean>(false);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== STORAGE_KEY) return;
      if (e.newValue !== null && e.newValue === lastWrittenRawRef.current) return;
      crossTabConflictRef.current = true;
      setCrossTabConflict(true);
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const commitState = useCallback(
    (buildNext: AppState | ((prev: AppState) => AppState)): { ok: true; state: AppState } | { ok: false; error: string } => {
      if (crossTabConflictRef.current) {
        return {
          ok: false,
          error:
            'Changes not saved — another browser tab updated the ledger. Reload the latest saved data before saving.',
        };
      }

      if (lastWrittenRawRef.current !== null) {
        try {
          const currentStored = window.localStorage.getItem(STORAGE_KEY);
          if (currentStored !== null && currentStored !== lastWrittenRawRef.current) {
            crossTabConflictRef.current = true;
            setCrossTabConflict(true);
            return {
              ok: false,
              error:
                'Changes not saved — another browser tab updated the ledger. Reload the latest saved data before saving.',
            };
          }
        } catch {
          // Proceed to persistStateToStorage which surfaces exact storage error
        }
      }

      const prev = stateRef.current;
      const nextState = typeof buildNext === 'function' ? buildNext(prev) : buildNext;
      const saveRes = persistStateToStorage(nextState);
      if (!saveRes.ok) {
        setStorageError(saveRes.error);
        return { ok: false, error: saveRes.error };
      }

      lastWrittenRawRef.current = saveRes.serialized;
      stateRef.current = nextState;
      setStorageError(null);
      setState(nextState);
      return { ok: true, state: nextState };
    },
    []
  );

  const activeUser = useMemo(
    () => state.users.find((u) => u.id === state.activeUserId) ?? state.users[0],
    [state.users, state.activeUserId]
  );

  const visibleProducts = useMemo(() => {
    if (state.activeLocationId === 'ALL') return state.products;
    return state.products.filter((p) => p.locationId === state.activeLocationId);
  }, [state.products, state.activeLocationId]);

  const can = useCallback(
    (action: PermissionAction) => canPerformAction(activeUser.role, action),
    [activeUser.role]
  );

  const setActiveUser = useCallback(
    (userId: string) => {
      commitState((prev) => ({ ...prev, activeUserId: userId }));
    },
    [commitState]
  );

  const setActiveLocation = useCallback(
    (locationId: string) => {
      commitState((prev) => ({ ...prev, activeLocationId: locationId }));
    },
    [commitState]
  );

  const addProduct = useCallback(
    (input: CreateProductInput) => {
      if (!can('EDIT_PRODUCT')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot create inventory SKUs.` };
      }
      const skuTrimmed = input.sku.trim().toUpperCase();
      if (!skuTrimmed || !input.name.trim()) {
        return { ok: false as const, error: 'Product name and SKU are required.' };
      }
      if (state.products.some((p) => p.sku.toUpperCase() === skuTrimmed)) {
        return { ok: false as const, error: `SKU "${skuTrimmed}" already exists in the ledger.` };
      }
      const validation = validateProductValues(input);
      if (!validation.valid) {
        return { ok: false as const, error: validation.error };
      }
      if (
        isDiscreteUnit(input.unitOfMeasure) &&
        (!Number.isInteger(input.quantityOnHand) || !Number.isInteger(input.reservedQuantity))
      ) {
        return {
          ok: false as const,
          error: `Initial on-hand and reserved quantities for unit "${input.unitOfMeasure}" must be whole numbers.`,
        };
      }

      const nowIso = new Date().toISOString();
      const newProduct: Product = {
        ...input,
        id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        shopId: state.settings.shopId,
        sku: skuTrimmed,
        name: input.name.trim(),
        status: 'Active',
        createdAt: nowIso,
        updatedAt: nowIso,
        isDemoData: state.settings.isDemoDataset,
      };

      const auditEntry = {
        id: `aud-${Date.now()}`,
        shopId: state.settings.shopId,
        timestamp: nowIso,
        userId: activeUser.id,
        userName: activeUser.name,
        userRole: activeUser.role,
        action: 'CREATE_PRODUCT',
        entityType: 'PRODUCT' as const,
        entityId: newProduct.id,
        summary: `Added SKU ${newProduct.sku} (${newProduct.name}) with ${newProduct.quantityOnHand} on hand`,
      };

      const initialMovements =
        newProduct.quantityOnHand > 0
          ? [
              {
                id: `mov-${Date.now()}-init`,
                shopId: state.settings.shopId,
                locationId: newProduct.locationId,
                productId: newProduct.id,
                sku: newProduct.sku,
                productName: newProduct.name,
                type: 'STOCK_ADJUSTMENT' as const,
                quantityDelta: newProduct.quantityOnHand,
                absoluteQuantity: newProduct.quantityOnHand,
                previousOnHand: 0,
                newOnHand: newProduct.quantityOnHand,
                previousReserved: 0,
                newReserved: newProduct.reservedQuantity,
                unitCostCad: newProduct.purchaseCostCad,
                occurredAt: nowIso,
                userId: activeUser.id,
                userName: activeUser.name,
                reason: 'Initial SKU opening physical count',
                referenceType: 'CYCLE_COUNT' as const,
                referenceCode: 'OPENING-COUNT',
                isDemoData: state.settings.isDemoDataset,
              },
            ]
          : [];

      const saveRes = commitState((prev) => ({
        ...prev,
        products: [newProduct, ...prev.products],
        movements: [...initialMovements, ...prev.movements],
        auditLogs: [auditEntry, ...prev.auditLogs],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }

      return { ok: true as const, product: newProduct };
    },
    [activeUser, can, commitState, state.products, state.settings.isDemoDataset, state.settings.shopId]
  );

  const updateProduct = useCallback(
    (id: string, patch: Partial<CreateProductInput> & { status?: Product['status'] }) => {
      if (!can('EDIT_PRODUCT')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot edit product records.` };
      }
      const existing = state.products.find((p) => p.id === id);
      if (!existing) return { ok: false as const, error: 'Product not found.' };

      if (
        patch.quantityOnHand !== undefined &&
        (!Number.isFinite(patch.quantityOnHand) || Number.isNaN(patch.quantityOnHand) || patch.quantityOnHand < 0)
      ) {
        return { ok: false as const, error: 'Quantity on hand cannot be negative or invalid.' };
      }
      if (
        patch.reservedQuantity !== undefined &&
        (!Number.isFinite(patch.reservedQuantity) || Number.isNaN(patch.reservedQuantity) || patch.reservedQuantity < 0)
      ) {
        return { ok: false as const, error: 'Reserved quantity cannot be negative or invalid.' };
      }

      const candidate: ProductNumericValues = {
        quantityOnHand: existing.quantityOnHand,
        reservedQuantity: existing.reservedQuantity,
        minStockThreshold: patch.minStockThreshold ?? existing.minStockThreshold,
        reorderPoint: patch.reorderPoint ?? existing.reorderPoint,
        safetyStockLevel: patch.safetyStockLevel ?? existing.safetyStockLevel,
        maxStockLevel: patch.maxStockLevel ?? existing.maxStockLevel,
        purchaseCostCad: patch.purchaseCostCad ?? existing.purchaseCostCad,
        sellingPriceCad: patch.sellingPriceCad ?? existing.sellingPriceCad,
      };
      const validation = validateProductValues(candidate);
      if (!validation.valid) {
        return { ok: false as const, error: validation.error };
      }

      const nextUnit = patch.unitOfMeasure ?? existing.unitOfMeasure;
      if (
        isDiscreteUnit(nextUnit) &&
        (!Number.isInteger(existing.quantityOnHand) || !Number.isInteger(existing.reservedQuantity))
      ) {
        return {
          ok: false as const,
          error: `Cannot switch unit to "${nextUnit}" while fractional on-hand or reserved quantities remain.`,
        };
      }

      const nowIso = new Date().toISOString();
      const saveRes = commitState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === id
            ? {
                ...p,
                ...patch,
                // Ledger integrity: never silently overwrite quantityOnHand or reservedQuantity via generic edit
                quantityOnHand: p.quantityOnHand,
                reservedQuantity: p.reservedQuantity,
                updatedAt: nowIso,
              }
            : p
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            shopId: prev.settings.shopId,
            timestamp: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            userRole: activeUser.role,
            action: 'UPDATE_PRODUCT',
            entityType: 'PRODUCT',
            entityId: id,
            summary: `Updated metadata/thresholds for ${existing.sku}`,
          },
          ...prev.auditLogs,
        ],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }
      return { ok: true as const };
    },
    [activeUser, can, commitState, state.products]
  );

  const archiveProduct = useCallback(
    (id: string) => {
      if (!can('ARCHIVE_PRODUCT')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot archive products.` };
      }
      const existing = state.products.find((p) => p.id === id);
      if (!existing) return { ok: false as const, error: 'Product not found.' };

      const nextStatus = existing.status === 'Archived' ? 'Active' : 'Archived';
      const nowIso = new Date().toISOString();
      const saveRes = commitState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === id ? { ...p, status: nextStatus, updatedAt: nowIso } : p
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            shopId: prev.settings.shopId,
            timestamp: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            userRole: activeUser.role,
            action: nextStatus === 'Archived' ? 'ARCHIVE_PRODUCT' : 'RESTORE_PRODUCT',
            entityType: 'PRODUCT',
            entityId: id,
            summary: `${nextStatus === 'Archived' ? 'Archived' : 'Restored'} SKU ${existing.sku}`,
          },
          ...prev.auditLogs,
        ],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }
      return { ok: true as const };
    },
    [activeUser, can, commitState, state.products]
  );

  const importProductsBatch = useCallback(
    (items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[]) => {
      if (!can('IMPORT_CSV')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot import CSV inventories.` };
      }
      const nowIso = new Date().toISOString();
      const existingSkus = new Set(state.products.map((p) => p.sku.toUpperCase()));
      const newProducts: Product[] = [];
      const openingMovements: StockMovement[] = [];

      for (const item of items) {
        const sku = item.sku.trim().toUpperCase();
        if (!sku || !item.name.trim()) {
          return { ok: false as const, error: 'Every imported product must include a valid SKU and Name.' };
        }
        const validation = validateProductValues(item);
        if (!validation.valid) {
          return { ok: false as const, error: `SKU ${sku}: ${validation.error}` };
        }
        if (
          isDiscreteUnit(item.unitOfMeasure) &&
          (!Number.isInteger(item.quantityOnHand) || !Number.isInteger(item.reservedQuantity))
        ) {
          return {
            ok: false as const,
            error: `SKU ${sku}: Quantities for "${item.unitOfMeasure}" must be whole numbers.`,
          };
        }
        if (existingSkus.has(sku)) continue;
        existingSkus.add(sku);
        const created: Product = {
          ...item,
          id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sku,
          name: item.name.trim(),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        newProducts.push(created);

        if (created.quantityOnHand > 0) {
          openingMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-imp`,
            shopId: created.shopId,
            locationId: created.locationId,
            productId: created.id,
            sku: created.sku,
            productName: created.name,
            type: 'STOCK_ADJUSTMENT',
            quantityDelta: created.quantityOnHand,
            absoluteQuantity: created.quantityOnHand,
            previousOnHand: 0,
            newOnHand: created.quantityOnHand,
            previousReserved: 0,
            newReserved: created.reservedQuantity,
            unitCostCad: created.purchaseCostCad,
            occurredAt: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            reason: 'Initial SKU opening physical count (CSV import)',
            referenceType: 'CYCLE_COUNT',
            referenceCode: 'CSV-IMPORT',
            isDemoData: created.isDemoData,
          });
        }
      }

      const saveRes = commitState((prev) => ({
        ...prev,
        products: [...newProducts, ...prev.products],
        movements: [...openingMovements, ...prev.movements],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            shopId: prev.settings.shopId,
            timestamp: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            userRole: activeUser.role,
            action: 'CSV_IMPORT',
            entityType: 'IMPORT',
            entityId: `csv-${Date.now()}`,
            summary: `Imported ${newProducts.length} new SKU(s) via CSV (${openingMovements.length} opening stock movement(s))`,
          },
          ...prev.auditLogs,
        ],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }

      return { ok: true as const, count: newProducts.length };
    },
    [activeUser, can, commitState, state.products]
  );

  const recordMovement = useCallback(
    (input: RecordMovementInput) => {
      if (!can('RECORD_MOVEMENT')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot record stock movements.` };
      }
      if (
        (input.type === 'STOCK_ADJUSTMENT' || input.type === 'DAMAGED_WRITEOFF') &&
        !can('ADJUST_STOCK')
      ) {
        return {
          ok: false as const,
          error: `Role "${activeUser.role}" requires manager approval to post adjustments or write-offs.`,
        };
      }

      const result = applyStockMovement(stateRef.current, input);
      if ('error' in result) {
        return { ok: false as const, error: result.error };
      }
      const saveRes = commitState(result.nextState);
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }
      return { ok: true as const };
    },
    [activeUser.role, can, commitState]
  );

  const generateNextPoNumber = useCallback((purchaseOrders: PurchaseOrder[]): string => {
    const year = new Date().getFullYear();
    const prefix = `PO-${year}-`;
    const existingSet = new Set(purchaseOrders.map((po) => po.poNumber.toUpperCase()));
    let maxSeq = 0;

    for (const po of purchaseOrders) {
      const match = /^PO-(\d{4})-(\d+)$/i.exec(po.poNumber.trim());
      if (!match) continue;
      const poYear = Number(match[1]);
      const seq = Number(match[2]);
      if (poYear === year && Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }

    let candidate = maxSeq + 1;
    while (existingSet.has(`${prefix}${String(candidate).padStart(3, '0')}`)) {
      candidate++;
    }
    return `${prefix}${String(candidate).padStart(3, '0')}`;
  }, []);

  const createPurchaseOrder = useCallback(
    (input: CreatePoInput) => {
      if (!can('CREATE_PO')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot create purchase orders.` };
      }
      const supplier = state.suppliers.find((s) => s.id === input.supplierId);
      if (!supplier) {
        return { ok: false as const, error: 'Please select a valid supplier.' };
      }
      const poLocation = state.locations.find((loc) => loc.id === input.locationId);
      if (!poLocation) {
        return { ok: false as const, error: 'Please select a valid receiving location.' };
      }
      if (!input.expectedDeliveryDate?.trim()) {
        return { ok: false as const, error: 'Expected delivery date is required.' };
      }
      if (input.lines.length === 0) {
        return { ok: false as const, error: 'Purchase order must include at least one line item.' };
      }

      const lines: PurchaseOrderLine[] = [];
      const seenProductIds = new Set<string>();

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const lineNum = i + 1;

        if (!l.productId || !l.productId.trim()) {
          return { ok: false as const, error: `Line ${lineNum}: Please select a product SKU.` };
        }
        const prod = state.products.find((p) => p.id === l.productId);
        if (!prod) {
          return {
            ok: false as const,
            error: `Line ${lineNum}: Unknown product (${l.productId}) not found in inventory ledger.`,
          };
        }
        if (prod.status === 'Archived') {
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Archived products cannot be added to a purchase order.`,
          };
        }
        if (seenProductIds.has(prod.id)) {
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Duplicate line for the same product. Please combine duplicate lines into one.`,
          };
        }
        seenProductIds.add(prod.id);

        if (prod.supplierId !== supplier.id) {
          const prodSupplierName =
            state.suppliers.find((s) => s.id === prod.supplierId)?.name ?? 'another supplier';
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Product supplier (${prodSupplierName}) differs from PO supplier (${supplier.name}).`,
          };
        }
        if (prod.locationId !== input.locationId) {
          const prodLocCode =
            state.locations.find((loc) => loc.id === prod.locationId)?.code ?? prod.locationId;
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Product location (${prodLocCode}) differs from PO location (${poLocation.code}).`,
          };
        }

        if (
          !Number.isFinite(l.orderedQty) ||
          Number.isNaN(l.orderedQty) ||
          l.orderedQty <= 0 ||
          l.orderedQty > MAX_QUANTITY
        ) {
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Order quantity must be > 0 and <= ${MAX_QUANTITY.toLocaleString('en-CA')}.`,
          };
        }
        if (isDiscreteUnit(prod.unitOfMeasure) && !Number.isInteger(l.orderedQty)) {
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Quantity for unit "${prod.unitOfMeasure}" must be a whole number.`,
          };
        }

        if (
          !Number.isFinite(l.unitCostCad) ||
          Number.isNaN(l.unitCostCad) ||
          l.unitCostCad < 0 ||
          l.unitCostCad > MAX_COST_CAD
        ) {
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Unit cost (CAD) must be between 0 and ${MAX_COST_CAD.toLocaleString('en-CA')} CAD.`,
          };
        }
        if (!Number.isFinite(l.orderedQty * l.unitCostCad)) {
          return {
            ok: false as const,
            error: `Line ${lineNum} (${prod.sku}): Line subtotal overflows finite currency range.`,
          };
        }

        lines.push({
          id: `pol-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          orderedQty: l.orderedQty,
          receivedQty: 0,
          unitCostCad: l.unitCostCad,
        });
      }

      const nowIso = new Date().toISOString();
      const poNumber = generateNextPoNumber(state.purchaseOrders);
      const po: PurchaseOrder = {
        id: `po-${Date.now()}`,
        shopId: state.settings.shopId,
        locationId: input.locationId,
        poNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        status: 'Draft',
        createdAt: nowIso,
        expectedDeliveryDate: input.expectedDeliveryDate,
        notes: input.notes.trim(),
        taxRate: state.settings.taxConfig.totalRate,
        lines,
        createdBy: activeUser.name,
        source: input.source,
        isDemoData: state.settings.isDemoDataset,
      };

      const saveRes = commitState((prev) => ({
        ...prev,
        purchaseOrders: [po, ...prev.purchaseOrders],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            shopId: prev.settings.shopId,
            timestamp: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            userRole: activeUser.role,
            action: 'CREATE_PO_DRAFT',
            entityType: 'PURCHASE_ORDER',
            entityId: po.id,
            summary: `Created Draft ${po.poNumber} for ${supplier.name} (${lines.length} line items)`,
          },
          ...prev.auditLogs,
        ],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }

      return { ok: true as const, po };
    },
    [
      activeUser,
      can,
      commitState,
      generateNextPoNumber,
      state.locations,
      state.products,
      state.purchaseOrders,
      state.settings,
      state.suppliers,
    ]
  );

  const transitionPoStatus = useCallback(
    (poId: string, nextStatus: PurchaseOrderStatus) => {
      if ((nextStatus === 'Approved' || nextStatus === 'Ordered' || nextStatus === 'Cancelled') && !can('APPROVE_PO')) {
        return {
          ok: false as const,
          error: `Role "${activeUser.role}" cannot approve or submit purchase orders.`,
        };
      }
      const existing = state.purchaseOrders.find((p) => p.id === poId);
      if (!existing) return { ok: false as const, error: 'Purchase order not found.' };

      if (nextStatus === 'Partially Received' || nextStatus === 'Received') {
        return {
          ok: false as const,
          error: `Cannot manually set ${existing.poNumber} to "${nextStatus}". Receiving statuses are set only when stock is received.`,
        };
      }

      const ALLOWED_MANUAL_TRANSITIONS: Record<PurchaseOrderStatus, PurchaseOrderStatus[]> = {
        Draft: ['Approved', 'Cancelled'],
        Approved: ['Ordered', 'Cancelled'],
        Ordered: ['Cancelled'],
        'Partially Received': [],
        Received: [],
        Cancelled: [],
      };

      const allowed = ALLOWED_MANUAL_TRANSITIONS[existing.status];
      if (!allowed.includes(nextStatus)) {
        return {
          ok: false as const,
          error: `Illegal status transition for ${existing.poNumber}: "${existing.status}" cannot change to "${nextStatus}".`,
        };
      }

      const nowIso = new Date().toISOString();
      const saveRes = commitState((prev) => ({
        ...prev,
        purchaseOrders: prev.purchaseOrders.map((p) => {
          if (p.id !== poId) return p;
          return {
            ...p,
            status: nextStatus,
            approvedAt: nextStatus === 'Approved' ? nowIso : p.approvedAt,
            approvedBy: nextStatus === 'Approved' ? activeUser.name : p.approvedBy,
            orderedAt: nextStatus === 'Ordered' ? nowIso : p.orderedAt,
          };
        }),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            shopId: prev.settings.shopId,
            timestamp: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            userRole: activeUser.role,
            action: `PO_STATUS_${nextStatus.toUpperCase()}`,
            entityType: 'PURCHASE_ORDER',
            entityId: poId,
            summary: `Updated ${existing.poNumber} status: ${existing.status} → ${nextStatus}`,
          },
          ...prev.auditLogs,
        ],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }

      return { ok: true as const };
    },
    [activeUser, can, commitState, state.purchaseOrders]
  );

  const receivePoQuantities = useCallback(
    (poId: string, receivedByLine: Record<string, number>) => {
      if (!can('RECEIVE_PO')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot receive shipments.` };
      }
      const existingPo = state.purchaseOrders.find((p) => p.id === poId);
      if (!existingPo) return { ok: false as const, error: 'Purchase order not found.' };

      if (existingPo.status !== 'Ordered' && existingPo.status !== 'Partially Received') {
        return {
          ok: false as const,
          error: `Cannot receive ${existingPo.poNumber}: PO status is "${existingPo.status}". Only "Ordered" or "Partially Received" purchase orders can be received.`,
        };
      }

      const validatedQuantities: Record<string, number> = {};
      let totalRequested = 0;

      // Pre-validate every line atomically before applying any inventory movement
      for (const line of existingPo.lines) {
        const remaining = Math.max(0, Math.round((line.orderedQty - line.receivedQty) * 1e6) / 1e6);
        const hasInput = Object.prototype.hasOwnProperty.call(receivedByLine, line.id);
        const rawQty = hasInput ? receivedByLine[line.id] : 0;

        if (!Number.isFinite(rawQty) || Number.isNaN(rawQty)) {
          return {
            ok: false as const,
            error: `Invalid receiving quantity for SKU ${line.sku}.`,
          };
        }
        if (rawQty < 0) {
          return {
            ok: false as const,
            error: `Receiving quantity for SKU ${line.sku} cannot be negative.`,
          };
        }
        if (rawQty > MAX_QUANTITY) {
          return {
            ok: false as const,
            error: `Receiving quantity for SKU ${line.sku} cannot exceed ${MAX_QUANTITY.toLocaleString('en-CA')}.`,
          };
        }
        if (rawQty > remaining) {
          return {
            ok: false as const,
            error: `Cannot receive ${rawQty} for SKU ${line.sku}; only ${remaining} unit(s) remaining on ${existingPo.poNumber}.`,
          };
        }

        if (remaining > 0 || rawQty > 0) {
          const prod = state.products.find((p) => p.id === line.productId);
          if (!prod) {
            return {
              ok: false as const,
              error: `Cannot receive ${existingPo.poNumber}: SKU ${line.sku} was not found in the inventory ledger.`,
            };
          }
          if (prod.status === 'Archived') {
            return {
              ok: false as const,
              error: `Cannot receive ${existingPo.poNumber}: SKU ${line.sku} is archived. Restore it before receiving stock.`,
            };
          }
          if (rawQty > 0 && isDiscreteUnit(prod.unitOfMeasure) && !Number.isInteger(rawQty)) {
            return {
              ok: false as const,
              error: `Receiving quantity for SKU ${line.sku} (${prod.unitOfMeasure}) must be a whole number.`,
            };
          }
        }

        validatedQuantities[line.id] = rawQty;
        totalRequested += rawQty;
      }

      if (totalRequested <= 0) {
        return { ok: false as const, error: 'Enter at least one quantity to receive.' };
      }

      let workingState = state;
      let totalReceivedNow = 0;
      const updatedLines: PurchaseOrderLine[] = [];

      for (const line of existingPo.lines) {
        const qtyNow = validatedQuantities[line.id] ?? 0;
        let applied = 0;

        if (qtyNow > 0) {
          const moveRes = applyStockMovement(workingState, {
            productId: line.productId,
            type: 'PURCHASE_RECEIVED',
            quantity: qtyNow,
            reason: `Received against ${existingPo.poNumber} from ${existingPo.supplierName}`,
            referenceType: 'PO',
            referenceCode: existingPo.poNumber,
            locationId: existingPo.locationId,
          });
          if ('error' in moveRes) {
            return { ok: false as const, error: moveRes.error };
          }
          workingState = moveRes.nextState;
          applied = moveRes.movement.quantityDelta;
          totalReceivedNow += applied;
        }

        updatedLines.push({
          ...line,
          receivedQty: Math.round((line.receivedQty + applied) * 1e6) / 1e6,
        });
      }

      if (totalReceivedNow <= 0) {
        return { ok: false as const, error: 'Enter at least one quantity to receive.' };
      }

      const allReceived = updatedLines.every((l) => l.receivedQty + 1e-6 >= l.orderedQty);
      const nextStatus: PurchaseOrderStatus = allReceived ? 'Received' : 'Partially Received';
      const nowIso = new Date().toISOString();

      const saveRes = commitState({
        ...workingState,
        purchaseOrders: workingState.purchaseOrders.map((p) =>
          p.id === poId
            ? {
                ...p,
                lines: updatedLines,
                status: nextStatus,
                receivedAt: allReceived ? nowIso : p.receivedAt,
              }
            : p
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}-rcv`,
            shopId: workingState.settings.shopId,
            timestamp: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            userRole: activeUser.role,
            action: 'RECEIVE_PO',
            entityType: 'PURCHASE_ORDER',
            entityId: poId,
            summary: `Received ${totalReceivedNow} unit(s) on ${existingPo.poNumber} (${nextStatus})`,
          },
          ...workingState.auditLogs,
        ],
      });
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }

      return { ok: true as const };
    },
    [activeUser, can, commitState, state]
  );

  const addOrUpdateSupplier = useCallback(
    (supplierInput: Omit<Supplier, 'id' | 'shopId' | 'isDemoData'> & { id?: string }) => {
      if (!can('EDIT_SUPPLIER')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot edit suppliers.` };
      }
      const trimmedName = supplierInput.name.trim();
      if (!trimmedName) {
        return { ok: false as const, error: 'Supplier name is required.' };
      }
      const lead = supplierInput.leadTimeDays;
      if (
        !Number.isFinite(lead) ||
        Number.isNaN(lead) ||
        !Number.isInteger(lead) ||
        lead < 0 ||
        lead > 365
      ) {
        return {
          ok: false as const,
          error: 'Lead time must be a whole number of days between 0 and 365.',
        };
      }
      const minOrder = supplierInput.minimumOrderCad;
      if (
        !Number.isFinite(minOrder) ||
        Number.isNaN(minOrder) ||
        minOrder < 0 ||
        minOrder > MAX_COST_CAD
      ) {
        return {
          ok: false as const,
          error: `Minimum order (CAD) must be between 0 and ${MAX_COST_CAD.toLocaleString('en-CA')} CAD.`,
        };
      }
      if (supplierInput.id && !state.suppliers.some((s) => s.id === supplierInput.id)) {
        return { ok: false as const, error: 'Supplier record not found.' };
      }

      const normalizedInput = {
        ...supplierInput,
        name: trimmedName,
        leadTimeDays: lead,
        minimumOrderCad: Math.round(minOrder * 100) / 100,
      };
      const nowIso = new Date().toISOString();
      if (normalizedInput.id) {
        const saveRes = commitState((prev) => ({
          ...prev,
          suppliers: prev.suppliers.map((s) =>
            s.id === normalizedInput.id ? { ...s, ...normalizedInput } : s
          ),
          auditLogs: [
            {
              id: `aud-${Date.now()}`,
              shopId: prev.settings.shopId,
              timestamp: nowIso,
              userId: activeUser.id,
              userName: activeUser.name,
              userRole: activeUser.role,
              action: 'UPDATE_SUPPLIER',
              entityType: 'SUPPLIER',
              entityId: normalizedInput.id!,
              summary: `Updated supplier ${normalizedInput.name}`,
            },
            ...prev.auditLogs,
          ],
        }));
        if (!saveRes.ok) {
          return { ok: false as const, error: saveRes.error };
        }
      } else {
        const newSup: Supplier = {
          ...normalizedInput,
          id: `sup-${Date.now()}`,
          shopId: state.settings.shopId,
          isDemoData: state.settings.isDemoDataset,
        };
        const saveRes = commitState((prev) => ({
          ...prev,
          suppliers: [newSup, ...prev.suppliers],
          auditLogs: [
            {
              id: `aud-${Date.now()}`,
              shopId: prev.settings.shopId,
              timestamp: nowIso,
              userId: activeUser.id,
              userName: activeUser.name,
              userRole: activeUser.role,
              action: 'CREATE_SUPPLIER',
              entityType: 'SUPPLIER',
              entityId: newSup.id,
              summary: `Added supplier ${newSup.name}`,
            },
            ...prev.auditLogs,
          ],
        }));
        if (!saveRes.ok) {
          return { ok: false as const, error: saveRes.error };
        }
      }
      return { ok: true as const };
    },
    [activeUser, can, commitState, state.settings.isDemoDataset, state.settings.shopId, state.suppliers]
  );

  const updateSettings = useCallback(
    (patch: Partial<ShopSettings>) => {
      if (!can('EDIT_SETTINGS')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot modify shop configuration.` };
      }
      const nowIso = new Date().toISOString();
      const saveRes = commitState((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            shopId: prev.settings.shopId,
            timestamp: nowIso,
            userId: activeUser.id,
            userName: activeUser.name,
            userRole: activeUser.role,
            action: 'UPDATE_SETTINGS',
            entityType: 'SETTINGS',
            entityId: prev.settings.shopId,
            summary: 'Updated Canadian shop configuration / tax / units settings',
          },
          ...prev.auditLogs,
        ],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }
      return { ok: true as const };
    },
    [activeUser, can, commitState]
  );

  const addLocation = useCallback(
    (loc: Omit<ShopLocation, 'id' | 'shopId'>) => {
      if (!can('EDIT_SETTINGS')) {
        return { ok: false as const, error: `Role "${activeUser.role}" cannot add shop locations.` };
      }
      if (!loc.name.trim() || !loc.code.trim()) {
        return { ok: false as const, error: 'Location name and code are required.' };
      }
      const newLoc: ShopLocation = {
        ...loc,
        id: `loc-${Date.now()}`,
        shopId: state.settings.shopId,
      };
      const saveRes = commitState((prev) => ({
        ...prev,
        locations: [...prev.locations, newLoc],
      }));
      if (!saveRes.ok) {
        return { ok: false as const, error: saveRes.error };
      }
      return { ok: true as const };
    },
    [activeUser.role, can, commitState, state.settings.shopId]
  );

  const resetDemoData = useCallback(() => {
    if (!can('EDIT_SETTINGS')) {
      return {
        ok: false as const,
        error: `Role "${activeUser.role}" does not have EDIT_SETTINGS permission to reset demo data.`,
      };
    }
    const fresh = createDemoState();
    const saveRes = commitState(fresh);
    if (!saveRes.ok) {
      return { ok: false as const, error: saveRes.error };
    }
    return { ok: true as const };
  }, [activeUser.role, can, commitState]);

  const retryStorageSave = useCallback(() => {
    if (crossTabConflictRef.current) {
      return {
        ok: false as const,
        error:
          'Changes not saved — another browser tab updated the ledger. Reload latest data first.',
      };
    }
    const saveRes = persistStateToStorage(stateRef.current);
    if (!saveRes.ok) {
      setStorageError(saveRes.error);
      return { ok: false as const, error: saveRes.error };
    }
    lastWrittenRawRef.current = saveRes.serialized;
    setStorageError(null);
    return { ok: true as const };
  }, []);

  const reloadFromStorage = useCallback(() => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : 'storage unavailable';
      const msg = `Changes not saved — storage full/unavailable (${detail}).`;
      setStorageError(msg);
      return { ok: false as const, error: msg };
    }

    if (raw === null) {
      const fresh = createDemoState();
      const saveRes = persistStateToStorage(fresh);
      lastWrittenRawRef.current = saveRes.ok ? saveRes.serialized : null;
      stateRef.current = fresh;
      crossTabConflictRef.current = false;
      setCrossTabConflict(false);
      setRecoveryInfo(null);
      setStorageError(saveRes.ok ? null : saveRes.error);
      setState(fresh);
      return saveRes.ok
        ? { ok: true as const }
        : { ok: false as const, error: saveRes.error };
    }

    const validation = parseAndValidateStoredState(raw);
    if (!validation.valid) {
      backupCorruptRawState(raw);
      crossTabConflictRef.current = false;
      setCrossTabConflict(false);
      setRecoveryInfo({
        error: validation.error,
        backupKey: BACKUP_STORAGE_KEY,
        rawPayload: raw,
      });
      return { ok: false as const, error: validation.error };
    }

    lastWrittenRawRef.current = raw;
    stateRef.current = validation.state;
    crossTabConflictRef.current = false;
    setCrossTabConflict(false);
    setRecoveryInfo(null);
    setStorageError(null);
    setState(validation.state);
    return { ok: true as const };
  }, []);

  const recoverResetToDemo = useCallback(() => {
    const fresh = createDemoState();
    const saveRes = persistStateToStorage(fresh);
    if (!saveRes.ok) {
      setStorageError(saveRes.error);
      return { ok: false as const, error: saveRes.error };
    }
    lastWrittenRawRef.current = saveRes.serialized;
    stateRef.current = fresh;
    crossTabConflictRef.current = false;
    setCrossTabConflict(false);
    setRecoveryInfo(null);
    setStorageError(null);
    setState(fresh);
    return { ok: true as const };
  }, []);

  const exportRawRecoveryState = useCallback(() => {
    let raw = recoveryInfo?.rawPayload ?? '';
    if (!raw) {
      try {
        raw =
          window.localStorage.getItem(BACKUP_STORAGE_KEY) ??
          window.localStorage.getItem(STORAGE_KEY) ??
          JSON.stringify(stateRef.current, null, 2);
      } catch {
        raw = JSON.stringify(stateRef.current, null, 2);
      }
    }
    downloadTextFile(
      'bayledger-state-backup.json',
      raw,
      'application/json;charset=utf-8;'
    );
  }, [recoveryInfo]);

  const getOnOrderQty = useCallback(
    (productId: string) => getQuantityOnOrder(productId, state.purchaseOrders),
    [state.purchaseOrders]
  );

  const getAvailableQty = useCallback((product: Product) => getAvailableQuantity(product), []);

  const value = useMemo<InventoryContextValue>(
    () => ({
      state,
      activeUser,
      visibleProducts,
      storageError,
      crossTabConflict,
      recoveryInfo,
      can,
      setActiveUser,
      setActiveLocation,
      addProduct,
      updateProduct,
      archiveProduct,
      importProductsBatch,
      recordMovement,
      createPurchaseOrder,
      transitionPoStatus,
      receivePoQuantities,
      addOrUpdateSupplier,
      updateSettings,
      addLocation,
      resetDemoData,
      retryStorageSave,
      reloadFromStorage,
      recoverResetToDemo,
      exportRawRecoveryState,
      getOnOrderQty,
      getAvailableQty,
    }),
    [
      state,
      activeUser,
      visibleProducts,
      storageError,
      crossTabConflict,
      recoveryInfo,
      can,
      setActiveUser,
      setActiveLocation,
      addProduct,
      updateProduct,
      archiveProduct,
      importProductsBatch,
      recordMovement,
      createPurchaseOrder,
      transitionPoStatus,
      receivePoQuantities,
      addOrUpdateSupplier,
      updateSettings,
      addLocation,
      resetDemoData,
      retryStorageSave,
      reloadFromStorage,
      recoverResetToDemo,
      exportRawRecoveryState,
      getOnOrderQty,
      getAvailableQty,
    ]
  );

  return <InventoryContext.Provider value={value}>{children}</InventoryContext.Provider>;
};

export function useInventoryStore(): InventoryContextValue {
  const ctx = useContext(InventoryContext);
  if (!ctx) {
    throw new Error('useInventoryStore must be used inside InventoryProvider');
  }
  return ctx;
}
