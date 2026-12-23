/**
 * サーバー側で描画する SVG チャート（JS 不要・印刷可）
 *  - PriceChart: 価格推移（最安値・最高値のステップライン）
 *  - WeeklyBars: 週ごとの変更検知数
 * 色はダーク背景（slate-900）でコントラスト・色覚多様性の検証済み:
 *   最安値 #10b981 / 最高値 #818cf8
 */
import type { FC } from 'hono/jsx';
import { formatYen } from '../lib/prices';
import { formatJst } from '../lib/util';

const C_MIN = '#10b981';
const C_MAX = '#818cf8';
const GRID = '#1e293b';
const AXIS_TEXT = '#64748b';

export interface PricePointSeries {
  t: number;
  min: number;
  max: number;
}

function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (lo === hi) {
    const pad = Math.max(1, Math.round(lo * 0.1));
    lo -= pad;
    hi += pad;
  }
  const span = hi - lo;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  // 最後の目盛りが必ず最大値以上になるまで伸ばす（線が上にはみ出さないように）
  for (let v = start; ; v += step) {
    ticks.push(Math.round(v));
    if (v >= hi || ticks.length > 20) break;
  }
  return ticks;
}

function shortYen(v: number): string {
  if (v >= 100_000) return `${(v / 10_000).toLocaleString('ja-JP', { maximumFractionDigits: 1 })}万`;
  return v.toLocaleString('ja-JP');
}

export const PriceChart: FC<{ points: PricePointSeries[] }> = ({ points }) => {
  if (points.length === 0) {
    return <p class="text-xs text-slate-500 py-10 text-center">監視エリアから価格（「○○円」「¥○○」）が見つかっていません。</p>;
  }
  const W = 640;
  const H = 220;
  const L = 56;
  const R = 88;
  const T = 16;
  const B = 28;
  const pw = W - L - R;
  const ph = H - T - B;
  const showMax = points.some((p) => p.max !== p.min);
  const vals = points.flatMap((p) => (showMax ? [p.min, p.max] : [p.min]));
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const x = (t: number) => (t1 === t0 ? L + pw / 2 : L + ((t - t0) / (t1 - t0)) * pw);
  const y = (v: number) => T + ph - ((v - lo) / (hi - lo || 1)) * ph;
  const step = (key: 'min' | 'max') =>
    points
      .map((p, i) => {
        const px = x(p.t);
        const py = y(p[key]);
        if (i === 0) return `M${px},${py}`;
        return `H${px} V${py}`;
      })
      .join(' ');
  const last = points[points.length - 1];
  const xLabels = t1 === t0 ? [t0] : [t0, t0 + (t1 - t0) / 2, t1];

  // 終点ラベルが重ならないようにずらす
  let yMinLabel = y(last.min);
  let yMaxLabel = y(last.max);
  if (showMax && Math.abs(yMinLabel - yMaxLabel) < 14) {
    yMaxLabel = Math.min(yMaxLabel, yMinLabel) - 7;
    yMinLabel = yMaxLabel + 14;
  }

  return (
    <figure>
      <div class="flex items-center gap-4 text-[11px] text-slate-400 mb-2" aria-hidden="true">
        <span class="inline-flex items-center gap-1.5">
          <span class="w-3 h-0.5 rounded" style={`background:${C_MIN}`}></span>
          {showMax ? '最安値' : '価格'}
        </span>
        {showMax && (
          <span class="inline-flex items-center gap-1.5">
            <span class="w-3 h-0.5 rounded" style={`background:${C_MAX}`}></span>
            最高値
          </span>
        )}
      </div>
      <div class="overflow-x-auto -mx-1 px-1">
      <svg viewBox={`0 0 ${W} ${H}`} class="w-full min-w-[520px] h-auto" role="img" aria-label="価格推移グラフ">
        {ticks.map((v) => (
          <g>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={GRID} stroke-width="1" />
            <text x={L - 8} y={y(v) + 4} text-anchor="end" font-size="10" fill={AXIS_TEXT}>
              {shortYen(v)}
            </text>
          </g>
        ))}
        {xLabels.map((t, i) => (
          <text x={x(t)} y={H - 8} text-anchor={i === 0 && xLabels.length > 1 ? 'start' : i === xLabels.length - 1 && xLabels.length > 1 ? 'end' : 'middle'} font-size="10" fill={AXIS_TEXT}>
            {formatJst(t, true).slice(0, 5)}
          </text>
        ))}
        {showMax && <path d={step('max')} fill="none" stroke={C_MAX} stroke-width="2" stroke-linejoin="round" />}
        <path d={step('min')} fill="none" stroke={C_MIN} stroke-width="2" stroke-linejoin="round" />
        {points.map((p) => (
          <g>
            {showMax && p.max !== p.min && (
              <circle cx={x(p.t)} cy={y(p.max)} r="4" fill={C_MAX} stroke="#0f172a" stroke-width="2">
                <title>{`${formatJst(p.t)} 最高値 ${formatYen(p.max)}`}</title>
              </circle>
            )}
            <circle cx={x(p.t)} cy={y(p.min)} r="4" fill={C_MIN} stroke="#0f172a" stroke-width="2">
              <title>{`${formatJst(p.t)} ${showMax ? '最安値' : '価格'} ${formatYen(p.min)}`}</title>
            </circle>
            {/* 当たり判定を広げる透明な円 */}
            <circle cx={x(p.t)} cy={y(p.min)} r="12" fill="transparent">
              <title>{`${formatJst(p.t)} ${showMax ? `最安値 ${formatYen(p.min)} / 最高値 ${formatYen(p.max)}` : formatYen(p.min)}`}</title>
            </circle>
          </g>
        ))}
        <text x={W - R + 8} y={yMinLabel + 4} font-size="11" fill="#cbd5e1" font-weight="700">
          {formatYen(last.min)}
        </text>
        {showMax && (
          <text x={W - R + 8} y={yMaxLabel + 4} font-size="11" fill="#cbd5e1" font-weight="700">
            {formatYen(last.max)}
          </text>
        )}
      </svg>
      </div>
      <details class="mt-2">
        <summary class="text-[11px] text-slate-500 cursor-pointer hover:text-slate-300">表で見る</summary>
        <table class="mt-2 w-full text-[11px] text-slate-300">
          <thead class="text-slate-500">
            <tr>
              <th class="text-left font-medium py-1">日時</th>
              <th class="text-right font-medium py-1">{showMax ? '最安値' : '価格'}</th>
              {showMax && <th class="text-right font-medium py-1">最高値</th>}
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800">
            {[...points].reverse().map((p) => (
              <tr>
                <td class="py-1 font-mono">{formatJst(p.t)}</td>
                <td class="py-1 text-right font-mono">{formatYen(p.min)}</td>
                {showMax && <td class="py-1 text-right font-mono">{formatYen(p.max)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
};

export const WeeklyBars: FC<{ weeks: { label: string; count: number }[] }> = ({ weeks }) => {
  const W = 640;
  const H = 140;
  const L = 28;
  const T = 12;
  const B = 24;
  const ph = H - T - B;
  const max = Math.max(1, ...weeks.map((w) => w.count));
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : niceTicks(0, max, 3);
  const top = ticks[ticks.length - 1] || 1;
  const slot = (W - L) / weeks.length;
  const bw = Math.min(28, slot - 6);
  const y = (v: number) => T + ph - (v / top) * ph;
  return (
    <div class="overflow-x-auto -mx-1 px-1">
    <svg viewBox={`0 0 ${W} ${H}`} class="w-full min-w-[480px] h-auto" role="img" aria-label="週ごとの変更検知数">
      {ticks.map((v) => (
        <g>
          <line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke={GRID} stroke-width="1" />
          <text x={L - 6} y={y(v) + 4} text-anchor="end" font-size="10" fill={AXIS_TEXT}>
            {v}
          </text>
        </g>
      ))}
      {weeks.map((w, i) => {
        const cx = L + slot * i + slot / 2;
        const h = Math.max(0, y(0) - y(w.count));
        return (
          <g>
            {w.count > 0 && (
              <path
                d={`M${cx - bw / 2},${y(0)} V${y(0) - h + Math.min(4, h)} Q${cx - bw / 2},${y(0) - h} ${cx - bw / 2 + 4},${y(0) - h} H${cx + bw / 2 - 4} Q${cx + bw / 2},${y(0) - h} ${cx + bw / 2},${y(0) - h + Math.min(4, h)} V${y(0)} Z`}
                fill={C_MIN}
              />
            )}
            <rect x={cx - slot / 2} y={T} width={slot} height={ph} fill="transparent">
              <title>{`${w.label}週: 変更 ${w.count} 件`}</title>
            </rect>
            {(i % 2 === weeks.length % 2 || weeks.length <= 6) && (
              <text x={cx} y={H - 6} text-anchor="middle" font-size="10" fill={AXIS_TEXT}>
                {w.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
    </div>
  );
};
