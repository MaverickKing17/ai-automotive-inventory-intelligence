import { CanadianProvince, TaxConfig, UserRole } from '../types/inventory';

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
    label: 'Nova Scotia HST (15%)',
    gstRate: 0,
    pstRate: 0,
    hstRate: 0.15,
    qstRate: 0,
    totalRate: 0.15,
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
