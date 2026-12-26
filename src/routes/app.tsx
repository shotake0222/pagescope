import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv, ClientRow, MemberRow, TargetRow } from '../env';
import { createSession, destroyMemberSessions, destroyUserSessions, hashPassword, requireOwner, requireUser, verifyPassword } from '../lib/auth';
import { checkSlot } from '../lib/domains';
import { normalizeSelector, validateSelector } from '../lib/extract';
import { mailEnabled, mailHtml, parseRecipients, recipientsOf, sendMail } from '../lib/notify';
import { patrolOwnTarget } from '../lib/patrol';
import { getPlan, MANUAL_PATROL_COOLDOWN_SEC, MAX_MEMBERS } from '../lib/plans';
import { isValidEmail, normalizeUrl, nowSec, randomHex, randomPassword } from '../lib/util';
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

  const clientRaw = Number(c.req.query('client_id'));
  const clientId = Number.isInteger(clientRaw) && clientRaw > 0 ? clientRaw : null;

  const conds = ['t.user_id = ?'];
  const params: (number | string)[] = [user.id];
  if (clientId) {
    conds.push('t.client_id = ?');
    params.push(clientId);
  }
  if (filterId) {
    conds.push('t.id = ?');
    params.push(filterId);
  }
  if (importance === 'high') conds.push("h.ai_importance = 'high' AND h.is_baseline = 0");
  if (importance === 'important') conds.push("h.ai_importance IN ('high', 'medium') AND h.is_baseline = 0");
  const where = `WHERE ${conds.join(' AND ')}`;

  const [targets, totals, totalFiltered, histories, latestWeekly, clients, openRisks] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, user_id, target_url, target_name, selector, last_hash, last_checked_at, last_changed_at, last_error, created_at,
              ignore_rules, keywords, paused, notify, public_token, check_count, client_id, role, risk_check, NULL AS last_prices, NULL AS last_content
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
    c.env.DB.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY name').bind(user.id).all<ClientRow>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM risk_findings r JOIN watch_targets t ON t.id = r.target_id WHERE t.user_id = ? AND r.status = 'open'")
      .bind(user.id)
      .first<{ n: number }>(),
  ]);

  c.header('Cache-Control', 'no-store');
  return c.html(
    <DashboardPage
      email={(c.get('member') ?? user).email}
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
      clients={clients.results}
      clientId={clientId}
      openRisks={openRisks?.n ?? 0}
    />,
  );
});

appRoutes.post('/dashboard/targets', async (c) => {
  const user = c.get('user');
  const plan = getPlan(user.plan_type);
  const body = await c.req.parseBody();
  const back = body.back === 'client' ? 'client' : 'dashboard';
  const clientId = await ownClientId(c.env, user.id, body.client_id);
  const to = (msg: string) => c.redirect(back === 'client' && clientId ? `/clients/${clientId}?msg=${msg}` : `/dashboard?msg=${msg}`);
  const url = normalizeUrl(String(body.target_url ?? ''));
  const name = String(body.target_name ?? '').trim().slice(0, 120);
  const selector = normalizeSelector(String(body.selector ?? '').slice(0, 200));
  if (!url) return to('invalid_url');
  if (!validateSelector(selector)) return to('invalid_selector');
  const { results: rows } = await c.env.DB.prepare('SELECT target_url FROM watch_targets WHERE user_id = ?').bind(user.id).all<{ target_url: string }>();
  const slot = checkSlot(plan, rows.map((r) => r.target_url), url);
  if (slot !== 'ok') return to(slot);
  const role = normalizeRole(body.role);

  try {
    await c.env.DB.prepare('INSERT INTO watch_targets (user_id, target_url, target_name, selector, client_id, role, risk_check) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(user.id, url, name || new URL(url).hostname, selector, clientId, role, role === 'competitor' ? 0 : 1)
      .run();
  } catch (e) {
    console.error('insert target', e);
    return to('insert');
  }
  return to('registered');
});

/** 自分のクライアントであることを確認して ID を返す（未指定・他人のものは null） */
export async function ownClientId(env: AppEnv['Bindings'], userId: number, raw: unknown): Promise<number | null> {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = await env.DB.prepare('SELECT id FROM clients WHERE id = ? AND user_id = ?').bind(id, userId).first<{ id: number }>();
  return row?.id ?? null;
}

export function normalizeRole(v: unknown): 'competitor' | 'own' | 'partner' {
  return v === 'own' || v === 'partner' ? v : 'competitor';
}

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
async function renderSettings(c: Context<AppEnv>, extra: { issued?: { email: string; password: string } } = {}) {
  const user = c.get('user');
  const { results: members } = await c.env.DB.prepare('SELECT * FROM members WHERE user_id = ? ORDER BY id').bind(user.id).all<MemberRow>();
  c.header('Cache-Control', 'no-store');
  return c.html(<SettingsPage user={user} member={c.get('member')} members={members} plan={getPlan(user.plan_type)} mailEnabled={mailEnabled(c.env)} flash={c.req.query('msg')} {...extra} />);
}

appRoutes.get('/settings', (c) => renderSettings(c));

appRoutes.post('/settings/password', async (c) => {
  const user = c.get('user');
  const member = c.get('member');
  const body = await c.req.parseBody();
  const current = String(body.current ?? '');
  const next = String(body.password ?? '');
  if (next.length < 8) return c.redirect('/settings?msg=password_short');
  if (next !== String(body.password2 ?? '')) return c.redirect('/settings?msg=password_mismatch');
  if (!(await verifyPassword(c.env, current, (member ?? user).password_hash)).ok) return c.redirect('/settings?msg=password_wrong');

  const hash = await hashPassword(c.env, next);
  if (member) {
    await c.env.DB.prepare('UPDATE members SET password_hash = ? WHERE id = ?').bind(hash, member.id).run();
    await destroyMemberSessions(c.env, member.id);
  } else {
    await c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, user.id).run();
    await destroyUserSessions(c.env, user.id);
  }
  await createSession(c, 'user', user.id, member?.id ?? null); // この端末はログイン状態を維持
  return c.redirect('/settings?msg=password_ok');
});

// メンバー（契約者本人のみ操作できる）
appRoutes.use('/settings/members', requireOwner);
appRoutes.use('/settings/members/*', requireOwner);

appRoutes.post('/settings/members', async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!isValidEmail(email)) return c.redirect('/settings?msg=member_invalid');
  const [count, exists] = await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE user_id = ?').bind(user.id).first<{ n: number }>(),
    c.env.DB.prepare('SELECT 1 FROM users WHERE email = ?1 UNION ALL SELECT 1 FROM members WHERE email = ?1').bind(email).first(),
  ]);
  if ((count?.n ?? 0) >= MAX_MEMBERS) return c.redirect('/settings?msg=member_limit');
  if (exists) return c.redirect('/settings?msg=member_exists');
  const password = randomPassword();
  await c.env.DB.prepare('INSERT INTO members (user_id, email, name, password_hash) VALUES (?, ?, ?, ?)')
    .bind(user.id, email, String(body.name ?? '').trim().slice(0, 60), await hashPassword(c.env, password))
    .run();
  return renderSettings(c, { issued: { email, password } });
});

appRoutes.post('/settings/members/:id/reset', async (c) => {
  const m = await c.env.DB.prepare('SELECT * FROM members WHERE id = ? AND user_id = ?').bind(Number(c.req.param('id')), c.get('user').id).first<MemberRow>();
  if (!m) return c.redirect('/settings');
  const password = randomPassword();
  await c.env.DB.prepare('UPDATE members SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, password), m.id).run();
  await destroyMemberSessions(c.env, m.id);
  return renderSettings(c, { issued: { email: m.email, password } });
});

appRoutes.post('/settings/members/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM members WHERE id = ? AND user_id = ?').bind(Number(c.req.param('id')), c.get('user').id).run();
  return c.redirect('/settings?msg=member_deleted');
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

const LOGO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** 拡張子や申告された種類ではなく、ファイルの先頭で画像かどうかを確かめる */
function sniffImage(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

appRoutes.post('/settings/profile', async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  const color = /^#[0-9a-f]{6}$/i.test(String(body.brand_color)) ? String(body.brand_color).toLowerCase() : user.brand_color;
  let logo = user.logo_key;
  const file = body.logo;
  if (body.remove_logo) logo = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > 500_000) return c.redirect('/settings?msg=logo_size');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImage(bytes);
    if (!type) return c.redirect('/settings?msg=logo_type');
    logo = `logo_${randomHex(16)}.${LOGO_TYPES[type]}`;
    await c.env.SCREENSHOTS.put(logo, bytes, { httpMetadata: { contentType: type } });
  }
  await c.env.DB.prepare('UPDATE users SET company_name = ?, brand_color = ?, logo_key = ? WHERE id = ?')
    .bind(String(body.company_name ?? '').trim().slice(0, 100), color, logo, user.id)
    .run();
  if (user.logo_key && user.logo_key !== logo) c.executionCtx.waitUntil(c.env.SCREENSHOTS.delete(user.logo_key));
  return c.redirect('/settings?msg=profile_ok');
});
