import { CanadianProvince, PurchaseOrder, ShopLocation, TaxConfig, UserRole } from '../types/inventory';

export const PROVINCIAL_TAX_PRESETS: Record<CanadianProvince, TaxConfig> = {
  ON: {
    province: 'ON',
    label: 'Ontario HST (13%)',
    gstRate: 0,
    pstRate: 0,
    hstRate: 0.13,
    qstRate: 0,
    totalRate: 0.13,
  },
  BC: {
    province: 'BC',
    label: 'British Columbia GST + PST (12%)',
    gstRate: 0.05,
    pstRate: 0.07,
    hstRate: 0,
    qstRate: 0,
    totalRate: 0.12,
  },
  AB: {
    province: 'AB',
    label: 'Alberta GST (5%)',
    gstRate: 0.05,
    pstRate: 0,
    hstRate: 0,
    qstRate: 0,
    totalRate: 0.05,
  },
  QC: {
    province: 'QC',
    label: 'Quebec GST + QST (14.975%)',
    gstRate: 0.05,
    pstRate: 0,
    hstRate: 0,
    qstRate: 0.09975,
    totalRate: 0.14975,
  },
  MB: {
    province: 'MB',
    label: 'Manitoba GST + RST (12%)',
    gstRate: 0.05,
    pstRate: 0.07,
    hstRate: 0,
    qstRate: 0,
    totalRate: 0.12,
  },
  SK: {
    province: 'SK',
    label: 'Saskatchewan GST + PST (11%)',
    gstRate: 0.05,
    pstRate: 0.06,
    hstRate: 0,
    qstRate: 0,
    totalRate: 0.11,
  },
  NS: {
    province: 'NS',
    label: 'Nova Scotia HST (14%)',
    gstRate: 0,
    pstRate: 0,
    hstRate: 0.14,
    qstRate: 0,
    totalRate: 0.14,
  },
  NB: {
    province: 'NB',
    label: 'New Brunswick HST (15%)',
    gstRate: 0,
    pstRate: 0,
    hstRate: 0.15,
    qstRate: 0,
    totalRate: 0.15,
  },
  NL: {
    province: 'NL',
    label: 'Newfoundland & Labrador HST (15%)',
    gstRate: 0,
    pstRate: 0,
    hstRate: 0.15,
    qstRate: 0,
    totalRate: 0.15,
  },
  PE: {
    province: 'PE',
    label: 'Prince Edward Island HST (15%)',
    gstRate: 0,
    pstRate: 0,
    hstRate: 0.15,
    qstRate: 0,
    totalRate: 0.15,
  },
  NT: {
    province: 'NT',
    label: 'Northwest Territories GST (5%)',
    gstRate: 0.05,
    pstRate: 0,
    hstRate: 0,
    qstRate: 0,
    totalRate: 0.05,
  },
  NU: {
    province: 'NU',
    label: 'Nunavut GST (5%)',
    gstRate: 0.05,
    pstRate: 0,
    hstRate: 0,
    qstRate: 0,
    totalRate: 0.05,
  },
  YT: {
    province: 'YT',
    label: 'Yukon GST (5%)',
    gstRate: 0.05,
    pstRate: 0,
    hstRate: 0,
    qstRate: 0,
    totalRate: 0.05,
  },
};

export const CANADIAN_TIMEZONES = [
  'America/Toronto',
  'America/Vancouver',
  'America/Edmonton',
  'America/Winnipeg',
  'America/Halifax',
  'America/St_Johns',
];

export const CANADIAN_POSTAL_REGEX = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i;

export function formatCanadianPostalCode(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length === 6) {
    return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  }
  return input.toUpperCase();
}

export function formatCad(amount: number): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatDateCA(
  isoString: string,
  dateFormat: 'YYYY-MM-DD' | 'MMM D, YYYY' = 'YYYY-MM-DD',
  timezone = 'America/Toronto',
  includeTime = false
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  if (dateFormat === 'YYYY-MM-DD' && !includeTime) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  if (dateFormat === 'YYYY-MM-DD' && includeTime) {
    const dPart = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
    const tPart = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${dPart} ${tPart}`;
  }

  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
  }).format(date);
}

export type PermissionAction =
  | 'EDIT_PRODUCT'
  | 'ARCHIVE_PRODUCT'
  | 'RECORD_MOVEMENT'
  | 'ADJUST_STOCK'
  | 'CREATE_PO'
  | 'APPROVE_PO'
  | 'RECEIVE_PO'
  | 'EDIT_SUPPLIER'
  | 'EDIT_SETTINGS'
  | 'IMPORT_CSV';

export const ROLE_PERMISSIONS: Record<UserRole, PermissionAction[]> = {
  Owner: [
    'EDIT_PRODUCT',
    'ARCHIVE_PRODUCT',
    'RECORD_MOVEMENT',
    'ADJUST_STOCK',
    'CREATE_PO',
    'APPROVE_PO',
    'RECEIVE_PO',
    'EDIT_SUPPLIER',
    'EDIT_SETTINGS',
    'IMPORT_CSV',
  ],
  'Service Manager': [
    'EDIT_PRODUCT',
    'RECORD_MOVEMENT',
    'ADJUST_STOCK',
    'CREATE_PO',
    'APPROVE_PO',
    'RECEIVE_PO',
    'EDIT_SUPPLIER',
  ],
  'Parts Manager': [
    'EDIT_PRODUCT',
    'ARCHIVE_PRODUCT',
    'RECORD_MOVEMENT',
    'ADJUST_STOCK',
    'CREATE_PO',
    'APPROVE_PO',
    'RECEIVE_PO',
    'EDIT_SUPPLIER',
    'IMPORT_CSV',
  ],
  'Inventory Clerk': [
    'RECORD_MOVEMENT',
    'RECEIVE_PO',
    'CREATE_PO',
  ],
};

export function canPerformAction(role: UserRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role].includes(action);
}

export function roundCadCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export function resolvePoTaxConfig(
  po: Pick<PurchaseOrder, 'taxRate' | 'taxConfig' | 'locationId'>,
  locations: ShopLocation[],
  fallbackConfig: TaxConfig
): TaxConfig {
  if (
    po.taxConfig &&
    typeof po.taxConfig.totalRate === 'number' &&
    Math.abs(po.taxConfig.totalRate - po.taxRate) <= 1e-5
  ) {
    return po.taxConfig;
  }

  const poLoc = locations.find((l) => l.id === po.locationId);
  if (poLoc) {
    const locPreset = PROVINCIAL_TAX_PRESETS[poLoc.province];
    if (locPreset && Math.abs(locPreset.totalRate - po.taxRate) <= 1e-5) {
      return locPreset;
    }
  }

  if (Math.abs(fallbackConfig.totalRate - po.taxRate) <= 1e-5) {
    return fallbackConfig;
  }

  const matchedPreset = Object.values(PROVINCIAL_TAX_PRESETS).find(
    (preset) => Math.abs(preset.totalRate - po.taxRate) <= 1e-5
  );
  if (matchedPreset) {
    return matchedPreset;
  }

  const pctStr = (po.taxRate * 100).toFixed(3).replace(/\.?0+$/, '');
  if (fallbackConfig.totalRate > 0) {
    const ratio = po.taxRate / fallbackConfig.totalRate;
    return {
      province: poLoc?.province ?? fallbackConfig.province,
      label: `PO Snapshot Tax (${pctStr}%)`,
      gstRate: fallbackConfig.gstRate * ratio,
      pstRate: fallbackConfig.pstRate * ratio,
      hstRate: fallbackConfig.hstRate * ratio,
      qstRate: fallbackConfig.qstRate * ratio,
      totalRate: po.taxRate,
    };
  }

  return {
    province: poLoc?.province ?? fallbackConfig.province,
    label: `PO Snapshot Tax (${pctStr}%)`,
    gstRate: po.taxRate,
    pstRate: 0,
    hstRate: 0,
    qstRate: 0,
    totalRate: po.taxRate,
  };
}

export interface PoCommitmentSummary {
  openPreTax: number;
  openTax: number;
  openGrandTotal: number;
  gstTax: number;
  pstTax: number;
  hstTax: number;
  qstTax: number;
  openCount: number;
  draftPreTax: number;
  draftCount: number;
  receivedPreTax: number;
  receivedCount: number;
  snapshotTaxLabels: string[];
}

export function computePoCommitmentSummary(
  purchaseOrders: PurchaseOrder[],
  locations: ShopLocation[],
  activeLocationId: string,
  currentTaxConfig: TaxConfig
): PoCommitmentSummary {
  let openPreTaxCents = 0;
  let openTaxCents = 0;
  let gstCents = 0;
  let pstCents = 0;
  let hstCents = 0;
  let qstCents = 0;
  let openCount = 0;
  let draftPreTaxCents = 0;
  let draftCount = 0;
  let receivedPreTaxCents = 0;
  let receivedCount = 0;
  const labelSet = new Set<string>();

  for (const po of purchaseOrders) {
    if (activeLocationId !== 'ALL' && po.locationId !== activeLocationId) {
      continue;
    }
    if (po.status === 'Cancelled') continue;

    if (po.status === 'Ordered' || po.status === 'Partially Received') {
      const poPreTaxCents = po.lines.reduce(
        (s, l) => s + Math.round(Math.max(0, l.orderedQty - l.receivedQty) * l.unitCostCad * 100),
        0
      );
      const poTaxCents = Math.round(poPreTaxCents * po.taxRate);
      const poCfg = resolvePoTaxConfig(po, locations, currentTaxConfig);
      labelSet.add(poCfg.label);

      let g = 0;
      let p = 0;
      let h = 0;
      let q = 0;
      if (poCfg.totalRate > 0 && poTaxCents > 0) {
        g = Math.round(poTaxCents * (poCfg.gstRate / poCfg.totalRate));
        p = Math.round(poTaxCents * (poCfg.pstRate / poCfg.totalRate));
        h = Math.round(poTaxCents * (poCfg.hstRate / poCfg.totalRate));
        q = Math.round(poTaxCents * (poCfg.qstRate / poCfg.totalRate));
        const residual = poTaxCents - (g + p + h + q);
        if (residual !== 0) {
          const components = (
            [
              { key: 'h', rate: poCfg.hstRate },
              { key: 'g', rate: poCfg.gstRate },
              { key: 'q', rate: poCfg.qstRate },
              { key: 'p', rate: poCfg.pstRate },
            ] as { key: 'g' | 'p' | 'h' | 'q'; rate: number }[]
          ).sort((a, b) => b.rate - a.rate);
          const primary = components[0].key;
          if (primary === 'h') h += residual;
          else if (primary === 'g') g += residual;
          else if (primary === 'q') q += residual;
          else p += residual;
        }
      }

      openPreTaxCents += poPreTaxCents;
      openTaxCents += poTaxCents;
      gstCents += g;
      pstCents += p;
      hstCents += h;
      qstCents += q;
      openCount++;
    } else if (po.status === 'Draft' || po.status === 'Approved') {
      const poDraftCents = po.lines.reduce(
        (s, l) => s + Math.round(l.orderedQty * l.unitCostCad * 100),
        0
      );
      draftPreTaxCents += poDraftCents;
      draftCount++;
    } else if (po.status === 'Received') {
      const poRecCents = po.lines.reduce(
        (s, l) => s + Math.round(l.orderedQty * l.unitCostCad * 100),
        0
      );
      receivedPreTaxCents += poRecCents;
      receivedCount++;
    }
  }

  return {
    openPreTax: openPreTaxCents / 100,
    openTax: openTaxCents / 100,
    openGrandTotal: (openPreTaxCents + openTaxCents) / 100,
    gstTax: gstCents / 100,
    pstTax: pstCents / 100,
    hstTax: hstCents / 100,
    qstTax: qstCents / 100,
    openCount,
    draftPreTax: draftPreTaxCents / 100,
    draftCount,
    receivedPreTax: receivedPreTaxCents / 100,
    receivedCount,
    snapshotTaxLabels: Array.from(labelSet),
  };
}
