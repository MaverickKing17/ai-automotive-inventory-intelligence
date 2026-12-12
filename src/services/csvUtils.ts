import { PartCategory, Product, Supplier, UnitOfMeasure } from '../types/inventory';

const VALID_CATEGORIES: PartCategory[] = [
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

const VALID_UNITS: UnitOfMeasure[] = [
  'Each',
  'Set',
  'Pair',
  'Litre',
  'Quart',
  'Jug (3.78L)',
  'Drum (205L)',
  'Box',
];

function escapeCsvCell(val: string | number | undefined): string {
  const str = val === undefined || val === null ? '' : String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportProductsToCsv(products: Product[], suppliers: Supplier[]): string {
  const supMap = new Map(suppliers.map((s) => [s.id, s.name]));
  const headers = [
    'SKU',
    'Name',
    'ManufacturerPartNumber',
    'Brand',
    'Category',
    'CompatibleVehicles',
    'UnitOfMeasure',
    'QuantityOnHand',
    'ReservedQuantity',
    'MinStockThreshold',
    'ReorderPoint',
    'SafetyStockLevel',
    'MaxStockLevel',
    'PurchaseCostCAD',
    'SellingPriceCAD',
    'StorageLocation',
    'Supplier',
    'Status',
  ];

  const rows = products.map((p) =>
    [
      p.sku,
      p.name,
      p.manufacturerPartNumber,
      p.brand,
      p.category,
      p.compatibleVehicles,
      p.unitOfMeasure,
      p.quantityOnHand,
      p.reservedQuantity,
      p.minStockThreshold,
      p.reorderPoint,
      p.safetyStockLevel,
      p.maxStockLevel,
      p.purchaseCostCad.toFixed(2),
      p.sellingPriceCad.toFixed(2),
      p.storageLocation,
      supMap.get(p.supplierId) ?? '',
      p.status,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export interface ParsedCsvImport {
  products: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[];
  errors: string[];
}

export function parseProductsCsv(
  csvText: string,
  shopId: string,
  defaultLocationId: string,
  suppliers: Supplier[],
  isDemoData: boolean
): ParsedCsvImport {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return { products: [], errors: ['CSV must include a header row and at least one product row.'] };
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const idx = (key: string) => headers.indexOf(key);

  const skuIdx = idx('sku');
  const nameIdx = idx('name');
  if (skuIdx === -1 || nameIdx === -1) {
    return { products: [], errors: ['CSV header must contain at least "SKU" and "Name" columns.'] };
  }

  const products: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[] = [];
  const errors: string[] = [];

  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvLine(lines[r]);
    const get = (key: string) => {
      const i = idx(key);
      return i >= 0 && i < cols.length ? cols[i] : '';
    };

    const sku = get('sku');
    const name = get('name');
    if (!sku || !name) {
      errors.push(`Row ${r + 1}: Missing SKU or Name.`);
      continue;
    }

    const rawCat = get('category') as PartCategory;
    const category: PartCategory = VALID_CATEGORIES.includes(rawCat)
      ? rawCat
      : 'Replacement Components';

    const rawUnit = get('unitofmeasure') as UnitOfMeasure;
    const unitOfMeasure: UnitOfMeasure = VALID_UNITS.includes(rawUnit) ? rawUnit : 'Each';

    const num = (key: string, fallback: number) => {
      const v = Number(get(key));
      return Number.isFinite(v) && v >= 0 ? v : fallback;
    };

    const supplierName = get('supplier').toLowerCase();
    const matchedSupplier =
      suppliers.find((s) => s.name.toLowerCase().includes(supplierName) && supplierName) ??
      suppliers[0];

    products.push({
      shopId,
      locationId: defaultLocationId,
      sku: sku.toUpperCase(),
      name,
      manufacturerPartNumber: get('manufacturerpartnumber') || sku.toUpperCase(),
      brand: get('brand') || 'Aftermarket OE',
      category,
      description: get('description') || `${name} imported via CSV.`,
      compatibleVehicles: get('compatiblevehicles') || 'Multi-vehicle fitment',
      unitOfMeasure,
      quantityOnHand: num('quantityonhand', 0),
      reservedQuantity: num('reservedquantity', 0),
      minStockThreshold: num('minstockthreshold', 4),
      reorderPoint: num('reorderpoint', 8),
      safetyStockLevel: num('safetystocklevel', 4),
      maxStockLevel: num('maxstocklevel', 24),
      supplierId: matchedSupplier?.id ?? '',
      purchaseCostCad: num('purchasecostcad', 0),
      sellingPriceCad: num('sellingpricecad', 0),
      storageLocation: get('storagelocation') || 'Receiving Staging',
      status: get('status') === 'Archived' ? 'Archived' : 'Active',
      isDemoData,
    });
  }

  return { products, errors };
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
