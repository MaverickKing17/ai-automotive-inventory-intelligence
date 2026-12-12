import {
  AppState,
  ForecastConfidence,
  IntelligenceInsight,
  PartCategory,
  Product,
  ProductForecast,
  PurchaseOrder,
  ReplenishmentRecommendation,
  StockHealthStatus,
  StockMovement,
  StockMovementType,
  Supplier,
} from '../types/inventory';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getAvailableQuantity(product: Product): number {
  return Math.max(0, product.quantityOnHand - product.reservedQuantity);
}

export function getQuantityOnOrder(productId: string, purchaseOrders: PurchaseOrder[]): number {
  return purchaseOrders
    .filter((po) => po.status === 'Ordered' || po.status === 'Partially Received')
    .reduce((sum, po) => {
      const lineQty = po.lines
        .filter((l) => l.productId === productId)
        .reduce((lSum, l) => lSum + Math.max(0, l.orderedQty - l.receivedQty), 0);
      return sum + lineQty;
    }, 0);
}

export function getProductStockStatus(product: Product): StockHealthStatus {
  if (product.status === 'Archived') return 'Archived';
  if (product.quantityOnHand <= 0) return 'Out of Stock';
  const available = getAvailableQuantity(product);
  if (available <= product.minStockThreshold || available <= product.reorderPoint) {
    return 'Low Stock';
  }
  if (product.maxStockLevel > 0 && product.quantityOnHand > product.maxStockLevel) {
    return 'Excess Stock';
  }
  return 'Healthy';
}

export function getMovementSign(type: StockMovementType): 1 | -1 | 0 {
  switch (type) {
    case 'PURCHASE_RECEIVED':
    case 'CUSTOMER_RETURN':
      return 1;
    case 'REPAIR_CONSUMED':
    case 'SUPPLIER_RETURN':
    case 'DAMAGED_WRITEOFF':
      return -1;
    case 'INVENTORY_TRANSFER':
    case 'STOCK_ADJUSTMENT':
      return 0; // caller provides signed delta
  }
}

export function getMovementTypeLabel(type: StockMovementType): string {
  switch (type) {
    case 'PURCHASE_RECEIVED':
      return 'Purchase Received';
    case 'REPAIR_CONSUMED':
      return 'Consumed on Repair Job';
    case 'SUPPLIER_RETURN':
      return 'Supplier Return';
    case 'CUSTOMER_RETURN':
      return 'Customer Return';
    case 'INVENTORY_TRANSFER':
      return 'Inventory Transfer';
    case 'STOCK_ADJUSTMENT':
      return 'Stock Adjustment';
    case 'DAMAGED_WRITEOFF':
      return 'Damaged / Written-Off';
  }
}

export function computeForecasts(
  products: Product[],
  movements: StockMovement[],
  purchaseOrders: PurchaseOrder[],
  windowDays = 90
): ProductForecast[] {
  const now = Date.now();
  const cutoff = now - windowDays * MS_PER_DAY;

  return products
    .filter((p) => p.status !== 'Archived')
    .map((product) => {
      const productMovements = movements
        .filter((m) => m.productId === product.id)
        .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

      const lastMovementDate = productMovements[0]?.occurredAt ?? null;
      const daysSinceLastMovement = lastMovementDate
        ? Math.max(0, Math.floor((now - new Date(lastMovementDate).getTime()) / MS_PER_DAY))
        : null;

      const consumptionEvents = productMovements.filter(
        (m) => m.type === 'REPAIR_CONSUMED' && new Date(m.occurredAt).getTime() >= cutoff
      );

      const totalConsumedInWindow = consumptionEvents.reduce(
        (sum, m) => sum + Math.abs(m.quantityDelta),
        0
      );

      const createdTime = new Date(product.createdAt).getTime();
      const productAgeDays = Math.max(1, Math.floor((now - createdTime) / MS_PER_DAY));
      const observationDays = Math.min(windowDays, productAgeDays);

      const earliestEvent = consumptionEvents[consumptionEvents.length - 1];
      const historySpanDays = earliestEvent
        ? Math.max(1, Math.ceil((now - new Date(earliestEvent.occurredAt).getTime()) / MS_PER_DAY))
        : 0;

      const averageDailyUsage =
        totalConsumedInWindow > 0 ? totalConsumedInWindow / Math.max(1, observationDays) : 0;
      const averageMonthlyUsage = averageDailyUsage * 30.4;

      const availableQuantity = getAvailableQuantity(product);
      const quantityOnOrder = getQuantityOnOrder(product.id, purchaseOrders);

      const estimatedDaysRemaining =
        averageDailyUsage > 0 ? Math.round((availableQuantity / averageDailyUsage) * 10) / 10 : null;

      const projectedStockoutDate =
        estimatedDaysRemaining !== null
          ? new Date(now + estimatedDaysRemaining * MS_PER_DAY).toISOString().slice(0, 10)
          : null;

      let confidence: ForecastConfidence = 'Unavailable';
      let dataQualityWarning: string | null = null;

      if (consumptionEvents.length === 0) {
        confidence = 'Unavailable';
        dataQualityWarning =
          'No repair consumption transactions recorded in the selected window; forecast is unavailable.';
      } else if (consumptionEvents.length === 1 || historySpanDays < 21) {
        confidence = 'Preliminary';
        dataQualityWarning = `Preliminary estimate based on ${consumptionEvents.length} consumption record(s) over ${historySpanDays} day(s). Record more jobs for reliable trend modeling.`;
      } else if (consumptionEvents.length >= 4 && historySpanDays >= 45) {
        confidence = 'High';
      } else {
        confidence = 'Medium';
        dataQualityWarning = `Moderate history (${consumptionEvents.length} consumption events across ${historySpanDays} days).`;
      }

      let seasonalNote: string | null = null;
      if (
        (product.category === 'Batteries' || product.category === 'Wipers') &&
        consumptionEvents.length >= 2
      ) {
        seasonalNote =
          'Ontario winter cold snaps and freezing rain typically increase demand; recent usage reflects seasonal uptick.';
      } else if (
        (product.category === 'Brake Pads' || product.category === 'Brake Rotors') &&
        consumptionEvents.length >= 2
      ) {
        seasonalNote =
          'Winter road salt corrosion drives elevated GTA brake service volume through winter and spring.';
      }

      return {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        category: product.category,
        availableQuantity,
        quantityOnOrder,
        observationDays,
        consumptionEvents: consumptionEvents.length,
        totalConsumedInWindow,
        averageDailyUsage: Math.round(averageDailyUsage * 100) / 100,
        averageMonthlyUsage: Math.round(averageMonthlyUsage * 10) / 10,
        estimatedDaysRemaining,
        projectedStockoutDate,
        confidence,
        dataQualityWarning,
        seasonalNote,
        lastMovementDate,
        daysSinceLastMovement,
      };
    });
}

export function computeReplenishmentRecommendations(
  products: Product[],
  movements: StockMovement[],
  suppliers: Supplier[],
  purchaseOrders: PurchaseOrder[]
): ReplenishmentRecommendation[] {
  const forecasts = computeForecasts(products, movements, purchaseOrders, 90);
  const forecastMap = new Map(forecasts.map((f) => [f.productId, f]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

  const recs: ReplenishmentRecommendation[] = [];

  for (const product of products) {
    if (product.status === 'Archived') continue;
    const supplier = supplierMap.get(product.supplierId);
    const forecast = forecastMap.get(product.id);
    const availableQuantity = getAvailableQuantity(product);
    const quantityOnOrder = getQuantityOnOrder(product.id, purchaseOrders);
    const effectivePosition = availableQuantity + quantityOnOrder;
    const leadTimeDays = supplier?.leadTimeDays ?? 3;
    const adu = forecast?.averageDailyUsage ?? 0;
    const daysRemaining = forecast?.estimatedDaysRemaining ?? null;

    const belowReorder = effectivePosition <= product.reorderPoint;
    const availableCritical = availableQuantity <= product.minStockThreshold;
    const runwayRisk = daysRemaining !== null && daysRemaining <= leadTimeDays + 5;

    if (!belowReorder && !availableCritical && !runwayRisk) {
      continue;
    }

    const targetStock =
      product.maxStockLevel > product.reorderPoint
        ? product.maxStockLevel
        : Math.ceil(product.safetyStockLevel + adu * (leadTimeDays + 21));

    const recommendedOrderQty = Math.max(1, targetStock - effectivePosition);

    if (recommendedOrderQty <= 0) continue;

    let urgency: ReplenishmentRecommendation['urgency'] = 'Recommended';
    if (product.quantityOnHand <= 0 || availableQuantity <= product.safetyStockLevel) {
      urgency = 'Critical';
    } else if (effectivePosition > product.reorderPoint && runwayRisk) {
      urgency = 'Watch';
    }

    const reasons: string[] = [];
    if (product.quantityOnHand <= 0) {
      reasons.push('Zero units physically on hand');
    } else if (availableQuantity <= product.minStockThreshold) {
      reasons.push(
        `Available stock (${availableQuantity}) is at or below minimum threshold (${product.minStockThreshold})`
      );
    } else if (belowReorder) {
      reasons.push(
        `Effective inventory position (${effectivePosition} = ${availableQuantity} avail + ${quantityOnOrder} on order) is at or below reorder point (${product.reorderPoint})`
      );
    }

    if (daysRemaining !== null && runwayRisk) {
      reasons.push(
        `Estimated ${daysRemaining} days of stock remaining vs. ${leadTimeDays}-day supplier lead time`
      );
    }

    recs.push({
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      category: product.category,
      supplierId: product.supplierId,
      supplierName: supplier?.name ?? 'Unassigned Supplier',
      leadTimeDays,
      availableQuantity,
      quantityOnOrder,
      effectivePosition,
      reorderPoint: product.reorderPoint,
      safetyStockLevel: product.safetyStockLevel,
      maxStockLevel: targetStock,
      averageDailyUsage: adu,
      estimatedDaysRemaining: daysRemaining,
      recommendedOrderQty,
      estimatedLineCostCad: Math.round(recommendedOrderQty * product.purchaseCostCad * 100) / 100,
      urgency,
      rationale: `${reasons.join('; ')}. Target stock set to ${targetStock} ${product.unitOfMeasure}(s).`,
    });
  }

  return recs.sort((a, b) => {
    const rank = { Critical: 0, Recommended: 1, Watch: 2 };
    return rank[a.urgency] - rank[b.urgency] || b.estimatedLineCostCad - a.estimatedLineCostCad;
  });
}

export function computeIntelligenceInsights(
  products: Product[],
  movements: StockMovement[],
  suppliers: Supplier[],
  purchaseOrders: PurchaseOrder[]
): IntelligenceInsight[] {
  const insights: IntelligenceInsight[] = [];
  const forecasts = computeForecasts(products, movements, purchaseOrders, 90);
  const forecastMap = new Map(forecasts.map((f) => [f.productId, f]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
  const now = Date.now();

  for (const product of products) {
    if (product.status === 'Archived') continue;
    const available = getAvailableQuantity(product);
    const onOrder = getQuantityOnOrder(product.id, purchaseOrders);
    const forecast = forecastMap.get(product.id);
    const supplier = supplierMap.get(product.supplierId);
    const prodMovements = movements.filter((m) => m.productId === product.id);

    // 1. Out of Stock
    if (product.quantityOnHand <= 0) {
      insights.push({
        id: `ins-oos-${product.id}`,
        category: 'Out of Stock',
        severity: 'critical',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} is completely out of stock`,
        explanation: `Physical quantity on hand is 0 ${product.unitOfMeasure}(s). ${
          onOrder > 0
            ? `${onOrder} unit(s) are currently on open purchase order(s).`
            : 'No active purchase order covers this shortage.'
        }`,
        recordedBasis: `Ledger quantityOnHand = 0 · Open PO units = ${onOrder}`,
        recommendedAction:
          onOrder > 0
            ? `Expedite delivery from ${supplier?.name ?? 'supplier'} or receive open PO upon arrival.`
            : `Create a purchase order with ${supplier?.name ?? 'supplier'} (${supplier?.leadTimeDays ?? 3}d lead time).`,
        metricValue: '0 on hand',
      });
      continue;
    }

    // 2. Low Stock
    if (available <= product.reorderPoint) {
      insights.push({
        id: `ins-low-${product.id}`,
        category: 'Low Stock',
        severity: available <= product.minStockThreshold ? 'critical' : 'warning',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} is below reorder threshold (${available} available)`,
        explanation: `Available quantity (${available}) is below the configured reorder point (${product.reorderPoint}).${
          forecast?.estimatedDaysRemaining !== null && forecast?.estimatedDaysRemaining !== undefined
            ? ` At recent usage of ${forecast.averageDailyUsage}/day, stock covers ~${forecast.estimatedDaysRemaining} days.`
            : ''
        }`,
        recordedBasis: `On Hand ${product.quantityOnHand} − Reserved ${product.reservedQuantity} = ${available} available · Reorder Point ${product.reorderPoint}`,
        recommendedAction:
          onOrder > 0
            ? `${onOrder} unit(s) already on order. Monitor inbound delivery.`
            : `Generate replenishment draft PO via Replenishment module.`,
        metricValue: `${available} / ${product.reorderPoint} ROP`,
      });
    }

    // 3. Excess Inventory
    if (product.maxStockLevel > 0 && product.quantityOnHand > product.maxStockLevel) {
      const excessUnits = product.quantityOnHand - product.maxStockLevel;
      const excessValue = excessUnits * product.purchaseCostCad;
      insights.push({
        id: `ins-exc-${product.id}`,
        category: 'Excess Inventory',
        severity: 'warning',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} holds ${excessUnits} units above max stock target`,
        explanation: `Current stock (${product.quantityOnHand}) exceeds configured maximum stock level (${product.maxStockLevel}), tying up $${excessValue.toFixed(
          2
        )} CAD in working capital.`,
        recordedBasis: `Quantity on hand ${product.quantityOnHand} vs maxStockLevel ${product.maxStockLevel}`,
        recommendedAction: 'Pause reordering and review supplier return eligibility or inter-bay transfer.',
        metricValue: `+$${excessValue.toFixed(0)} CAD excess`,
      });
    }

    // 4. Slow-Moving & Obsolescence Risk (90+ days since last consumption/movement)
    if (forecast && forecast.daysSinceLastMovement !== null && forecast.daysSinceLastMovement >= 90) {
      const tiedUp = product.quantityOnHand * product.purchaseCostCad;
      insights.push({
        id: `ins-slow-${product.id}`,
        category: forecast.daysSinceLastMovement >= 105 ? 'Obsolescence Risk' : 'Slow-Moving',
        severity: tiedUp > 1000 ? 'warning' : 'info',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} has had no stock movement for ${forecast.daysSinceLastMovement} days`,
        explanation: `No repair consumption or outward movement recorded since ${forecast.lastMovementDate?.slice(
          0,
          10
        )}. ${product.quantityOnHand} unit(s) represent $${tiedUp.toFixed(2)} CAD in stagnant inventory.`,
        recordedBasis: `Last movement ${forecast.daysSinceLastMovement} days ago · Value $${tiedUp.toFixed(2)} CAD`,
        recommendedAction:
          tiedUp > 1000
            ? 'Evaluate supplier RMA credit or wholesale liquidation to specialty Euro/performance shops.'
            : 'Verify part compatibility against active bay bookings; consider reducing max stock level.',
        metricValue: `${forecast.daysSinceLastMovement}d dormant`,
      });
    }

    // 5. Unusual Consumption Spike (last 7d rate vs prior 60d baseline)
    const sevenDaysCutoff = now - 7 * MS_PER_DAY;
    const sixtyDaysCutoff = now - 67 * MS_PER_DAY;
    const recent7dQty = prodMovements
      .filter((m) => m.type === 'REPAIR_CONSUMED' && new Date(m.occurredAt).getTime() >= sevenDaysCutoff)
      .reduce((s, m) => s + Math.abs(m.quantityDelta), 0);
    const baselineQty = prodMovements
      .filter(
        (m) =>
          m.type === 'REPAIR_CONSUMED' &&
          new Date(m.occurredAt).getTime() < sevenDaysCutoff &&
          new Date(m.occurredAt).getTime() >= sixtyDaysCutoff
      )
      .reduce((s, m) => s + Math.abs(m.quantityDelta), 0);

    const recentDaily = recent7dQty / 7;
    const baselineDaily = baselineQty / 60;
    if (recent7dQty >= 3 && baselineDaily > 0 && recentDaily >= baselineDaily * 2.2) {
      insights.push({
        id: `ins-spike-${product.id}`,
        category: 'Unusual Consumption',
        severity: 'warning',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} 7-day usage surged ${(recentDaily / baselineDaily).toFixed(1)}× above baseline`,
        explanation: `Consumed ${recent7dQty} unit(s) in the last 7 days (${recentDaily.toFixed(
          2
        )}/day) compared with prior 60-day baseline (${baselineDaily.toFixed(2)}/day).`,
        recordedBasis: `7d consumed = ${recent7dQty} vs 60d baseline = ${baselineQty}`,
        recommendedAction: 'Confirm whether surge reflects seasonal weather demand or bulk fleet work before raising safety stock.',
        metricValue: `${recent7dQty} used / 7d`,
      });
    }

    // 6. Potential Inventory Discrepancy (cycle count adjustments or write-offs in last 30d)
    const thirtyDaysCutoff = now - 30 * MS_PER_DAY;
    const varianceMovements = prodMovements.filter(
      (m) =>
        (m.type === 'STOCK_ADJUSTMENT' || m.type === 'DAMAGED_WRITEOFF') &&
        new Date(m.occurredAt).getTime() >= thirtyDaysCutoff
    );
    if (varianceMovements.length > 0) {
      const netVariance = varianceMovements.reduce((s, m) => s + m.quantityDelta, 0);
      insights.push({
        id: `ins-disc-${product.id}`,
        category: 'Inventory Discrepancy',
        severity: 'info',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} recorded a recent cycle-count variance or write-off`,
        explanation: `${varianceMovements.length} adjustment/write-off transaction(s) recorded in the last 30 days (net ${
          netVariance > 0 ? `+${netVariance}` : netVariance
        } units). Reason: "${varianceMovements[0].reason}".`,
        recordedBasis: `${varianceMovements.length} adjustment log(s) in 30d`,
        recommendedAction: 'Schedule physical bin spot-check and verify work-order parts billing discipline.',
        metricValue: `${netVariance > 0 ? `+${netVariance}` : netVariance} adj`,
      });
    }
  }

  return insights.sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

export interface DashboardMetrics {
  totalInventoryValueCad: number;
  totalRetailValueCad: number;
  totalActiveSkus: number;
  totalUnitsOnHand: number;
  lowStockCount: number;
  outOfStockCount: number;
  excessStockCount: number;
  replenishmentCount: number;
  slowMovingValueCad: number;
  annualizedTurnover: number | null;
  cogsInRangeCad: number;
  purchasingInRangeCad: number;
  categoryValuation: { category: PartCategory; valueCad: number; units: number }[];
  dailyMovementSeries: { date: string; consumedValueCad: number; purchasedValueCad: number }[];
  healthDistribution: {
    healthy: number;
    lowStock: number;
    outOfStock: number;
    excess: number;
  };
}

export function computeDashboardMetrics(
  products: Product[],
  movements: StockMovement[],
  suppliers: Supplier[],
  purchaseOrders: PurchaseOrder[],
  dateRangeDays = 30,
  categoryFilter: PartCategory | 'ALL' = 'ALL'
): DashboardMetrics {
  const activeProducts = products.filter(
    (p) => p.status !== 'Archived' && (categoryFilter === 'ALL' || p.category === categoryFilter)
  );
  const activeIds = new Set(activeProducts.map((p) => p.id));

  let totalInventoryValueCad = 0;
  let totalRetailValueCad = 0;
  let totalUnitsOnHand = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let excessStockCount = 0;
  let healthyCount = 0;

  const catMap = new Map<PartCategory, { valueCad: number; units: number }>();

  for (const p of activeProducts) {
    const val = p.quantityOnHand * p.purchaseCostCad;
    const ret = p.quantityOnHand * p.sellingPriceCad;
    totalInventoryValueCad += val;
    totalRetailValueCad += ret;
    totalUnitsOnHand += p.quantityOnHand;

    const status = getProductStockStatus(p);
    if (status === 'Out of Stock') outOfStockCount++;
    else if (status === 'Low Stock') lowStockCount++;
    else if (status === 'Excess Stock') excessStockCount++;
    else if (status === 'Healthy') healthyCount++;

    const prev = catMap.get(p.category) ?? { valueCad: 0, units: 0 };
    catMap.set(p.category, {
      valueCad: prev.valueCad + val,
      units: prev.units + p.quantityOnHand,
    });
  }

  const forecasts = computeForecasts(activeProducts, movements, purchaseOrders, 90);
  const slowMovingIds = new Set(
    forecasts
      .filter((f) => f.daysSinceLastMovement !== null && f.daysSinceLastMovement >= 90)
      .map((f) => f.productId)
  );
  const slowMovingValueCad = activeProducts
    .filter((p) => slowMovingIds.has(p.id))
    .reduce((sum, p) => sum + p.quantityOnHand * p.purchaseCostCad, 0);

  const recs = computeReplenishmentRecommendations(activeProducts, movements, suppliers, purchaseOrders);

  const now = Date.now();
  const rangeCutoff = now - dateRangeDays * MS_PER_DAY;
  const filteredMovements = movements.filter(
    (m) => activeIds.has(m.productId) && new Date(m.occurredAt).getTime() >= rangeCutoff
  );

  const cogsInRangeCad = filteredMovements
    .filter((m) => m.type === 'REPAIR_CONSUMED' || m.type === 'DAMAGED_WRITEOFF')
    .reduce((sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCostCad, 0);

  const purchasingInRangeCad = filteredMovements
    .filter((m) => m.type === 'PURCHASE_RECEIVED')
    .reduce((sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCostCad, 0);

  const annualizedCogs = (cogsInRangeCad / Math.max(1, dateRangeDays)) * 365;
  const annualizedTurnover =
    totalInventoryValueCad > 0 ? Math.round((annualizedCogs / totalInventoryValueCad) * 10) / 10 : null;

  // Build bucketed trend series (6 periods across dateRangeDays)
  const buckets = 6;
  const bucketMs = (dateRangeDays * MS_PER_DAY) / buckets;
  const dailyMovementSeries: DashboardMetrics['dailyMovementSeries'] = [];
  for (let i = 0; i < buckets; i++) {
    const start = rangeCutoff + i * bucketMs;
    const end = start + bucketMs;
    const label = new Date(end).toISOString().slice(5, 10);
    const inBucket = filteredMovements.filter((m) => {
      const t = new Date(m.occurredAt).getTime();
      return t >= start && t <= end;
    });
    const consumedValueCad = inBucket
      .filter((m) => m.type === 'REPAIR_CONSUMED')
      .reduce((s, m) => s + Math.abs(m.quantityDelta) * m.unitCostCad, 0);
    const purchasedValueCad = inBucket
      .filter((m) => m.type === 'PURCHASE_RECEIVED')
      .reduce((s, m) => s + Math.abs(m.quantityDelta) * m.unitCostCad, 0);

    dailyMovementSeries.push({
      date: label,
      consumedValueCad: Math.round(consumedValueCad),
      purchasedValueCad: Math.round(purchasedValueCad),
    });
  }

  const categoryValuation = Array.from(catMap.entries())
    .map(([category, v]) => ({ category, valueCad: Math.round(v.valueCad), units: v.units }))
    .sort((a, b) => b.valueCad - a.valueCad);

  return {
    totalInventoryValueCad,
    totalRetailValueCad,
    totalActiveSkus: activeProducts.length,
    totalUnitsOnHand,
    lowStockCount,
    outOfStockCount,
    excessStockCount,
    replenishmentCount: recs.length,
    slowMovingValueCad,
    annualizedTurnover,
    cogsInRangeCad,
    purchasingInRangeCad,
    categoryValuation,
    dailyMovementSeries,
    healthDistribution: {
      healthy: healthyCount,
      lowStock: lowStockCount,
      outOfStock: outOfStockCount,
      excess: excessStockCount,
    },
  };
}

export interface RecordMovementInput {
  productId: string;
  type: StockMovementType;
  quantity: number; // positive magnitude, or signed for STOCK_ADJUSTMENT
  adjustmentDirection?: 'increase' | 'decrease';
  releaseReserved?: boolean;
  reason: string;
  referenceType?: StockMovement['referenceType'];
  referenceCode?: string;
  destinationLocation?: string;
  locationId?: string;
}

export function applyStockMovement(
  state: AppState,
  input: RecordMovementInput
): { nextState: AppState; movement: StockMovement } | { error: string } {
  const productIndex = state.products.findIndex((p) => p.id === input.productId);
  if (productIndex === -1) {
    return { error: 'Selected product was not found in the inventory ledger.' };
  }
  const product = state.products[productIndex];
  if (product.status === 'Archived') {
    return { error: 'Cannot record stock movements against an archived SKU.' };
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    return { error: 'Movement quantity must be greater than zero.' };
  }
  if (!input.reason.trim()) {
    return { error: 'A movement reason or work-order/PO note is required for auditability.' };
  }

  let delta = 0;
  if (
    input.type === 'PURCHASE_RECEIVED' ||
    input.type === 'CUSTOMER_RETURN'
  ) {
    delta = input.quantity;
  } else if (
    input.type === 'REPAIR_CONSUMED' ||
    input.type === 'SUPPLIER_RETURN' ||
    input.type === 'DAMAGED_WRITEOFF'
  ) {
    delta = -input.quantity;
  } else if (input.type === 'STOCK_ADJUSTMENT') {
    delta = input.adjustmentDirection === 'decrease' ? -input.quantity : input.quantity;
  } else if (input.type === 'INVENTORY_TRANSFER') {
    // Inter-bin or inter-location transfer: if destinationLocation is a different shop location ID, update location or net 0 if intra-shop bin transfer
    delta = 0;
  }

  const previousOnHand = product.quantityOnHand;
  const newOnHand = previousOnHand + delta;

  if (newOnHand < 0) {
    return {
      error: `Insufficient physical stock for ${product.sku}. On hand is ${previousOnHand} ${product.unitOfMeasure}(s), cannot deduct ${Math.abs(delta)}.`,
    };
  }

  const nextReserved =
    input.type === 'REPAIR_CONSUMED' && input.releaseReserved
      ? Math.max(0, product.reservedQuantity - input.quantity)
      : Math.min(product.reservedQuantity, newOnHand);

  const activeUser = state.users.find((u) => u.id === state.activeUserId) ?? state.users[0];
  const nowIso = new Date().toISOString();

  const movement: StockMovement = {
    id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    shopId: state.settings.shopId,
    locationId: input.locationId ?? product.locationId,
    productId: product.id,
    sku: product.sku,
    productName: product.name,
    type: input.type,
    quantityDelta: delta,
    absoluteQuantity: input.quantity,
    previousOnHand,
    newOnHand,
    unitCostCad: product.purchaseCostCad,
    occurredAt: nowIso,
    userId: activeUser.id,
    userName: activeUser.name,
    reason: input.reason.trim(),
    referenceType: input.referenceType ?? 'NONE',
    referenceCode: input.referenceCode?.trim() || undefined,
    destinationLocation: input.destinationLocation?.trim() || undefined,
    isDemoData: state.settings.isDemoDataset,
  };

  const updatedProduct: Product = {
    ...product,
    quantityOnHand: newOnHand,
    reservedQuantity: nextReserved,
    storageLocation:
      input.type === 'INVENTORY_TRANSFER' && input.destinationLocation?.trim()
        ? input.destinationLocation.trim()
        : product.storageLocation,
    updatedAt: nowIso,
  };

  const nextProducts = [...state.products];
  nextProducts[productIndex] = updatedProduct;

  const auditEntry = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    shopId: state.settings.shopId,
    timestamp: nowIso,
    userId: activeUser.id,
    userName: activeUser.name,
    userRole: activeUser.role,
    action: input.type,
    entityType: 'MOVEMENT' as const,
    entityId: movement.id,
    summary: `${getMovementTypeLabel(input.type)}: ${product.sku} (${previousOnHand} → ${newOnHand}) — ${input.reason.trim()}`,
  };

  return {
    movement,
    nextState: {
      ...state,
      products: nextProducts,
      movements: [movement, ...state.movements],
      auditLogs: [auditEntry, ...state.auditLogs],
    },
  };
}
