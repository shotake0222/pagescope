/**
 * 価格トラッキング
 * 監視エリアのテキストから「9,800円」「¥10,500」「1.5万円」「月額 980円（税込）」などの金額を抽出し、
 * 値上げ・値下げ・新しい価格の追加を検知します。
 */

export interface PricePoint {
  value: number; // 円
  label: string; // 金額を含む行（前後の文脈）
}

export interface PriceChange {
  removed: number[];
  added: number[];
  /** 1対1で対応づけられた変化（例: 9800 → 10500） */
  pairs: { from: number; to: number }[];
}

const MAX_POINTS = 40;
const LABEL_LEN = 48;

// 全角数字・カンマを半角に
function toHalf(s: string): string {
  return s.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)).replace(/[，]/g, ',').replace(/[．]/g, '.');
}

const PATTERNS: { re: RegExp; scale: (m: RegExpExecArray) => number | null }[] = [
  // 1.5万円 / 12万円
  { re: /(\d{1,4}(?:\.\d{1,2})?)\s*万\s*円/g, scale: (m) => Math.round(parseFloat(m[1]) * 10000) },
  // ¥9,800 / ￥ 9800
  { re: /[¥￥]\s*(\d{1,3}(?:,\d{3})+|\d+)(?![\d,])/g, scale: (m) => parseInt(m[1].replace(/,/g, ''), 10) },
  // 9,800円 / 980 円（ただし「万円」は上で処理済み）
  { re: /(\d{1,3}(?:,\d{3})+|\d+)\s*円/g, scale: (m) => parseInt(m[1].replace(/,/g, ''), 10) },
];

export function extractPrices(text: string): PricePoint[] {
  const out: PricePoint[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split('\n')) {
    const line = toHalf(rawLine);
    const taken: [number, number][] = [];
    for (const { re, scale } of PATTERNS) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line))) {
        const start = m.index;
        const end = start + m[0].length;
        if (taken.some(([a, b]) => start < b && end > a)) continue; // 「1.5万円」の「5万円」などの二重取りを防ぐ
        // 「2026円」のような年号っぽい誤検知は円が付いていれば価格とみなす。極端な値だけ除外
        const v = scale(m);
        if (v === null || !Number.isFinite(v) || v < 0 || v > 100_000_000) continue;
        taken.push([start, end]);
        const label = rawLine.trim().slice(0, LABEL_LEN);
        const key = `${v}|${label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ value: v, label });
        if (out.length >= MAX_POINTS) return out;
      }
    }
  }
  return out;
}

/** 価格の集合がどう変わったか（多重集合の差分） */
export function comparePrices(before: PricePoint[], after: PricePoint[]): PriceChange | null {
  const count = (list: PricePoint[]) => {
    const m = new Map<number, number>();
    list.forEach((p) => m.set(p.value, (m.get(p.value) ?? 0) + 1));
    return m;
  };
  const b = count(before);
  const a = count(after);
  const removed: number[] = [];
  const added: number[] = [];
  for (const [v, n] of b) for (let i = 0; i < n - (a.get(v) ?? 0); i++) removed.push(v);
  for (const [v, n] of a) for (let i = 0; i < n - (b.get(v) ?? 0); i++) added.push(v);
  if (!removed.length && !added.length) return null;

  // 同じ文脈（ラベルの数字以外が一致）の価格同士を対応づける → 「9,800円 → 10,500円」
  const pairs: { from: number; to: number }[] = [];
  const shape = (s: string) => toHalf(s).replace(/[\d,.]+/g, '#');
  const remainingAdded = [...added];
  for (const r of removed) {
    const rLabel = before.find((p) => p.value === r)?.label ?? '';
    const idx = remainingAdded.findIndex((x) => shape(after.find((p) => p.value === x)?.label ?? '') === shape(rLabel));
    if (idx >= 0) {
      pairs.push({ from: r, to: remainingAdded[idx] });
      remainingAdded.splice(idx, 1);
    }
  }
  // 1件ずつの入れ替わりなら文脈が違っても対応づける
  if (!pairs.length && removed.length === 1 && added.length === 1) pairs.push({ from: removed[0], to: added[0] });
  return { removed, added, pairs };
}

export function formatYen(v: number): string {
  return `${v.toLocaleString('ja-JP')}円`;
}

/** タイムライン等に出す一行要約: 「9,800円 → 10,500円（+700円）」 */
export function describePriceChange(c: PriceChange | null): string | null {
  if (!c) return null;
  if (c.pairs.length) {
    return c.pairs
      .slice(0, 3)
      .map(({ from, to }) => {
        const d = to - from;
        return `${formatYen(from)} → ${formatYen(to)}（${d >= 0 ? '+' : '−'}${formatYen(Math.abs(d))}）`;
      })
      .join(' / ');
  }
  const parts: string[] = [];
  if (c.added.length) parts.push(`追加: ${c.added.slice(0, 3).map(formatYen).join('・')}`);
  if (c.removed.length) parts.push(`削除: ${c.removed.slice(0, 3).map(formatYen).join('・')}`);
  return parts.join(' / ');
}

export function parsePrices(json: string | null | undefined): PricePoint[] {
  try {
    const v = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? v.filter((p) => p && typeof p.value === 'number').map((p) => ({ value: p.value, label: String(p.label ?? '') })) : [];
  } catch {
    return [];
  }
}

/** 値上げ／値下げの方向（ペアの合計で判定） */
export function priceDirection(c: PriceChange | null): 'up' | 'down' | 'mixed' | null {
  if (!c || !c.pairs.length) return null;
  const ups = c.pairs.filter((p) => p.to > p.from).length;
  const downs = c.pairs.filter((p) => p.to < p.from).length;
  if (ups && !downs) return 'up';
  if (downs && !ups) return 'down';
  return 'mixed';
}
