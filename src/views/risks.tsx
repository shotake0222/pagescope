import type { FC } from 'hono/jsx';
import type { ClientRow, RiskRow } from '../env';
import { SEVERITY_LABEL, showQuote } from '../lib/risks';
import { formatJst } from '../lib/util';
import { AppShell } from './app-shell';
import { Alert, Icon } from './layout';
import { RoleBadge } from './parts';

export type RiskListRow = RiskRow & { target_name: string; target_url: string; role: string; client_name: string | null };

export const SEVERITY_CLS: Record<string, string> = {
  high: 'border-red-500/40 bg-red-500/10 text-red-300',
  medium: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  low: 'border-slate-600 bg-slate-800 text-slate-300',
};

const FLASH: Record<string, { kind: 'success' | 'error' | 'info'; title: string }> = {
  cleared: { kind: 'success', title: '「根拠確認済み」として記録しました。同じ表現が残っている間は、再度お知らせしません。' },
  open: { kind: 'info', title: '「未対応」に戻しました。' },
  note: { kind: 'error', title: '確認した内容（根拠資料の名前や保存場所など）を入力してください。' },
};

const TABS = [
  { id: 'open', label: '未対応' },
  { id: 'cleared', label: '根拠確認済み' },
  { id: 'gone', label: '表示なし' },
];

export const RisksPage: FC<{
  email: string;
  contractUntil: number | null;
  rows: RiskListRow[];
  counts: Record<string, number>;
  clients: ClientRow[];
  clientId: number | null;
  status: string;
  checkedPages: number;
  flash?: string;
}> = (p) => {
  const flash = p.flash ? FLASH[p.flash] : undefined;
  const q = (status: string) => `/risks?status=${status}${p.clientId ? `&client_id=${p.clientId}` : ''}`;
  return (
    <AppShell title="表示チェック" email={p.email} active="risks" contractUntil={p.contractUntil}>
      <main class="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
          <div class="max-w-2xl">
            <h1 class="text-2xl font-bold text-white">表示チェック</h1>
            <p class="text-sm text-slate-400 mt-1 leading-relaxed">薬機法・景品表示法などの観点で、根拠や表現を確認したほうがよい箇所を挙げています。対象は{p.checkedPages}ページです。</p>
          </div>
          <a href={`/risks/export.csv${p.clientId ? `?client_id=${p.clientId}` : ''}`} class="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold py-2.5 px-4 rounded-xl border border-slate-700 transition flex items-center gap-1.5 self-start whitespace-nowrap">
            <Icon name="download" class="w-3.5 h-3.5" />
            確認記録をCSVで出力
          </a>
        </div>
        <p class="text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 mb-6 leading-relaxed">
          ここに出るのは確認の候補です。違反かどうかの判定や法的な助言ではなく、見落としもありえます。最終的な判断は、社内の責任者や専門家が行ってください。
        </p>
        {flash && <Alert kind={flash.kind} title={flash.title} />}

        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div class="flex gap-1" role="navigation" aria-label="状態で絞り込み">
            {TABS.map((t) => (
              <a href={q(t.id)} aria-current={p.status === t.id ? 'page' : undefined} class={`px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap ${p.status === t.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'}`}>
                {t.label} {p.counts[t.id] ?? 0}
              </a>
            ))}
          </div>
          {p.clients.length > 0 && (
            <form method="get" action="/risks">
              <input type="hidden" name="status" value={p.status} />
              <select name="client_id" data-autosubmit aria-label="クライアントで絞り込み" class="w-full sm:w-auto bg-slate-950 border border-slate-700 text-slate-200 text-xs font-bold rounded-lg px-3 py-2.5">
                <option value="">すべてのクライアント</option>
                {p.clients.map((c) => (
                  <option value={String(c.id)} selected={p.clientId === c.id}>{c.name}</option>
                ))}
              </select>
            </form>
          )}
        </div>

        {p.rows.length === 0 ? (
          <div class="py-14 px-6 border-2 border-dashed border-slate-800 rounded-2xl text-center">
            <p class="text-sm font-bold text-slate-300">{p.checkedPages === 0 ? '表示チェックの対象ページがありません' : '該当する指摘はありません'}</p>
            <p class="text-xs text-slate-400 mt-2 leading-relaxed">
              {p.checkedPages === 0 ? '「自社」または「提携先」としてページを登録すると、自動で対象になります。競合ページは、各ページの設定でオンにできます。' : '新しい指摘が見つかると、ここに表示されます。'}
            </p>
          </div>
        ) : (
          <ul class="space-y-3">
            {p.rows.map((r) => (
              <li class="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                  <span class={`font-bold px-2 py-0.5 rounded border ${SEVERITY_CLS[r.severity] ?? SEVERITY_CLS.low}`}>{SEVERITY_LABEL[r.severity] ?? r.severity}</span>
                  <span class="font-bold text-slate-200">{r.category}</span>
                  <RoleBadge role={r.role} />
                  <a href={`/targets/${r.target_id}`} class="hover:text-emerald-300 underline underline-offset-2">{r.client_name ? `${r.client_name} / ` : ''}{r.target_name}</a>
                  <span>{formatJst(r.first_seen_at).slice(0, 10)} から</span>
                </div>
                <blockquote class="mt-3 text-sm font-bold text-white leading-relaxed break-words">{showQuote(r.quote)}</blockquote>
                <dl class="mt-3 grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs leading-relaxed">
                  <dt class="text-slate-400 whitespace-nowrap">確認の理由</dt>
                  <dd class="text-slate-200">{r.reason}</dd>
                  <dt class="text-slate-400 whitespace-nowrap">見直し案</dt>
                  <dd class="text-slate-200">{r.suggestion}</dd>
                  {r.note && (
                    <>
                      <dt class="text-slate-400 whitespace-nowrap">確認内容</dt>
                      <dd class="text-slate-200 whitespace-pre-line">{r.note}<span class="text-slate-400">（{r.handled_by}・{formatJst(r.updated_at)}）</span></dd>
                    </>
                  )}
                </dl>
                <div class="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
                  {r.status === 'open' && (
                    <form method="post" action={`/risks/${r.id}`} class="flex flex-col sm:flex-row gap-2 grow">
                      <Hidden status="cleared" view={p.status} clientId={p.clientId} />
                      <input name="note" maxlength={1000} aria-label="確認した内容" placeholder="確認した内容（例：調査票あり 共有フォルダ/根拠/2026-11）" class="grow px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-emerald-500" />
                      <button type="submit" class="bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold py-2 px-3 rounded-lg text-xs border border-slate-600 whitespace-nowrap">根拠確認済みにする</button>
                    </form>
                  )}
                  {r.status === 'cleared' && (
                    <form method="post" action={`/risks/${r.id}`}>
                      <Hidden status="open" view={p.status} clientId={p.clientId} />
                      <input type="hidden" name="note" value={r.note} />
                      <button type="submit" class="text-xs text-slate-300 hover:text-white underline underline-offset-2">未対応に戻す</button>
                    </form>
                  )}
                  {r.share_token && (
                    <a href={`/share/${r.share_token}`} target="_blank" class="text-xs text-emerald-400 hover:underline whitespace-nowrap">検知時点の記録</a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
      <script src="/assets/confirm.js" defer></script>
    </AppShell>
  );
};

const Hidden: FC<{ status: string; view: string; clientId: number | null }> = (p) => (
  <>
    <input type="hidden" name="status" value={p.status} />
    <input type="hidden" name="view" value={p.view} />
    {p.clientId && <input type="hidden" name="client_id" value={String(p.clientId)} />}
  </>
);
