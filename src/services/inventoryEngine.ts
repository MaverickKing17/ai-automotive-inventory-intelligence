import {
  AppState,
  ForecastConfidence,
  IntelligenceInsight,
  PartCategory,
  Product,
  ProductForecast,
  PurchaseOrder,
  ReplenishmentRecommendation,
  ShopLocation,
  StockHealthStatus,
  StockMovement,
  StockMovementType,
  Supplier,
  UnitOfMeasure,
} from '../types/inventory';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const STATIC_REPLENISHMENT_CAP = 100;
export const MAX_QUANTITY = 1_000_000;
export const MAX_COST_CAD = 10_000_000;

let fallbackIdCounter = 0;

export function createUniqueId(prefix: string): string {
  const cryptoObj =
    typeof globalThis !== 'undefined' ? (globalThis as { crypto?: Crypto }).crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `${prefix}-${cryptoObj.randomUUID()}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

const DISCRETE_UNITS: ReadonlySet<UnitOfMeasure> = new Set([
  'Each',
  'Set',
  'Pair',
  'Box',
  'Jug (3.78L)',
  'Drum (205L)',
]);

export function isDiscreteUnit(unit: UnitOfMeasure): boolean {
  return DISCRETE_UNITS.has(unit);
}

export function formatAduDisplay(adu: number): string {
  if (!Number.isFinite(adu) || adu <= 0) return '0.00';
  return adu < 0.01 ? adu.toFixed(4) : adu.toFixed(2);
}

export function getAvailableQuantity(product: Product): number {
  return Math.max(0, product.quantityOnHand - product.reservedQuantity);
}

export function getInboundBreakdown(
  productId: string,
  purchaseOrders: PurchaseOrder[],
  todayIso: string = new Date().toISOString().slice(0, 10)
): {
  totalOnOrder: number;
  reliableOnOrder: number;
  atRiskOverdueOnOrder: number;
  earliestAtRiskEta: string | null;
} {
  let totalOnOrder = 0;
  let reliableOnOrder = 0;
  let atRiskOverdueOnOrder = 0;
  let earliestAtRiskEta: string | null = null;

  for (const po of purchaseOrders) {
    if (po.status !== 'Ordered' && po.status !== 'Partially Received') continue;
    const remainingQty = po.lines
      .filter((l) => l.productId === productId)
      .reduce((lSum, l) => lSum + Math.max(0, l.orderedQty - l.receivedQty), 0);
    if (remainingQty <= 0) continue;

    totalOnOrder += remainingQty;
    const datePart = po.expectedDeliveryDate?.slice(0, 10);
    const isValidDate = Boolean(datePart && !Number.isNaN(Date.parse(`${datePart}T00:00:00Z`)));
    const isOverdueOrInvalid = !isValidDate || datePart < todayIso;

    if (isOverdueOrInvalid) {
      atRiskOverdueOnOrder += remainingQty;
      if (isValidDate && (earliestAtRiskEta === null || datePart < earliestAtRiskEta)) {
        earliestAtRiskEta = datePart;
      }
    } else {
      reliableOnOrder += remainingQty;
    }
  }

  return {
    totalOnOrder,
    reliableOnOrder,
    atRiskOverdueOnOrder,
    earliestAtRiskEta,
  };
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

export function getProductStockStatuses(
  product: Product,
  purchaseOrders: PurchaseOrder[] = []
): StockHealthStatus[] {
  if (product.status === 'Archived') return ['Archived'];
  if (product.quantityOnHand <= 0) return ['Out of Stock'];

  const statuses: StockHealthStatus[] = [];
  const available = getAvailableQuantity(product);
  const isLowAvailable =
    available <= product.minStockThreshold || available <= product.reorderPoint;

  if (isLowAvailable) {
    const reliableOnOrder =
      purchaseOrders.length > 0
        ? getInboundBreakdown(product.id, purchaseOrders).reliableOnOrder
        : 0;
    const effectivePosition = available + reliableOnOrder;
    if (
      reliableOnOrder > 0 &&
      effectivePosition > product.reorderPoint &&
      effectivePosition > product.minStockThreshold
    ) {
      statuses.push('Low — covered by inbound');
    } else {
      statuses.push('Low Stock');
    }
  }

  if (product.maxStockLevel > 0 && product.quantityOnHand > product.maxStockLevel) {
    statuses.push('Excess Stock');
  }
  if (statuses.length === 0) {
    statuses.push('Healthy');
  }
  return statuses;
}

export function getProductStockStatus(
  product: Product,
  purchaseOrders: PurchaseOrder[] = []
): StockHealthStatus {
  return getProductStockStatuses(product, purchaseOrders)[0];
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
      return 'Shelf / Bin Change';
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
  windowDays = 90,
  suppliers: Supplier[] = []
): ProductForecast[] {
  const now = Date.now();
  const cutoff = now - windowDays * MS_PER_DAY;
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

  return products
    .filter((p) => p.status !== 'Archived')
    .map((product) => {
      const supplier = supplierMap.get(product.supplierId);
      const rawLead = supplier?.leadTimeDays;
      const leadTimeDays =
        typeof rawLead === 'number' && Number.isFinite(rawLead) && rawLead >= 0 && rawLead <= 365
          ? rawLead
          : 3;

      const createdTime = new Date(product.createdAt).getTime();
      const validCreatedTime = Number.isFinite(createdTime) ? createdTime : now;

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

      // Exclude pre-creation consumption movements from demand and consumption dormancy history
      const allConsumptions = productMovements.filter((m) => {
        if (m.type !== 'REPAIR_CONSUMED') return false;
        const t = new Date(m.occurredAt).getTime();
        return t >= validCreatedTime && t <= now;
      });
      const lastConsumptionDate = allConsumptions[0]?.occurredAt ?? null;
      const daysSinceLastConsumption = lastConsumptionDate
        ? Math.max(0, Math.floor((now - new Date(lastConsumptionDate).getTime()) / MS_PER_DAY))
        : null;

      const allReceipts = productMovements.filter((m) => m.type === 'PURCHASE_RECEIVED');
      const latestReceiptDate = allReceipts[0]?.occurredAt ?? null;

      const effectiveWindowStart = Math.max(cutoff, validCreatedTime);
      const consumptionEvents = allConsumptions.filter((m) => {
        const t = new Date(m.occurredAt).getTime();
        return t >= effectiveWindowStart && t <= now;
      });

      const totalConsumedInWindow = consumptionEvents.reduce(
        (sum, m) => sum + Math.abs(m.quantityDelta),
        0
      );

      let daysDormant: number | null = null;
      let dormancyBasis: 'consumption' | 'receipt' | 'creation' | null = null;
      let dormancySinceDate: string | null = null;
      if (product.quantityOnHand > 0) {
        if (daysSinceLastConsumption !== null && lastConsumptionDate) {
          daysDormant = daysSinceLastConsumption;
          dormancyBasis = 'consumption';
          dormancySinceDate = lastConsumptionDate.slice(0, 10);
        } else if (latestReceiptDate) {
          const receiptTime = new Date(latestReceiptDate).getTime();
          if (Number.isFinite(receiptTime)) {
            daysDormant = Math.max(0, Math.floor((now - receiptTime) / MS_PER_DAY));
            dormancyBasis = 'receipt';
            dormancySinceDate = latestReceiptDate.slice(0, 10);
          }
        }
        if (daysDormant === null) {
          daysDormant = Math.max(0, Math.floor((now - validCreatedTime) / MS_PER_DAY));
          dormancyBasis = 'creation';
          dormancySinceDate = new Date(validCreatedTime).toISOString().slice(0, 10);
        }
      }

      const latestEvent = consumptionEvents[0];
      const earliestEvent = consumptionEvents[consumptionEvents.length - 1];
      const latestEventTime = latestEvent ? new Date(latestEvent.occurredAt).getTime() : null;
      const earliestEventTime = earliestEvent ? new Date(earliestEvent.occurredAt).getTime() : null;

      // Denominator includes all known zero-demand days since SKU creation inside the lookback window
      const exactObservedDays = Math.max(0, (now - effectiveWindowStart) / MS_PER_DAY);
      const observationDays = Math.min(windowDays, Math.max(1, Math.round(exactObservedDays)));

      const spanDaysExact =
        latestEventTime !== null && earliestEventTime !== null
          ? Math.max(0, (latestEventTime - earliestEventTime) / MS_PER_DAY)
          : 0;
      const historySpanDays = consumptionEvents.length > 0 ? Math.max(1, Math.round(spanDaysExact)) : 0;
      const daysSinceMostRecent =
        latestEventTime !== null ? (now - latestEventTime) / MS_PER_DAY : null;

      const maxSingleEventQty = consumptionEvents.reduce(
        (max, m) => Math.max(max, Math.abs(m.quantityDelta)),
        0
      );
      const maxEventShare =
        totalConsumedInWindow > 0 ? maxSingleEventQty / totalConsumedInWindow : 0;

      const averageDailyUsage =
        totalConsumedInWindow > 0 ? totalConsumedInWindow / observationDays : 0;
      const averageMonthlyUsage = averageDailyUsage * 30.4;

      const availableQuantity = getAvailableQuantity(product);
      const quantityOnOrder = getQuantityOnOrder(product.id, purchaseOrders);

      let confidence: ForecastConfidence = 'Unavailable';
      if (consumptionEvents.length === 0 || totalConsumedInWindow <= 0) {
        confidence = 'Unavailable';
      } else {
        let baseConfidence: ForecastConfidence = 'Preliminary';
        if (
          consumptionEvents.length >= 6 &&
          daysSinceMostRecent !== null &&
          daysSinceMostRecent <= 21 &&
          spanDaysExact >= 45
        ) {
          baseConfidence = 'High';
        } else if (
          consumptionEvents.length >= 3 &&
          daysSinceMostRecent !== null &&
          daysSinceMostRecent <= 30
        ) {
          baseConfidence = 'Medium';
        }

        // Penalize lumpiness based on max single-event share
        if (maxEventShare >= 0.65) {
          confidence = 'Preliminary';
        } else if (maxEventShare > 0.45 && baseConfidence === 'High') {
          confidence = 'Medium';
        } else {
          confidence = baseConfidence;
        }
      }

      const isReliable = confidence === 'High' || confidence === 'Medium';

      const rawLeadTimeDemand = averageDailyUsage * leadTimeDays;
      const leadTimeDemand = isReliable ? Math.round(rawLeadTimeDemand * 100) / 100 : null;
      const suggestedReorderPoint = isReliable
        ? isDiscreteUnit(product.unitOfMeasure)
          ? Math.ceil(rawLeadTimeDemand + product.safetyStockLevel)
          : Math.round((rawLeadTimeDemand + product.safetyStockLevel) * 10) / 10
        : null;
      const ropBelowLeadTimeDemand = isReliable && product.reorderPoint < rawLeadTimeDemand;

      const todayIso = new Date(now).toISOString().slice(0, 10);
      const toDayIdx = (isoDate: string) =>
        Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / MS_PER_DAY);
      const fromDayIdx = (dayIdx: number) =>
        new Date(dayIdx * MS_PER_DAY).toISOString().slice(0, 10);
      const todayIdx = toDayIdx(todayIso);

      const arrivalByDay = new Map<number, { dayOffset: number; etaDate: string; qty: number }>();
      let overdueInboundAtRisk = false;
      let overdueInboundQty = 0;
      let overdueInboundEtaDate: string | null = null;

      if (quantityOnOrder > 0) {
        for (const po of purchaseOrders) {
          if (po.status !== 'Ordered' && po.status !== 'Partially Received') continue;
          const remainingQty = po.lines
            .filter((l) => l.productId === product.id)
            .reduce((sum, l) => sum + Math.max(0, l.orderedQty - l.receivedQty), 0);
          if (remainingQty <= 0) continue;

          const datePart = po.expectedDeliveryDate?.slice(0, 10);
          if (!datePart || Number.isNaN(Date.parse(`${datePart}T00:00:00Z`))) {
            overdueInboundAtRisk = true;
            overdueInboundQty += remainingQty;
            continue;
          }

          const etaIdx = toDayIdx(datePart);
          const offsetDays = etaIdx - todayIdx;

          if (offsetDays < 0) {
            // Both Ordered and Partially Received overdue remainders are at-risk (not assumed to arrive today)
            overdueInboundAtRisk = true;
            overdueInboundQty += remainingQty;
            if (overdueInboundEtaDate === null || datePart < overdueInboundEtaDate) {
              overdueInboundEtaDate = datePart;
            }
          } else {
            const prev = arrivalByDay.get(offsetDays);
            arrivalByDay.set(offsetDays, {
              dayOffset: offsetDays,
              etaDate: datePart,
              qty: (prev?.qty ?? 0) + remainingQty,
            });
          }
        }
      }

      const arrivals = Array.from(arrivalByDay.values()).sort((a, b) => a.dayOffset - b.dayOffset);
      const coveringInboundQty = arrivals.reduce((s, a) => s + a.qty, 0);

      const estimatedDaysRemaining =
        isReliable && averageDailyUsage > 0
          ? Math.round((availableQuantity / averageDailyUsage) * 10) / 10
          : null;

      const inboundAdjustedDaysRemaining =
        isReliable && averageDailyUsage > 0
          ? Math.round(
              ((availableQuantity + coveringInboundQty) / averageDailyUsage) * 10
            ) / 10
          : null;

      const availableStockoutDate =
        estimatedDaysRemaining !== null
          ? fromDayIdx(todayIdx + Math.round(estimatedDaysRemaining))
          : null;

      let coveredByInboundStock = false;
      let interimStockoutDate: string | null = null;
      let interimStockoutDays: number | null = null;
      let nextResolvingArrivalDate: string | null = null;
      let nextResolvingArrivalQty: number | null = null;
      let projectedStockoutDate: string | null = null;

      if (isReliable && averageDailyUsage > 0) {
        if (arrivals.length === 0) {
          coveredByInboundStock = false;
          projectedStockoutDate = availableQuantity <= 0 ? todayIso : availableStockoutDate;
          if (availableQuantity <= 0 && overdueInboundAtRisk) {
            interimStockoutDate = todayIso;
            interimStockoutDays = 0;
          }
        } else {
          const lastArrivalDay = arrivals[arrivals.length - 1].dayOffset;
          const reviewPeriodDays = 30;
          const horizonDay = Math.max(lastArrivalDay, leadTimeDays + reviewPeriodDays);
          let stock = availableQuantity;
          let firstZeroDayExact: number | null = null;
          let resolvingArrival: { dayOffset: number; etaDate: string; qty: number } | null = null;

          for (let day = 0; day <= horizonDay; day++) {
            const arr = arrivalByDay.get(day);
            if (arr) {
              stock += arr.qty;
            }
            if (stock <= 0) {
              firstZeroDayExact = day;
              resolvingArrival = arrivals.find((a) => a.dayOffset > day) ?? null;
              break;
            }
            if (day === horizonDay) {
              // Survived up to max(last arrival, lead + 30d review) with positive stock remaining
              break;
            }
            const nextDayHasArrival = arrivalByDay.has(day + 1);
            if (
              stock - averageDailyUsage < 0 ||
              (stock - averageDailyUsage === 0 && !nextDayHasArrival)
            ) {
              const exactHit = day + stock / averageDailyUsage;
              firstZeroDayExact = Math.round(exactHit * 10) / 10;
              resolvingArrival = arrivals.find((a) => a.dayOffset > day) ?? null;
              break;
            }
            stock -= averageDailyUsage;
          }

          if (firstZeroDayExact === null) {
            coveredByInboundStock = true;
            projectedStockoutDate = null;
          } else {
            coveredByInboundStock = false;
            const hitDate = fromDayIdx(todayIdx + Math.round(firstZeroDayExact));
            if (resolvingArrival !== null) {
              interimStockoutDate = hitDate;
              interimStockoutDays = firstZeroDayExact;
              nextResolvingArrivalDate = resolvingArrival.etaDate;
              nextResolvingArrivalQty = resolvingArrival.qty;
              projectedStockoutDate = hitDate;
            } else {
              // Stock runs out after the last arrival but inside the lead + 30d review horizon
              const totalRunout =
                inboundAdjustedDaysRemaining !== null
                  ? fromDayIdx(todayIdx + Math.round(inboundAdjustedDaysRemaining))
                  : hitDate;
              projectedStockoutDate = totalRunout;
            }
          }
        }
      }

      let dataQualityWarning: string | null = null;
      if (confidence === 'Unavailable') {
        dataQualityWarning = 'Insufficient historical data for a reliable forecast.';
      } else if (confidence === 'Preliminary') {
        dataQualityWarning =
          consumptionEvents.length >= 3 && maxEventShare >= 0.65
            ? `Demand is heavily concentrated in one event (${Math.round(
                maxEventShare * 100
              )}% of volume) — downgraded to Preliminary until steady usage resumes.`
            : 'Insufficient historical data for a reliable forecast.';
      } else if (maxEventShare > 0.45) {
        dataQualityWarning = `Moderate demand lumpiness detected (largest event accounts for ${Math.round(
          maxEventShare * 100
        )}% of window usage).`;
      }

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
        maxEventShare: Math.round(maxEventShare * 1000) / 1000,
        averageDailyUsage,
        averageMonthlyUsage,
        leadTimeDays,
        leadTimeDemand,
        reorderPoint: product.reorderPoint,
        safetyStockLevel: product.safetyStockLevel,
        suggestedReorderPoint,
        ropBelowLeadTimeDemand,
        estimatedDaysRemaining,
        inboundAdjustedDaysRemaining,
        coveredByInboundStock,
        projectedStockoutDate,
        interimStockoutDate,
        interimStockoutDays,
        nextResolvingArrivalDate,
        nextResolvingArrivalQty,
        overdueInboundAtRisk,
        overdueInboundQty,
        overdueInboundEtaDate,
        confidence,
        dataQualityWarning,
        seasonalNote,
        lastMovementDate,
        daysSinceLastMovement,
        lastConsumptionDate,
        daysSinceLastConsumption,
        daysDormant,
        dormancyBasis,
        dormancySinceDate,
      };
    });
}

/**
 * Compute deterministic replenishment recommendations.
 *
 * Order Quantity Basis (Physical Stock Target Basis):
 *   recommendedOrderQty = targetStock − (quantityOnHand + reliableOnOrder + quantityDraftOrApproved)
 *
 * - Overdue POs (Ordered or Partially Received with ETA < today) are treated as at-risk and
 *   excluded from primary netting so missed deliveries never hide urgent reorders.
 * - Also computes recommendedOrderQtyWithAtRisk (assuming overdue at-risk units arrive) for side-by-side comparison.
 * - Trigger checks effective available position (availableQuantity + reliableOnOrder <= reorderPoint),
 *   or (only for High/Medium confidence forecasts) inbound runway < leadTimeDays + 7d.
 * - Preliminary / Unavailable forecasts NEVER use ADU-driven formulas or runway risk;
 *   they use static target-to-max (capped at STATIC_REPLENISHMENT_CAP when max is unset) and
 *   are labelled "static rule — insufficient demand history".
 */
export function computeReplenishmentRecommendations(
  products: Product[],
  movements: StockMovement[],
  suppliers: Supplier[],
  purchaseOrders: PurchaseOrder[]
): ReplenishmentRecommendation[] {
  const forecasts = computeForecasts(products, movements, purchaseOrders, 90, suppliers);
  const forecastMap = new Map(forecasts.map((f) => [f.productId, f]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

  const recs: ReplenishmentRecommendation[] = [];

  for (const product of products) {
    if (product.status === 'Archived') continue;
    const isExcessOnHand =
      product.maxStockLevel > 0 && product.quantityOnHand > product.maxStockLevel;
    // Never recommend ordering into an already over-max bin (e.g. Low Available + Excess On Hand)
    if (isExcessOnHand) continue;

    const supplier = supplierMap.get(product.supplierId);
    const forecast = forecastMap.get(product.id);
    const availableQuantity = getAvailableQuantity(product);
    const inbound = getInboundBreakdown(product.id, purchaseOrders);
    const quantityOnOrder = inbound.totalOnOrder;
    const reliableOnOrderQty = inbound.reliableOnOrder;
    const atRiskInboundQty = inbound.atRiskOverdueOnOrder;
    const quantityDraftOrApproved = getQuantityOnDraftOrApproved(product.id, purchaseOrders);
    const effectivePosition = availableQuantity + reliableOnOrderQty;
    const rawLead = supplier?.leadTimeDays;
    const leadTimeDays =
      typeof rawLead === 'number' && Number.isFinite(rawLead) && rawLead >= 0 && rawLead <= 365
        ? rawLead
        : 3;
    const isReliableForecast =
      forecast?.confidence === 'High' || forecast?.confidence === 'Medium';
    const adu = forecast?.averageDailyUsage ?? 0;
    const inboundDaysRemaining = isReliableForecast
      ? forecast?.inboundAdjustedDaysRemaining ?? null
      : null;

    const belowReorder = effectivePosition <= product.reorderPoint;
    const runwayRisk =
      isReliableForecast &&
      inboundDaysRemaining !== null &&
      inboundDaysRemaining < leadTimeDays + 7;

    if (!belowReorder && !runwayRisk) {
      continue;
    }

    let targetStock: number;
    if (!isReliableForecast) {
      // Preliminary or Unavailable confidence: static rule only (never ADU-driven)
      targetStock =
        product.maxStockLevel > 0
          ? product.maxStockLevel
          : Math.min(
              STATIC_REPLENISHMENT_CAP,
              Math.max(product.reorderPoint * 2, product.safetyStockLevel, 1)
            );
    } else if (product.maxStockLevel > product.reorderPoint) {
      targetStock = product.maxStockLevel;
    } else {
      const aduTarget = Math.ceil(product.safetyStockLevel + adu * (leadTimeDays + 21));
      targetStock =
        product.maxStockLevel > 0
          ? Math.min(product.maxStockLevel, aduTarget)
          : aduTarget;
    }

    const discrete = isDiscreteUnit(product.unitOfMeasure);
    const computeBoundedQty = (committed: number): number => {
      const raw = targetStock - committed;
      if (raw <= 0) return 0;
      let q = discrete ? Math.ceil(raw) : Math.round(raw * 100) / 100;
      if (product.maxStockLevel > 0 && committed + q > product.maxStockLevel) {
        q = discrete ? Math.floor(raw) : Math.floor(raw * 100) / 100;
      }
      return Math.max(0, q);
    };

    const physicalCommittedReliable =
      product.quantityOnHand + reliableOnOrderQty + quantityDraftOrApproved;
    const recommendedOrderQty = computeBoundedQty(physicalCommittedReliable);
    if (recommendedOrderQty <= 0) continue;

    const physicalCommittedWithAtRisk =
      product.quantityOnHand + quantityOnOrder + quantityDraftOrApproved;
    const recommendedOrderQtyWithAtRisk = computeBoundedQty(physicalCommittedWithAtRisk);

    let urgency: ReplenishmentRecommendation['urgency'] = 'Recommended';
    if (product.quantityOnHand <= 0 || availableQuantity <= product.safetyStockLevel) {
      urgency = 'Critical';
    } else if (effectivePosition > product.reorderPoint && runwayRisk) {
      urgency = 'Watch';
    }

    const reasons: string[] = [];
    if (belowReorder) {
      reasons.push(
        `Effective position (${effectivePosition} = ${availableQuantity} avail + ${reliableOnOrderQty} reliable on order${
          atRiskInboundQty > 0 ? `; excludes ${atRiskInboundQty} overdue at-risk` : ''
        }) is at or below reorder point (${product.reorderPoint})`
      );
    }
    if (inboundDaysRemaining !== null && runwayRisk) {
      reasons.push(
        `Inbound-adjusted cover (${inboundDaysRemaining}d) is below ${leadTimeDays + 7}d threshold (${leadTimeDays}d lead + 7d)`
      );
    }
    if (!isReliableForecast) {
      reasons.push(
        `static rule — insufficient demand history (${forecast?.confidence ?? 'Unavailable'} forecast)`
      );
    }
    if (forecast?.ropBelowLeadTimeDemand && forecast.leadTimeDemand !== null) {
      reasons.push(
        `Warning: configured ROP (${product.reorderPoint}) < Lead-Time Demand (${forecast.leadTimeDemand.toFixed(
          1
        )}; suggested ROP ${forecast.suggestedReorderPoint})`
      );
    }

    const basisParts = [`${product.quantityOnHand} on hand`];
    if (reliableOnOrderQty > 0) basisParts.push(`${reliableOnOrderQty} reliable on order`);
    if (quantityDraftOrApproved > 0) {
      basisParts.push(`${quantityDraftOrApproved} on draft/approved POs`);
    }
    const atRiskClause =
      atRiskInboundQty > 0
        ? ` (or ${recommendedOrderQtyWithAtRisk} if ${atRiskInboundQty} overdue at-risk unit(s) arrive)`
        : '';
    const arithmetic = `Order ${recommendedOrderQty} ${product.unitOfMeasure}(s)${atRiskClause} = target ${targetStock} − ${physicalCommittedReliable} physical/committed (${basisParts.join(
      ' + '
    )}).`;

    recs.push({
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      category: product.category,
      locationId: product.locationId,
      supplierId: product.supplierId,
      supplierName: supplier?.name ?? 'Unassigned Supplier',
      leadTimeDays,
      currentStock: product.quantityOnHand,
      reservedQuantity: product.reservedQuantity,
      availableQuantity,
      quantityOnOrder,
      reliableOnOrderQty,
      atRiskInboundQty,
      quantityDraftOrApproved,
      effectivePosition,
      reorderPoint: product.reorderPoint,
      safetyStockLevel: product.safetyStockLevel,
      maxStockLevel: targetStock,
      averageDailyUsage: adu,
      leadTimeDemand: forecast?.leadTimeDemand ?? null,
      suggestedReorderPoint: forecast?.suggestedReorderPoint ?? null,
      ropBelowLeadTimeDemand: forecast?.ropBelowLeadTimeDemand ?? false,
      forecastConfidence: forecast?.confidence ?? 'Unavailable',
      estimatedDaysRemaining: inboundDaysRemaining,
      unitCostCad: product.purchaseCostCad,
      recommendedOrderQty,
      recommendedOrderQtyWithAtRisk,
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

export interface ReservationBlockedReplenishment {
  productId: string;
  sku: string;
  productName: string;
  locationId: string;
  quantityOnHand: number;
  reservedQuantity: number;
  availableQuantity: number;
  quantityOnOrder: number;
  reorderPoint: number;
  maxStockLevel: number;
  reason: string;
}

export function computeReservationBlockedReplenishment(
  products: Product[],
  purchaseOrders: PurchaseOrder[]
): ReservationBlockedReplenishment[] {
  const blocked: ReservationBlockedReplenishment[] = [];
  for (const product of products) {
    if (product.status === 'Archived') continue;
    const available = getAvailableQuantity(product);
    const isLowAvailable = available <= product.reorderPoint;
    const isExcessOnHand =
      product.maxStockLevel > 0 && product.quantityOnHand > product.maxStockLevel;
    if (isLowAvailable && isExcessOnHand) {
      const onOrder = getQuantityOnOrder(product.id, purchaseOrders);
      blocked.push({
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        locationId: product.locationId,
        quantityOnHand: product.quantityOnHand,
        reservedQuantity: product.reservedQuantity,
        availableQuantity: available,
        quantityOnOrder: onOrder,
        reorderPoint: product.reorderPoint,
        maxStockLevel: product.maxStockLevel,
        reason: `Resolve reservations first: ${product.reservedQuantity} reserved unit(s) reduce available to ${available} (≤ ROP ${product.reorderPoint}) while ${product.quantityOnHand} on hand already exceeds Max (${product.maxStockLevel}).`,
      });
    }
  }
  return blocked;
}

export function computeIntelligenceInsights(
  products: Product[],
  movements: StockMovement[],
  suppliers: Supplier[],
  purchaseOrders: PurchaseOrder[]
): IntelligenceInsight[] {
  const insights: IntelligenceInsight[] = [];
  const forecasts = computeForecasts(products, movements, purchaseOrders, 90, suppliers);
  const forecastMap = new Map(forecasts.map((f) => [f.productId, f]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
  const now = Date.now();

  for (const product of products) {
    if (product.status === 'Archived') continue;
    const statuses = getProductStockStatuses(product, purchaseOrders);
    const available = getAvailableQuantity(product);
    const inbound = getInboundBreakdown(product.id, purchaseOrders);
    const onOrder = inbound.totalOnOrder;
    const reliableOnOrder = inbound.reliableOnOrder;
    const effectivePosition = available + reliableOnOrder;
    const forecast = forecastMap.get(product.id);
    const supplier = supplierMap.get(product.supplierId);
    const prodMovements = movements
      .filter((m) => {
        if (m.productId !== product.id) return false;
        const t = new Date(m.occurredAt).getTime();
        return Number.isFinite(t) && t <= now;
      })
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    const obsDays = forecast?.observationDays ?? 90;
    const isReliableForecast =
      forecast?.confidence === 'High' || forecast?.confidence === 'Medium';
    const isPreliminaryForecast = forecast?.confidence === 'Preliminary';
    const adu = isReliableForecast ? forecast?.averageDailyUsage ?? 0 : 0;
    const coverDays =
      isReliableForecast && adu > 0 ? Math.round((available / adu) * 10) / 10 : null;
    const coverLabel = isPreliminaryForecast
      ? `unreliable (insufficient history: ${forecast?.consumptionEvents ?? 0} event(s) in ${obsDays}d)`
      : coverDays !== null
      ? `${coverDays} days of cover (${available} avail ÷ ${formatAduDisplay(adu)}/day over ${obsDays}d)`
      : `no recorded consumption (${obsDays}d ADU: 0/day)`;

    // 1. Out of Stock
    if (statuses.includes('Out of Stock')) {
      const lostRevPerUnit = Math.max(0, product.sellingPriceCad - product.purchaseCostCad);
      const monthlyRate = isReliableForecast ? forecast?.averageMonthlyUsage ?? 0 : 0;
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
        supportingData: `On Hand: 0 · Reserved: ${product.reservedQuantity} · On Order: ${onOrder} (${reliableOnOrder} on-time) · ${obsDays}d Usage: ${
          forecast?.totalConsumedInWindow ?? 0
        } unit(s) · Rule: On hand (0) ≤ 0 threshold.`,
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

    const isLowUncovered = statuses.includes('Low Stock');
    const isLowCoveredByInbound = statuses.includes('Low — covered by inbound');
    const isLowAny = isLowUncovered || isLowCoveredByInbound;
    const isExcessOnHand = statuses.includes('Excess Stock');

    // 2. Simultaneous Low-Available + Excess-On-Hand (Reservation Effect — one coherent signal)
    if (isLowAny && isExcessOnHand) {
      const excessUnits = product.quantityOnHand - product.maxStockLevel;
      const excessValue = excessUnits * product.purchaseCostCad;
      insights.push({
        id: `ins-res-conflict-${product.id}`,
        category: 'Low Stock',
        severity: isLowCoveredByInbound ? 'info' : 'warning',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} shows both excess on hand (${product.quantityOnHand}) and ${
          isLowCoveredByInbound ? 'Low — covered by inbound' : 'low available'
        } (${available}) due to reservations`,
        whatDetected: `Physical stock (${product.quantityOnHand}) exceeds max target (${product.maxStockLevel}) by ${excessUnits} unit(s), while ${product.reservedQuantity} reserved unit(s) reduce available stock to ${available} (at or below ROP ${product.reorderPoint}). Both excess-on-hand and low-available conditions apply because inventory is held against reservations${
          isLowCoveredByInbound
            ? `, and ${reliableOnOrder} reliable unit(s) on order bring effective position to ${effectivePosition} (Low — covered by inbound)`
            : ''
        }.`,
        whyItMatters:
          'Ordering new stock into an already over-max bin before auditing reservations will compound overstock once reserved jobs close or release parts.',
        supportingData: `On Hand: ${product.quantityOnHand} · Reserved: ${product.reservedQuantity} · Available: ${available} · On Order: ${onOrder} (${reliableOnOrder} non-overdue) · Effective: ${effectivePosition} · ROP: ${product.reorderPoint} · Max: ${product.maxStockLevel} · Cover: ${coverLabel} · Rule: On hand (${product.quantityOnHand}) > max (${product.maxStockLevel}) AND available (${available}) ≤ ROP (${product.reorderPoint}).`,
        financialImpact: `$${excessValue.toFixed(2)} CAD on-hand capital above max target (${excessUnits} × $${product.purchaseCostCad.toFixed(
          2
        )} CAD); ${product.reservedQuantity} unit(s) held in reservations.`,
        recommendedAction: `Resolve reservations first: audit the ${product.reservedQuantity} reserved unit(s) against open repair orders and release stale allocations before placing any reorder${
          onOrder > 0 ? ` (${onOrder} unit(s) already on order)` : ''
        }.`,
        metricValue: isLowCoveredByInbound
          ? 'Low — covered by inbound'
          : `${available} avail / ${product.quantityOnHand} on hand`,
      });
    } else if (isLowAny) {
      if (isLowCoveredByInbound) {
        insights.push({
          id: `ins-low-${product.id}`,
          category: 'Low Stock',
          severity: 'info',
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          headline: `${product.sku} — Low — covered by inbound`,
          whatDetected: `Low — covered by inbound (${available} available ≤ ${product.reorderPoint} ROP; ${reliableOnOrder} non-overdue unit(s) on order bring effective position to ${effectivePosition}).`,
          whyItMatters: `Shelf available stock is below the reorder point (${product.reorderPoint}), but scheduled non-overdue supplier orders cover the gap.`,
          supportingData: `On Hand: ${product.quantityOnHand} · Reserved: ${product.reservedQuantity} · Available: ${available} · Reliable On Order: ${reliableOnOrder} · Effective: ${effectivePosition} · ROP: ${product.reorderPoint} · Rule: Available (${available}) ≤ ROP (${product.reorderPoint}) and effective position (${effectivePosition}) > ROP.`,
          financialImpact: `${reliableOnOrder} unit(s) already on order; $0.00 CAD additional replenishment required.`,
          recommendedAction: `Monitor ${reliableOnOrder} inbound unit(s) on open PO; no additional purchase order needed.`,
          metricValue: 'Low — covered by inbound',
        });
      } else {
        const draftOrApproved = getQuantityOnDraftOrApproved(product.id, purchaseOrders);
        const physicalCommitted = product.quantityOnHand + reliableOnOrder + draftOrApproved;
        const targetLevel = product.maxStockLevel || product.reorderPoint * 2;
        const targetOrder = Math.max(0, targetLevel - physicalCommitted);
        const estOrderCost = targetOrder * product.purchaseCostCad;
        insights.push({
          id: `ins-low-${product.id}`,
          category: 'Low Stock',
          severity: available <= product.minStockThreshold ? 'critical' : 'warning',
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          headline: `${product.sku} is below reorder threshold (${available} available)`,
          whatDetected: `Effective position (${effectivePosition} = ${available} avail + ${reliableOnOrder} reliable on order${
            inbound.atRiskOverdueOnOrder > 0
              ? `; excludes ${inbound.atRiskOverdueOnOrder} overdue at-risk`
              : ''
          }) is at or below the reorder point (${product.reorderPoint}).`,
          whyItMatters:
            forecast?.inboundAdjustedDaysRemaining !== null &&
            forecast?.inboundAdjustedDaysRemaining !== undefined
              ? `At recorded usage of ${formatAduDisplay(forecast.averageDailyUsage)}/day (${forecast.totalConsumedInWindow} ÷ ${obsDays}d), inbound-adjusted stock covers ~${forecast.inboundAdjustedDaysRemaining} day(s) vs. ${
                  supplier?.leadTimeDays ?? 3
                }-day supplier lead time.`
              : `Stock buffer has fallen below configured reorder point (${product.reorderPoint}); lead time is ${
                  supplier?.leadTimeDays ?? 3
                } day(s).`,
          supportingData: `On Hand: ${product.quantityOnHand} · Reserved: ${product.reservedQuantity} · Available: ${available} · On Order: ${onOrder} (${reliableOnOrder} non-overdue) · ROP: ${product.reorderPoint} · Min: ${product.minStockThreshold} · Rule: Effective position (${effectivePosition}) ≤ ROP (${product.reorderPoint}); Critical if available ≤ Min (${product.minStockThreshold}).`,
          financialImpact:
            targetOrder > 0
              ? `Estimated replenishment to target max (${targetLevel}): $${estOrderCost.toFixed(
                  2
                )} CAD pre-tax (${targetOrder} × $${product.purchaseCostCad.toFixed(2)}).`
              : `Physical & committed stock (${physicalCommitted}) already meets target max (${targetLevel}); $0.00 CAD additional replenishment needed.`,
          recommendedAction:
            inbound.atRiskOverdueOnOrder > 0
              ? `${inbound.atRiskOverdueOnOrder} unit(s) on overdue PO(s) at risk — verify delivery status or draft replacement via Replenishment.`
              : onOrder > 0
              ? `${onOrder} unit(s) already on order; review remaining gap via Replenishment.`
              : `Review and draft a purchase order via Replenishment.`,
          metricValue: `${available} / ${product.reorderPoint} ROP`,
        });
      }
    } else if (isExcessOnHand) {
      // 3. Excess Inventory only (cover-aware; Preliminary hides precise days/ADU)
      const excessUnits = product.quantityOnHand - product.maxStockLevel;
      const excessValue = excessUnits * product.purchaseCostCad;
      const isTurningFast = !isPreliminaryForecast && coverDays !== null && coverDays < 45;
      const shouldPauseReorders =
        !isPreliminaryForecast && (coverDays === null || coverDays > 90);

      const severity: IntelligenceInsight['severity'] = isTurningFast ? 'info' : 'warning';
      const headline = isPreliminaryForecast
        ? `${product.sku} holds ${excessUnits} units above max stock target (unreliable cover)`
        : isTurningFast
        ? `${product.sku} is above max stock (${product.quantityOnHand} > ${product.maxStockLevel}) but turning over (~${coverDays}d cover)`
        : `${product.sku} holds ${excessUnits} units above max stock target (${
            coverDays !== null ? `${coverDays}d cover` : 'no recorded consumption'
          })`;
      const whatDetected = `Quantity on hand (${product.quantityOnHand}) exceeds Max Stock Level (${product.maxStockLevel}) by ${excessUnits} unit(s), with ${product.reservedQuantity} reserved and ${onOrder} on order. Cover at current demand: ${coverLabel}.`;
      const whyItMatters = isPreliminaryForecast
        ? 'Elevated stock above max ties up shop working capital; limited consumption history prevents a reliable days-of-cover estimate.'
        : isTurningFast
        ? `Although physical stock exceeds the static max target (${product.maxStockLevel}), active consumption (${formatAduDisplay(
            adu
          )}/day over ${obsDays}d) clears current inventory in under 45 days.`
        : 'Elevated stock above max target ties up shop working capital in parts shelving and increases handling or shelf-wear exposure.';
      const recommendedAction = isPreliminaryForecast
        ? 'Cover estimate is unreliable due to insufficient consumption history; hold discretionary reorders and review demand once history stabilizes.'
        : shouldPauseReorders
        ? coverDays === null
          ? `Pause reorders; no recorded consumption in the ${obsDays}-day window—review supplier return eligibility or lower max target.`
          : `Pause reorders; stock cover (~${coverDays} days) exceeds 90 days—review supplier return eligibility or lower max target.`
        : isTurningFast
        ? `Above max target but turning over (~${coverDays}d cover < 45d threshold): informational only—consider raising max target if demand persists.`
        : `Above max target with moderate cover (~${coverDays}d cover, 45–90d band); hold discretionary top-ups and re-evaluate max stock target.`;
      const metricValue = isPreliminaryForecast
        ? 'Unreliable cover'
        : coverDays !== null
        ? `${coverDays}d cover`
        : `+$${excessValue.toFixed(0)} CAD · 0 ADU`;

      insights.push({
        id: `ins-exc-${product.id}`,
        category: 'Excess Inventory',
        severity,
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline,
        whatDetected,
        whyItMatters,
        supportingData: isPreliminaryForecast
          ? `On Hand: ${product.quantityOnHand} · Reserved: ${product.reservedQuantity} · Available: ${available} · On Order: ${onOrder} · Max Target: ${product.maxStockLevel} · ${obsDays}d Consumed: ${
              forecast?.totalConsumedInWindow ?? 0
            } (${forecast?.consumptionEvents ?? 0} event(s)) · Cover: ${coverLabel} · Rule: On hand (${
              product.quantityOnHand
            }) > Max (${product.maxStockLevel}); preliminary history renders days-of-cover unreliable.`
          : `On Hand: ${product.quantityOnHand} · Reserved: ${product.reservedQuantity} · Available: ${available} · On Order: ${onOrder} · Max Target: ${product.maxStockLevel} · ${obsDays}d Consumed: ${
              forecast?.totalConsumedInWindow ?? 0
            } · ${obsDays}d ADU: ${formatAduDisplay(adu)}/d (${
              forecast?.totalConsumedInWindow ?? 0
            } ÷ ${obsDays}d) · Cover: ${coverLabel} · Rule: On hand (${
              product.quantityOnHand
            }) > Max (${product.maxStockLevel}); pause reorders if cover > 90d or ADU = 0, informational if cover < 45d.`,
        financialImpact: `$${excessValue.toFixed(2)} CAD working capital held above max target (${excessUnits} × $${product.purchaseCostCad.toFixed(
          2
        )} CAD).`,
        recommendedAction,
        metricValue,
      });
    }

    // 4. Slow-Moving (90-104d), Long-Dormant Stock (105-179d), & Obsolescence Risk Review Prompt (180+d)
    const daysDormant = forecast?.daysDormant ?? null;
    if (product.quantityOnHand > 0 && daysDormant !== null && daysDormant >= 90) {
      const tiedUp = product.quantityOnHand * product.purchaseCostCad;
      const sinceDate = forecast?.dormancySinceDate ?? product.createdAt.slice(0, 10);
      const basisLabel =
        forecast?.dormancyBasis === 'consumption'
          ? `no consumption since ${sinceDate}`
          : forecast?.dormancyBasis === 'receipt'
          ? `no consumption since receipt on ${sinceDate} (never consumed)`
          : `no consumption since creation on ${sinceDate} (never consumed)`;

      if (daysDormant >= 180) {
        insights.push({
          id: `ins-slow-${product.id}`,
          category: 'Obsolescence Risk',
          severity: tiedUp > 1000 ? 'warning' : 'info',
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          headline: `${product.sku} has no consumption since ${sinceDate} (${daysDormant}d — obsolescence risk review prompt)`,
          whatDetected: `${daysDormant} days elapsed with ${basisLabel}. Dormancy alone never labels a part obsolete; this is an extended-dormancy review prompt, not a write-off determination.`,
          whyItMatters:
            'Extended non-consumption over 180+ days ties up working capital and warrants confirming whether compatible vehicles still visit the shop or if shelf-life limits apply.',
          supportingData: `On Hand: ${product.quantityOnHand} · Dormancy: ${daysDormant}d (${basisLabel}) · Unit Cost: $${product.purchaseCostCad.toFixed(
            2
          )} CAD · Rule: Slow-Moving 90–104d; Long-Dormant Stock 105–179d; Obsolescence Risk review prompt ≥ 180d (not a write-off determination).`,
          financialImpact: `$${tiedUp.toFixed(2)} CAD tied up in extended-dormant inventory (${product.quantityOnHand} × $${product.purchaseCostCad.toFixed(
            2
          )} CAD).`,
          recommendedAction:
            'Review prompt (not a write-off determination): verify vehicle applicability, physical condition, and upcoming bookings before considering supplier RMA or write-off.',
          metricValue: `${daysDormant}d no usage`,
        });
      } else if (daysDormant >= 105) {
        insights.push({
          id: `ins-slow-${product.id}`,
          category: 'Long-Dormant Stock',
          severity: tiedUp > 1000 ? 'warning' : 'info',
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          headline: `${product.sku} is long-dormant (${basisLabel}, ${daysDormant}d)`,
          whatDetected: `${daysDormant} days elapsed with ${basisLabel}. Dormancy alone indicates low turnover rather than obsolescence.`,
          whyItMatters:
            'Long-dormant components lock up working capital in bays or shelving that could fund faster-moving service consumables.',
          supportingData: `On Hand: ${product.quantityOnHand} · Dormancy: ${daysDormant}d (${basisLabel}) · Unit Cost: $${product.purchaseCostCad.toFixed(
            2
          )} CAD · Rule: Slow-Moving 90–104d; Long-Dormant Stock 105–179d; Obsolescence Risk review prompt ≥ 180d.`,
          financialImpact: `$${tiedUp.toFixed(2)} CAD tied up in long-dormant inventory (${product.quantityOnHand} × $${product.purchaseCostCad.toFixed(
            2
          )} CAD).`,
          recommendedAction:
            tiedUp > 1000
              ? 'Verify booked vehicle demand and evaluate supplier RMA credit or shelf-space clearance.'
              : 'Confirm vehicle compatibility and lower max stock level if demand remains infrequent.',
          metricValue: `${daysDormant}d dormant`,
        });
      } else {
        insights.push({
          id: `ins-slow-${product.id}`,
          category: 'Slow-Moving',
          severity: tiedUp > 1000 ? 'warning' : 'info',
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          headline: `${product.sku} is slow-moving (${basisLabel}, ${daysDormant}d)`,
          whatDetected: `${daysDormant} days elapsed with ${basisLabel}.`,
          whyItMatters:
            'Slow-moving parts lock up working capital in shelving that could support higher-turn maintenance parts.',
          supportingData: `On Hand: ${product.quantityOnHand} · Dormancy: ${daysDormant}d (${basisLabel}) · Unit Cost: $${product.purchaseCostCad.toFixed(
            2
          )} CAD · Rule: Slow-Moving 90–104d (or 90–104d since receipt/creation if never consumed); Long-Dormant Stock 105–179d; Obsolescence Risk ≥ 180d.`,
          financialImpact: `$${tiedUp.toFixed(2)} CAD tied up in slow-moving inventory (${product.quantityOnHand} × $${product.purchaseCostCad.toFixed(
            2
          )} CAD).`,
          recommendedAction:
            tiedUp > 1000
              ? 'Review booked vehicle applicability and check supplier return eligibility.'
              : 'Verify upcoming vehicle demand and review max stock target.',
          metricValue: `${daysDormant}d dormant`,
        });
      }
    }

    // 5. Unusual Consumption (Emergence from zero OR ratio surge with minimum baseline floor)
    const sevenDaysCutoff = now - 7 * MS_PER_DAY;
    const sixtyDaysCutoff = now - 67 * MS_PER_DAY;
    const recent7dQty = prodMovements
      .filter((m) => {
        if (m.type !== 'REPAIR_CONSUMED') return false;
        const t = new Date(m.occurredAt).getTime();
        return t >= sevenDaysCutoff && t <= now;
      })
      .reduce((s, m) => s + Math.abs(m.quantityDelta), 0);
    const baselineQty = prodMovements
      .filter((m) => {
        if (m.type !== 'REPAIR_CONSUMED') return false;
        const t = new Date(m.occurredAt).getTime();
        return t < sevenDaysCutoff && t >= sixtyDaysCutoff;
      })
      .reduce((s, m) => s + Math.abs(m.quantityDelta), 0);

    const recentDaily = recent7dQty / 7;
    const baselineDaily = baselineQty / 60;

    if (baselineQty === 0 && recent7dQty >= 5) {
      const emergeSpend7d = recent7dQty * product.purchaseCostCad;
      insights.push({
        id: `ins-emerge-${product.id}`,
        category: 'Unusual Consumption',
        severity: 'warning',
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        headline: `${product.sku} emerged from zero usage (${recent7dQty} units consumed in 7 days)`,
        whatDetected: `Zero repair consumption was recorded in the prior 60 days, followed by ${recent7dQty} unit(s) consumed in the last 7 days.`,
        whyItMatters:
          'New demand appearing on a previously inactive SKU can indicate new fleet business or a bulk repair order.',
        supportingData: `Last 7d: ${recent7dQty} units · Prior 60d Baseline: 0 units · Current Available: ${available} · Rule: Emergence from zero = 0 units in prior 60d AND ≥ 5 units in last 7d.`,
        financialImpact: `$${emergeSpend7d.toFixed(2)} CAD replacement value consumed in the past 7 days.`,
        recommendedAction:
          'Confirm whether recent usage represents recurring repair demand before raising reorder points or max stock targets.',
        metricValue: `0 → ${recent7dQty} / 7d`,
      });
    } else if (baselineQty >= 6 && recent7dQty >= 3 && recentDaily >= baselineDaily * 2.2) {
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
        )}/day) vs. prior 60-day baseline of ${baselineDaily.toFixed(2)}/day (${baselineQty} units).`,
        whyItMatters:
          'Sudden consumption spikes above an established baseline can exhaust safety stock faster than static reorder points anticipate.',
        supportingData: `Last 7d: ${recent7dQty} units · Prior 60d: ${baselineQty} units · Current Available: ${available} · Rule: Ratio surge ≥ 2.2× baseline with ≥ 6 units in prior 60d and ≥ 3 units in 7d.`,
        financialImpact: `$${surgeSpend7d.toFixed(2)} CAD replacement value consumed in the past 7 days.`,
        recommendedAction:
          'Confirm whether surge reflects recurring shop volume or bulk fleet work before raising safety stock.',
        metricValue: `${recent7dQty} used / 7d`,
      });
    }

    // 6. Potential Inventory Discrepancy (cycle count adjustments or write-offs in last 30d, excluding future-dated)
    const thirtyDaysCutoff = now - 30 * MS_PER_DAY;
    const varianceMovements = prodMovements.filter((m) => {
      if (m.type !== 'STOCK_ADJUSTMENT' && m.type !== 'DAMAGED_WRITEOFF') return false;
      const t = new Date(m.occurredAt).getTime();
      return Number.isFinite(t) && t >= thirtyDaysCutoff && t <= now;
    });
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
        } · Rule: ≥ 1 STOCK_ADJUSTMENT or DAMAGED_WRITEOFF in last 30d (${varianceMovements.length} recorded).`,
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
  alertType: 'Out of Stock' | 'Low Stock' | 'Low — covered by inbound' | 'Excess Stock';
  badges: ('Out of Stock' | 'Low Stock' | 'Low — covered by inbound' | 'Excess Stock')[];
  severity: 'critical' | 'warning' | 'info';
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
  const forecasts = computeForecasts(products, movements, purchaseOrders, 90, suppliers);
  const forecastMap = new Map(forecasts.map((f) => [f.productId, f]));
  const alerts: InventoryAlertItem[] = [];
  const now = Date.now();

  for (const product of products) {
    const statuses = getProductStockStatuses(product, purchaseOrders);
    if (statuses.includes('Archived') || statuses.includes('Healthy')) {
      continue;
    }

    const supplier = supplierMap.get(product.supplierId);
    const available = getAvailableQuantity(product);
    const inbound = getInboundBreakdown(product.id, purchaseOrders);
    const onOrder = inbound.totalOnOrder;
    const forecast = forecastMap.get(product.id);
    const isReliableForecast =
      forecast?.confidence === 'High' || forecast?.confidence === 'Medium';
    const isPreliminaryForecast = forecast?.confidence === 'Preliminary';
    const adu = isReliableForecast ? forecast?.averageDailyUsage ?? 0 : 0;
    const coverDays =
      isReliableForecast && adu > 0 ? Math.round((available / adu) * 10) / 10 : null;

    const badges: InventoryAlertItem['badges'] = [];
    if (statuses.includes('Out of Stock')) {
      badges.push('Out of Stock');
    } else {
      if (statuses.includes('Low Stock')) {
        badges.push('Low Stock');
      } else if (statuses.includes('Low — covered by inbound')) {
        badges.push('Low — covered by inbound');
      }
      if (statuses.includes('Excess Stock')) {
        badges.push('Excess Stock');
      }
    }

    if (badges.length === 0) continue;

    const primaryType = badges[0];
    const recentMovements = movements
      .filter((m) => {
        if (m.productId !== product.id) return false;
        const t = new Date(m.occurredAt).getTime();
        return Number.isFinite(t) && t <= now;
      })
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
      .slice(0, 3);

    let recommendedAction = '';
    if (badges.includes('Out of Stock')) {
      recommendedAction =
        onOrder > 0
          ? `Expedite ${onOrder} unit(s) on open PO from ${supplier?.name ?? 'supplier'}.`
          : `Create Draft PO with ${supplier?.name ?? 'supplier'} (${supplier?.leadTimeDays ?? 3}d lead).`;
    } else if (
      (badges.includes('Low Stock') || badges.includes('Low — covered by inbound')) &&
      badges.includes('Excess Stock')
    ) {
      recommendedAction = `Resolve reservations first: ${product.reservedQuantity} reserved unit(s) drop available to ${available} while ${product.quantityOnHand} on hand exceeds Max (${product.maxStockLevel}); audit and release stale reservations before ordering.`;
    } else if (badges.includes('Low — covered by inbound')) {
      recommendedAction = `Low — covered by inbound: monitor ${inbound.reliableOnOrder} non-overdue inbound unit(s) on open PO; no additional PO required.`;
    } else if (badges.includes('Low Stock')) {
      recommendedAction =
        inbound.atRiskOverdueOnOrder > 0
          ? `${inbound.atRiskOverdueOnOrder} unit(s) on overdue PO(s) at risk — follow up or order replacement (${supplier?.leadTimeDays ?? 3}d lead).`
          : onOrder > 0
          ? `Monitor ${onOrder} inbound unit(s); verify reserve allocations.`
          : `Review replenishment quantity and draft PO (${supplier?.leadTimeDays ?? 3}d lead).`;
    } else {
      const excessQty = product.quantityOnHand - product.maxStockLevel;
      const obsDays = forecast?.observationDays ?? 90;
      if (isPreliminaryForecast) {
        recommendedAction = `Cover unreliable (insufficient history); hold discretionary reorders for ${excessQty} unit(s) above Max (${product.maxStockLevel}).`;
      } else if (coverDays === null) {
        recommendedAction = `Pause reorders; ${excessQty} unit(s) above Max (${product.maxStockLevel}) with no recorded consumption in ${obsDays}d.`;
      } else if (coverDays > 90) {
        recommendedAction = `Pause reorders; ${excessQty} unit(s) above Max (${product.maxStockLevel}) (~${coverDays}d cover).`;
      } else if (coverDays < 45) {
        recommendedAction = `Above Max (${product.maxStockLevel}) by ${excessQty} unit(s), but turning over (~${coverDays}d cover < 45d); informational only.`;
      } else {
        recommendedAction = `Monitor turnover (~${coverDays}d cover); ${excessQty} unit(s) above Max (${product.maxStockLevel}).`;
      }
    }

    const severity: InventoryAlertItem['severity'] =
      primaryType === 'Out of Stock' ||
      (badges.includes('Low Stock') && available <= product.minStockThreshold)
        ? 'critical'
        : primaryType === 'Low — covered by inbound'
        ? 'info'
        : 'warning';

    alerts.push({
      id: `alert-${product.id}`,
      alertType: primaryType,
      badges,
      severity,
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
    const typeRank = {
      'Out of Stock': 0,
      'Low Stock': 1,
      'Excess Stock': 2,
      'Low — covered by inbound': 3,
    };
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
  lowCoveredByInboundCount: number;
  outOfStockCount: number;
  excessStockCount: number;
  replenishmentCount: number;
  slowMovingValueCad: number;
  periodTurnoverRatio: number | null;
  annualizedTurnover: number | null;
  turnoverStatus: 'Computed' | 'Preliminary' | 'Unavailable';
  turnoverMethodologyNote: string;
  cogsInRangeCad: number;
  shrinkageInRangeCad: number;
  purchasingInRangeCad: number;
  categoryValuation: { category: PartCategory; valueCad: number; units: number }[];
  dailyMovementSeries: { date: string; consumedValueCad: number; purchasedValueCad: number }[];
  healthDistribution: {
    healthy: number;
    lowStock: number;
    lowCoveredByInbound: number;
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
  let lowCoveredByInboundCount = 0;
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

    const statuses = getProductStockStatuses(p, purchaseOrders);
    if (statuses.includes('Out of Stock')) outOfStockCount++;
    if (statuses.includes('Low Stock')) lowStockCount++;
    if (statuses.includes('Low — covered by inbound')) lowCoveredByInboundCount++;
    if (statuses.includes('Excess Stock')) excessStockCount++;
    if (statuses.includes('Healthy')) healthyCount++;

    const prev = catMap.get(p.category) ?? { valueCad: 0, units: 0 };
    catMap.set(p.category, {
      valueCad: prev.valueCad + val,
      units: prev.units + p.quantityOnHand,
    });
  }

  const forecasts = computeForecasts(activeProducts, movements, purchaseOrders, 90, suppliers);
  const slowMovingIds = new Set(
    forecasts
      .filter((f) => f.daysDormant !== null && f.daysDormant >= 90)
      .map((f) => f.productId)
  );
  const slowMovingValueCad = activeProducts
    .filter((p) => slowMovingIds.has(p.id))
    .reduce((sum, p) => sum + p.quantityOnHand * p.purchaseCostCad, 0);

  const recs = computeReplenishmentRecommendations(activeProducts, movements, suppliers, purchaseOrders);

  const now = Date.now();
  const rangeCutoff = now - dateRangeDays * MS_PER_DAY;
  const filteredMovements = movements.filter((m) => {
    if (!activeIds.has(m.productId)) return false;
    const t = new Date(m.occurredAt).getTime();
    return Number.isFinite(t) && t >= rangeCutoff && t <= now;
  });

  const consumptionMovementsInRange = filteredMovements.filter(
    (m) => m.type === 'REPAIR_CONSUMED'
  );

  const rawCogsInRangeCad = consumptionMovementsInRange.reduce(
    (sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCostCad,
    0
  );
  const cogsInRangeCad = Math.round(rawCogsInRangeCad * 100) / 100;

  const shrinkageInRangeCad =
    Math.round(
      filteredMovements
        .filter((m) => m.type === 'DAMAGED_WRITEOFF')
        .reduce((sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCostCad, 0) * 100
    ) / 100;

  const purchasingInRangeCad =
    Math.round(
      filteredMovements
        .filter((m) => m.type === 'PURCHASE_RECEIVED')
        .reduce((sum, m) => sum + Math.abs(m.quantityDelta) * m.unitCostCad, 0) * 100
    ) / 100;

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
    turnoverMethodologyNote = `Insufficient repair consumption records in the ${dateRangeDays}-day window to compute Repair COGS ÷ Average Inventory Value (write-offs excluded).`;
  } else {
    periodTurnoverRatio = Math.round((cogsInRangeCad / averageInventoryValueCad) * 100) / 100;
    const annualizedCogs = (cogsInRangeCad / Math.max(1, dateRangeDays)) * 365;
    annualizedTurnover = Math.round((annualizedCogs / averageInventoryValueCad) * 10) / 10;

    if (dateRangeDays < 30 || consumptionMovementsInRange.length < 3) {
      turnoverStatus = 'Preliminary';
      turnoverMethodologyNote = `Preliminary (${consumptionMovementsInRange.length} repair event(s) over ${dateRangeDays}d): Repair COGS ($${cogsInRangeCad.toFixed(
        2
      )}) ÷ Avg Inventory ($${averageInventoryValueCad.toFixed(2)}) = ${periodTurnoverRatio}× in ${dateRangeDays}d (${annualizedTurnover}× annualized extrapolation).`;
    } else {
      turnoverStatus = 'Computed';
      turnoverMethodologyNote = `${dateRangeDays}d Repair COGS ($${cogsInRangeCad.toFixed(
        2
      )}) ÷ Avg Inventory ($${averageInventoryValueCad.toFixed(2)}) = ${periodTurnoverRatio}× in ${dateRangeDays}d (${annualizedTurnover}× annualized extrapolation).`;
    }
  }

  // Build exact non-overlapping bucketed trend series (6 periods across [rangeCutoff, now])
  const buckets = 6;
  const bucketMs = (dateRangeDays * MS_PER_DAY) / buckets;
  const bucketConsumedRaw = new Array<number>(buckets).fill(0);
  const bucketPurchasedRaw = new Array<number>(buckets).fill(0);

  for (const m of filteredMovements) {
    const t = new Date(m.occurredAt).getTime();
    const idx = Math.min(buckets - 1, Math.max(0, Math.floor((t - rangeCutoff) / bucketMs)));
    if (m.type === 'REPAIR_CONSUMED') {
      bucketConsumedRaw[idx] += Math.abs(m.quantityDelta) * m.unitCostCad;
    } else if (m.type === 'PURCHASE_RECEIVED') {
      bucketPurchasedRaw[idx] += Math.abs(m.quantityDelta) * m.unitCostCad;
    }
  }

  const dailyMovementSeries: DashboardMetrics['dailyMovementSeries'] = [];
  for (let i = 0; i < buckets; i++) {
    const end = rangeCutoff + (i + 1) * bucketMs;
    const label = new Date(end).toISOString().slice(5, 10);
    dailyMovementSeries.push({
      date: label,
      consumedValueCad: Math.round(bucketConsumedRaw[i] * 100) / 100,
      purchasedValueCad: Math.round(bucketPurchasedRaw[i] * 100) / 100,
    });
  }

  // Reconcile any cent rounding residual so sum(buckets) === cogsInRangeCad
  const consumedBucketSum =
    Math.round(dailyMovementSeries.reduce((s, b) => s + b.consumedValueCad, 0) * 100) / 100;
  const residualCents = Math.round((cogsInRangeCad - consumedBucketSum) * 100);
  if (residualCents !== 0) {
    for (let i = buckets - 1; i >= 0; i--) {
      if (dailyMovementSeries[i].consumedValueCad > 0) {
        dailyMovementSeries[i].consumedValueCad =
          Math.round((dailyMovementSeries[i].consumedValueCad + residualCents / 100) * 100) / 100;
        break;
      }
    }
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
    lowCoveredByInboundCount,
    outOfStockCount,
    excessStockCount,
    replenishmentCount: recs.length,
    slowMovingValueCad,
    periodTurnoverRatio,
    annualizedTurnover,
    turnoverStatus,
    turnoverMethodologyNote,
    cogsInRangeCad,
    shrinkageInRangeCad,
    purchasingInRangeCad,
    categoryValuation,
    dailyMovementSeries,
    healthDistribution: {
      healthy: healthyCount,
      lowStock: lowStockCount,
      lowCoveredByInbound: lowCoveredByInboundCount,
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
  unitCostCad?: number;
  idempotencyKey?: string;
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

function validateBinRelabelTarget(
  product: Product,
  destinationLocation: string | undefined,
  locationId: string | undefined,
  locations?: ShopLocation[]
): string | null {
  if (locationId !== undefined && locationId !== product.locationId) {
    return `Single-quantity prototype: SKU ${product.sku} cannot be transferred to another shop location; use Shelf / Bin Change only to relabel its bin within its assigned location.`;
  }
  if (destinationLocation === undefined) return null;
  const trimmedDest = destinationLocation.trim();
  if (!trimmedDest) {
    return 'New storage bin / shelf label is required for a Shelf / Bin Change.';
  }
  if (trimmedDest.toLowerCase() === product.storageLocation.trim().toLowerCase()) {
    return `New storage bin ("${trimmedDest}") matches the current storage bin.`;
  }
  if (locations && locations.length > 0) {
    const otherLoc = locations.find((loc) => {
      if (loc.id === product.locationId) return false;
      const escapedCode = loc.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return (
        trimmedDest.toLowerCase().includes(loc.name.toLowerCase()) ||
        new RegExp(`\\b${escapedCode}\\b`, 'i').test(trimmedDest)
      );
    });
    if (otherLoc) {
      return `Single-quantity prototype: stock for ${product.sku} cannot be transferred to ${otherLoc.name} (${otherLoc.code}). Per-location stock is not split; Shelf / Bin Change only updates the bin label within this SKU’s assigned location.`;
    }
  }
  return null;
}

export function previewStockMovement(
  product: Product,
  input: Pick<
    RecordMovementInput,
    | 'type'
    | 'quantity'
    | 'adjustmentDirection'
    | 'releaseReserved'
    | 'destinationLocation'
    | 'locationId'
  >,
  locations?: ShopLocation[]
): StockMovementPreview {
  const previousOnHand = product.quantityOnHand;
  const previousReserved = product.reservedQuantity;
  const previousAvailable = getAvailableQuantity(product);

  const discreteUnit = isDiscreteUnit(product.unitOfMeasure);

  const invalidQty = !Number.isFinite(input.quantity) || Number.isNaN(input.quantity) || input.quantity <= 0;
  const exceedsQtyCap = !invalidQty && input.quantity > MAX_QUANTITY;
  const rawRelease = input.releaseReserved === undefined ? 0 : input.releaseReserved;
  const invalidRelease = !Number.isFinite(rawRelease) || Number.isNaN(rawRelease) || rawRelease < 0;
  const exceedsReleaseCap = !invalidRelease && rawRelease > MAX_QUANTITY;
  const fractionalQtyError =
    !invalidQty && !exceedsQtyCap && discreteUnit && !Number.isInteger(input.quantity);
  const fractionalReleaseError =
    !invalidRelease && !exceedsReleaseCap && rawRelease > 0 && discreteUnit && !Number.isInteger(rawRelease);

  let delta = 0;
  if (!invalidQty && !exceedsQtyCap) {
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

  const cleanFloat = (n: number) => Math.round(n * 1e6) / 1e6;
  const newOnHand = cleanFloat(previousOnHand + delta);
  let newReserved = previousReserved;
  if (!invalidQty && !exceedsQtyCap && input.type === 'STOCK_RESERVATION') {
    newReserved = cleanFloat(previousReserved + input.quantity);
  } else if (!invalidQty && !exceedsQtyCap && input.type === 'RESERVATION_RELEASE') {
    newReserved = cleanFloat(previousReserved - input.quantity);
  } else if (!invalidRelease && !exceedsReleaseCap && delta < 0) {
    newReserved = cleanFloat(previousReserved - rawRelease);
  }

  const newAvailable = cleanFloat(newOnHand - newReserved);

  let error: string | null = null;
  if (product.status === 'Archived') {
    error = 'Cannot record stock movements against an archived SKU.';
  } else if (input.type === 'INVENTORY_TRANSFER' && previousOnHand <= 0) {
    error = `Cannot relabel bin for ${product.sku}: quantity on hand is 0.`;
  } else if (invalidQty) {
    error = 'Movement quantity must be a valid finite number greater than zero.';
  } else if (exceedsQtyCap) {
    error = `Movement quantity cannot exceed ${MAX_QUANTITY.toLocaleString('en-CA')}.`;
  } else if (fractionalQtyError) {
    error = `Quantity for unit "${product.unitOfMeasure}" must be a whole number (received ${input.quantity}).`;
  } else if (input.type === 'INVENTORY_TRANSFER' && input.quantity !== previousOnHand) {
    error = `Single-quantity prototype: per-location stock splits are not supported. Bin relabeling must equal full On Hand (${previousOnHand} ${product.unitOfMeasure}).`;
  } else if (invalidRelease) {
    error = 'Reserved release quantity cannot be negative or invalid.';
  } else if (exceedsReleaseCap) {
    error = `Reserved release quantity cannot exceed ${MAX_QUANTITY.toLocaleString('en-CA')}.`;
  } else if (fractionalReleaseError) {
    error = `Released reserved quantity for unit "${product.unitOfMeasure}" must be a whole number (received ${rawRelease}).`;
  } else if (newOnHand > MAX_QUANTITY || newReserved > MAX_QUANTITY) {
    error = `Resulting stock quantity cannot exceed ${MAX_QUANTITY.toLocaleString('en-CA')}.`;
  } else if (
    (input.type === 'STOCK_RESERVATION' || input.type === 'RESERVATION_RELEASE') &&
    rawRelease > 0
  ) {
    error = 'Cannot specify a separate reservation release on a reservation or release movement.';
  } else if (rawRelease > 0 && delta >= 0) {
    error = 'Reserved units can only be released alongside a stock deduction movement.';
  } else if (input.type === 'INVENTORY_TRANSFER') {
    error = validateBinRelabelTarget(
      product,
      input.destinationLocation,
      input.locationId,
      locations
    );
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
    const minReleaseNeeded = cleanFloat(previousReserved - newOnHand);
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
  const preview = previewStockMovement(
    product,
    {
      ...input,
      destinationLocation:
        input.type === 'INVENTORY_TRANSFER' ? (input.destinationLocation ?? '') : input.destinationLocation,
    },
    state.locations
  );
  if (preview.error) {
    return { error: preview.error };
  }
  if (!input.reason.trim()) {
    return { error: 'A movement reason or work-order/PO note is required for auditability.' };
  }

  const effectiveUnitCostCad =
    input.unitCostCad !== undefined ? input.unitCostCad : product.purchaseCostCad;
  if (
    typeof effectiveUnitCostCad !== 'number' ||
    !Number.isFinite(effectiveUnitCostCad) ||
    Number.isNaN(effectiveUnitCostCad) ||
    effectiveUnitCostCad < 0 ||
    effectiveUnitCostCad > MAX_COST_CAD
  ) {
    return {
      error: `Movement unitCostCad (${String(effectiveUnitCostCad)}) must be between 0 and ${MAX_COST_CAD.toLocaleString('en-CA')} CAD.`,
    };
  }

  const { previousOnHand, newOnHand, previousReserved, newReserved, delta } = preview;

  const activeUser = state.users.find((u) => u.id === state.activeUserId) ?? state.users[0];
  const nowIso = new Date().toISOString();
  const previousBin = product.storageLocation;
  const trimmedDest = input.destinationLocation?.trim() || undefined;

  const movement: StockMovement = {
    id: createUniqueId('mov'),
    shopId: state.settings.shopId,
    locationId:
      input.type === 'INVENTORY_TRANSFER'
        ? product.locationId
        : (input.locationId ?? product.locationId),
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
    unitCostCad: effectiveUnitCostCad,
    occurredAt: nowIso,
    userId: activeUser.id,
    userName: activeUser.name,
    reason:
      input.type === 'INVENTORY_TRANSFER' && trimmedDest
        ? `Bin ${previousBin} → ${trimmedDest}: ${input.reason.trim()}`
        : input.reason.trim(),
    referenceType: input.referenceType ?? (input.type === 'INVENTORY_TRANSFER' ? 'TRANSFER' : 'NONE'),
    referenceCode: input.referenceCode?.trim() || undefined,
    destinationLocation: trimmedDest,
    isDemoData: state.settings.isDemoDataset,
  };

  const updatedProduct: Product = {
    ...product,
    quantityOnHand: newOnHand,
    reservedQuantity: newReserved,
    storageLocation:
      input.type === 'INVENTORY_TRANSFER' && trimmedDest
        ? trimmedDest
        : product.storageLocation,
    updatedAt: nowIso,
  };

  const nextProducts = [...state.products];
  nextProducts[productIndex] = updatedProduct;

  const summarySuffix =
    input.type === 'INVENTORY_TRANSFER' && trimmedDest
      ? `Bin ${previousBin} → ${trimmedDest} (Full On Hand ${previousOnHand})`
      : input.type === 'STOCK_RESERVATION' || input.type === 'RESERVATION_RELEASE'
      ? `Reserved ${previousReserved} → ${newReserved}`
      : previousReserved !== newReserved
      ? `On Hand ${previousOnHand} → ${newOnHand}, Reserved ${previousReserved} → ${newReserved}`
      : `On Hand ${previousOnHand} → ${newOnHand}`;

  const auditEntry = {
    id: createUniqueId('aud'),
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
