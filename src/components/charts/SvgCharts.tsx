import React from 'react';
import { formatCad } from '../../data/canadianConfig';

interface TrendBarPoint {
  date: string;
  consumedValueCad: number;
  purchasedValueCad: number;
}

export const ConsumptionPurchaseChart: React.FC<{ data: TrendBarPoint[] }> = ({ data }) => {
  const maxVal = Math.max(
    100,
    ...data.flatMap((d) => [d.consumedValueCad, d.purchasedValueCad])
  );

  const width = 560;
  const height = 210;
  const padLeft = 52;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const groupW = plotW / Math.max(1, data.length);
  const barW = Math.min(20, groupW * 0.3);

  const yTicks = [0, 0.5, 1].map((ratio) => ({
    y: padTop + plotH - ratio * plotH,
    label: `$${Math.round((maxVal * ratio) / 100) * 100}`,
  }));

  return (
    <div className="w-full">
      <div className="flex items-center justify-end gap-5 text-xs text-slate-400 mb-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400 inline-block" />
          Consumed (Repair Jobs)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
          Purchased (Received)
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 overflow-visible"
        role="img"
        aria-label="Consumption vs Purchasing CAD value chart"
      >
        {yTicks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={t.y}
              y2={t.y}
              stroke="#242B38"
              strokeDasharray="3 3"
            />
            <text
              x={padLeft - 8}
              y={t.y + 4}
              textAnchor="end"
              className="fill-slate-500 text-[10px] font-mono"
            >
              {t.label}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const cx = padLeft + i * groupW + groupW / 2;
          const hConsumed = (d.consumedValueCad / maxVal) * plotH;
          const hPurchased = (d.purchasedValueCad / maxVal) * plotH;
          return (
            <g key={d.date}>
              <rect
                x={cx - barW - 2}
                y={padTop + plotH - hConsumed}
                width={barW}
                height={Math.max(2, hConsumed)}
                rx={2}
                className="fill-cyan-400/90"
              >
                <title>{`${d.date} Consumed: ${formatCad(d.consumedValueCad)}`}</title>
              </rect>
              <rect
                x={cx + 2}
                y={padTop + plotH - hPurchased}
                width={barW}
                height={Math.max(2, hPurchased)}
                rx={2}
                className="fill-amber-400/90"
              >
                <title>{`${d.date} Purchased: ${formatCad(d.purchasedValueCad)}`}</title>
              </rect>
              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {d.date}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const CategoryValuationChart: React.FC<{
  items: { category: string; valueCad: number; units: number }[];
}> = ({ items }) => {
  const top = items.slice(0, 7);
  const maxVal = Math.max(100, ...top.map((i) => i.valueCad));

  if (top.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500">
        No category valuation data in the selected filter.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {top.map((item) => {
        const pct = Math.max(3, Math.round((item.valueCad / maxVal) * 100));
        return (
          <div key={item.category} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-200 font-medium truncate">{item.category}</span>
              <span className="font-mono tabular-nums text-slate-300">
                {formatCad(item.valueCad)}{' '}
                <span className="text-slate-500">· {item.units} u</span>
              </span>
            </div>
            <div className="h-2 w-full rounded-sm bg-[#1A202B] overflow-hidden">
              <div
                className="h-full bg-cyan-500/85 rounded-sm transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
