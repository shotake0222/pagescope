-- 広告代理店向け機能（クライアント管理・訴求カルテ・表示リスクチェック・提出用レポート・メンバー）

-- クライアント（案件）
CREATE TABLE IF NOT EXISTS clients (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  name          TEXT    NOT NULL,
  industry      TEXT    NOT NULL DEFAULT 'other',  -- cosme | supplement | clinic | other
  memo          TEXT    NOT NULL DEFAULT '',
  comparison    TEXT,                              -- 訴求ギャップ分析（JSON）
  compared_at   INTEGER,
  monthly       INTEGER NOT NULL DEFAULT 1,        -- 1 = 毎月1日に提出用レポートを自動作成
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_clients_user ON clients(user_id, created_at DESC);

-- 監視対象の追加項目
ALTER TABLE watch_targets ADD COLUMN client_id       INTEGER REFERENCES clients(id) ON DELETE SET NULL;
ALTER TABLE watch_targets ADD COLUMN role            TEXT NOT NULL DEFAULT 'competitor'; -- competitor | own | partner
ALTER TABLE watch_targets ADD COLUMN profile         TEXT;                               -- 訴求カルテ（JSON）
ALTER TABLE watch_targets ADD COLUMN profiled_at     INTEGER;
ALTER TABLE watch_targets ADD COLUMN risk_check      INTEGER NOT NULL DEFAULT 0;         -- 1 = 表示リスクを確認する
ALTER TABLE watch_targets ADD COLUMN risk_checked_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_targets_client ON watch_targets(client_id);

-- 表示リスクの指摘と対応記録
CREATE TABLE IF NOT EXISTS risk_findings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id     INTEGER NOT NULL,
  rule          TEXT    NOT NULL DEFAULT 'ai',     -- 辞書ルールID または ai
  category      TEXT    NOT NULL,
  severity      TEXT    NOT NULL,                  -- high | medium | low
  quote         TEXT    NOT NULL,
  reason        TEXT    NOT NULL DEFAULT '',
  suggestion    TEXT    NOT NULL DEFAULT '',
  status        TEXT    NOT NULL DEFAULT 'open',   -- open | cleared（根拠確認済み） | gone（表示が消えた）
  note          TEXT    NOT NULL DEFAULT '',
  handled_by    TEXT    NOT NULL DEFAULT '',
  first_seen_at INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  share_token   TEXT,                              -- 検知時点の記録（diff_histories）
  FOREIGN KEY (target_id) REFERENCES watch_targets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_risk_target ON risk_findings(target_id, status);

-- クライアント提出用レポート（作成時点の内容を保存）
CREATE TABLE IF NOT EXISTS client_reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  client_id     INTEGER NOT NULL,
  period_start  INTEGER NOT NULL,
  period_end    INTEGER NOT NULL,
  headline      TEXT    NOT NULL DEFAULT '',
  summary       TEXT    NOT NULL DEFAULT '',
  data          TEXT    NOT NULL,                  -- 比較表・変更一覧・提案などのJSON
  staff_comment TEXT    NOT NULL DEFAULT '',
  share_token   TEXT    NOT NULL UNIQUE,
  auto          INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_creports_client ON client_reports(client_id, created_at DESC);

-- 提出物に載せる自社ブランド
ALTER TABLE users ADD COLUMN logo_key    TEXT;
ALTER TABLE users ADD COLUMN brand_color TEXT NOT NULL DEFAULT '#0f766e';

-- メンバー（1契約を複数人で使う）
CREATE TABLE IF NOT EXISTS members (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT    NOT NULL DEFAULT '',
  password_hash TEXT    NOT NULL,
  last_login_at INTEGER,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_members_user ON members(user_id);
ALTER TABLE sessions ADD COLUMN member_id INTEGER REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE password_resets ADD COLUMN member_id INTEGER REFERENCES members(id) ON DELETE CASCADE;
