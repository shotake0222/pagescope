import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import bcrypt from 'bcryptjs';
import type { AppEnv, Env, MemberRow, UserRow } from '../env';
import { nowSec, randomHex, safeEqual, sha256Hex } from './util';

const enc = new TextEncoder();

// ---------------------------------------------------------------------------
// パスワードハッシュ（PBKDF2-SHA256）
// 反復回数は wrangler.jsonc の PASSWORD_HASH_ITERATIONS で設定します。
//   ・Workers 無料プラン（1リクエストの CPU 時間 10ms）: 20000（約 3.5ms）
//   ・Workers Paid プラン: 100000（Workers の上限・約 17ms）を推奨
// 回数を上げると、既存ユーザーは次回ログイン時に自動で新しい回数へ切り替わります。
// 旧 PHP 版の bcrypt ($2y$...) もログイン時に検証し、成功したら PBKDF2 へ自動移行します。
// ---------------------------------------------------------------------------
const DEFAULT_ITER = 20_000;
const MAX_ITER = 100_000; // Workers の Web Crypto が受け付ける上限

export function hashIterations(env: Pick<Env, 'PASSWORD_HASH_ITERATIONS'>): number {
  const n = Math.floor(Number(env.PASSWORD_HASH_ITERATIONS));
  return Number.isFinite(n) && n >= 10_000 ? Math.min(n, MAX_ITER) : DEFAULT_ITER;
}

function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function hashPassword(env: Pick<Env, 'PASSWORD_HASH_ITERATIONS'>, password: string): Promise<string> {
  const iter = hashIterations(env);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iter);
  return `pbkdf2$${iter}$${b64(salt)}$${b64(hash)}`;
}

/** @returns ok: 一致したか / needsRehash: 旧形式なので再ハッシュすべきか */
export async function verifyPassword(
  env: Pick<Env, 'PASSWORD_HASH_ITERATIONS'>,
  password: string,
  stored: string,
): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (stored.startsWith('pbkdf2$')) {
    const [, iterStr, saltB64, hashB64] = stored.split('$');
    const iter = Number(iterStr);
    if (!Number.isFinite(iter) || iter < 1 || iter > MAX_ITER || !saltB64 || !hashB64) return { ok: false, needsRehash: false };
    const hash = await pbkdf2(password, unb64(saltB64), iter);
    return { ok: safeEqual(b64(hash), hashB64), needsRehash: iter < hashIterations(env) };
  }
  if (/^\$2[aby]\$/.test(stored)) {
    // PHP の $2y$ は $2b$ と同一アルゴリズム
    const ok = await bcrypt.compare(password, stored.replace(/^\$2y\$/, '$2b$'));
    return { ok, needsRehash: true };
  }
  // 平文パスワードの照合（旧 login.php にあった抜け道）は廃止しました
  return { ok: false, needsRehash: false };
}

// ---------------------------------------------------------------------------
// セッション（D1 に SHA-256 化したトークンを保存 / Cookie は HttpOnly + Secure）
// ---------------------------------------------------------------------------
export const USER_COOKIE = 'ps_session';
export const ADMIN_COOKIE = 'ps_admin';
const USER_TTL = 60 * 60 * 24 * 30; // 30日
const ADMIN_TTL = 60 * 60 * 12; // 12時間

function cookieOpts(c: Context, maxAge: number) {
  const secure = new URL(c.req.url).protocol === 'https:';
  return { httpOnly: true, secure, sameSite: 'Lax' as const, path: '/', maxAge };
}

export async function createSession(c: Context<AppEnv>, kind: 'user' | 'admin', userId: number | null, memberId: number | null = null) {
  const token = randomHex(32);
  const ttl = kind === 'admin' ? ADMIN_TTL : USER_TTL;
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, kind, expires_at, member_id) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, kind, nowSec() + ttl, memberId)
    .run();
  setCookie(c, kind === 'admin' ? ADMIN_COOKIE : USER_COOKIE, token, cookieOpts(c, ttl));
}

export async function destroySession(c: Context<AppEnv>, kind: 'user' | 'admin') {
  const name = kind === 'admin' ? ADMIN_COOKIE : USER_COOKIE;
  const token = getCookie(c, name);
  if (token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256Hex(token)).run();
  }
  deleteCookie(c, name, { path: '/' });
}

/** 契約者本人の全セッションを無効化（パスワード変更時など。メンバーのログインには影響しない） */
export async function destroyUserSessions(env: Env, userId: number) {
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND kind = 'user' AND member_id IS NULL").bind(userId).run();
}

export async function destroyMemberSessions(env: Env, memberId: number) {
  await env.DB.prepare('DELETE FROM sessions WHERE member_id = ?').bind(memberId).run();
}

async function loadSession(c: Context<AppEnv>): Promise<{ user: UserRow; member: MemberRow | null } | null> {
  const token = getCookie(c, USER_COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare(
    `SELECT u.*, s.member_id AS session_member_id FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.kind = 'user' AND s.expires_at > ?`,
  )
    .bind(await sha256Hex(token), nowSec())
    .first<UserRow & { session_member_id: number | null }>();
  if (!row) return null;
  if (!row.session_member_id) return { user: row, member: null };
  const member = await c.env.DB.prepare('SELECT * FROM members WHERE id = ? AND user_id = ?').bind(row.session_member_id, row.id).first<MemberRow>();
  return member ? { user: row, member } : null;
}

/** ログイン中の契約（メンバーでログインしている場合も契約者の行を返す） */
export async function getSessionUser(c: Context<AppEnv>): Promise<UserRow | null> {
  return (await loadSession(c))?.user ?? null;
}

export async function isAdmin(c: Context<AppEnv>): Promise<boolean> {
  const token = getCookie(c, ADMIN_COOKIE);
  if (!token) return false;
  const row = await c.env.DB.prepare(
    "SELECT 1 AS ok FROM sessions WHERE id = ? AND kind = 'admin' AND expires_at > ?",
  )
    .bind(await sha256Hex(token), nowSec())
    .first();
  return !!row;
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const s = await loadSession(c);
  if (!s) {
    if (c.req.path.startsWith('/api/')) return c.json({ error: 'ログインが必要です。' }, 401);
    return c.redirect('/login');
  }
  c.set('user', s.user);
  c.set('member', s.member);
  await next();
};

/** 契約・メンバー管理など、契約者本人だけができる操作 */
export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get('member')) return c.redirect('/settings?msg=owner_only');
  await next();
};

// ---------------------------------------------------------------------------
// CSRF 対策：POST 等は同一オリジンからのみ受け付ける（SameSite=Lax と併用）
// ---------------------------------------------------------------------------
export const sameOriginOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const m = c.req.method;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return next();
  const self = new URL(c.req.url).origin;
  const origin = c.req.header('origin');
  const referer = c.req.header('referer');
  const src = origin ?? (referer ? new URL(referer).origin : null);
  if (src !== self) return c.text('Forbidden (cross-origin request)', 403);
  await next();
};

// ---------------------------------------------------------------------------
// ログイン試行のレート制限（15分あたり10回）
// ---------------------------------------------------------------------------
const RL_WINDOW = 15 * 60;
const RL_MAX = 10;

export async function rateLimitHit(env: Env, key: string, max = RL_MAX, windowSec = RL_WINDOW): Promise<boolean> {
  const now = nowSec();
  const row = await env.DB.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
    .bind(key)
    .first<{ count: number; window_start: number }>();
  if (!row || now - row.window_start > windowSec) {
    await env.DB.prepare(
      'INSERT INTO login_attempts (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start',
    )
      .bind(key, now)
      .run();
    return false;
  }
  if (row.count >= max) return true;
  await env.DB.prepare('UPDATE login_attempts SET count = count + 1 WHERE key = ?').bind(key).run();
  return false;
}

export async function rateLimitReset(env: Env, key: string) {
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key).run();
}

export function clientIp(c: Context): string {
  return c.req.header('cf-connecting-ip') ?? 'local';
}
