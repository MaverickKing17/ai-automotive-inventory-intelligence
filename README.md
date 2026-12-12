# BayLedger — AI Automotive Inventory Intelligence

> **Know Your Parts. Anticipate Demand. Control Inventory.**

BayLedger is a physical automotive parts inventory intelligence platform built for Canadian independent automotive repair shops, general mechanical workshops, service centres, and multi-location repair businesses. It combines a deterministic inventory transaction ledger with demand forecasting, replenishment recommendations, Canadian provincial tax support, and an inventory-grounded AI analyst.

---

## Key Capabilities

### 1. Physical Inventory Ledger
- Track automotive parts across SKUs, manufacturer part numbers (MPNs), brands, categories, compatible vehicle fitments, storage bins, and shop locations.
- Maintain strict separation between **Quantity on Hand**, **Reserved Quantity**, **Available Quantity**, and **Quantity on Order**.
- Search, filter by category or stock status (`Out of Stock`, `Low Stock`, `Healthy`, `Excess Stock`, `Archived`), sort columns, inspect SKU history, edit metadata, archive SKUs, and bulk import/export via RFC-4180 CSV.

### 2. Auditable Stock Movement Ledger
- Record seven transaction types:
  - `PURCHASE_RECEIVED`
  - `REPAIR_CONSUMED`
  - `SUPPLIER_RETURN`
  - `CUSTOMER_RETURN`
  - `INVENTORY_TRANSFER`
  - `STOCK_ADJUSTMENT`
  - `DAMAGED_WRITEOFF`
- Prevents negative physical counts, prohibits silent ledger overwrites, tracks `previousOnHand → newOnHand`, and logs every action to an immutable **System Audit Log** with user role attribution and PO/Repair Order references.

### 3. Inventory Intelligence & Natural-Language Analyst
- Deterministic diagnostics flag **Out of Stock**, **Low Stock**, **Excess Inventory**, **Slow-Moving (90+ days dormant)**, **Unusual Consumption Spikes**, **Inventory Discrepancies**, and **Obsolescence Risk**—each citing exact recorded ledger values.
- Includes a natural-language inventory assistant backed by a server-side `@google/genai` endpoint (`POST /api/assistant`) that grounds answers in the shop's real inventory snapshot and explicitly separates **Recorded Ledger Facts** from **Estimates & Recommendations**.
- When `GEMINI_API_KEY` is not configured, the UI reports AI offline status honestly and offers a **Deterministic Ledger Query** mode without fabricating AI output.

### 4. Demand Forecasting
- Computes historical consumption velocity (Average Daily Usage and Average Monthly Usage), estimated days of stock remaining, and projected stockout dates across configurable `30d`, `60d`, `90d`, and `180d` movement windows.
- Displays explicit forecast confidence (`High`, `Medium`, `Preliminary`, `Unavailable`) and data-quality warnings instead of fabricating accuracy when historical data is sparse.

### 5. Replenishment Intelligence & Purchase Orders
- Calculates reorder recommendations from available stock, open PO quantities, reorder points, safety stock, max stock targets, and supplier lead times.
- **Human-in-the-loop purchasing**: Recommendations only generate **Draft Purchase Orders** for manager review (`Draft` → `Approved` → `Ordered` → `Partially Received` → `Received` / `Cancelled`).
- Receiving partial or full PO quantities automatically posts `PURCHASE_RECEIVED` transactions into the inventory ledger.

### 6. Canadian Business & Multi-Location Support
- **Currency**: Canadian Dollar (`CAD`) valuation at cost and retail.
- **Provincial Taxes**: Configurable presets for all Canadian provinces and territories (ON HST 13%, BC GST+PST 12%, AB GST 5%, QC GST+QST 14.975%, NS HST 14%, NB/NL/PE HST 15%, etc.), applied dynamically to purchase orders and reports.
- **Units & Formatting**: Switch between Metric (`Litre`, `mm`) and Imperial (`Quart`, `in`) display equivalents, Canadian postal code validation, configurable Canadian timezones, and ISO/Canadian date formatting.
- **Role-Based Access Control (RBAC)**: Enforces permissions across `Owner`, `Service Manager`, `Parts Manager`, and `Inventory Clerk` roles.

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
│   │   ├── canadianConfig.ts          # Provincial tax rules, postal validation, CAD/date formatters, RBAC
│   │   └── demoData.ts                # GTA Ontario sample shop dataset (clearly labelled DEMO DATA)
│   ├── services/
│   │   ├── inventoryEngine.ts         # Deterministic stock math, forecasting, insights & replenishment
│   │   └── csvUtils.ts                # RFC-4180 CSV export & import parser
│   ├── context/
│   │   └── InventoryStore.tsx         # Shop-scoped state store persisted to browser localStorage
│   ├── components/
│   │   ├── charts/SvgCharts.tsx       # Custom SVG consumption vs. purchasing & valuation charts
│   │   ├── layout/                    # AppShell, SiteFooter (5-col responsive), FooterInfoModal
│   │   └── modals/                    # ProductModal, MovementModal, ImportCsvModal, CreatePoModal
│   └── pages/                         # All 10 primary application modules
└── .env.example                       # Environment variable template
```

### Current Prototype Scope
- **Persistence**: Shop records currently persist locally in browser `localStorage` (`bayledger_prototype_state_v1`) so the data layer can be swapped to a production database without rewriting UI or domain math.
- **Sample Data**: Pre-loaded parts, suppliers, purchase orders, and 90+ days of transactions represent a realistic Greater Toronto Area repair shop (`North York Precision Auto Care`) and are explicitly marked **DEMO DATA**.
- **Authentication**: Role-based permissions are demonstrated via an in-app **Prototype Session Switcher** in **Settings** (`LOCAL PROTOTYPE · NO EXTERNAL AUTH CONNECTED`).
- **Footer Contact Config**: `SiteFooter` accepts configurable `contactConfig` props without hardcoding fabricated business addresses, phone numbers, or social links.

---

## Getting Started

### Prerequisites
- Node.js `>= 20`
- `npm` or `bun`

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
# Install dependencies
npm install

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
