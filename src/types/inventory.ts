export type NavSection =
  | 'overview'
  | 'inventory'
  | 'movements'
  | 'intelligence'
  | 'forecasting'
  | 'replenishment'
  | 'purchase_orders'
  | 'suppliers'
  | 'reports'
  | 'settings';

export type UserRole = 'Owner' | 'Service Manager' | 'Parts Manager' | 'Inventory Clerk';

export type MeasurementSystem = 'metric' | 'imperial';

export type CanadianProvince =
  | 'ON'
  | 'BC'
  | 'AB'
  | 'QC'
  | 'MB'
  | 'SK'
  | 'NS'
  | 'NB'
  | 'NL'
  | 'PE'
  | 'NT'
  | 'NU'
  | 'YT';

export interface TaxConfig {
  province: CanadianProvince;
  label: string;
  gstRate: number;
  pstRate: number;
  hstRate: number;
  qstRate: number;
  totalRate: number;
}

export type PartCategory =
  | 'Filters'
  | 'Brake Pads'
  | 'Brake Rotors'
  | 'Spark Plugs'
  | 'Engine Oil'
  | 'Batteries'
  | 'Belts'
  | 'Fluids'
  | 'Wipers'
  | 'Replacement Components';

export type ProductStatus = 'Active' | 'Low Stock' | 'Out of Stock' | 'Discontinued' | 'Archived';

export type UnitOfMeasure =
  | 'Each'
  | 'Set'
  | 'Pair'
  | 'Litre'
  | 'Quart'
  | 'Jug (3.78L)'
  | 'Drum (205L)'
  | 'Box';

export interface ShopLocation {
  id: string;
  shopId: string;
  name: string;
  code: string;
  address: string;
  city: string;
  province: CanadianProvince;
  postalCode: string;
  isPrimary: boolean;
}

export interface ShopSettings {
  shopId: string;
  shopName: string;
  legalName: string;
  address: string;
  city: string;
  province: CanadianProvince;
  postalCode: string;
  phone: string;
  currency: 'CAD';
  measurementSystem: MeasurementSystem;
  timezone: string;
  dateFormat: 'YYYY-MM-DD' | 'MMM D, YYYY';
  taxConfig: TaxConfig;
  isDemoDataset: boolean;
}

export interface ShopUser {
  id: string;
  shopId: string;
  name: string;
  email: string;
  role: UserRole;
  locationId: string;
}

export interface Supplier {
  id: string;
  shopId: string;
  name: string;
  accountNumber: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  province: CanadianProvince;
  postalCode: string;
  leadTimeDays: number;
  paymentTerms: string;
  minimumOrderCad: number;
  isActive: boolean;
  isDemoData: boolean;
}

export interface Product {
  id: string;
  shopId: string;
  locationId: string;
  name: string;
  sku: string;
  manufacturerPartNumber: string;
  brand: string;
  category: PartCategory;
  description: string;
  compatibleVehicles: string;
  unitOfMeasure: UnitOfMeasure;
  metricEquivalent?: string;
  imperialEquivalent?: string;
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
  status: 'Active' | 'Archived';
  createdAt: string;
  updatedAt: string;
  isDemoData: boolean;
}

export type StockMovementType =
  | 'PURCHASE_RECEIVED'
  | 'REPAIR_CONSUMED'
  | 'STOCK_RESERVATION'
  | 'RESERVATION_RELEASE'
  | 'SUPPLIER_RETURN'
  | 'CUSTOMER_RETURN'
  | 'INVENTORY_TRANSFER'
  | 'STOCK_ADJUSTMENT'
  | 'DAMAGED_WRITEOFF';

export interface StockMovement {
  id: string;
  shopId: string;
  locationId: string;
  productId: string;
  sku: string;
  productName: string;
  type: StockMovementType;
  quantityDelta: number;
  absoluteQuantity: number;
  previousOnHand: number;
  newOnHand: number;
  previousReserved?: number;
  newReserved?: number;
  unitCostCad: number;
  occurredAt: string;
  userId: string;
  userName: string;
  reason: string;
  referenceType?: 'PO' | 'REPAIR_ORDER' | 'TRANSFER' | 'CYCLE_COUNT' | 'NONE';
  referenceCode?: string;
  destinationLocation?: string;
  isDemoData: boolean;
}

export type PurchaseOrderStatus =
  | 'Draft'
  | 'Approved'
  | 'Ordered'
  | 'Partially Received'
  | 'Received'
  | 'Cancelled';

export interface PurchaseOrderLine {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  orderedQty: number;
  receivedQty: number;
  unitCostCad: number;
}

export interface PurchaseOrder {
  id: string;
  shopId: string;
  locationId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  status: PurchaseOrderStatus;
  createdAt: string;
  approvedAt?: string;
  approvedBy?: string;
  orderedAt?: string;
  expectedDeliveryDate: string;
  receivedAt?: string;
  notes: string;
  taxRate: number;
  taxConfig?: TaxConfig;
  lines: PurchaseOrderLine[];
  createdBy: string;
  source: 'Manual' | 'Replenishment Recommendation';
  isDemoData: boolean;
}

export interface AuditLogEntry {
  id: string;
  shopId: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  entityType: 'PRODUCT' | 'MOVEMENT' | 'PURCHASE_ORDER' | 'SUPPLIER' | 'SETTINGS' | 'IMPORT';
  entityId: string;
  summary: string;
}

export type StockHealthStatus =
  | 'Out of Stock'
  | 'Low Stock'
  | 'Low — covered by inbound'
  | 'Healthy'
  | 'Excess Stock'
  | 'Archived';

export type ForecastConfidence = 'High' | 'Medium' | 'Preliminary' | 'Unavailable';

export interface ProductForecast {
  productId: string;
  sku: string;
  productName: string;
  category: PartCategory;
  availableQuantity: number;
  quantityOnOrder: number;
  observationDays: number;
  historySpanDays: number;
  consumptionEvents: number;
  totalConsumedInWindow: number;
  maxEventShare: number;
  averageDailyUsage: number;
  averageMonthlyUsage: number;
  leadTimeDays: number;
  leadTimeDemand: number | null;
  reorderPoint: number;
  safetyStockLevel: number;
  suggestedReorderPoint: number | null;
  ropBelowLeadTimeDemand: boolean;
  estimatedDaysRemaining: number | null;
  inboundAdjustedDaysRemaining: number | null;
  coveredByInboundStock: boolean;
  projectedStockoutDate: string | null;
  interimStockoutDate: string | null;
  interimStockoutDays: number | null;
  nextResolvingArrivalDate: string | null;
  nextResolvingArrivalQty: number | null;
  overdueInboundAtRisk: boolean;
  overdueInboundQty: number;
  overdueInboundEtaDate: string | null;
  confidence: ForecastConfidence;
  dataQualityWarning: string | null;
  seasonalNote: string | null;
  lastMovementDate: string | null;
  daysSinceLastMovement: number | null;
  lastConsumptionDate: string | null;
  daysSinceLastConsumption: number | null;
  daysDormant: number | null;
  dormancyBasis: 'consumption' | 'receipt' | 'creation' | null;
  dormancySinceDate: string | null;
}

export type IntelligenceInsightSeverity = 'critical' | 'warning' | 'info';

export type IntelligenceCategory =
  | 'Out of Stock'
  | 'Low Stock'
  | 'Excess Inventory'
  | 'Slow-Moving'
  | 'Long-Dormant Stock'
  | 'Unusual Consumption'
  | 'Inventory Discrepancy'
  | 'Obsolescence Risk';

export interface IntelligenceInsight {
  id: string;
  category: IntelligenceCategory;
  severity: IntelligenceInsightSeverity;
  productId: string;
  sku: string;
  productName: string;
  headline: string;
  whatDetected: string;
  whyItMatters: string;
  supportingData: string;
  financialImpact: string;
  recommendedAction: string;
  metricValue: string;
}

export interface ReplenishmentRecommendation {
  productId: string;
  sku: string;
  productName: string;
  category: PartCategory;
  locationId: string;
  supplierId: string;
  supplierName: string;
  leadTimeDays: number;
  currentStock: number;
  reservedQuantity: number;
  availableQuantity: number;
  quantityOnOrder: number;
  reliableOnOrderQty: number;
  atRiskInboundQty: number;
  quantityDraftOrApproved: number;
  effectivePosition: number;
  reorderPoint: number;
  safetyStockLevel: number;
  maxStockLevel: number;
  averageDailyUsage: number;
  leadTimeDemand: number | null;
  suggestedReorderPoint: number | null;
  ropBelowLeadTimeDemand: boolean;
  forecastConfidence: ForecastConfidence;
  estimatedDaysRemaining: number | null;
  unitCostCad: number;
  recommendedOrderQty: number;
  recommendedOrderQtyWithAtRisk: number;
  estimatedLineCostCad: number;
  urgency: 'Critical' | 'Recommended' | 'Watch';
  rationale: string;
}

export interface AppState {
  schemaVersion?: number;
  nextPoNumberByYear?: Record<string, number>;
  processedIdempotencyKeys?: Record<string, string>;
  settings: ShopSettings;
  locations: ShopLocation[];
  users: ShopUser[];
  activeUserId: string;
  activeLocationId: string; // 'ALL' or specific locationId
  suppliers: Supplier[];
  products: Product[];
  movements: StockMovement[];
  purchaseOrders: PurchaseOrder[];
  auditLogs: AuditLogEntry[];
}
