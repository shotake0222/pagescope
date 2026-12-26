import type { FC } from 'hono/jsx';
import type { ClientReportRow, ClientRow } from '../env';
import { MATRIX_ROWS, reportPeriod, ROLE_LABEL, type ClientTarget, type MatrixColumn } from '../lib/client-report';
import type { GapAnalysis } from '../lib/gemini';
import { formatYen } from '../lib/prices';
import { INDUSTRIES, industryLabel } from '../lib/risks';
import { formatJst } from '../lib/util';
import { AppShell } from './app-shell';
import { Alert, Icon, jsonForScript } from './layout';
import { Card, IMPORTANCE, KeywordBadge, PriceBadge, RoleBadge, Toast } from './parts';

export type ClientCard = ClientRow & { open_risks: number; pages: number; changes: number; last_report_at: number | null };
export interface RecentChange {
  target_id: number;
  target_name: string;
  detected_at: number;
  ai_importance: string | null;
  ai_summary: string | null;
  prices_before: string | null;
  prices_after: string | null;
  keyword_hits: string | null;
  share_token: string;
}

type Flash = { kind: 'success' | 'error' | 'info'; title: string; body?: string };

export const SLOT_FLASH: Record<string, Flash> = {
  registered: { kind: 'success', title: 'ページを監視対象に追加しました', body: '「まとめてチェック」を押すと、待たずに初回データと訴求カルテを作れます。' },
  invalid_url: { kind: 'error', title: 'URLの形式が正しくありません', body: 'https:// から始まるURLを入力してください。' },
  invalid_selector: { kind: 'error', title: 'CSSセレクタの形式が正しくありません', body: '例：.price-box / #main / main h2' },
  domain_limit: { kind: 'error', title: '契約中のプランで監視できるドメイン数の上限です', body: '使っていないドメインのページを削除するか、プラン変更をご相談ください。' },
  page_limit: { kind: 'error', title: 'このドメインは上限の5ページまで登録済みです', body: '不要なページを削除してから、もう一度登録してください。' },
  insert: { kind: 'error', title: '登録できませんでした', body: '時間をおいて再度お試しください。' },
};

const LIST_FLASH: Record<string, Flash> = {
  name: { kind: 'error', title: '商品名・案件名を入力してください' },
  limit: { kind: 'error', title: '商品・案件は100件まで登録できます' },
  deleted: { kind: 'info', title: '商品・案件を削除しました', body: '監視対象と検知履歴は残っています。ダッシュボードから確認できます。' },
};

const input =
  'w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 text-sm text-slate-100 transition';
const label = 'block text-xs font-bold text-slate-300 mb-1.5';
const primary = 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2.5 px-4 rounded-xl text-xs transition disabled:opacity-50 disabled:cursor-not-allowed';
const secondary = 'bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-2.5 px-4 rounded-xl text-xs border border-slate-700 transition disabled:opacity-50 disabled:cursor-not-allowed';

export const ClientsPage: FC<{ email: string; contractUntil: number | null; clients: ClientCard[]; flash?: string }> = (p) => {
  const flash = p.flash ? LIST_FLASH[p.flash] : undefined;
  return (
    <AppShell title="商品・案件" email={p.email} active="clients" contractUntil={p.contractUntil}>
      <main class="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <h1 class="text-2xl font-bold text-white">商品・案件</h1>
        <p class="text-sm text-slate-400 mt-1 mb-6 max-w-2xl leading-relaxed">自社の商品や取引先の案件ごとに、自社LP・競合LP・提携先ページをまとめて管理します。訴求の比較表と月次レポートは、ここから作れます。</p>
        {flash && (
          <Alert kind={flash.kind} title={flash.title}>
            {flash.body}
          </Alert>
        )}
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div class="lg:col-span-2 space-y-3">
            {p.clients.length === 0 && (
              <div class="py-14 px-6 border-2 border-dashed border-slate-800 rounded-2xl text-center">
                <p class="text-sm font-bold text-slate-300">最初の商品・案件を登録しましょう</p>
                <p class="text-xs text-slate-400 mt-2 leading-relaxed">例：自社の「美容液」、取引先の「○○クリニック」</p>
              </div>
            )}
            {p.clients.map((c) => (
              <a href={`/clients/${c.id}`} class="block bg-slate-900 border border-slate-800 hover:border-emerald-500/40 rounded-2xl p-5 transition">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-base font-bold text-white break-words min-w-0">{c.name}</p>
                  <span class="text-[11px] text-slate-400 border border-slate-700 rounded px-2 py-0.5">{c.in_house ? '自社' : '取引先'}・{industryLabel(c.industry)}</span>
                </div>
                <dl class="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-400">
                  <Pair k="監視ページ" v={`${c.pages}件`} />
                  <Pair k="30日の変更" v={`${c.changes}件`} />
                  <Pair k="未対応の表示" v={`${c.open_risks}件`} alert={c.open_risks > 0} />
                  <Pair k="前回のレポート" v={c.last_report_at ? formatJst(c.last_report_at).slice(0, 10) : 'なし'} />
                </dl>
              </a>
            ))}
          </div>
          <div>
            <Card title="商品・案件を追加" icon="cog">
              <form method="post" action="/clients" class="space-y-4">
                <div>
                  <label class={label} for="c-name">商品名・案件名</label>
                  <input id="c-name" name="name" required maxlength={100} placeholder="例：○○化粧品 美容液" class={input} />
                </div>
                <KindSelect />
                <IndustrySelect value="cosme" />
                <button type="submit" class={`w-full ${primary}`}>追加する</button>
              </form>
            </Card>
          </div>
        </div>
      </main>
    </AppShell>
  );
};

const Pair: FC<{ k: string; v: string; alert?: boolean }> = (p) => (
  <div class="flex gap-1.5">
    <dt>{p.k}</dt>
    <dd class={`font-bold ${p.alert ? 'text-amber-300' : 'text-slate-200'}`}>{p.v}</dd>
  </div>
);

const KindSelect: FC<{ value?: 'own' | 'client' }> = ({ value }) => (
  <fieldset>
    <legend class={label}>種類</legend>
    <div class="space-y-2 text-xs text-slate-200">
      <label class="flex items-start gap-2 cursor-pointer leading-relaxed">
        <input type="radio" name="kind" value="own" required checked={value === 'own'} class="mt-0.5 accent-emerald-500" />
        自社の商品・サービス
      </label>
      <label class="flex items-start gap-2 cursor-pointer leading-relaxed">
        <input type="radio" name="kind" value="client" required checked={value === 'client'} class="mt-0.5 accent-emerald-500" />
        取引先の案件（レポートの宛名に「様」が付きます）
      </label>
    </div>
  </fieldset>
);

const IndustrySelect: FC<{ value: string }> = ({ value }) => (
  <div>
    <label class={label} for="c-ind">業種（表示チェックの観点が変わります）</label>
    <select id="c-ind" name="industry" class={input}>
      {INDUSTRIES.map((i) => (
        <option value={i.id} selected={i.id === value}>{i.label}</option>
      ))}
    </select>
  </div>
);

export const RoleSelect: FC<{ value?: string; id: string; class?: string }> = (p) => (
  <select id={p.id} name="role" class={p.class ?? input}>
    <option value="competitor" selected={p.value === 'competitor'}>競合のページ</option>
    <option value="own" selected={p.value === 'own'}>自社（取引先の案件なら、その会社）のページ</option>
    <option value="partner" selected={p.value === 'partner'}>提携先・アフィリエイトのページ</option>
  </select>
);

const CLIENT_FLASH: Record<string, Flash> = {
  ...SLOT_FLASH,
  created: { kind: 'success', title: '商品・案件を追加しました', body: '続けて、自社LPと競合LPのURLを登録してください。' },
  saved: { kind: 'success', title: '設定を保存しました' },
  assigned: { kind: 'success', title: 'ページを追加しました' },
  compared: { kind: 'success', title: '訴求の差の分析を更新しました' },
  ai_error: { kind: 'error', title: 'AIによる分析に失敗しました', body: 'しばらく待ってから、もう一度お試しください。' },
  ai_limit: { kind: 'error', title: '1日に作成できる上限（20回）に達しました', body: '明日以降に再度お試しください。' },
  need_two: { kind: 'info', title: '比較には、訴求カルテが2ページ分以上必要です', body: '自社と競合のページを登録し、「まとめてチェック」を実行してください。' },
  no_targets: { kind: 'info', title: '監視対象がないため、レポートを作れませんでした' },
  report_deleted: { kind: 'info', title: 'レポートを削除しました' },
};

export const ClientPage: FC<{
  email: string;
  contractUntil: number | null;
  client: ClientRow;
  targets: ClientTarget[];
  matrix: MatrixColumn[];
  gap: GapAnalysis | null;
  changes: RecentChange[];
  reports: ClientReportRow[];
  riskCounts: Record<string, number>;
  loose: { id: number; target_name: string }[];
  brandReady: boolean;
  flash?: string;
  added: number;
  skipped: number;
}> = (p) => {
  const c = p.client;
  const flash: Flash | undefined =
    p.flash === 'bulk'
      ? {
          kind: p.added ? 'success' : 'error',
          title: `${p.added}件を登録しました`,
          body: p.skipped ? `${p.skipped}件は登録できませんでした（URLの誤り、登録済み、または契約の上限）。` : '「まとめてチェック」を押すと、初回データと訴求カルテを作れます。',
        }
      : p.flash
        ? CLIENT_FLASH[p.flash]
        : undefined;
  const ready = p.matrix.filter((m) => m.profile).length;
  const openRisks = Object.values(p.riskCounts).reduce((a, b) => a + b, 0);
  const unchecked = p.targets.filter((t) => !t.last_checked_at).length;

  return (
    <AppShell title={c.name} email={p.email} active="clients" contractUntil={p.contractUntil}>
      <header class="bg-gradient-to-b from-slate-900 to-slate-950 border-b border-slate-900">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <a href="/clients" class="text-xs text-slate-400 hover:text-emerald-400">← 商品・案件の一覧</a>
          <div class="mt-3 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div class="min-w-0">
              <h1 class="text-2xl font-bold text-white break-words">{c.name}</h1>
              <p class="text-xs text-slate-400 mt-1">
                {c.in_house ? '自社の商品' : '取引先の案件'}・{industryLabel(c.industry)}・監視ページ {p.targets.length}件
                {openRisks > 0 && (
                  <a href={`/risks?client_id=${c.id}`} class="ml-2 text-amber-300 font-bold underline underline-offset-2">未対応の表示 {openRisks}件</a>
                )}
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" id="patrol-btn" disabled={!p.targets.length} class={`${secondary} flex items-center gap-1.5`}>
                <Icon name="refresh" id="patrol-icon" class="w-3.5 h-3.5" />
                <span id="patrol-text">まとめてチェック</span>
              </button>
              <form method="post" action={`/clients/${c.id}/reports`} class="flex gap-2" data-busy="レポートを作成しています…">
                <select name="period" aria-label="レポートの期間" class="bg-slate-950 border border-slate-700 text-slate-200 text-xs font-bold rounded-xl px-3">
                  <option value="last30">直近30日</option>
                  <option value="prev_month">先月分</option>
                </select>
                <button type="submit" disabled={!p.targets.length} class={primary}>月次レポートを作る</button>
              </form>
            </div>
          </div>
        </div>
      </header>

      <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {flash && (
          <Alert kind={flash.kind} title={flash.title}>
            {flash.body}
          </Alert>
        )}
        {unchecked > 0 && (
          <Alert kind="info" title={`まだ一度もチェックしていないページが${unchecked}件あります`}>
            「まとめてチェック」を押すと、初回データと訴求カルテができます。押さなくても、1時間以内に自動でチェックします。
          </Alert>
        )}
        {!p.brandReady && p.targets.length > 0 && (
          <Alert kind="info" title="月次レポートに自社名とロゴを載せられます">
            <a href="/settings#brand" class="text-emerald-400 underline">設定</a>で会社名・ロゴ・色を登録してください。
          </Alert>
        )}

        <section id="compare" class="bg-slate-900 p-5 rounded-2xl border border-slate-800 min-w-0">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 class="text-base font-bold text-white">訴求の比較表</h2>
              <p class="text-xs text-slate-400 mt-0.5">各ページの内容をAIが同じ項目に整理しています。ページが変わると自動で更新されます。</p>
            </div>
            <form method="post" action={`/clients/${c.id}/compare`} data-busy="分析しています…">
              <button type="submit" disabled={ready < 2} class={secondary}>{p.gap ? '差の分析を更新' : '自社と競合の差を分析'}</button>
            </form>
          </div>
          {p.matrix.length === 0 ? (
            <p class="text-sm text-slate-400 py-8 text-center">下のフォームから、自社LPと競合LPのURLを登録してください。</p>
          ) : (
            <Matrix cols={p.matrix} />
          )}
          {p.gap && <Gap gap={p.gap} />}
        </section>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div class="lg:col-span-2 space-y-6 min-w-0">
            <Card title="監視ページ" icon="link" note={`${p.targets.length}件`}>
              {p.targets.length === 0 ? (
                <p class="text-sm text-slate-400 py-4">まだ登録がありません。</p>
              ) : (
                <ul class="divide-y divide-slate-800">
                  {p.targets.map((t) => (
                    <li class="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                          <RoleBadge role={t.role} />
                          <a href={`/targets/${t.id}`} class="text-sm font-bold text-slate-100 hover:text-emerald-300 break-words">{t.target_name}</a>
                        </div>
                        <p class="text-[11px] text-slate-500 font-mono truncate mt-1">{t.target_url}</p>
                        {t.last_error && <p class="text-[11px] text-red-300 mt-1 leading-relaxed">⚠ {t.last_error}</p>}
                      </div>
                      <div class="text-[11px] text-slate-400 text-right shrink-0">
                        <p>{t.last_checked_at ? `${formatJst(t.last_checked_at, true)} 確認` : '未チェック'}</p>
                        {!!t.paused && <p class="text-slate-300">一時停止中</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="ページを登録" icon="db" note="1行に1件・まとめて登録できます">
              <div class="mb-5 bg-slate-950 border border-slate-800 rounded-xl p-4">
                <label class={label} for="disc-url">サイトのURLから、監視すべきページを探す</label>
                <div class="flex flex-col sm:flex-row gap-2">
                  <input id="disc-url" type="url" placeholder="https://competitor.example.com/" class={input} data-discover-url />
                  <button type="button" data-discover-run class={`${secondary} shrink-0`}>候補を探す</button>
                </div>
                <div data-discover-output class="hidden"></div>
              </div>
              <form method="post" action={`/clients/${c.id}/bulk`} class="space-y-4">
                <div>
                  <label class={label} for="bulk-role">ページの種類</label>
                  <RoleSelect id="bulk-role" />
                </div>
                <div>
                  <label class={label} for="bulk-lines">ページ名とURL</label>
                  <textarea id="bulk-lines" name="lines" rows={5} required class={`${input} font-mono text-xs leading-relaxed`} placeholder={'A社 春キャンペーンLP, https://a.example.com/lp/\nB社 料金ページ, https://b.example.com/price/'} data-bulk-lines></textarea>
                  <p class="text-[11px] text-slate-400 mt-1.5">自社ページと提携先ページは、表示チェックが自動でオンになります。</p>
                </div>
                <button type="submit" class={primary}>登録する</button>
              </form>
              {p.loose.length > 0 && (
                <form method="post" action={`/clients/${c.id}/assign`} class="mt-6 pt-5 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
                  <div>
                    <label class={label} for="as-t">商品・案件が未設定のページを追加</label>
                    <select id="as-t" name="target_id" class={input}>
                      {p.loose.map((t) => (
                        <option value={String(t.id)}>{t.target_name}</option>
                      ))}
                    </select>
                  </div>
                  <RoleSelect id="as-r" />
                  <button type="submit" class={secondary}>追加</button>
                </form>
              )}
            </Card>

            <Card title="最近の変更" icon="bell">
              {p.changes.length === 0 ? (
                <p class="text-sm text-slate-400 py-4">まだ変更は見つかっていません。</p>
              ) : (
                <ul class="divide-y divide-slate-800">
                  {p.changes.map((h) => {
                    const imp = h.ai_importance ? IMPORTANCE[h.ai_importance] : undefined;
                    return (
                      <li class="py-3 first:pt-0 last:pb-0">
                        <div class="flex flex-wrap items-center gap-1.5 mb-1">
                          <a href={`/share/${h.share_token}`} target="_blank" class="text-sm font-bold text-slate-100 hover:text-emerald-300">{h.target_name}</a>
                          <span class="text-[11px] font-mono text-slate-400">{formatJst(h.detected_at, true)}</span>
                          {imp && <span class={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold border ${imp.cls}`}>{imp.label}</span>}
                          <PriceBadge before={h.prices_before} after={h.prices_after} />
                          <KeywordBadge json={h.keyword_hits} />
                        </div>
                        <p class="text-xs text-slate-400 leading-relaxed line-clamp-2">{h.ai_summary}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          <div class="space-y-6 min-w-0">
            <Card title="月次レポート" icon="doc">
              {p.reports.length === 0 ? (
                <p class="text-xs text-slate-400 leading-relaxed">まだありません。変更がなくても、現在の比較表と改善案をまとめた初回レポートを作れます。</p>
              ) : (
                <ul class="space-y-2">
                  {p.reports.map((r) => (
                    <li>
                      <a href={`/report/${r.share_token}`} class="block bg-slate-950 border border-slate-800 hover:border-emerald-500/40 rounded-xl p-3 transition">
                        <p class="text-[11px] text-slate-400">{reportPeriod(r.period_start, r.period_end)}{r.auto ? '・自動作成' : ''}</p>
                        <p class="text-xs font-bold text-slate-100 mt-1 leading-relaxed">{r.headline}</p>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="商品・案件の設定" icon="cog">
              <form method="post" action={`/clients/${c.id}`} class="space-y-4">
                <div>
                  <label class={label} for="e-name">商品名・案件名</label>
                  <input id="e-name" name="name" value={c.name} required maxlength={100} class={input} />
                </div>
                <KindSelect value={c.in_house ? 'own' : 'client'} />
                <IndustrySelect value={c.industry} />
                <div>
                  <label class={label} for="e-memo">社内メモ（レポートには載りません）</label>
                  <textarea id="e-memo" name="memo" rows={3} maxlength={2000} class={input}>{c.memo}</textarea>
                </div>
                <label class="flex items-start gap-2 text-xs text-slate-300 cursor-pointer leading-relaxed">
                  <input type="checkbox" name="monthly" value="1" checked={!!c.monthly} class="mt-0.5 accent-emerald-500" />
                  毎月1日に、先月分の月次レポートを自動で作る
                </label>
                <button type="submit" class={secondary}>保存する</button>
              </form>
              <form method="post" action={`/clients/${c.id}/delete`} class="mt-4 pt-4 border-t border-slate-800" data-confirm="この商品・案件を削除しますか？ 作成済みの月次レポートも削除されます（監視対象と検知履歴は残ります）。">
                <button type="submit" class="text-xs text-red-400 hover:text-red-300 underline underline-offset-2">商品・案件を削除</button>
              </form>
            </Card>
          </div>
        </div>
      </main>
      <Toast />
      <script type="application/json" id="dashboard-data" dangerouslySetInnerHTML={{ __html: jsonForScript({ targets: p.targets.map((t) => ({ id: t.id, name: t.target_name })) }) }} />
      <script src="/assets/dashboard.js" defer></script>
    </AppShell>
  );
};

export function priceRange(c: MatrixColumn): string {
  if (c.priceMin === null || c.priceMax === null) return '';
  return c.priceMin === c.priceMax ? formatYen(c.priceMin) : `${formatYen(c.priceMin)} 〜 ${formatYen(c.priceMax)}`;
}

const Matrix: FC<{ cols: MatrixColumn[] }> = ({ cols }) => (
  <div class="overflow-x-auto -mx-5 px-5 pb-2" tabindex={0} aria-label="訴求の比較表（横にスクロールできます）">
    <table class="text-xs border-separate border-spacing-0 w-full">
      <thead>
        <tr>
          <th class="sticky left-0 z-10 bg-slate-900 text-left p-3 w-28 min-w-28 border-b border-slate-700"></th>
          {cols.map((c) => (
            <th class={`text-left align-bottom p-3 min-w-[200px] border-b ${c.role === 'own' ? 'bg-emerald-500/10 border-emerald-500/50' : 'border-slate-700'}`}>
              <RoleBadge role={c.role} />
              <a href={`/targets/${c.id}`} class="block mt-1.5 text-sm font-bold text-white hover:text-emerald-300 break-words">{c.name}</a>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {MATRIX_ROWS.map(({ key, label: l }) => (
          <tr>
            <th class="sticky left-0 z-10 bg-slate-900 text-left align-top p-3 text-slate-400 font-medium border-b border-slate-800">{l}</th>
            {cols.map((c) => {
              const v = c.profile?.[key];
              return (
                <td class={`align-top p-3 text-slate-200 leading-relaxed border-b border-slate-800 ${c.role === 'own' ? 'bg-emerald-500/5' : ''}`}>
                  {!c.profile ? (
                    key === 'angle' ? <span class="text-slate-500">チェック後に表示されます</span> : ''
                  ) : Array.isArray(v) ? (
                    v.length ? <ul class="space-y-1">{v.map((x) => <li>・{x}</li>)}</ul> : <span class="text-slate-500">記載なし</span>
                  ) : v ? (
                    <span class={key === 'angle' ? 'font-bold text-emerald-300' : ''}>{v}</span>
                  ) : (
                    <span class="text-slate-500">記載なし</span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
        <tr>
          <th class="sticky left-0 z-10 bg-slate-900 text-left align-top p-3 text-slate-400 font-medium">金額の幅</th>
          {cols.map((c) => (
            <td class={`align-top p-3 text-slate-200 ${c.role === 'own' ? 'bg-emerald-500/5' : ''}`}>{priceRange(c) || <span class="text-slate-500">—</span>}</td>
          ))}
        </tr>
      </tbody>
    </table>
  </div>
);

const Gap: FC<{ gap: GapAnalysis }> = ({ gap }) => (
  <div class="mt-5 pt-5 border-t border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
    <GapList title="競合にあって、自社にないもの" items={gap.gaps} />
    <GapList title="自社が打ち出せる違い" items={gap.strengths} />
    <GapList title="競合の多くに共通する訴求" items={gap.common} />
    {gap.tests.length > 0 && (
      <div>
        <h3 class="text-xs font-bold text-white mb-2">次に試したいこと</h3>
        <ol class="space-y-2.5 text-xs text-slate-300 leading-relaxed">
          {gap.tests.map((t, i) => (
            <li>
              <span class="font-bold text-emerald-300">{i + 1}. {t.title}</span>
              <span class="block mt-0.5">{t.detail}</span>
            </li>
          ))}
        </ol>
      </div>
    )}
  </div>
);

const GapList: FC<{ title: string; items: string[] }> = ({ title, items }) =>
  items.length ? (
    <div>
      <h3 class="text-xs font-bold text-white mb-2">{title}</h3>
      <ul class="space-y-1.5 text-xs text-slate-300 leading-relaxed">
        {items.map((x) => (
          <li>・{x}</li>
        ))}
      </ul>
    </div>
  ) : null;

export { ROLE_LABEL };
