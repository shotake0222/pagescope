import type { FC } from 'hono/jsx';
import type { WeeklyReportRow } from '../env';
import { formatJst } from '../lib/util';
import { periodLabel } from '../lib/weekly';
import { AppShell } from './app-shell';
import { Alert, Icon, Layout, LogoMark, Wordmark } from './layout';
import { IMPORTANCE, KeywordBadge, parseList, parseTags, PriceBadge } from './parts';

export interface WeeklyItem {
  target_id: number;
  target_name: string;
  detected_at: number;
  ai_summary: string | null;
  ai_importance: string | null;
  ai_tags: string | null;
  prices_before: string | null;
  prices_after: string | null;
  keyword_hits: string | null;
  share_token: string;
}

const FLASH: Record<string, { kind: 'error' | 'info'; title: string }> = {
  limit: { kind: 'error', title: '週次レポートの手動作成は1日3回までです。明日以降に再度お試しください。' },
  no_targets: { kind: 'info', title: '監視中のLPがないため、レポートを作成できませんでした。' },
};

export const ReportsPage: FC<{ email: string; contractUntil: number | null; reports: WeeklyReportRow[]; hasTargets: boolean; flash?: string }> = (p) => {
  const flash = p.flash ? FLASH[p.flash] : undefined;
  return (
    <AppShell title="週次レポート" email={p.email} active="reports" contractUntil={p.contractUntil}>
      <main class="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <h1 class="text-2xl font-bold text-white">週次AIレポート</h1>
            <p class="text-sm text-slate-400 mt-1">毎週月曜 9:00 に、直近1週間の競合LPの動きをAIがまとめます。URLを共有すれば、そのまま社内やクライアントへの報告に使えます。</p>
          </div>
          <form method="post" action="/reports/generate">
            <button type="submit" disabled={!p.hasTargets} class="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold py-2.5 px-4 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap">
              <Icon name="bolt" class="w-3.5 h-3.5" />
              直近7日分を今すぐ作成
            </button>
          </form>
        </div>
        {flash && <Alert kind={flash.kind} title={flash.title} />}
        {p.reports.length === 0 ? (
          <div class="text-center py-16 px-4 border-2 border-dashed border-slate-800 rounded-2xl bg-slate-950/30">
            <Icon name="doc" class="w-8 h-8 text-slate-600 mx-auto mb-3" />
            <p class="text-sm font-bold text-slate-400">まだ週次レポートはありません</p>
            <p class="text-xs text-slate-500 mt-2">{p.hasTargets ? '次の月曜 9:00 に最初のレポートが届きます。右上のボタンで今すぐ作成することもできます。' : 'ダッシュボードで監視するLPを登録すると、毎週レポートが作成されます。'}</p>
          </div>
        ) : (
          <div class="space-y-3">
            {p.reports.map((r) => (
              <a href={`/weekly/${r.share_token}`} class="block bg-slate-900 border border-slate-800 hover:border-indigo-500/40 rounded-2xl p-5 transition">
                <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mb-1.5">
                  <span class="font-mono">{periodLabel(r.period_start, r.period_end)}</span>
                  <span class={`font-bold px-2 py-0.5 rounded border ${r.change_count ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' : 'text-slate-400 border-slate-700'}`}>変更 {r.change_count} 件</span>
                </div>
                <p class="text-base font-bold text-white">{r.headline}</p>
                <p class="text-xs text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">{r.summary}</p>
              </a>
            ))}
          </div>
        )}
      </main>
    </AppShell>
  );
};

export const WeeklyReportPage: FC<{ r: WeeklyReportRow; items: WeeklyItem[]; isOwner: boolean }> = ({ r, items, isOwner }) => {
  const highlights = parseList(r.highlights);
  const actions = parseList(r.actions);
  return (
    <Layout title={`週次レポート ${periodLabel(r.period_start, r.period_end)} - PageScope`} noindex head={<script src="/assets/share.js" defer></script>}>
      <header class="border-b border-slate-800 bg-slate-950/80 backdrop-blur-md sticky top-0 z-50 px-4 py-3 sm:px-6 print-plain">
        <div class="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <a href={isOwner ? '/reports' : '/'} class="flex items-center gap-3 min-w-0">
            <LogoMark size="sm" />
            <Wordmark class="text-sm" />
            <span class="text-[10px] bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 px-2 py-0.5 rounded font-mono font-bold uppercase tracking-wider hidden sm:inline">Weekly Report</span>
          </a>
          <button type="button" data-print class="no-print bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-600 transition flex items-center gap-1.5">
            <Icon name="download" class="w-3.5 h-3.5" />
            PDF化
          </button>
        </div>
      </header>
      <main class="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 print-plain">
        <p class="text-xs font-mono text-slate-500">
          {periodLabel(r.period_start, r.period_end)} ・ 変更 {r.change_count} 件 ・ 作成 {formatJst(r.created_at)}
        </p>
        <h1 class="text-2xl sm:text-3xl font-extrabold text-white mt-2 leading-snug">{r.headline}</h1>
        <section class="mt-6 bg-gradient-to-r from-indigo-950/40 to-slate-900 border border-indigo-500/20 rounded-2xl p-5 sm:p-6">
          <h2 class="text-xs font-bold text-indigo-300 tracking-wider mb-2">今週の総括</h2>
          <p class="text-sm text-slate-200 leading-loose whitespace-pre-line">{r.summary}</p>
        </section>
        {(highlights.length > 0 || actions.length > 0) && (
          <div class="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            {highlights.length > 0 && (
              <section class="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <h2 class="text-xs font-bold text-emerald-300 tracking-wider mb-3">今週のハイライト</h2>
                <ul class="space-y-2 text-sm text-slate-300 leading-relaxed">
                  {highlights.map((h) => (
                    <li class="flex gap-2"><span class="text-emerald-400 shrink-0">●</span>{h}</li>
                  ))}
                </ul>
              </section>
            )}
            {actions.length > 0 && (
              <section class="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <h2 class="text-xs font-bold text-amber-300 tracking-wider mb-3">来週のアクション</h2>
                <ol class="space-y-2 text-sm text-slate-300 leading-relaxed">
                  {actions.map((a, i) => (
                    <li class="flex gap-2"><span class="text-amber-400 font-bold shrink-0">{i + 1}.</span>{a}</li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        )}
        {items.length > 0 && (
          <section class="mt-8">
            <h2 class="text-sm font-bold text-white mb-3">今週検知した変更（{items.length}件）</h2>
            <ul class="space-y-3">
              {items.map((h) => {
                const imp = h.ai_importance ? IMPORTANCE[h.ai_importance] : undefined;
                return (
                  <li class="bg-slate-900 border border-slate-800 rounded-xl p-4">
                    <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
                      <span class="text-sm font-bold text-slate-100 mr-1">{h.target_name}</span>
                      <span class="text-[11px] font-mono text-slate-500">{formatJst(h.detected_at)}</span>
                      {imp && <span class={`inline-flex px-2 py-0.5 rounded text-[9px] font-bold border ${imp.cls}`}>{imp.label}</span>}
                      <PriceBadge before={h.prices_before} after={h.prices_after} />
                      <KeywordBadge json={h.keyword_hits} />
                      {parseTags(h.ai_tags).map((t) => (
                        <span class="text-[10px] border border-slate-700 text-slate-400 px-1.5 py-0.5 rounded">{t}</span>
                      ))}
                    </div>
                    <p class="text-xs text-slate-400 leading-relaxed line-clamp-3">{h.ai_summary}</p>
                    <a href={`/share/${h.share_token}`} target="_blank" class="no-print mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:text-emerald-300">
                      差分レポートを開く <Icon name="chev-right" class="w-3 h-3" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
      <footer class="no-print text-center py-10 text-[11px] text-slate-600">
        🔍 競合LPの変化をAIが毎週レポート：<a href="/" class="text-emerald-500 hover:underline">PageScope</a>
      </footer>
    </Layout>
  );
};
