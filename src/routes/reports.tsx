import { Hono } from 'hono';
import type { AppEnv, WeeklyReportRow } from '../env';
import { getSessionUser, rateLimitHit, requireUser } from '../lib/auth';
import { createWeeklyReport } from '../lib/weekly';
import { MessagePage } from '../views/misc';
import { ReportsPage, WeeklyReportPage, type WeeklyItem } from '../views/reports';

export const reportRoutes = new Hono<AppEnv>();
reportRoutes.use('/reports', requireUser);
reportRoutes.use('/reports/*', requireUser);

reportRoutes.get('/reports', async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare('SELECT * FROM weekly_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 52')
    .bind(user.id)
    .all<WeeklyReportRow>();
  const targets = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM watch_targets WHERE user_id = ?').bind(user.id).first<{ n: number }>();
  c.header('Cache-Control', 'no-store');
  return c.html(<ReportsPage email={(c.get('member') ?? user).email} contractUntil={user.contract_until} reports={results} hasTargets={!!targets?.n} flash={c.req.query('msg')} />);
});

// 「今すぐ作成」（直近7日分）。Gemini の利用量を抑えるため 1日3回まで
reportRoutes.post('/reports/generate', async (c) => {
  const user = c.get('user');
  if (await rateLimitHit(c.env, `weekly:${user.id}`, 3, 86400)) return c.redirect('/reports?msg=limit');
  const row = await createWeeklyReport(c.env, user, { appUrl: new URL(c.req.url).origin, sendEmail: false });
  if (!row) return c.redirect('/reports?msg=no_targets');
  return c.redirect(`/weekly/${row.share_token}`);
});

// 週次レポート（共有用 URL。ログイン不要）
reportRoutes.get('/weekly/:token', async (c) => {
  const token = c.req.param('token');
  const notFound = () => c.html(<MessagePage title="レポートが見つかりません" body="URLが間違っているか、すでに削除された可能性があります。" />, 404);
  if (!/^[a-f0-9]{32}$/i.test(token)) return notFound();
  const r = await c.env.DB.prepare('SELECT * FROM weekly_reports WHERE share_token = ?').bind(token).first<WeeklyReportRow>();
  if (!r) return notFound();
  const [{ results: items }, viewer] = await Promise.all([
    c.env.DB.prepare(
      `SELECT t.id AS target_id, t.target_name, h.detected_at, h.ai_summary, h.ai_importance, h.ai_tags, h.prices_before, h.prices_after, h.keyword_hits, h.share_token
       FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id
       WHERE t.user_id = ? AND h.is_baseline = 0 AND h.detected_at >= ? AND h.detected_at < ?
       ORDER BY CASE h.ai_importance WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END, h.detected_at DESC LIMIT 100`,
    )
      .bind(r.user_id, r.period_start, r.period_end)
      .all<WeeklyItem>(),
    getSessionUser(c),
  ]);
  c.header('X-Robots-Tag', 'noindex');
  return c.html(<WeeklyReportPage r={r} items={items} isOwner={viewer?.id === r.user_id} />);
});
