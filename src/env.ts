export interface Env {
  DB: D1Database;
  SCREENSHOTS: R2Bucket;
  ASSETS: Fetcher;
  /** 無料枠のあるAI（Cloudflare Workers AI） */
  AI?: Ai;

  APP_URL: string;
  GEMINI_MODEL: string;
  /** 無料AIを1日に使う上限（Neurons）。無料枠は10,000 */
  FREE_AI_DAILY_NEURONS?: string;
  /** 無料AIのモデル（カンマ区切り。空なら既定） */
  FREE_AI_MODELS?: string;
  PATROL_BATCH_SIZE: string;
  MAIL_FROM: string;
  FORMSPREE_ID: string;
  PASSWORD_HASH_ITERATIONS?: string;
  // 運営者情報（利用規約・特商法表記に表示。OPERATOR_NAME が空なら特商法ページは非表示）
  OPERATOR_NAME?: string;
  OPERATOR_REPRESENTATIVE?: string;
  OPERATOR_ADDRESS?: string;
  OPERATOR_PHONE?: string;
  OPERATOR_EMAIL?: string;

  // secrets
  GEMINI_API_KEY?: string;
  ADMIN_USER?: string;
  ADMIN_PASSWORD?: string;
  PAGESPEED_API_KEY?: string;
  RESEND_API_KEY?: string;

  // テスト用（通常は未設定）: 外部 API の接続先を差し替える
  GEMINI_API_BASE?: string;
  WORKERS_AI_BASE?: string;
  PAGESPEED_API_BASE?: string;
  RESEND_API_BASE?: string;
}

export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  plan_type: string;
  admin_memo: string | null;
  slack_webhook_url: string | null; // 旧版の列（未使用）
  created_at: number;
  company_name: string;
  notify_mode: 'all' | 'important' | 'off' | string;
  notify_emails: string;
  weekly_email: number;
  contract_until: number | null;
  last_login_at: number | null;
  logo_key: string | null;
  brand_color: string;
}

export interface MemberRow {
  id: number;
  user_id: number;
  email: string;
  name: string;
  password_hash: string;
  last_login_at: number | null;
  created_at: number;
}

export interface ClientRow {
  id: number;
  user_id: number;
  name: string;
  industry: string;
  memo: string;
  comparison: string | null;
  compared_at: number | null;
  monthly: number;
  /** 1 = 自社の商品、0 = 取引先 */
  in_house: number;
  created_at: number;
}

export interface RiskRow {
  id: number;
  target_id: number;
  rule: string;
  category: string;
  severity: string;
  quote: string;
  reason: string;
  suggestion: string;
  status: 'open' | 'cleared' | 'gone' | string;
  note: string;
  handled_by: string;
  first_seen_at: number;
  updated_at: number;
  share_token: string | null;
}

export interface ClientReportRow {
  id: number;
  user_id: number;
  client_id: number;
  period_start: number;
  period_end: number;
  headline: string;
  summary: string;
  data: string;
  staff_comment: string;
  share_token: string;
  auto: number;
  created_at: number;
}

export interface TargetRow {
  id: number;
  user_id: number;
  target_url: string;
  target_name: string;
  selector: string;
  last_content: string | null;
  last_hash: string | null;
  last_checked_at: number | null;
  last_changed_at: number | null;
  last_error: string | null;
  created_at: number;
  ignore_rules: string;
  keywords: string;
  paused: number;
  notify: number;
  public_token: string | null;
  last_prices: string | null;
  check_count: number;
  client_id: number | null;
  role: 'competitor' | 'own' | 'partner' | string;
  profile: string | null;
  profiled_at: number | null;
  risk_check: number;
  risk_checked_at: number | null;
}

export interface HistoryRow {
  id: number;
  target_id: number;
  old_content: string;
  new_content: string;
  ai_summary: string | null;
  ai_importance: string | null;
  ai_tags: string | null;
  screenshot_key: string | null;
  share_token: string;
  is_baseline: number;
  added_chars: number;
  removed_chars: number;
  detected_at: number;
  prices_before: string | null;
  prices_after: string | null;
  keyword_hits: string | null;
  notified_at: number | null;
}

export interface WeeklyReportRow {
  id: number;
  user_id: number;
  period_start: number;
  period_end: number;
  change_count: number;
  headline: string;
  summary: string;
  highlights: string | null;
  actions: string | null;
  share_token: string;
  created_at: number;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: UserRow;
    /** メンバーとしてログインしている場合のみ。契約者本人なら null */
    member: MemberRow | null;
  };
};
