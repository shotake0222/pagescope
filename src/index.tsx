/**
 * PageScope — Cloudflare Workers 版エントリーポイント
 *   fetch     : Web 画面 / API（Hono）
 *   scheduled : Cron Trigger による自動パトロール
 */
import { freeAiReady } from './lib/ai';
import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { hashIterations, sameOriginOnly } from './lib/auth';
import { runScheduledPatrol } from './lib/patrol';
import { runMonthlyReports } from './lib/client-report';
import { runWeeklyReports } from './lib/weekly';
import { ensureSchema, schemaStatus } from './lib/schema';
import { randomHex } from './lib/util';
import { adminRoutes } from './routes/admin';
import { appRoutes } from './routes/app';
import { clientRoutes } from './routes/clients';
import { reportRoutes } from './routes/reports';
import { targetRoutes } from './routes/targets';
import { publicRoutes } from './routes/public';
import { MessagePage } from './views/misc';

// 注意: エントリーファイルからは handler 以外を export できない
/**
 * 週次AIレポートは専用の Cron を使わず、10分ごとの自動パトロールに相乗りする
 * （Workers 無料プランは Cron Trigger がアカウント全体で5個までのため）。
 * 月曜 9:00〜23:59（JST）の各回で、まだ今週分がないユーザーを少しずつ処理する。
 */
const WEEKLY_BATCH = 5;
function isWeeklyWindow(scheduledTimeMs: number): boolean {
  const jst = new Date(scheduledTimeMs + 9 * 3600 * 1000);
  return jst.getUTCDay() === 1 && jst.getUTCHours() >= 9;
}

/** クライアント提出用の月次レポート：毎月1〜3日の 9:00（JST）以降、先月分がまだのクライアントを少しずつ処理する */
const MONTHLY_BATCH = 2;
function isMonthlyWindow(scheduledTimeMs: number): boolean {
  const jst = new Date(scheduledTimeMs + 9 * 3600 * 1000);
  return jst.getUTCDate() <= 3 && jst.getUTCHours() >= 9;
}

const app = new Hono<AppEnv>();

// セキュリティヘッダー
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'DENY');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
});

// 稼働確認（テーブルの有無・必須設定の登録状況。値そのものは返さない）
app.get('/healthz', async (c) => {
  await ensureSchema(c.env).catch(() => undefined);
  const db = await schemaStatus(c.env);
  return c.json(
    {
      ok: db.ok,
      database: db.ok ? 'ok' : db.error ? `接続エラー: ${db.error}` : `テーブル未作成: ${db.missing.join(', ')}`,
      admin_configured: !!c.env.ADMIN_USER && !!c.env.ADMIN_PASSWORD,
      gemini_configured: !!c.env.GEMINI_API_KEY,
      free_ai_configured: freeAiReady(c.env),
      mail_configured: !!c.env.RESEND_API_KEY,
      password_hash_iterations: hashIterations(c.env),
    },
    db.ok ? 200 : 503,
  );
});

// テーブルが無ければ自動作成（マイグレーションの実行漏れ対策）
app.use('*', async (c, next) => {
  await ensureSchema(c.env);
  await next();
});
app.use('*', sameOriginOnly);

app.route('/', publicRoutes);
app.route('/', appRoutes);
app.route('/', targetRoutes);
app.route('/', reportRoutes);
app.route('/', clientRoutes);
app.route('/', adminRoutes);

app.notFound((c) => c.html(<MessagePage title="ページが見つかりません" body="URLが間違っているか、ページが移動した可能性があります。" />, 404));
app.onError((err, c) => {
  // `npx wrangler tail` やダッシュボードのログで、この ID から原因を探せます
  const id = randomHex(4);
  console.error(`[error ${id}] ${c.req.method} ${new URL(c.req.url).pathname}:`, err);
  return c.html(
    <MessagePage
      title="エラーが発生しました"
      body={`時間をおいて再度お試しください。解決しない場合は運営までお問い合わせください。（エラーID: ${id}）`}
    />,
    500,
  );
});

export default {
  // 本番（静的アセット併用時）は fetch が必ず Promise を返す必要があるため async で包む
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if ((url.hostname === 'pagescope.straid-nfc-companion.workers.dev' || url.hostname === 'www.page-scope.com') && (request.method === 'GET' || request.method === 'HEAD') && !url.pathname.startsWith('/api/')) {
      url.protocol = 'https:';
      url.hostname = 'page-scope.com';
      return Response.redirect(url.toString(), 301);
    }
    return app.fetch(request, env, ctx);
  },
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const weekly = isWeeklyWindow(event.scheduledTime);
    const monthly = isMonthlyWindow(event.scheduledTime);
    ctx.waitUntil(
      ensureSchema(env).then(async () => {
        await runScheduledPatrol(env);
        if (weekly) await runWeeklyReports(env, WEEKLY_BATCH);
        if (monthly) await runMonthlyReports(env, Math.floor(event.scheduledTime / 1000), MONTHLY_BATCH);
      }),
    );
  },
} satisfies ExportedHandler<Env>;
