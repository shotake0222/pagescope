/**
 * クライアント提出用レポート（白地・A4印刷向け）
 * 提出物なので PageScope のロゴは出さず、利用者（代理店など）の会社名・ロゴ・色で表示します。
 */
import type { Child, FC } from 'hono/jsx';
import type { ClientReportRow } from '../env';
import { MATRIX_ROWS, reportPeriod, ROLE_LABEL, type MatrixColumn, type ReportData } from '../lib/client-report';
import { SEVERITY_LABEL, showQuote } from '../lib/risks';
import { formatJst } from '../lib/util';
import { priceRange } from './clients';
import { Icon, Layout } from './layout';

export interface ReportBrand {
  company: string;
  logoKey: string | null;
  color: string;
}

const IMP: Record<string, string> = { high: '高', medium: '中', low: '低', none: '軽微' };
const COLS_PER_TABLE = 4;

/** 1つの表は最大4列（A4で読める幅）。自社の列は毎回左端に置く */
function chunkColumns(cols: MatrixColumn[]): MatrixColumn[][] {
  const own = cols.filter((c) => c.role === 'own').slice(0, 1);
  const rest = cols.filter((c) => !own.includes(c));
  const size = COLS_PER_TABLE - own.length;
  const out: MatrixColumn[][] = [];
  for (let i = 0; i < Math.max(1, rest.length); i += size) out.push([...own, ...rest.slice(i, i + size)]);
  return out.filter((c) => c.length);
}

export const ClientReportPage: FC<{ r: ClientReportRow; data: ReportData; brand: ReportBrand; isOwner: boolean; url?: string; flash?: string; sample?: boolean }> = (p) => {
  const { r, data: d, brand } = p;
  const cols = d.matrix.filter((c) => c.profile);
  const open = d.risks.filter((x) => x.status === 'open');
  const cleared = d.risks.filter((x) => x.status === 'cleared');
  const addressee = d.inHouse ? d.clientName : `${d.clientName} 様`;
  const color = /^#[0-9a-f]{6}$/i.test(brand.color) ? brand.color : '#0f766e';
  return (
    <Layout title={`${addressee} 競合LP調査レポート`} noindex={!p.sample} bodyClass="bg-slate-200 text-slate-900 min-h-screen antialiased report" head={<script src="/assets/report.js" defer></script>}>
      {p.sample && (
        <div class="no-print bg-slate-900 text-white text-sm px-4 py-3 text-center leading-relaxed">
          サンプルです。会社名・商品・数値はすべて架空のものです。
          <a href="/#contact" class="ml-2 underline underline-offset-2 text-emerald-300 font-bold">自社の案件で作ってみる</a>
        </div>
      )}
      {p.isOwner && (
        <div class="no-print bg-slate-900 text-slate-100">
          <div class="max-w-[960px] mx-auto px-4 py-3 flex flex-wrap items-center gap-2 text-xs">
            <a href={`/clients/${r.client_id}`} class="text-slate-300 hover:text-white mr-auto">← {d.clientName}</a>
            <button type="button" data-copy={p.url} class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-3 py-2 rounded-lg">共有URLをコピー</button>
            <button type="button" data-print class="bg-slate-700 hover:bg-slate-600 font-bold px-3 py-2 rounded-lg">PDFで保存・印刷</button>
          </div>
          <details class="max-w-[960px] mx-auto px-4 pb-3 text-xs" open={!r.staff_comment && !p.flash}>
            <summary class="cursor-pointer font-bold py-1">共有する前に、総括と担当者コメントを編集する</summary>
            <form method="post" action={`/report/${r.share_token}`} class="space-y-3 pt-2">
              <Edit label="見出し" name="headline" value={r.headline} rows={1} max={120} />
              <Edit label="総括" name="summary" value={r.summary} rows={4} max={2000} />
              <Edit label="担当者コメント（所感や、相談したいこと）" name="staff_comment" value={r.staff_comment} rows={3} max={3000} />
              <button type="submit" class="bg-white text-slate-900 font-bold px-4 py-2 rounded-lg">保存する</button>
            </form>
            <div class="flex flex-wrap items-center justify-between gap-2 mt-3 text-slate-300">
              <p>共有URLを知っている人は、ログインせずにこのレポートを見られます。</p>
              <form method="post" action={`/report/${r.share_token}/delete`} data-confirm="このレポートを削除しますか？ 共有したURLも開けなくなります。">
                <button type="submit" class="text-red-300 underline underline-offset-2">削除</button>
              </form>
            </div>
          </details>
          {p.flash === 'saved' && <p class="max-w-[960px] mx-auto px-4 pb-3 text-xs font-bold text-emerald-300" role="status">保存しました。</p>}
        </div>
      )}

      <article class="report-sheet bg-white max-w-[960px] mx-auto sm:my-8 px-5 sm:px-12 py-8 sm:py-12 text-[14px] leading-[1.85]" style={`border-top:6px solid ${color}`}>
        <div class="flex items-start justify-between gap-6">
          <div>
            <p class="text-lg font-bold">{addressee}</p>
            <p class="text-slate-600">競合LP調査レポート</p>
            <p class="text-slate-600 text-[13px]">対象期間 {reportPeriod(r.period_start, r.period_end)}</p>
          </div>
          <div class="text-right shrink-0 max-w-[45%]">
            {brand.logoKey && <img src={`/brand/${brand.logoKey}`} alt={brand.company} class="ml-auto max-h-12 max-w-full sm:max-w-[180px] object-contain mb-1" />}
            {brand.company && <p class="font-bold text-[13px]">{brand.company}</p>}
            <p class="text-slate-600 text-[12px]">作成日 {formatJst(r.created_at).slice(0, 10)}</p>
          </div>
        </div>

        <h1 class="mt-8 text-[24px] sm:text-[28px] font-bold leading-snug">{r.headline}</h1>
        <p class="mt-4 whitespace-pre-line">{r.summary}</p>

        <dl class="mt-6 grid grid-cols-2 sm:grid-cols-4 border-y border-slate-300 divide-slate-300 sm:divide-x">
          <Num k="監視ページ" v={d.monitored} u="ページ" />
          <Num k="期間中の変更" v={d.changeTotal} u="件" />
          <Num k="価格の変化" v={d.changes.filter((c) => c.price).length} u="件" />
          <Num k="確認が必要な表示" v={open.length} u="件" />
        </dl>

        {r.staff_comment && (
          <Section title="担当者コメント">
            <p class="whitespace-pre-line">{r.staff_comment}</p>
          </Section>
        )}

        {d.proposals.length > 0 && (
          <Section title="来月に取り組みたいこと">
            <ol class="space-y-3">
              {d.proposals.map((t, i) => (
                <li class="avoid-break grid grid-cols-[1.75rem_1fr]">
                  <span class="font-bold">{i + 1}.</span>
                  <div>
                    <p class="font-bold">{t.title}</p>
                    <p class="text-slate-700">{t.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Section>
        )}

        <Section title="期間中に見つかった変更">
          {d.changes.length === 0 ? (
            <p>対象期間に、監視ページの変更はありませんでした。</p>
          ) : (
            <>
              <ul class="divide-y divide-slate-200 border-y border-slate-200">
                {d.changes.map((c) => (
                  <li class="avoid-break py-4">
                    <p class="font-bold">
                      {ROLE_LABEL[c.role] === '自社' ? '【自社】' : ''}{c.name}
                      <span class="ml-2 font-normal text-slate-600 text-[13px]">{formatJst(c.at).slice(0, 10)}・重要度 {IMP[c.importance] ?? '—'}</span>
                    </p>
                    {(c.price || c.keywords) && <p class="font-bold text-[13px]">{[c.price ? `価格：${c.price}` : '', c.keywords ?? ''].filter(Boolean).join('　')}</p>}
                    <p class="text-slate-700 whitespace-pre-line text-[13px] mt-1">{c.summary}</p>
                    {!p.sample && (
                      <a href={`/share/${c.token}`} target="_blank" class="no-print text-[13px] text-sky-700 underline underline-offset-2">変更前後の差分を見る</a>
                    )}
                  </li>
                ))}
              </ul>
              {d.changeTotal > d.changes.length && <p class="text-[13px] text-slate-600 mt-2">重要度の高い順に{d.changes.length}件を載せています（全{d.changeTotal}件）。</p>}
            </>
          )}
        </Section>

        {cols.length > 0 && (
          <Section title="訴求の比較（作成日時点）">
            {chunkColumns(cols).map((group) => (
              <div class="overflow-x-auto mb-5 matrix-scroll" tabindex={0}>
                <table class="w-full border-collapse text-[12px] leading-[1.7] min-w-[640px]">
                  <thead>
                    <tr>
                      <th class="w-24 border-b-2 border-slate-400"></th>
                      {group.map((c) => (
                        <th class={`text-left align-bottom p-2 border-b-2 border-slate-400 text-[13px] ${c.role === 'own' ? 'bg-slate-100' : ''}`}>
                          <span class="block text-[11px] font-normal text-slate-600">{ROLE_LABEL[c.role]}</span>
                          {c.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {MATRIX_ROWS.map(({ key, label }) => (
                      <tr class="avoid-break">
                        <th class="text-left align-top p-2 pl-0 font-normal text-slate-600 border-b border-slate-200">{label}</th>
                        {group.map((c) => {
                          const v = c.profile?.[key];
                          const text = Array.isArray(v) ? v : v ? [v] : [];
                          return (
                            <td class={`align-top p-2 border-b border-slate-200 ${c.role === 'own' ? 'bg-slate-100' : ''} ${key === 'angle' ? 'font-bold' : ''}`}>
                              {text.length ? text.map((x) => <span class="block">{Array.isArray(v) && v.length > 1 ? '・' : ''}{x}</span>) : <span class="text-slate-500">記載なし</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    <tr>
                      <th class="text-left align-top p-2 pl-0 font-normal text-slate-600">金額の幅</th>
                      {group.map((c) => (
                        <td class={`align-top p-2 ${c.role === 'own' ? 'bg-slate-100' : ''}`}>{priceRange(c) || '—'}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            ))}
            {d.gap && (
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5 mt-2">
                <Points title="競合にあって、自社にないもの" items={d.gap.gaps} />
                <Points title="自社が打ち出せる違い" items={d.gap.strengths} />
              </div>
            )}
          </Section>
        )}

        {d.riskChecked > 0 && (
          <Section title="自社・提携先ページの表示確認">
            <p>
              {d.riskChecked}ページを確認しました。根拠や表現の確認が必要な箇所は{open.length}件です。
              {cleared.length > 0 && `${cleared.length}件は根拠を確認済みです。`}
              {d.resolved > 0 && `期間中に${d.resolved}件が修正されました。`}
            </p>
            {open.length > 0 && (
              <ul class="mt-3 divide-y divide-slate-200 border-y border-slate-200">
                {open.map((x) => (
                  <li class="avoid-break py-3">
                    <p class="font-bold">{showQuote(x.quote)}</p>
                    <p class="text-[13px] text-slate-600">{x.target}・{x.category}・{SEVERITY_LABEL[x.severity] ?? ''}</p>
                    <p class="text-[13px] text-slate-700">{x.reason}</p>
                    <p class="text-[13px] text-slate-700">見直し案：{x.suggestion}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        <div class="mt-10 pt-4 border-t border-slate-300 text-[11px] text-slate-600 leading-relaxed">
          <p>本レポートは、公開されているページの文章をもとに作成しています。競合の意図に関する記述は推測を含みます。</p>
          {d.riskChecked > 0 && <p>表示確認の項目は、担当者が根拠を確かめるための候補です。法令違反の有無を判定するものではありません。</p>}
        </div>
      </article>
    </Layout>
  );
};

const Section: FC<{ title: string; children?: Child }> = (p) => (
  <section class="mt-10">
    <h2 class="text-[18px] font-bold mb-3">{p.title}</h2>
    {p.children}
  </section>
);

const Num: FC<{ k: string; v: number; u: string }> = (p) => (
  <div class="py-3 sm:px-4 sm:first:pl-0">
    <dt class="text-[12px] text-slate-600">{p.k}</dt>
    <dd class="text-[22px] font-bold leading-tight tabular-nums">
      {p.v}
      <span class="text-[12px] font-normal ml-1">{p.u}</span>
    </dd>
  </div>
);

const Points: FC<{ title: string; items: string[] }> = (p) =>
  p.items.length ? (
    <div class="avoid-break">
      <h3 class="font-bold mb-1">{p.title}</h3>
      <ul class="text-[13px] text-slate-700 space-y-1">
        {p.items.map((x) => (
          <li>・{x}</li>
        ))}
      </ul>
    </div>
  ) : null;

const Edit: FC<{ label: string; name: string; value: string; rows: number; max: number }> = (p) => (
  <label class="block">
    <span class="block mb-1 text-slate-300">{p.label}</span>
    {p.rows === 1 ? (
      <input name={p.name} value={p.value} maxlength={p.max} class="w-full bg-white text-slate-900 rounded-lg px-3 py-2 text-sm" />
    ) : (
      <textarea name={p.name} rows={p.rows} maxlength={p.max} class="w-full bg-white text-slate-900 rounded-lg px-3 py-2 text-sm leading-relaxed">{p.value}</textarea>
    )}
  </label>
);

// ---------------------------------------------------------------------------
// LP から見られるサンプル（すべて架空）
// ---------------------------------------------------------------------------
const D = (m: number, d: number) => Date.UTC(2026, m - 1, d) / 1000 - 9 * 3600;
const col = (id: number, role: string, name: string, priceMin: number, priceMax: number, profile: MatrixColumn['profile']): MatrixColumn => ({ id, role, name, url: '', priceMin, priceMax, profile });

export const SAMPLE_REPORT: { r: ClientReportRow; data: ReportData; brand: ReportBrand } = {
  brand: { company: '株式会社サンプル広告社', logoKey: null, color: '#0f766e' },
  r: {
    id: 0,
    user_id: 0,
    client_id: 0,
    period_start: D(11, 1),
    period_end: D(12, 1),
    headline: '競合2社が初回価格を下げ、継続条件の見せ方に差が出ています',
    summary:
      '11月は競合2社が初回価格を引き下げ、獲得を強める動きが見られました。A社は値下げと同時に「回数縛りなし」を前面に出しています。\n自社は価格では中間の位置にあります。値下げで追うよりも、成分の説明と解約のしやすさを冒頭で伝えることで、違いを出せる状況です。',
    data: '',
    staff_comment: '次回のお打ち合わせで、冒頭コピーの2案をご確認いただきたいと考えています。「満足度」の表示については、調査票をお持ちでしたらご共有ください。',
    share_token: 'sample',
    auto: 0,
    created_at: D(12, 1) + 10 * 3600,
  },
  data: {
    clientName: 'サンプル化粧品',
    monitored: 6,
    changeTotal: 3,
    riskChecked: 2,
    resolved: 1,
    matrix: [
      col(1, 'own', '自社 美容液LP', 2980, 5980, {
        angle: '成分のわかりやすさ', main_copy: 'うるおいを、毎日のあたりまえに。', audience: '30〜40代・乾燥が気になる人', price: '初回2,980円／通常5,980円', offer: '初回50%OFF',
        benefits: ['乾燥による小ジワを目立たなくする', '1本で夜のお手入れが終わる'], proof: ['効能評価試験済み', '満足度94%'], guarantee: '記載なし', cta: '初回限定で試す',
      }),
      col(2, 'competitor', 'A社 美容液LP', 1980, 6480, {
        angle: '始めやすさ', main_copy: 'まずは1,980円。続けるかは、あとで決める。', audience: '定期購入に不安がある人', price: '初回1,980円／2回目以降6,480円', offer: '初回限定価格・送料無料',
        benefits: ['いつでも解約できる', '自宅でエステ気分'], proof: ['累計30万本'], guarantee: '回数縛りなし・次回発送の7日前まで解約可', cta: '1,980円で始める',
      }),
      col(3, 'competitor', 'B社 キャンペーンLP', 2480, 7200, {
        angle: '専門家の監修', main_copy: '皮膚の専門家と作った、夜の一滴。', audience: '成分にこだわる40代以上', price: '初回2,480円／通常7,200円', offer: 'ミニ化粧水プレゼント',
        benefits: ['角質層までうるおいが届く'], proof: ['専門家監修', '雑誌掲載12誌'], guarantee: '30日間返金保証', cta: '特別価格で申し込む',
      }),
      col(4, 'competitor', 'C社 商品ページ', 5500, 5500, {
        angle: '香りと使い心地', main_copy: '一日の終わりに、香りでほどける。', audience: '自分へのごほうびを求める人', price: '5,500円（都度購入）', offer: '',
        benefits: ['天然精油の香り', 'べたつかない'], proof: ['ギフト部門で受賞'], guarantee: '記載なし', cta: 'カートに入れる',
      }),
    ],
    gap: {
      common: ['初回価格の安さを冒頭で伝えている', '解約や返金の条件を明記している'],
      gaps: ['解約条件の明記（A社）', '返金保証（B社）', '監修者の紹介（B社）'],
      strengths: ['効能評価試験を済ませていること', '1本でお手入れが終わる手軽さ'],
      tests: [],
    },
    proposals: [
      { title: '解約条件を冒頭に載せる', detail: 'A社が「回数縛りなし」を冒頭に移しました。自社も解約の期限と方法を、初回価格のすぐ下に記載します。' },
      { title: '冒頭コピーを2案で比べる', detail: '価格の安さではなく「効能評価試験済み」を主役にした案を作り、現行案と比較します。' },
      { title: '満足度の注記を整える', detail: '「満足度94%」に、調査時期・人数・質問内容の注記を加えます。' },
    ],
    changes: [
      { name: 'A社 美容液LP', role: 'competitor', at: D(11, 12), importance: 'high', price: '2,480円 → 1,980円（-500円）', keywords: '「回数縛りなし」が出現', summary: '初回価格が500円下がり、「回数縛りなし」の文言が冒頭に加わりました。定期購入への不安を取り除き、新規の獲得を増やす狙いと推測されます。', token: '' },
      { name: 'B社 キャンペーンLP', role: 'competitor', at: D(11, 20), importance: 'high', price: '2,980円 → 2,480円（-500円）', keywords: null, summary: '初回価格の引き下げと同時に、ミニ化粧水のプレゼントが始まりました。終了日は記載されていません。', token: '' },
      { name: 'C社 商品ページ', role: 'competitor', at: D(11, 25), importance: 'low', price: null, keywords: null, summary: '商品説明の順番が入れ替わり、香りの説明が上に移りました。価格や条件の変更はありません。', token: '' },
    ],
    risks: [
      { target: '自社 美容液LP', category: '優良誤認', severity: 'medium', quote: 'お客様満足度94%', reason: '割合の表示には、調査方法と母数の根拠が必要です。', suggestion: '調査時期・対象人数・質問内容を注記する。', status: 'open', note: '' },
      { target: '提携先 比較サイト', category: '薬機法', severity: 'high', quote: '使うだけでシミが消える', reason: '化粧品で認められた効能の範囲を超えている可能性があります。', suggestion: '該当の文を削除するよう、掲載元へ依頼する。', status: 'open', note: '' },
      { target: '自社 美容液LP', category: '有利誤認', severity: 'medium', quote: '通常価格5,980円', reason: '', suggestion: '', status: 'cleared', note: '販売実績の記録を確認済み' },
    ],
  },
};
