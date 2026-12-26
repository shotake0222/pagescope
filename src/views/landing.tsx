/**
 * LP。LPで集客する事業者と、それを支える制作会社・広告代理店の両方に向ける（どちらかに寄せすぎない）。
 * 見た目は「校正紙と赤字」。競合LPに入った変更を赤字で示し、それが報告書になる、という製品の中身をそのまま見せる。
 */
import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { describeInterval, MAX_MEMBERS, PAGES_PER_DOMAIN, PLAN_IDS, PLANS } from '../lib/plans';
import { Layout } from './layout';

const TITLE = 'PageScope｜競合LPの監視から、月次レポートまで';
const DESC =
  'LPで集客する会社と、制作会社・広告代理店のためのLP監視ツール。競合LPの価格・訴求・特典の変化を1時間ごとに確認し、訴求の比較表、薬機法・景品表示法の観点での表示チェック、社内や取引先に出せる月次レポートまで用意します。';

const wrap = 'max-w-6xl mx-auto px-5 sm:px-8';
const h2 = 'lp-head text-[26px] sm:text-[34px] font-bold leading-[1.4] text-[#17233a]';
const cta = 'inline-block bg-[#0b7a5b] hover:bg-[#096349] text-white font-bold rounded-md px-6 py-3.5 text-[15px] transition-colors';
const sub = 'inline-block border border-[#17233a] text-[#17233a] hover:bg-[#17233a] hover:text-white font-bold rounded-md px-6 py-3.5 text-[15px] transition-colors';

export const LandingPage: FC<{ appUrl: string; formspreeId: string; loggedIn: boolean; hasTokushoho: boolean; sent?: boolean }> = (p) => {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'PageScope',
    operatingSystem: 'Web',
    applicationCategory: 'BusinessApplication',
    offers: { '@type': 'AggregateOffer', lowPrice: String(PLANS.start.monthly), highPrice: String(PLANS.business.monthly), offerCount: PLAN_IDS.length, priceCurrency: 'JPY' },
    description: DESC,
    url: p.appUrl + '/',
  };
  return (
    <Layout
      title={TITLE}
      bodyClass="lp bg-white text-[#17233a] antialiased"
      head={
        <>
          <meta name="description" content={DESC} />
          <link rel="canonical" href={p.appUrl + '/'} />
          <meta property="og:site_name" content="PageScope" />
          <meta property="og:title" content={TITLE} />
          <meta property="og:description" content={DESC} />
          <meta property="og:url" content={p.appUrl + '/'} />
          <meta property="og:type" content="website" />
          <meta property="og:image" content={p.appUrl + '/ogp.png'} />
          <meta property="og:locale" content="ja_JP" />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@700;900&family=Yomogi&display=swap" />
          <script type="application/ld+json">{raw(JSON.stringify(ld).replace(/</g, '\\u003c'))}</script>
          <script src="/assets/landing.js" defer></script>
        </>
      }
    >
      <nav class="sticky top-0 z-50 bg-white border-b border-[#cfd6de]">
        <div class={`${wrap} flex items-center justify-between h-16 gap-4`}>
          <a href="/" class="font-logo font-extrabold text-xl tracking-tight" aria-label="PageScope トップ">PageScope</a>
          <div class="flex items-center gap-4 sm:gap-7 text-sm">
            <a href="#features" class="hidden md:inline hover:underline underline-offset-4">できること</a>
            <a href="#pricing" class="hidden sm:inline hover:underline underline-offset-4">料金</a>
            <a href="/report/sample" class="hidden md:inline hover:underline underline-offset-4">レポートの見本</a>
            {p.loggedIn ? (
              <a href="/dashboard" class="bg-[#17233a] text-white font-bold rounded-md px-4 py-2">ダッシュボード</a>
            ) : (
              <>
                <a href="/login" class="hover:underline underline-offset-4">ログイン</a>
                <a href="#contact" class="bg-[#0b7a5b] hover:bg-[#096349] text-white font-bold rounded-md px-4 py-2 whitespace-nowrap">相談する</a>
              </>
            )}
          </div>
        </div>
      </nav>

      <header class="bg-[#e8ecf0] overflow-hidden">
        <div class={`${wrap} grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] gap-12 lg:gap-14 items-center py-14 lg:py-20`}>
          <div>
            <h1 class="lp-head font-black text-[36px] sm:text-[52px] leading-[1.28] tracking-tight">
              競合LPの変化を、
              <br />
              そのまま報告書に。
            </h1>
            <p class="mt-6 text-[16px] leading-[1.95] max-w-[34em]">
              PageScopeは、競合LPを{describeInterval()}確認するツールです。価格や訴求の変化を見つけ、自社との比較表、表示の確認、社内や取引先に出せる月次レポートまで用意します。
            </p>
            <div class="mt-8 flex flex-col sm:flex-row gap-3">
              <a href="#contact" data-plan="sample" class={`${cta} text-center`}>無料サンプルを依頼する</a>
              <a href="/report/sample" class={`${sub} text-center`}>レポートの見本を見る</a>
            </div>
            <p class="mt-4 text-[13px] leading-relaxed">自社と競合あわせてLP3ページまで。1社1回、無料でお作りします。</p>
          </div>
          <Proof />
        </div>
      </header>

      <section class={`${wrap} py-16 sm:py-24`}>
        <div class="grid grid-cols-1 lg:grid-cols-[1fr_1.1fr] gap-10 lg:gap-16">
          <div>
            <h2 class={h2}>競合調査に、毎月何時間かかっていますか</h2>
            <p class="mt-5 leading-[1.95]">競合のLPを開き、前回との違いを探し、画面を撮り、表にまとめ、所感を書く。商品や案件の数だけ、毎月くり返す作業です。</p>
            <p class="mt-4 leading-[1.95]">ご自身の数字を入れると、いまの負担が分かります。</p>
          </div>
          <form data-calc class="border border-[#17233a] rounded-lg p-6 sm:p-8" onsubmit="return false">
            <Slider id="q-clients" label="競合を調べている商品・案件" min={1} max={30} value={3} unit="件" />
            <Slider id="q-hours" label="1件あたりの競合調査と資料づくり（月）" min={1} max={12} value={3} unit="時間" />
            <Slider id="q-rate" label="担当者の1時間あたりの人件費" min={1500} max={8000} step={500} value={3000} unit="円" />
            <p class="mt-6 pt-5 border-t border-[#cfd6de] leading-relaxed" aria-live="polite">
              毎月 <strong class="lp-head text-[28px] font-black tabular-nums" data-out-hours>9</strong> 時間、人件費にして
              <strong class="lp-head text-[28px] font-black tabular-nums ml-1" data-out-yen>27,000</strong> 円
            </p>
          </form>
        </div>
      </section>

      <section id="features" class="bg-[#f3f5f7] border-y border-[#cfd6de]">
        <div class={`${wrap} py-16 sm:py-24 space-y-20`}>
          <Row title="登録した日に、訴求の比較表ができます" body="自社と競合のLPを、訴求軸・価格・特典・裏づけ・保証などの同じ項目に整理します。変化を待たなくても、初回の打ち合わせから使えます。競合にあって自社にないものと、次に試したいことも挙げます。">
            <table class="w-full text-[13px] leading-relaxed bg-white border border-[#cfd6de]">
              <thead>
                <tr class="border-b-2 border-[#17233a] text-left">
                  <th class="p-3 w-20 sm:w-24"></th>
                  <th class="p-3 bg-[#e3f1ec]">自社LP</th>
                  <th class="p-3">A社</th>
                  <th class="p-3 hidden sm:table-cell">B社</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['訴求軸', '成分のわかりやすさ', '始めやすさ', '専門家の監修'],
                  ['価格', '初回2,980円', '初回1,980円', '初回2,480円'],
                  ['裏づけ', '効能評価試験済み', '累計30万本', '専門家監修'],
                  ['保証・解約', '記載なし', '回数縛りなし', '30日間返金保証'],
                ].map(([k, a, b, c]) => (
                  <tr class="border-b border-[#dde3e9] align-top">
                    <th class="p-3 text-left font-normal text-[#4a5870]">{k}</th>
                    <td class={`p-3 bg-[#e3f1ec] ${a === '記載なし' ? 'text-[#b3152c] font-bold' : ''}`}>{a}</td>
                    <td class="p-3">{b}</td>
                    <td class="p-3 hidden sm:table-cell">{c}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Row>

          <Row title="入稿後に変わった表示も、見つけます" body="自社LPと、アフィリエイトなど提携先のページを続けて確認します。薬機法・景品表示法・医療広告・ステマ規制の観点で、根拠や表現を確かめたい箇所を理由つきで挙げます。だれが何を確認したかも残せます。" note="確認の候補を挙げる機能です。違反の判定や法的な助言ではありません。">
            <ul class="bg-white border border-[#cfd6de] divide-y divide-[#dde3e9] text-[14px]">
              {[
                ['提携先 比較サイト', '使うだけでシミが消える', '化粧品で認められた効能の範囲を超えている可能性があります。'],
                ['自社LP', 'お客様満足度94%', '調査の時期・人数・方法の注記が見当たりません。'],
              ].map(([where, quote, why]) => (
                <li class="p-4 sm:p-5">
                  <p class="text-[13px] text-[#4a5870]">{where}</p>
                  <p class="mt-1 font-bold"><span class="proof-line">{quote}</span></p>
                  <p class="mt-1.5 text-[13px] leading-relaxed">{why}</p>
                </li>
              ))}
            </ul>
          </Row>

          <Row title="社内にも取引先にも出せる、月次レポート" body="変更の一覧、比較表、来月の提案、表示の確認状況を1本にまとめます。毎月1日に先月分ができあがり、総括の書き換えと担当者コメントの追加もできます。会社名・ロゴ・色は自由に設定でき、レポートにPageScopeの名前は出ません。">
            <a href="/report/sample" class="block bg-white border border-[#cfd6de] border-t-[6px] border-t-[#0f766e] p-6 hover:border-[#17233a] hover:border-t-[#0f766e] transition-colors">
              <span class="flex justify-between text-[12px] text-[#4a5870]">
                <span>サンプル化粧品 様</span>
                <span>株式会社サンプル広告社</span>
              </span>
              <span class="lp-head block mt-4 text-[19px] font-bold leading-snug">競合2社が初回価格を下げ、継続条件の見せ方に差が出ています</span>
              <span class="block mt-3 text-[13px] leading-[1.9]">11月は競合2社が初回価格を引き下げ、獲得を強める動きが見られました。A社は値下げと同時に「回数縛りなし」を前面に出しています。</span>
              <span class="inline-block mt-4 text-[14px] font-bold text-[#0b7a5b] underline underline-offset-4">見本の全文を見る</span>
            </a>
          </Row>
        </div>
      </section>

      <section class={`${wrap} pt-16 sm:pt-24`}>
        <h2 class={h2}>こんな場面で使えます</h2>
        <dl class="mt-8 border-t border-[#17233a]">
          {USES.map(([who, how]) => (
            <div class="grid grid-cols-1 md:grid-cols-[18rem_1fr] gap-x-10 gap-y-1.5 py-6 border-b border-[#cfd6de]">
              <dt class="lp-head font-bold text-[18px] leading-relaxed">{who}</dt>
              <dd class="leading-[1.9]">{how}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section class={`${wrap} py-16 sm:py-24`}>
        <h2 class={h2}>契約した月の流れ</h2>
        <ol class="mt-10 border-l-2 border-[#17233a] space-y-8 max-w-3xl">
          {[
            ['登録した日', '自社と競合のURLを入れると、比較表と初回レポートを作れます。監視したいページは、サイトのURLから候補を探せます。'],
            [describeInterval(), '価格・文言・特典の変化を確認します。大事な変更と、新しく見つかった気になる表示はメールでお知らせします。'],
            ['毎週月曜', '1週間分の動きをまとめた週次レポートが届きます。社内の定例会にそのまま使えます。'],
            ['毎月1日', '商品や案件ごとの月次レポートができあがります。担当者コメントを足して、URLかPDFで共有できます。'],
          ].map(([when, what]) => (
            <li class="pl-7 relative">
              <span class="absolute -left-[7px] top-2 w-3 h-3 rounded-full bg-[#17233a]" aria-hidden="true"></span>
              <p class="lp-head font-bold text-[18px]">{when}</p>
              <p class="mt-1 leading-[1.9]">{what}</p>
            </li>
          ))}
        </ol>
      </section>

      <section class="border-t border-[#cfd6de]">
        <div class={`${wrap} py-16 sm:py-24`}>
          <h2 class={h2}>ほかの方法との違い</h2>
          <div class="mt-8 overflow-x-auto" tabindex={0}>
            <table class="w-full min-w-[720px] text-[14px] leading-relaxed">
              <thead>
                <tr class="text-left align-bottom border-b-2 border-[#17233a]">
                  <th class="p-3 pl-0 w-40"></th>
                  <th class="p-3 font-bold">手作業</th>
                  <th class="p-3 font-bold">変更通知ツール</th>
                  <th class="p-3 font-bold">表示チェックの専用サービス</th>
                  <th class="p-3 font-bold bg-[#e3f1ec]">PageScope</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['変更に気づく', '見に行ったときだけ', '自動', '対象ページは自動のものが多い', '1時間ごとに自動'],
                  ['訴求の比較', '表を自作', '対象外のものが多い', '対象外', '自動で作成・更新'],
                  ['表示の確認', '担当者の知識しだい', '対象外', '専門家の目視に対応するものもある', 'AIと辞書で候補を抽出'],
                  ['月次レポート', '毎月作成', '通知が中心', '確認結果の報告', '自動作成・自社ロゴ入り'],
                  ['費用の目安', '担当者の時間', '月0〜1.5万円程度', '月4〜11万円程度', `月${PLANS.start.price}〜${PLANS.business.price}`],
                ].map(([k, ...v]) => (
                  <tr class="border-b border-[#dde3e9] align-top">
                    <th class="p-3 pl-0 text-left font-normal text-[#4a5870]">{k}</th>
                    {v.map((x, i) => (
                      <td class={`p-3 ${i === 3 ? 'bg-[#e3f1ec] font-bold' : ''}`}>{x}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="mt-4 text-[13px] text-[#4a5870] leading-relaxed">2026年12月時点で公開されている情報をもとにした、当方調べの一般的な傾向です。内容と費用は各サービスで異なります。数ページの変更通知だけが必要なら、変更通知ツールのほうが安く済みます。</p>
        </div>
      </section>

      <section id="pricing" class="bg-[#f3f5f7] border-y border-[#cfd6de]">
        <div class={`${wrap} py-16 sm:py-24`}>
          <h2 class={h2}>料金</h2>
          <p class="mt-4 leading-[1.9]">違いは、監視できるドメイン数だけです。機能はどのプランでもすべて使えます。</p>
          <div class="mt-9 grid grid-cols-1 md:grid-cols-3 border border-[#17233a] bg-white divide-y md:divide-y-0 md:divide-x divide-[#17233a]">
            {PLAN_IDS.map((id) => {
              const plan = PLANS[id];
              return (
                <div class="p-7 flex flex-col">
                  <h3 class="lp-head font-bold text-[18px]">{plan.label}</h3>
                  <p class="mt-3">
                    <span class="lp-head text-[36px] font-black tabular-nums">{plan.price}</span>
                    <span class="text-[13px] ml-1">/月（税別）</span>
                  </p>
                  <p class="mt-3 font-bold">{plan.maxDomains}ドメイン・最大{plan.maxDomains * PAGES_PER_DOMAIN}ページ</p>
                  <p class="mt-2 text-[14px] leading-relaxed grow">{PLAN_FOR[id]}</p>
                  <a href="#contact" data-plan={id} class={`mt-6 text-center ${id === 'light' ? cta : sub}`}>{plan.label}プランを申し込む</a>
                </div>
              );
            })}
          </div>
          <ul class="mt-6 text-[14px] leading-[1.9] space-y-1">
            <li>1ドメインにつき{PAGES_PER_DOMAIN}ページまで登録できます。商品や案件ごとに、100件まで分けて管理できます。</li>
            <li>追加のログインは{MAX_MEMBERS}人まで、追加料金なしで使えます。</li>
            <li>3か月または1年の前払いです。請求書払い（銀行振込）に対応し、入金の確認後にログイン情報をお送りします。</li>
          </ul>
        </div>
      </section>

      <section class={`${wrap} py-16 sm:py-24`}>
        <h2 class={h2}>よくある質問</h2>
        <div class="mt-8 max-w-3xl border-t border-[#cfd6de]">
          <Faq q="サンプルレポートでは、何をしてもらえますか">
            ご自身のLPと競合LP（あわせて3ページまで）のURLをいただければ、比較表と改善案をまとめたレポートをお送りします。1社1回、無料です。その後の契約は、レポートを見てからお決めください。継続して使える無料プランはありません。
          </Faq>
          <Faq q="表示チェックは、薬機法の専門家の代わりになりますか">
            なりません。辞書とAIで、確認したほうがよい表現の候補を挙げる機能です。見落としもありえますし、違反かどうかの判定はしません。専門家や社内の審査に回す前の一次確認と、公開後の変化を見張る用途でお使いください。
          </Faq>
          <Faq q="競合サイトを監視しても問題ありませんか">
            だれでも見られる公開ページだけを、1ページにつき1時間に1回ほど確認します。ログインが必要なページや、アクセス制限を避ける使い方はできません。対象サイトの利用規約は、登録の前にご確認ください。
          </Faq>
          <Faq q="監視できないページはありますか">
            文章がJavaScriptで後から表示されるページや、自動アクセスを断っているサイトは、うまく読み取れないことがあります。登録の前に「抽出テスト」で確かめられます。サンプルのご依頼時にもお調べします。
          </Faq>
          <Faq q="日付や在庫数など、毎回変わる部分で通知が増えませんか">
            空白や記号だけの違いは自動で無視します。「最終更新日」「残り○名」のような行は、ページごとに除外を設定できます。
          </Faq>
          <Faq q="契約が終わると、作ったレポートはどうなりますか">
            アカウントの削除とともに、レポートと共有URLも消えます。必要なものは、契約中にPDFやCSVで保存してください。
          </Faq>
        </div>
      </section>

      <section id="contact" class="bg-[#17233a] text-white">
        <div class={`${wrap} py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] gap-10 lg:gap-16`}>
          <div>
            <h2 class="lp-head text-[26px] sm:text-[34px] font-bold leading-[1.4]">いまのLPで、試してください</h2>
            <p class="mt-5 leading-[1.95]">調べたいLPのURLを添えて送ってください。内容を確認し、メールでご連絡します。</p>
            <p class="mt-4 leading-[1.95]">プランのお申し込み、契約の変更、パスワードの再発行も、このフォームで受け付けています。</p>
          </div>
          <div>
            {p.sent && <p class="mb-5 bg-white text-[#0b7a5b] font-bold rounded-md px-5 py-4" role="status">送信しました。担当者からメールでご連絡します。</p>}
            <form action={`https://formspree.io/f/${p.formspreeId}`} method="post" class="space-y-5">
              <input type="hidden" name="_next" value={`${p.appUrl}/?sent=1#contact`} />
              <div>
                <label class="block text-[14px] font-bold mb-1.5" for="c-plan">ご用件</label>
                <select id="c-plan" name="plan" class={field}>
                  <option value="サンプルレポートの依頼" data-key="sample">サンプルレポートを依頼する（無料・1社1回）</option>
                  {PLAN_IDS.map((id) => (
                    <option value={`${PLANS[id].label}プランの申し込み`} data-key={id}>
                      {PLANS[id].label}プランを申し込む（{PLANS[id].price}/月・{PLANS[id].maxDomains}ドメイン）
                    </option>
                  ))}
                  <option value="プラン変更・契約更新">プラン変更・契約更新</option>
                  <option value="パスワード再発行">パスワードの再発行</option>
                  <option value="その他のご相談">その他のご相談</option>
                </select>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <Input label="会社名とお名前" name="name" autocomplete="organization" />
                <Input label="メールアドレス" name="email" type="email" autocomplete="email" />
              </div>
              <div>
                <label class="block text-[14px] font-bold mb-1.5" for="c-body">調べたいLPのURL、ご相談の内容</label>
                <textarea id="c-body" name="body" rows={6} required class={field} placeholder={'例：\n自社 https://…\n競合 https://…\n業種：化粧品'}></textarea>
              </div>
              <button type="submit" class="w-full sm:w-auto bg-white text-[#17233a] hover:bg-[#e8ecf0] font-bold rounded-md px-10 py-3.5 transition-colors">送信する</button>
              <p class="text-[13px] leading-relaxed text-[#c9d2de]">
                送信内容は<a href="/privacy" class="underline underline-offset-2">プライバシーポリシー</a>にもとづいて扱います。
              </p>
            </form>
          </div>
        </div>
      </section>

      <footer class={`${wrap} py-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5 text-[13px]`}>
        <p>&copy; {new Date().getFullYear()} PageScope</p>
        <div class="flex flex-wrap gap-x-6 gap-y-2">
          <a href="/terms" class="hover:underline underline-offset-4">利用規約</a>
          <a href="/privacy" class="hover:underline underline-offset-4">プライバシーポリシー</a>
          {p.hasTokushoho && <a href="/tokushoho" class="hover:underline underline-offset-4">特定商取引法に基づく表記</a>}
          <a href="/login" class="hover:underline underline-offset-4">ログイン</a>
        </div>
      </footer>
    </Layout>
  );
};

const field = 'w-full bg-white text-[#17233a] rounded-md px-4 py-3 text-[15px] leading-relaxed focus:outline-none focus:ring-4 focus:ring-[#5cc3a4]';

const USES: [string, string][] = [
  ['通販・メーカーの広告担当', '競合の値下げや新しい特典に早く気づき、自社LPの見直しに使えます。アフィリエイトなど提携先のページの表示も、続けて確認できます。'],
  ['クリニック・スクール・サービス業', '近い条件の他社と、料金・保証・キャンペーンを並べて比べられます。専任の担当者がいなくても、毎月の動きをレポートで把握できます。'],
  ['LP制作会社', '制作前の競合調査と、納品後の改善提案の材料になります。'],
  ['広告代理店', '取引先ごとに競合と表示の状況をまとめ、自社のロゴ入りレポートとして提出できます。'],
];

const PLAN_FOR: Record<string, string> = {
  start: '1つの商品から始めたい方に。自社と競合2社までの目安です。',
  light: '競合をしっかり見たい会社や、複数の商品・案件を担当するチームに。自社と競合9社まで見られます。',
  business: '多くの商品や取引先を抱える会社に。自社と競合2社の組み合わせなら10件分です。',
};

/** 競合LPに入った赤字。製品がしていることを、そのまま絵にする */
const Proof: FC = () => (
  <figure class="relative mx-auto w-full max-w-[500px]" aria-label="競合LPの変更に赤字が入った例。初回価格が2,480円から1,980円に下がり、回数縛りなしの文言が加わった">
    <div class="bg-white border border-[#b9c3ce] px-7 sm:px-10 pt-8 pb-10 proof-sheet">
      <p class="text-[13px] text-[#4a5870]">A社 美容液LP</p>
      <p class="lp-head mt-5 text-[25px] sm:text-[30px] font-black leading-[1.45]">うるおい続く、夜の一滴。</p>
      <div class="mt-7 text-[17px] sm:text-[19px] font-bold">
        <p class="relative inline-block pr-2">
          初回限定 <span class="proof-del">2,480円</span>
          <span class="proof-ink absolute left-full -top-4 ml-1 text-[27px] sm:text-[31px] whitespace-nowrap">1,980円</span>
        </p>
        <p class="mt-7 relative">
          2回目以降 6,480円
        </p>
        <p class="mt-7 relative">
          送料無料
          <span class="proof-ink ml-3 text-[22px] sm:text-[25px]">＋ 回数縛りなし</span>
        </p>
      </div>
      <p class="proof-ink mt-8 text-[17px] leading-[1.6] text-right">11月12日 500円値下げ</p>
    </div>
    <figcaption class="mt-3 text-[12px] text-[#4a5870]">架空の例です。</figcaption>
  </figure>
);

const Row: FC<{ title: string; body: string; note?: string; children?: Child }> = (p) => (
  <div class="grid grid-cols-1 lg:grid-cols-[1fr_1.35fr] gap-8 lg:gap-14 items-start">
    <div>
      <h2 class={h2}>{p.title}</h2>
      <p class="mt-5 leading-[1.95]">{p.body}</p>
      {p.note && <p class="mt-4 text-[13px] text-[#4a5870] leading-relaxed">{p.note}</p>}
    </div>
    <div class="min-w-0">{p.children}</div>
  </div>
);

const Slider: FC<{ id: string; label: string; min: number; max: number; step?: number; value: number; unit: string }> = (p) => (
  <div class="mb-6">
    <div class="flex items-baseline justify-between gap-4">
      <label for={p.id} class="text-[14px]">{p.label}</label>
      <output for={p.id} class="font-bold whitespace-nowrap tabular-nums" data-unit={p.unit}>{p.value.toLocaleString('ja-JP')}{p.unit}</output>
    </div>
    <input id={p.id} type="range" min={p.min} max={p.max} step={p.step ?? 1} value={p.value} class="w-full mt-2 accent-[#0b7a5b] h-6" />
  </div>
);

const Faq: FC<{ q: string; children?: Child }> = (p) => (
  <details class="border-b border-[#cfd6de] group">
    <summary class="cursor-pointer py-5 font-bold leading-relaxed flex justify-between gap-6 list-none">
      {p.q}
      <span class="shrink-0 text-[#0b7a5b] group-open:rotate-45 transition-transform text-xl leading-none mt-1" aria-hidden="true">＋</span>
    </summary>
    <p class="pb-6 leading-[1.95] pr-6">{p.children}</p>
  </details>
);

const Input: FC<{ label: string; name: string; type?: string; autocomplete?: string }> = (p) => (
  <div>
    <label class="block text-[14px] font-bold mb-1.5" for={`c-${p.name}`}>{p.label}</label>
    <input id={`c-${p.name}`} type={p.type ?? 'text'} name={p.name} autocomplete={p.autocomplete} required class={field} />
  </div>
);
