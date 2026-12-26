/** 契約の「ドメイン数」を数えるための処理。lp.brand.co.jp と www.brand.co.jp は同じ1ドメインとして数える */
import { PAGES_PER_DOMAIN, type Plan } from './plans';

// 「第2レベル＋国」で1つの区切りになるもの
const TWO_LEVEL = new Set([
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'gr.jp', 'ed.jp', 'lg.jp', 'ad.jp',
  'co.uk', 'org.uk', 'com.au', 'co.kr', 'com.cn', 'com.tw', 'com.hk', 'com.sg', 'co.th', 'com.br',
]);
// 1つのドメインを多くの会社が共有するサービス（サブドメインごとに別ドメインとして数える）
const SHARED = new Set([
  'myshopify.com', 'wixsite.com', 'studio.site', 'jimdofree.com', 'jimdosite.com', 'webflow.io', 'vercel.app', 'netlify.app',
  'pages.dev', 'workers.dev', 'github.io', 'thebase.in', 'base.shop', 'base.ec', 'stores.jp', 'hatenablog.com', 'hatenablog.jp',
  'fc2.com', 'ameblo.jp', 'wordpress.com', 'blogspot.com', 'strikingly.com', 'peraichi.com', 'xsrv.jp', 'sakura.ne.jp',
]);

export function domainOf(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return url;
  }
  if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.')) return host;
  const p = host.split('.');
  const last2 = p.slice(-2).join('.');
  const last3 = p.slice(-3).join('.');
  if (SHARED.has(last3)) return p.slice(-4).join('.');
  if (SHARED.has(last2)) return last3;
  return TWO_LEVEL.has(last2) ? last3 : last2;
}

export type SlotResult = 'ok' | 'domain_limit' | 'page_limit';

/** 登録済みURLに1件足せるかを判定する */
export function checkSlot(plan: Plan, existing: string[], url: string): SlotResult {
  const d = domainOf(url);
  const counts = new Map<string, number>();
  existing.forEach((u) => counts.set(domainOf(u), (counts.get(domainOf(u)) ?? 0) + 1));
  const n = counts.get(d) ?? 0;
  if (n >= PAGES_PER_DOMAIN) return 'page_limit';
  if (n === 0 && counts.size >= plan.maxDomains) return 'domain_limit';
  return 'ok';
}

export function countDomains(urls: string[]): number {
  return new Set(urls.map(domainOf)).size;
}
