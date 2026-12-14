import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  CANADIAN_POSTAL_REGEX,
  canPerformAction,
  formatCanadianPostalCode,
  PermissionAction,
  PROVINCIAL_TAX_PRESETS,
} from '../data/canadianConfig';
import { createDemoState } from '../data/demoData';
import { downloadTextFile } from '../services/csvUtils';
import {
  applyStockMovement,
  createUniqueId,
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
  PartCategory,
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderStatus,
  ShopLocation,
  ShopSettings,
  ShopUser,
  StockMovement,
  Supplier,
  UnitOfMeasure,
} from '../types/inventory';

const VALID_PRODUCT_CATEGORIES: ReadonlySet<PartCategory> = new Set([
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
]);

const VALID_PRODUCT_UNITS: ReadonlySet<UnitOfMeasure> = new Set([
  'Each',
  'Set',
  'Pair',
  'Litre',
  'Quart',
  'Jug (3.78L)',
  'Drum (205L)',
  'Box',
]);

export const MAX_TAX_RATE = 0.3;
const MAX_IDEMPOTENCY_HISTORY = 250;

export function makeUniqueId(prefix: string): string {
  return createUniqueId(prefix);
}

function getLatestActiveUser(latest: AppState): ShopUser {
  return latest.users.find((u) => u.id === latest.activeUserId) ?? latest.users[0];
}

function withRecordedIdempotencyKey(
  existing: Record<string, string> | undefined,
  key: string | undefined,
  entityId: string
): Record<string, string> | undefined {
  const trimmed = key?.trim();
  if (!trimmed) return existing;
  const entries = Object.entries(existing ?? {}).filter(([k]) => k !== trimmed);
  entries.push([trimmed, entityId]);
  if (entries.length > MAX_IDEMPOTENCY_HISTORY) {
    entries.splice(0, entries.length - MAX_IDEMPOTENCY_HISTORY);
  }
  return Object.fromEntries(entries);
}

function allocateNextPoNumber(latest: AppState): {
  poNumber: string;
  nextPoNumberByYear: Record<string, number>;
} {
  const year = new Date().getFullYear();
  const yearKey = String(year);
  const prefix = `PO-${year}-`;
  const existingSet = new Set(latest.purchaseOrders.map((po) => po.poNumber.toUpperCase()));

  let maxSeqFromPos = 0;
  for (const po of latest.purchaseOrders) {
    const match = /^PO-(\d{4})-(\d+)$/i.exec(po.poNumber.trim());
    if (!match) continue;
    if (Number(match[1]) === year) {
      const seq = Number(match[2]);
      if (Number.isFinite(seq) && seq > maxSeqFromPos) {
        maxSeqFromPos = seq;
      }
    }
  }

  const storedCounter = latest.nextPoNumberByYear?.[yearKey] ?? 1;
  let nextSeq = Math.max(storedCounter, maxSeqFromPos + 1);
  while (existingSet.has(`${prefix}${String(nextSeq).padStart(3, '0')}`)) {
    nextSeq += 1;
  }

  return {
    poNumber: `${prefix}${String(nextSeq).padStart(3, '0')}`,
    nextPoNumberByYear: {
      ...(latest.nextPoNumberByYear ?? {}),
      [yearKey]: nextSeq + 1,
    },
  };
}

export function isValidExpectedDeliveryDate(value: string): boolean {
  const trimmed = value.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return (
      d.getUTCFullYear() === year &&
      d.getUTCMonth() === month - 1 &&
      d.getUTCDate() === day
    );
  }
  const isoTimestampMatch = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(
    trimmed
  );
  if (isoTimestampMatch) {
    const year = Number(isoTimestampMatch[1]);
    const month = Number(isoTimestampMatch[2]);
    const day = Number(isoTimestampMatch[3]);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    ) {
      return false;
    }
    return !Number.isNaN(Date.parse(trimmed));
  }
  return false;
}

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
  idempotencyKey?: string;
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
  updateProduct: (id: string, patch: Partial<CreateProductInput> & { status?: Product['status']; shopId?: string }) => { ok: true } | { ok: false; error: string };
  archiveProduct: (id: string, targetStatus?: 'Archived' | 'Active') => { ok: true } | { ok: false; error: string };
  importProductsBatch: (
    items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[]
  ) => { ok: true; count: number; noOp?: boolean; message?: string } | { ok: false; error: string };
  recordMovement: (
    input: RecordMovementInput
  ) => { ok: true; noOp?: boolean; message?: string } | { ok: false; error: string };
  createPurchaseOrder: (
    input: CreatePoInput
  ) => { ok: true; po: PurchaseOrder; noOp?: boolean; message?: string } | { ok: false; error: string };
  transitionPoStatus: (poId: string, nextStatus: PurchaseOrderStatus) => { ok: true } | { ok: false; error: string };
  cancelPoRemainder: (
    poId: string
  ) => { ok: true; cancelledUnits: number; releasedValueCad: number } | { ok: false; error: string };
  receivePoQuantities: (
    poId: string,
    receivedByLine: Record<string, number>,
    idempotencyKey?: string
  ) =>
    | { ok: true; noOp?: boolean; message?: string; skippedArchivedSkus?: string[] }
    | { ok: false; error: string };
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

  type MutationPlan<T> =
    | { ok: true; nextState: AppState; result: T; skipPersist?: boolean }
    | { ok: false; error: string };

  const runMutation = useCallback(
    <T extends Record<string, unknown>>(
      buildPlan: (latest: AppState) => MutationPlan<T>
    ): ({ ok: true } & T) | { ok: false; error: string } => {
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

      const latest = stateRef.current;
      const plan = buildPlan(latest);
      if (!plan.ok) {
        return { ok: false, error: plan.error };
      }
      if (plan.skipPersist) {
        return { ok: true, ...plan.result };
      }

      const saveRes = persistStateToStorage(plan.nextState);
      if (!saveRes.ok) {
        setStorageError(saveRes.error);
        return { ok: false, error: saveRes.error };
      }

      lastWrittenRawRef.current = saveRes.serialized;
      stateRef.current = plan.nextState;
      setStorageError(null);
      setState(() => plan.nextState);
      return { ok: true, ...plan.result };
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
      runMutation((latest) => ({
        ok: true,
        nextState: { ...latest, activeUserId: userId },
        result: {},
      }));
    },
    [runMutation]
  );

  const setActiveLocation = useCallback(
    (locationId: string) => {
      runMutation((latest) => ({
        ok: true,
        nextState: { ...latest, activeLocationId: locationId },
        result: {},
      }));
    },
    [runMutation]
  );

  const addProduct = useCallback(
    (input: CreateProductInput) =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'EDIT_PRODUCT')) {
          return { ok: false, error: `Role "${user.role}" cannot create inventory SKUs.` };
        }
        const skuTrimmed = (input.sku ?? '').trim().toUpperCase();
        const nameTrimmed = (input.name ?? '').trim();
        if (!skuTrimmed || !nameTrimmed) {
          return { ok: false, error: 'Product name and SKU are required.' };
        }
        if (latest.products.some((p) => p.sku.trim().toUpperCase() === skuTrimmed)) {
          return { ok: false, error: `SKU "${skuTrimmed}" already exists in the ledger.` };
        }
        if (!VALID_PRODUCT_CATEGORIES.has(input.category)) {
          return { ok: false, error: `Invalid category "${String(input.category)}".` };
        }
        if (!VALID_PRODUCT_UNITS.has(input.unitOfMeasure)) {
          return { ok: false, error: `Invalid unit of measure "${String(input.unitOfMeasure)}".` };
        }
        if (!input.supplierId || !latest.suppliers.some((s) => s.id === input.supplierId)) {
          return { ok: false, error: `Unknown supplier "${String(input.supplierId)}".` };
        }
        if (!input.locationId || !latest.locations.some((l) => l.id === input.locationId)) {
          return { ok: false, error: `Unknown shop location "${String(input.locationId)}".` };
        }
        const validation = validateProductValues(input);
        if (!validation.valid) {
          return { ok: false, error: validation.error };
        }
        if (
          isDiscreteUnit(input.unitOfMeasure) &&
          (!Number.isInteger(input.quantityOnHand) || !Number.isInteger(input.reservedQuantity))
        ) {
          return {
            ok: false,
            error: `Initial on-hand and reserved quantities for unit "${input.unitOfMeasure}" must be whole numbers.`,
          };
        }

        const nowIso = new Date().toISOString();
        const newProduct: Product = {
          ...input,
          id: createUniqueId('prd'),
          shopId: latest.settings.shopId,
          sku: skuTrimmed,
          name: nameTrimmed,
          status: 'Active',
          createdAt: nowIso,
          updatedAt: nowIso,
          isDemoData: latest.settings.isDemoDataset,
        };

        const auditEntry = {
          id: createUniqueId('aud'),
          shopId: latest.settings.shopId,
          timestamp: nowIso,
          userId: user.id,
          userName: user.name,
          userRole: user.role,
          action: 'CREATE_PRODUCT',
          entityType: 'PRODUCT' as const,
          entityId: newProduct.id,
          summary: `Added SKU ${newProduct.sku} (${newProduct.name}) with ${newProduct.quantityOnHand} on hand`,
        };

        const initialMovements =
          newProduct.quantityOnHand > 0
            ? [
                {
                  id: createUniqueId('mov'),
                  shopId: latest.settings.shopId,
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
                  userId: user.id,
                  userName: user.name,
                  reason: 'Initial SKU opening physical count',
                  referenceType: 'CYCLE_COUNT' as const,
                  referenceCode: 'OPENING-COUNT',
                  isDemoData: latest.settings.isDemoDataset,
                },
              ]
            : [];

        return {
          ok: true,
          nextState: {
            ...latest,
            products: [newProduct, ...latest.products],
            movements: [...initialMovements, ...latest.movements],
            auditLogs: [auditEntry, ...latest.auditLogs],
          },
          result: { product: newProduct },
        };
      }),
    [runMutation]
  );

  const updateProduct = useCallback(
    (
      id: string,
      patch: Partial<CreateProductInput> & { status?: Product['status']; shopId?: string }
    ) =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'EDIT_PRODUCT')) {
          return { ok: false, error: `Role "${user.role}" cannot edit product records.` };
        }
        const existing = latest.products.find((p) => p.id === id);
        if (!existing) return { ok: false, error: 'Product not found.' };

        if (patch.shopId !== undefined && patch.shopId !== existing.shopId) {
          return { ok: false, error: 'Shop ID is immutable and cannot be changed on a product.' };
        }

        if (patch.quantityOnHand !== undefined || patch.reservedQuantity !== undefined) {
          return {
            ok: false,
            error:
              'On-hand and reserved quantities cannot be edited directly; record a Stock Movement instead.',
          };
        }

        if (patch.sku !== undefined) {
          const nextSku = patch.sku.trim().toUpperCase();
          if (!nextSku) {
            return { ok: false, error: 'Product SKU is required and cannot be blank.' };
          }
          if (nextSku !== existing.sku.trim().toUpperCase()) {
            return {
              ok: false,
              error: `SKU "${existing.sku}" is locked after creation and cannot be changed to "${nextSku}".`,
            };
          }
        }

        if (patch.name !== undefined && !patch.name.trim()) {
          return { ok: false, error: 'Product name is required and cannot be blank.' };
        }

        if (patch.category !== undefined && !VALID_PRODUCT_CATEGORIES.has(patch.category)) {
          return { ok: false, error: `Invalid category "${String(patch.category)}".` };
        }

        if (patch.supplierId !== undefined) {
          if (!patch.supplierId.trim() || !latest.suppliers.some((s) => s.id === patch.supplierId)) {
            return { ok: false, error: `Unknown supplier "${String(patch.supplierId)}".` };
          }
        }

        if (patch.locationId !== undefined) {
          if (!patch.locationId.trim() || !latest.locations.some((l) => l.id === patch.locationId)) {
            return { ok: false, error: `Unknown shop location "${String(patch.locationId)}".` };
          }
          if (patch.locationId !== existing.locationId) {
            const existingLocCode =
              latest.locations.find((loc) => loc.id === existing.locationId)?.code ?? existing.locationId;
            return {
              ok: false,
              error: `Cannot change shop location for ${existing.sku} in this single-quantity prototype (each SKU tracks one quantity at one shop location: ${existingLocCode}). Adjust stock out and create a SKU at the target location, or use Shelf / Bin Change to relabel its storage bin within ${existingLocCode}.`,
            };
          }
        }

        const nextUnit = patch.unitOfMeasure ?? existing.unitOfMeasure;
        if (patch.unitOfMeasure !== undefined) {
          if (!VALID_PRODUCT_UNITS.has(patch.unitOfMeasure)) {
            return {
              ok: false,
              error: `Invalid unit of measure "${String(patch.unitOfMeasure)}".`,
            };
          }
          if (patch.unitOfMeasure !== existing.unitOfMeasure) {
            const hasMovements = latest.movements.some((m) => m.productId === id);
            if (hasMovements) {
              return {
                ok: false,
                error: `Cannot change unit of measure for ${existing.sku} ("${existing.unitOfMeasure}" -> "${patch.unitOfMeasure}") while movement history exists.`,
              };
            }
            if (
              isDiscreteUnit(nextUnit) &&
              (!Number.isInteger(existing.quantityOnHand) || !Number.isInteger(existing.reservedQuantity))
            ) {
              return {
                ok: false,
                error: `Cannot switch unit to "${nextUnit}" while fractional on-hand or reserved quantities remain.`,
              };
            }
          }
        }

        if (patch.status !== undefined) {
          if (patch.status !== 'Active' && patch.status !== 'Archived') {
            return { ok: false, error: `Invalid product status "${String(patch.status)}".` };
          }
          if (patch.status === 'Archived' && existing.reservedQuantity > 0) {
            return {
              ok: false,
              error: `Cannot archive ${existing.sku}: ${existing.reservedQuantity} unit(s) are currently reserved. Release or consume reservations first.`,
            };
          }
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
          return { ok: false, error: validation.error };
        }

        const oldCost = existing.purchaseCostCad;
        const newCost = candidate.purchaseCostCad;
        const costChanged = Math.abs(newCost - oldCost) > 1e-9;
        const oldValuation = Math.round(existing.quantityOnHand * oldCost * 100) / 100;
        const newValuation = Math.round(existing.quantityOnHand * newCost * 100) / 100;
        const valuationDelta = Math.round((newValuation - oldValuation) * 100) / 100;
        const deltaSign = valuationDelta >= 0 ? '+' : '-';

        const auditSummary = costChanged
          ? `Updated ${existing.sku} · Cost revaluation $${oldCost.toFixed(2)} → $${newCost.toFixed(2)} CAD (inventory valuation impact ${deltaSign}$${Math.abs(valuationDelta).toFixed(2)} CAD across ${existing.quantityOnHand} unit(s): $${oldValuation.toFixed(2)} → $${newValuation.toFixed(2)} CAD)`
          : `Updated metadata/thresholds for ${existing.sku}`;

        const nowIso = new Date().toISOString();
        return {
          ok: true,
          nextState: {
            ...latest,
            products: latest.products.map((p) => {
              if (p.id !== id) return p;
              return {
                ...p,
                ...patch,
                id: p.id,
                shopId: p.shopId,
                sku: p.sku.trim().toUpperCase(),
                name: patch.name !== undefined ? patch.name.trim() : p.name,
                locationId: p.locationId,
                quantityOnHand: p.quantityOnHand,
                reservedQuantity: p.reservedQuantity,
                updatedAt: nowIso,
              };
            }),
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'UPDATE_PRODUCT',
                entityType: 'PRODUCT',
                entityId: id,
                summary: auditSummary,
              },
              ...latest.auditLogs,
            ],
          },
          result: {},
        };
      }),
    [runMutation]
  );

  const archiveProduct = useCallback(
    (id: string, targetStatus: 'Archived' | 'Active' = 'Archived') =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'ARCHIVE_PRODUCT')) {
          return { ok: false, error: `Role "${user.role}" cannot archive products.` };
        }
        const existing = latest.products.find((p) => p.id === id);
        if (!existing) return { ok: false, error: 'Product not found.' };

        if (targetStatus !== 'Archived' && targetStatus !== 'Active') {
          return { ok: false, error: `Invalid target status "${String(targetStatus)}".` };
        }
        if (targetStatus === 'Archived' && existing.reservedQuantity > 0) {
          return {
            ok: false,
            error: `Cannot archive ${existing.sku}: ${existing.reservedQuantity} unit(s) remain reserved. Release or consume reservations first.`,
          };
        }
        if (existing.status === targetStatus) {
          return { ok: true, skipPersist: true, nextState: latest, result: {} };
        }

        const nowIso = new Date().toISOString();
        return {
          ok: true,
          nextState: {
            ...latest,
            products: latest.products.map((p) =>
              p.id === id ? { ...p, status: targetStatus, updatedAt: nowIso } : p
            ),
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: targetStatus === 'Archived' ? 'ARCHIVE_PRODUCT' : 'RESTORE_PRODUCT',
                entityType: 'PRODUCT',
                entityId: id,
                summary: `${targetStatus === 'Archived' ? 'Archived' : 'Restored'} SKU ${existing.sku}`,
              },
              ...latest.auditLogs,
            ],
          },
          result: {},
        };
      }),
    [runMutation]
  );

  const importProductsBatch = useCallback(
    (items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[]) =>
      runMutation<{ count: number; noOp?: boolean; message?: string }>((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'IMPORT_CSV')) {
          return { ok: false, error: `Role "${user.role}" cannot import CSV inventories.` };
        }
        if (items.length === 0) {
          return { ok: false, error: 'No product rows provided for import.' };
        }
        const nowIso = new Date().toISOString();
        const existingSkus = new Set(latest.products.map((p) => p.sku.trim().toUpperCase()));
        const newProducts: Product[] = [];
        const openingMovements: StockMovement[] = [];
        let skippedDuplicates = 0;

        for (const item of items) {
          const sku = (item.sku ?? '').trim().toUpperCase();
          const name = (item.name ?? '').trim();
          if (!sku || !name) {
            return { ok: false, error: 'Every imported product must include a valid SKU and Name.' };
          }
          if (!VALID_PRODUCT_CATEGORIES.has(item.category)) {
            return { ok: false, error: `SKU ${sku}: Invalid category "${String(item.category)}".` };
          }
          if (!VALID_PRODUCT_UNITS.has(item.unitOfMeasure)) {
            return {
              ok: false,
              error: `SKU ${sku}: Invalid unit of measure "${String(item.unitOfMeasure)}".`,
            };
          }
          if (!item.supplierId || !latest.suppliers.some((s) => s.id === item.supplierId)) {
            return {
              ok: false,
              error: `SKU ${sku}: Unknown supplier "${String(item.supplierId)}".`,
            };
          }
          if (!item.locationId || !latest.locations.some((l) => l.id === item.locationId)) {
            return {
              ok: false,
              error: `SKU ${sku}: Unknown shop location "${String(item.locationId)}".`,
            };
          }
          if (item.status !== 'Active' && item.status !== 'Archived') {
            return {
              ok: false,
              error: `SKU ${sku}: Invalid product status "${String(item.status)}".`,
            };
          }
          if (item.status === 'Archived' && item.reservedQuantity > 0) {
            return {
              ok: false,
              error: `SKU ${sku}: Cannot import an Archived product with reserved units (${item.reservedQuantity}).`,
            };
          }
          const validation = validateProductValues(item);
          if (!validation.valid) {
            return { ok: false, error: `SKU ${sku}: ${validation.error}` };
          }
          if (
            isDiscreteUnit(item.unitOfMeasure) &&
            (!Number.isInteger(item.quantityOnHand) || !Number.isInteger(item.reservedQuantity))
          ) {
            return {
              ok: false,
              error: `SKU ${sku}: Quantities for "${item.unitOfMeasure}" must be whole numbers.`,
            };
          }
          if (existingSkus.has(sku)) {
            skippedDuplicates += 1;
            continue;
          }
          existingSkus.add(sku);
          const created: Product = {
            ...item,
            id: createUniqueId('prd'),
            shopId: latest.settings.shopId,
            sku,
            name,
            createdAt: nowIso,
            updatedAt: nowIso,
            isDemoData: latest.settings.isDemoDataset,
          };
          newProducts.push(created);

          if (created.quantityOnHand > 0) {
            openingMovements.push({
              id: createUniqueId('mov'),
              shopId: latest.settings.shopId,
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
              userId: user.id,
              userName: user.name,
              reason: 'Initial SKU opening physical count (CSV import)',
              referenceType: 'CYCLE_COUNT',
              referenceCode: 'CSV-IMPORT',
              isDemoData: latest.settings.isDemoDataset,
            });
          }
        }

        if (newProducts.length === 0) {
          return {
            ok: true,
            skipPersist: true,
            nextState: latest,
            result: {
              count: 0,
              noOp: true,
              message: `Duplicate import skipped (no-op): ${skippedDuplicates} SKU(s) already exist in the ledger.`,
            },
          };
        }

        return {
          ok: true,
          nextState: {
            ...latest,
            products: [...newProducts, ...latest.products],
            movements: [...openingMovements, ...latest.movements],
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'CSV_IMPORT',
                entityType: 'IMPORT',
                entityId: createUniqueId('csv'),
                summary: `Imported ${newProducts.length} new SKU(s) via CSV (${openingMovements.length} opening stock movement(s))`,
              },
              ...latest.auditLogs,
            ],
          },
          result: { count: newProducts.length, noOp: false },
        };
      }),
    [runMutation]
  );

  const recordMovement = useCallback(
    (input: RecordMovementInput) =>
      runMutation<{ noOp?: boolean; message?: string }>((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'RECORD_MOVEMENT')) {
          return { ok: false, error: `Role "${user.role}" cannot record stock movements.` };
        }
        if (
          (input.type === 'STOCK_ADJUSTMENT' || input.type === 'DAMAGED_WRITEOFF') &&
          !canPerformAction(user.role, 'ADJUST_STOCK')
        ) {
          return {
            ok: false,
            error: `Role "${user.role}" requires manager approval to post adjustments or write-offs.`,
          };
        }

        const idemKey = input.idempotencyKey?.trim();
        if (idemKey && latest.processedIdempotencyKeys?.[idemKey]) {
          return {
            ok: true,
            skipPersist: true,
            nextState: latest,
            result: {
              noOp: true,
              message: 'Duplicate submission ignored (no-op): stock movement was already posted.',
            },
          };
        }

        const result = applyStockMovement(latest, input);
        if ('error' in result) {
          return { ok: false, error: result.error };
        }

        return {
          ok: true,
          nextState: {
            ...result.nextState,
            processedIdempotencyKeys: withRecordedIdempotencyKey(
              latest.processedIdempotencyKeys,
              idemKey,
              result.movement.id
            ),
          },
          result: { noOp: false },
        };
      }),
    [runMutation]
  );

  const createPurchaseOrder = useCallback(
    (input: CreatePoInput) =>
      runMutation<{ po: PurchaseOrder; noOp?: boolean; message?: string }>((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'CREATE_PO')) {
          return { ok: false, error: `Role "${user.role}" cannot create purchase orders.` };
        }

        const idemKey = input.idempotencyKey?.trim();
        const existingPoId = idemKey ? latest.processedIdempotencyKeys?.[idemKey] : undefined;
        if (existingPoId) {
          const existingPo = latest.purchaseOrders.find((p) => p.id === existingPoId);
          if (existingPo) {
            return {
              ok: true,
              skipPersist: true,
              nextState: latest,
              result: {
                po: existingPo,
                noOp: true,
                message: `Duplicate submission ignored (no-op): ${existingPo.poNumber} was already created.`,
              },
            };
          }
        }

        const supplier = latest.suppliers.find((s) => s.id === input.supplierId);
        if (!supplier) {
          return { ok: false, error: 'Please select a valid supplier.' };
        }
        const poLocation = latest.locations.find((loc) => loc.id === input.locationId);
        if (!poLocation) {
          return { ok: false, error: 'Please select a valid receiving location.' };
        }
        if (
          !input.expectedDeliveryDate?.trim() ||
          !isValidExpectedDeliveryDate(input.expectedDeliveryDate)
        ) {
          return {
            ok: false,
            error: 'Expected delivery date must be a valid calendar date (YYYY-MM-DD).',
          };
        }
        if (input.lines.length === 0) {
          return { ok: false, error: 'Purchase order must include at least one line item.' };
        }

        const lines: PurchaseOrderLine[] = [];
        const seenProductIds = new Set<string>();

        for (let i = 0; i < input.lines.length; i++) {
          const l = input.lines[i];
          const lineNum = i + 1;

          if (!l.productId || !l.productId.trim()) {
            return { ok: false, error: `Line ${lineNum}: Please select a product SKU.` };
          }
          const prod = latest.products.find((p) => p.id === l.productId);
          if (!prod) {
            return {
              ok: false,
              error: `Line ${lineNum}: Unknown product (${l.productId}) not found in inventory ledger.`,
            };
          }
          if (prod.status === 'Archived') {
            return {
              ok: false,
              error: `Line ${lineNum} (${prod.sku}): Archived products cannot be added to a purchase order.`,
            };
          }
          if (seenProductIds.has(prod.id)) {
            return {
              ok: false,
              error: `Line ${lineNum} (${prod.sku}): Duplicate line for the same product. Please combine duplicate lines into one.`,
            };
          }
          seenProductIds.add(prod.id);

          if (prod.supplierId !== supplier.id) {
            const prodSupplierName =
              latest.suppliers.find((s) => s.id === prod.supplierId)?.name ?? 'another supplier';
            return {
              ok: false,
              error: `Line ${lineNum} (${prod.sku}): Product supplier (${prodSupplierName}) differs from PO supplier (${supplier.name}).`,
            };
          }
          if (prod.locationId !== input.locationId) {
            const prodLocCode =
              latest.locations.find((loc) => loc.id === prod.locationId)?.code ?? prod.locationId;
            return {
              ok: false,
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
              ok: false,
              error: `Line ${lineNum} (${prod.sku}): Order quantity must be > 0 and <= ${MAX_QUANTITY.toLocaleString('en-CA')}.`,
            };
          }
          if (isDiscreteUnit(prod.unitOfMeasure) && !Number.isInteger(l.orderedQty)) {
            return {
              ok: false,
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
              ok: false,
              error: `Line ${lineNum} (${prod.sku}): Unit cost (CAD) must be between 0 and ${MAX_COST_CAD.toLocaleString('en-CA')} CAD.`,
            };
          }
          if (!Number.isFinite(l.orderedQty * l.unitCostCad)) {
            return {
              ok: false,
              error: `Line ${lineNum} (${prod.sku}): Line subtotal overflows finite currency range.`,
            };
          }

          lines.push({
            id: createUniqueId('pol'),
            productId: prod.id,
            sku: prod.sku,
            productName: prod.name,
            orderedQty: l.orderedQty,
            receivedQty: 0,
            unitCostCad: l.unitCostCad,
          });
        }

        const nowIso = new Date().toISOString();
        const { poNumber, nextPoNumberByYear } = allocateNextPoNumber(latest);
        const po: PurchaseOrder = {
          id: createUniqueId('po'),
          shopId: latest.settings.shopId,
          locationId: input.locationId,
          poNumber,
          supplierId: supplier.id,
          supplierName: supplier.name,
          status: 'Draft',
          createdAt: nowIso,
          expectedDeliveryDate: input.expectedDeliveryDate.trim(),
          notes: input.notes.trim(),
          taxRate: latest.settings.taxConfig.totalRate,
          taxConfig: { ...latest.settings.taxConfig },
          lines,
          createdBy: user.name,
          source: input.source,
          isDemoData: latest.settings.isDemoDataset,
        };

        return {
          ok: true,
          nextState: {
            ...latest,
            nextPoNumberByYear,
            processedIdempotencyKeys: withRecordedIdempotencyKey(
              latest.processedIdempotencyKeys,
              idemKey,
              po.id
            ),
            purchaseOrders: [po, ...latest.purchaseOrders],
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'CREATE_PO_DRAFT',
                entityType: 'PURCHASE_ORDER',
                entityId: po.id,
                summary: `Created Draft ${po.poNumber} for ${supplier.name} (${lines.length} line items)`,
              },
              ...latest.auditLogs,
            ],
          },
          result: { po, noOp: false },
        };
      }),
    [runMutation]
  );

  const transitionPoStatus = useCallback(
    (poId: string, nextStatus: PurchaseOrderStatus) =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (
          (nextStatus === 'Approved' || nextStatus === 'Ordered' || nextStatus === 'Cancelled') &&
          !canPerformAction(user.role, 'APPROVE_PO')
        ) {
          return {
            ok: false,
            error: `Role "${user.role}" cannot approve or submit purchase orders.`,
          };
        }
        const existing = latest.purchaseOrders.find((p) => p.id === poId);
        if (!existing) return { ok: false, error: 'Purchase order not found.' };

        if (nextStatus === 'Partially Received' || nextStatus === 'Received') {
          return {
            ok: false,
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
            ok: false,
            error: `Illegal status transition for ${existing.poNumber}: "${existing.status}" cannot change to "${nextStatus}".`,
          };
        }

        const nowIso = new Date().toISOString();
        return {
          ok: true,
          nextState: {
            ...latest,
            purchaseOrders: latest.purchaseOrders.map((p) => {
              if (p.id !== poId) return p;
              return {
                ...p,
                status: nextStatus,
                approvedAt: nextStatus === 'Approved' ? nowIso : p.approvedAt,
                approvedBy: nextStatus === 'Approved' ? user.name : p.approvedBy,
                orderedAt: nextStatus === 'Ordered' ? nowIso : p.orderedAt,
              };
            }),
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: `PO_STATUS_${nextStatus.toUpperCase()}`,
                entityType: 'PURCHASE_ORDER',
                entityId: poId,
                summary: `Updated ${existing.poNumber} status: ${existing.status} → ${nextStatus}`,
              },
              ...latest.auditLogs,
            ],
          },
          result: {},
        };
      }),
    [runMutation]
  );

  const cancelPoRemainder = useCallback(
    (poId: string) =>
      runMutation<{ cancelledUnits: number; releasedValueCad: number }>((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'APPROVE_PO')) {
          return {
            ok: false,
            error: `Role "${user.role}" cannot cancel remaining purchase order quantities.`,
          };
        }
        const existing = latest.purchaseOrders.find((p) => p.id === poId);
        if (!existing) return { ok: false, error: 'Purchase order not found.' };
        if (existing.status !== 'Partially Received') {
          return {
            ok: false,
            error: `Cancel Remainder is only available for "Partially Received" purchase orders (current status: "${existing.status}").`,
          };
        }

        const cancelledDetails: string[] = [];
        let cancelledUnits = 0;
        let releasedPreTaxCents = 0;
        const keptLines: PurchaseOrderLine[] = [];

        for (const line of existing.lines) {
          const rem = Math.max(0, Math.round((line.orderedQty - line.receivedQty) * 1e6) / 1e6);
          if (rem > 0) {
            cancelledUnits = Math.round((cancelledUnits + rem) * 1e6) / 1e6;
            releasedPreTaxCents += Math.round(rem * line.unitCostCad * 100);
            cancelledDetails.push(`${rem} × ${line.sku}`);
          }
          if (line.receivedQty > 0) {
            keptLines.push({
              ...line,
              orderedQty: line.receivedQty,
            });
          }
        }

        if (cancelledUnits <= 0) {
          return {
            ok: false,
            error: `${existing.poNumber} has no remaining unreceived units to cancel.`,
          };
        }

        const nowIso = new Date().toISOString();
        const releasedValueCad = releasedPreTaxCents / 100;
        const remainderNote = `Remainder cancelled (${nowIso.slice(0, 10)} by ${user.name}): ${cancelledDetails.join(', ')} (${cancelledUnits} unit(s), $${releasedValueCad.toFixed(2)} CAD pre-tax released).`;
        const nextStatus: PurchaseOrderStatus = keptLines.length > 0 ? 'Received' : 'Cancelled';

        return {
          ok: true,
          nextState: {
            ...latest,
            purchaseOrders: latest.purchaseOrders.map((p) => {
              if (p.id !== poId) return p;
              return {
                ...p,
                lines: keptLines.length > 0 ? keptLines : p.lines,
                status: nextStatus,
                receivedAt: nextStatus === 'Received' ? (p.receivedAt ?? nowIso) : p.receivedAt,
                notes: p.notes ? `${p.notes} | ${remainderNote}` : remainderNote,
              };
            }),
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'CANCEL_PO_REMAINDER',
                entityType: 'PURCHASE_ORDER',
                entityId: poId,
                summary: `Cancelled remainder on ${existing.poNumber} → ${nextStatus}: ${cancelledDetails.join(', ')} (${cancelledUnits} unit(s), $${releasedValueCad.toFixed(2)} CAD pre-tax on-order released)`,
              },
              ...latest.auditLogs,
            ],
          },
          result: { cancelledUnits, releasedValueCad },
        };
      }),
    [runMutation]
  );

  const receivePoQuantities = useCallback(
    (poId: string, receivedByLine: Record<string, number>, idempotencyKey?: string) =>
      runMutation<{ noOp?: boolean; message?: string; skippedArchivedSkus?: string[] }>((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'RECEIVE_PO')) {
          return { ok: false, error: `Role "${user.role}" cannot receive shipments.` };
        }

        const idemKey = idempotencyKey?.trim();
        if (idemKey && latest.processedIdempotencyKeys?.[idemKey]) {
          return {
            ok: true,
            skipPersist: true,
            nextState: latest,
            result: {
              noOp: true,
              message: 'Duplicate receipt ignored (no-op): shipment quantities were already posted.',
            },
          };
        }

        const existingPo = latest.purchaseOrders.find((p) => p.id === poId);
        if (!existingPo) return { ok: false, error: 'Purchase order not found.' };

        if (existingPo.status !== 'Ordered' && existingPo.status !== 'Partially Received') {
          return {
            ok: false,
            error: `Cannot receive ${existingPo.poNumber}: PO status is "${existingPo.status}". Only "Ordered" or "Partially Received" purchase orders can be received.`,
          };
        }

        const validatedQuantities: Record<string, number> = {};
        const skippedArchivedSkus: string[] = [];
        let totalRequested = 0;

        for (const line of existingPo.lines) {
          const remaining = Math.max(0, Math.round((line.orderedQty - line.receivedQty) * 1e6) / 1e6);
          const hasInput = Object.prototype.hasOwnProperty.call(receivedByLine, line.id);
          const rawQty = hasInput ? receivedByLine[line.id] : 0;

          if (!Number.isFinite(rawQty) || Number.isNaN(rawQty)) {
            return {
              ok: false,
              error: `Invalid receiving quantity for SKU ${line.sku}.`,
            };
          }
          if (rawQty < 0) {
            return {
              ok: false,
              error: `Receiving quantity for SKU ${line.sku} cannot be negative.`,
            };
          }
          if (rawQty > MAX_QUANTITY) {
            return {
              ok: false,
              error: `Receiving quantity for SKU ${line.sku} cannot exceed ${MAX_QUANTITY.toLocaleString('en-CA')}.`,
            };
          }
          if (rawQty > remaining) {
            return {
              ok: false,
              error: `Cannot receive ${rawQty} for SKU ${line.sku}; only ${remaining} unit(s) remaining on ${existingPo.poNumber}.`,
            };
          }

          if (remaining > 0 || rawQty > 0) {
            const prod = latest.products.find((p) => p.id === line.productId);
            if (!prod) {
              return {
                ok: false,
                error: `Cannot receive ${existingPo.poNumber}: SKU ${line.sku} was not found in the inventory ledger.`,
              };
            }
            if (prod.status === 'Archived') {
              if (rawQty > 0) {
                return {
                  ok: false,
                  error: `Cannot receive ${rawQty} for archived SKU ${line.sku}. Set its receiving quantity to 0 to skip it, or restore the SKU first.`,
                };
              }
              skippedArchivedSkus.push(line.sku);
            } else if (rawQty > 0 && isDiscreteUnit(prod.unitOfMeasure) && !Number.isInteger(rawQty)) {
              return {
                ok: false,
                error: `Receiving quantity for SKU ${line.sku} (${prod.unitOfMeasure}) must be a whole number.`,
              };
            }
          }

          validatedQuantities[line.id] = rawQty;
          totalRequested += rawQty;
        }

        if (totalRequested <= 0) {
          return {
            ok: false,
            error:
              skippedArchivedSkus.length > 0 &&
              existingPo.lines.every(
                (l) =>
                  l.receivedQty + 1e-6 >= l.orderedQty ||
                  skippedArchivedSkus.includes(l.sku)
              )
                ? `No receivable non-archived units entered (archived SKU(s) skipped: ${skippedArchivedSkus.join(', ')}). Use Cancel Remainder to close out unreceived archived lines.`
                : 'Enter at least one quantity to receive.',
          };
        }

        let workingState = latest;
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
              unitCostCad: line.unitCostCad,
            });
            if ('error' in moveRes) {
              return { ok: false, error: moveRes.error };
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
          return { ok: false, error: 'Enter at least one quantity to receive.' };
        }

        const allReceived = updatedLines.every((l) => l.receivedQty + 1e-6 >= l.orderedQty);
        const nextStatus: PurchaseOrderStatus = allReceived ? 'Received' : 'Partially Received';
        const nowIso = new Date().toISOString();
        const skippedNote =
          skippedArchivedSkus.length > 0
            ? ` (skipped archived SKU(s): ${skippedArchivedSkus.join(', ')})`
            : '';

        return {
          ok: true,
          nextState: {
            ...workingState,
            processedIdempotencyKeys: withRecordedIdempotencyKey(
              workingState.processedIdempotencyKeys,
              idemKey,
              poId
            ),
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
                id: createUniqueId('aud'),
                shopId: workingState.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'RECEIVE_PO',
                entityType: 'PURCHASE_ORDER',
                entityId: poId,
                summary: `Received ${totalReceivedNow} unit(s) on ${existingPo.poNumber} (${nextStatus})${skippedNote}`,
              },
              ...workingState.auditLogs,
            ],
          },
          result: {
            noOp: false,
            skippedArchivedSkus: skippedArchivedSkus.length > 0 ? skippedArchivedSkus : undefined,
          },
        };
      }),
    [runMutation]
  );

  const addOrUpdateSupplier = useCallback(
    (supplierInput: Omit<Supplier, 'id' | 'shopId' | 'isDemoData'> & { id?: string }) =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'EDIT_SUPPLIER')) {
          return { ok: false, error: `Role "${user.role}" cannot edit suppliers.` };
        }
        const trimmedName = (supplierInput.name ?? '').trim();
        if (!trimmedName) {
          return { ok: false, error: 'Supplier name is required.' };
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
            ok: false,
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
            ok: false,
            error: `Minimum order (CAD) must be between 0 and ${MAX_COST_CAD.toLocaleString('en-CA')} CAD.`,
          };
        }
        if (supplierInput.province !== undefined && !(supplierInput.province in PROVINCIAL_TAX_PRESETS)) {
          return {
            ok: false,
            error: `Invalid Canadian province/territory "${String(supplierInput.province)}".`,
          };
        }
        const isUpdate = supplierInput.id !== undefined;
        if (isUpdate && (!supplierInput.id?.trim() || !latest.suppliers.some((s) => s.id === supplierInput.id))) {
          return { ok: false, error: 'Supplier record not found.' };
        }

        const normalizedInput = {
          ...supplierInput,
          name: trimmedName,
          leadTimeDays: lead,
          minimumOrderCad: Math.round(minOrder * 100) / 100,
        };
        const nowIso = new Date().toISOString();
        if (isUpdate) {
          const targetId = normalizedInput.id!;
          return {
            ok: true,
            nextState: {
              ...latest,
              suppliers: latest.suppliers.map((s) =>
                s.id === targetId
                  ? {
                      ...s,
                      ...normalizedInput,
                      id: s.id,
                      shopId: s.shopId,
                      isDemoData: s.isDemoData,
                    }
                  : s
              ),
              auditLogs: [
                {
                  id: createUniqueId('aud'),
                  shopId: latest.settings.shopId,
                  timestamp: nowIso,
                  userId: user.id,
                  userName: user.name,
                  userRole: user.role,
                  action: 'UPDATE_SUPPLIER',
                  entityType: 'SUPPLIER',
                  entityId: targetId,
                  summary: `Updated supplier ${normalizedInput.name}`,
                },
                ...latest.auditLogs,
              ],
            },
            result: {},
          };
        }

        const newSup: Supplier = {
          ...normalizedInput,
          id: createUniqueId('sup'),
          shopId: latest.settings.shopId,
          isDemoData: latest.settings.isDemoDataset,
        };
        return {
          ok: true,
          nextState: {
            ...latest,
            suppliers: [newSup, ...latest.suppliers],
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'CREATE_SUPPLIER',
                entityType: 'SUPPLIER',
                entityId: newSup.id,
                summary: `Added supplier ${newSup.name}`,
              },
              ...latest.auditLogs,
            ],
          },
          result: {},
        };
      }),
    [runMutation]
  );

  const updateSettings = useCallback(
    (patch: Partial<ShopSettings>) =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'EDIT_SETTINGS')) {
          return { ok: false, error: `Role "${user.role}" cannot modify shop configuration.` };
        }
        if (patch.shopId !== undefined && patch.shopId !== latest.settings.shopId) {
          return { ok: false, error: 'Shop ID is immutable and cannot be modified.' };
        }
        if (patch.shopName !== undefined && !patch.shopName.trim()) {
          return { ok: false, error: 'Shop operating name cannot be blank.' };
        }
        if (patch.legalName !== undefined && !patch.legalName.trim()) {
          return { ok: false, error: 'Legal entity name cannot be blank.' };
        }
        if (patch.currency !== undefined && patch.currency !== 'CAD') {
          return { ok: false, error: 'Only CAD currency is supported.' };
        }
        if (patch.province !== undefined && !(patch.province in PROVINCIAL_TAX_PRESETS)) {
          return {
            ok: false,
            error: `Invalid Canadian province/territory "${String(patch.province)}".`,
          };
        }
        if (
          patch.postalCode !== undefined &&
          !CANADIAN_POSTAL_REGEX.test(formatCanadianPostalCode(patch.postalCode))
        ) {
          return {
            ok: false,
            error: 'Please enter a valid Canadian postal code (e.g., M3J 2K8).',
          };
        }
        const nextProvince = patch.province ?? latest.settings.province;
        const resolvedTaxConfig =
          patch.taxConfig !== undefined
            ? patch.taxConfig
            : patch.province !== undefined
            ? PROVINCIAL_TAX_PRESETS[nextProvince]
            : latest.settings.taxConfig;

        if (!resolvedTaxConfig || typeof resolvedTaxConfig !== 'object') {
          return { ok: false, error: 'Invalid tax configuration.' };
        }
        if (!(resolvedTaxConfig.province in PROVINCIAL_TAX_PRESETS)) {
          return {
            ok: false,
            error: `Invalid tax province "${String(resolvedTaxConfig.province)}".`,
          };
        }
        if (resolvedTaxConfig.province !== nextProvince) {
          return {
            ok: false,
            error: `Tax configuration province ("${resolvedTaxConfig.province}") must match shop province ("${nextProvince}").`,
          };
        }
        const rates: [string, number][] = [
          ['GST rate', resolvedTaxConfig.gstRate],
          ['PST/RST rate', resolvedTaxConfig.pstRate],
          ['HST rate', resolvedTaxConfig.hstRate],
          ['QST rate', resolvedTaxConfig.qstRate],
          ['Total tax rate', resolvedTaxConfig.totalRate],
        ];
        for (const [label, rate] of rates) {
          if (
            typeof rate !== 'number' ||
            !Number.isFinite(rate) ||
            Number.isNaN(rate) ||
            rate < 0 ||
            rate > MAX_TAX_RATE
          ) {
            return {
              ok: false,
              error: `${label} must be a finite rate between 0% and 30% (0.00 to 0.30).`,
            };
          }
        }
        const componentSum =
          resolvedTaxConfig.gstRate +
          resolvedTaxConfig.pstRate +
          resolvedTaxConfig.hstRate +
          resolvedTaxConfig.qstRate;
        if (Math.abs(componentSum - resolvedTaxConfig.totalRate) > 1e-4) {
          return {
            ok: false,
            error: `Tax component rates (${(componentSum * 100).toFixed(3)}%) do not equal totalRate (${(resolvedTaxConfig.totalRate * 100).toFixed(3)}%).`,
          };
        }
        if (!resolvedTaxConfig.label || !resolvedTaxConfig.label.trim()) {
          return { ok: false, error: 'Tax configuration label is required.' };
        }
        const pctInLabel = /\((\d+(?:\.\d+)?)%\)/.exec(resolvedTaxConfig.label);
        if (pctInLabel) {
          const labelPct = Number(pctInLabel[1]);
          const actualPct = resolvedTaxConfig.totalRate * 100;
          if (Number.isFinite(labelPct) && Math.abs(labelPct - actualPct) > 0.05) {
            return {
              ok: false,
              error: `Tax label "${resolvedTaxConfig.label}" disagrees with effective rate (${actualPct.toFixed(2).replace(/\.?0+$/, '')}%).`,
            };
          }
        }

        const nowIso = new Date().toISOString();
        return {
          ok: true,
          nextState: {
            ...latest,
            settings: {
              ...latest.settings,
              ...patch,
              province: nextProvince,
              taxConfig: { ...resolvedTaxConfig },
              shopId: latest.settings.shopId,
              shopName: patch.shopName !== undefined ? patch.shopName.trim() : latest.settings.shopName,
              legalName: patch.legalName !== undefined ? patch.legalName.trim() : latest.settings.legalName,
              postalCode:
                patch.postalCode !== undefined
                  ? formatCanadianPostalCode(patch.postalCode)
                  : latest.settings.postalCode,
            },
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'UPDATE_SETTINGS',
                entityType: 'SETTINGS',
                entityId: latest.settings.shopId,
                summary: `Updated Canadian shop profile (${nextProvince} · ${resolvedTaxConfig.label})`,
              },
              ...latest.auditLogs,
            ],
          },
          result: {},
        };
      }),
    [runMutation]
  );

  const addLocation = useCallback(
    (loc: Omit<ShopLocation, 'id' | 'shopId'>) =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'EDIT_SETTINGS')) {
          return { ok: false, error: `Role "${user.role}" cannot add shop locations.` };
        }
        const trimmedName = (loc.name ?? '').trim();
        const normalizedCode = (loc.code ?? '').trim().toUpperCase();
        if (!trimmedName || !normalizedCode) {
          return { ok: false, error: 'Location name and code are required.' };
        }
        if (latest.locations.some((l) => l.code.trim().toUpperCase() === normalizedCode)) {
          return {
            ok: false,
            error: `Location code "${normalizedCode}" already exists.`,
          };
        }
        if (!(loc.province in PROVINCIAL_TAX_PRESETS)) {
          return {
            ok: false,
            error: `Invalid Canadian province/territory "${String(loc.province)}".`,
          };
        }
        const formattedPostal = loc.postalCode ? formatCanadianPostalCode(loc.postalCode) : '';
        if (loc.postalCode?.trim() && !CANADIAN_POSTAL_REGEX.test(formattedPostal)) {
          return {
            ok: false,
            error: 'Please enter a valid Canadian postal code for the location (e.g., L4K 1B2).',
          };
        }
        const hasPrimary = latest.locations.some((l) => l.isPrimary);
        if (loc.isPrimary && hasPrimary) {
          return {
            ok: false,
            error: 'A primary location already exists; only one location may be designated primary.',
          };
        }
        if (!loc.isPrimary && !hasPrimary) {
          return {
            ok: false,
            error: 'At least one shop location must be designated as primary.',
          };
        }

        const nowIso = new Date().toISOString();
        const newLoc: ShopLocation = {
          ...loc,
          id: createUniqueId('loc'),
          shopId: latest.settings.shopId,
          name: trimmedName,
          code: normalizedCode,
          postalCode: formattedPostal,
        };
        return {
          ok: true,
          nextState: {
            ...latest,
            locations: [...latest.locations, newLoc],
            auditLogs: [
              {
                id: createUniqueId('aud'),
                shopId: latest.settings.shopId,
                timestamp: nowIso,
                userId: user.id,
                userName: user.name,
                userRole: user.role,
                action: 'ADD_LOCATION',
                entityType: 'SETTINGS',
                entityId: newLoc.id,
                summary: `Added shop location ${newLoc.code} (${newLoc.name})`,
              },
              ...latest.auditLogs,
            ],
          },
          result: {},
        };
      }),
    [runMutation]
  );

  const resetDemoData = useCallback(
    () =>
      runMutation((latest) => {
        const user = getLatestActiveUser(latest);
        if (!canPerformAction(user.role, 'EDIT_SETTINGS')) {
          return {
            ok: false,
            error: `Role "${user.role}" does not have EDIT_SETTINGS permission to reset demo data.`,
          };
        }
        return {
          ok: true,
          nextState: createDemoState(),
          result: {},
        };
      }),
    [runMutation]
  );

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
      cancelPoRemainder,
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
      cancelPoRemainder,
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
