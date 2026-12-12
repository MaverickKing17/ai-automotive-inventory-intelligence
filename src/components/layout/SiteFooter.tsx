import React, { useState } from 'react';
import { NavSection } from '../../types/inventory';
import {
  FooterContactConfig,
  FooterDocumentId,
  FooterInfoModal,
} from './FooterInfoModal';

export interface SiteFooterProps {
  onNavigate: (nav: NavSection) => void;
  contactConfig?: FooterContactConfig;
}

const DEFAULT_CONTACT_CONFIG: FooterContactConfig = {
  companyName: 'AI Automotive Inventory Intelligence',
  contactEmail: undefined,
  supportEmail: undefined,
  phone: undefined,
  cityRegion: undefined,
  socialLinks: [],
};

const PLATFORM_LINKS: { label: string; target: NavSection }[] = [
  { label: 'Platform Overview', target: 'overview' },
  { label: 'Inventory Management', target: 'inventory' },
  { label: 'Stock Movement Tracking', target: 'movements' },
  { label: 'Inventory Intelligence', target: 'intelligence' },
  { label: 'Demand Forecasting', target: 'forecasting' },
  { label: 'Replenishment Recommendations', target: 'replenishment' },
  { label: 'Purchase Order Management', target: 'purchase_orders' },
  { label: 'Inventory Reporting', target: 'reports' },
];

const AUTOMOTIVE_SEGMENTS = [
  'Independent Automotive Repair Shops',
  'General Mechanical Workshops',
  'Automotive Service Centres',
  'Parts and Inventory Departments',
  'Multi-location Repair Businesses',
  'Automotive Maintenance Businesses',
];

const RESOURCE_LINKS: { label: string; docId: FooterDocumentId }[] = [
  { label: 'Automotive Inventory Management Guide', docId: 'guide_inventory' },
  { label: 'Parts Replenishment Guide', docId: 'guide_replenishment' },
  { label: 'Understanding Inventory Turnover', docId: 'guide_turnover' },
  { label: 'Reducing Excess Parts Inventory', docId: 'guide_excess' },
  { label: 'Automotive Industry Insights', docId: 'industry_insights' },
  { label: 'Frequently Asked Questions', docId: 'faq' },
];

const COMPANY_LINKS: { label: string; docId: FooterDocumentId }[] = [
  { label: 'About the Platform', docId: 'about' },
  { label: 'Contact', docId: 'contact' },
  { label: 'Customer Support', docId: 'support' },
  { label: 'Request a Product Demonstration', docId: 'demo_request' },
  { label: 'Privacy Policy', docId: 'privacy' },
  { label: 'Terms of Service', docId: 'terms' },
];

const CANADIAN_INDICATORS = [
  'Canadian Dollar (CAD) Support',
  'Canadian Business Focus',
  'Automotive Parts Inventory',
  'Inventory Intelligence',
];

export const SiteFooter: React.FC<SiteFooterProps> = ({
  onNavigate,
  contactConfig = DEFAULT_CONTACT_CONFIG,
}) => {
  const [activeDoc, setActiveDoc] = useState<FooterDocumentId | null>(null);
  const currentYear = new Date().getFullYear();

  const handlePlatformClick = (target: NavSection) => {
    onNavigate(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <footer className="bg-[#0D1118] border-t border-[#222936] text-slate-300 mt-10">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-10 space-y-10">
          {/* Dedicated Canadian Automotive Market Positioning Section */}
          <section
            aria-labelledby="footer-canada-heading"
            className="bg-[#121721] border border-[#232B3A] rounded-lg px-5 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
          >
            <div className="space-y-1.5 max-w-3xl">
              <h2
                id="footer-canada-heading"
                className="text-sm sm:text-base font-display font-semibold text-slate-100"
              >
                Built for Canada&apos;s Automotive Aftermarket
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Designed with Canadian automotive repair businesses in mind, with Canadian-dollar inventory valuation, flexible stock management, supplier tracking and inventory intelligence for independent repair operations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-300 lg:justify-end">
              {CANADIAN_INDICATORS.map((indicator, index) => (
                <React.Fragment key={indicator}>
                  {index > 0 && (
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span className="whitespace-nowrap text-cyan-300/95 font-medium">
                    {indicator}
                  </span>
                </React.Fragment>
              ))}
            </div>
          </section>

          {/* Five-Column Desktop Layout (brand gets wider col-span-4, 4 columns get col-span-2 each) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-12 gap-8">
            {/* Column 1 — Brand Introduction */}
            <div className="sm:col-span-2 md:col-span-3 lg:col-span-4 space-y-4">
              <div className="flex items-center gap-3">
                {/* Clean geometric automotive rotor / ledger emblem */}
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 32 32"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                  className="shrink-0"
                >
                  <rect
                    x="1"
                    y="1"
                    width="30"
                    height="30"
                    rx="6"
                    fill="#141A24"
                    stroke="#283346"
                  />
                  <circle
                    cx="16"
                    cy="16"
                    r="8.5"
                    stroke="#22D3EE"
                    strokeWidth="1.75"
                  />
                  <circle
                    cx="16"
                    cy="16"
                    r="3.2"
                    stroke="#F59E0B"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M16 4.5V7.5M16 24.5V27.5M4.5 16H7.5M24.5 16H27.5"
                    stroke="#64748B"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="font-display font-semibold text-sm sm:text-base text-slate-100 leading-tight">
                  AI Automotive Inventory Intelligence
                </div>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed max-w-md">
                Smarter inventory management for Canada&apos;s automotive repair industry. Gain better visibility into parts inventory, identify potential shortages, reduce excess stock and make more informed purchasing decisions.
              </p>

              <p className="text-xs font-medium text-amber-400/95">
                Know Your Parts. Anticipate Demand. Control Inventory.
              </p>

              {/* Configurable Contact Summary (only renders configured values or clean unconfigured note) */}
              <div className="pt-2 border-t border-[#1D2432] text-[11px] text-slate-400 space-y-1">
                {contactConfig.cityRegion || contactConfig.contactEmail || contactConfig.phone ? (
                  <>
                    {contactConfig.cityRegion && <div>{contactConfig.cityRegion}</div>}
                    {contactConfig.contactEmail && (
                      <div className="font-mono text-slate-300">{contactConfig.contactEmail}</div>
                    )}
                    {contactConfig.phone && (
                      <div className="font-mono text-slate-300">{contactConfig.phone}</div>
                    )}
                  </>
                ) : (
                  <div>
                    Contact details:{' '}
                    <button
                      type="button"
                      onClick={() => setActiveDoc('contact')}
                      className="text-cyan-400 hover:text-cyan-300 underline underline-offset-2"
                    >
                      Configurable placeholder
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Column 2 — Platform */}
            <nav aria-label="Platform Navigation" className="lg:col-span-2 space-y-3">
              <h3 className="text-xs font-display font-semibold text-slate-100 tracking-wide">
                Platform
              </h3>
              <ul className="space-y-2 text-xs">
                {PLATFORM_LINKS.map((item) => (
                  <li key={item.target}>
                    <button
                      type="button"
                      onClick={() => handlePlatformClick(item.target)}
                      className="text-slate-400 hover:text-cyan-300 transition-colors text-left"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            {/* Column 3 — Automotive Businesses */}
            <div className="lg:col-span-2 space-y-3">
              <h3 className="text-xs font-display font-semibold text-slate-100 tracking-wide">
                Automotive Businesses
              </h3>
              <ul className="space-y-2 text-xs text-slate-400">
                {AUTOMOTIVE_SEGMENTS.map((segment) => (
                  <li key={segment}>{segment}</li>
                ))}
              </ul>
              <p className="pt-1 text-[11px] text-slate-500 leading-relaxed">
                Purpose-built for businesses that depend on reliable parts availability and efficient inventory management.
              </p>
            </div>

            {/* Column 4 — Resources */}
            <nav aria-label="Inventory Resources" className="lg:col-span-2 space-y-3">
              <h3 className="text-xs font-display font-semibold text-slate-100 tracking-wide">
                Resources
              </h3>
              <ul className="space-y-2 text-xs">
                {RESOURCE_LINKS.map((item) => (
                  <li key={item.docId}>
                    <button
                      type="button"
                      onClick={() => setActiveDoc(item.docId)}
                      className="text-slate-400 hover:text-cyan-300 transition-colors text-left"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            {/* Column 5 — Company & Support */}
            <nav aria-label="Company and Support" className="lg:col-span-2 space-y-3">
              <h3 className="text-xs font-display font-semibold text-slate-100 tracking-wide">
                Company &amp; Support
              </h3>
              <ul className="space-y-2 text-xs">
                {COMPANY_LINKS.map((item) => (
                  <li key={item.docId}>
                    <button
                      type="button"
                      onClick={() => setActiveDoc(item.docId)}
                      className="text-slate-400 hover:text-cyan-300 transition-colors text-left"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
              {contactConfig.socialLinks && contactConfig.socialLinks.length > 0 && (
                <div className="pt-2 border-t border-[#1D2432] flex flex-wrap gap-3 text-xs">
                  {contactConfig.socialLinks.map((soc) => (
                    <a
                      key={soc.label}
                      href={soc.href}
                      rel="noopener noreferrer"
                      className="text-slate-400 hover:text-cyan-300 transition-colors"
                    >
                      {soc.label}
                    </a>
                  ))}
                </div>
              )}
            </nav>
          </div>

          {/* Bottom Legal & Decision-Support Disclaimer Bar */}
          <div className="pt-6 border-t border-[#1E2532] space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-slate-400">
                © {currentYear} AI Automotive Inventory Intelligence. All rights reserved.
              </p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-400">
                <button
                  type="button"
                  onClick={() => setActiveDoc('privacy')}
                  className="hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  Privacy Policy
                </button>
                <span className="text-slate-700" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setActiveDoc('terms')}
                  className="hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  Terms of Service
                </button>
                <span className="text-slate-700" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setActiveDoc('cookies')}
                  className="hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  Cookie Policy
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed max-w-4xl">
              Inventory forecasts and replenishment recommendations are decision-support tools based on available inventory and usage data. Recommendations should be reviewed and approved by authorized users before purchasing.
            </p>
          </div>
        </div>
      </footer>

      <FooterInfoModal
        docId={activeDoc}
        contactConfig={contactConfig}
        onClose={() => setActiveDoc(null)}
      />
    </>
  );
};
