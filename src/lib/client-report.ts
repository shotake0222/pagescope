/**
 * クライアント提出用レポートと訴求比較表
 * レポートは作成時点の内容を JSON で保存するため、あとから監視対象を変えても過去の提出物は変わりません。
 */
import type { ClientReportRow, ClientRow, Env, RiskRow, TargetRow, UserRow } from '../env';
import { analyzeGap, parseGap, parseProfile, writeReport, type GapAnalysis, type PageProfile } from './gemini';
import { mailEnabled, mailHtml, recipientsOf, sendMail } from './notify';
import { comparePrices, describePriceChange, parsePrices } from './prices';
import { normalizeIndustry } from './risks';
import { parseKeywordHits } from './rules';
import { formatJst, nowSec, randomHex } from './util';

export const ROLE_LABEL: Record<string, string> = { own: '自社', competitor: '競合', partner: '提携先' };
const MAX_COLUMNS = 10;

export interface MatrixColumn {
  id: number;
  name: string;
  url: string;
  role: string;
  profile: PageProfile | null;
  priceMin: number | null;
  priceMax: number | null;
}

export type ClientTarget = Pick<
  TargetRow,
  'id' | 'target_name' | 'target_url' | 'role' | 'profile' | 'profiled_at' | 'last_prices' | 'last_error' | 'last_checked_at' | 'last_changed_at' | 'risk_check' | 'risk_checked_at' | 'paused'
>;

export function buildMatrix(targets: ClientTarget[]): MatrixColumn[] {
  const order: Record<string, number> = { own: 0, competitor: 1, partner: 2 };
  return [...targets]
    .filter((t) => t.role !== 'partner')
    .sort((a, b) => (order[a.role] ?? 1) - (order[b.role] ?? 1) || a.id - b.id)
    .slice(0, MAX_COLUMNS)
    .map((t) => {
      const v = parsePrices(t.last_prices).map((p) => p.value).filter((x) => x > 0);
      return { id: t.id, name: t.target_name, url: t.target_url, role: t.role, profile: parseProfile(t.profile), priceMin: v.length ? Math.min(...v) : null, priceMax: v.length ? Math.max(...v) : null };
    });
}

export const MATRIX_ROWS: { key: keyof PageProfile; label: string }[] = [
  { key: 'angle', label: '訴求軸' },
  { key: 'main_copy', label: 'メインコピー' },
  { key: 'audience', label: '想定する相手' },
  { key: 'price', label: '価格' },
  { key: 'offer', label: '特典・オファー' },
  { key: 'benefits', label: '得られる価値' },
  { key: 'proof', label: '裏づけ' },
  { key: 'guarantee', label: '保証・解約' },
  { key: 'cta', label: 'ボタンの文言' },
];

export function matrixToText(cols: MatrixColumn[]): string {
  return cols
    .filter((c) => c.profile)
    .map((c) => {
      const p = c.profile!;
      return [`■ ${c.role === 'own' ? '自社' : '競合'}：${c.name}`, ...MATRIX_ROWS.map(({ key, label }) => `${label}：${Array.isArray(p[key]) ? (p[key] as string[]).join('／') || 'なし' : p[key] || '記載なし'}`)].join('\n');
    })
    .join('\n\n');
}

export async function loadClientTargets(env: Env, clientId: number): Promise<ClientTarget[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, target_name, target_url, role, profile, profiled_at, last_prices, last_error, last_checked_at, last_changed_at, risk_check, risk_checked_at, paused
     FROM watch_targets WHERE client_id = ? ORDER BY id`,
  )
    .bind(clientId)
    .all<ClientTarget>();
  return results;
}

/** 訴求ギャップ分析を更新する。カルテが2件そろっていなければ何もしない */
export async function refreshGap(env: Env, client: ClientRow, cols: MatrixColumn[]): Promise<GapAnalysis | null> {
  if (cols.filter((c) => c.profile).length < 2) return null;
  const gap = await analyzeGap(env, matrixToText(cols), normalizeIndustry(client.industry));
  if (gap) await env.DB.prepare('UPDATE clients SET comparison = ?, compared_at = ? WHERE id = ?').bind(JSON.stringify(gap), nowSec(), client.id).run();
  return gap;
}

export interface ReportChange {
  name: string;
  role: string;
  at: number;
  importance: string;
  price: string | null;
  keywords: string | null;
  summary: string;
  token: string;
}

export interface ReportRisk {
  target: string;
  category: string;
  severity: string;
  quote: string;
  reason: string;
  suggestion: string;
  status: string;
  note: string;
}

export interface ReportData {
  clientName: string;
  /** 自社の商品なら true。以前のレポートには入っていない（取引先として扱う） */
  inHouse?: boolean;
  matrix: MatrixColumn[];
  gap: GapAnalysis | null;
  changes: ReportChange[];
  changeTotal: number;
  risks: ReportRisk[];
  riskChecked: number;
  resolved: number;
  proposals: { title: string; detail: string }[];
  monitored: number;
}

export function parseReportData(json: string): ReportData | null {
  try {
    const v = JSON.parse(json);
    return v && Array.isArray(v.matrix) && Array.isArray(v.changes) ? (v as ReportData) : null;
  } catch {
    return null;
  }
}

type ReportUser = Pick<UserRow, 'id' | 'email' | 'notify_emails' | 'notify_mode'>;

export async function createClientReport(env: Env, user: ReportUser, client: ClientRow, opts: { start: number; end: number; auto?: boolean; appUrl?: string }): Promise<ClientReportRow | null> {
  const targets = await loadClientTargets(env, client.id);
  if (!targets.length) return null;
  const [{ results: hist }, total, { results: risks }] = await Promise.all([
    env.DB.prepare(
      `SELECT t.target_name, t.role, h.detected_at, h.ai_importance, h.ai_summary, h.prices_before, h.prices_after, h.keyword_hits, h.share_token
       FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id
       WHERE t.client_id = ? AND t.role <> 'partner' AND h.is_baseline = 0 AND h.detected_at >= ? AND h.detected_at < ?
       ORDER BY CASE h.ai_importance WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END, h.detected_at DESC LIMIT 20`,
    )
      .bind(client.id, opts.start, opts.end)
      .all<{ target_name: string; role: string; detected_at: number; ai_importance: string | null; ai_summary: string | null; prices_before: string | null; prices_after: string | null; keyword_hits: string | null; share_token: string }>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS n FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id
       WHERE t.client_id = ? AND t.role <> 'partner' AND h.is_baseline = 0 AND h.detected_at >= ? AND h.detected_at < ?`,
    )
      .bind(client.id, opts.start, opts.end)
      .first<{ n: number }>(),
    // 競合の表示はクライアントへの提出物には載せない（自社・提携先のみ）
    env.DB.prepare(
      `SELECT r.*, t.target_name FROM risk_findings r JOIN watch_targets t ON t.id = r.target_id
       WHERE t.client_id = ? AND t.role IN ('own', 'partner') AND (r.status IN ('open', 'cleared') OR (r.status = 'gone' AND r.updated_at >= ? AND r.updated_at < ?))
       ORDER BY CASE r.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, r.first_seen_at DESC LIMIT 60`,
    )
      .bind(client.id, opts.start, opts.end)
      .all<RiskRow & { target_name: string }>(),
  ]);

  const matrix = buildMatrix(targets);
  const newest = Math.max(0, ...targets.map((t) => t.profiled_at ?? 0));
  let gap = parseGap(client.comparison);
  if (!gap || (client.compared_at ?? 0) < newest) gap = (await refreshGap(env, client, matrix)) ?? gap;

  const changes: ReportChange[] = hist.map((h) => {
    const kw = parseKeywordHits(h.keyword_hits);
    return {
      name: h.target_name,
      role: h.role,
      at: h.detected_at,
      importance: h.ai_importance ?? 'none',
      price: describePriceChange(comparePrices(parsePrices(h.prices_before), parsePrices(h.prices_after))),
      keywords: kw ? [kw.appeared.length ? `「${kw.appeared.join('」「')}」が出現` : '', kw.disappeared.length ? `「${kw.disappeared.join('」「')}」が消滅` : ''].filter(Boolean).join('、') : null,
      summary: (h.ai_summary ?? '').slice(0, 600),
      token: h.share_token,
    };
  });

  const label = reportPeriod(opts.start, opts.end);
  const changeTotal = total?.n ?? changes.length;
  const material = [
    `【読み手】${client.in_house ? '社内の関係者（自社商品のレポート）' : '取引先の担当者（提出用のレポート）'}`,
    `【対象の商品・案件】${client.name}`,
    `【対象期間】${label}`,
    `【監視ページ数】${targets.length}`,
    `【期間中の変更】${changeTotal}件`,
    ...changes.map((c) => `■ ${ROLE_LABEL[c.role] ?? '競合'}：${c.name}（${formatJst(c.at).slice(0, 10)}）${c.price ? ` 価格：${c.price}` : ''}${c.keywords ? ` ${c.keywords}` : ''}\n${c.summary.slice(0, 350)}`),
    '',
    '【現在の訴求比較】',
    matrixToText(matrix) || '（まだありません）',
  ].join('\n');
  const n = await writeReport(env, material);

  const visible = risks.filter((r) => r.status !== 'gone');
  const data: ReportData = {
    clientName: client.name,
    inHouse: !!client.in_house,
    matrix,
    gap,
    changes,
    changeTotal,
    risks: visible.map((r) => ({ target: r.target_name, category: r.category, severity: r.severity, quote: r.quote, reason: r.reason, suggestion: r.suggestion, status: r.status, note: r.note })),
    riskChecked: targets.filter((t) => t.risk_check && t.risk_checked_at && t.role !== 'competitor').length,
    resolved: risks.length - visible.length,
    proposals: n?.proposals ?? gap?.tests.slice(0, 3) ?? [],
    monitored: targets.length,
  };
  const headline = n?.headline || (changeTotal ? `期間中に${changeTotal}件の変更がありました` : '競合LPに大きな変更はありませんでした');
  const summary = n?.summary || (changeTotal ? `監視中の${targets.length}ページのうち、${changeTotal}件の変更を確認しました。内容は下記のとおりです。` : `監視中の${targets.length}ページを確認し、期間中に変更は見つかりませんでした。`);
  const token = randomHex(16);
  const row = await env.DB.prepare(
    `INSERT INTO client_reports (user_id, client_id, period_start, period_end, headline, summary, data, share_token, auto)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(user.id, client.id, opts.start, opts.end, headline, summary, JSON.stringify(data), token, opts.auto ? 1 : 0)
    .first<ClientReportRow>();

  if (row && opts.auto && user.notify_mode !== 'off' && mailEnabled(env)) {
    const url = `${(opts.appUrl || env.APP_URL).replace(/\/$/, '')}/report/${token}`;
    const footer = 'このメールは PageScope の月次レポート作成のお知らせです。自動作成は「商品・案件」の設定から止められます。';
    const title = client.in_house ? `${client.name} の月次レポート` : `${client.name} 様向けの月次レポート`;
    const lead = `${title}（${label}）ができました。内容を確認し、必要に応じて担当者コメントを加えてください。`;
    await sendMail(env, recipientsOf(user), `【月次レポート】${title.replace('の月次レポート', '')}ができました - PageScope`, `${lead}\n\n${headline}\n\n${url}\n\n--\n${footer}`, mailHtml({ title, lead, body: `${headline}\n\n${summary}`, ctaLabel: 'レポートを確認する', ctaUrl: url, footer }));
  }
  return row;
}

export function reportPeriod(start: number, end: number): string {
  return `${formatJst(start).slice(0, 10)} 〜 ${formatJst(end - 1).slice(0, 10)}`;
}

/** 直前の月の範囲（JST） */
export function previousMonth(now: number): { start: number; end: number } {
  const JST = 9 * 3600;
  const d = new Date((now + JST) * 1000);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000 - JST;
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1) / 1000 - JST;
  return { start, end };
}

/** 毎月1〜3日の Cron から呼ばれる。先月分をまだ作っていないクライアントを少しずつ処理する */
export async function runMonthlyReports(env: Env, now: number, limit: number): Promise<number> {
  const { start, end } = previousMonth(now);
  const { results } = await env.DB.prepare(
    `SELECT c.*, u.email, u.notify_emails, u.notify_mode FROM clients c JOIN users u ON u.id = c.user_id
     WHERE c.monthly = 1 AND c.created_at < ?
       AND (u.contract_until IS NULL OR u.contract_until >= ?)
       AND EXISTS (SELECT 1 FROM watch_targets t WHERE t.client_id = c.id AND t.last_hash IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM client_reports r WHERE r.client_id = c.id AND r.auto = 1 AND r.period_start = ?)
     ORDER BY c.id LIMIT ?`,
  )
    .bind(end, now, start, limit)
    .all<ClientRow & Pick<UserRow, 'email' | 'notify_emails' | 'notify_mode'>>();
  let n = 0;
  for (const c of results) {
    try {
      if (await createClientReport(env, { id: c.user_id, email: c.email, notify_emails: c.notify_emails, notify_mode: c.notify_mode }, c, { start, end, auto: true })) n++;
    } catch (e) {
      console.error(`[monthly] client #${c.id} 失敗:`, e);
    }
  }
  if (results.length) console.log(`[monthly] ${n} 件の月次レポートを作成しました`);
  return n;
}
