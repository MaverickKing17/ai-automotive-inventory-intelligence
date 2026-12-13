# BayLedger — AI Automotive Inventory Intelligence

> **Know Your Parts. Anticipate Demand. Control Inventory.**

BayLedger is a physical automotive parts inventory intelligence platform built for Canadian independent automotive repair shops, general mechanical workshops, service centres, and multi-location repair businesses. It combines a deterministic inventory transaction ledger with demand forecasting, replenishment recommendations, Canadian provincial tax support, and an inventory-grounded AI analyst.

---

## Key Capabilities

### 1. Physical Inventory Ledger
- Track automotive parts across SKUs, manufacturer part numbers (MPNs), brands, categories, compatible vehicle fitments, storage bins, and shop location tags.
- Maintain strict separation between **Quantity on Hand**, **Reserved Quantity**, **Available Quantity** (`On Hand − Reserved`), and **Quantity on Order**.
- Search, filter by category or stock status (`Out of Stock`, `Low Stock`, `Healthy`, `Excess Stock`, `Archived`), sort columns, inspect SKU history, edit metadata, archive SKUs, export CSV files, and bulk import parts via **paste-based CSV with pre-import validation preview** (showing rows to import, duplicate SKUs skipped, and validation errors; line-based parser does not support embedded newlines inside quoted cells).

### 2. Auditable Stock Movement Ledger
- Record all **nine transaction types**:
  - `PURCHASE_RECEIVED`
  - `REPAIR_CONSUMED`
  - `SUPPLIER_RETURN`
  - `CUSTOMER_RETURN`
  - `INVENTORY_TRANSFER` (bin/rack `storageLocation` move only, `quantityDelta: 0`)
  - `STOCK_ADJUSTMENT`
  - `DAMAGED_WRITEOFF`
  - `STOCK_RESERVATION`
  - `RESERVATION_RELEASE`
- Prevents negative physical counts, blocks stock deductions below `reservedQuantity` unless reserved stock is explicitly released in the same action, tracks `previousOnHand → newOnHand` and reservation transitions, and records events to a **local browser-persisted prototype audit log** (`localStorage`) with active role attribution and PO/Repair Order references.

### 3. Inventory Intelligence & Natural-Language Analyst
- Deterministic diagnostics flag **Out of Stock**, **Low Stock**, **Excess Inventory**, **Slow-Moving (90–104 days dormant)**, **Long-Dormant Stock (105–179 days)**, **Obsolescence Risk / Extended Dormancy Review Prompt (180+ days)**, **Unusual Consumption**, and **Inventory Discrepancies**—each citing recorded ledger values and visible thresholds.
- Includes an optional natural-language inventory assistant backed by a server-side `@google/genai` endpoint (`POST /api/assistant`) with an on-page payload notice and first-query session confirmation before sending the visible catalogue snapshot, separating **Recorded Ledger Facts** from **Estimates & Recommendations**.
- When `GEMINI_API_KEY` is not configured, the UI reports AI offline status honestly and offers a local **Deterministic Ledger Query** mode with zero external data transmission.

### 4. Demand Forecasting
- Computes historical consumption velocity (Average Daily Usage and Average Monthly Usage over actual active observation days, minimum 7-day denominator), inbound-aware runway (`Available + On Order`), and projected stockout dates across `30d`, `60d`, `90d`, and `180d` movement windows.
- Displays explicit forecast confidence (`High`, `Medium`, `Preliminary`, `Unavailable`) and data-quality warnings, withholding projected stockout dates when confidence is `Preliminary` or `Unavailable`.

### 5. Replenishment Intelligence & Purchase Orders
- Calculates reorder recommendations from effective inventory position (`Available + On Order` plus committed draft/approved PO quantities), where **`On Order`** includes `Ordered` and `Partially Received` open quantities only, and **`Draft` / `Approved` PO quantities are tracked and subtracted separately** before recommending new orders, alongside reorder points, safety stock, max stock targets, and supplier lead times.
- **Human-in-the-loop purchasing**: Recommendations only generate **Draft Purchase Orders** for review (`Draft` → `Approved` → `Ordered` → `Partially Received` → `Received`, plus cancellation from `Draft`/`Approved`/`Ordered`).
- Receiving partial or full quantities on `Ordered` or `Partially Received` POs posts `PURCHASE_RECEIVED` transactions into the inventory ledger.

### 6. Canadian Business Configuration & Prototype Role Switcher
- **Currency**: Canadian Dollar (`CAD`) valuation at cost and retail, separating Repair Consumption COGS from Shrinkage / write-offs.
- **Provincial Taxes**: Configurable presets for Canadian provinces and territories (ON HST 13%, BC GST+PST 12%, AB GST 5%, QC GST+QST 14.975%, NS HST 14%, NB/NL/PE HST 15%, etc.), applied to purchase orders and commitment summaries (`Tax on ordered value (not tax paid)`).
- **Display Units & Formatting**: Switch between pre-authored **Metric** (`1 L`, `320 mm`) and **Imperial** (`1.057 qt`, `12.60 in`) display equivalent labels where defined (display labels only—no runtime unit-conversion math is performed on stock counts or costs), Canadian postal code validation, configurable Canadian timezones, and ISO/Canadian date formatting.
- **Role-Based UI Gating (Local Prototype)**: Client-side **Prototype Role Switcher** (`Owner`, `Service Manager`, `Parts Manager`, `Inventory Clerk`) with **no external authentication, credentials, or server-side access enforcement** (`LOCAL PROTOTYPE · NO EXTERNAL AUTH CONNECTED`).

---

## Architecture & Honest Prototype Boundaries

BayLedger is structured with clean separation between UI components, deterministic calculation engines, CSV utilities, state persistence, and the server-side AI proxy:

```text
├── server.ts                          # Express server + Vite middleware + /api/health & /api/assistant
├── index.html                         # Entry HTML with Outfit, Plus Jakarta Sans & JetBrains Mono fonts
├── src/
│   ├── App.tsx                        # Workspace router & global modal orchestration
│   ├── types/inventory.ts             # Core TypeScript domain models
│   ├── data/
│   │   ├── canadianConfig.ts          # Provincial tax rules, postal validation, CAD/date formatters, RBAC matrix
│   │   └── demoData.ts                # GTA Ontario sample shop dataset (clearly labelled DEMO DATA)
│   ├── services/
│   │   ├── inventoryEngine.ts         # Deterministic stock math, forecasting, insights & replenishment
│   │   └── csvUtils.ts                # CSV export & paste-based line parser
│   ├── context/
│   │   └── InventoryStore.tsx         # Shop-scoped state store persisted to browser localStorage
│   ├── components/
│   │   ├── charts/SvgCharts.tsx       # Custom SVG consumption vs. purchasing & valuation charts
│   │   ├── layout/                    # AppShell, SiteFooter (5-col responsive), FooterInfoModal
│   │   └── modals/                    # ProductModal, MovementModal, ImportCsvModal, CreatePoModal
│   └── pages/                         # All 10 primary application modules
└── .env.example                       # Environment variable template
```

### Current Prototype Scope & Limitations
- **Local Browser Persistence**: Shop records, movements, purchase orders, settings, and the prototype audit log persist only in browser `localStorage` (`bayledger_prototype_state_v1`). The audit log is not a cryptographically immutable or server-backed ledger and can be wiped via Settings reset or clearing browser storage.
- **Sample Data**: Pre-loaded parts, suppliers, purchase orders, and 90+ days of transactions represent a Greater Toronto Area repair shop (`North York Precision Auto Care`) and are explicitly marked **DEMO DATA**.
- **No External Authentication**: Role permissions are demonstrated via an in-app **Prototype Role Switcher** in **Settings** (`LOCAL PROTOTYPE · NO EXTERNAL AUTH CONNECTED`), not enforced by a backend identity provider or server authorization layer.
- **Multi-Location & Transfers**: Multi-location support acts as a **location filter** where each product record belongs to a single `locationId` with one `quantityOnHand` and `reservedQuantity` (not separate per-warehouse balances for the same SKU). `INVENTORY_TRANSFER` updates a product's bin/rack `storageLocation` text label only (`quantityDelta: 0`).
- **Metric / Imperial Labels**: Measurement unit preference toggles static `metricEquivalent` vs. `imperialEquivalent` display labels where provided on SKUs; quantities, reorder thresholds, and unit costs remain in each SKU's configured `unitOfMeasure` without automatic mathematical conversion.
- **CSV Import Scope**: Paste-based CSV import validates headers, numeric fields, and duplicates with a pre-import preview, but splits input lines on newlines before parsing quotes and therefore does not support embedded newlines inside quoted CSV cells.
- **Footer Contact Config**: `SiteFooter` accepts configurable `contactConfig` props without hardcoding fabricated business addresses, phone numbers, or social links.

---

## Getting Started

### Prerequisites
- Node.js `>= 20`
- `npm` (uses the committed `package-lock.json`)

### Environment Variables
Copy `.env.example` to `.env` if running outside AI Studio, and configure optional secrets:

```env
# Optional: Required only for live natural-language AI queries via /api/assistant
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"

# Application URL
APP_URL="http://localhost:3000"
```

> **Note:** Never expose `GEMINI_API_KEY` in client-side code. All `@google/genai` calls execute exclusively on the server in `server.ts`.

### Installation & Scripts

```bash
# Install dependencies cleanly from package-lock.json
npm ci

# Run full-stack development server (Express + Vite on port 3000)
npm run dev

# Type-check with TypeScript
npm run lint

# Build production frontend bundle
npm run build

# Start production server
npm start
```

---

## Disclaimer

Inventory forecasts and replenishment recommendations are decision-support tools based on available inventory and usage data. Recommendations should be reviewed and approved by authorized users before purchasing.
