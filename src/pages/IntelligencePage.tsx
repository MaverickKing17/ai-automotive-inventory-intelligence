import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowRight, Info, Send } from 'lucide-react';
import { useInventoryStore } from '../context/InventoryStore';
import { formatCad } from '../data/canadianConfig';
import {
  computeDashboardMetrics,
  computeForecasts,
  computeIntelligenceInsights,
  getAvailableQuantity,
  getQuantityOnOrder,
} from '../services/inventoryEngine';
import { IntelligenceCategory, NavSection } from '../types/inventory';

interface IntelligencePageProps {
  onNavigate: (nav: NavSection) => void;
}

const EXAMPLE_QUESTIONS = [
  'Which parts are running low?',
  'What products have not moved in 90 days?',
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
  const [aiConfirmedInSession, setAiConfirmedInSession] = useState(false);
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
    const forecasts = computeForecasts(visibleProducts, state.movements, state.purchaseOrders, 90);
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
            avgDailyUsage: f?.averageDailyUsage ?? 0,
            estDaysRemaining: f?.estimatedDaysRemaining ?? null,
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
    const forecasts = computeForecasts(visibleProducts, state.movements, state.purchaseOrders, 90);
    const active = visibleProducts.filter((p) => p.status !== 'Archived');
    const totalVal = active.reduce((s, p) => s + p.quantityOnHand * p.purchaseCostCad, 0);

    let facts = '';
    let estimates = '';

    if (q.includes('low') || q.includes('out') || q.includes('short')) {
      const low = active.filter((p) => getAvailableQuantity(p) <= p.reorderPoint);
      facts =
        low.length === 0
          ? 'No active SKUs are currently at or below their reorder point.'
          : low
              .map(
                (p) =>
                  `- ${p.sku} (${p.name}): On Hand ${p.quantityOnHand}, Available ${getAvailableQuantity(
                    p
                  )}, Reorder Point ${p.reorderPoint}, On Order ${getQuantityOnOrder(
                    p.id,
                    state.purchaseOrders
                  )}`
              )
              .join('\n');
      estimates =
        'Recommendation: Open the Replenishment module to review supplier lead-time quantities and draft purchase orders for human approval.';
    } else if (q.includes('90') || q.includes('moved') || q.includes('slow') || q.includes('dormant')) {
      const dormant = forecasts.filter(
        (f) => f.daysDormant !== null && f.daysDormant >= 90
      );
      facts =
        dormant.length === 0
          ? 'All active SKUs with stock on hand have recorded repair consumption (or initial receipt) within the past 90 days.'
          : dormant
              .map(
                (f) =>
                  `- ${f.sku} (${f.productName}): ${f.daysDormant} days without repair consumption (${
                    f.dormancyBasis === 'consumption'
                      ? 'since last consumption'
                      : f.dormancyBasis === 'receipt'
                      ? 'since receipt, never consumed'
                      : 'since creation, never consumed'
                  }), ${f.availableQuantity} available.`
              )
              .join('\n');
      estimates =
        'Recommendation: Review items dormant 90+ days without consumption for booked-vehicle demand, supplier RMA eligibility, or maxStockLevel reduction.';
    } else if (q.includes('highest') || q.includes('consumption') || q.includes('top')) {
      const top = [...forecasts]
        .sort((a, b) => b.totalConsumedInWindow - a.totalConsumedInWindow)
        .slice(0, 5);
      facts = top
        .map(
          (f) =>
            `- ${f.sku} (${f.productName}): ${f.totalConsumedInWindow} units consumed in 90d (${f.averageDailyUsage}/day, Confidence: ${f.confidence}).`
        )
        .join('\n');
      estimates =
        'Estimate: Based on recorded repair job consumption over the last 90 days; seasonal shifts may affect future run rates.';
    } else if (q.includes('14') || q.includes('run out')) {
      const soon = forecasts.filter(
        (f) => f.estimatedDaysRemaining !== null && f.estimatedDaysRemaining <= 14
      );
      facts =
        soon.length === 0
          ? 'No active SKUs with consumption history are projected to run out within 14 days.'
          : soon
              .map(
                (f) =>
                  `- ${f.sku} (${f.productName}): ${f.availableQuantity} available, ${f.averageDailyUsage}/day usage -> ~${f.estimatedDaysRemaining} days remaining (${f.confidence} confidence).`
              )
              .join('\n');
      estimates =
        'Note: Days remaining is a deterministic estimate based on 90-day historical usage and assumes constant demand.';
    } else if (q.includes('high') || q.includes('excess')) {
      const excess = active.filter((p) => p.maxStockLevel > 0 && p.quantityOnHand > p.maxStockLevel);
      facts =
        excess.length === 0
          ? 'No active SKUs currently exceed their configured maxStockLevel.'
          : excess
              .map(
                (p) =>
                  `- ${p.sku} (${p.name}): On Hand ${p.quantityOnHand} vs Max ${p.maxStockLevel} (${formatCad(
                    (p.quantityOnHand - p.maxStockLevel) * p.purchaseCostCad
                  )} excess cost).`
              )
              .join('\n');
      estimates = 'Recommendation: Pause replenishment on excess SKUs until stock normalizes.';
    } else {
      facts = `Active SKUs: ${active.length} · Total Inventory Valuation (at cost): ${formatCad(
        totalVal
      )} CAD · Low/Out-of-Stock Alerts: ${
        insights.filter((i) => i.category === 'Low Stock' || i.category === 'Out of Stock').length
      }.`;
      estimates =
        'Note: Executed via deterministic ledger query (no LLM inference). Ask about low stock, 90-day dormant parts, 14-day runway, excess stock, or top consumption.';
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
            placeholder="Ask about low-stock parts, 90-day dormant SKUs, 14-day stockout risk, or inventory value..."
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
          <strong className="text-slate-200">AI Payload Notice:</strong> Using <strong className="text-cyan-300">Ask AI Analyst</strong> transmits your shop name ({state.settings.shopName}), province ({state.settings.province}), summary metrics, and every active product in your visible catalogue ({activeCatalogueCount} SKU(s))—including quantities (on hand, reserved, available, on order), reorder/min/max thresholds, purchase costs (CAD), and stock values (CAD)—to the server-side Gemini AI service. First AI query per session requires explicit confirmation. <strong className="text-slate-200">Deterministic Ledger Query</strong> runs locally with zero external data transmission and requires no confirmation.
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
              Sending <span className="font-mono text-cyan-300">"{pendingAiQuestion}"</span> to the server-side Gemini AI service will transmit: shop name ({state.settings.shopName}), province ({state.settings.province}), summary metrics (total inventory value, active SKU count, total units, low/out-of-stock counts, slow-moving value), and every active product ({activeCatalogueCount} SKU(s)) with quantities, thresholds, unit purchase cost (CAD), and stock value (CAD).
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
              On Hand &gt; Max Stock; shows days of cover at 90d ADU, Reserved &amp; On Order. Reorder pause only when cover &gt; 90d or 0 ADU; cover &lt; 45d is informational.
            </div>
            <div>
              <span className="font-semibold text-amber-300">Slow-Moving &amp; Long-Dormant:</span>{' '}
              Stock on hand with ≥ 90d since last repair consumption (or receipt/creation if never consumed). 105–179d = Long-Dormant Stock; ≥ 180d triggers an extended-dormancy review prompt (not a write-off determination).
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
