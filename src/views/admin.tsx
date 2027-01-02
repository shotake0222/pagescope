import { AI_MODES, type AiMode, type AiUsageRow } from '../lib/ai';
import type { FC } from 'hono/jsx';
import { countDomains } from '../lib/domains';
import { PLANS, PLAN_IDS, normalizePlanId } from '../lib/plans';
import { formatJst } from '../lib/util';
import { Layout } from './layout';

export interface AdminUserRow {
  id: number;
  email: string;
  plan_type: string;
  admin_memo: string | null;
  created_at: number;
  company_name: string;
  contract_until: number | null;
  last_login_at: number | null;
  target_count: number;
  target_urls: string | null;
  client_count: number;
  week_changes: number;
  last_detected_at: number | null;
}

export interface AdminStats {
  targets: number;
  active_targets: number;
  histories: number;
  week_changes: number;
  errors: number;
  weekly_reports: number;
  active_users: number;
}

export interface AdminErrorRow {
  id: number;
  target_name: string;
  target_url: string;
  last_error: string;
  last_checked_at: number | null;
  email: string;
}

/** UNIX 秒 → <input type="date"> 用の "YYYY-MM-DD"（JST） */
function dateValue(sec: number | null): string {
  return sec ? formatJst(sec).slice(0, 10).replace(/\//g, '-') : '';
}

const inputCls = 'w-full bg-slate-950 border border-slate-700/50 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-emerald-500';

interface AiPanelProps {
  mode: AiMode;
  usage: AiUsageRow[];
  limit: number;
  gemini: boolean;
  free: boolean;
}

const AiPanel: FC<{ ai: AiPanelProps; test?: { name: string; ok: boolean; detail: string }[] }> = ({ ai, test }) => {
  const isFree = (u: AiUsageRow) => u.model.startsWith('@cf/');
  const used = ai.usage.filter(isFree).reduce((n, u) => n + u.neurons, 0);
  const calls = (rows: AiUsageRow[]) => `成功 ${rows.reduce((n, u) => n + u.calls - u.fails, 0)}回・失敗 ${rows.reduce((n, u) => n + u.fails, 0)}回`;
  const pct = ai.limit > 0 ? Math.min(100, Math.round((used / ai.limit) * 100)) : 100;
  return (
    <section id="ai" class="mb-6 p-6 bg-slate-900/40 border border-slate-800 rounded-2xl">
      <h2 class="text-sm font-bold text-white mb-4">AIの設定</h2>
      <div class="grid md:grid-cols-2 gap-6">
        <form method="post" action="/admin/ai" class="space-y-3">
          {AI_MODES.map((m) => (
            <label class="flex gap-3 items-start text-sm cursor-pointer">
              <input type="radio" name="mode" value={m.id} checked={ai.mode === m.id} class="mt-1" />
              <span>
                <span class="font-bold text-slate-100">{m.label}</span>
                <span class="block text-xs text-slate-400">{m.note}</span>
              </span>
            </label>
          ))}
          <button class="text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2 rounded-lg">設定を保存</button>
        </form>
        <div class="text-xs text-slate-300 space-y-3">
          <p>
            <span class="font-bold text-slate-100">Gemini</span>　{ai.gemini ? `本日 ${calls(ai.usage.filter((u) => !isFree(u)))}` : 'APIキーが未登録です'}
          </p>
          <div>
            <p>
              <span class="font-bold text-slate-100">無料AI</span>　{ai.free ? `本日 ${calls(ai.usage.filter(isFree))}` : '未設定です'}
            </p>
            <div class="h-2 bg-slate-800 rounded-full mt-2 overflow-hidden">
              <div class="h-full bg-emerald-500" style={`width:${pct}%`}></div>
            </div>
            <p class="text-slate-400 mt-1">
              1日の上限の{pct}%を使用（{Math.round(used).toLocaleString('ja-JP')} / {ai.limit.toLocaleString('ja-JP')} Neurons）。毎日 朝9時に戻ります。
            </p>
          </div>
          <form method="post" action="/admin/ai/test">
            <button class="text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2 rounded-lg">両方のAIを動作テスト</button>
          </form>
          {test && (
            <ul class="space-y-2">
              {test.map((t) => (
                <li class={`p-3 rounded-lg border break-words ${t.ok ? 'border-emerald-500/30 text-emerald-300' : 'border-red-500/30 text-red-300'}`}>
                  <span class="font-bold">{t.name}：{t.ok ? '動作しました' : '動作しませんでした'}</span>
                  <span class="block mt-1">{t.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
};

export const AdminPage: FC<{
  users: AdminUserRow[];
  message?: string;
  error?: string;
  generatedPassword?: string;
  stats: AdminStats;
  errors: AdminErrorRow[];
  now: number;
  ai: AiPanelProps;
  aiTest?: { name: string; ok: boolean; detail: string }[];
}> = (p) => {
  const byPlan = PLAN_IDS.map((id) => ({ id, n: p.users.filter((u) => normalizePlanId(u.plan_type) === id).length }));
  const isActive = (u: AdminUserRow) => !u.contract_until || u.contract_until >= p.now;
  const mrr = p.users.filter(isActive).reduce((sum, u) => sum + PLANS[normalizePlanId(u.plan_type)].monthly, 0);
  const expiring = p.users.filter((u) => u.contract_until && u.contract_until - p.now <= 14 * 86400);

  return (
    <Layout title="PageScope 運営管理画面" noindex bodyClass="bg-slate-950 text-slate-100 antialiased p-4 sm:p-8">
      <div class="max-w-7xl mx-auto">
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-800 pb-6 mb-8 gap-4">
          <div>
            <h1 class="text-2xl font-bold text-white flex items-center gap-2">
              🛡️ PageScope <span class="text-xs bg-red-500/20 text-red-400 border border-red-500/30 px-2 py-0.5 rounded-full font-mono">ADMIN</span>
            </h1>
            <p class="text-xs text-slate-400 mt-1">アカウント発行・契約管理・稼働状況の確認を行います。</p>
          </div>
          <div class="flex items-center gap-3">
            <a href="/healthz" target="_blank" class="text-xs text-slate-400 hover:text-emerald-400 transition bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-lg">稼働確認</a>
            <a href="/" target="_blank" class="text-xs text-slate-400 hover:text-emerald-400 transition bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-lg">公式LP ➔</a>
            <form method="post" action="/admin/logout">
              <button class="text-xs text-red-400 hover:text-white transition bg-red-500/10 hover:bg-red-500/30 border border-red-500/20 px-3 py-1.5 rounded-lg">ログアウト</button>
            </form>
          </div>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <Kpi k="月額売上見込み（税別）" v={`¥${mrr.toLocaleString('ja-JP')}`} sub="契約期限内のアカウント合計" />
          <Kpi k="アカウント" v={`${p.users.length}件`} sub={byPlan.map((b) => `${PLANS[b.id].label} ${b.n}`).join(' / ')} />
          <Kpi k="監視対象" v={`${p.stats.active_targets} / ${p.stats.targets}件`} sub={`稼働中 / 全体　直近30日ログイン ${p.stats.active_users}名`} />
          <Kpi k="直近7日の変更検知" v={`${p.stats.week_changes}件`} sub={`累計 ${p.stats.histories}件 / 週次レポート ${p.stats.weekly_reports}件`} />
        </div>

        {p.message && (
          <div class="mb-6 p-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-sm rounded-xl font-medium">
            <p>✅ {p.message}</p>
            {p.generatedPassword && (
              <div class="mt-3 p-4 bg-slate-950/80 border border-emerald-500/50 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p class="text-xs text-emerald-300/80 uppercase tracking-wider font-bold mb-1">自動生成されたパスワード</p>
                  <p class="text-xl font-mono text-white font-bold select-all tracking-widest">{p.generatedPassword}</p>
                </div>
                <div class="text-[10px] text-red-400 bg-red-500/10 px-3 py-2 rounded border border-red-500/20 shrink-0">
                  ⚠️ この画面を閉じると二度と表示されません。
                  <br />
                  必ずコピーしてお客様へ共有してください。
                </div>
              </div>
            )}
          </div>
        )}
        {p.error && <div class="mb-6 p-4 bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl font-medium">⚠️ {p.error}</div>}

        {expiring.length > 0 && (
          <div class="mb-6 p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl">
            <p class="text-sm font-bold text-amber-300 mb-2">契約期限が14日以内・期限切れのアカウント（{expiring.length}件）</p>
            <ul class="text-xs text-amber-200/90 space-y-1">
              {expiring.map((u) => (
                <li>
                  {u.company_name ? `${u.company_name}（${u.email}）` : u.email} — {formatJst(u.contract_until).slice(0, 10)}
                  {u.contract_until! < p.now ? '（期限切れ）' : `（残り${Math.ceil((u.contract_until! - p.now) / 86400)}日）`}
                </li>
              ))}
            </ul>
          </div>
        )}

        <AiPanel ai={p.ai} test={p.aiTest} />

        <div class="grid grid-cols-1 xl:grid-cols-4 gap-6">
          <div class="xl:col-span-1 space-y-6">
            <div class="bg-slate-900/40 border border-slate-800 rounded-2xl p-6 shadow-xl">
              <h2 class="text-sm font-bold text-slate-300 uppercase tracking-wider mb-4 border-b border-slate-800 pb-2">➕ 新規アカウント発行</h2>
              <form method="post" action="/admin/users" class="space-y-4">
                <div>
                  <label class="block text-xs font-bold text-slate-400 mb-1" for="email">メールアドレス (ID)</label>
                  <input id="email" type="email" name="email" required placeholder="user@example.com" class="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-500" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-400 mb-1" for="company">会社名・屋号（任意）</label>
                  <input id="company" name="company_name" maxlength={100} class="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-500" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-400 mb-1" for="plan">プラン</label>
                  <select id="plan" name="plan_type" class="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-500">
                    {PLAN_IDS.map((id) => (
                      <option value={id}>
                        {PLANS[id].label}（{PLANS[id].maxDomains}ドメイン・{PLANS[id].price}）
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-400 mb-1" for="until">契約期限（任意）</label>
                  <input id="until" type="date" name="contract_until" class="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-500 [color-scheme:dark]" />
                </div>
                <p class="text-[11px] text-slate-500">🔒 14桁のパスワードを自動生成します</p>
                <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2.5 rounded-lg text-sm transition">アカウントを作成する</button>
              </form>
            </div>

            <div class="bg-slate-900/40 border border-slate-800 rounded-2xl p-6 shadow-xl">
              <h2 class="text-sm font-bold text-slate-300 uppercase tracking-wider mb-3 border-b border-slate-800 pb-2">⚠️ 取得エラー中の監視対象（{p.errors.length}）</h2>
              {p.errors.length === 0 ? (
                <p class="text-xs text-slate-500">エラーはありません。</p>
              ) : (
                <ul class="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {p.errors.map((e) => (
                    <li class="text-xs">
                      <p class="font-bold text-slate-200 truncate">{e.target_name}</p>
                      <p class="text-slate-500 truncate">{e.email}</p>
                      <p class="text-red-300 mt-0.5 leading-relaxed">{e.last_error}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div class="xl:col-span-3">
            <div class="bg-slate-900/40 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div class="p-6 border-b border-slate-800 bg-slate-900/60">
                <h2 class="text-sm font-bold text-slate-300 uppercase tracking-wider">登録ユーザー一覧（{p.users.length}名）</h2>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-left text-sm">
                  <thead class="bg-slate-950 text-slate-400 text-xs uppercase tracking-wider border-b border-slate-800">
                    <tr>
                      <th class="px-4 py-3 font-semibold">アカウント</th>
                      <th class="px-4 py-3 font-semibold whitespace-nowrap">利用状況</th>
                      <th class="px-4 py-3 font-semibold min-w-[220px]">契約・メモ</th>
                      <th class="px-4 py-3 font-semibold text-right w-32">操作</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-800/60">
                    {p.users.length === 0 ? (
                      <tr>
                        <td colspan={4} class="px-6 py-10 text-center text-slate-500 text-xs">
                          まだ登録ユーザーはいません。左側のフォームから追加してください。
                        </td>
                      </tr>
                    ) : (
                      p.users.map((u) => {
                        const formId = `update_${u.id}`;
                        const plan = PLANS[normalizePlanId(u.plan_type)];
                        const expired = !!u.contract_until && u.contract_until < p.now;
                        return (
                          <tr class="hover:bg-slate-900/30 transition align-top">
                            <td class="px-4 py-4">
                              <p class="font-medium text-white break-all">{u.email}</p>
                              {u.company_name && <p class="text-xs text-slate-400 mt-0.5">{u.company_name}</p>}
                              <p class="text-[10px] text-slate-500 mt-1 font-mono">
                                #{u.id} 登録 {formatJst(u.created_at).slice(0, 10)}
                              </p>
                            </td>
                            <td class="px-4 py-4 text-xs text-slate-400 whitespace-nowrap">
                              <p>
                                {countDomains((u.target_urls ?? '').split(' ').filter(Boolean))}/{plan.maxDomains}ドメイン・{u.target_count}ページ
                              </p>
                              <p class="text-[10px] text-slate-500 mt-1">商品・案件 {u.client_count}件</p>
                              <p class="text-[10px] text-slate-500">7日の検知 {u.week_changes}件</p>
                              <p class="text-[10px] text-slate-500">最終検知 {u.last_detected_at ? formatJst(u.last_detected_at, true) : '—'}</p>
                              <p class="text-[10px] text-slate-500">最終ログイン {u.last_login_at ? formatJst(u.last_login_at, true) : '未ログイン'}</p>
                            </td>
                            <td class="px-4 py-3 space-y-2">
                              <form id={formId} method="post" action={`/admin/users/${u.id}`}></form>
                              <div class="grid grid-cols-2 gap-2">
                                <select name="plan_type" form={formId} class={inputCls} aria-label="プラン">
                                  {PLAN_IDS.map((id) => (
                                    <option value={id} selected={normalizePlanId(u.plan_type) === id}>
                                      {PLANS[id].label}
                                    </option>
                                  ))}
                                </select>
                                <input type="date" name="contract_until" form={formId} value={dateValue(u.contract_until)} aria-label="契約期限" class={`${inputCls} [color-scheme:dark] ${expired ? 'border-red-500/60 text-red-300' : ''}`} />
                              </div>
                              <input name="company_name" form={formId} value={u.company_name} placeholder="会社名・屋号" maxlength={100} class={inputCls} />
                              <textarea name="admin_memo" form={formId} rows={2} placeholder="運営用メモ（入金日・請求番号など）" class={`${inputCls} resize-y`}>
                                {u.admin_memo ?? ''}
                              </textarea>
                            </td>
                            <td class="px-4 py-3 text-right space-y-2 whitespace-nowrap min-w-[112px]">
                              <button type="submit" form={formId} class="w-full bg-slate-800 hover:bg-emerald-600 border border-slate-700 text-slate-300 font-medium px-3 py-1.5 rounded-lg text-xs transition">
                                保存
                              </button>
                              <form method="post" action={`/admin/users/${u.id}/reset-password`} data-confirm="パスワードをリセットしますか？（このユーザーはログアウトされます）">
                                <button type="submit" class="w-full bg-slate-950 hover:bg-amber-600 border border-amber-900/50 text-amber-500 hover:text-white font-medium px-3 py-1.5 rounded-lg text-xs transition">
                                  パスリセット
                                </button>
                              </form>
                              <form method="post" action={`/admin/users/${u.id}/delete`} data-confirm="このユーザーと監視対象・履歴・スクリーンショットを完全に削除しますか？">
                                <button type="submit" class="w-full bg-slate-950 hover:bg-red-600 border border-red-900/50 text-red-500 hover:text-white font-medium px-3 py-1.5 rounded-lg text-xs transition">
                                  削除
                                </button>
                              </form>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
      <script src="/assets/confirm.js" defer></script>
    </Layout>
  );
};

const Kpi: FC<{ k: string; v: string; sub?: string }> = (p) => (
  <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 min-w-0">
    <p class="text-[10px] text-slate-500 font-bold">{p.k}</p>
    <p class="text-xl font-bold text-white mt-1 font-mono">{p.v}</p>
    {p.sub && <p class="text-[10px] text-slate-500 mt-1 leading-relaxed">{p.sub}</p>}
  </div>
);
