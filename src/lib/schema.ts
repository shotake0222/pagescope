/**
 * スキーマの自動適用
 * 本番では GitHub Actions が `wrangler d1 migrations apply` を実行してからデプロイしますが、
 * 手動デプロイでマイグレーションを忘れた場合に備えて、最初のアクセス時に未適用の
 * migrations/*.sql を適用します。適用済みの記録は wrangler と同じ d1_migrations テーブルに残すため、
 * 後から `npm run db:migrate:remote` を実行しても二重に適用されることはありません。
 */
import type { Env } from '../env';
import M0001 from '../../migrations/0001_init.sql';
import M0002 from '../../migrations/0002_upgrade.sql';
import M0003 from '../../migrations/0003_agency.sql';
import M0004 from '../../migrations/0004_in_house.sql';
import M0005 from '../../migrations/0005_ai.sql';

const MIGRATIONS: { name: string; sql: string }[] = [
  { name: '0001_init.sql', sql: M0001 },
  { name: '0002_upgrade.sql', sql: M0002 },
  { name: '0003_agency.sql', sql: M0003 },
  { name: '0004_in_house.sql', sql: M0004 },
  { name: '0005_ai.sql', sql: M0005 },
];

const REQUIRED_TABLES = ['users', 'sessions', 'watch_targets', 'diff_histories', 'password_resets', 'login_attempts', 'weekly_reports', 'clients', 'risk_findings', 'client_reports', 'members', 'app_settings', 'ai_usage'];

const INIT_TABLES = ['users', 'sessions', 'watch_targets', 'diff_histories', 'password_resets', 'login_attempts'];

let ready: Promise<void> | null = null;

export function splitStatements(sql: string): string[] {
  return sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function missingTables(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${REQUIRED_TABLES.map(() => '?').join(',')})`,
  )
    .bind(...REQUIRED_TABLES)
    .all<{ name: string }>();
  const found = new Set(results.map((r) => r.name));
  return REQUIRED_TABLES.filter((t) => !found.has(t));
}

async function applyPending(env: Env): Promise<void> {
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)',
  ).run();
  const { results } = await env.DB.prepare('SELECT name FROM d1_migrations').all<{ name: string }>();
  const applied = new Set(results.map((r) => r.name));
  const missing = await missingTables(env);

  for (const m of MIGRATIONS) {
    // 0001 は過去に自動作成され記録だけ無い場合があるので、テーブルが揃っていれば記録のみ追加
    if (applied.has(m.name)) continue;
    if (m.name === '0001_init.sql' && !missing.some((t) => INIT_TABLES.includes(t))) {
      await env.DB.prepare('INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)').bind(m.name).run();
      continue;
    }
    console.warn(`[schema] 未適用のマイグレーションを適用します: ${m.name}`);
    for (const stmt of splitStatements(m.sql)) {
      try {
        await env.DB.prepare(stmt).run();
      } catch (e) {
        // 途中まで適用済み（列が既にある等）の場合は続行
        if (!/duplicate column|already exists/i.test((e as Error).message)) throw e;
      }
    }
    await env.DB.prepare('INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)').bind(m.name).run();
  }
}

/** isolate ごとに 1 回だけ確認する（失敗したら次のリクエストで再試行） */
export function ensureSchema(env: Env): Promise<void> {
  if (!ready) {
    ready = applyPending(env).catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

/** /healthz 用の診断 */
export async function schemaStatus(env: Env): Promise<{ ok: boolean; missing: string[]; error?: string }> {
  try {
    const missing = await missingTables(env);
    return { ok: missing.length === 0, missing };
  } catch (e) {
    return { ok: false, missing: REQUIRED_TABLES, error: (e as Error).message };
  }
}
