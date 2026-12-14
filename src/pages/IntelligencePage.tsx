import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowRight, Info, Send } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad } from '../data/canadianConfig';
import {
  computeDashboardMetrics,
  computeForecasts,
  computeIntelligenceInsights,
  formatAduDisplay,
  getAvailableQuantity,
  getProductStockStatuses,
  getQuantityOnOrder,
} from '../services/inventoryEngine';
import { IntelligenceCategory, NavSection } from '../types/inventory';

interface IntelligencePageProps {
  onNavigate: (nav: NavSection) => void;
}

const EXAMPLE_QUESTIONS = [
  'Which parts are running low?',
  'What products have no repair consumption in 90+ days?',
  'Which products have the highest consumption?',
  'What is the current inventory value?',
  'Which products may run out within 14 days?',
  'Which items have unusually high stock levels?',
];

const BASE_INSIGHT_CATEGORIES: (IntelligenceCategory | 'ALL')[] = [
  'ALL',
  'Out of Stock',
  'Low Stock',
  'Excess Inventory',
  'Slow-Moving',
  'Long-Dormant Stock',
  'Unusual Consumption',
  'Inventory Discrepancy',
];

const AI_SESSION_CONFIRM_KEY = 'bayledger_ai_session_confirmed_v1';

export const IntelligencePage: React.FC<IntelligencePageProps> = ({ onNavigate }) => {
  const { state, visibleProducts } = useInventoryStore();
  const [catFilter, setCatFilter] = useState<IntelligenceCategory | 'ALL'>('ALL');

  const [aiHealth, setAiHealth] = useState<{ checked: boolean; aiConfigured: boolean }>({
    checked: false,
    aiConfigured: false,
  });
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [assistantOutput, setAssistantOutput] = useState<{
    mode: 'gemini' | 'deterministic';
    model?: string;
    text: string;
  } | null>(null);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [aiConfirmedInSession, setAiConfirmedInSession] = useState<boolean>(() => {
    try {
      return (
        typeof window !== 'undefined' &&
        window.sessionStorage.getItem(AI_SESSION_CONFIRM_KEY) === 'true'
      );
    } catch {
      return false;
    }
  });
  const [pendingAiQuestion, setPendingAiQuestion] = useState<string | null>(null);

  const activeCatalogueCount = useMemo(
    () => visibleProducts.filter((p) => p.status !== 'Archived').length,
    [visibleProducts]
  );

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setAiHealth({ checked: true, aiConfigured: Boolean(d.aiConfigured) }))
      .catch(() => setAiHealth({ checked: true, aiConfigured: false }));
  }, []);

  const insights = useMemo(
    () =>
      computeIntelligenceInsights(
        visibleProducts,
        state.movements,
        state.suppliers,
        state.purchaseOrders
      ),
    [visibleProducts, state.movements, state.suppliers, state.purchaseOrders]
  );

  const insightCategories = useMemo<(IntelligenceCategory | 'ALL')[]>(() => {
    const hasExtendedReview = insights.some((i) => i.category === 'Obsolescence Risk');
    return hasExtendedReview
      ? [...BASE_INSIGHT_CATEGORIES, 'Obsolescence Risk']
      : BASE_INSIGHT_CATEGORIES;
  }, [insights]);

  const filteredInsights = useMemo(
    () =>
      catFilter === 'ALL' ? insights : insights.filter((i) => i.category === catFilter),
    [insights, catFilter]
  );

  const buildInventorySnapshot = () => {
    const forecasts = computeForecasts(
      visibleProducts,
      state.movements,
      state.purchaseOrders,
      90,
      state.suppliers
    );
    const forecastMap = new Map(forecasts.map((f) => [f.productId, f]));
    const metrics = computeDashboardMetrics(
      visibleProducts,
      state.movements,
      state.suppliers,
      state.purchaseOrders,
      90,
      'ALL'
    );

    return {
      isDemoDataset: state.settings.isDemoDataset,
      shopName: state.settings.shopName,
      province: state.settings.province,
      currency: 'CAD',
      summaryMetrics: {
        totalInventoryValueCad: Math.round(metrics.totalInventoryValueCad * 100) / 100,
        totalActiveSkus: metrics.totalActiveSkus,
        totalUnitsOnHand: metrics.totalUnitsOnHand,
        lowStockCount: metrics.lowStockCount,
        lowCoveredByInboundCount: metrics.lowCoveredByInboundCount,
        outOfStockCount: metrics.outOfStockCount,
        slowMovingValueCad: Math.round(metrics.slowMovingValueCad * 100) / 100,
      },
      products: visibleProducts
        .filter((p) => p.status !== 'Archived')
        .map((p) => {
          const f = forecastMap.get(p.id);
          return {
            sku: p.sku,
            name: p.name,
            category: p.category,
            onHand: p.quantityOnHand,
            reserved: p.reservedQuantity,
            available: getAvailableQuantity(p),
            onOrder: getQuantityOnOrder(p.id, state.purchaseOrders),
            minThreshold: p.minStockThreshold,
            reorderPoint: p.reorderPoint,
            maxStockLevel: p.maxStockLevel,
            purchaseCostCad: p.purchaseCostCad,
            valueCad: Math.round(p.quantityOnHand * p.purchaseCostCad * 100) / 100,
            consumed90d: f?.totalConsumedInWindow ?? 0,
            observationDays: f?.observationDays ?? 90,
            avgDailyUsage:
              f && (f.confidence === 'High' || f.confidence === 'Medium')
                ? Math.round(f.averageDailyUsage * 10000) / 10000
                : null,
            estDaysRemaining:
              f && (f.confidence === 'High' || f.confidence === 'Medium')
                ? f.estimatedDaysRemaining
                : null,
            daysSinceLastMovement: f?.daysSinceLastMovement ?? null,
            daysSinceLastConsumption: f?.daysSinceLastConsumption ?? null,
            daysDormant: f?.daysDormant ?? null,
            forecastConfidence: f?.confidence ?? 'Unavailable',
          };
        }),
    };
  };

  const runDeterministicQuery = (qText: string) => {
    const q = qText.toLowerCase();
    const forecasts = computeForecasts(
      visibleProducts,
      state.movements,
      state.purchaseOrders,
      90,
      state.suppliers
    );
    const forecastMap = new Map(forecasts.map((f) => [f.productId, f]));
    const active = visibleProducts.filter((p) => p.status !== 'Archived');
    const totalVal = active.reduce((s, p) => s + p.quantityOnHand * p.purchaseCostCad, 0);

    let facts = '';
    let estimates = '';

    if (
      q.includes('14') ||
      q.includes('run out') ||
      q.includes('runout') ||
      q.includes('stockout')
    ) {
      const soon = forecasts.filter((f) => {
        if (f.confidence !== 'High' && f.confidence !== 'Medium') return false;
        if (f.coveredByInboundStock) return false;
        const effectiveDays = f.interimStockoutDays ?? f.inboundAdjustedDaysRemaining;
        return effectiveDays !== null && effectiveDays <= 14;
      });
      facts =
        soon.length === 0
          ? 'No active SKUs with reliable consumption history (High/Medium confidence) are projected to experience an uncovered or interim stockout within 14 days.'
          : soon
              .map((f) => {
                const daysText =
                  f.interimStockoutDays !== null
                    ? f.interimStockoutDays === 0
                      ? 'interim shelf stockout today'
                      : `~${f.interimStockoutDays} days until interim shelf stockout`
                    : `~${f.inboundAdjustedDaysRemaining} days inbound-adjusted runway`;
                return `- ${f.sku} (${f.productName}): ${f.availableQuantity} available, ${f.quantityOnOrder} on order, ${formatAduDisplay(f.averageDailyUsage)}/day (${f.totalConsumedInWindow} ÷ ${f.observationDays}d) -> ${daysText} (${f.confidence} confidence).`;
              })
              .join('\n');
      estimates =
        'Note: Days remaining uses High/Medium-confidence observed usage history and accounts for non-overdue expected inbound deliveries.';
    } else if (
      q.includes('90') ||
      q.includes('dormant') ||
      q.includes('slow') ||
      q.includes('no consumption') ||
      q.includes('no repair consumption') ||
      q.includes('without consumption') ||
      q.includes('moved')
    ) {
      const dormant = forecasts.filter(
        (f) => f.daysDormant !== null && f.daysDormant >= 90
      );
      facts =
        dormant.length === 0
          ? 'All active SKUs with stock on hand have recorded repair consumption within the past 90 days.'
          : dormant
              .map((f) => {
                const days = f.daysDormant ?? 0;
                const sinceDate = f.dormancySinceDate ?? 'creation';
                const tierLabel =
                  days >= 180
                    ? 'Obsolescence Risk (≥180d extended dormancy review prompt)'
                    : days >= 105
                    ? 'Long-Dormant Stock (105–179d)'
                    : 'Slow-Moving (90–104d)';
                const basisSuffix =
                  f.dormancyBasis === 'consumption'
                    ? `no consumption since ${sinceDate}`
                    : f.dormancyBasis === 'receipt'
                    ? `no consumption since receipt on ${sinceDate}`
                    : `no consumption since creation on ${sinceDate}`;
                return `- [${tierLabel}] ${f.sku} (${f.productName}): ${basisSuffix} (${days}d), ${f.availableQuantity} available.`;
              })
              .join('\n');
      estimates =
        'Recommendation: Slow-Moving (90–104d) and Long-Dormant Stock (105–179d) merit consumption monitoring and maxStockLevel checks; SKUs ≥ 180d trigger an Obsolescence Risk extended-dormancy review prompt for RMA eligibility or disposal review.';
    } else if (
      /\blow\b/.test(q) ||
      /\bout\s+of\s+stock\b/.test(q) ||
      /\bshort(age|ages)?\b/.test(q) ||
      /\breorder\b/.test(q) ||
      /\boos\b/.test(q)
    ) {
      const outOfStock = active.filter((p) =>
        getProductStockStatuses(p, state.purchaseOrders).includes('Out of Stock')
      );
      const uncoveredLow = active.filter((p) =>
        getProductStockStatuses(p, state.purchaseOrders).includes('Low Stock')
      );
      const inboundCovered = active.filter((p) =>
        getProductStockStatuses(p, state.purchaseOrders).includes('Low — covered by inbound')
      );
      const flagged = [...outOfStock, ...uncoveredLow];

      if (flagged.length === 0) {
        facts =
          inboundCovered.length > 0
            ? `No active SKUs are currently Out of Stock (${outOfStock.length}) or Low Stock (${uncoveredLow.length}). ${inboundCovered.length} SKU(s) are classified as Low — covered by inbound.`
            : 'No active SKUs are currently Out of Stock or flagged as Low Stock.';
      } else {
        const lines = flagged.map((p) => {
          const statuses = getProductStockStatuses(p, state.purchaseOrders);
          const avail = getAvailableQuantity(p);
          const onOrder = getQuantityOnOrder(p.id, state.purchaseOrders);
          const isLowAndExcess = statuses.includes('Excess Stock');
          const label = statuses.includes('Out of Stock')
            ? 'Out of Stock'
            : isLowAndExcess
            ? 'Low Stock + Excess Stock (resolve reservations first)'
            : 'Low Stock';
          return `- [${label}] ${p.sku} (${p.name}): On Hand ${p.quantityOnHand}, Reserved ${p.reservedQuantity}, Available ${avail}, Reorder Point ${p.reorderPoint}, On Order ${onOrder}`;
        });
        if (inboundCovered.length > 0) {
          for (const p of inboundCovered) {
            const avail = getAvailableQuantity(p);
            const onOrder = getQuantityOnOrder(p.id, state.purchaseOrders);
            lines.push(
              `- [Low — covered by inbound] ${p.sku} (${p.name}): On Hand ${p.quantityOnHand}, Reserved ${p.reservedQuantity}, Available ${avail}, Reorder Point ${p.reorderPoint}, On Order ${onOrder} (non-overdue inbound covers gap).`
            );
          }
        }
        facts = lines.join('\n');
      }
      estimates =
        'Recommendation: Open the Replenishment module to review uncovered Low Stock and Out of Stock items and draft purchase orders for human approval (resolve reservations first on any Low + Excess SKUs before ordering).';
    } else if (q.includes('highest') || q.includes('consumption') || q.includes('top')) {
      const top = [...forecasts]
        .sort((a, b) => b.totalConsumedInWindow - a.totalConsumedInWindow)
        .slice(0, 5);
      facts = top
        .map((f) => {
          const isReliable = f.confidence === 'High' || f.confidence === 'Medium';
          const rateText = isReliable
            ? `${formatAduDisplay(f.averageDailyUsage)}/day (${f.totalConsumedInWindow} ÷ ${f.observationDays}d), Confidence: ${f.confidence}`
            : `Insufficient data for daily rate (Confidence: ${f.confidence})`;
          return `- ${f.sku} (${f.productName}): ${f.totalConsumedInWindow} units consumed in ${f.observationDays}d (${rateText}).`;
        })
        .join('\n');
      estimates =
        'Estimate: Based solely on recorded repair job consumption during each SKU’s observed window; future demand may differ from historical run rates.';
    } else if (q.includes('high') || q.includes('excess')) {
      const excess = active.filter((p) => p.maxStockLevel > 0 && p.quantityOnHand > p.maxStockLevel);
      facts =
        excess.length === 0
          ? 'No active SKUs currently exceed their configured maxStockLevel.'
          : excess
              .map((p) => {
                const f = forecastMap.get(p.id);
                const obsDays = f?.observationDays ?? 90;
                const onOrder = getQuantityOnOrder(p.id, state.purchaseOrders);
                const isReliable = f?.confidence === 'High' || f?.confidence === 'Medium';
                let tierGuidance: string;
                if (!f || f.totalConsumedInWindow === 0 || f.confidence === 'Unavailable') {
                  tierGuidance = `no recorded ${obsDays}d consumption — pause reorders and review for RMA/write-down`;
                } else if (!isReliable) {
                  tierGuidance =
                    'cover unreliable (insufficient history) — gather 21+ days of history before pausing reorders';
                } else {
                  const coverDays = Math.round(p.quantityOnHand / f.averageDailyUsage);
                  if (coverDays < 45) {
                    tierGuidance = `${coverDays}d cover (<45d: above max but turning over — informational only)`;
                  } else if (coverDays <= 90) {
                    tierGuidance = `${coverDays}d cover (45–90d: hold discretionary top-ups and allow demand to draw down)`;
                  } else {
                    tierGuidance = `${coverDays}d cover (>90d: pause reorders until stock draws below max)`;
                  }
                }
                return `- ${p.sku} (${p.name}): On Hand ${p.quantityOnHand} vs Max ${p.maxStockLevel}, Reserved ${p.reservedQuantity}, On Order ${onOrder} (${formatCad(
                  (p.quantityOnHand - p.maxStockLevel) * p.purchaseCostCad
                )} excess cost) — ${tierGuidance}.`;
              })
              .join('\n');
      estimates =
        'Recommendation: Cover <45d is informational only while stock turns over; 45–90d recommends holding discretionary top-ups; >90d cover or zero consumption recommends pausing reorders. Preliminary forecasts show cover as unreliable until 21+ days of history accrue.';
    } else {
      const outCount = active.filter((p) =>
        getProductStockStatuses(p, state.purchaseOrders).includes('Out of Stock')
      ).length;
      const lowCount = active.filter((p) =>
        getProductStockStatuses(p, state.purchaseOrders).includes('Low Stock')
      ).length;
      const inboundLowCount = active.filter((p) =>
        getProductStockStatuses(p, state.purchaseOrders).includes('Low — covered by inbound')
      ).length;
      facts = `Active SKUs: ${active.length} · Total Inventory Valuation (at cost): ${formatCad(
        totalVal
      )} CAD · Out of Stock: ${outCount} · Low Stock: ${lowCount} · Low — covered by inbound: ${inboundLowCount}.`;
      estimates =
        'Note: Executed via deterministic ledger query (no LLM inference). Ask about low stock, 90+ day no-consumption parts, 14-day runway, excess stock, or top consumption.';
    }

    setAssistantError(null);
    setAssistantOutput({
      mode: 'deterministic',
      text: `Recorded Ledger Facts (${state.settings.isDemoDataset ? 'DEMO DATA' : 'Shop Ledger'}):\n${facts}\n\nEstimates & Recommendations:\n${estimates}`,
    });
  };

  const executeAiRequest = async (q: string) => {
    setAssistantError(null);
    if (!aiHealth.aiConfigured) {
      setAssistantError(
        'Live Gemini AI service is not configured (GEMINI_API_KEY is missing in environment secrets). You can run a Deterministic Ledger Query below without fabricating AI output.'
      );
      return;
    }

    setLoading(true);
    try {
      const resp = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          inventorySnapshot: buildInventorySnapshot(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAssistantError(data.message || 'Unable to reach AI assistant endpoint.');
        setAssistantOutput(null);
      } else {
        setAssistantOutput({
          mode: 'gemini',
          model: data.modelUsed,
          text: data.answer,
        });
      }
    } catch {
      setAssistantError('Network error while contacting /api/assistant.');
    } finally {
      setLoading(false);
    }
  };

  const handleAskAssistant = async (e?: React.FormEvent, customQuestion?: string) => {
    if (e) e.preventDefault();
    const q = (customQuestion ?? question).trim();
    if (!q) return;
    setQuestion(q);
    setAssistantError(null);

    if (!aiConfirmedInSession) {
      setPendingAiQuestion(q);
      return;
    }

    await executeAiRequest(q);
  };

  const confirmAndSendAi = async () => {
    const q = (pendingAiQuestion ?? question).trim();
    if (!q) return;
    try {
      window.sessionStorage.setItem(AI_SESSION_CONFIRM_KEY, 'true');
    } catch {
      // Ignore storage access errors in restricted environments
    }
    setAiConfirmedInSession(true);
    setPendingAiQuestion(null);
    await executeAiRequest(q);
  };

  const severityStyle = (sev: 'critical' | 'warning' | 'info') => {
    if (sev === 'critical') return 'text-rose-400';
    if (sev === 'warning') return 'text-amber-400';
    return 'text-cyan-400';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-semibold text-slate-100">
          Inventory Intelligence & Analyst
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Deterministic anomaly detection across physical stock levels, paired with an inventory-grounded natural-language analyst.
        </p>
      </div>

      {/* Natural Language Inventory Assistant */}
      <div className="bg-[#12161E] border border-[#222936] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#222936] pb-3">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-100">
              Natural-Language Inventory Assistant
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Queries actual ledger balances, transaction history, and forecast metrics—separating recorded facts from estimates.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-400 shrink-0">
            {aiHealth.checked
              ? aiHealth.aiConfigured
                ? 'AI Service: Connected (Server-Side)'
                : 'AI Service: Not Configured (Offline)'
              : 'Checking AI Service...'}
          </div>
        </div>

        <form onSubmit={(e) => handleAskAssistant(e)} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about low-stock parts, 90+ day no-consumption SKUs, 14-day stockout risk, or inventory value..."
            className="flex-1 bg-[#0B0E13] border border-[#283142] rounded-md px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="px-4 py-2.5 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            {loading ? 'Analyzing Ledger...' : 'Ask AI Analyst'}
          </button>
          <button
            type="button"
            disabled={!question.trim()}
            onClick={() => runDeterministicQuery(question)}
            className="px-3.5 py-2.5 rounded-md text-xs font-medium border border-[#2D3648] bg-[#161B25] text-slate-200 hover:border-cyan-500/50 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            Deterministic Ledger Query
          </button>
        </form>

        <div className="px-3.5 py-2.5 rounded-md bg-[#0B0E13] border border-[#222936] text-[11px] text-slate-400 leading-relaxed">
          <strong className="text-slate-200">AI Payload Notice:</strong> Using <strong className="text-cyan-300">Ask AI Analyst</strong> sends <code className="font-mono text-slate-300">question</code> and <code className="font-mono text-slate-300">inventorySnapshot</code> (<code className="font-mono text-slate-300">isDemoDataset</code>, <code className="font-mono text-slate-300">shopName</code> [{state.settings.shopName}], <code className="font-mono text-slate-300">province</code> [{state.settings.province}], <code className="font-mono text-slate-300">currency</code> [CAD], <code className="font-mono text-slate-300">summaryMetrics</code> [<code className="font-mono text-slate-300">totalInventoryValueCad</code>, <code className="font-mono text-slate-300">totalActiveSkus</code>, <code className="font-mono text-slate-300">totalUnitsOnHand</code>, <code className="font-mono text-slate-300">lowStockCount</code>, <code className="font-mono text-slate-300">lowCoveredByInboundCount</code>, <code className="font-mono text-slate-300">outOfStockCount</code>, <code className="font-mono text-slate-300">slowMovingValueCad</code>], and every active SKU in <code className="font-mono text-slate-300">products</code> ({activeCatalogueCount} SKU(s)) with <code className="font-mono text-slate-300">sku</code>, <code className="font-mono text-slate-300">name</code>, <code className="font-mono text-slate-300">category</code>, <code className="font-mono text-slate-300">onHand</code>, <code className="font-mono text-slate-300">reserved</code>, <code className="font-mono text-slate-300">available</code>, <code className="font-mono text-slate-300">onOrder</code>, <code className="font-mono text-slate-300">minThreshold</code>, <code className="font-mono text-slate-300">reorderPoint</code>, <code className="font-mono text-slate-300">maxStockLevel</code>, <code className="font-mono text-slate-300">purchaseCostCad</code>, <code className="font-mono text-slate-300">valueCad</code>, <code className="font-mono text-slate-300">consumed90d</code>, <code className="font-mono text-slate-300">observationDays</code>, <code className="font-mono text-slate-300">avgDailyUsage</code>, <code className="font-mono text-slate-300">estDaysRemaining</code>, <code className="font-mono text-slate-300">daysSinceLastMovement</code>, <code className="font-mono text-slate-300">daysSinceLastConsumption</code>, <code className="font-mono text-slate-300">daysDormant</code>, <code className="font-mono text-slate-300">forecastConfidence</code>) to the server-side Gemini AI service. First AI query per browser session requires confirmation (saved in <code className="font-mono text-slate-300">sessionStorage</code> for this browser session). <strong className="text-slate-200">Deterministic Ledger Query</strong> runs locally with zero external transmission.
        </div>

        <div className="flex flex-wrap gap-2">
          {EXAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuestion(q);
                if (aiHealth.aiConfigured) {
                  void handleAskAssistant(undefined, q);
                } else {
                  runDeterministicQuery(q);
                }
              }}
              className="text-xs px-2.5 py-1 rounded bg-[#0D1117] border border-[#242B38] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>

        {pendingAiQuestion && (
          <div
            role="alertdialog"
            aria-label="Confirm AI data transmission"
            className="p-4 rounded-md bg-amber-500/10 border border-amber-500/40 text-xs text-amber-100 space-y-3"
          >
            <div className="font-semibold text-amber-300">
              Confirm External AI Data Transmission (First Query in Session)
            </div>
            <p className="text-slate-200 leading-relaxed">
              Sending <span className="font-mono text-cyan-300">"{pendingAiQuestion}"</span> to the server-side Gemini AI service transmits <code className="font-mono">question</code> and <code className="font-mono">inventorySnapshot</code>: top-level (<code className="font-mono">isDemoDataset</code>, <code className="font-mono">shopName</code> [{state.settings.shopName}], <code className="font-mono">province</code> [{state.settings.province}], <code className="font-mono">currency</code> [CAD]), <code className="font-mono">summaryMetrics</code> (<code className="font-mono">totalInventoryValueCad</code>, <code className="font-mono">totalActiveSkus</code>, <code className="font-mono">totalUnitsOnHand</code>, <code className="font-mono">lowStockCount</code>, <code className="font-mono">lowCoveredByInboundCount</code>, <code className="font-mono">outOfStockCount</code>, <code className="font-mono">slowMovingValueCad</code>), and all {activeCatalogueCount} visible <code className="font-mono">products</code> (<code className="font-mono">sku</code>, <code className="font-mono">name</code>, <code className="font-mono">category</code>, <code className="font-mono">onHand</code>, <code className="font-mono">reserved</code>, <code className="font-mono">available</code>, <code className="font-mono">onOrder</code>, <code className="font-mono">minThreshold</code>, <code className="font-mono">reorderPoint</code>, <code className="font-mono">maxStockLevel</code>, <code className="font-mono">purchaseCostCad</code>, <code className="font-mono">valueCad</code>, <code className="font-mono">consumed90d</code>, <code className="font-mono">observationDays</code>, <code className="font-mono">avgDailyUsage</code>, <code className="font-mono">estDaysRemaining</code>, <code className="font-mono">daysSinceLastMovement</code>, <code className="font-mono">daysSinceLastConsumption</code>, <code className="font-mono">daysDormant</code>, <code className="font-mono">forecastConfidence</code>). Confirmation applies for this browser session.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void confirmAndSendAi()}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
              >
                Confirm &amp; Send to AI
              </button>
              <button
                type="button"
                onClick={() => {
                  const q = pendingAiQuestion;
                  setPendingAiQuestion(null);
                  runDeterministicQuery(q);
                }}
                className="px-3 py-1.5 rounded-md text-xs font-medium border border-[#2D3648] bg-[#161B25] text-slate-200 hover:border-cyan-500/50"
              >
                Run Deterministic Query Instead
              </button>
              <button
                type="button"
                onClick={() => setPendingAiQuestion(null)}
                className="px-3 py-1.5 rounded-md text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {assistantError && (
          <div className="p-3.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-2">
            <div>{assistantError}</div>
            {question.trim() && (
              <button
                type="button"
                onClick={() => runDeterministicQuery(question)}
                className="text-cyan-400 hover:text-cyan-300 font-medium underline"
              >
                Run Deterministic Ledger Query (No AI) for "{question}"
              </button>
            )}
          </div>
        )}

        {assistantOutput && (
          <div className="p-4 rounded-md bg-[#0B0E13] border border-[#262E3D] space-y-2">
            <div className="text-[11px] font-mono text-cyan-400">
              {assistantOutput.mode === 'gemini'
                ? `AI Response (${assistantOutput.model}) · Grounded in Shop Ledger`
                : 'Deterministic Ledger Query Result · Non-AI Computation'}
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-200 leading-relaxed">
              {assistantOutput.text}
            </pre>
          </div>
        )}
      </div>

      {/* Deterministic Diagnostic Insights */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-display font-semibold text-slate-100">
            Detected Inventory Signals ({filteredInsights.length})
          </h2>

          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as IntelligenceCategory | 'ALL')}
            aria-label="Filter intelligence insights"
            className="bg-[#12161E] border border-[#222936] rounded-md px-3 py-2 text-xs text-slate-200"
          >
            {insightCategories.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Intelligence Categories' : c}
              </option>
            ))}
          </select>
        </div>

        {/* Visible Rule Thresholds & Detection Definitions */}
        <div className="bg-[#12161E] border border-[#222936] rounded-lg p-4 space-y-2 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Deterministic Detection Rules & Thresholds
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-1.5 text-[11px] text-slate-300 leading-relaxed">
            <div>
              <span className="font-semibold text-cyan-300">Excess Inventory:</span>{' '}
              On Hand &gt; Max Stock; shows days of cover at observed ADU, Reserved &amp; On Order. Reorder pause only when cover &gt; 90d or 0 ADU; cover &lt; 45d is informational; Preliminary shows unreliable.
            </div>
            <div>
              <span className="font-semibold text-amber-300">Slow-Moving &amp; Dormancy Tiers:</span>{' '}
              Stock on hand without repair consumption (or receipt/creation if never consumed): 90–104d = Slow-Moving; 105–179d = Long-Dormant Stock; ≥ 180d = Obsolescence Risk (extended-dormancy review prompt only, not a write-off determination).
            </div>
            <div>
              <span className="font-semibold text-amber-300">Unusual Consumption:</span>{' '}
              Emergence from zero = 0 units in prior 60d and ≥ 5 units in last 7d. Ratio surge = 7d rate ≥ 2.2× prior 60d rate with ≥ 6 units in prior 60d and ≥ 3 units in last 7d.
            </div>
          </div>
        </div>

        {filteredInsights.length === 0 ? (
          <div className="bg-[#12161E] border border-[#222936] rounded-lg p-10 text-center text-xs text-slate-400">
            No intelligence anomalies detected in this category.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredInsights.map((ins) => (
              <div
                key={ins.id}
                className="bg-[#12161E] border border-[#222936] rounded-lg p-4 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`inline-flex items-center gap-1.5 font-semibold ${severityStyle(ins.severity)}`}>
                      {ins.severity === 'critical' ? (
                        <AlertCircle className="w-3.5 h-3.5" />
                      ) : ins.severity === 'warning' ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <Info className="w-3.5 h-3.5" />
                      )}
                      {ins.category}
                    </span>
                    <span className="font-mono text-slate-300">{ins.metricValue}</span>
                  </div>

                  <div className="text-sm font-semibold text-slate-100">{ins.headline}</div>

                  <div className="space-y-2 text-xs">
                    <div>
                      <span className="text-[11px] font-medium text-slate-400 block">
                        What Was Detected
                      </span>
                      <p className="text-slate-200 leading-relaxed">{ins.whatDetected}</p>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-slate-400 block">
                        Why It Matters
                      </span>
                      <p className="text-slate-300 leading-relaxed">{ins.whyItMatters}</p>
                    </div>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[#1E2532] space-y-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">Supporting Inventory Data</span>
                    <span className="text-slate-300 font-mono">{ins.supportingData}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Potential Financial Impact</span>
                    <span className="text-amber-300/90 font-mono">{ins.financialImpact}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-cyan-400 pt-1">
                    <span>
                      <strong className="font-medium text-slate-400">Recommended Action: </strong>
                      {ins.recommendedAction}
                    </span>
                    {(ins.category === 'Out of Stock' || ins.category === 'Low Stock') && (
                      <button
                        type="button"
                        onClick={() => onNavigate('replenishment')}
                        className="shrink-0 inline-flex items-center gap-1 font-semibold hover:text-cyan-300"
                      >
                        Reorder
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
