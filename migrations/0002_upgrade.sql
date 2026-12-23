-- PageScope 機能拡張（価格トラッキング・キーワードアラート・除外ルール・メール通知・週次AIレポート・契約管理）

-- 監視対象ごとの設定
ALTER TABLE watch_targets ADD COLUMN ignore_rules TEXT NOT NULL DEFAULT '';   -- 1行1ルール（部分一致 or /正規表現/）
ALTER TABLE watch_targets ADD COLUMN keywords     TEXT NOT NULL DEFAULT '';   -- 1行1キーワード
ALTER TABLE watch_targets ADD COLUMN paused       INTEGER NOT NULL DEFAULT 0; -- 1 = 自動パトロール停止中
ALTER TABLE watch_targets ADD COLUMN notify       INTEGER NOT NULL DEFAULT 1; -- 0 = この対象はメール通知しない
ALTER TABLE watch_targets ADD COLUMN public_token TEXT;                       -- クライアント共有ページのトークン
ALTER TABLE watch_targets ADD COLUMN last_prices  TEXT;                       -- 直近の価格一覧（JSON）
ALTER TABLE watch_targets ADD COLUMN check_count  INTEGER NOT NULL DEFAULT 0; -- これまでのチェック回数
CREATE UNIQUE INDEX IF NOT EXISTS idx_targets_public ON watch_targets(public_token);

-- 検知履歴の付加情報
ALTER TABLE diff_histories ADD COLUMN prices_before TEXT;  -- JSON
ALTER TABLE diff_histories ADD COLUMN prices_after  TEXT;  -- JSON
ALTER TABLE diff_histories ADD COLUMN keyword_hits  TEXT;  -- JSON {"appeared":[],"disappeared":[]}
ALTER TABLE diff_histories ADD COLUMN notified_at   INTEGER;

-- ユーザーの通知設定・契約情報
ALTER TABLE users ADD COLUMN company_name   TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN notify_mode    TEXT NOT NULL DEFAULT 'important'; -- all | important | off
ALTER TABLE users ADD COLUMN notify_emails  TEXT NOT NULL DEFAULT '';          -- 追加の通知先（カンマ区切り）
ALTER TABLE users ADD COLUMN weekly_email   INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN contract_until INTEGER;                           -- 契約期限（UNIX 秒）
ALTER TABLE users ADD COLUMN last_login_at  INTEGER;

-- 週次AIレポート
CREATE TABLE IF NOT EXISTS weekly_reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  period_start  INTEGER NOT NULL,
  period_end    INTEGER NOT NULL,
  change_count  INTEGER NOT NULL DEFAULT 0,
  headline      TEXT    NOT NULL DEFAULT '',
  summary       TEXT    NOT NULL DEFAULT '',
  highlights    TEXT,                        -- JSON 配列
  actions       TEXT,                        -- JSON 配列
  share_token   TEXT    NOT NULL UNIQUE,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_weekly_user ON weekly_reports(user_id, created_at DESC);
