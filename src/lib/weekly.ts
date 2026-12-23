/**
 * 週次AIレポート
 * 毎週月曜 9:00（JST）に、直近7日間の変更検知をユーザーごとに集計し、Gemini で週次ブリーフィングを作成します。
 */
import type { Env, UserRow, WeeklyReportRow } from '../env';
import { generateWeeklyDigest } from './gemini';
import { mailEnabled, mailHtml, recipientsOf, sendMail } from './notify';
import { comparePrices, describePriceChange, parsePrices } from './prices';
import { parseKeywordHits } from './rules';
import { formatJst, nowSec, randomHex } from './util';

const WEEK = 7 * 86400;
const IMP_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2, none: 3 };
const IMP_LABEL: Record<string, string> = { high: '高', medium: '中', low: '低', none: '軽微' };

interface WeekItem {
  target_name: string;
  target_url: string;
  detected_at: number;
  ai_summary: string | null;
  ai_importance: string | null;
  ai_tags: string | null;
  prices_before: string | null;
  prices_after: string | null;
  keyword_hits: string | null;
  share_token: string;
}

export function periodLabel(start: number, end: number): string {
  return `${formatJst(start).slice(0, 10)} 〜 ${formatJst(end - 1).slice(0, 10)}`;
}

export async function createWeeklyReport(env: Env, user: Pick<UserRow, 'id' | 'email' | 'notify_emails' | 'weekly_email'>, opts: { end?: number; appUrl?: string; sendEmail?: boolean } = {}): Promise<WeeklyReportRow | null> {
  const end = opts.end ?? nowSec();
  const start = end - WEEK;
  const [{ results: items }, targets] = await Promise.all([
    env.DB.prepare(
      `SELECT t.target_name, t.target_url, h.detected_at, h.ai_summary, h.ai_importance, h.ai_tags,
              h.prices_before, h.prices_after, h.keyword_hits, h.share_token
       FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id
       WHERE t.user_id = ? AND h.is_baseline = 0 AND h.detected_at >= ? AND h.detected_at < ?
       ORDER BY h.detected_at DESC LIMIT 200`,
    )
      .bind(user.id, start, end)
      .all<WeekItem>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM watch_targets WHERE user_id = ?').bind(user.id).first<{ n: number }>(),
  ]);
  if (!targets?.n) return null; // 監視対象がないユーザーには作らない

  let headline: string;
  let summary: string;
  let highlights: string[] = [];
  let actions: string[] = [];
  const label = periodLabel(start, end);

  if (!items.length) {
    headline = '今週は監視中のLPに変更はありませんでした';
    summary = `監視中の ${targets.n} 件のLPはいずれも変更がありませんでした。競合が静かな週は、自社LPの改善やテストを進める好機です。`;
  } else {
    const sorted = [...items].sort((a, b) => (IMP_ORDER[a.ai_importance ?? 'none'] ?? 3) - (IMP_ORDER[b.ai_importance ?? 'none'] ?? 3));
    const text = sorted
      .slice(0, 40)
      .map((h) => {
        const price = describePriceChange(comparePrices(parsePrices(h.prices_before), parsePrices(h.prices_after)));
        const kw = parseKeywordHits(h.keyword_hits);
        const kwText = kw ? `出現[${kw.appeared.join('・')}] 消滅[${kw.disappeared.join('・')}]` : '';
        return [
          `■ ${h.target_name}（${formatJst(h.detected_at)}）重要度:${IMP_LABEL[h.ai_importance ?? 'none'] ?? '—'}`,
          price ? `価格: ${price}` : '',
          kwText ? `キーワード: ${kwText}` : '',
          (h.ai_summary ?? '').slice(0, 400),
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n\n');
    const d = await generateWeeklyDigest(env, text, label);
    headline = d.headline;
    summary = d.summary;
    highlights = d.highlights;
    actions = d.actions;
  }

  const token = randomHex(16);
  const row = await env.DB.prepare(
    `INSERT INTO weekly_reports (user_id, period_start, period_end, change_count, headline, summary, highlights, actions, share_token)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(user.id, start, end, items.length, headline, summary, JSON.stringify(highlights), JSON.stringify(actions), token)
    .first<WeeklyReportRow>();

  if (row && opts.sendEmail !== false && user.weekly_email && mailEnabled(env)) {
    const url = `${(opts.appUrl || env.APP_URL).replace(/\/$/, '')}/weekly/${token}`;
    const bodyText = [summary, highlights.length ? `\n■ 今週のハイライト\n${highlights.map((h) => `・${h}`).join('\n')}` : '', actions.length ? `\n■ 来週のアクション\n${actions.map((a) => `・${a}`).join('\n')}` : '']
      .filter(Boolean)
      .join('\n');
    const footer = 'このメールは PageScope の週次レポートです。配信の停止はダッシュボードの「アカウント設定」から行えます。';
    await sendMail(
      env,
      recipientsOf(user),
      `【週次レポート】${headline} - PageScope`,
      `${label} の競合LP動向（変更 ${items.length} 件）\n\n${bodyText}\n\nレポートを開く:\n${url}\n\n--\n${footer}`,
      mailHtml({ title: headline, lead: `${label} の競合LP動向（変更 ${items.length} 件）`, body: bodyText, ctaLabel: '週次レポートを開く', ctaUrl: url, footer }),
    );
  }
  return row;
}

/** Cron（毎週月曜）から呼ばれる。同じ週に作成済みのユーザーはスキップ */
export async function runWeeklyReports(env: Env, limit = 50): Promise<number> {
  const now = nowSec();
  const { results: users } = await env.DB.prepare(
    `SELECT u.id, u.email, u.notify_emails, u.weekly_email FROM users u
     WHERE EXISTS (SELECT 1 FROM watch_targets t WHERE t.user_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM weekly_reports w WHERE w.user_id = u.id AND w.created_at > ?)
     ORDER BY u.id LIMIT ?`,
  )
    .bind(now - 6 * 86400, limit)
    .all<Pick<UserRow, 'id' | 'email' | 'notify_emails' | 'weekly_email'>>();
  let n = 0;
  for (const u of users) {
    try {
      if (await createWeeklyReport(env, u, { end: now })) n++;
    } catch (e) {
      console.error(`[weekly] user #${u.id} 失敗:`, e);
    }
  }
  if (users.length) console.log(`[weekly] ${n} 件の週次レポートを作成しました`);
  return n;
}
