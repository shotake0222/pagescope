/** 複数の画面で使う小さな部品 */
import type { Child, FC } from 'hono/jsx';
import { comparePrices, describePriceChange, parsePrices, priceDirection } from '../lib/prices';
import { parseKeywordHits } from '../lib/rules';
import { Icon } from './layout';

export const IMPORTANCE: Record<string, { label: string; cls: string }> = {
  high: { label: '重要度: 高', cls: 'border-red-900/50 bg-red-500/10 text-red-400' },
  medium: { label: '重要度: 中', cls: 'border-amber-900/50 bg-amber-500/10 text-amber-400' },
  low: { label: '重要度: 低', cls: 'border-slate-700 bg-slate-900 text-slate-400' },
  none: { label: '変更軽微', cls: 'border-slate-800 bg-slate-900 text-slate-500' },
};

export function parseTags(json: string | null): string[] {
  try {
    const v = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function parseList(json: string | null): string[] {
  return parseTags(json);
}

/** 画面右下の通知（dashboard.js が表示を制御） */
export const Toast: FC = () => (
  <div
    id="toast"
    class="fixed bottom-5 right-5 left-5 sm:left-auto translate-y-full opacity-0 transition-all duration-300 z-50 flex items-center gap-3 bg-slate-900 border border-slate-800 text-white px-5 py-3.5 rounded-xl shadow-2xl pointer-events-none sm:max-w-sm"
  >
    <div id="toast-icon" class="w-7 h-7 rounded-full flex items-center justify-center border shrink-0"></div>
    <div class="min-w-0">
      <p id="toast-title" class="text-xs font-bold text-slate-200"></p>
      <p id="toast-desc" class="text-[10px] text-slate-500 mt-0.5 break-words"></p>
    </div>
  </div>
);

export const Card: FC<{ title: string; icon: 'db' | 'clock' | 'bell' | 'cog' | 'link' | 'doc' | 'shield'; note?: string; children?: Child }> = (p) => (
  <section class="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-2xl min-w-0">
    <div class="flex items-center justify-between gap-3 mb-4">
      <h2 class="text-sm font-bold text-white flex items-center gap-2">
        <Icon name={p.icon} class="w-4 h-4 text-emerald-400" />
        {p.title}
      </h2>
      {p.note && <span class="text-[10px] text-slate-500 text-right">{p.note}</span>}
    </div>
    {p.children}
  </section>
);

export const PriceBadge: FC<{ before: string | null; after: string | null }> = ({ before, after }) => {
  const c = comparePrices(parsePrices(before), parsePrices(after));
  const text = describePriceChange(c);
  if (!text) return null;
  const dir = priceDirection(c);
  const cls = dir === 'up' ? 'text-rose-300 bg-rose-500/10 border-rose-500/20' : dir === 'down' ? 'text-sky-300 bg-sky-500/10 border-sky-500/20' : 'text-amber-300 bg-amber-500/10 border-amber-500/20';
  const label = dir === 'up' ? '値上げ' : dir === 'down' ? '値下げ' : '価格変更';
  return (
    <span class={`inline-flex items-baseline flex-wrap gap-x-1 text-[10px] font-bold border px-2 py-0.5 rounded max-w-full ${cls}`}>
      <span class="whitespace-nowrap">{label}：</span>
      <span class="font-mono font-medium">{text}</span>
    </span>
  );
};

export const KeywordBadge: FC<{ json: string | null }> = ({ json }) => {
  const k = parseKeywordHits(json);
  if (!k) return null;
  return (
    <span class="inline-flex items-baseline flex-wrap gap-x-1 text-[10px] font-bold border px-2 py-0.5 rounded max-w-full text-amber-300 bg-amber-500/10 border-amber-500/20">
      キーワード
      {k.appeared.length > 0 && <span class="font-medium">出現「{k.appeared.join('」「')}」</span>}
      {k.disappeared.length > 0 && <span class="font-medium">消滅「{k.disappeared.join('」「')}」</span>}
    </span>
  );
};


const ROLE: Record<string, { label: string; cls: string }> = {
  own: { label: '自社', cls: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300' },
  competitor: { label: '競合', cls: 'border-slate-600 bg-slate-800 text-slate-300' },
  partner: { label: '提携先', cls: 'border-sky-500/40 bg-sky-500/10 text-sky-300' },
};

export const RoleBadge: FC<{ role: string }> = ({ role }) => {
  const r = ROLE[role] ?? ROLE.competitor;
  return <span class={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${r.cls}`}>{r.label}</span>;
};
