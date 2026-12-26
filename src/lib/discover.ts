/** 監視候補のページを探す。トップページのリンクのうち、料金・LP・キャンペーンなど訴求が載りやすいものを上位に並べる */
import { domainOf } from './domains';
import { fetchPage } from './extract';
import { truncate } from './util';

export interface DiscoveredPage {
  url: string;
  label: string;
  kind: string;
}

const KINDS: { kind: string; re: RegExp; score: number }[] = [
  { kind: '料金', re: /料金|価格|プラン|費用|price|pricing|plan|fee/i, score: 5 },
  { kind: 'キャンペーン', re: /キャンペーン|特典|セール|お試し|トライアル|初回|campaign|offer|sale|trial|special/i, score: 4 },
  { kind: 'LP', re: /\/lp\/?|\/lp\d|landing/i, score: 4 },
  { kind: '商品・サービス', re: /商品|製品|サービス|施術|治療|メニュー|product|service|menu|treatment|item/i, score: 3 },
  { kind: '実績・事例', re: /実績|事例|お客様の声|症例|case|voice|review/i, score: 2 },
  { kind: '特徴', re: /特徴|選ばれる|強み|feature|reason|about/i, score: 1 },
];

export async function discoverPages(url: string): Promise<DiscoveredPage[]> {
  const { html, finalUrl } = await fetchPage(url);
  const domain = domainOf(finalUrl);
  const found = new Map<string, { label: string; kind: string; score: number }>();
  let current: { href: string; text: string } | null = null;

  const finish = () => {
    if (!current) return;
    const { href, text } = current;
    current = null;
    let u: URL;
    try {
      u = new URL(href, finalUrl);
    } catch {
      return;
    }
    if (!/^https?:$/.test(u.protocol) || domainOf(u.href) !== domain) return;
    if (/\.(pdf|jpe?g|png|gif|zip|webp|svg|mp4)$/i.test(u.pathname)) return;
    u.hash = '';
    const label = text.replace(/\s+/g, ' ').trim();
    const hit = KINDS.find((k) => k.re.test(label) || k.re.test(u.pathname));
    if (!hit) return;
    const prev = found.get(u.href);
    if (!prev || prev.score < hit.score || (!prev.label && label)) found.set(u.href, { label: truncate(label || u.pathname, 40), kind: hit.kind, score: hit.score });
  };

  await new HTMLRewriter()
    .on('a[href]', {
      element(el) {
        finish();
        current = { href: el.getAttribute('href') ?? '', text: '' };
        try {
          el.onEndTag(finish);
        } catch {
          finish();
        }
      },
      text(t) {
        if (current) current.text += t.text;
      },
    })
    .transform(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    .arrayBuffer();
  finish();

  found.delete(finalUrl);
  const list = [...found.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, 11);
  return [{ url: finalUrl, label: '入力したページ', kind: '入力' }, ...list.map(([href, v]) => ({ url: href, label: v.label, kind: v.kind }))];
}
