-- サービス全体の設定（管理画面から変更）
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- AIの利用量（日付は UTC。Workers AI の無料枠が UTC 0時＝日本時間 9時に戻るため）
CREATE TABLE IF NOT EXISTS ai_usage (
  day           TEXT    NOT NULL,
  model         TEXT    NOT NULL,
  calls         INTEGER NOT NULL DEFAULT 0,
  fails         INTEGER NOT NULL DEFAULT 0,
  neurons       REAL    NOT NULL DEFAULT 0,
  PRIMARY KEY (day, model)
);
