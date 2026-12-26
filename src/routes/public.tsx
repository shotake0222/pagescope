import { Hono } from 'hono';
import type { AppEnv, HistoryRow } from '../env';
import {
  clientIp,
  createSession,
  destroySession,
  destroyMemberSessions,
  destroyUserSessions,
  getSessionUser,
  hashPassword,
  rateLimitHit,
  rateLimitReset,
  verifyPassword,
} from '../lib/auth';
import { sendMail } from '../lib/notify';
import { isValidEmail, nowSec, randomHex, sha256Hex } from '../lib/util';
import { ForgotPage, LoginPage, ResetPage } from '../views/auth';
import { PrivacyPage, TermsPage, TokushohoPage } from '../views/legal';
import { PublicTargetPage } from '../views/public-target';
import type { TargetHistory } from '../views/target';
import { buildPriceSeries, buildWeeks } from './targets';
import { LandingPage } from '../views/landing';
import { MessagePage } from '../views/misc';
import { DEMO_REPORT, SharePage, type ShareReport } from '../views/share';

export const publicRoutes = new Hono<AppEnv>();

// ---------------------------------------------------------------------------
// LP
// ---------------------------------------------------------------------------
publicRoutes.get('/', async (c) => {
  const user = await getSessionUser(c);
  return c.html(
    <LandingPage
      appUrl={c.env.APP_URL.replace(/\/$/, '')}
      formspreeId={c.env.FORMSPREE_ID}
      loggedIn={!!user}
      hasTokushoho={!!c.env.OPERATOR_NAME?.trim()}
      sent={c.req.query('sent') === '1'}
    />,
  );
});

// ---------------------------------------------------------------------------
// 共有レポート（ログイン不要）
// ---------------------------------------------------------------------------
publicRoutes.get('/share/:token', async (c) => {
  const token = c.req.param('token');
  const user = await getSessionUser(c);
  if (token === 'demo-token') return c.html(<SharePage r={DEMO_REPORT} demo loggedIn={!!user} />);
  if (!/^[a-f0-9]{16,64}$/i.test(token)) {
    return c.html(<MessagePage title="レポートが見つかりません" body="URLが間違っているか、すでに削除された可能性があります。" />, 404);
  }
  const r = await c.env.DB.prepare(
    `SELECT h.*, t.target_name, t.target_url, t.selector
     FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id
     WHERE h.share_token = ?`,
  )
    .bind(token)
    .first<HistoryRow & ShareReport>();
  if (!r) return c.html(<MessagePage title="レポートが見つかりません" body="URLが間違っているか、すでに削除された可能性があります。" />, 404);
  // 変更前のスクリーンショット（同じ監視対象の、ひとつ前の撮影）
  const prev = r.is_baseline
    ? null
    : await c.env.DB.prepare(
        'SELECT screenshot_key, detected_at FROM diff_histories WHERE target_id = ? AND detected_at < ? AND screenshot_key IS NOT NULL ORDER BY detected_at DESC LIMIT 1',
      )
        .bind(r.target_id, r.detected_at)
        .first<{ screenshot_key: string; detected_at: number }>();
  c.header('X-Robots-Tag', 'noindex');
  return c.html(<SharePage r={r} demo={false} loggedIn={!!user} prevShot={prev ?? null} />);
});

// R2 に保存したスクリーンショット
publicRoutes.get('/screenshots/:key', async (c) => {
  const key = c.req.param('key');
  if (!/^shot_[a-f0-9]{16,64}\.(jpg|jpeg|png|webp)$/i.test(key)) return c.notFound();
  const obj = await c.env.SCREENSHOTS.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('ETag', obj.httpEtag);
  return new Response(obj.body, { headers });
});

// 提出物に載せる自社ロゴ
publicRoutes.get('/brand/:key', async (c) => {
  const key = c.req.param('key');
  if (!/^logo_[a-f0-9]{32}\.(jpg|png|webp)$/.test(key)) return c.notFound();
  const obj = await c.env.SCREENSHOTS.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  return new Response(obj.body, { headers });
});

// ---------------------------------------------------------------------------
// クライアント共有ページ（監視対象ごとの公開ページ。発行・停止は監視対象の詳細画面から）
// ---------------------------------------------------------------------------
publicRoutes.get('/r/:token', async (c) => {
  const token = c.req.param('token');
  const notFound = () => c.html(<MessagePage title="ページが見つかりません" body="共有が停止されたか、URLが間違っている可能性があります。" />, 404);
  if (!/^[a-f0-9]{32}$/i.test(token)) return notFound();
  const t = await c.env.DB.prepare(
    `SELECT t.id, t.target_name, t.target_url, t.selector, t.last_checked_at, t.last_prices, t.check_count, t.paused, u.company_name, u.logo_key
     FROM watch_targets t JOIN users u ON u.id = t.user_id WHERE t.public_token = ?`,
  )
    .bind(token)
    .first<{ id: number; target_name: string; target_url: string; selector: string; last_checked_at: number | null; last_prices: string | null; check_count: number; paused: number; company_name: string; logo_key: string | null }>();
  if (!t) return notFound();
  const [{ results: histories }, counts, { results: times }] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, target_id, ai_summary, ai_importance, ai_tags, screenshot_key, share_token, is_baseline, added_chars, removed_chars,
              detected_at, prices_before, prices_after, keyword_hits, notified_at
       FROM diff_histories WHERE target_id = ? ORDER BY detected_at DESC, id DESC LIMIT 50`,
    )
      .bind(t.id)
      .all<TargetHistory>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM diff_histories WHERE target_id = ? AND is_baseline = 0').bind(t.id).first<{ n: number }>(),
    c.env.DB.prepare('SELECT detected_at FROM diff_histories WHERE target_id = ? AND is_baseline = 0 AND detected_at >= ?')
      .bind(t.id, nowSec() - 13 * 7 * 86400)
      .all<{ detected_at: number }>(),
  ]);
  c.header('X-Robots-Tag', 'noindex');
  return c.html(
    <PublicTargetPage
      t={t}
      histories={histories}
      changeCount={counts?.n ?? 0}
      priceSeries={buildPriceSeries(histories, t.last_prices)}
      weeks={buildWeeks(times.map((r) => r.detected_at))}
      ownerCompany={t.company_name}
      logoKey={t.logo_key}
    />,
  );
});

// ---------------------------------------------------------------------------
// 規約類
// ---------------------------------------------------------------------------
publicRoutes.get('/terms', (c) => c.html(<TermsPage env={c.env} />));
publicRoutes.get('/privacy', (c) => c.html(<PrivacyPage env={c.env} />));
publicRoutes.get('/tokushoho', (c) => {
  if (!c.env.OPERATOR_NAME?.trim()) return c.html(<MessagePage title="ページが見つかりません" body="URLが間違っているか、ページが移動した可能性があります。" />, 404);
  return c.html(<TokushohoPage env={c.env} />);
});

// ---------------------------------------------------------------------------
// ログイン / ログアウト
// ---------------------------------------------------------------------------
publicRoutes.get('/login', async (c) => {
  if (await getSessionUser(c)) return c.redirect('/dashboard');
  const notice = c.req.query('reset') === '1' ? 'パスワードを変更しました。新しいパスワードでログインしてください。' : undefined;
  return c.html(<LoginPage notice={notice} />);
});

publicRoutes.post('/login', async (c) => {
  const body = await c.req.parseBody();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const render = (error: string, status: 400 | 429 = 400) =>
    c.html(<LoginPage error={error} email={email} />, status);

  if (!isValidEmail(email) || !password) return render('メールアドレスとパスワードを入力してください。');

  const ipKey = `login:ip:${clientIp(c)}`;
  const mailKey = `login:mail:${email}`;
  if ((await rateLimitHit(c.env, ipKey)) || (await rateLimitHit(c.env, mailKey))) {
    return render('ログイン試行回数が多すぎます。15分ほど時間をおいてから再度お試しください。', 429);
  }

  const owner = await c.env.DB.prepare('SELECT id, password_hash FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: number; password_hash: string }>();
  const member = owner
    ? null
    : await c.env.DB.prepare('SELECT id, user_id, password_hash FROM members WHERE email = ?').bind(email).first<{ id: number; user_id: number; password_hash: string }>();
  const account = owner ?? member;
  const v = account ? await verifyPassword(c.env, password, account.password_hash) : { ok: false, needsRehash: false };
  if (!account || !v.ok) return render('メールアドレスまたはパスワードが間違っています。');

  const table = member ? 'members' : 'users';
  if (v.needsRehash) {
    await c.env.DB.prepare(`UPDATE ${table} SET password_hash = ? WHERE id = ?`).bind(await hashPassword(c.env, password), account.id).run();
  }
  const now = nowSec();
  await c.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now, member ? member.user_id : account.id).run();
  if (member) await c.env.DB.prepare('UPDATE members SET last_login_at = ? WHERE id = ?').bind(now, member.id).run();
  await rateLimitReset(c.env, mailKey);
  await createSession(c, 'user', member ? member.user_id : account.id, member?.id ?? null);
  return c.redirect('/dashboard');
});

publicRoutes.post('/logout', async (c) => {
  await destroySession(c, 'user');
  return c.redirect('/login');
});

// ---------------------------------------------------------------------------
// 新規登録は廃止（申し込みはお問い合わせフォーム → 運営が /admin でアカウント発行）
// ---------------------------------------------------------------------------
publicRoutes.get('/signup', (c) => c.redirect('/#contact'));

// ---------------------------------------------------------------------------
// パスワード再設定
// 旧 login.php の「メールアドレスだけで誰でもパスワードを再発行し画面に表示する」機能は
// 第三者がアカウントを乗っ取れるため廃止し、メールリンク方式（または運営によるリセット）に変更しました。
// ---------------------------------------------------------------------------
publicRoutes.get('/forgot', (c) => c.html(<ForgotPage mailEnabled={!!c.env.RESEND_API_KEY} />));

publicRoutes.post('/forgot', async (c) => {
  if (!c.env.RESEND_API_KEY) return c.redirect('/forgot');
  const body = await c.req.parseBody();
  const email = String(body.email ?? '').trim().toLowerCase();
  if (await rateLimitHit(c.env, `forgot:ip:${clientIp(c)}`)) {
    return c.html(<ForgotPage mailEnabled error="リクエストが多すぎます。しばらく経ってからお試しください。" />, 429);
  }
  const user = isValidEmail(email)
    ? await c.env.DB.prepare(
        'SELECT id AS user_id, NULL AS member_id FROM users WHERE email = ?1 UNION ALL SELECT user_id, id AS member_id FROM members WHERE email = ?1 LIMIT 1',
      )
        .bind(email)
        .first<{ user_id: number; member_id: number | null }>()
    : null;
  if (user) {
    const token = randomHex(32);
    await c.env.DB.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at, member_id) VALUES (?, ?, ?, ?)')
      .bind(await sha256Hex(token), user.user_id, nowSec() + 3600, user.member_id)
      .run();
    const link = `${c.env.APP_URL.replace(/\/$/, '')}/reset?token=${token}`;
    await sendMail(
      c.env,
      email,
      '【PageScope】パスワード再設定のご案内',
      `PageScope をご利用いただきありがとうございます。\n\n以下のリンクから新しいパスワードを設定してください（有効期限：1時間）。\n${link}\n\nお心当たりのない場合は、このメールを破棄してください。\n\nPageScope`,
    );
  }
  // 登録有無が分からないよう、常に同じ表示にする
  return c.html(<ForgotPage mailEnabled sent />);
});

async function findReset(env: AppEnv['Bindings'], token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return env.DB.prepare('SELECT user_id, member_id FROM password_resets WHERE token_hash = ? AND expires_at > ?')
    .bind(await sha256Hex(token), nowSec())
    .first<{ user_id: number; member_id: number | null }>();
}

publicRoutes.get('/reset', async (c) => {
  const token = c.req.query('token') ?? '';
  const row = await findReset(c.env, token);
  return c.html(<ResetPage token={token} invalid={!row} />, row ? 200 : 400);
});

publicRoutes.post('/reset', async (c) => {
  const body = await c.req.parseBody();
  const token = String(body.token ?? '');
  const password = String(body.password ?? '');
  const row = await findReset(c.env, token);
  if (!row) return c.html(<ResetPage token={token} invalid />, 400);
  if (password.length < 8) return c.html(<ResetPage token={token} error="パスワードは8文字以上で入力してください。" />, 400);
  const hash = await hashPassword(c.env, password);
  await c.env.DB.batch([
    row.member_id
      ? c.env.DB.prepare('UPDATE members SET password_hash = ? WHERE id = ?').bind(hash, row.member_id)
      : c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, row.user_id),
    c.env.DB.prepare('DELETE FROM password_resets WHERE user_id = ? AND member_id IS ?').bind(row.user_id, row.member_id),
  ]);
  if (row.member_id) await destroyMemberSessions(c.env, row.member_id);
  else await destroyUserSessions(c.env, row.user_id);
  return c.redirect('/login?reset=1');
});

// ---------------------------------------------------------------------------
// 旧 PHP 版 URL の互換リダイレクト（既に共有されたリンクを壊さないため）
// ---------------------------------------------------------------------------
publicRoutes.get('/index.php', (c) => c.redirect('/', 301));
publicRoutes.get('/login.php', (c) => c.redirect('/login', 301));
publicRoutes.get('/logout.php', (c) => c.redirect('/login', 301));
publicRoutes.get('/dashboard.php', (c) => c.redirect('/dashboard', 301));
publicRoutes.get('/admin.php', (c) => c.redirect('/admin', 301));
publicRoutes.get('/share.php', (c) => {
  const t = c.req.query('token');
  return t ? c.redirect(`/share/${encodeURIComponent(t)}`, 301) : c.redirect('/', 301);
});
publicRoutes.get('/scope.php', (c) => {
  const t = c.req.query('token');
  return c.req.query('mode') === 'share' && t ? c.redirect(`/share/${encodeURIComponent(t)}`, 301) : c.redirect('/', 301);
});
