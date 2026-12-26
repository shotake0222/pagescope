import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv, ClientRow, RiskRow, TargetRow } from '../env';
import { rateLimitHit, requireUser } from '../lib/auth';
import { checkSlot } from '../lib/domains';
import { fetchAndExtract, FetchError, normalizeSelector, validateSelector } from '../lib/extract';
import { mailEnabled } from '../lib/notify';
import { getPlan } from '../lib/plans';
import { comparePrices, describePriceChange, extractPrices, parsePrices, type PricePoint } from '../lib/prices';
import { applyIgnoreRules, invalidRules, parseKeywordHits, parseRuleLines, presentKeywords } from '../lib/rules';
import { formatJst, normalizeUrl, nowSec, randomHex } from '../lib/util';
import type { PricePointSeries } from '../views/charts';
import { TargetPage, type TargetHistory } from '../views/target';
import { normalizeRole, ownClientId } from './app';

export const targetRoutes = new Hono<AppEnv>();
targetRoutes.use('/targets/*', requireUser);
targetRoutes.use('/api/preview', requireUser);

async function ownTarget(c: Context<AppEnv>): Promise<TargetRow | null> {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return null;
  return c.env.DB.prepare('SELECT * FROM watch_targets WHERE id = ? AND user_id = ?').bind(id, c.get('user').id).first<TargetRow>();
}

/** 価格推移グラフ用の系列（履歴の時点ごとの最安値・最高値。0円は除く） */
export function buildPriceSeries(histories: Pick<TargetHistory, 'detected_at' | 'prices_after'>[], lastPrices: string | null): PricePointSeries[] {
  const asc = [...histories].sort((a, b) => a.detected_at - b.detected_at);
  const out: PricePointSeries[] = [];
  const push = (t: number, list: PricePoint[]) => {
    const vals = list.map((p) => p.value).filter((v) => v > 0);
    if (!vals.length) return;
    out.push({ t, min: Math.min(...vals), max: Math.max(...vals) });
  };
  for (const h of asc) if (h.prices_after) push(h.detected_at, parsePrices(h.prices_after));
  // 現在まで線を伸ばす
  const cur = parsePrices(lastPrices);
  if (out.length && cur.length) push(nowSec(), cur);
  return out;
}

/** 直近12週の週ごとの変更数（月曜始まり・JST） */
export function buildWeeks(times: number[], now = nowSec()): { label: string; count: number }[] {
  const JST = 9 * 3600;
  const day = Math.floor((now + JST) / 86400);
  const dow = (day + 3) % 7; // 0 = 月曜
  const thisMonday = (day - dow) * 86400 - JST;
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const start = thisMonday - (11 - i) * 7 * 86400;
    return { start, label: formatJst(start).slice(5, 10), count: 0 };
  });
  for (const t of times) {
    const idx = weeks.findIndex((w, i) => t >= w.start && (i === weeks.length - 1 || t < weeks[i + 1].start));
    if (idx >= 0) weeks[idx].count++;
  }
  return weeks.map(({ label, count }) => ({ label, count }));
}

targetRoutes.get('/targets/:id', async (c) => {
  const user = c.get('user');
  const t = await ownTarget(c);
  if (!t) return c.redirect('/dashboard');
  const [{ results: histories }, counts, { results: times }, { results: clients }, { results: risks }] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, target_id, ai_summary, ai_importance, ai_tags, screenshot_key, share_token, is_baseline, added_chars, removed_chars,
              detected_at, prices_before, prices_after, keyword_hits, notified_at
       FROM diff_histories WHERE target_id = ? ORDER BY detected_at DESC, id DESC LIMIT 100`,
    )
      .bind(t.id)
      .all<TargetHistory>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM diff_histories WHERE target_id = ? AND is_baseline = 0').bind(t.id).first<{ n: number }>(),
    c.env.DB.prepare('SELECT detected_at FROM diff_histories WHERE target_id = ? AND is_baseline = 0 AND detected_at >= ?')
      .bind(t.id, nowSec() - 13 * 7 * 86400)
      .all<{ detected_at: number }>(),
    c.env.DB.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY name').bind(user.id).all<ClientRow>(),
    c.env.DB.prepare("SELECT * FROM risk_findings WHERE target_id = ? AND status = 'open' ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, id DESC")
      .bind(t.id)
      .all<RiskRow>(),
  ]);
  const filtered = t.last_content ? applyIgnoreRules(t.last_content, t.ignore_rules) : '';
  c.header('Cache-Control', 'no-store');
  return c.html(
    <TargetPage
      email={(c.get('member') ?? user).email}
      plan={getPlan(user.plan_type)}
      contractUntil={user.contract_until}
      t={t}
      histories={histories}
      changeCount={counts?.n ?? 0}
      priceSeries={buildPriceSeries(histories, t.last_prices)}
      currentPrices={parsePrices(t.last_prices)}
      weeks={buildWeeks(times.map((r) => r.detected_at))}
      presentKeywords={filtered ? presentKeywords(filtered, t.keywords) : []}
      mailEnabled={mailEnabled(c.env)}
      notifyMode={user.notify_mode}
      clients={clients}
      risks={risks}
      appUrl={new URL(c.req.url).origin}
      flash={c.req.query('msg')}
    />,
  );
});

targetRoutes.post('/targets/:id', async (c) => {
  const t = await ownTarget(c);
  if (!t) return c.redirect('/dashboard');
  const body = await c.req.parseBody();
  const url = normalizeUrl(String(body.target_url ?? ''));
  const name = String(body.target_name ?? '').trim().slice(0, 120);
  const selector = normalizeSelector(String(body.selector ?? '').slice(0, 200));
  const rules = parseRuleLines(String(body.ignore_rules ?? ''));
  const keywords = String(body.keywords ?? '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 30)
    .join('\n');
  if (!url) return c.redirect(`/targets/${t.id}?msg=invalid_url`);
  if (!validateSelector(selector)) return c.redirect(`/targets/${t.id}?msg=invalid_selector`);
  if (invalidRules(rules).length) return c.redirect(`/targets/${t.id}?msg=invalid_rule`);

  if (url !== t.target_url) {
    const { results } = await c.env.DB.prepare('SELECT target_url FROM watch_targets WHERE user_id = ? AND id <> ?').bind(t.user_id, t.id).all<{ target_url: string }>();
    const slot = checkSlot(getPlan(c.get('user').plan_type), results.map((r) => r.target_url), url);
    if (slot !== 'ok') return c.redirect(`/targets/${t.id}?msg=${slot}`);
  }
  const clientId = await ownClientId(c.env, t.user_id, body.client_id);

  // URL・監視エリアが変わったら基準を取り直す（無関係な差分を「変更」として検知しないため）
  const rebaseline = url !== t.target_url || selector !== t.selector;
  await c.env.DB.prepare(
    `UPDATE watch_targets SET target_name = ?, target_url = ?, selector = ?, ignore_rules = ?, keywords = ?, notify = ?, client_id = ?, role = ?, risk_check = ?
       ${rebaseline ? ', last_hash = NULL, last_content = NULL, last_prices = NULL, last_error = NULL, profile = NULL, profiled_at = NULL' : ''}
     WHERE id = ?`,
  )
    .bind(name || new URL(url).hostname, url, selector, rules.join('\n'), keywords, body.notify ? 1 : 0, clientId, normalizeRole(body.role), body.risk_check ? 1 : 0, t.id)
    .run();
  return c.redirect(`/targets/${t.id}?msg=${rebaseline ? 'rebaseline' : 'saved'}`);
});

targetRoutes.post('/targets/:id/pause', async (c) => {
  const t = await ownTarget(c);
  if (!t) return c.redirect('/dashboard');
  await c.env.DB.prepare('UPDATE watch_targets SET paused = ? WHERE id = ?').bind(t.paused ? 0 : 1, t.id).run();
  return c.redirect(`/targets/${t.id}?msg=${t.paused ? 'resumed' : 'paused'}`);
});

targetRoutes.post('/targets/:id/share', async (c) => {
  const t = await ownTarget(c);
  if (!t) return c.redirect('/dashboard');
  const enable = String((await c.req.parseBody()).enable) === '1';
  await c.env.DB.prepare('UPDATE watch_targets SET public_token = ? WHERE id = ?').bind(enable ? randomHex(16) : null, t.id).run();
  return c.redirect(`/targets/${t.id}?msg=${enable ? 'share_on' : 'share_off'}`);
});

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`; // 表計算ソフトで数式として実行されないようにする
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

targetRoutes.get('/targets/:id/export.csv', async (c) => {
  const t = await ownTarget(c);
  if (!t) return c.redirect('/dashboard');
  const origin = new URL(c.req.url).origin;
  const { results } = await c.env.DB.prepare(
    `SELECT detected_at, is_baseline, ai_importance, ai_tags, added_chars, removed_chars, prices_before, prices_after, keyword_hits, ai_summary, share_token
     FROM diff_histories WHERE target_id = ? ORDER BY detected_at DESC`,
  )
    .bind(t.id)
    .all<TargetHistory>();
  const imp: Record<string, string> = { high: '高', medium: '中', low: '低', none: '軽微' };
  const rows = [
    ['検知日時', '種別', '重要度', '分類', '追加文字数', '削除文字数', '価格の変化', 'キーワード', 'AIサマリー', 'レポートURL'],
    ...results.map((h) => {
      const kw = parseKeywordHits(h.keyword_hits);
      return [
        formatJst(h.detected_at),
        h.is_baseline ? '基準データ' : '変更検知',
        h.is_baseline ? '' : (imp[h.ai_importance ?? ''] ?? ''),
        (() => {
          try {
            return (JSON.parse(h.ai_tags ?? '[]') as string[]).join(' / ');
          } catch {
            return '';
          }
        })(),
        h.is_baseline ? '' : h.added_chars,
        h.is_baseline ? '' : h.removed_chars,
        h.is_baseline ? '' : (describePriceChange(comparePrices(parsePrices(h.prices_before), parsePrices(h.prices_after))) ?? ''),
        kw ? [kw.appeared.length ? `出現: ${kw.appeared.join('・')}` : '', kw.disappeared.length ? `消滅: ${kw.disappeared.join('・')}` : ''].filter(Boolean).join(' / ') : '',
        h.is_baseline ? '' : (h.ai_summary ?? ''),
        `${origin}/share/${h.share_token}`,
      ];
    }),
  ];
  // Excel で文字化けしないよう BOM 付き UTF-8
  const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const fname = `pagescope_${t.id}_${formatJst(nowSec()).slice(0, 10).replace(/\//g, '')}.csv`;
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${fname}"`,
    'Cache-Control': 'no-store',
  });
});

// 抽出テスト（登録前・設定変更前に、監視される文字を確認する）
targetRoutes.post('/api/preview', async (c) => {
  const user = c.get('user');
  if (await rateLimitHit(c.env, `preview:${user.id}`, 30, 600)) {
    return c.json({ ok: false, error: '短時間に実行しすぎています。数分おいてから再度お試しください。' }, 429);
  }
  const body = (await c.req.json().catch(() => ({}))) as { url?: string; selector?: string; ignore_rules?: string };
  const url = normalizeUrl(String(body.url ?? ''));
  const selector = normalizeSelector(String(body.selector ?? '').slice(0, 200));
  if (!url) return c.json({ ok: false, error: 'URLを入力してください（http:// または https:// から始まるもの）。' });
  if (!validateSelector(selector)) return c.json({ ok: false, error: `セレクタ「${selector}」の形式が正しくありません。` });
  const rules = parseRuleLines(String(body.ignore_rules ?? ''));
  const bad = invalidRules(rules);
  if (bad.length) return c.json({ ok: false, error: `除外ルールの正規表現が正しくありません：${bad[0]}` });
  try {
    const r = await fetchAndExtract(url, selector);
    if (!r.matched) return c.json({ ok: false, error: `ページ内にセレクタ「${selector}」に一致する要素が見つかりませんでした。` });
    const text = applyIgnoreRules(r.text, rules.join('\n'));
    return c.json({
      ok: true,
      selector,
      length: text.length,
      lines: text ? text.split('\n').length : 0,
      excluded: r.text.split('\n').length - (text ? text.split('\n').length : 0),
      text: text.slice(0, 3000),
      truncated: text.length > 3000,
      prices: extractPrices(text).slice(0, 10),
      empty: !text,
    });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof FetchError ? e.message : `取得に失敗しました（${(e as Error).message}）` });
  }
});
