/**
 * 利用規約・プライバシーポリシー・特定商取引法に基づく表記
 * 運営者情報は wrangler.jsonc の OPERATOR_* で設定します（特商法ページは OPERATOR_NAME が空なら非公開）。
 * 文面は一般的な雛形です。公開前に内容をご確認ください。
 */
import type { Child, FC } from 'hono/jsx';
import type { Env } from '../env';
import { PLANS, PLAN_IDS } from '../lib/plans';
import { Layout, LogoMark, Wordmark } from './layout';

export function operatorName(env: Env): string {
  return env.OPERATOR_NAME?.trim() || 'PageScope 運営者';
}

const LegalLayout: FC<{ title: string; updated: string; children?: Child }> = (p) => (
  <Layout title={`${p.title} - PageScope`}>
    <header class="border-b border-slate-800 px-4 py-3 sm:px-6">
      <div class="max-w-3xl mx-auto">
        <a href="/" class="inline-flex items-center gap-2">
          <LogoMark size="sm" />
          <Wordmark class="text-sm" />
        </a>
      </div>
    </header>
    <main class="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <h1 class="text-2xl font-bold text-white">{p.title}</h1>
      <p class="text-xs text-slate-500 mt-2">最終更新日：{p.updated}</p>
      <div class="mt-8 space-y-6 text-sm text-slate-300 leading-loose [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-white [&_h2]:mt-8 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6">
        {p.children}
      </div>
      <p class="mt-12 text-xs">
        <a href="/" class="text-emerald-400 hover:underline">← PageScope トップへ</a>
      </p>
    </main>
  </Layout>
);

export const TermsPage: FC<{ env: Env }> = ({ env }) => {
  const op = operatorName(env);
  return (
    <LegalLayout title="利用規約" updated="2026年12月27日">
      <p>この利用規約（以下「本規約」）は、{op}（以下「当方」）が提供するLP監視・レポート作成サービス「PageScope」（以下「本サービス」）の利用条件を定めるものです。本サービスを利用するすべての方（以下「利用者」）は、本規約に同意したものとみなします。</p>
      <h2>第1条（利用契約）</h2>
      <ol>
        <li>利用契約は、利用希望者が当方所定の方法で申し込み、当方が承諾し、利用料金の入金を確認した時点で成立します。</li>
        <li>当方は、申込内容に虚偽がある場合その他当方が不適当と判断した場合、申込を承諾しないことがあります。</li>
      </ol>
      <h2>第2条（アカウントの管理）</h2>
      <ol>
        <li>利用者は、ログインID・パスワードを自己の責任で管理し、第三者に利用させてはなりません。同じ契約を利用する従業員等には、メンバー機能で個別のログインを発行できます。</li>
        <li>アカウントの不正利用により生じた損害について、当方は故意または重過失がある場合を除き責任を負いません。</li>
      </ol>
      <h2>第3条（利用料金・契約期間）</h2>
      <ol>
        <li>利用料金および契約期間は、当方が別途定める料金表および個別の請求書の記載によります。</li>
        <li>利用料金は前払いとし、契約期間途中の解約による返金は行いません。</li>
      </ol>
      <h2>第4条（禁止事項）</h2>
      <p>利用者は、本サービスの利用にあたり、次の行為をしてはなりません。</p>
      <ul>
        <li>法令または公序良俗に違反する行為</li>
        <li>監視対象サイトの運営を妨げるなど、第三者に過度な負荷や不利益を与える目的での利用</li>
        <li>監視対象サイトの利用規約やアクセス制限（ログインが必要なページ等）を回避する目的での利用</li>
        <li>本サービスの運営を妨害する行為、不正アクセス、リバースエンジニアリング</li>
        <li>本サービスで得た情報を、第三者の権利を侵害する態様で利用する行為</li>
      </ul>
      <h2>第5条（監視対象と取得情報）</h2>
      <ol>
        <li>本サービスは、利用者が登録した公開ウェブページを定期的に取得し、テキストの変化を検出します。登録するページの選定と取得情報の利用は、利用者の責任で行うものとします。</li>
        <li>AIによる分析結果は推測を含む参考情報であり、その正確性・完全性を保証するものではありません。</li>
        <li>表示チェックは、利用者が根拠や表現を確認するための候補を示す機能です。法令違反の有無の判定や法的助言ではなく、指摘がないことは適法性を保証しません。広告表示に関する最終的な判断と責任は利用者が負うものとします。</li>
        <li>利用者が顧客に提出するレポートの内容は、提出前に利用者が確認するものとします。</li>
      </ol>
      <h2>第6条（共有URL）</h2>
      <p>本サービスが発行するレポート・共有ページのURLは、URLを知る者であればログインせずに閲覧できます。利用者は、共有先を適切に管理するものとし、共有ページは利用者の操作によりいつでも停止できます。</p>
      <h2>第7条（サービスの変更・停止）</h2>
      <p>当方は、システムの保守、天災、外部サービス（AI・スクリーンショット取得・メール送信等）の障害その他やむを得ない事由により、事前の通知なく本サービスの全部または一部を停止・変更することがあります。</p>
      <h2>第8条（免責）</h2>
      <ol>
        <li>当方は、変更の検知漏れ・遅延、監視対象サイトの仕様による取得不能等により利用者に生じた損害について、故意または重過失がある場合を除き責任を負いません。</li>
        <li>当方が責任を負う場合でも、その範囲は利用者が直近1か月に支払った利用料金を上限とします。</li>
      </ol>
      <h2>第9条（契約の終了）</h2>
      <p>利用者が本規約に違反した場合、当方は事前の通知なく利用契約を解除し、アカウントを停止または削除できるものとします。契約終了後、当方は利用者のデータを削除することがあります。</p>
      <h2>第10条（規約の変更）</h2>
      <p>当方は、必要に応じて本規約を変更できるものとします。変更後の規約は本サービス上に掲示した時点から効力を生じます。</p>
      <h2>第11条（準拠法・管轄）</h2>
      <p>本規約は日本法に準拠し、本サービスに関する紛争は、当方の所在地を管轄する地方裁判所を第一審の専属的合意管轄裁判所とします。</p>
    </LegalLayout>
  );
};

export const PrivacyPage: FC<{ env: Env }> = ({ env }) => {
  const op = operatorName(env);
  return (
    <LegalLayout title="プライバシーポリシー" updated="2026年12月27日">
      <p>{op}（以下「当方」）は、本サービス「PageScope」における利用者の個人情報を、以下の方針に従って取り扱います。</p>
      <h2>1. 取得する情報</h2>
      <ul>
        <li>お問い合わせ・お申し込み時にご入力いただく氏名・会社名・メールアドレス・お問い合わせ内容</li>
        <li>アカウント情報（メールアドレス、通知先メールアドレス、会社名、契約内容）</li>
        <li>利用者が登録した商品名・案件名・メモ・会社ロゴ、メンバーの氏名とメールアドレス</li>
        <li>利用者が登録した監視対象URL・設定、およびそれらから取得したテキスト・スクリーンショット</li>
        <li>ログイン日時、IPアドレス等のアクセス記録（不正利用の防止のため）</li>
        <li>Cookie（ログイン状態の維持のため）、およびアクセス解析ツールによる閲覧情報</li>
      </ul>
      <h2>2. 利用目的</h2>
      <ul>
        <li>本サービスの提供・運営・本人確認・料金の請求</li>
        <li>変更検知の通知、週次レポート等のメール送信</li>
        <li>お問い合わせへの対応、重要なお知らせの連絡</li>
        <li>不正利用の防止、サービス改善のための分析</li>
      </ul>
      <h2>3. 外部サービスの利用</h2>
      <p>本サービスは、提供のため以下の外部サービスを利用しており、必要な範囲で情報が送信されます。</p>
      <ul>
        <li>Cloudflare（サーバー・データベース・ファイル保存）</li>
        <li>Google Gemini API（監視対象ページの文章・差分のAI分析、レポートの下書き作成。商品名・案件名を含みます）</li>
        <li>Cloudflare Workers AI（Google Gemini API の代わりに、同じ目的で使う場合があります）</li>
        <li>Google PageSpeed Insights API（監視対象ページのスクリーンショット取得）</li>
        <li>Resend（メール送信）、Formspree（お問い合わせフォーム）</li>
        <li>Google タグマネージャー等のアクセス解析ツール</li>
      </ul>
      <h2>4. 第三者提供</h2>
      <p>当方は、法令に基づく場合を除き、本人の同意なく個人情報を第三者に提供しません。なお、利用者が発行した共有URLは、URLを知る者が閲覧できます。</p>
      <h2>5. 安全管理</h2>
      <p>パスワードはハッシュ化して保存し、通信は暗号化（HTTPS）しています。取り扱う情報への不正アクセス・漏えいの防止に努めます。</p>
      <h2>6. 開示・訂正・削除</h2>
      <p>ご本人から個人情報の開示・訂正・削除のご依頼があった場合は、本人確認のうえ速やかに対応します。アカウント削除をご希望の場合はお問い合わせフォームからご連絡ください。</p>
      <h2>7. お問い合わせ窓口</h2>
      <p>
        本ポリシーに関するお問い合わせは、<a href="/#contact" class="text-emerald-400 hover:underline">お問い合わせフォーム</a>
        {env.OPERATOR_EMAIL ? `または ${env.OPERATOR_EMAIL} ` : ''}までご連絡ください。
      </p>
    </LegalLayout>
  );
};

const Row: FC<{ k: string; children?: Child }> = ({ k, children }) => (
  <tr class="border-b border-slate-800">
    <th class="text-left align-top py-3 pr-4 text-slate-400 font-medium whitespace-nowrap w-40">{k}</th>
    <td class="py-3 text-slate-200">{children}</td>
  </tr>
);

export const TokushohoPage: FC<{ env: Env }> = ({ env }) => {
  const disclose = '請求があった場合には遅滞なく開示いたします';
  return (
    <LegalLayout title="特定商取引法に基づく表記" updated="2026年12月27日">
      <table class="w-full text-sm">
        <tbody>
          <Row k="販売事業者">{env.OPERATOR_NAME}</Row>
          <Row k="運営責任者">{env.OPERATOR_REPRESENTATIVE || disclose}</Row>
          <Row k="所在地">{env.OPERATOR_ADDRESS || disclose}</Row>
          <Row k="電話番号">{env.OPERATOR_PHONE || disclose}</Row>
          <Row k="メールアドレス">{env.OPERATOR_EMAIL || 'お問い合わせフォームよりご連絡ください'}</Row>
          <Row k="販売価格">
            {PLAN_IDS.map((id) => (
              <div>
                {PLANS[id].label}プラン：月額 {PLANS[id].price}（税別）
              </div>
            ))}
          </Row>
          <Row k="商品代金以外の必要料金">消費税、銀行振込手数料（お客様負担）、インターネット接続に必要な通信費</Row>
          <Row k="支払方法">銀行振込（請求書払い）</Row>
          <Row k="支払時期">請求書発行後、請求書記載の期日まで（3か月または1年単位の前払い）</Row>
          <Row k="提供時期">ご入金確認後、速やかにアカウントを発行いたします</Row>
          <Row k="返品・キャンセル">サービスの性質上、ご入金後の返金はいたしかねます。契約の更新を希望されない場合は、契約期間満了までにご連絡ください。</Row>
          <Row k="動作環境">最新版の Google Chrome / Safari / Microsoft Edge / Firefox</Row>
        </tbody>
      </table>
    </LegalLayout>
  );
};
