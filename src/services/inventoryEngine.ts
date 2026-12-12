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

export function getQuantityOnDraftOrApproved(
  productId: string,
  purchaseOrders: PurchaseOrder[]
): number {
  return purchaseOrders
    .filter((po) => po.status === 'Draft' || po.status === 'Approved')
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
    case 'STOCK_RESERVATION':
    case 'RESERVATION_RELEASE':
    case 'INVENTORY_TRANSFER':
    case 'STOCK_ADJUSTMENT':
      return 0; // reservation or caller-signed delta
  }
}

export function getMovementTypeLabel(type: StockMovementType): string {
  switch (type) {
    case 'PURCHASE_RECEIVED':
      return 'Purchase Received';
    case 'REPAIR_CONSUMED':
      return 'Consumed on Repair Job';
    case 'STOCK_RESERVATION':
      return 'Reserved for Repair Job';
    case 'RESERVATION_RELEASE':
      return 'Reservation Released';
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
        .filter((m) => {
          if (m.productId !== product.id) return false;
          const t = new Date(m.occurredAt).getTime();
          return Number.isFinite(t) && t <= now;
        })
        .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

      const lastMovementDate = productMovements[0]?.occurredAt ?? null;
      const daysSinceLastMovement = lastMovementDate
        ? Math.max(0, Math.floor((now - new Date(lastMovementDate).getTime()) / MS_PER_DAY))
        : null;

      const consumptionEvents = productMovements.filter((m) => {
        if (m.type !== 'REPAIR_CONSUMED') return false;
        const t = new Date(m.occurredAt).getTime();
        return t >= cutoff && t <= now;
      });

      const totalConsumedInWindow = consumptionEvents.reduce(
        (sum, m) => sum + Math.abs(m.quantityDelta),
        0
      );

      const createdTime = new Date(product.createdAt).getTime();
      const validCreatedTime = Number.isFinite(createdTime) ? createdTime : now;

      const latestEvent = consumptionEvents[0];
      const earliestEvent = consumptionEvents[consumptionEvents.length - 1];
      const latestEventTime = latestEvent ? new Date(latestEvent.occurredAt).getTime() : null;
      const earliestEventTime = earliestEvent ? new Date(earliestEvent.occurredAt).getTime() : null;

      const observationDays =
        earliestEventTime !== null
          ? Math.min(
              windowDays,
              Math.max(
                7,
                Math.round((now - Math.max(earliestEventTime, validCreatedTime)) / MS_PER_DAY)
              )
            )
          : Math.min(windowDays, Math.max(7, Math.floor((now - validCreatedTime) / MS_PER_DAY)));

      const spanDaysExact =
        latestEventTime !== null && earliestEventTime !== null
          ? Math.max(0, (latestEventTime - earliestEventTime) / MS_PER_DAY)
          : 0;
      const historySpanDays = consumptionEvents.length > 0 ? Math.max(1, Math.round(spanDaysExact)) : 0;
      const daysSinceMostRecent =
        latestEventTime !== null ? (now - latestEventTime) / MS_PER_DAY : null;

      const averageDailyUsage =
        totalConsumedInWindow > 0 ? totalConsumedInWindow / observationDays : 0;
      const averageMonthlyUsage = averageDailyUsage * 30.4;

      const availableQuantity = getAvailableQuantity(product);
      const quantityOnOrder = getQuantityOnOrder(product.id, purchaseOrders);

      let confidence: ForecastConfidence = 'Unavailable';
      if (consumptionEvents.length === 0) {
        confidence = 'Unavailable';
      } else if (
        consumptionEvents.length >= 6 &&
        daysSinceMostRecent !== null &&
        daysSinceMostRecent <= 21 &&
        spanDaysExact >= 45
      ) {
        confidence = 'High';
      } else if (
        consumptionEvents.length >= 3 &&
        daysSinceMostRecent !== null &&
        daysSinceMostRecent <= 30
      ) {
        confidence = 'Medium';
      } else {
        confidence = 'Preliminary';
      }

      const isReliable = confidence === 'High' || confidence === 'Medium';

      const estimatedDaysRemaining =
        isReliable && averageDailyUsage > 0
          ? Math.round((availableQuantity / averageDailyUsage) * 10) / 10
          : null;

      const inboundAdjustedDaysRemaining =
        isReliable && averageDailyUsage > 0
          ? Math.round(((availableQuantity + quantityOnOrder) / averageDailyUsage) * 10) / 10
          : null;

      let earliestInboundEtaDate: string | null = null;
      if (quantityOnOrder > 0) {
        for (const po of purchaseOrders) {
          if (po.status !== 'Ordered' && po.status !== 'Partially Received') continue;
          const hasRemaining = po.lines.some(
            (l) => l.productId === product.id && l.orderedQty - l.receivedQty > 0
          );
          if (!hasRemaining) continue;
          const datePart = po.expectedDeliveryDate?.slice(0, 10);
          if (!datePart || Number.isNaN(new Date(datePart).getTime())) continue;
          if (earliestInboundEtaDate === null || datePart < earliestInboundEtaDate) {
            earliestInboundEtaDate = datePart;
          }
        }
      }

      const availableStockoutDate =
        estimatedDaysRemaining !== null
          ? new Date(now + estimatedDaysRemaining * MS_PER_DAY).toISOString().slice(0, 10)
          : null;

      const coveredByInboundStock =
        isReliable &&
        quantityOnOrder > 0 &&
        earliestInboundEtaDate !== null &&
        availableStockoutDate !== null &&
        earliestInboundEtaDate <= availableStockoutDate;

      const projectedStockoutDate =
        isReliable && !coveredByInboundStock && inboundAdjustedDaysRemaining !== null
          ? new Date(now + inboundAdjustedDaysRemaining * MS_PER_DAY).toISOString().slice(0, 10)
          : null;

      const dataQualityWarning =
        confidence === 'Unavailable' || confidence === 'Preliminary'
          ? 'Insufficient historical data for a reliable forecast.'
          : null;

      const seasonalNote: string | null = null;

      return {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        category: product.category,
        availableQuantity,
        quantityOnOrder,
        observationDays,
        historySpanDays,
        consumptionEvents: consumptionEvents.length,
        totalConsumedInWindow,
        averageDailyUsage: Math.round(averageDailyUsage * 100) / 100,
        averageMonthlyUsage: Math.round(averageMonthlyUsage * 10) / 10,
        estimatedDaysRemaining,
        inboundAdjustedDaysRemaining,
        coveredByInboundStock,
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
    const quantityDraftOrApproved = getQuantityOnDraftOrApproved(product.id, purchaseOrders);
    const effectivePosition = availableQuantity + quantityOnOrder;
    const leadTimeDays = supplier?.leadTimeDays ?? 3;
    const adu = forecast?.averageDailyUsage ?? 0;
    const inboundDaysRemaining = forecast?.inboundAdjustedDaysRemaining ?? null;

    const belowReorder = effectivePosition <= product.reorderPoint;
    const runwayRisk = inboundDaysRemaining !== null && inboundDaysRemaining < leadTimeDays + 7;

    if (!belowReorder && !runwayRisk) {
      continue;
    }

    const targetStock =
      product.maxStockLevel > product.reorderPoint
        ? product.maxStockLevel
        : Math.ceil(product.safetyStockLevel + adu * (leadTimeDays + 21));

    const rawOrderQty = targetStock - effectivePosition - quantityDraftOrApproved;
    if (rawOrderQty <= 0) continue;

    const isDiscreteUnit =
      product.unitOfMeasure === 'Each' ||
      product.unitOfMeasure === 'Set' ||
      product.unitOfMeasure === 'Pair';
    const recommendedOrderQty = isDiscreteUnit
      ? Math.ceil(rawOrderQty)
      : Math.round(rawOrderQty * 100) / 100;

    if (recommendedOrderQty <= 0) continue;

    let urgency: ReplenishmentRecommendation['urgency'] = 'Recommended';
    if (product.quantityOnHand <= 0 || availableQuantity <= product.safetyStockLevel) {
      urgency = 'Critical';
    } else if (effectivePosition > product.reorderPoint && runwayRisk) {
      urgency = 'Watch';
    }

    const reasons: string[] = [];
    if (belowReorder) {
      reasons.push(
        `Effective position (${effectivePosition} = ${availableQuantity} avail + ${quantityOnOrder} on order) is at or below reorder point (${product.reorderPoint})`
      );
    }
    if (inboundDaysRemaining !== null && runwayRisk) {
      reasons.push(
        `Inbound-adjusted cover (${inboundDaysRemaining}d) is below ${leadTimeDays + 7}d threshold (${leadTimeDays}d lead + 7d)`
      );
    }

    const arithmetic =
      quantityDraftOrApproved > 0
        ? `Order ${recommendedOrderQty} ${product.unitOfMeasure}(s) = target ${targetStock} − effective ${effectivePosition} − ${quantityDraftOrApproved} on draft/approved POs.`
        : `Order ${recommendedOrderQty} ${product.unitOfMeasure}(s) = target ${targetStock} − effective ${effectivePosition}.`;

    recs.push({
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      category: product.category,
      supplierId: product.supplierId,
      supplierName: supplier?.name ?? 'Unassigned Supplier',
      leadTimeDays,
      currentStock: product.quantityOnHand,
      reservedQuantity: product.reservedQuantity,
      availableQuantity,
      quantityOnOrder,
      quantityDraftOrApproved,
      effectivePosition,
      reorderPoint: product.reorderPoint,
      safetyStockLevel: product.safetyStockLevel,
      maxStockLevel: targetStock,
      averageDailyUsage: adu,
      estimatedDaysRemaining: inboundDaysRemaining,
      unitCostCad: product.purchaseCostCad,
      recommendedOrderQty,
      estimatedLineCostCad: Math.round(recommendedOrderQty * product.purchaseCostCad * 100) / 100,
      urgency,
      rationale: `${reasons.join('; ')}. ${arithmetic}`,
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
      const lostRevPerUnit = Math.max(0, product.sellingPriceCad - product.purchaseCostCad);
      const monthlyRate = forecast?.averageMonthlyUsage ?? 0;
      insights.push({
        id: `ins-oos-${product.id}`,
        category: 'Out of Stock',
        severity: 'critical',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} is completely out of stock`,
        whatDetected: `Physical quantity on hand has reached 0 ${product.unitOfMeasure}(s) (Reorder Point: ${product.reorderPoint}).`,
        whyItMatters:
          'Active repair jobs requiring this part face bay delays until replenishment arrives from the supplier.',
        supportingData: `On Hand: 0 · Reserved: ${product.reservedQuantity} · On Order: ${onOrder} · 90d Usage: ${
          forecast?.totalConsumedInWindow ?? 0
        } unit(s)`,
        financialImpact:
          monthlyRate > 0 && lostRevPerUnit > 0
            ? `Gross margin at risk ~$${(monthlyRate * lostRevPerUnit).toFixed(
                2
              )} CAD/mo based on ${monthlyRate.toFixed(1)}/mo historical usage ($${lostRevPerUnit.toFixed(
                2
              )}/unit margin).`
            : `Unit purchase cost $${product.purchaseCostCad.toFixed(2)} CAD · Selling price $${product.sellingPriceCad.toFixed(
                2
              )} CAD.`,
        recommendedAction:
          onOrder > 0
            ? `Expedite delivery from ${supplier?.name ?? 'supplier'} or receive open PO upon arrival.`
            : `Create a Draft PO with ${supplier?.name ?? 'supplier'} (${supplier?.leadTimeDays ?? 3}d lead time).`,
        metricValue: '0 on hand',
      });
      continue;
    }

    // 2. Low Stock (or informational inbound-covered note)
    if (available <= product.reorderPoint) {
      const effectivePosition = available + onOrder;
      if (effectivePosition > product.reorderPoint) {
        insights.push({
          id: `ins-low-${product.id}`,
          category: 'Low Stock',
          severity: 'info',
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          headline: `${product.sku} — Low available, covered by inbound stock`,
          whatDetected: `Low available, covered by inbound stock (${available} available ≤ ${product.reorderPoint} ROP; ${onOrder} on order brings effective position to ${effectivePosition}).`,
          whyItMatters: `Shelf available stock is below the reorder point (${product.reorderPoint}), but inbound supplier orders cover the gap.`,
          supportingData: `On Hand: ${product.quantityOnHand} · Reserved: ${product.reservedQuantity} · Available: ${available} · On Order: ${onOrder} · Effective: ${effectivePosition} · ROP: ${product.reorderPoint}`,
          financialImpact: `${onOrder} unit(s) already on order; $0.00 CAD additional replenishment required.`,
          recommendedAction: `Monitor ${onOrder} inbound unit(s) on open PO; no additional purchase order needed.`,
          metricValue: 'Inbound covered',
        });
      } else {
        const targetLevel = product.maxStockLevel || product.reorderPoint * 2;
        const targetOrder = Math.max(0, targetLevel - effectivePosition);
        const estOrderCost = targetOrder * product.purchaseCostCad;
        insights.push({
          id: `ins-low-${product.id}`,
          category: 'Low Stock',
          severity: available <= product.minStockThreshold ? 'critical' : 'warning',
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          headline: `${product.sku} is below reorder threshold (${available} available)`,
          whatDetected: `Effective position (${effectivePosition} = ${available} avail + ${onOrder} on order) is at or below the reorder point (${product.reorderPoint}).`,
          whyItMatters:
            forecast?.inboundAdjustedDaysRemaining !== null &&
            forecast?.inboundAdjustedDaysRemaining !== undefined
              ? `At recorded usage of ${forecast.averageDailyUsage}/day, inbound-adjusted stock covers ~${forecast.inboundAdjustedDaysRemaining} day(s) vs. ${
                  supplier?.leadTimeDays ?? 3
                }-day supplier lead time.`
              : `Stock buffer has fallen below configured reorder point (${product.reorderPoint}); lead time is ${
                  supplier?.leadTimeDays ?? 3
                } day(s).`,
          supportingData: `On Hand: ${product.quantityOnHand} · Reserved: ${product.reservedQuantity} · Available: ${available} · On Order: ${onOrder} · ROP: ${product.reorderPoint}`,
          financialImpact:
            targetOrder > 0
              ? `Estimated replenishment to target max (${targetLevel}): $${estOrderCost.toFixed(
                  2
                )} CAD pre-tax (${targetOrder} × $${product.purchaseCostCad.toFixed(2)}).`
              : `Effective position (${effectivePosition}) already meets target max (${targetLevel}); $0.00 CAD additional replenishment needed.`,
          recommendedAction:
            onOrder > 0
              ? `${onOrder} unit(s) already on order; review remaining gap via Replenishment.`
              : `Review and draft a purchase order via Replenishment.`,
          metricValue: `${available} / ${product.reorderPoint} ROP`,
        });
      }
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
        whatDetected: `Quantity on hand (${product.quantityOnHand}) exceeds configured Max Stock Level (${product.maxStockLevel}) by ${excessUnits} unit(s).`,
        whyItMatters:
          'Excess stock ties up cash in parts shelving and increases shelf-wear or obsolescence exposure.',
        supportingData: `On Hand: ${product.quantityOnHand} · Max Target: ${product.maxStockLevel} · 90d Consumed: ${
          forecast?.totalConsumedInWindow ?? 0
        }`,
        financialImpact: `$${excessValue.toFixed(2)} CAD working capital held above max target (${excessUnits} × $${product.purchaseCostCad.toFixed(
          2
        )} CAD).`,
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
        whatDetected: `Zero outward consumption or movement recorded for ${forecast.daysSinceLastMovement} days (last activity ${forecast.lastMovementDate?.slice(
          0,
          10
        )}).`,
        whyItMatters:
          'Dormant automotive components lose warranty shelf life and lock up working capital that could fund fast-moving consumables.',
        supportingData: `On Hand: ${product.quantityOnHand} · Last Movement: ${forecast.lastMovementDate?.slice(
          0,
          10
        )} · Unit Cost: $${product.purchaseCostCad.toFixed(2)} CAD`,
        financialImpact: `$${tiedUp.toFixed(2)} CAD tied up in stagnant inventory (${product.quantityOnHand} × $${product.purchaseCostCad.toFixed(
          2
        )} CAD).`,
        recommendedAction:
          tiedUp > 1000
            ? 'Evaluate supplier RMA credit or wholesale transfer to specialty repair shops.'
            : 'Verify part compatibility against booked vehicles and lower max stock level.',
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
      const surgeSpend7d = recent7dQty * product.purchaseCostCad;
      insights.push({
        id: `ins-spike-${product.id}`,
        category: 'Unusual Consumption',
        severity: 'warning',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} 7-day usage surged ${(recentDaily / baselineDaily).toFixed(1)}× above baseline`,
        whatDetected: `7-day repair consumption reached ${recent7dQty} unit(s) (${recentDaily.toFixed(
          2
        )}/day) vs. prior 60-day baseline of ${baselineDaily.toFixed(2)}/day.`,
        whyItMatters:
          'Sudden consumption spikes can exhaust safety stock faster than static reorder points anticipate.',
        supportingData: `Last 7d: ${recent7dQty} units · Prior 60d: ${baselineQty} units · Current Available: ${available}`,
        financialImpact: `$${surgeSpend7d.toFixed(2)} CAD replacement value consumed in the past 7 days.`,
        recommendedAction:
          'Confirm whether surge reflects seasonal weather demand or bulk fleet work before raising safety stock.',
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
      const varianceValue = Math.abs(netVariance) * product.purchaseCostCad;
      insights.push({
        id: `ins-disc-${product.id}`,
        category: 'Inventory Discrepancy',
        severity: 'info',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} recorded a recent cycle-count variance or write-off`,
        whatDetected: `${varianceMovements.length} adjustment/write-off entry(s) posted in the last 30 days (net ${
          netVariance > 0 ? `+${netVariance}` : netVariance
        } units).`,
        whyItMatters:
          'Repeated stock adjustments or damage write-offs indicate unbilled repair parts, bin misplacement, or handling loss.',
        supportingData: `Latest Note: "${varianceMovements[0].reason}" · Ref: ${
          varianceMovements[0].referenceCode || varianceMovements[0].type
        }`,
        financialImpact:
          varianceValue > 0
            ? `$${varianceValue.toFixed(2)} CAD inventory cost variance recorded over 30 days.`
            : 'Zero net cost variance.',
        recommendedAction:
          'Schedule a physical bin spot-check and verify work-order parts billing discipline.',
        metricValue: `${netVariance > 0 ? `+${netVariance}` : netVariance} adj`,
      });
    }
  }

  return insights.sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

export interface InventoryAlertItem {
  id: string;
  alertType: 'Out of Stock' | 'Low Stock' | 'Excess Stock';
  severity: 'critical' | 'warning';
  product: Product;
  availableQuantity: number;
  quantityOnOrder: number;
  supplierName: string;
  supplierLeadDays: number;
  recentMovements: StockMovement[];
  recommendedAction: string;
}

export function computeInventoryAlerts(
  products: Product[],
  movements: StockMovement[],
  suppliers: Supplier[],
  purchaseOrders: PurchaseOrder[]
): InventoryAlertItem[] {
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
  const alerts: InventoryAlertItem[] = [];

  for (const product of products) {
    const status = getProductStockStatus(product);
    if (status !== 'Out of Stock' && status !== 'Low Stock' && status !== 'Excess Stock') {
      continue;
    }
    const supplier = supplierMap.get(product.supplierId);
    const available = getAvailableQuantity(product);
    const onOrder = getQuantityOnOrder(product.id, purchaseOrders);
    const effectivePosition = available + onOrder;
    if (status === 'Low Stock' && effectivePosition > product.reorderPoint) {
      continue;
    }
    const recentMovements = movements
      .filter((m) => m.productId === product.id)
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
      .slice(0, 3);

    let recommendedAction = '';
    if (status === 'Out of Stock') {
      recommendedAction =
        onOrder > 0
          ? `Expedite ${onOrder} unit(s) on open PO from ${supplier?.name ?? 'supplier'}.`
          : `Create Draft PO with ${supplier?.name ?? 'supplier'} (${supplier?.leadTimeDays ?? 3}d lead).`;
    } else if (status === 'Low Stock') {
      recommendedAction =
        onOrder > 0
          ? `Monitor ${onOrder} inbound unit(s); verify reserve allocations.`
          : `Review replenishment quantity and draft PO (${supplier?.leadTimeDays ?? 3}d lead).`;
    } else {
      recommendedAction = `Pause reorders; ${
        product.quantityOnHand - product.maxStockLevel
      } unit(s) above Max (${product.maxStockLevel}).`;
    }

    alerts.push({
      id: `alert-${product.id}`,
      alertType: status,
      severity: status === 'Out of Stock' || available <= product.minStockThreshold ? 'critical' : 'warning',
      product,
      availableQuantity: available,
      quantityOnOrder: onOrder,
      supplierName: supplier?.name ?? 'Unassigned Supplier',
      supplierLeadDays: supplier?.leadTimeDays ?? 3,
      recentMovements,
      recommendedAction,
    });
  }

  return alerts.sort((a, b) => {
    const typeRank = { 'Out of Stock': 0, 'Low Stock': 1, 'Excess Stock': 2 };
    return typeRank[a.alertType] - typeRank[b.alertType];
  });
}

export interface DashboardMetrics {
  totalInventoryValueCad: number;
  totalRetailValueCad: number;
  beginningInventoryValueCad: number;
  averageInventoryValueCad: number;
  totalActiveSkus: number;
  totalUnitsOnHand: number;
  totalReservedUnits: number;
  totalAvailableUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  excessStockCount: number;
  replenishmentCount: number;
  slowMovingValueCad: number;
  periodTurnoverRatio: number | null;
  annualizedTurnover: number | null;
  turnoverStatus: 'Computed' | 'Preliminary' | 'Unavailable';
  turnoverMethodologyNote: string;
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
  let totalReservedUnits = 0;
  let totalAvailableUnits = 0;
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
    totalReservedUnits += p.reservedQuantity;
    totalAvailableUnits += getAvailableQuantity(p);

    const status = getProductStockStatus(p);
    if (status === 'Out of Stock') outOfStockCount++;
    else if (status === 'Low Stock') {
      const effectivePos = getAvailableQuantity(p) + getQuantityOnOrder(p.id, purchaseOrders);
      if (effectivePos <= p.reorderPoint) {
        lowStockCount++;
      } else {
        healthyCount++;
      }
    } else if (status === 'Excess Stock') excessStockCount++;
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

  const consumptionMovementsInRange = filteredMovements.filter(
    (m) => m.type === 'REPAIR_CONSUMED' || m.type === 'DAMAGED_WRITEOFF'
  );

  const cogsInRangeCad = consumptionMovementsInRange.reduce(
    (sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCostCad,
    0
  );

  const purchasingInRangeCad = filteredMovements
    .filter((m) => m.type === 'PURCHASE_RECEIVED')
    .reduce((sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCostCad, 0);

  // Reconstruct period beginning inventory value from recorded stock movements in the date range
  const netValueDeltaInRange = filteredMovements.reduce(
    (sum, m) => sum + m.quantityDelta * m.unitCostCad,
    0
  );
  const beginningInventoryValueCad = Math.max(0, totalInventoryValueCad - netValueDeltaInRange);
  const averageInventoryValueCad = Math.max(
    0,
    (beginningInventoryValueCad + totalInventoryValueCad) / 2
  );

  let periodTurnoverRatio: number | null = null;
  let annualizedTurnover: number | null = null;
  let turnoverStatus: DashboardMetrics['turnoverStatus'] = 'Unavailable';
  let turnoverMethodologyNote = '';

  if (averageInventoryValueCad <= 0 || consumptionMovementsInRange.length === 0 || cogsInRangeCad <= 0) {
    turnoverStatus = 'Unavailable';
    turnoverMethodologyNote = `Insufficient consumption records in the ${dateRangeDays}-day window to compute Cost of Goods Consumed ÷ Average Inventory Value.`;
  } else {
    periodTurnoverRatio = Math.round((cogsInRangeCad / averageInventoryValueCad) * 100) / 100;
    const annualizedCogs = (cogsInRangeCad / Math.max(1, dateRangeDays)) * 365;
    annualizedTurnover = Math.round((annualizedCogs / averageInventoryValueCad) * 10) / 10;

    if (dateRangeDays < 30 || consumptionMovementsInRange.length < 3) {
      turnoverStatus = 'Preliminary';
      turnoverMethodologyNote = `Preliminary (${consumptionMovementsInRange.length} event(s) over ${dateRangeDays}d): Period COGS ($${cogsInRangeCad.toFixed(
        2
      )}) ÷ Avg Inventory ($${averageInventoryValueCad.toFixed(2)}) = ${periodTurnoverRatio}× period (${annualizedTurnover}× annualized).`;
    } else {
      turnoverStatus = 'Computed';
      turnoverMethodologyNote = `${dateRangeDays}d COGS ($${cogsInRangeCad.toFixed(
        2
      )}) ÷ Avg Inventory ($${averageInventoryValueCad.toFixed(2)}) = ${periodTurnoverRatio}× period (${annualizedTurnover}× annualized).`;
    }
  }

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
    beginningInventoryValueCad,
    averageInventoryValueCad,
    totalActiveSkus: activeProducts.length,
    totalUnitsOnHand,
    totalReservedUnits,
    totalAvailableUnits,
    lowStockCount,
    outOfStockCount,
    excessStockCount,
    replenishmentCount: recs.length,
    slowMovingValueCad,
    periodTurnoverRatio,
    annualizedTurnover,
    turnoverStatus,
    turnoverMethodologyNote,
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
  quantity: number; // positive magnitude
  adjustmentDirection?: 'increase' | 'decrease';
  releaseReserved?: number;
  reason: string;
  referenceType?: StockMovement['referenceType'];
  referenceCode?: string;
  destinationLocation?: string;
  locationId?: string;
}

export interface StockMovementPreview {
  previousOnHand: number;
  newOnHand: number;
  previousReserved: number;
  newReserved: number;
  previousAvailable: number;
  newAvailable: number;
  delta: number;
  error: string | null;
}

export function previewStockMovement(
  product: Product,
  input: Pick<RecordMovementInput, 'type' | 'quantity' | 'adjustmentDirection' | 'releaseReserved'>
): StockMovementPreview {
  const previousOnHand = product.quantityOnHand;
  const previousReserved = product.reservedQuantity;
  const previousAvailable = getAvailableQuantity(product);

  const invalidQty = !Number.isFinite(input.quantity) || Number.isNaN(input.quantity) || input.quantity <= 0;
  const rawRelease = input.releaseReserved === undefined ? 0 : input.releaseReserved;
  const invalidRelease = !Number.isFinite(rawRelease) || Number.isNaN(rawRelease) || rawRelease < 0;

  let delta = 0;
  if (!invalidQty) {
    if (input.type === 'PURCHASE_RECEIVED' || input.type === 'CUSTOMER_RETURN') {
      delta = input.quantity;
    } else if (
      input.type === 'REPAIR_CONSUMED' ||
      input.type === 'SUPPLIER_RETURN' ||
      input.type === 'DAMAGED_WRITEOFF'
    ) {
      delta = -input.quantity;
    } else if (input.type === 'STOCK_ADJUSTMENT') {
      delta = input.adjustmentDirection === 'decrease' ? -input.quantity : input.quantity;
    }
  }

  const newOnHand = previousOnHand + delta;
  let newReserved = previousReserved;
  if (!invalidQty && input.type === 'STOCK_RESERVATION') {
    newReserved = previousReserved + input.quantity;
  } else if (!invalidQty && input.type === 'RESERVATION_RELEASE') {
    newReserved = previousReserved - input.quantity;
  } else if (!invalidRelease && delta < 0) {
    newReserved = previousReserved - rawRelease;
  }

  const newAvailable = newOnHand - newReserved;

  let error: string | null = null;
  if (product.status === 'Archived') {
    error = 'Cannot record stock movements against an archived SKU.';
  } else if (invalidQty) {
    error = 'Movement quantity must be greater than zero.';
  } else if (invalidRelease) {
    error = 'Reserved release quantity cannot be negative or invalid.';
  } else if (
    (input.type === 'STOCK_RESERVATION' || input.type === 'RESERVATION_RELEASE') &&
    rawRelease > 0
  ) {
    error = 'Cannot specify a separate reservation release on a reservation or release movement.';
  } else if (rawRelease > 0 && delta >= 0) {
    error = 'Reserved units can only be released alongside a stock deduction movement.';
  } else if (input.type === 'STOCK_RESERVATION') {
    if (input.quantity > previousAvailable) {
      error = `Cannot reserve ${input.quantity} ${product.unitOfMeasure}(s) for ${product.sku}. Only ${previousAvailable} available (${previousOnHand} on hand − ${previousReserved} reserved).`;
    }
  } else if (input.type === 'RESERVATION_RELEASE') {
    if (input.quantity > previousReserved) {
      error = `Cannot release ${input.quantity} reserved ${product.unitOfMeasure}(s) for ${product.sku}. Currently reserved: ${previousReserved}.`;
    }
  } else if (newOnHand < 0) {
    error = `Insufficient physical stock for ${product.sku}. On hand is ${previousOnHand} ${product.unitOfMeasure}(s), cannot deduct ${Math.abs(delta)}.`;
  } else if (delta < 0 && rawRelease > previousReserved) {
    error = `Cannot release ${rawRelease} reserved ${product.unitOfMeasure}(s) for ${product.sku}. Currently reserved: ${previousReserved}.`;
  } else if (delta < 0 && newOnHand < newReserved) {
    const minReleaseNeeded = previousReserved - newOnHand;
    const reservedUnitLabel = previousReserved === 1 ? 'unit' : 'units';
    const releaseUnitLabel = minReleaseNeeded === 1 ? 'unit' : 'units';
    if (rawRelease > 0) {
      const remainingUnitLabel = newReserved === 1 ? 'unit' : 'units';
      error = `On hand would fall to ${newOnHand}, below the ${newReserved} ${remainingUnitLabel} still reserved (${previousReserved} reserved minus ${rawRelease} released). Release at least ${minReleaseNeeded} total reserved ${releaseUnitLabel} or reduce the quantity.`;
    } else {
      error = `On hand would fall to ${newOnHand}, below the ${previousReserved} ${reservedUnitLabel} reserved for repair jobs. Release at least ${minReleaseNeeded} reserved ${releaseUnitLabel} or reduce the quantity.`;
    }
  }

  return {
    previousOnHand,
    newOnHand,
    previousReserved,
    newReserved,
    previousAvailable,
    newAvailable,
    delta,
    error,
  };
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
  const preview = previewStockMovement(product, input);
  if (preview.error) {
    return { error: preview.error };
  }
  if (!input.reason.trim()) {
    return { error: 'A movement reason or work-order/PO note is required for auditability.' };
  }

  const { previousOnHand, newOnHand, previousReserved, newReserved, delta } = preview;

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
    previousReserved,
    newReserved,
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
    reservedQuantity: newReserved,
    storageLocation:
      input.type === 'INVENTORY_TRANSFER' && input.destinationLocation?.trim()
        ? input.destinationLocation.trim()
        : product.storageLocation,
    updatedAt: nowIso,
  };

  const nextProducts = [...state.products];
  nextProducts[productIndex] = updatedProduct;

  const summarySuffix =
    input.type === 'STOCK_RESERVATION' || input.type === 'RESERVATION_RELEASE'
      ? `Reserved ${previousReserved} → ${newReserved}`
      : previousReserved !== newReserved
      ? `On Hand ${previousOnHand} → ${newOnHand}, Reserved ${previousReserved} → ${newReserved}`
      : `On Hand ${previousOnHand} → ${newOnHand}`;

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
    summary: `${getMovementTypeLabel(input.type)}: ${product.sku} (${summarySuffix}) — ${input.reason.trim()}`,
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
