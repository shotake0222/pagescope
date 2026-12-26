import type { FC } from 'hono/jsx';
import type { ClientRow, HistoryRow, RiskRow, TargetRow } from '../env';
import { MATRIX_ROWS } from '../lib/client-report';
import { parseProfile } from '../lib/gemini';
import { SEVERITY_LABEL, showQuote } from '../lib/risks';
import type { Plan } from '../lib/plans';
import { formatYen, type PricePoint } from '../lib/prices';
import { formatJst } from '../lib/util';
import { AppShell } from './app-shell';
import { PriceChart, WeeklyBars, type PricePointSeries } from './charts';
import { RoleSelect, SLOT_FLASH } from './clients';
import { Alert, Icon, jsonForScript } from './layout';
import { Card, IMPORTANCE, KeywordBadge, parseTags, PriceBadge, RoleBadge, Toast } from './parts';

export type TargetHistory = Omit<HistoryRow, 'old_content' | 'new_content'>;

const FLASH: Record<string, { kind: 'success' | 'error' | 'info'; title: string; body?: string }> = {
  domain_limit: SLOT_FLASH.domain_limit,
  page_limit: SLOT_FLASH.page_limit,
  saved: { kind: 'success', title: '監視設定を保存しました' },
  rebaseline: { kind: 'info', title: '監視設定を保存しました', body: 'URL または監視エリアが変わったため、次回のチェックで新しい基準データを取得します。' },
  invalid_url: { kind: 'error', title: 'URLの形式が正しくありません', body: 'http:// または https:// から始まるURLを入力してください。' },
  invalid_selector: { kind: 'error', title: 'CSSセレクタの形式が正しくありません', body: '例：.price-box / #main / main h2' },
  invalid_rule: { kind: 'error', title: '除外ルールの正規表現が正しくありません', body: '「/」で囲んだ行は正規表現として解釈されます。' },
  paused: { kind: 'info', title: '自動パトロールを一時停止しました', body: '再開するまで自動チェックは行われません（手動チェックは可能です）。' },
  resumed: { kind: 'success', title: '自動パトロールを再開しました' },
  share_on: { kind: 'success', title: 'クライアント共有ページを発行しました', body: 'URLを知っている人は、ログインせずにこのLPの検知履歴を閲覧できます。' },
  share_off: { kind: 'info', title: 'クライアント共有ページを停止しました', body: 'これまでのURLは開けなくなりました。' },
};

const input =
  'w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-xs text-slate-100 transition';
const labelCls = 'block text-xs font-bold text-slate-300 mb-1.5';

export const TargetPage: FC<{
  email: string;
  plan: Plan;
  contractUntil: number | null;
  t: TargetRow;
  histories: TargetHistory[];
  changeCount: number;
  priceSeries: PricePointSeries[];
  currentPrices: PricePoint[];
  weeks: { label: string; count: number }[];
  presentKeywords: string[];
  mailEnabled: boolean;
  notifyMode: string;
  clients: ClientRow[];
  risks: RiskRow[];
  appUrl: string;
  flash?: string;
}> = (p) => {
  const t = p.t;
  const flash = p.flash ? FLASH[p.flash] : undefined;
  const profile = parseProfile(t.profile);
  const client = p.clients.find((c) => c.id === t.client_id);
  const publicUrl = t.public_token ? `${p.appUrl}/r/${t.public_token}` : null;
  const status = t.paused
    ? { label: '一時停止中', cls: 'bg-slate-500/10 text-slate-300 border-slate-500/30', dot: 'bg-slate-400' }
    : t.last_error
      ? { label: '取得エラー', cls: 'bg-red-500/10 text-red-300 border-red-500/30', dot: 'bg-red-500' }
      : { label: '監視中', cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', dot: 'bg-emerald-400 animate-pulse' };

  return (
    <AppShell title={t.target_name} email={p.email} active="target" contractUntil={p.contractUntil}>
      <div class="bg-gradient-to-b from-slate-900 to-slate-950 border-b border-slate-900">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <a href={client ? `/clients/${client.id}` : '/dashboard'} class="text-xs text-slate-400 hover:text-emerald-400">← {client ? client.name : 'ダッシュボード'}</a>
          <div class="mt-3 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2 mb-2">
                <RoleBadge role={t.role} />
                <span class={`inline-flex items-center gap-1.5 text-[10px] font-bold border px-2 py-0.5 rounded-full ${status.cls}`}>
                  <span class={`w-1.5 h-1.5 rounded-full ${status.dot}`}></span>
                  {status.label}
                </span>
                <span class="text-[10px] font-mono text-slate-400 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded">{t.selector}</span>
                {t.public_token && <span class="text-[10px] font-bold text-sky-300 bg-sky-500/10 border border-sky-500/30 px-2 py-0.5 rounded-full">共有ページ公開中</span>}
              </div>
              <h1 class="text-2xl font-bold text-white tracking-tight break-words">{t.target_name}</h1>
              <a href={t.target_url} target="_blank" rel="noopener noreferrer" class="mt-1 text-xs font-mono text-slate-500 hover:text-emerald-400 break-all inline-flex items-center gap-1">
                {t.target_url}
                <Icon name="external" class="w-3 h-3 shrink-0" />
              </a>
            </div>
            <div class="flex flex-wrap gap-2 shrink-0">
              <button type="button" data-patrol-one={String(t.id)} class="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2 px-4 rounded-xl transition flex items-center gap-1.5">
                <Icon name="refresh" class="w-3.5 h-3.5" />
                今すぐチェック
              </button>
              <form method="post" action={`/targets/${t.id}/pause`}>
                <button type="submit" class="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold py-2 px-4 rounded-xl border border-slate-700 transition">
                  {t.paused ? '自動パトロールを再開' : '一時停止'}
                </button>
              </form>
              <a href={`/targets/${t.id}/export.csv`} class="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold py-2 px-4 rounded-xl border border-slate-700 transition flex items-center gap-1.5">
                <Icon name="download" class="w-3.5 h-3.5" />
                CSV出力
              </a>
            </div>
          </div>
          {t.last_error && (
            <p class="mt-4 text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2 leading-relaxed">⚠ 直近のチェックでエラー：{t.last_error}</p>
          )}
          <div class="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
            <Mini k="チェック回数" v={`${t.check_count.toLocaleString('ja-JP')}回`} />
            <Mini k="変更検知" v={`${p.changeCount}件`} />
            <Mini k="最終チェック" v={t.last_checked_at ? formatJst(t.last_checked_at, true) : '未チェック'} />
            <Mini k="最終変更" v={t.last_changed_at ? formatJst(t.last_changed_at, true) : '—'} />
          </div>
        </div>
      </div>

      <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {flash && (
          <Alert kind={flash.kind} title={flash.title}>
            {flash.body}
          </Alert>
        )}

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div class="lg:col-span-2 space-y-6 min-w-0">
            <Card title="訴求カルテ" icon="doc" note={t.profiled_at ? `${formatJst(t.profiled_at)} 時点` : undefined}>
              {profile ? (
                <dl class="grid grid-cols-1 sm:grid-cols-[7rem_1fr] gap-x-4 gap-y-1 sm:gap-y-2.5 text-xs leading-relaxed">
                  {MATRIX_ROWS.map(({ key, label: l }) => {
                    const v = profile[key];
                    const text = Array.isArray(v) ? v.join('／') : v;
                    return (
                      <>
                        <dt class="text-slate-400 mt-2 sm:mt-0">{l}</dt>
                        <dd class={text ? 'text-slate-100' : 'text-slate-500'}>{text || '記載なし'}</dd>
                      </>
                    );
                  })}
                </dl>
              ) : (
                <p class="text-xs text-slate-400 leading-relaxed">ページの訴求をAIが決まった項目に整理します。初回チェックのあとに表示されます。</p>
              )}
              {t.last_content && (
                <button type="button" data-analyze={String(t.id)} class="mt-4 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-2 px-3 rounded-lg text-xs border border-slate-700 transition disabled:opacity-50">
                  {profile ? '分析し直す' : '分析する'}
                </button>
              )}
            </Card>

            {!!t.risk_check && (
              <Card title="表示チェック" icon="shield" note={t.risk_checked_at ? `${formatJst(t.risk_checked_at)} 時点` : undefined}>
                {p.risks.length === 0 ? (
                  <p class="text-xs text-slate-400 leading-relaxed">{t.risk_checked_at ? '未対応の指摘はありません。すべての問題がないことを保証するものではありません。' : '初回チェックのあとに表示されます。'}</p>
                ) : (
                  <>
                    <ul class="divide-y divide-slate-800">
                      {p.risks.slice(0, 5).map((r) => (
                        <li class="py-2.5 first:pt-0">
                          <p class="text-xs font-bold text-slate-100 break-words">{showQuote(r.quote)}</p>
                          <p class="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{r.category}・{SEVERITY_LABEL[r.severity]}：{r.reason}</p>
                        </li>
                      ))}
                    </ul>
                    <a href={`/risks${t.client_id ? `?client_id=${t.client_id}` : ''}`} class="mt-3 inline-block text-xs font-bold text-emerald-400 hover:underline">未対応の{p.risks.length}件を確認する</a>
                  </>
                )}
              </Card>
            )}

            <Card title="価格の推移" icon="db" note="監視エリア内の「○○円」「¥○○」を自動で読み取ります">
              <PriceChart points={p.priceSeries} />
              {p.currentPrices.length > 0 && (
                <div class="mt-5 pt-4 border-t border-slate-800">
                  <h3 class="text-[11px] font-bold text-slate-400 mb-2">現在ページに表示されている価格</h3>
                  <ul class="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {p.currentPrices.map((pp) => (
                      <li class="flex items-start justify-between gap-3 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
                        <span class="text-slate-400 break-all min-w-0">{pp.label}</span>
                        <span class="font-mono font-bold text-slate-100 shrink-0">{formatYen(pp.value)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>

            <Card title="変更の頻度（直近12週）" icon="clock" note="競合がどのくらいの頻度でLPを修正しているか">
              <WeeklyBars weeks={p.weeks} />
            </Card>

            <Card title="検知履歴" icon="bell" note={`直近${p.histories.length}件`}>
              {p.histories.length === 0 ? (
                <p class="text-xs text-slate-500 py-8 text-center">まだチェックしていません。「今すぐチェック」で初回データを保存できます。</p>
              ) : (
                <ul class="divide-y divide-slate-800">
                  {p.histories.map((h) => (
                    <HistoryItem h={h} />
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div class="space-y-6 min-w-0">
            <Card title="監視設定" icon="cog">
              <form method="post" action={`/targets/${t.id}`} class="space-y-4" data-preview-form>
                <div>
                  <label class={labelCls} for="f-name">ページの名前</label>
                  <input id="f-name" name="target_name" value={t.target_name} required maxlength={120} class={input} />
                </div>
                <div>
                  <label class={labelCls} for="f-client">クライアント</label>
                  <select id="f-client" name="client_id" class={input}>
                    <option value="">未設定</option>
                    {p.clients.map((c) => (
                      <option value={String(c.id)} selected={c.id === t.client_id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label class={labelCls} for="f-role">ページの種類</label>
                  <RoleSelect id="f-role" value={t.role} class={input} />
                </div>
                <div>
                  <label class={labelCls} for="f-url">URL</label>
                  <input id="f-url" name="target_url" type="url" value={t.target_url} required class={input} data-preview-url />
                </div>
                <div>
                  <label class={labelCls} for="f-sel">監視エリア（CSSセレクタ）</label>
                  <input id="f-sel" name="selector" value={t.selector === 'body' ? '' : t.selector} placeholder="空欄でページ全体" maxlength={200} class={input} data-preview-selector />
                </div>
                <div>
                  <label class={labelCls} for="f-ign">除外ルール（ノイズ対策）</label>
                  <textarea id="f-ign" name="ignore_rules" rows={3} maxlength={4000} placeholder={'例：\n最終更新日\n/残り\\d+名/'} class={`${input} font-mono`} data-preview-rules>
                    {t.ignore_rules}
                  </textarea>
                  <p class="text-[10px] text-slate-500 mt-1 leading-relaxed">1行に1つ。この文字を含む行は比較から外します。「/」で囲むと正規表現になります。</p>
                </div>
                <div>
                  <label class={labelCls} for="f-kw">キーワードアラート</label>
                  <textarea id="f-kw" name="keywords" rows={3} maxlength={2000} placeholder={'例：\n値下げ\nキャンペーン\n無料'} class={input}>
                    {t.keywords}
                  </textarea>
                  <p class="text-[10px] text-slate-500 mt-1 leading-relaxed">この語がページに現れた・消えたときに「キーワード検知」として重要扱いで通知します。</p>
                  {p.presentKeywords.length > 0 && (
                    <p class="text-[10px] text-slate-400 mt-1.5">
                      現在ページに含まれる：
                      {p.presentKeywords.map((k) => (
                        <span class="inline-block ml-1 mt-1 bg-amber-500/10 text-amber-300 border border-amber-500/20 px-1.5 rounded">{k}</span>
                      ))}
                    </p>
                  )}
                </div>
                <label class="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                  <input type="checkbox" name="risk_check" value="1" checked={!!t.risk_check} class="mt-0.5 accent-emerald-500" />
                  <span>
                    表示チェックの対象にする
                    <span class="block text-[11px] text-slate-400 mt-0.5">薬機法・景品表示法などの観点で、確認したほうがよい表現を挙げます。</span>
                  </span>
                </label>
                <label class="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                  <input type="checkbox" name="notify" value="1" checked={!!t.notify} class="mt-0.5 accent-emerald-500" />
                  <span>
                    このLPの変更をメールで通知する
                    <span class="block text-[10px] text-slate-500 mt-0.5">
                      {p.mailEnabled
                        ? `通知の条件（${({ all: 'すべての変更', important: '重要な変更のみ', off: '通知しない' } as Record<string, string>)[p.notifyMode] ?? '重要な変更のみ'}）は「設定」で変更できます。`
                        : 'メール通知は運営側の設定完了後にご利用いただけます。'}
                    </span>
                  </span>
                </label>
                <div class="flex flex-wrap gap-2 pt-1">
                  <button type="submit" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2 px-4 rounded-xl text-xs transition">保存する</button>
                  <button type="button" data-preview-run class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-2 px-4 rounded-xl text-xs border border-slate-700 transition">
                    抽出テスト
                  </button>
                </div>
                <div data-preview-output class="hidden"></div>
              </form>
            </Card>

            <Card title="クライアント共有ページ" icon="link" note="代理店・チーム向け">
              <p class="text-[11px] text-slate-400 leading-relaxed mb-3">
                このLPの検知履歴・価格推移を、ログイン不要で閲覧できるページを発行します。クライアントへの定例報告にそのまま使えます。
              </p>
              {publicUrl ? (
                <div class="space-y-2">
                  <div class="flex gap-2">
                    <input readonly value={publicUrl} class={`${input} font-mono text-[11px]`} />
                    <button type="button" data-copy={publicUrl} class="shrink-0 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-3 rounded-xl text-xs">
                      <Icon name="copy" class="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div class="flex gap-2">
                    <a href={publicUrl} target="_blank" class="text-xs text-sky-300 hover:underline">共有ページを開く</a>
                    <form method="post" action={`/targets/${t.id}/share`} class="ml-auto" data-confirm="共有ページを停止しますか？（これまでのURLは開けなくなります）">
                      <input type="hidden" name="enable" value="0" />
                      <button type="submit" class="text-xs text-red-400 hover:underline">公開を停止</button>
                    </form>
                  </div>
                </div>
              ) : (
                <form method="post" action={`/targets/${t.id}/share`}>
                  <input type="hidden" name="enable" value="1" />
                  <button type="submit" class="w-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-2 px-4 rounded-xl text-xs border border-slate-700 transition">
                    共有ページを発行する
                  </button>
                </form>
              )}
            </Card>

            <form method="post" action={`/dashboard/targets/${t.id}/delete`} data-confirm="このLPの監視を終了し、検知履歴もすべて削除しますか？" class="text-right">
              <button type="submit" class="text-xs text-red-400/80 hover:text-red-300 inline-flex items-center gap-1">
                <Icon name="trash" class="w-3.5 h-3.5" />
                監視を終了して履歴を削除
              </button>
            </form>
          </div>
        </div>
      </main>
      <Toast />
      <script type="application/json" id="dashboard-data" dangerouslySetInnerHTML={{ __html: jsonForScript({ targets: [] }) }} />
      <script src="/assets/dashboard.js" defer></script>
    </AppShell>
  );
};

const Mini: FC<{ k: string; v: string }> = ({ k, v }) => (
  <div class="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3">
    <p class="text-[10px] text-slate-500 font-bold">{k}</p>
    <p class="text-sm font-bold text-slate-100 mt-0.5 font-mono">{v}</p>
  </div>
);

const HistoryItem: FC<{ h: TargetHistory }> = ({ h }) => {
  const baseline = !!h.is_baseline;
  const imp = h.ai_importance ? IMPORTANCE[h.ai_importance] : undefined;
  const tags = parseTags(h.ai_tags);
  const summary = (h.ai_summary ?? '').trim();
  return (
    <li class="py-3.5 first:pt-0 last:pb-0">
      <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
        <span class="text-[11px] font-mono font-bold text-slate-300">{formatJst(h.detected_at)}</span>
        {baseline ? (
          <span class="text-[9px] font-bold uppercase tracking-wider text-slate-400 border border-slate-700 px-1.5 py-0.5 rounded">基準データ</span>
        ) : (
          imp && <span class={`inline-flex px-2 py-0.5 rounded text-[9px] font-bold border ${imp.cls}`}>{imp.label}</span>
        )}
        {!baseline && <PriceBadge before={h.prices_before} after={h.prices_after} />}
        {!baseline && <KeywordBadge json={h.keyword_hits} />}
        {tags.map((tg) => (
          <span class="text-[10px] border border-slate-700 bg-slate-900 text-slate-400 px-1.5 py-0.5 rounded">{tg}</span>
        ))}
      </div>
      {!baseline && summary && <p class="text-[11px] text-slate-400 leading-relaxed line-clamp-2">{summary}</p>}
      <a href={`/share/${h.share_token}`} target="_blank" class="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:text-emerald-300">
        {baseline ? '基準データを見る' : 'レポートを開く'}
        <Icon name="chev-right" class="w-3 h-3" />
      </a>
    </li>
  );
};
