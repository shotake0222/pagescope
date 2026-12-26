import type { FC } from 'hono/jsx';
import type { ClientRow, HistoryRow, TargetRow } from '../env';
import { countDomains } from '../lib/domains';
import { describeInterval, maxPages, PAGES_PER_DOMAIN, type Plan } from '../lib/plans';
import { formatJst } from '../lib/util';
import { AppShell } from './app-shell';
import { RoleSelect, SLOT_FLASH } from './clients';
import { Alert, Icon, jsonForScript } from './layout';
import { IMPORTANCE, KeywordBadge, parseTags, PriceBadge, RoleBadge, Toast } from './parts';

export type TimelineRow = HistoryRow & { target_name: string; target_url: string };

const FLASH: Record<string, { kind: 'success' | 'error' | 'info'; title: string; body?: string }> = {
  deleted: { kind: 'info', title: '監視を終了し、検知履歴を削除しました' },
  ...SLOT_FLASH,
  delete: { kind: 'error', title: 'データベース削除エラー', body: '紐づくデータの削除に失敗しました。' },
};

export const DashboardPage: FC<{
  email: string;
  plan: Plan;
  targets: TargetRow[];
  histories: TimelineRow[];
  totalAlerts: number;
  totalHistories: number;
  page: number;
  perPage: number;
  filterId: number | null;
  flash?: string;
  appUrl: string;
  contractUntil: number | null;
  weekChanges: number;
  importance: string | null;
  clients: ClientRow[];
  clientId: number | null;
  openRisks: number;
  latestWeekly: { headline: string; share_token: string; created_at: number; change_count: number } | null;
}> = (p) => {
  const count = p.targets.length;
  const domains = countDomains(p.targets.map((t) => t.target_url));
  const full = count >= maxPages(p.plan);
  const shownTargets = p.clientId ? p.targets.filter((t) => t.client_id === p.clientId) : p.targets;
  const clientName = new Map(p.clients.map((c) => [c.id, c.name]));
  const totalPages = Math.max(1, Math.ceil(p.totalHistories / p.perPage));
  const offset = (p.page - 1) * p.perPage;
  const flash = p.flash ? FLASH[p.flash] : undefined;
  const filterParam = `${p.clientId ? `&client_id=${p.clientId}` : ''}${p.filterId ? `&filter_id=${p.filterId}` : ''}${p.importance ? `&imp=${p.importance}` : ''}`;
  const erroring = p.targets.filter((t) => t.last_error).length;

  return (
    <AppShell
      title="Dashboard"
      email={p.email}
      active="dashboard"
      contractUntil={p.contractUntil}
      actions={
        <button
          id="patrol-btn"
          type="button"
          disabled={count === 0}
          class="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2 px-3 sm:px-4 rounded-xl shadow-lg shadow-indigo-500/20 transition flex items-center gap-1.5 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <Icon name="bolt" id="patrol-icon" />
          <span id="patrol-text" class="hidden sm:inline">今すぐチェック</span>
        </button>
      }
    >
      <div class="bg-gradient-to-b from-slate-900 to-slate-950 pb-20 pt-10 border-b border-slate-900 relative">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 relative z-10">
          <div>
            <h1 class="text-2xl font-bold text-white tracking-tight">ダッシュボード</h1>
            <p class="mt-1 text-sm text-slate-400">監視中のページの状況と、見つかった変更をまとめて確認できます。</p>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800/50 border border-slate-700/50 text-[10px] text-slate-300 font-medium">
                <Icon name="clock" class="w-3.5 h-3.5 text-blue-400" />
                {describeInterval()}、自動でチェックします
              </span>
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800/50 border border-slate-700/50 text-[10px] text-slate-300 font-medium">
                <Icon name="eye" class="w-3.5 h-3.5 text-indigo-400" />
                AIの判定に関わらず、気になる変更は差分を目視でご確認ください
              </span>
            </div>
          </div>
          <div class="text-left sm:text-right shrink-0">
            <p class="text-[10px] text-slate-500 uppercase tracking-wider mb-1 font-bold">現在の契約プラン</p>
            <span class="px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-lg text-xs font-bold uppercase tracking-wider">
              {p.plan.label}プラン
            </span>
          </div>
        </div>
      </div>

      <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-10 pb-12 relative z-20">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <Stat icon="eye" tone="blue" label="監視中のドメイン" value={String(domains)} unit={`/ ${p.plan.maxDomains}（${count}ページ）`} />
          <Stat icon="bell" tone="emerald" label="直近7日の変更" value={String(p.weekChanges)} unit="件" />
          <a href="/risks" class="block rounded-2xl hover:ring-1 hover:ring-emerald-500/40">
            <Stat icon="check" tone="emerald" label="未対応の表示チェック" value={String(p.openRisks)} unit="件" />
          </a>
          <div class="bg-slate-900 rounded-2xl p-4 sm:p-5 shadow-xl border border-slate-800/80 flex items-center gap-3 sm:gap-4 min-w-0 col-span-2 lg:col-span-1">
            <div class={`w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl flex items-center justify-center border ${erroring ? 'bg-red-500/10 text-red-400 border-red-500/10' : 'bg-amber-500/10 text-amber-400 border-amber-500/10'}`}>
              <Icon name="bolt" class="w-6 h-6" />
            </div>
            <div>
              <p class="text-[11px] font-bold text-slate-500 uppercase tracking-wider">自動チェックの状況</p>
              <p class="text-xs font-bold text-slate-300 mt-2 flex items-center gap-1.5 bg-slate-950/60 px-2.5 py-1 border border-slate-800 rounded-lg">
                <span class={`w-1.5 h-1.5 rounded-full animate-pulse ${erroring ? 'bg-red-400' : 'bg-emerald-400'}`}></span>
                {erroring ? `${erroring}件で取得エラーあり` : '正常に動いています'}
              </p>
            </div>
          </div>
        </div>

        {flash && (
          <Alert kind={flash.kind} title={flash.title}>
            {flash.body}
          </Alert>
        )}

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
          {/* 左カラム：登録フォーム＋監視中リスト */}
          <div class="lg:col-span-1 space-y-6">
            <div class="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-2xl">
              <h2 class="text-sm font-bold text-white mb-4 flex items-center gap-2">
                <Icon name="plus" class="w-4 h-4 text-emerald-400" />
                監視するページを登録
              </h2>
              <form method="post" action="/dashboard/targets" class="space-y-4" data-preview-form>
                <Field label="ページの名前" name="target_name" placeholder="例：A社 リスティング用夏キャンペーンLP" required maxlength={120} />
                <Field label="URL" name="target_url" type="url" placeholder="https://example.com/campaign/lp" required data="url" />
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
                  <div>
                    <label class={FIELD_LABEL} for="f-client">クライアント</label>
                    <select id="f-client" name="client_id" class={FIELD_INPUT}>
                      <option value="">未設定</option>
                      {p.clients.map((c) => (
                        <option value={String(c.id)} selected={c.id === p.clientId}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label class={FIELD_LABEL} for="f-role">種類</label>
                    <RoleSelect id="f-role" class={FIELD_INPUT} />
                  </div>
                </div>
                <div>
                  <Field label="監視する範囲（CSSセレクタ・任意）" name="selector" placeholder="例：.price-box や #main-catchcopy" maxlength={200} data="selector" />
                  <p class="text-[9px] text-slate-500 mt-1.5 leading-normal">
                    空欄ならページ全体を監視します。クラスは「.」、IDは「#」を先頭につけます。
                  </p>
                </div>
                <button
                  type="button"
                  data-preview-run
                  class="w-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-2 px-4 rounded-xl transition text-xs border border-slate-700"
                >
                  登録前に抽出テスト（どの文字を監視するか確認）
                </button>
                <div data-preview-output class="hidden"></div>
                <button
                  type="submit"
                  disabled={full}
                  class="w-full bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed text-slate-950 font-bold py-2.5 px-4 rounded-xl transition shadow-lg text-xs flex justify-center items-center gap-1.5 active:scale-[0.99]"
                >
                  {full ? '登録できるページ数の上限です' : '監視を始める'}
                  {!full && <Icon name="arrow-right" class="w-3.5 h-3.5" />}
                </button>
                <p class="text-[11px] text-slate-400 leading-relaxed">
                  {p.plan.label}プランは{p.plan.maxDomains}ドメインまで、1ドメインにつき{PAGES_PER_DOMAIN}ページまで登録できます。複数ページは<a href="/clients" class="text-emerald-400 underline underline-offset-2">クライアント画面</a>からまとめて登録できます。
                </p>
              </form>
            </div>

            <div class="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-2xl">
              <div class="flex justify-between items-center mb-4 border-b border-slate-800 pb-3">
                <h2 class="text-sm font-bold text-white flex items-center gap-2">
                  <Icon name="list" class="w-4 h-4 text-slate-400" />
                  監視中のページ
                </h2>
                <span class="text-[10px] font-mono bg-slate-950 border border-slate-800 text-slate-400 px-2 py-0.5 rounded-md font-bold">
                  {shownTargets.length}
                </span>
              </div>
              <div class="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {p.targets.length === 0 ? (
                  <div class="py-4">
                    <p class="text-xs font-bold text-slate-300 mb-3">はじめての方へ：3ステップで最初のレポートまで</p>
                    <ol class="space-y-2.5 text-xs text-slate-300 leading-relaxed">
                      <li class="flex gap-2"><span class="w-5 h-5 shrink-0 rounded-full bg-emerald-500/15 text-emerald-400 font-bold flex items-center justify-center text-[10px]">1</span><span><a href="/clients" class="text-emerald-400 underline underline-offset-2">クライアント</a>を追加する（自社の商品名でもかまいません）</span></li>
                      <li class="flex gap-2"><span class="w-5 h-5 shrink-0 rounded-full bg-emerald-500/15 text-emerald-400 font-bold flex items-center justify-center text-[10px]">2</span><span>自社LPと競合LPのURLを登録し、「まとめてチェック」を押す</span></li>
                      <li class="flex gap-2"><span class="w-5 h-5 shrink-0 rounded-full bg-emerald-500/15 text-emerald-400 font-bold flex items-center justify-center text-[10px]">3</span><span>訴求の比較表を確認し、「提出用レポートを作る」を押す</span></li>
                    </ol>
                  </div>
                ) : (
                  shownTargets.map((t) => <TargetCard t={t} client={t.client_id ? clientName.get(t.client_id) : undefined} />)
                )}
              </div>
            </div>
          </div>

          {/* 右カラム：タイムライン */}
          <div class="lg:col-span-2">
            <div class="bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-800 shadow-2xl h-full flex flex-col">
              <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center mb-6 gap-4 border-b border-slate-800 pb-4">
                <h2 class="text-sm font-bold text-white flex items-center gap-2">
                  <Icon name="bell" class="w-4 h-4 text-red-500" />
                  見つかった変更
                </h2>
                <form method="get" action="/dashboard" class="w-full sm:w-auto flex flex-col sm:flex-row sm:flex-wrap sm:justify-end gap-2">
                  {p.clients.length > 0 && (
                    <select name="client_id" data-autosubmit aria-label="クライアント" class="w-full sm:w-auto sm:max-w-44 bg-slate-950 border border-slate-700 text-slate-200 text-xs font-bold rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 cursor-pointer">
                      <option value="">すべてのクライアント</option>
                      {p.clients.map((c) => (
                        <option value={String(c.id)} selected={p.clientId === c.id}>{c.name}</option>
                      ))}
                    </select>
                  )}
                  <select
                    name="imp"
                    data-autosubmit
                    class="w-full sm:w-auto bg-slate-950 border border-slate-700 text-slate-200 text-xs font-bold rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 cursor-pointer"
                  >
                    <option value="">すべての重要度</option>
                    <option value="high" selected={p.importance === 'high'}>重要度: 高のみ</option>
                    <option value="important" selected={p.importance === 'important'}>重要度: 中以上</option>
                  </select>
                  <select
                    name="filter_id"
                    data-autosubmit
                    class="w-full sm:w-auto sm:max-w-44 bg-slate-950 border border-slate-700 text-slate-200 text-xs font-bold rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 cursor-pointer"
                  >
                    <option value="">すべてのページ</option>
                    {shownTargets.map((t) => (
                      <option value={String(t.id)} selected={p.filterId === t.id}>
                        {t.target_name}
                      </option>
                    ))}
                  </select>
                  <noscript>
                    <button class="ml-2 text-xs text-slate-300">表示</button>
                  </noscript>
                </form>
              </div>

              {p.latestWeekly && (
                <a href={`/weekly/${p.latestWeekly.share_token}`} class="mb-5 block bg-gradient-to-r from-indigo-950/60 to-slate-900 border border-indigo-500/20 rounded-xl p-4 hover:border-indigo-400/40 transition">
                  <p class="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">最新の週次AIレポート · {formatJst(p.latestWeekly.created_at).slice(0, 10)}</p>
                  <p class="text-sm font-bold text-white mt-1">{p.latestWeekly.headline}</p>
                  <p class="text-[11px] text-slate-400 mt-1">変更 {p.latestWeekly.change_count} 件のまとめを読む →</p>
                </a>
              )}
              <div class="relative grow overflow-y-auto pr-2 max-h-[900px]">
                {p.histories.length === 0 ? (
                  <div class="text-center py-16 px-4 border-2 border-dashed border-slate-800 rounded-2xl bg-slate-950/30 mt-4">
                    <div class="w-14 h-14 bg-slate-950 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-slate-800">
                      <Icon name="shield" class="w-6 h-6 text-slate-600" />
                    </div>
                    <h3 class="text-xs font-bold text-slate-400">該当する変更はありません</h3>
                    <p class="text-[11px] text-slate-500 mt-2 leading-relaxed max-w-xs mx-auto">
                      ページが変わると、ここにAIの要約つきで表示されます。
                    </p>
                  </div>
                ) : (
                  <div class="relative mt-2">
                    <div class="absolute top-4 bottom-0 left-5 w-px bg-slate-800"></div>
                    <div class="space-y-5">
                      {p.histories.map((h) => (
                        <TimelineItem h={h} appUrl={p.appUrl} />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {totalPages > 1 && (
                <div class="mt-4 pt-4 border-t border-slate-800 flex justify-between items-center">
                  <div class="text-[11px] font-bold text-slate-500">
                    全 {p.totalHistories} 件中{' '}
                    <span class="text-slate-300">
                      {offset + 1} 〜 {Math.min(offset + p.perPage, p.totalHistories)}
                    </span>{' '}
                    件目
                  </div>
                  <div class="flex items-center gap-2">
                    <PageLink enabled={p.page > 1} href={`/dashboard?page=${p.page - 1}${filterParam}`} dir="prev" n={p.perPage} />
                    <PageLink enabled={p.page < totalPages} href={`/dashboard?page=${p.page + 1}${filterParam}`} dir="next" n={p.perPage} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <Toast />

      <script type="application/json" id="dashboard-data"
        dangerouslySetInnerHTML={{ __html: jsonForScript({ targets: p.targets.map((t) => ({ id: t.id, name: t.target_name })) }) }}
      />
      <script src="/assets/dashboard.js" defer></script>
    </AppShell>
  );
};

const Stat: FC<{ icon: 'eye' | 'check' | 'bell'; tone: 'blue' | 'emerald'; label: string; value: string; unit: string }> = (p) => (
  <div class="bg-slate-900 rounded-2xl p-4 sm:p-5 shadow-xl border border-slate-800/80 flex items-center gap-3 sm:gap-4 min-w-0">
    <div class={`w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl flex items-center justify-center border ${p.tone === 'blue' ? 'bg-blue-500/10 text-blue-400 border-blue-500/10' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/10'}`}>
      <Icon name={p.icon} class="w-6 h-6" />
    </div>
    <div>
      <p class="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{p.label}</p>
      <p class={`text-2xl font-bold mt-0.5 font-mono ${p.tone === 'emerald' ? 'text-emerald-400' : 'text-slate-100'}`}>
        {p.value} <span class="text-xs font-medium text-slate-500">{p.unit}</span>
      </p>
    </div>
  </div>
);

const FIELD_LABEL = 'block text-[11px] font-bold text-slate-300 mb-1.5';
const FIELD_INPUT =
  'w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-xs text-slate-100 transition';

const Field: FC<{ label: string; name: string; type?: string; placeholder?: string; required?: boolean; maxlength?: number; data?: 'url' | 'selector' }> = (p) => (
  <div>
    <label class={FIELD_LABEL} for={`f-${p.name}`}>
      {p.label}
    </label>
    <input
      id={`f-${p.name}`}
      type={p.type ?? 'text'}
      name={p.name}
      required={p.required}
      maxlength={p.maxlength}
      placeholder={p.placeholder}
      data-preview-url={p.data === 'url' ? '' : undefined}
      data-preview-selector={p.data === 'selector' ? '' : undefined}
      class="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-xs text-slate-100 transition"
    />
  </div>
);

const TargetCard: FC<{ t: TargetRow; client?: string }> = ({ t, client }) => (
  <div class="p-3.5 bg-slate-950 hover:bg-slate-900/60 rounded-xl border border-slate-800/60 transition-colors relative" data-target-id={String(t.id)}>
    <div class="flex justify-between items-start gap-2 pr-16">
      <a href={`/targets/${t.id}`} class="font-bold text-slate-200 hover:text-emerald-300 text-xs truncate underline decoration-slate-700 underline-offset-4">{t.target_name}</a>
      <span class="relative flex h-1.5 w-1.5 mt-1 shrink-0">
        {!t.last_error && <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>}
        <span class={`relative inline-flex rounded-full h-1.5 w-1.5 ${t.last_error ? 'bg-red-500' : 'bg-emerald-500'}`}></span>
      </span>
    </div>
    <div class="absolute top-2.5 right-2 flex gap-1">
      <button
        type="button"
        data-patrol-one={String(t.id)}
        class="text-slate-500 hover:text-indigo-300 bg-slate-900 hover:bg-indigo-500/10 border border-slate-800 p-1.5 rounded-lg transition"
        title="このLPだけ今すぐパトロール"
      >
        <Icon name="refresh" class="w-3 h-3" />
      </button>
      <form method="post" action={`/dashboard/targets/${t.id}/delete`} data-confirm="本当にこのLPの監視パトロールを終了しますか？（検知履歴も削除されます）">
        <button type="submit" class="text-slate-600 hover:text-red-400 bg-slate-900 hover:bg-red-500/10 border border-slate-800 p-1.5 rounded-lg transition" title="パトロール停止">
          <Icon name="trash" class="w-3 h-3" />
        </button>
      </form>
    </div>
    <a href={t.target_url} target="_blank" rel="noopener noreferrer" class="text-[11px] text-slate-500 hover:text-emerald-400 truncate block mt-1 transition-colors pr-6 font-mono">
      {t.target_url}
    </a>
    <div class="flex items-center gap-1.5 mt-2 min-w-0">
      <RoleBadge role={t.role} />
      {client && <a href={`/clients/${t.client_id}`} class="text-[11px] text-slate-400 hover:text-emerald-300 truncate">{client}</a>}
    </div>
    {(t.paused || t.keywords || t.ignore_rules || t.public_token) && (
      <div class="flex flex-wrap gap-1 mt-2">
        {!!t.paused && <span class="text-[9px] font-bold text-slate-300 bg-slate-800 border border-slate-700 px-1.5 py-0.5 rounded">一時停止中</span>}
        {t.keywords && <span class="text-[9px] font-bold text-amber-300 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded">キーワード監視</span>}
        {t.ignore_rules && <span class="text-[9px] font-bold text-slate-400 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded">除外ルール</span>}
        {t.public_token && <span class="text-[9px] font-bold text-sky-300 bg-sky-500/10 border border-sky-500/20 px-1.5 py-0.5 rounded">共有中</span>}
      </div>
    )}
    {t.last_error && (
      <p class="mt-2 text-[10px] text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-2 py-1 leading-relaxed">⚠ {t.last_error}</p>
    )}
    <div class="flex justify-between items-center mt-3 pt-2 border-t border-slate-800/80 gap-2">
      <span class="text-[9px] text-slate-400 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded font-mono truncate max-w-[40%]">{t.selector}</span>
      <div class="flex gap-3 text-[10px] text-slate-500 text-right shrink-0">
        <span title="最終パトロール確認日時" class="inline-flex items-center gap-0.5">
          <Icon name="eye" class="w-3 h-3 text-slate-600" />
          {t.last_checked_at ? formatJst(t.last_checked_at, true) : '未確認'}
        </span>
        <span title="最後に変更を検知した日時" class="inline-flex items-center gap-0.5">
          <Icon name="edit" class="w-3 h-3 text-emerald-500" />
          {t.last_changed_at ? formatJst(t.last_changed_at, true) : '変更未検知'}
        </span>
      </div>
    </div>
  </div>
);

const TimelineItem: FC<{ h: TimelineRow; appUrl: string }> = ({ h, appUrl }) => {
  const baseline = !!h.is_baseline;
  const summary = (h.ai_summary ?? '').trim();
  const limit = 140;
  const truncated = summary.length > limit;
  const shown = truncated ? summary.slice(0, limit) + '…' : summary;
  const shareUrl = `${appUrl.replace(/\/$/, '')}/share/${h.share_token}`;
  const imp = h.ai_importance ? IMPORTANCE[h.ai_importance] : undefined;
  const tags = parseTags(h.ai_tags);

  return (
    <div class="relative pl-12 group">
      <div
        class={`absolute left-3.5 top-2 w-3 h-3 bg-slate-950 border-2 rounded-full ring-4 ring-slate-900 transition-colors ${baseline ? 'border-slate-500' : 'border-red-500 group-hover:bg-red-500'}`}
      ></div>
      <div class="p-4 border border-slate-800 rounded-2xl hover:border-emerald-500/30 bg-slate-950/40 hover:bg-slate-950/90 transition-all shadow-xl">
        <div class="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 mb-3">
          <div>
            <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
              <span
                class={`inline-flex items-center px-2 py-0.5 rounded text-[9px] font-bold border tracking-wider uppercase ${baseline ? 'bg-slate-500/10 text-slate-400 border-slate-500/20' : 'bg-red-500/10 text-red-400 border-red-500/20'}`}
              >
                {baseline ? '監視開始' : '変更あり'}
              </span>
              {imp && <span class={`inline-flex px-2 py-0.5 rounded text-[9px] font-bold border ${imp.cls}`}>{imp.label}</span>}
              {!baseline && <PriceBadge before={h.prices_before} after={h.prices_after} />}
              {!baseline && <KeywordBadge json={h.keyword_hits} />}
              {!baseline && (h.added_chars > 0 || h.removed_chars > 0) && (
                <span class="text-[9px] font-mono text-slate-500">
                  <span class="text-emerald-400">+{h.added_chars}</span> / <span class="text-red-400">-{h.removed_chars}</span> 文字
                </span>
              )}
            </div>
            <a href={`/targets/${h.target_id}`} class="text-sm font-bold text-slate-100 hover:text-emerald-300">{h.target_name}</a>
          </div>
          <div class="text-[10px] font-mono font-bold text-slate-400 bg-slate-900 border border-slate-800 px-2.5 py-1 rounded-lg shrink-0 self-start">
            {formatJst(h.detected_at)}
          </div>
        </div>

        <p class="text-[11px] text-slate-500 truncate mb-4 font-mono bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800/80">{h.target_url}</p>

        {summary && (
          <div class="mb-4 bg-emerald-950/20 border border-emerald-500/20 p-3.5 rounded-xl">
            <div class="flex items-center gap-1.5 mb-2">
              <span class={`w-1.5 h-1.5 rounded-full bg-emerald-400 ${baseline ? '' : 'animate-pulse'}`}></span>
              <span class="text-xs font-bold text-emerald-400">{baseline ? 'システム通知' : 'AI サマリーレポート'}</span>
            </div>
            <p class="text-[11px] text-slate-300 leading-relaxed break-words whitespace-pre-line">
              {shown}
              {truncated && (
                <a href={`/share/${h.share_token}`} target="_blank" class="text-emerald-400 hover:text-emerald-300 hover:underline font-bold ml-1 inline-flex items-center gap-0.5">
                  続きを読む
                  <Icon name="chev-right" class="w-3 h-3" />
                </a>
              )}
            </p>
            {tags.length > 0 && (
              <div class="flex flex-wrap gap-1.5 mt-2.5">
                {tags.map((t) => (
                  <span class="text-[10px] border border-slate-700 bg-slate-900 text-slate-400 px-2 py-0.5 rounded-md">{t}</span>
                ))}
              </div>
            )}
          </div>
        )}

        <div class="bg-emerald-500/[0.02] p-3 rounded-xl flex flex-col sm:flex-row items-stretch sm:items-center justify-between border border-emerald-500/10 gap-3">
          <div class="text-xs text-slate-400 truncate flex items-center gap-2">
            {baseline ? (
              <>
                <div class="w-1.5 h-1.5 rounded-full bg-slate-500"></div>
                ステータス:
                <span class="font-mono text-slate-400 font-bold bg-slate-900/60 px-1.5 py-0.5 border border-slate-800 rounded">次の変更を待っています</span>
              </>
            ) : (
              <>
                <div class="w-1.5 h-1.5 rounded-full bg-emerald-500"></div>
                共有URL:
                <span class="font-mono text-emerald-400 font-bold bg-slate-900/60 px-1.5 py-0.5 border border-slate-800 rounded truncate">/share/{h.share_token}</span>
              </>
            )}
          </div>
          <div class="flex gap-2 shrink-0">
            {baseline ? (
              <a href={`/share/${h.share_token}`} target="_blank" class="flex-1 sm:flex-none text-xs font-bold bg-slate-900/50 border border-slate-800 text-slate-400 hover:text-white py-2 px-3 rounded-xl transition text-center">
                基準データを見る
              </a>
            ) : (
              <>
                <a href={`/share/${h.share_token}`} target="_blank" class="flex-1 sm:flex-none text-xs font-bold bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 py-2 px-3 rounded-xl transition text-center">
                  詳細ビュー
                </a>
                <button
                  type="button"
                  data-copy={shareUrl}
                  class="flex-1 sm:flex-none text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-2 px-3 rounded-xl shadow-lg shadow-emerald-500/10 transition flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Icon name="copy" class="w-3.5 h-3.5" />
                  コピー
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const PageLink: FC<{ enabled: boolean; href: string; dir: 'prev' | 'next'; n: number }> = (p) => {
  const label = p.dir === 'prev' ? `前の${p.n}件` : `次の${p.n}件`;
  const inner = (
    <>
      {p.dir === 'prev' && <Icon name="chev-left" class="w-3.5 h-3.5" />}
      {label}
      {p.dir === 'next' && <Icon name="chev-right" class="w-3.5 h-3.5" />}
    </>
  );
  return p.enabled ? (
    <a href={p.href} class="px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 transition flex items-center gap-1">
      {inner}
    </a>
  ) : (
    <span class="px-3 py-1.5 bg-slate-950/50 border border-slate-800/50 rounded-lg text-xs font-bold text-slate-600 cursor-not-allowed flex items-center gap-1">{inner}</span>
  );
};
