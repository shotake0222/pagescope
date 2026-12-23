import { Hono } from 'hono';
import type { AppEnv, TargetRow } from '../env';
import { destroyUserSessions, hashPassword, requireUser, createSession, verifyPassword } from '../lib/auth';
import { normalizeSelector, validateSelector } from '../lib/extract';
import { mailEnabled, mailHtml, parseRecipients, recipientsOf, sendMail } from '../lib/notify';
import { patrolOwnTarget } from '../lib/patrol';
import { getPlan, MANUAL_PATROL_COOLDOWN_SEC } from '../lib/plans';
import { normalizeUrl, nowSec } from '../lib/util';
import { DashboardPage, type TimelineRow } from '../views/dashboard';
import { SettingsPage } from '../views/settings';

export const appRoutes = new Hono<AppEnv>();
for (const path of ['/dashboard', '/dashboard/*', '/settings', '/settings/*', '/api/patrol/*']) {
  appRoutes.use(path, requireUser);
}

const PER_PAGE = 50;

// ---------------------------------------------------------------------------
// ダッシュボード
// ---------------------------------------------------------------------------
appRoutes.get('/dashboard', async (c) => {
  const user = c.get('user');
  const plan = getPlan(user.plan_type);
  const filterRaw = Number(c.req.query('filter_id'));
  const filterId = Number.isInteger(filterRaw) && filterRaw > 0 ? filterRaw : null;
  const impRaw = c.req.query('imp');
  const importance = impRaw === 'high' || impRaw === 'important' ? impRaw : null;
  const page = Math.max(1, Math.floor(Number(c.req.query('page')) || 1));

  const conds = ['t.user_id = ?'];
  const params: (number | string)[] = [user.id];
  if (filterId) {
    conds.push('t.id = ?');
    params.push(filterId);
  }
  if (importance === 'high') conds.push("h.ai_importance = 'high' AND h.is_baseline = 0");
  if (importance === 'important') conds.push("h.ai_importance IN ('high', 'medium') AND h.is_baseline = 0");
  const where = `WHERE ${conds.join(' AND ')}`;

  const [targets, totals, totalFiltered, histories, latestWeekly] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, user_id, target_url, target_name, selector, last_hash, last_checked_at, last_changed_at, last_error, created_at,
              ignore_rules, keywords, paused, notify, public_token, check_count, NULL AS last_prices, NULL AS last_content
       FROM watch_targets WHERE user_id = ? ORDER BY created_at DESC`,
    )
      .bind(user.id)
      .all<TargetRow>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n, SUM(CASE WHEN h.detected_at >= ? THEN 1 ELSE 0 END) AS week
       FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id WHERE t.user_id = ? AND h.is_baseline = 0`,
    )
      .bind(nowSec() - 7 * 86400, user.id)
      .first<{ n: number; week: number | null }>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id ${where}`)
      .bind(...params)
      .first<{ n: number }>(),
    c.env.DB.prepare(
      `SELECT h.id, h.target_id, h.ai_summary, h.ai_importance, h.ai_tags, h.screenshot_key, h.share_token, h.is_baseline,
              h.added_chars, h.removed_chars, h.detected_at, h.prices_before, h.prices_after, h.keyword_hits, h.notified_at,
              '' AS old_content, '' AS new_content, t.target_name, t.target_url
       FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id
       ${where} ORDER BY h.detected_at DESC, h.id DESC LIMIT ? OFFSET ?`,
    )
      .bind(...params, PER_PAGE, (page - 1) * PER_PAGE)
      .all<TimelineRow>(),
    c.env.DB.prepare('SELECT headline, share_token, created_at, change_count FROM weekly_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
      .bind(user.id)
      .first<{ headline: string; share_token: string; created_at: number; change_count: number }>(),
  ]);

  c.header('Cache-Control', 'no-store');
  return c.html(
    <DashboardPage
      email={user.email}
      plan={plan}
      targets={targets.results}
      histories={histories.results}
      totalAlerts={totals?.n ?? 0}
      weekChanges={totals?.week ?? 0}
      totalHistories={totalFiltered?.n ?? 0}
      page={page}
      perPage={PER_PAGE}
      filterId={filterId}
      importance={importance}
      flash={c.req.query('msg')}
      appUrl={new URL(c.req.url).origin}
      contractUntil={user.contract_until}
      latestWeekly={latestWeekly ?? null}
    />,
  );
});

appRoutes.post('/dashboard/targets', async (c) => {
  const user = c.get('user');
  const plan = getPlan(user.plan_type);
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM watch_targets WHERE user_id = ?').bind(user.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= plan.maxTargets) return c.redirect('/dashboard?msg=limit');

  const body = await c.req.parseBody();
  const url = normalizeUrl(String(body.target_url ?? ''));
  const name = String(body.target_name ?? '').trim().slice(0, 120);
  const selector = normalizeSelector(String(body.selector ?? '').slice(0, 200));
  if (!url) return c.redirect('/dashboard?msg=invalid_url');
  if (!validateSelector(selector)) return c.redirect('/dashboard?msg=invalid_selector');

  try {
    await c.env.DB.prepare('INSERT INTO watch_targets (user_id, target_url, target_name, selector) VALUES (?, ?, ?, ?)')
      .bind(user.id, url, name || new URL(url).hostname, selector)
      .run();
  } catch (e) {
    console.error('insert target', e);
    return c.redirect('/dashboard?msg=insert');
  }
  return c.redirect('/dashboard?msg=registered');
});

appRoutes.post('/dashboard/targets/:id/delete', async (c) => {
  const user = c.get('user');
  const id = Number(c.req.param('id'));
  try {
    const { results } = await c.env.DB.prepare(
      `SELECT h.screenshot_key FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id
       WHERE t.id = ? AND t.user_id = ? AND h.screenshot_key IS NOT NULL`,
    )
      .bind(id, user.id)
      .all<{ screenshot_key: string }>();
    // 履歴は ON DELETE CASCADE で一緒に削除される
    const res = await c.env.DB.prepare('DELETE FROM watch_targets WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    if (res.meta.changes && results.length) {
      c.executionCtx.waitUntil(deleteScreenshots(c.env.SCREENSHOTS, results.map((r) => r.screenshot_key)));
    }
  } catch (e) {
    console.error('delete target', e);
    return c.redirect('/dashboard?msg=delete');
  }
  return c.redirect('/dashboard?msg=deleted');
});

export async function deleteScreenshots(bucket: R2Bucket, keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000));
}

// 即時パトロール（ダッシュボードから 1 件ずつ呼ばれる）
appRoutes.post('/api/patrol/:id', async (c) => {
  const user = c.get('user');
  const result = await patrolOwnTarget(c.env, user.id, Number(c.req.param('id')), MANUAL_PATROL_COOLDOWN_SEC, new URL(c.req.url).origin);
  return c.json(result);
});

// ---------------------------------------------------------------------------
// アカウント設定
// ---------------------------------------------------------------------------
appRoutes.get('/settings', (c) => {
  const user = c.get('user');
  c.header('Cache-Control', 'no-store');
  return c.html(<SettingsPage user={user} plan={getPlan(user.plan_type)} mailEnabled={mailEnabled(c.env)} flash={c.req.query('msg')} />);
});

appRoutes.post('/settings/password', async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  const current = String(body.current ?? '');
  const next = String(body.password ?? '');
  if (next.length < 8) return c.redirect('/settings?msg=password_short');
  if (next !== String(body.password2 ?? '')) return c.redirect('/settings?msg=password_mismatch');
  if (!(await verifyPassword(c.env, current, user.password_hash)).ok) return c.redirect('/settings?msg=password_wrong');

  await c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, next), user.id).run();
  await destroyUserSessions(c.env, user.id);
  await createSession(c, 'user', user.id); // この端末はログイン状態を維持
  return c.redirect('/settings?msg=password_ok');
});

appRoutes.post('/settings/notifications', async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  const mode = ['all', 'important', 'off'].includes(String(body.notify_mode)) ? String(body.notify_mode) : 'important';
  const { ok, invalid } = parseRecipients(String(body.notify_emails ?? ''));
  if (invalid.length) return c.redirect('/settings?msg=notify_invalid');
  await c.env.DB.prepare('UPDATE users SET notify_mode = ?, notify_emails = ?, weekly_email = ? WHERE id = ?')
    .bind(mode, ok.join(', '), body.weekly_email ? 1 : 0, user.id)
    .run();
  return c.redirect('/settings?msg=notify_ok');
});

appRoutes.post('/settings/notifications/test', async (c) => {
  const user = c.get('user');
  if (!mailEnabled(c.env)) return c.redirect('/settings?msg=mail_disabled');
  const footer = 'このメールは PageScope の通知テストです。';
  const ok = await sendMail(
    c.env,
    recipientsOf(user),
    '【テスト】PageScope 通知メールの受信確認',
    `PageScope からの通知メールを受信できています。\n変更を検知すると、このアドレスにお知らせします。\n\n--\n${footer}`,
    mailHtml({ title: '通知メールの受信確認', lead: 'PageScope からの通知メールを受信できています。変更を検知すると、このアドレスにお知らせします。', footer }),
  );
  return c.redirect(`/settings?msg=${ok ? 'test_ok' : 'test_ng'}`);
});

appRoutes.post('/settings/profile', async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  await c.env.DB.prepare('UPDATE users SET company_name = ? WHERE id = ?').bind(String(body.company_name ?? '').trim().slice(0, 100), user.id).run();
  return c.redirect('/settings?msg=profile_ok');
});
