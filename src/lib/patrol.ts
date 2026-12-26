/**
 * パトロールエンジン（旧 patrol.php / cron_crawler.php / scope.php?mode=patrol を統合）
 *
 * 1回のチェックの流れ:
 *   取得 → 監視エリア抽出 → 除外ルール適用 → 前回と比較
 *   → 変化あり: 価格・キーワードの変化を検出 → AI 分析＋スクリーンショット → 履歴保存 → メール通知
 */
import type { Env, TargetRow, UserRow } from '../env';
import { computeDiff, isTrivialChange } from './diff';
import { fetchAndExtract, FetchError, normalizeSelector } from './extract';
import { analyzePage, generateInsight } from './gemini';
import { mailEnabled, mailHtml, recipientsOf, sendMail } from './notify';
import { PATROL_INTERVAL_SEC } from './plans';
import { comparePrices, describePriceChange, extractPrices, parsePrices, type PriceChange } from './prices';
import { checkByRules, mergeFindings, normalizeIndustry, SEVERITY_LABEL, showQuote, syncFindings, type Finding } from './risks';
import { applyIgnoreRules, findKeywordHits, type KeywordHits } from './rules';
import { captureScreenshot } from './screenshot';
import { formatJst, nowSec, randomHex, sha256Hex } from './util';

export type PatrolStatus = 'baseline' | 'changed' | 'unchanged' | 'error' | 'skipped';

export interface PatrolResult {
  targetId: number;
  name: string;
  status: PatrolStatus;
  message: string;
  shareToken?: string;
}

export type TargetWithOwner = TargetRow &
  Pick<UserRow, 'plan_type' | 'email' | 'notify_mode' | 'notify_emails'> & { owner_company: string; client_name: string | null; client_industry: string | null };

const BASELINE_MESSAGE = '初回データを保存しました。';
const MAX_TEXT_CHARS = 200_000;

const TARGET_SELECT = `SELECT t.*, u.plan_type, u.email, u.notify_mode, u.notify_emails, u.company_name AS owner_company,
    c.name AS client_name, c.industry AS client_industry
  FROM watch_targets t JOIN users u ON u.id = t.user_id LEFT JOIN clients c ON c.id = t.client_id`;

async function loadTarget(env: Env, id: number): Promise<TargetWithOwner | null> {
  return env.DB.prepare(`${TARGET_SELECT} WHERE t.id = ?`).bind(id).first<TargetWithOwner>();
}

/** 表示チェックに使う役割。ページの一部だけを監視している場合、冒頭の広告表記の有無は判定できないので対象外にする */
export function riskRole(t: Pick<TargetRow, 'role' | 'selector'>): string {
  return t.role === 'partner' && normalizeSelector(t.selector) !== 'body' ? 'partner_area' : t.role;
}

/**
 * 訴求カルテと表示リスクを更新する。AI が失敗しても辞書によるチェックは必ず行う。
 * @returns 新しく見つかった指摘
 */
export async function refreshAnalysis(env: Env, t: TargetWithOwner, text: string, token: string | null): Promise<{ fresh: Finding[]; aiOk: boolean }> {
  const industry = normalizeIndustry(t.client_industry);
  const now = nowSec();
  const ai = await analyzePage(env, { name: t.target_name, text, industry, riskCheck: !!t.risk_check });
  if (ai) {
    await env.DB.prepare('UPDATE watch_targets SET profile = ?, profiled_at = ? WHERE id = ?').bind(JSON.stringify(ai.profile), now, t.id).run();
  }
  let fresh: Finding[] = [];
  if (t.risk_check) {
    const role = riskRole(t);
    const findings = mergeFindings(text, checkByRules(text, { industry, role }), ai?.risks ?? []);
    fresh = await syncFindings(env, { id: t.id, role }, text, findings, now, token);
  }
  return { fresh, aiOk: !!ai };
}

/** 手動の「再分析」。最後に取得したテキストを使う */
export async function reanalyzeTarget(env: Env, userId: number, targetId: number): Promise<{ ok: boolean; message: string }> {
  const t = await loadTarget(env, targetId);
  if (!t || t.user_id !== userId) return { ok: false, message: '監視対象が見つかりません。' };
  if (!t.last_content) return { ok: false, message: '先に「今すぐチェック」で初回データを保存してください。' };
  const r = await refreshAnalysis(env, t, applyIgnoreRules(t.last_content, t.ignore_rules), null);
  return { ok: r.aiOk, message: r.aiOk ? '分析を更新しました。' : 'AIによる分析に失敗しました（表示チェックの辞書判定は更新済みです）。時間をおいて再度お試しください。' };
}

/**
 * 1件パトロールする。
 * 同じ対象を自動・手動パトロールが同時に処理しないよう、last_checked_at を条件付き UPDATE で確保してから実行します。
 */
export async function patrolTarget(env: Env, t: TargetWithOwner, appUrl?: string): Promise<PatrolResult> {
  const base = { targetId: t.id, name: t.target_name || t.target_url };
  const now = nowSec();
  const claim = await env.DB.prepare(
    'UPDATE watch_targets SET last_checked_at = ?, check_count = check_count + 1 WHERE id = ? AND last_checked_at IS ?',
  )
    .bind(now, t.id, t.last_checked_at)
    .run();
  if (!claim.meta.changes) return { ...base, status: 'skipped', message: '別のパトロールが処理中です。' };

  const selector = normalizeSelector(t.selector);

  // 1. 取得 & 抽出
  let raw: string;
  try {
    const r = await fetchAndExtract(t.target_url, selector);
    if (!r.matched) throw new FetchError(`セレクタ「${selector}」に一致する要素が見つかりませんでした（ページの構成が変わった可能性があります）`);
    if (!r.text) throw new FetchError('監視エリアにテキストがありませんでした（JavaScriptで描画されるページの可能性があります）');
    // D1 の 1 値あたりの上限（2MB）に余裕を持たせて切り詰める
    raw = r.text.length > MAX_TEXT_CHARS ? r.text.slice(0, MAX_TEXT_CHARS) : r.text;
  } catch (e) {
    const msg = e instanceof FetchError ? e.message : `取得エラー: ${(e as Error).message}`;
    await env.DB.prepare('UPDATE watch_targets SET last_error = ? WHERE id = ?').bind(msg, t.id).run();
    return { ...base, status: 'error', message: msg };
  }

  // 2. 除外ルールを適用したテキストで比較する（前回分にも同じルールを当てるので、ルール変更直後も誤検知しない）
  const text = applyIgnoreRules(raw, t.ignore_rules);
  const hash = await sha256Hex(text);
  const prices = extractPrices(text);

  // 3. 初回（または旧 PHP 版から移行した直後）
  const isLegacyHash = !!t.last_hash && t.last_hash.length === 32; // 旧版の md5
  if (!t.last_hash || !t.last_content) {
    const token = randomHex(16);
    const shot = await captureScreenshot(env, t.target_url, token);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO diff_histories (target_id, old_content, new_content, ai_summary, screenshot_key, share_token, is_baseline, prices_after, detected_at)
         VALUES (?, '', ?, ?, ?, ?, 1, ?, ?)`,
      ).bind(t.id, text, BASELINE_MESSAGE, shot, token, JSON.stringify(prices), now),
      env.DB.prepare(
        'UPDATE watch_targets SET last_content = ?, last_hash = ?, last_prices = ?, last_changed_at = ?, last_error = NULL WHERE id = ?',
      ).bind(raw, hash, JSON.stringify(prices), now, t.id),
    ]);
    await refreshAnalysis(env, t, text, token);
    return { ...base, status: 'baseline', message: '初回データを保存しました。', shareToken: token };
  }

  const before = applyIgnoreRules(t.last_content, t.ignore_rules);

  // 4. 変更なし
  if (before === text) {
    // 無料プランは1回の起動で使えるDBクエリが限られるため、必要なときだけ書き込む
    if (t.last_error) await env.DB.prepare('UPDATE watch_targets SET last_error = NULL WHERE id = ?').bind(t.id).run();
    return { ...base, status: 'unchanged', message: '変更はありませんでした。' };
  }

  // 5. 空白・記号だけの変化、または旧版ハッシュからの切り替え → 静かに基準を更新
  if (isLegacyHash || isTrivialChange(before, text)) {
    await env.DB.prepare('UPDATE watch_targets SET last_content = ?, last_hash = ?, last_prices = ?, last_error = NULL WHERE id = ?')
      .bind(raw, hash, JSON.stringify(prices), t.id)
      .run();
    return { ...base, status: 'unchanged', message: '意味のある変更はありませんでした。' };
  }

  // 6. 差分あり → 価格・キーワードを検出し、AI 分析とスクリーンショットを並行実行
  const diff = computeDiff(before, text);
  const pricesBefore = parsePrices(t.last_prices).length ? parsePrices(t.last_prices) : extractPrices(before);
  const priceChange = comparePrices(pricesBefore, prices);
  const keywordHits = findKeywordHits(before, text, t.keywords);
  const priceNote = describePriceChange(priceChange);
  const keywordNote = describeKeywordHits(keywordHits);
  const token = randomHex(16);

  const [insight, shot] = await Promise.all([
    generateInsight(env, { targetName: t.target_name, url: t.target_url, diffExcerpt: diff.excerpt, before, after: text, priceChange: priceNote, keywordNote }),
    captureScreenshot(env, t.target_url, token),
  ]);
  // 価格変化・キーワード出現は AI の判定にかかわらず重要扱い
  if ((priceChange?.pairs.length || keywordHits) && (insight.importance === 'none' || insight.importance === 'low')) {
    insight.importance = 'high';
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO diff_histories
         (target_id, old_content, new_content, ai_summary, ai_importance, ai_tags, screenshot_key, share_token, is_baseline,
          added_chars, removed_chars, prices_before, prices_after, keyword_hits, detected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      t.id,
      before,
      text,
      insight.summary,
      insight.importance,
      JSON.stringify(insight.tags),
      shot,
      token,
      diff.added,
      diff.removed,
      JSON.stringify(pricesBefore),
      JSON.stringify(prices),
      keywordHits ? JSON.stringify(keywordHits) : null,
      now,
    ),
    env.DB.prepare(
      'UPDATE watch_targets SET last_content = ?, last_hash = ?, last_prices = ?, last_changed_at = ?, last_error = NULL WHERE id = ?',
    ).bind(raw, hash, JSON.stringify(prices), now, t.id),
  ]);

  // 7. 訴求カルテと表示リスクを更新（軽微な変更でも、表示チェック対象なら必ず確認する）
  const { fresh } = insight.importance !== 'none' || t.risk_check ? await refreshAnalysis(env, t, text, token) : { fresh: [] as Finding[] };

  // 8. メール通知
  await notifyChange(env, t, { risks: fresh, token, importance: insight.importance, summary: insight.summary, tags: insight.tags, priceChange, keywordHits, detectedAt: now }, appUrl);

  return { ...base, status: 'changed', message: '差分を検知し、レポートを作成しました。', shareToken: token };
}

function describeKeywordHits(h: KeywordHits | null): string | null {
  if (!h) return null;
  const parts: string[] = [];
  if (h.appeared.length) parts.push(`出現: ${h.appeared.join('・')}`);
  if (h.disappeared.length) parts.push(`消滅: ${h.disappeared.join('・')}`);
  return parts.join(' / ');
}

/** 通知するかどうか（全件 / 重要のみ / オフ） */
export function shouldNotify(mode: string, importance: string, priceChange: PriceChange | null, keywordHits: KeywordHits | null): boolean {
  if (mode === 'off') return false;
  if (mode === 'all') return true;
  return importance === 'high' || importance === 'medium' || !!priceChange || !!keywordHits;
}

async function notifyChange(
  env: Env,
  t: TargetWithOwner,
  c: { risks: Finding[]; token: string; importance: string; summary: string; tags: string[]; priceChange: PriceChange | null; keywordHits: KeywordHits | null; detectedAt: number },
  appUrl?: string,
) {
  if (!mailEnabled(env) || !t.notify) return;
  const mode = t.notify_mode || 'important';
  const riskAlert = mode !== 'off' && c.risks.some((r) => r.severity !== 'low');
  if (!riskAlert && !shouldNotify(mode, c.importance, c.priceChange, c.keywordHits)) return;
  const origin = (appUrl || env.APP_URL).replace(/\/$/, '');
  const url = `${origin}/share/${c.token}`;
  const priceNote = describePriceChange(c.priceChange);
  const kwNote = describeKeywordHits(c.keywordHits);
  const flag = riskAlert ? '【表示の確認】' : c.keywordHits ? '【キーワード検知】' : priceNote ? '【価格変更】' : c.importance === 'high' ? '【重要】' : '';
  const subject = `${flag}${t.target_name} のLPに変更がありました - PageScope`;
  const rows: [string, string][] = [
    ['監視対象', t.target_name],
    ['URL', t.target_url],
    ['検知日時', formatJst(c.detectedAt)],
    ['重要度', { high: '高', medium: '中', low: '低', none: '軽微' }[c.importance] ?? c.importance],
  ];
  if (priceNote) rows.push(['価格の変化', priceNote]);
  if (kwNote) rows.push(['キーワード', kwNote]);
  if (c.tags.length) rows.push(['分類', c.tags.join('・')]);
  if (t.client_name) rows.unshift(['クライアント', t.client_name]);
  c.risks.slice(0, 5).forEach((r) => rows.push([`表示（${SEVERITY_LABEL[r.severity]}）`, `${r.category}：${showQuote(r.quote).slice(0, 90)}`]));
  const footer = 'このメールは PageScope の変更検知通知です。通知の設定はダッシュボードの「アカウント設定」から変更できます。';
  const text = `${t.target_name} のLPで変更を検知しました。\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n■ AIサマリー\n${c.summary}\n\n詳細レポート（ログイン不要で共有できます）:\n${url}\n\n--\n${footer}`;
  const html = mailHtml({ title: `${t.target_name} のLPに変更がありました`, rows, body: c.summary, ctaLabel: '差分レポートを開く', ctaUrl: url, footer });
  const ok = await sendMail(env, recipientsOf(t), subject, text, html);
  if (ok) await env.DB.prepare('UPDATE diff_histories SET notified_at = ? WHERE share_token = ?').bind(nowSec(), c.token).run();
}

/** ダッシュボードの「即時パトロール」から 1 件実行（所有者チェック付き） */
export async function patrolOwnTarget(env: Env, userId: number, targetId: number, cooldownSec: number, appUrl?: string): Promise<PatrolResult> {
  const t = await loadTarget(env, targetId);
  if (!t || t.user_id !== userId) return { targetId, name: '', status: 'error', message: '監視対象が見つかりません。' };
  if (t.last_checked_at && nowSec() - t.last_checked_at < cooldownSec) {
    return { targetId, name: t.target_name, status: 'skipped', message: `直前にチェック済みです（${cooldownSec}秒後から再実行できます）。` };
  }
  return patrolTarget(env, t, appUrl);
}

async function runWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/** Cron から呼ばれる自動パトロール。間隔を過ぎた（一時停止していない）対象だけを処理する */
export async function runScheduledPatrol(env: Env): Promise<PatrolResult[]> {
  const now = nowSec();
  const { results } = await env.DB.prepare(
    `${TARGET_SELECT} WHERE t.paused = 0 ORDER BY (t.last_checked_at IS NOT NULL), t.last_checked_at ASC`,
  ).all<TargetWithOwner>();

  const due = results.filter((t) => !t.last_checked_at || now - t.last_checked_at >= PATROL_INTERVAL_SEC - 30);
  const batch = due.slice(0, Math.max(1, Number(env.PATROL_BATCH_SIZE) || 15));
  const out: PatrolResult[] = [];

  console.log(`[patrol] 開始: 対象 ${results.length} 件 / 期限到来 ${due.length} 件 / 今回処理 ${batch.length} 件`);
  await runWithConcurrency(batch, 3, async (t) => {
    try {
      const r = await patrolTarget(env, t);
      out.push(r);
      console.log(`[patrol] #${t.id} ${t.target_name}: ${r.status} ${r.message}`);
    } catch (e) {
      console.error(`[patrol] #${t.id} 例外:`, e);
    }
  });

  // 期限切れセッション・古いログイン試行の掃除
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM password_resets WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM login_attempts WHERE window_start < ?').bind(now - 86400),
  ]);
  return out;
}
