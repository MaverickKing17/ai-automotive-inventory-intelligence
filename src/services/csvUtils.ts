import { PartCategory, Product, Supplier, UnitOfMeasure } from '../types/inventory';
import { isDiscreteUnit, MAX_COST_CAD, MAX_QUANTITY } from './inventoryEngine';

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

export const CSV_TEMPLATE_HEADERS =
  'SKU,Name,ManufacturerPartNumber,Brand,Category,CompatibleVehicles,UnitOfMeasure,QuantityOnHand,ReservedQuantity,MinStockThreshold,ReorderPoint,SafetyStockLevel,MaxStockLevel,PurchaseCostCAD,SellingPriceCAD,StorageLocation,Supplier';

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
  const rawLines = csvText.split(/\r?\n/);
  const indexedLines = rawLines
    .map((line, idx) => ({ text: line.trim(), rowNumber: idx + 1 }))
    .filter((item) => item.text.length > 0);

  if (indexedLines.length === 0) {
    return { products: [], errors: [] };
  }

  if (indexedLines.length < 2) {
    return {
      products: [],
      errors: ['Row 1: CSV must include a header row and at least one product data row.'],
    };
  }

  const headers = parseCsvLine(indexedLines[0].text).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, '')
  );
  const idx = (key: string) => headers.indexOf(key);

  const skuIdx = idx('sku');
  const nameIdx = idx('name');
  if (skuIdx === -1 || nameIdx === -1) {
    return {
      products: [],
      errors: ['Row 1: CSV header must contain at least "SKU" and "Name" columns.'],
    };
  }

  const products: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[] = [];
  const errors: string[] = [];

  for (let r = 1; r < indexedLines.length; r++) {
    const { text, rowNumber } = indexedLines[r];
    const cols = parseCsvLine(text);
    const get = (key: string) => {
      const i = idx(key);
      return i >= 0 && i < cols.length ? cols[i] : '';
    };

    const sku = get('sku');
    const name = get('name');
    if (!sku || !name) {
      const missing = !sku && !name ? 'SKU and Name' : !sku ? 'SKU' : 'Name';
      errors.push(`Row ${rowNumber}: Missing required ${missing}.`);
      continue;
    }

    const rowErrors: string[] = [];
    const parseNonNegative = (
      key: string,
      label: string,
      defaultWhenBlank: number,
      maxAllowed: number
    ): number => {
      const i = idx(key);
      if (i === -1) return defaultWhenBlank;
      const raw = (i < cols.length ? cols[i] : '').trim();
      if (raw === '') return defaultWhenBlank;
      const parsedVal = Number(raw);
      if (!Number.isFinite(parsedVal) || Number.isNaN(parsedVal)) {
        rowErrors.push(`Row ${rowNumber} (${sku.toUpperCase()}): ${label} ("${raw}") is not a valid finite number.`);
        return NaN;
      }
      if (parsedVal < 0) {
        rowErrors.push(`Row ${rowNumber} (${sku.toUpperCase()}): ${label} (${parsedVal}) cannot be negative.`);
        return NaN;
      }
      if (parsedVal > maxAllowed) {
        rowErrors.push(
          `Row ${rowNumber} (${sku.toUpperCase()}): ${label} (${parsedVal}) cannot exceed ${maxAllowed.toLocaleString('en-CA')}.`
        );
        return NaN;
      }
      return parsedVal;
    };

    const quantityOnHand = parseNonNegative('quantityonhand', 'QuantityOnHand', 0, MAX_QUANTITY);
    const reservedQuantity = parseNonNegative('reservedquantity', 'ReservedQuantity', 0, MAX_QUANTITY);
    const minStockThreshold = parseNonNegative('minstockthreshold', 'MinStockThreshold', 4, MAX_QUANTITY);
    const reorderPoint = parseNonNegative('reorderpoint', 'ReorderPoint', 8, MAX_QUANTITY);
    const safetyStockLevel = parseNonNegative('safetystocklevel', 'SafetyStockLevel', 4, MAX_QUANTITY);
    const maxStockLevel = parseNonNegative('maxstocklevel', 'MaxStockLevel', 24, MAX_QUANTITY);
    const purchaseCostCad = parseNonNegative('purchasecostcad', 'PurchaseCostCAD', 0, MAX_COST_CAD);
    const sellingPriceCad = parseNonNegative('sellingpricecad', 'SellingPriceCAD', 0, MAX_COST_CAD);

    if (rowErrors.length === 0) {
      if (reservedQuantity > quantityOnHand) {
        rowErrors.push(
          `Row ${rowNumber} (${sku.toUpperCase()}): ReservedQuantity (${reservedQuantity}) cannot exceed QuantityOnHand (${quantityOnHand}).`
        );
      }
      if (minStockThreshold > reorderPoint) {
        rowErrors.push(
          `Row ${rowNumber} (${sku.toUpperCase()}): MinStockThreshold (${minStockThreshold}) must be <= ReorderPoint (${reorderPoint}).`
        );
      }
      if (reorderPoint > maxStockLevel) {
        rowErrors.push(
          `Row ${rowNumber} (${sku.toUpperCase()}): ReorderPoint (${reorderPoint}) must be <= MaxStockLevel (${maxStockLevel}).`
        );
      }
      if (safetyStockLevel > maxStockLevel) {
        rowErrors.push(
          `Row ${rowNumber} (${sku.toUpperCase()}): SafetyStockLevel (${safetyStockLevel}) must be <= MaxStockLevel (${maxStockLevel}).`
        );
      }
    }

    const rawCat = get('category').trim();
    const matchedCategory = VALID_CATEGORIES.find(
      (c) => c.toLowerCase() === rawCat.toLowerCase()
    );
    if (!rawCat) {
      rowErrors.push(
        `Row ${rowNumber} (${sku.toUpperCase()}): Category is required.`
      );
    } else if (!matchedCategory) {
      rowErrors.push(
        `Row ${rowNumber} (${sku.toUpperCase()}): Invalid Category "${rawCat}".`
      );
    }

    const rawUnit = get('unitofmeasure').trim();
    const matchedUnit = VALID_UNITS.find(
      (u) => u.toLowerCase() === rawUnit.toLowerCase()
    );
    if (!rawUnit) {
      rowErrors.push(
        `Row ${rowNumber} (${sku.toUpperCase()}): UnitOfMeasure is required.`
      );
    } else if (!matchedUnit) {
      rowErrors.push(
        `Row ${rowNumber} (${sku.toUpperCase()}): Invalid UnitOfMeasure "${rawUnit}".`
      );
    } else if (
      isDiscreteUnit(matchedUnit) &&
      ((Number.isFinite(quantityOnHand) && !Number.isInteger(quantityOnHand)) ||
        (Number.isFinite(reservedQuantity) && !Number.isInteger(reservedQuantity)))
    ) {
      rowErrors.push(
        `Row ${rowNumber} (${sku.toUpperCase()}): Quantities for unit "${matchedUnit}" must be whole numbers.`
      );
    }

    const rawSupplier = get('supplier').trim();
    const matchedSupplier = rawSupplier
      ? suppliers.find((s) => s.name.trim().toLowerCase() === rawSupplier.toLowerCase())
      : undefined;
    if (!rawSupplier) {
      rowErrors.push(
        `Row ${rowNumber} (${sku.toUpperCase()}): Supplier is required (blank supplier is not allowed).`
      );
    } else if (!matchedSupplier) {
      rowErrors.push(
        `Row ${rowNumber} (${sku.toUpperCase()}): Unknown Supplier "${rawSupplier}".`
      );
    }

    const rawStatus = get('status').trim();
    let resolvedStatus: 'Active' | 'Archived' = 'Active';
    if (rawStatus) {
      if (rawStatus.toLowerCase() === 'active') {
        resolvedStatus = 'Active';
      } else if (rawStatus.toLowerCase() === 'archived') {
        resolvedStatus = 'Archived';
      } else {
        rowErrors.push(
          `Row ${rowNumber} (${sku.toUpperCase()}): Invalid Status "${rawStatus}" (expected "Active" or "Archived").`
        );
      }
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }

    products.push({
      shopId,
      locationId: defaultLocationId,
      sku: sku.toUpperCase(),
      name,
      manufacturerPartNumber: get('manufacturerpartnumber') || sku.toUpperCase(),
      brand: get('brand') || 'Aftermarket OE',
      category: matchedCategory!,
      description: get('description') || `${name} imported via CSV.`,
      compatibleVehicles: get('compatiblevehicles') || 'Multi-vehicle fitment',
      unitOfMeasure: matchedUnit!,
      quantityOnHand,
      reservedQuantity,
      minStockThreshold,
      reorderPoint,
      safetyStockLevel,
      maxStockLevel,
      supplierId: matchedSupplier!.id,
      purchaseCostCad,
      sellingPriceCad,
      storageLocation: get('storagelocation') || 'Receiving Staging',
      status: resolvedStatus,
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
