import React, { useState } from 'react';
import { BookOpen, CheckCircle2, HelpCircle, Mail, Shield, X } from 'lucide-react';

export type FooterDocumentId =
  | 'guide_inventory'
  | 'guide_replenishment'
  | 'guide_turnover'
  | 'guide_excess'
  | 'industry_insights'
  | 'faq'
  | 'about'
  | 'contact'
  | 'support'
  | 'demo_request'
  | 'privacy'
  | 'terms'
  | 'cookies';

export interface FooterContactConfig {
  companyName: string;
  contactEmail?: string;
  supportEmail?: string;
  phone?: string;
  cityRegion?: string;
  socialLinks?: { label: string; href: string }[];
}

interface FooterInfoModalProps {
  docId: FooterDocumentId | null;
  contactConfig: FooterContactConfig;
  onClose: () => void;
}

interface DocContent {
  title: string;
  category: string;
  sections: { heading: string; body: string }[];
}

const DOCUMENTS: Record<Exclude<FooterDocumentId, 'contact' | 'support' | 'demo_request'>, DocContent> = {
  guide_inventory: {
    title: 'Automotive Inventory Management Guide',
    category: 'Platform Guide',
    sections: [
      {
        heading: 'Four Distinct Stock Quantities',
        body: 'Effective shop inventory distinguishes Physical On Hand (parts physically on shelves or in bulk tanks), Reserved Quantity (parts allocated to open bay repair orders), Available Quantity (On Hand minus Reserved), and On Order (unreceived units on Ordered or Partially Received supplier POs; Draft and Approved PO quantities are tracked and subtracted separately before recommending new orders).',
      },
      {
        heading: 'Auditable Transaction Ledger',
        body: 'Never overwrite shelf counts silently. Every receipt, repair job consumption, supplier return, customer return, shelf/bin relabel, cycle-count adjustment, or write-off should be recorded as an auditable stock movement with user attribution and reference numbers (RO or PO).',
      },
      {
        heading: 'Bin & Shop Location Discipline',
        body: 'Assign consistent aisle, shelf, and cage bins (such as fluid cages or battery racks) so technicians and parts managers locate high-turn consumables quickly. In Phase 1, each SKU tracks one physical quantity within its assigned shop location.',
      },
    ],
  },
  guide_replenishment: {
    title: 'Parts Replenishment Guide',
    category: 'Purchasing Guide',
    sections: [
      {
        heading: 'Reorder Point vs. Safety Stock',
        body: 'Your Reorder Point (ROP) should cover expected Lead-Time Demand (ADU × lead days) plus a Safety Stock buffer for unexpected repair spikes. Replenishment triggers when your Effective Inventory Position (Available + reliable non-overdue On Order) reaches or falls below the Reorder Point. Overdue inbound lines are tracked separately as at-risk.',
      },
      {
        heading: 'Physical Stock Target Basis & Lead Times',
        body: 'Configure realistic supplier lead times in days for GTA and regional distributors. Target order quantities follow the Physical Stock Target Basis: Max Stock Level minus (On Hand + non-overdue On Order + Draft/Approved POs) so receiving recommended stock respects your shelf capacity (and Low + Excess reservation conflicts prompt resolving reservations first).',
      },
      {
        heading: 'Human-Reviewed Draft Purchase Orders',
        body: 'Automated replenishment calculations prepare Draft Purchase Orders grouped by supplier. Authorized managers always review quantities, CAD unit costs, and provincial tax before approving and submitting orders.',
      },
    ],
  },
  guide_turnover: {
    title: 'Understanding Inventory Turnover',
    category: 'Financial Operations',
    sections: [
      {
        heading: 'How Turnover Is Calculated',
        body: 'Period Inventory Turnover equals Repair Consumption COGS (repair job part consumption only at purchase cost, excluding damaged write-offs/shrinkage) divided by Average Inventory Valuation at cost in CAD for the selected window, with an annualized extrapolation shown alongside.',
      },
      {
        heading: 'Balancing Velocity and Bay Fill Rate',
        body: 'Fast-moving maintenance consumables (0W-20 oil, spin-on oil filters, wiper blades) turn rapidly and require tighter replenishment cadence, whereas specialty brake rotors or sensors tie up cash if over-ordered.',
      },
    ],
  },
  guide_excess: {
    title: 'Reducing Excess Parts Inventory',
    category: 'Working Capital',
    sections: [
      {
        heading: 'Identifying 90-Day Dormant Stock',
        body: 'Parts with zero repair consumption over 90+ days lock up shop working capital and face packaging wear or vehicle-platform obsolescence. Use the Intelligence and Reports views to quantify tied-up CAD capital.',
      },
      {
        heading: 'Corrective Actions',
        body: 'Review dormant specialty parts for supplier RMA credit eligibility, cap Max Stock Levels below promotional case-buy volumes, and avoid reordering when excess units exceed configured thresholds.',
      },
    ],
  },
  industry_insights: {
    title: 'Canadian Automotive Aftermarket Insights',
    category: 'Industry Notes',
    sections: [
      {
        heading: 'Seasonal Demand Patterns in Canada',
        body: 'Independent Canadian repair shops experience distinct seasonal shifts: freezing-rain wiper demand and cold-cranking AGM/flooded battery failures during winter cold snaps, followed by road-salt brake pad and coated rotor corrosion inspections in spring.',
      },
      {
        heading: 'Provincial Tax & CAD Valuation',
        body: 'Accurate purchasing budgets require tracking pre-tax CAD part costs alongside provincial tax structures (HST in Ontario and Atlantic Canada, GST + PST/RST in BC/MB/SK, GST + QST in Quebec, and GST in Alberta and Territories).',
      },
    ],
  },
  faq: {
    title: 'Frequently Asked Questions',
    category: 'FAQ',
    sections: [
      {
        heading: 'Does the AI alter inventory counts or place supplier orders automatically?',
        body: 'No. Stock quantities and valuations are calculated deterministically from your transaction ledger. AI assistance is strictly an analytical layer, and all purchasing recommendations require explicit human approval.',
      },
      {
        heading: 'What happens when a SKU has limited historical consumption data?',
        body: 'Forecasting never fabricates accuracy. Confidence checks event counts, history span (High requires ≥ 45d span, ≥ 6 events, recency ≤ 21d, and no heavy single-event lumpiness; Medium requires ≥ 3 recent events within 30d), and pre-creation filtering. Preliminary or Unavailable forecasts fall back to static replenishment rules instead of ADU projections.',
      },
      {
        heading: 'Is the pre-loaded shop data live supplier data?',
        body: 'No. All pre-loaded records are clearly labelled DEMO DATA in a local prototype store so you can test workflows safely without affecting live business accounts.',
      },
    ],
  },
  about: {
    title: 'About AI Automotive Inventory Intelligence',
    category: 'Platform Overview',
    sections: [
      {
        heading: 'Built for Independent Canadian Repair Businesses',
        body: 'AI Automotive Inventory Intelligence helps independent mechanical workshops, service centres, and parts departments maintain clear visibility over physical parts, anticipate upcoming shortages from real consumption history, and control working capital in CAD.',
      },
      {
        heading: 'Deterministic Core with Transparent Intelligence',
        body: 'Every stock count, valuation, and reorder calculation derives directly from recorded ledger transactions, separating verified shop facts from statistical estimates and recommendations.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    category: 'Legal & Data Governance',
    sections: [
      {
        heading: 'Prototype & Shop Data Scope',
        body: 'In this demonstration prototype, inventory records, transactions, and shop configuration settings are stored locally in your browser storage. When connected to a production backend, shop records are isolated at the shop account level.',
      },
      {
        heading: 'AI Query Handling',
        body: 'When an operator explicitly confirms and submits a query to the optional Natural-Language Inventory Assistant, the application sends question and inventorySnapshot to the server-side Gemini AI endpoint. inventorySnapshot contains top-level context (isDemoDataset, shopName, province, currency), summaryMetrics (totalInventoryValueCad, totalActiveSkus, totalUnitsOnHand, lowStockCount, lowCoveredByInboundCount, outOfStockCount, slowMovingValueCad), and the products array covering every active SKU in the visible catalogue (sku, name, category, onHand, reserved, available, onOrder, minThreshold, reorderPoint, maxStockLevel, purchaseCostCad, valueCad, consumed90d, observationDays, avgDailyUsage, estDaysRemaining, daysSinceLastMovement, daysSinceLastConsumption, daysDormant, forecastConfidence). Confirmation persists for the current browser session via sessionStorage. The local Deterministic Ledger Query mode never transmits data externally.',
      },
    ],
  },
  terms: {
    title: 'Terms of Service',
    category: 'Legal',
    sections: [
      {
        heading: 'Decision-Support Disclaimer',
        body: 'Inventory forecasts, stockout dates, and replenishment recommendations are decision-support tools calculated from available historical movement data. Authorized shop personnel must review and approve all purchase orders and stock adjustments.',
      },
      {
        heading: 'Demonstration Dataset Notice',
        body: 'Sample automotive parts, suppliers, and transactions labelled DEMO DATA are provided solely to demonstrate platform workflows and do not represent live supplier pricing, availability, or EDI connections.',
      },
    ],
  },
  cookies: {
    title: 'Cookie & Local Storage Policy',
    category: 'Legal',
    sections: [
      {
        heading: 'Browser Local Storage',
        body: 'This application uses browser localStorage to persist your prototype inventory ledger, shop tax settings, and active demo user role across page reloads. No third-party advertising or tracking cookies are used.',
      },
    ],
  },
};

export const FooterInfoModal: React.FC<FooterInfoModalProps> = ({
  docId,
  contactConfig,
  onClose,
}) => {
  const [demoSubmitted, setDemoSubmitted] = useState(false);
  const [demoShop, setDemoShop] = useState('');
  const [demoProvince, setDemoProvince] = useState('ON');
  const [demoNotes, setDemoNotes] = useState('');

  if (!docId) return null;

  const isContactOrSupport = docId === 'contact' || docId === 'support';
  const isDemoRequest = docId === 'demo_request';
  const staticDoc =
    !isContactOrSupport && !isDemoRequest ? DOCUMENTS[docId] : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-[#12161E] border border-[#262E3D] rounded-lg w-full max-w-2xl max-h-[88vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#222936] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {isContactOrSupport ? (
              <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
            ) : docId === 'faq' ? (
              <HelpCircle className="w-4 h-4 text-cyan-400 shrink-0" />
            ) : docId === 'privacy' || docId === 'terms' || docId === 'cookies' ? (
              <Shield className="w-4 h-4 text-cyan-400 shrink-0" />
            ) : (
              <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-cyan-400 truncate">
                {staticDoc
                  ? staticDoc.category
                  : isDemoRequest
                  ? 'Product Demonstration'
                  : 'Configurable Business Contact'}
              </div>
              <h2 className="text-base font-display font-semibold text-slate-100 truncate">
                {staticDoc
                  ? staticDoc.title
                  : docId === 'contact'
                  ? 'Contact Information'
                  : docId === 'support'
                  ? 'Customer Support'
                  : 'Request a Product Demonstration'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-100 rounded-md shrink-0"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-300 leading-relaxed">
          {staticDoc &&
            staticDoc.sections.map((sec) => (
              <section key={sec.heading} className="space-y-1.5">
                <h3 className="text-sm font-display font-semibold text-slate-100">
                  {sec.heading}
                </h3>
                <p className="text-slate-300">{sec.body}</p>
              </section>
            ))}

          {isContactOrSupport && (
            <div className="space-y-4">
              <p className="text-slate-300">
                {docId === 'support'
                  ? 'Support channels are configured per deployment. Supply your real support email, phone line, and operating hours in the footer contact configuration.'
                  : 'Business contact details are configurable placeholders until real company contact information is supplied.'}
              </p>

              <div className="bg-[#0B0E13] border border-[#222936] rounded-md p-4 space-y-2.5">
                <div className="flex justify-between gap-4">
                  <span className="text-slate-400">Platform</span>
                  <span className="text-slate-100 font-medium">{contactConfig.companyName}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-400">
                    {docId === 'support' ? 'Support Email' : 'General Contact Email'}
                  </span>
                  <span className="font-mono text-amber-300">
                    {(docId === 'support'
                      ? contactConfig.supportEmail
                      : contactConfig.contactEmail) || '[Configurable Contact Email Not Set]'}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-400">Telephone</span>
                  <span className="font-mono text-amber-300">
                    {contactConfig.phone || '[Configurable Telephone Not Set]'}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-400">Business Address</span>
                  <span className="font-mono text-amber-300">
                    {contactConfig.cityRegion || '[Configurable Canadian Address Not Set]'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {isDemoRequest && (
            <div className="space-y-4">
              {demoSubmitted ? (
                <div className="p-4 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Demonstration Request Recorded (Local Preview)
                  </div>
                  <p>
                    Thank you. Because this environment runs as a local prototype without an external CRM endpoint, no external message was transmitted. Configure a real contact endpoint or email in production to receive live inquiries.
                  </p>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setDemoSubmitted(true);
                  }}
                  className="space-y-3"
                >
                  <p className="text-slate-400">
                    Preview the demonstration inquiry workflow for Canadian independent automotive repair businesses.
                  </p>
                  <div>
                    <label className="block text-slate-300 mb-1">Repair Shop / Business Name *</label>
                    <input
                      type="text"
                      required
                      value={demoShop}
                      onChange={(e) => setDemoShop(e.target.value)}
                      placeholder="e.g., Maplewood Automotive Service Ltd."
                      className="w-full bg-[#0B0E13] border border-[#283142] rounded-md px-3 py-2 text-sm text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1">Canadian Province / Territory</label>
                    <select
                      value={demoProvince}
                      onChange={(e) => setDemoProvince(e.target.value)}
                      className="w-full bg-[#0B0E13] border border-[#283142] rounded-md px-3 py-2 text-sm text-slate-100"
                    >
                      <option value="ON">Ontario (ON)</option>
                      <option value="BC">British Columbia (BC)</option>
                      <option value="AB">Alberta (AB)</option>
                      <option value="QC">Quebec (QC)</option>
                      <option value="MB">Manitoba (MB)</option>
                      <option value="SK">Saskatchewan (SK)</option>
                      <option value="NS">Nova Scotia (NS)</option>
                      <option value="NB">New Brunswick (NB)</option>
                      <option value="NL">Newfoundland & Labrador (NL)</option>
                      <option value="PE">Prince Edward Island (PE)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1">Bay Count & Inventory Focus</label>
                    <textarea
                      rows={3}
                      value={demoNotes}
                      onChange={(e) => setDemoNotes(e.target.value)}
                      placeholder="Number of service bays, shop locations, or parts categories..."
                      className="w-full bg-[#0B0E13] border border-[#283142] rounded-md px-3 py-2 text-sm text-slate-100"
                    />
                  </div>
                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                    >
                      Submit Preview Request
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-3 border-t border-[#222936] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md text-xs font-medium border border-[#2D3648] text-slate-200 hover:bg-[#1A202C]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
