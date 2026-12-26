import type { FC } from 'hono/jsx';
import type { TargetRow } from '../env';
import { formatYen, parsePrices } from '../lib/prices';
import { formatJst } from '../lib/util';
import { PriceChart, WeeklyBars, type PricePointSeries } from './charts';
import { Icon, Layout, LogoMark, Wordmark } from './layout';
import { Card, IMPORTANCE, KeywordBadge, parseTags, PriceBadge } from './parts';
import type { TargetHistory } from './target';

/** クライアント共有ページ（監視対象ごとの公開ページ。ログイン不要） */
export const PublicTargetPage: FC<{
  t: Pick<TargetRow, 'target_name' | 'target_url' | 'selector' | 'last_checked_at' | 'last_prices' | 'check_count' | 'paused'>;
  histories: TargetHistory[];
  changeCount: number;
  priceSeries: PricePointSeries[];
  weeks: { label: string; count: number }[];
  ownerCompany: string;
  logoKey: string | null;
}> = (p) => {
  const prices = parsePrices(p.t.last_prices);
  const changes = p.histories.filter((h) => !h.is_baseline);
  return (
    <Layout title={`${p.t.target_name} 競合LPモニタリング${p.ownerCompany ? '' : ' - PageScope'}`} noindex head={<script src="/assets/share.js" defer></script>}>
      <header class="border-b border-slate-800 bg-slate-950/80 backdrop-blur-md sticky top-0 z-50 px-4 py-3 sm:px-6 print-plain">
        <div class="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            {p.logoKey ? (
              <img src={`/brand/${p.logoKey}`} alt={p.ownerCompany} class="bg-white rounded p-1 max-h-9 max-w-[160px] object-contain" />
            ) : p.ownerCompany ? (
              <span class="text-sm font-bold text-white truncate">{p.ownerCompany}</span>
            ) : (
              <>
                <LogoMark size="sm" />
                <Wordmark class="text-sm" />
              </>
            )}
            <span class="text-[10px] bg-sky-500/10 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded font-mono font-bold uppercase tracking-wider hidden sm:inline">Monitoring Report</span>
          </div>
          <button type="button" data-print class="no-print bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-600 transition flex items-center gap-1.5">
            <Icon name="download" class="w-3.5 h-3.5" />
            PDF化
          </button>
        </div>
      </header>
      <main class="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6 print-plain">
        <div>
          {p.ownerCompany && <p class="text-xs text-slate-500 mb-1">{p.ownerCompany} による競合モニタリング</p>}
          <h1 class="text-2xl font-bold text-white break-words">{p.t.target_name}</h1>
          <a href={p.t.target_url} target="_blank" rel="noopener noreferrer nofollow" class="text-xs font-mono text-slate-500 hover:text-emerald-400 break-all">
            {p.t.target_url}
          </a>
          <div class="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            <Mini k="監視状況" v={p.t.paused ? '一時停止中' : '自動監視中'} />
            <Mini k="チェック回数" v={`${p.t.check_count.toLocaleString('ja-JP')}回`} />
            <Mini k="変更検知" v={`${p.changeCount}件`} />
            <Mini k="最終チェック" v={p.t.last_checked_at ? formatJst(p.t.last_checked_at, true) : '—'} />
          </div>
        </div>

        <div class="grid grid-cols-1 gap-6">
          <Card title="価格の推移" icon="db">
            <PriceChart points={p.priceSeries} />
            {prices.length > 0 && (
              <ul class="mt-4 space-y-1">
                {prices.slice(0, 8).map((pp) => (
                  <li class="flex justify-between gap-3 text-[11px] text-slate-400">
                    <span class="truncate">{pp.label}</span>
                    <span class="font-mono text-slate-200 shrink-0">{formatYen(pp.value)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="変更の頻度（直近12週）" icon="clock">
            <WeeklyBars weeks={p.weeks} />
          </Card>
        </div>

        <Card title="変更の履歴" icon="bell" note={`直近${changes.length}件`}>
          {changes.length === 0 ? (
            <p class="text-xs text-slate-500 py-8 text-center">現在まで変更は検知されていません。</p>
          ) : (
            <ul class="divide-y divide-slate-800">
              {changes.map((h) => {
                const imp = h.ai_importance ? IMPORTANCE[h.ai_importance] : undefined;
                return (
                  <li class="py-3.5 first:pt-0 last:pb-0">
                    <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
                      <span class="text-[11px] font-mono font-bold text-slate-300">{formatJst(h.detected_at)}</span>
                      {imp && <span class={`inline-flex px-2 py-0.5 rounded text-[9px] font-bold border ${imp.cls}`}>{imp.label}</span>}
                      <PriceBadge before={h.prices_before} after={h.prices_after} />
                      <KeywordBadge json={h.keyword_hits} />
                      {parseTags(h.ai_tags).map((t) => (
                        <span class="text-[10px] border border-slate-700 text-slate-400 px-1.5 py-0.5 rounded">{t}</span>
                      ))}
                    </div>
                    <p class="text-xs text-slate-400 leading-relaxed whitespace-pre-line line-clamp-4">{h.ai_summary}</p>
                    <a href={`/share/${h.share_token}`} target="_blank" class="no-print mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:text-emerald-300">
                      差分の詳細を見る <Icon name="chev-right" class="w-3 h-3" />
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </main>
      <footer class="no-print text-center py-10 text-[11px] text-slate-600">
        {!p.ownerCompany && <a href="/" class="text-emerald-500 hover:underline">PageScope</a>}
      </footer>
    </Layout>
  );
};

const Mini: FC<{ k: string; v: string }> = ({ k, v }) => (
  <div class="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3">
    <p class="text-[10px] text-slate-500 font-bold">{k}</p>
    <p class="text-sm font-bold text-slate-100 mt-0.5 font-mono">{v}</p>
  </div>
);
