import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv, ClientReportRow, ClientRow, RiskRow } from '../env';
import { getSessionUser, rateLimitHit, requireUser } from '../lib/auth';
import { buildMatrix, createClientReport, loadClientTargets, parseReportData, previousMonth, refreshGap } from '../lib/client-report';
import { discoverPages } from '../lib/discover';
import { checkSlot } from '../lib/domains';
import { FetchError } from '../lib/extract';
import { parseGap } from '../lib/gemini';
import { reanalyzeTarget } from '../lib/patrol';
import { getPlan } from '../lib/plans';
import { normalizeIndustry, SEVERITY_LABEL } from '../lib/risks';
import { formatJst, normalizeUrl, nowSec } from '../lib/util';
import { ClientPage, ClientsPage, type ClientCard, type RecentChange } from '../views/clients';
import { MessagePage } from '../views/misc';
import { ClientReportPage, SAMPLE_REPORT } from '../views/client-report';
import { RisksPage, type RiskListRow } from '../views/risks';
import { normalizeRole, ownClientId } from './app';

export const clientRoutes = new Hono<AppEnv>();
for (const p of ['/clients', '/clients/*', '/risks', '/risks/*', '/api/discover', '/api/analyze/*']) clientRoutes.use(p, requireUser);

const RISK_COUNT = "(SELECT COUNT(*) FROM risk_findings r JOIN watch_targets t ON t.id = r.target_id WHERE t.client_id = c.id AND r.status = 'open')";

async function ownClient(c: Context<AppEnv>): Promise<ClientRow | null> {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return null;
  return c.env.DB.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').bind(id, c.get('user').id).first<ClientRow>();
}

// ---------------------------------------------------------------------------
// クライアント一覧・作成
// ---------------------------------------------------------------------------
clientRoutes.get('/clients', async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare(
    `SELECT c.*, ${RISK_COUNT} AS open_risks,
       (SELECT COUNT(*) FROM watch_targets t WHERE t.client_id = c.id) AS pages,
       (SELECT COUNT(*) FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id WHERE t.client_id = c.id AND h.is_baseline = 0 AND h.detected_at >= ?) AS changes,
       (SELECT MAX(created_at) FROM client_reports r WHERE r.client_id = c.id) AS last_report_at
     FROM clients c WHERE c.user_id = ? ORDER BY c.created_at DESC`,
  )
    .bind(nowSec() - 30 * 86400, user.id)
    .all<ClientCard>();
  c.header('Cache-Control', 'no-store');
  return c.html(<ClientsPage email={(c.get('member') ?? user).email} contractUntil={user.contract_until} clients={results} flash={c.req.query('msg')} />);
});

clientRoutes.post('/clients', async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  const name = String(body.name ?? '').trim().slice(0, 100);
  if (!name) return c.redirect('/clients?msg=name');
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM clients WHERE user_id = ?').bind(user.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= 100) return c.redirect('/clients?msg=limit');
  const row = await c.env.DB.prepare('INSERT INTO clients (user_id, name, industry, in_house) VALUES (?, ?, ?, ?) RETURNING id').bind(user.id, name, normalizeIndustry(body.industry), body.kind === 'own' ? 1 : 0).first<{ id: number }>();
  return c.redirect(`/clients/${row!.id}?msg=created`);
});

// ---------------------------------------------------------------------------
// クライアント詳細
// ---------------------------------------------------------------------------
clientRoutes.get('/clients/:id', async (c) => {
  const user = c.get('user');
  const client = await ownClient(c);
  if (!client) return c.redirect('/clients');
  const [targets, { results: changes }, { results: reports }, { results: risks }, { results: loose }] = await Promise.all([
    loadClientTargets(c.env, client.id),
    c.env.DB.prepare(
      `SELECT h.target_id, h.detected_at, h.ai_importance, h.ai_summary, h.prices_before, h.prices_after, h.keyword_hits, h.share_token, t.target_name
       FROM diff_histories h JOIN watch_targets t ON t.id = h.target_id WHERE t.client_id = ? AND h.is_baseline = 0 ORDER BY h.detected_at DESC LIMIT 8`,
    )
      .bind(client.id)
      .all<RecentChange>(),
    c.env.DB.prepare('SELECT * FROM client_reports WHERE client_id = ? ORDER BY created_at DESC LIMIT 24').bind(client.id).all<ClientReportRow>(),
    c.env.DB.prepare(
      "SELECT r.severity, COUNT(*) AS n FROM risk_findings r JOIN watch_targets t ON t.id = r.target_id WHERE t.client_id = ? AND r.status = 'open' GROUP BY r.severity",
    )
      .bind(client.id)
      .all<{ severity: string; n: number }>(),
    c.env.DB.prepare('SELECT id, target_name FROM watch_targets WHERE user_id = ? AND client_id IS NULL ORDER BY target_name').bind(user.id).all<{ id: number; target_name: string }>(),
  ]);
  c.header('Cache-Control', 'no-store');
  return c.html(
    <ClientPage
      email={(c.get('member') ?? user).email}
      contractUntil={user.contract_until}
      client={client}
      targets={targets}
      matrix={buildMatrix(targets)}
      gap={parseGap(client.comparison)}
      changes={changes}
      reports={reports}
      riskCounts={Object.fromEntries(risks.map((r) => [r.severity, r.n]))}
      loose={loose}
      brandReady={!!user.company_name}
      flash={c.req.query('msg')}
      added={Number(c.req.query('n')) || 0}
      skipped={Number(c.req.query('s')) || 0}
    />,
  );
});

clientRoutes.post('/clients/:id', async (c) => {
  const client = await ownClient(c);
  if (!client) return c.redirect('/clients');
  const body = await c.req.parseBody();
  const name = String(body.name ?? '').trim().slice(0, 100) || client.name;
  await c.env.DB.prepare('UPDATE clients SET name = ?, industry = ?, memo = ?, monthly = ?, in_house = ? WHERE id = ?')
    .bind(name, normalizeIndustry(body.industry), String(body.memo ?? '').slice(0, 2000), body.monthly ? 1 : 0, body.kind === 'own' ? 1 : 0, client.id)
    .run();
  return c.redirect(`/clients/${client.id}?msg=saved`);
});

clientRoutes.post('/clients/:id/delete', async (c) => {
  const client = await ownClient(c);
  if (!client) return c.redirect('/clients');
  // 監視対象と履歴は残し、所属だけ外す
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE watch_targets SET client_id = NULL WHERE client_id = ?').bind(client.id),
    c.env.DB.prepare('DELETE FROM clients WHERE id = ?').bind(client.id),
  ]);
  return c.redirect('/clients?msg=deleted');
});

clientRoutes.post('/clients/:id/assign', async (c) => {
  const client = await ownClient(c);
  if (!client) return c.redirect('/clients');
  const body = await c.req.parseBody();
  const role = normalizeRole(body.role);
  await c.env.DB.prepare('UPDATE watch_targets SET client_id = ?, role = ?, risk_check = MAX(risk_check, ?) WHERE id = ? AND user_id = ?')
    .bind(client.id, role, role === 'competitor' ? 0 : 1, Number(body.target_id) || 0, c.get('user').id)
    .run();
  return c.redirect(`/clients/${client.id}?msg=assigned`);
});

// まとめて登録（1行に1件。「名前,URL」または URL だけ）
clientRoutes.post('/clients/:id/bulk', async (c) => {
  const user = c.get('user');
  const client = await ownClient(c);
  if (!client) return c.redirect('/clients');
  const body = await c.req.parseBody();
  const role = normalizeRole(body.role);
  const plan = getPlan(user.plan_type);
  const { results } = await c.env.DB.prepare('SELECT target_url FROM watch_targets WHERE user_id = ?').bind(user.id).all<{ target_url: string }>();
  const urls = results.map((r) => r.target_url);
  const stmts: D1PreparedStatement[] = [];
  let skipped = 0;
  for (const line of String(body.lines ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 50)) {
    const m = line.match(/https?:\/\/\S+/);
    const url = m ? normalizeUrl(m[0].replace(/[,、"]+$/, '')) : null;
    if (!m || !url || urls.includes(url) || checkSlot(plan, urls, url) !== 'ok') {
      skipped++;
      continue;
    }
    const name = line.slice(0, m.index).replace(/[\s,、\t]+$/, '').slice(0, 120) || new URL(url).hostname;
    urls.push(url);
    stmts.push(
      c.env.DB.prepare('INSERT INTO watch_targets (user_id, target_url, target_name, client_id, role, risk_check) VALUES (?, ?, ?, ?, ?, ?)').bind(user.id, url, name, client.id, role, role === 'competitor' ? 0 : 1),
    );
  }
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.redirect(`/clients/${client.id}?msg=bulk&n=${stmts.length}&s=${skipped}`);
});

// ページ候補の自動検出（トップページのリンクから、料金・LP・キャンペーンなどを探す）
clientRoutes.post('/api/discover', async (c) => {
  if (await rateLimitHit(c.env, `discover:${c.get('user').id}`, 20, 600)) return c.json({ ok: false, error: '短時間に実行しすぎています。数分おいてから再度お試しください。' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as { url?: string };
  const url = normalizeUrl(String(body.url ?? ''));
  if (!url) return c.json({ ok: false, error: 'URLを入力してください（https:// から始まるもの）。' });
  try {
    return c.json({ ok: true, pages: await discoverPages(url) });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof FetchError ? e.message : 'ページを取得できませんでした。' });
  }
});

// 訴求カルテ・表示チェックの再分析（1件）
clientRoutes.post('/api/analyze/:id', async (c) => {
  const user = c.get('user');
  if (await rateLimitHit(c.env, `analyze:${user.id}`, 60, 86400)) return c.json({ ok: false, message: '再分析は1日60回までです。' }, 429);
  return c.json(await reanalyzeTarget(c.env, user.id, Number(c.req.param('id'))));
});

clientRoutes.post('/clients/:id/compare', async (c) => {
  const client = await ownClient(c);
  if (!client) return c.redirect('/clients');
  if (await rateLimitHit(c.env, `compare:${c.get('user').id}`, 20, 86400)) return c.redirect(`/clients/${client.id}?msg=ai_limit`);
  const cols = buildMatrix(await loadClientTargets(c.env, client.id));
  if (cols.filter((x) => x.profile).length < 2) return c.redirect(`/clients/${client.id}?msg=need_two`);
  const gap = await refreshGap(c.env, client, cols);
  return c.redirect(`/clients/${client.id}?msg=${gap ? 'compared' : 'ai_error'}#compare`);
});

// ---------------------------------------------------------------------------
// クライアント提出用レポート
// ---------------------------------------------------------------------------
clientRoutes.post('/clients/:id/reports', async (c) => {
  const user = c.get('user');
  const client = await ownClient(c);
  if (!client) return c.redirect('/clients');
  if (await rateLimitHit(c.env, `creport:${user.id}`, 20, 86400)) return c.redirect(`/clients/${client.id}?msg=ai_limit`);
  const body = await c.req.parseBody();
  const now = nowSec();
  const range = body.period === 'prev_month' ? previousMonth(now) : { start: now - 30 * 86400, end: now + 1 };
  const row = await createClientReport(c.env, user, client, range);
  if (!row) return c.redirect(`/clients/${client.id}?msg=no_targets`);
  return c.redirect(`/report/${row.share_token}`);
});

const NOT_FOUND = <MessagePage title="レポートが見つかりません" body="URLが間違っているか、すでに削除された可能性があります。" />;

clientRoutes.get('/report/:token', async (c) => {
  const token = c.req.param('token');
  if (token === 'sample') return c.html(<ClientReportPage {...SAMPLE_REPORT} isOwner={false} sample />);
  if (!/^[a-f0-9]{32}$/.test(token)) return c.html(NOT_FOUND, 404);
  const r = await c.env.DB.prepare(
    `SELECT r.*, u.company_name, u.logo_key, u.brand_color FROM client_reports r JOIN users u ON u.id = r.user_id WHERE r.share_token = ?`,
  )
    .bind(token)
    .first<ClientReportRow & { company_name: string; logo_key: string | null; brand_color: string }>();
  const data = r ? parseReportData(r.data) : null;
  if (!r || !data) return c.html(NOT_FOUND, 404);
  const viewer = await getSessionUser(c);
  c.header('X-Robots-Tag', 'noindex');
  c.header('Cache-Control', 'private, no-store');
  return c.html(
    <ClientReportPage
      r={r}
      data={data}
      brand={{ company: r.company_name, logoKey: r.logo_key, color: r.brand_color }}
      isOwner={viewer?.id === r.user_id}
      url={new URL(c.req.url).origin + `/report/${token}`}
      flash={c.req.query('msg')}
    />,
  );
});

async function ownReport(c: Context<AppEnv>): Promise<ClientReportRow | null> {
  const user = await getSessionUser(c);
  if (!user) return null;
  return c.env.DB.prepare('SELECT * FROM client_reports WHERE share_token = ? AND user_id = ?').bind(c.req.param('token'), user.id).first<ClientReportRow>();
}

clientRoutes.post('/report/:token', async (c) => {
  const r = await ownReport(c);
  if (!r) return c.redirect('/login');
  const body = await c.req.parseBody();
  await c.env.DB.prepare('UPDATE client_reports SET headline = ?, summary = ?, staff_comment = ? WHERE id = ?')
    .bind(String(body.headline ?? '').trim().slice(0, 120) || r.headline, String(body.summary ?? '').trim().slice(0, 2000), String(body.staff_comment ?? '').trim().slice(0, 3000), r.id)
    .run();
  return c.redirect(`/report/${r.share_token}?msg=saved`);
});

clientRoutes.post('/report/:token/delete', async (c) => {
  const r = await ownReport(c);
  if (!r) return c.redirect('/login');
  await c.env.DB.prepare('DELETE FROM client_reports WHERE id = ?').bind(r.id).run();
  return c.redirect(`/clients/${r.client_id}?msg=report_deleted`);
});

// ---------------------------------------------------------------------------
// 表示チェック（全クライアント横断）
// ---------------------------------------------------------------------------
const STATUS_LABEL: Record<string, string> = { open: '未対応', cleared: '根拠確認済み', gone: '表示なし（修正・終了）' };

clientRoutes.get('/risks', async (c) => {
  const user = c.get('user');
  const status = ['open', 'cleared', 'gone'].includes(String(c.req.query('status'))) ? String(c.req.query('status')) : 'open';
  const clientId = await ownClientId(c.env, user.id, c.req.query('client_id'));
  const params: (string | number)[] = [user.id, status];
  if (clientId) params.push(clientId);
  const [{ results: rows }, { results: counts }, { results: clients }, checked] = await Promise.all([
    c.env.DB.prepare(
      `SELECT r.*, t.target_name, t.target_url, t.role, t.risk_checked_at, c.name AS client_name FROM risk_findings r
       JOIN watch_targets t ON t.id = r.target_id LEFT JOIN clients c ON c.id = t.client_id
       WHERE t.user_id = ? AND r.status = ? ${clientId ? 'AND t.client_id = ?' : ''}
       ORDER BY CASE r.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, r.first_seen_at DESC LIMIT 200`,
    )
      .bind(...params)
      .all<RiskListRow>(),
    c.env.DB.prepare(
      `SELECT r.status, COUNT(*) AS n FROM risk_findings r JOIN watch_targets t ON t.id = r.target_id WHERE t.user_id = ? ${clientId ? 'AND t.client_id = ?' : ''} GROUP BY r.status`,
    )
      .bind(...(clientId ? [user.id, clientId] : [user.id]))
      .all<{ status: string; n: number }>(),
    c.env.DB.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY name').bind(user.id).all<ClientRow>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM watch_targets WHERE user_id = ? AND risk_check = 1').bind(user.id).first<{ n: number }>(),
  ]);
  c.header('Cache-Control', 'no-store');
  return c.html(
    <RisksPage
      email={(c.get('member') ?? user).email}
      contractUntil={user.contract_until}
      rows={rows}
      counts={Object.fromEntries(counts.map((r) => [r.status, r.n]))}
      clients={clients}
      clientId={clientId}
      status={status}
      checkedPages={checked?.n ?? 0}
      flash={c.req.query('msg')}
    />,
  );
});

clientRoutes.post('/risks/:id', async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  const status = body.status === 'open' ? 'open' : 'cleared';
  const note = String(body.note ?? '').trim().slice(0, 1000);
  const back = new URLSearchParams();
  if (body.view) back.set('status', String(body.view));
  if (body.client_id) back.set('client_id', String(body.client_id));
  // 「根拠確認済み」は、あとから説明できるように確認内容の記入を必須にする
  if (status === 'cleared' && !note) {
    back.set('msg', 'note');
    return c.redirect(`/risks?${back}`);
  }
  const who = c.get('member');
  await c.env.DB.prepare(
    `UPDATE risk_findings SET status = ?, note = ?, handled_by = ?, updated_at = ?
     WHERE id = ? AND status <> 'gone' AND target_id IN (SELECT id FROM watch_targets WHERE user_id = ?)`,
  )
    .bind(status, note, who ? who.name || who.email : user.email, nowSec(), Number(c.req.param('id')) || 0, user.id)
    .run();
  back.set('msg', status);
  return c.redirect(`/risks?${back}`);
});

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`; // 表計算ソフトで数式として実行されないようにする
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// 確認記録の出力（いつ・何を・誰が確認したか）
clientRoutes.get('/risks/export.csv', async (c) => {
  const user = c.get('user');
  const clientId = await ownClientId(c.env, user.id, c.req.query('client_id'));
  const { results } = await c.env.DB.prepare(
    `SELECT r.*, t.target_name, t.target_url, t.role, c.name AS client_name FROM risk_findings r
     JOIN watch_targets t ON t.id = r.target_id LEFT JOIN clients c ON c.id = t.client_id
     WHERE t.user_id = ? ${clientId ? 'AND t.client_id = ?' : ''} ORDER BY r.first_seen_at DESC LIMIT 5000`,
  )
    .bind(...(clientId ? [user.id, clientId] : [user.id]))
    .all<RiskRow & { target_name: string; target_url: string; client_name: string | null }>();
  const origin = new URL(c.req.url).origin;
  const rows = [
    ['商品・案件', 'ページ', 'URL', '分類', '優先度', '表示されていた文', '確認が必要な理由', '見直し案', '状態', '確認内容', '担当者', '最初に見つけた日時', '最終更新日時', '検知時点の記録'],
    ...results.map((r) => [
      r.client_name ?? '',
      r.target_name,
      r.target_url,
      r.category,
      SEVERITY_LABEL[r.severity] ?? r.severity,
      r.quote,
      r.reason,
      r.suggestion,
      STATUS_LABEL[r.status] ?? r.status,
      r.note,
      r.handled_by,
      formatJst(r.first_seen_at),
      formatJst(r.updated_at),
      r.share_token ? `${origin}/share/${r.share_token}` : '',
    ]),
  ];
  return c.body('\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'), 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="pagescope_risks_${formatJst(nowSec()).slice(0, 10).replace(/\//g, '')}.csv"`,
    'Cache-Control': 'no-store',
  });
});
