import { PROVINCIAL_TAX_PRESETS } from '../data/canadianConfig';
import {
  AppState,
  CanadianProvince,
  Product,
  PurchaseOrderStatus,
  StockMovementType,
  UnitOfMeasure,
  UserRole,
} from '../types/inventory';
import { isDiscreteUnit, MAX_COST_CAD, MAX_QUANTITY } from './inventoryEngine';

export const STORAGE_KEY = 'bayledger_prototype_state_v1';
export const BACKUP_STORAGE_KEY = 'bayledger_prototype_state_backup_v1';
export const CURRENT_SCHEMA_VERSION = 1;

const VALID_ROLES: ReadonlySet<UserRole> = new Set([
  'Owner',
  'Service Manager',
  'Parts Manager',
  'Inventory Clerk',
]);

const VALID_UNITS: ReadonlySet<UnitOfMeasure> = new Set([
  'Each',
  'Set',
  'Pair',
  'Litre',
  'Quart',
  'Jug (3.78L)',
  'Drum (205L)',
  'Box',
]);

const VALID_MOVEMENT_TYPES: ReadonlySet<StockMovementType> = new Set([
  'PURCHASE_RECEIVED',
  'REPAIR_CONSUMED',
  'STOCK_RESERVATION',
  'RESERVATION_RELEASE',
  'SUPPLIER_RETURN',
  'CUSTOMER_RETURN',
  'INVENTORY_TRANSFER',
  'STOCK_ADJUSTMENT',
  'DAMAGED_WRITEOFF',
]);

const VALID_PO_STATUSES: ReadonlySet<PurchaseOrderStatus> = new Set([
  'Draft',
  'Approved',
  'Ordered',
  'Partially Received',
  'Received',
  'Cancelled',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isFiniteInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && !Number.isNaN(v) && v >= min && v <= max;
}

export type StateValidationResult =
  | { valid: true; state: AppState }
  | { valid: false; error: string };

export function validateAppState(rawInput: unknown): StateValidationResult {
  if (!isPlainObject(rawInput)) {
    return { valid: false, error: 'Stored ledger root must be a JSON object.' };
  }

  if ('schemaVersion' in rawInput && rawInput.schemaVersion !== undefined) {
    const ver = rawInput.schemaVersion;
    if (
      typeof ver !== 'number' ||
      !Number.isFinite(ver) ||
      !Number.isInteger(ver) ||
      ver < 1 ||
      ver > CURRENT_SCHEMA_VERSION
    ) {
      return {
        valid: false,
        error: `Unsupported schemaVersion "${String(ver)}" (supported: 1..${CURRENT_SCHEMA_VERSION}).`,
      };
    }
  }

  if ('nextPoNumberByYear' in rawInput && rawInput.nextPoNumberByYear !== undefined) {
    if (!isPlainObject(rawInput.nextPoNumberByYear)) {
      return { valid: false, error: 'Invalid "nextPoNumberByYear" counter map.' };
    }
    for (const [yr, seq] of Object.entries(rawInput.nextPoNumberByYear)) {
      if (
        !/^\d{4}$/.test(yr) ||
        typeof seq !== 'number' ||
        !Number.isFinite(seq) ||
        !Number.isInteger(seq) ||
        seq < 1
      ) {
        return {
          valid: false,
          error: `Invalid PO sequence counter for year "${yr}": ${String(seq)}.`,
        };
      }
    }
  }

  if ('processedIdempotencyKeys' in rawInput && rawInput.processedIdempotencyKeys !== undefined) {
    if (!isPlainObject(rawInput.processedIdempotencyKeys)) {
      return { valid: false, error: 'Invalid "processedIdempotencyKeys" map.' };
    }
    for (const [k, v] of Object.entries(rawInput.processedIdempotencyKeys)) {
      if (!isNonEmptyString(k) || typeof v !== 'string') {
        return { valid: false, error: 'Invalid entry in "processedIdempotencyKeys".' };
      }
    }
  }

  // Settings
  const settings = rawInput.settings;
  if (!isPlainObject(settings)) {
    return { valid: false, error: 'Missing or invalid "settings" object.' };
  }
  if (!isNonEmptyString(settings.shopId) || !isNonEmptyString(settings.shopName)) {
    return { valid: false, error: 'Settings must include non-empty "shopId" and "shopName".' };
  }
  if (settings.currency !== 'CAD') {
    return { valid: false, error: `Unsupported currency "${String(settings.currency)}".` };
  }
  if (
    typeof settings.province !== 'string' ||
    !(settings.province in PROVINCIAL_TAX_PRESETS)
  ) {
    return { valid: false, error: `Settings has invalid province "${String(settings.province)}".` };
  }
  if (!isPlainObject(settings.taxConfig) || !isFiniteInRange(settings.taxConfig.totalRate, 0, 0.3)) {
    return { valid: false, error: 'Settings must include a valid "taxConfig" with finite "totalRate" (0..0.30).' };
  }
  if (settings.taxConfig.province !== (settings.province as CanadianProvince)) {
    return {
      valid: false,
      error: `Settings taxConfig.province ("${String(settings.taxConfig.province)}") does not match shop province ("${settings.province}").`,
    };
  }
  if (
    !isFiniteInRange(settings.taxConfig.gstRate, 0, 0.3) ||
    !isFiniteInRange(settings.taxConfig.pstRate, 0, 0.3) ||
    !isFiniteInRange(settings.taxConfig.hstRate, 0, 0.3) ||
    !isFiniteInRange(settings.taxConfig.qstRate, 0, 0.3)
  ) {
    return { valid: false, error: 'Settings taxConfig component rates must be finite numbers in 0..0.30.' };
  }
  const tcSum =
    (settings.taxConfig.gstRate as number) +
    (settings.taxConfig.pstRate as number) +
    (settings.taxConfig.hstRate as number) +
    (settings.taxConfig.qstRate as number);
  if (Math.abs(tcSum - (settings.taxConfig.totalRate as number)) > 1e-4) {
    return {
      valid: false,
      error: `Settings taxConfig component sum (${tcSum.toFixed(5)}) does not match totalRate (${String(settings.taxConfig.totalRate)}).`,
    };
  }

  // Required arrays present
  const requiredArrays = [
    'locations',
    'users',
    'suppliers',
    'products',
    'movements',
    'purchaseOrders',
    'auditLogs',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(rawInput[key])) {
      return { valid: false, error: `Missing or invalid "${key}" array.` };
    }
  }

  const locationsArr = rawInput.locations as unknown[];
  const usersArr = rawInput.users as unknown[];
  const suppliersArr = rawInput.suppliers as unknown[];
  const productsArr = rawInput.products as unknown[];
  const movementsArr = rawInput.movements as unknown[];
  const posArr = rawInput.purchaseOrders as unknown[];
  const auditLogsArr = rawInput.auditLogs as unknown[];

  if (locationsArr.length === 0) {
    return { valid: false, error: 'Ledger must contain at least one shop location.' };
  }
  const locationIds = new Set<string>();
  for (let i = 0; i < locationsArr.length; i++) {
    const loc = locationsArr[i];
    if (!isPlainObject(loc) || !isNonEmptyString(loc.id) || !isNonEmptyString(loc.name) || !isNonEmptyString(loc.code)) {
      return { valid: false, error: `locations[${i}] is invalid or missing id/code/name.` };
    }
    if (locationIds.has(loc.id)) {
      return { valid: false, error: `Duplicate location id "${loc.id}".` };
    }
    locationIds.add(loc.id);
  }

  if (usersArr.length === 0) {
    return { valid: false, error: 'Ledger must contain at least one shop user.' };
  }
  const userIds = new Set<string>();
  for (let i = 0; i < usersArr.length; i++) {
    const u = usersArr[i];
    if (
      !isPlainObject(u) ||
      !isNonEmptyString(u.id) ||
      !isNonEmptyString(u.name) ||
      typeof u.role !== 'string' ||
      !VALID_ROLES.has(u.role as UserRole) ||
      !isNonEmptyString(u.locationId) ||
      !locationIds.has(u.locationId)
    ) {
      return { valid: false, error: `users[${i}] is invalid or references an unknown location.` };
    }
    if (userIds.has(u.id)) {
      return { valid: false, error: `Duplicate user id "${u.id}".` };
    }
    userIds.add(u.id);
  }

  if (!isNonEmptyString(rawInput.activeUserId) || !userIds.has(rawInput.activeUserId)) {
    return { valid: false, error: `activeUserId "${String(rawInput.activeUserId)}" does not match any user.` };
  }
  if (
    !isNonEmptyString(rawInput.activeLocationId) ||
    (rawInput.activeLocationId !== 'ALL' && !locationIds.has(rawInput.activeLocationId))
  ) {
    return {
      valid: false,
      error: `activeLocationId "${String(rawInput.activeLocationId)}" is not "ALL" or a valid location.`,
    };
  }

  const supplierIds = new Set<string>();
  for (let i = 0; i < suppliersArr.length; i++) {
    const s = suppliersArr[i];
    if (!isPlainObject(s) || !isNonEmptyString(s.id) || !isNonEmptyString(s.name)) {
      return { valid: false, error: `suppliers[${i}] is missing a valid id or name.` };
    }
    if (supplierIds.has(s.id)) {
      return { valid: false, error: `Duplicate supplier id "${s.id}".` };
    }
    if (
      typeof s.leadTimeDays !== 'number' ||
      !Number.isFinite(s.leadTimeDays) ||
      !Number.isInteger(s.leadTimeDays) ||
      s.leadTimeDays < 0 ||
      s.leadTimeDays > 365
    ) {
      return {
        valid: false,
        error: `Supplier "${s.name}" has invalid leadTimeDays (${String(s.leadTimeDays)}).`,
      };
    }
    if (!isFiniteInRange(s.minimumOrderCad, 0, MAX_COST_CAD)) {
      return {
        valid: false,
        error: `Supplier "${s.name}" has invalid minimumOrderCad (${String(s.minimumOrderCad)}).`,
      };
    }
    supplierIds.add(s.id);
  }

  const productIds = new Set<string>();
  const productSkus = new Set<string>();
  const productById = new Map<string, Product>();

  for (let i = 0; i < productsArr.length; i++) {
    const p = productsArr[i];
    if (!isPlainObject(p) || !isNonEmptyString(p.id) || !isNonEmptyString(p.sku) || !isNonEmptyString(p.name)) {
      return { valid: false, error: `products[${i}] is invalid or missing id/sku/name.` };
    }
    if (productIds.has(p.id)) {
      return { valid: false, error: `Duplicate product id "${p.id}".` };
    }
    const skuNorm = p.sku.trim().toUpperCase();
    if (productSkus.has(skuNorm)) {
      return { valid: false, error: `Duplicate product SKU "${skuNorm}".` };
    }
    if (typeof p.unitOfMeasure !== 'string' || !VALID_UNITS.has(p.unitOfMeasure as UnitOfMeasure)) {
      return { valid: false, error: `Product ${skuNorm}: invalid unitOfMeasure "${String(p.unitOfMeasure)}".` };
    }
    if (p.status !== 'Active' && p.status !== 'Archived') {
      return { valid: false, error: `Product ${skuNorm}: invalid status "${String(p.status)}".` };
    }
    if (!isNonEmptyString(p.supplierId) || !supplierIds.has(p.supplierId)) {
      return { valid: false, error: `Product ${skuNorm}: unknown supplierId "${String(p.supplierId)}".` };
    }
    if (!isNonEmptyString(p.locationId) || !locationIds.has(p.locationId)) {
      return { valid: false, error: `Product ${skuNorm}: unknown locationId "${String(p.locationId)}".` };
    }

    const qtyFields = [
      'quantityOnHand',
      'reservedQuantity',
      'minStockThreshold',
      'reorderPoint',
      'safetyStockLevel',
      'maxStockLevel',
    ] as const;
    for (const f of qtyFields) {
      if (!isFiniteInRange(p[f], 0, MAX_QUANTITY)) {
        return {
          valid: false,
          error: `Product ${skuNorm}: "${f}" (${String(p[f])}) must be a finite number between 0 and ${MAX_QUANTITY.toLocaleString('en-CA')}.`,
        };
      }
    }
    const costFields = ['purchaseCostCad', 'sellingPriceCad'] as const;
    for (const f of costFields) {
      if (!isFiniteInRange(p[f], 0, MAX_COST_CAD)) {
        return {
          valid: false,
          error: `Product ${skuNorm}: "${f}" (${String(p[f])}) must be a finite number between 0 and ${MAX_COST_CAD.toLocaleString('en-CA')}.`,
        };
      }
    }

    const onHand = p.quantityOnHand as number;
    const reserved = p.reservedQuantity as number;
    const minThresh = p.minStockThreshold as number;
    const rop = p.reorderPoint as number;
    const safety = p.safetyStockLevel as number;
    const maxLevel = p.maxStockLevel as number;

    if (reserved > onHand) {
      return {
        valid: false,
        error: `Product ${skuNorm}: reservedQuantity (${reserved}) exceeds quantityOnHand (${onHand}).`,
      };
    }
    if (minThresh > rop) {
      return {
        valid: false,
        error: `Product ${skuNorm}: minStockThreshold (${minThresh}) exceeds reorderPoint (${rop}).`,
      };
    }
    if (rop > maxLevel) {
      return {
        valid: false,
        error: `Product ${skuNorm}: reorderPoint (${rop}) exceeds maxStockLevel (${maxLevel}).`,
      };
    }
    if (safety > maxLevel) {
      return {
        valid: false,
        error: `Product ${skuNorm}: safetyStockLevel (${safety}) exceeds maxStockLevel (${maxLevel}).`,
      };
    }
    if (
      isDiscreteUnit(p.unitOfMeasure as UnitOfMeasure) &&
      (!Number.isInteger(onHand) || !Number.isInteger(reserved))
    ) {
      return {
        valid: false,
        error: `Product ${skuNorm}: discrete unit "${p.unitOfMeasure}" requires whole-number onHand/reserved quantities.`,
      };
    }

    productIds.add(p.id);
    productSkus.add(skuNorm);
    productById.set(p.id, p as unknown as Product);
  }

  const movementIds = new Set<string>();
  for (let i = 0; i < movementsArr.length; i++) {
    const m = movementsArr[i];
    if (!isPlainObject(m) || !isNonEmptyString(m.id)) {
      return { valid: false, error: `movements[${i}] is invalid or missing id.` };
    }
    if (movementIds.has(m.id)) {
      return { valid: false, error: `Duplicate movement id "${m.id}".` };
    }
    if (typeof m.type !== 'string' || !VALID_MOVEMENT_TYPES.has(m.type as StockMovementType)) {
      return { valid: false, error: `Movement ${m.id}: invalid movement type "${String(m.type)}".` };
    }
    if (!isNonEmptyString(m.productId) || !productIds.has(m.productId)) {
      return { valid: false, error: `Movement ${m.id}: unknown productId "${String(m.productId)}".` };
    }
    if (!isNonEmptyString(m.locationId) || !locationIds.has(m.locationId)) {
      return { valid: false, error: `Movement ${m.id}: unknown locationId "${String(m.locationId)}".` };
    }
    if (!isFiniteInRange(m.quantityDelta, -MAX_QUANTITY, MAX_QUANTITY)) {
      return { valid: false, error: `Movement ${m.id}: invalid quantityDelta (${String(m.quantityDelta)}).` };
    }
    if (!isFiniteInRange(m.absoluteQuantity, 0, MAX_QUANTITY)) {
      return { valid: false, error: `Movement ${m.id}: invalid absoluteQuantity (${String(m.absoluteQuantity)}).` };
    }
    if (!isFiniteInRange(m.previousOnHand, 0, MAX_QUANTITY) || !isFiniteInRange(m.newOnHand, 0, MAX_QUANTITY)) {
      return { valid: false, error: `Movement ${m.id}: invalid previousOnHand/newOnHand.` };
    }
    if (m.previousReserved !== undefined && !isFiniteInRange(m.previousReserved, 0, MAX_QUANTITY)) {
      return { valid: false, error: `Movement ${m.id}: invalid previousReserved.` };
    }
    if (m.newReserved !== undefined && !isFiniteInRange(m.newReserved, 0, MAX_QUANTITY)) {
      return { valid: false, error: `Movement ${m.id}: invalid newReserved.` };
    }
    if (!isFiniteInRange(m.unitCostCad, 0, MAX_COST_CAD)) {
      return { valid: false, error: `Movement ${m.id}: invalid unitCostCad (${String(m.unitCostCad)}).` };
    }
    if (!isNonEmptyString(m.occurredAt) || Number.isNaN(Date.parse(m.occurredAt))) {
      return { valid: false, error: `Movement ${m.id}: invalid occurredAt timestamp.` };
    }
    movementIds.add(m.id);
  }

  const poIds = new Set<string>();
  const poNumbers = new Set<string>();
  for (let i = 0; i < posArr.length; i++) {
    const po = posArr[i];
    if (!isPlainObject(po) || !isNonEmptyString(po.id) || !isNonEmptyString(po.poNumber)) {
      return { valid: false, error: `purchaseOrders[${i}] is invalid or missing id/poNumber.` };
    }
    if (poIds.has(po.id)) {
      return { valid: false, error: `Duplicate purchaseOrder id "${po.id}".` };
    }
    const poNumNorm = po.poNumber.trim().toUpperCase();
    if (poNumbers.has(poNumNorm)) {
      return { valid: false, error: `Duplicate purchase order number "${poNumNorm}".` };
    }
    if (!isNonEmptyString(po.supplierId) || !supplierIds.has(po.supplierId)) {
      return { valid: false, error: `PO ${po.poNumber}: unknown supplierId "${String(po.supplierId)}".` };
    }
    if (!isNonEmptyString(po.locationId) || !locationIds.has(po.locationId)) {
      return { valid: false, error: `PO ${po.poNumber}: unknown locationId "${String(po.locationId)}".` };
    }
    if (typeof po.status !== 'string' || !VALID_PO_STATUSES.has(po.status as PurchaseOrderStatus)) {
      return { valid: false, error: `PO ${po.poNumber}: invalid status "${String(po.status)}".` };
    }
    if (!isFiniteInRange(po.taxRate, 0, 0.3)) {
      return { valid: false, error: `PO ${po.poNumber}: invalid taxRate (${String(po.taxRate)}).` };
    }
    if (po.taxConfig !== undefined) {
      if (
        !isPlainObject(po.taxConfig) ||
        !isFiniteInRange(po.taxConfig.totalRate, 0, 0.3) ||
        !isFiniteInRange(po.taxConfig.gstRate, 0, 0.3) ||
        !isFiniteInRange(po.taxConfig.pstRate, 0, 0.3) ||
        !isFiniteInRange(po.taxConfig.hstRate, 0, 0.3) ||
        !isFiniteInRange(po.taxConfig.qstRate, 0, 0.3)
      ) {
        return { valid: false, error: `PO ${po.poNumber}: invalid taxConfig snapshot.` };
      }
    }
    if (!Array.isArray(po.lines) || po.lines.length === 0) {
      return { valid: false, error: `PO ${po.poNumber}: lines must be a non-empty array.` };
    }

    const lineIds = new Set<string>();
    for (let j = 0; j < po.lines.length; j++) {
      const l = po.lines[j];
      if (!isPlainObject(l) || !isNonEmptyString(l.id)) {
        return { valid: false, error: `PO ${po.poNumber} line[${j}]: missing line id.` };
      }
      if (lineIds.has(l.id)) {
        return { valid: false, error: `PO ${po.poNumber}: duplicate line id "${l.id}".` };
      }
      if (!isNonEmptyString(l.productId) || !productIds.has(l.productId)) {
        return { valid: false, error: `PO ${po.poNumber} line[${j}]: unknown productId "${String(l.productId)}".` };
      }
      if (!isFiniteInRange(l.orderedQty, Number.MIN_VALUE, MAX_QUANTITY) || (l.orderedQty as number) <= 0) {
        return {
          valid: false,
          error: `PO ${po.poNumber} line[${j}]: orderedQty (${String(l.orderedQty)}) must be > 0 and <= ${MAX_QUANTITY.toLocaleString('en-CA')}.`,
        };
      }
      if (!isFiniteInRange(l.receivedQty, 0, l.orderedQty as number)) {
        return {
          valid: false,
          error: `PO ${po.poNumber} line[${j}]: receivedQty (${String(l.receivedQty)}) must be between 0 and orderedQty (${String(l.orderedQty)}).`,
        };
      }
      if (!isFiniteInRange(l.unitCostCad, 0, MAX_COST_CAD)) {
        return {
          valid: false,
          error: `PO ${po.poNumber} line[${j}]: unitCostCad (${String(l.unitCostCad)}) must be between 0 and ${MAX_COST_CAD.toLocaleString('en-CA')}.`,
        };
      }
      const prod = productById.get(l.productId);
      if (
        prod &&
        isDiscreteUnit(prod.unitOfMeasure) &&
        (!Number.isInteger(l.orderedQty) || !Number.isInteger(l.receivedQty))
      ) {
        return {
          valid: false,
          error: `PO ${po.poNumber} line[${j}] (${prod.sku}): quantities for "${prod.unitOfMeasure}" must be whole numbers.`,
        };
      }
      lineIds.add(l.id);
    }

    poIds.add(po.id);
    poNumbers.add(poNumNorm);
  }

  const auditIds = new Set<string>();
  for (let i = 0; i < auditLogsArr.length; i++) {
    const a = auditLogsArr[i];
    if (
      !isPlainObject(a) ||
      !isNonEmptyString(a.id) ||
      !isNonEmptyString(a.timestamp) ||
      !isNonEmptyString(a.action) ||
      !isNonEmptyString(a.summary)
    ) {
      return { valid: false, error: `auditLogs[${i}] is invalid or missing id/timestamp/action/summary.` };
    }
    if (auditIds.has(a.id)) {
      return { valid: false, error: `Duplicate auditLog id "${a.id}".` };
    }
    auditIds.add(a.id);
  }

  const normalized: AppState = {
    ...(rawInput as unknown as AppState),
    schemaVersion: CURRENT_SCHEMA_VERSION,
  };

  return { valid: true, state: normalized };
}

export function parseAndValidateStoredState(rawString: string): StateValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawString);
  } catch (err) {
    return {
      valid: false,
      error: `Invalid JSON in localStorage: ${err instanceof Error ? err.message : 'parse error'}.`,
    };
  }
  return validateAppState(parsed);
}

export function backupCorruptRawState(rawString: string): void {
  try {
    window.localStorage.setItem(BACKUP_STORAGE_KEY, rawString);
  } catch {
    // Storage may be full; raw payload is still held in memory for manual export
  }
}

export function persistStateToStorage(
  nextState: AppState
): { ok: true; serialized: string } | { ok: false; error: string } {
  try {
    const stateWithVersion: AppState = {
      ...nextState,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    };
    const serialized = JSON.stringify(stateWithVersion);
    window.localStorage.setItem(STORAGE_KEY, serialized);
    return { ok: true, serialized };
  } catch (err) {
    const detail =
      err instanceof Error && err.message ? err.message : 'storage quota exceeded or unavailable';
    return {
      ok: false,
      error: `Changes not saved — storage full/unavailable (${detail}).`,
    };
  }
}
