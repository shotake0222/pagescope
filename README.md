# PageScope（Cloudflare 版）

競合 LP のサイレント修正を自動パトロールし、AI（Gemini）が変更点と戦略的意図を要約する SaaS です。
Xserver（PHP + MySQL + cron）で動いていた旧版を、**Cloudflare Workers** だけで動く構成に作り直しました。

| 旧版（Xserver） | Cloudflare 版 |
| --- | --- |
| PHP ファイル群（index / login / dashboard / share / admin …） | Workers 1 本（Hono + TypeScript、サーバーサイド JSX） |
| MySQL | **D1**（SQLite） |
| `public_html/screenshots/` | **R2** バケット |
| サーバーの cron → `patrol.php` | **Cron Triggers**（10分ごと、期限が来た対象だけ処理） |
| `.env` / ソース直書きのパスワード | **Secrets**（`wrangler secret put`） |
| Tailwind CDN（本番非推奨） | ビルド済み CSS を静的配信 |

```
src/
  index.tsx            エントリー（fetch: 画面/API, scheduled: 自動パトロール）
  routes/              public（LP・ログイン・共有レポート）/ app（ダッシュボード・設定）/ admin
  views/               画面（旧 PHP のデザインを踏襲）
  lib/
    patrol.ts          パトロール本体（取得 → 差分 → AI → スクショ）
    extract.ts         HTMLRewriter による監視エリア抽出（任意の CSS セレクタ対応）
    ai.ts              AI の呼び出し口（Gemini 優先、使えないときは無料枠の Workers AI に切り替え、利用量の記録）
    gemini.ts          AI への指示文と結果の整形（要約・訴求カルテ・週次・月次）
    screenshot.ts      PageSpeed API で撮影 → R2 保存
    auth.ts            パスワードハッシュ・セッション・CSRF・レート制限
    plans.ts           プラン定義（上限・間隔・機能）← 料金表を変えるときはここ
migrations/            D1 スキーマ
scripts/               旧 MySQL からの移行ツール
public/                favicon・OGP・クライアント JS（CSS はビルドで生成）
```

---

## 初回セットアップ

前提：Node.js 22 以上、Cloudflare アカウント。**Workers Paid プラン（月 $5）を推奨**します
（Workers の無料プランは 1 リクエストあたりの CPU 時間が 10ms のため、大きなページの解析やログイン処理が制限に掛かる場合があります）。

```bash
npm install
npx wrangler login

# 1. データベースとバケットを作成
npx wrangler d1 create pagescope          # 表示された database_id を wrangler.jsonc に貼り付け
npx wrangler r2 bucket create pagescope-screenshots

# 2. テーブル作成
npm run db:migrate:remote

# 3. 秘密情報を登録（値は対話式で入力）
npx wrangler secret put GEMINI_API_KEY      # 推奨（未登録でも無料枠の Workers AI で動く）
npx wrangler secret put ADMIN_USER          # 必須（管理画面 /admin のID）
npx wrangler secret put ADMIN_PASSWORD      # 必須（12文字以上推奨）
npx wrangler secret put PAGESPEED_API_KEY   # 任意（スクショ撮影の安定化。Google Cloud で無料発行）
npx wrangler secret put RESEND_API_KEY      # 任意（パスワード再設定メール。未設定なら運営リセット運用）

# 4. デプロイ
npm run deploy
```

デプロイ後、`https://pagescope.<アカウント>.workers.dev` で動作確認できます。

### 独自ドメイン（page-scope.com）の切り替え

1. Cloudflare ダッシュボードで `page-scope.com` をサイト追加し、ドメイン業者側のネームサーバーを Cloudflare 指定のものに変更
2. `wrangler.jsonc` の `routes` のコメントを外して `npm run deploy`
3. `APP_URL`（共有 URL やメールに使用）が `https://page-scope.com` になっていることを確認

旧 URL（`/login.php`、`/dashboard.php`、`/share.php?token=…`、`/scope.php?mode=share&token=…`）は新 URL へ自動転送されるので、
既に Slack などに貼られた共有リンクもそのまま開けます。

### GitHub からの自動デプロイ

`.github/workflows/deploy.yml` 同梱済みです。GitHub リポジトリの **Settings → Secrets and variables → Actions** に以下を登録すると、
`main` への push で「型チェック → ビルド → D1 マイグレーション → デプロイ」が自動で走ります。

- `CLOUDFLARE_API_TOKEN`（テンプレート「Edit Cloudflare Workers」＋ D1 編集権限）
- `CLOUDFLARE_ACCOUNT_ID`

---

運用の手順（申し込み〜ログイン〜利用、プラン変更、パスワード再発行など）は [docs/OPERATIONS.md](docs/OPERATIONS.md) にまとめています。

---

## 旧サーバーからのデータ移行

1. `scripts/export-mysql-to-d1.php` を Xserver にアップロードし、SSH で実行（ブラウザからは実行不可）
   ```bash
   DB_HOST=mysql10050.xserver.jp DB_NAME=… DB_USER=… DB_PASS='…' php export-mysql-to-d1.php > pagescope.export.sql
   ```
2. 手元で取り込み
   ```bash
   npx wrangler d1 execute pagescope --remote --file=pagescope.export.sql
   ```
3. スクリーンショットを移す場合は `public_html/screenshots/` をダウンロードして
   ```bash
   ./scripts/upload-screenshots.sh ./screenshots
   ```

- パスワードは旧 bcrypt のまま移行され、各ユーザーの次回ログイン時に自動で新方式に切り替わります（再発行は不要）
  - ただし旧方式の照合は CPU を約 90ms 使うため、**Workers 無料プランではログインできません**。無料プランのまま移行する場合は `/admin` の「パスリセット」で再発行してください
- 移行直後の最初のパトロールは、抽出方式の違いによる誤検知を避けるため「基準の更新」だけを行い、アラートは出しません
- 旧版で平文パスワードのまま残っていたアカウントは移行後ログインできません。管理画面 `/admin` の「パスリセット」で再発行してください
- 移行が終わったら Xserver の PHP ファイル・`.env` は削除してください
- **旧ソースに書かれていた Gemini API キーと MySQL パスワードは、平文で各ファイルに入っていたため作り直しを推奨します**（Google AI Studio でキーを再発行 → `wrangler secret put GEMINI_API_KEY`）
- `void_dev.php`（VOID DEV）は別サービス・別 DB のため、この移行には含めていません

---

## ローカル開発

```bash
cp .dev.vars.example .dev.vars   # 値を記入
npm run db:migrate:local
npm run dev                      # http://localhost:8787
# 自動パトロールを手動で発火
curl "http://localhost:8787/cdn-cgi/handler/scheduled"
```

外部 API に繋がない環境でテストする場合は、`.dev.vars` に `GEMINI_API_BASE` / `WORKERS_AI_BASE` / `PAGESPEED_API_BASE` / `RESEND_API_BASE` を書くと
Gemini・Workers AI・PageSpeed・Resend の接続先をモックサーバーに差し替えられます（本番では設定不要）。

週次レポートは 10分ごとの Cron の中で月曜 9:00 JST 以降に作成されます。ローカルでは `curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=*/10+*+*+*+*&time=1798419600000"`（月曜 10:00 JST）で確認できます。

---

## 旧版からの主な変更点

**セキュリティ**
- DB パスワード・Gemini APIキー・管理者パスワード（`0000`）をソースから撤去し、Secrets 管理に
- ログイン画面の「メールアドレスを入れるだけで誰でもパスワードを再発行・表示できる」機能を廃止（第三者による乗っ取りが可能だったため）→ メールリンク方式／運営リセットへ
- 平文パスワードでもログインできた抜け道を廃止、ハッシュを PBKDF2-SHA256 に
- ログイン・管理画面の総当たり対策（15分10回）、CSRF 対策（同一オリジン検証＋SameSite Cookie）、HttpOnly/Secure Cookie
- `scope.php` にあった「誰でも user_id=1 としてログイン状態になる」簡易ダッシュボードを廃止

**パトロール精度**
- 監視エリア抽出を HTMLRewriter に置き換え（指定エリアの外側のテキストが混ざらないことを確認済み）、`main .price-box`、`section > h2`、`.a, .b` など一般的な CSS セレクタが使えるように
- `<script>` / `<style>` を確実に除外（旧 `patrol.php` は除外していなかったため、計測タグの変化で誤検知していた）
- Shift_JIS / EUC-JP のページに対応、画像の alt テキストも検知対象に（バナー差し替え検知）
- 空白・記号だけの変化はアラートにしない
- AI に「先頭1000文字」ではなく **変更箇所の抜粋** を渡すため、ページ後半の変更も分析されるように
- AI の出力を構造化（要約・重要度・カテゴリタグ）。Gemini 2.5 Flash の思考トークンでレポートが途中で切れる問題を解消
- 自動パトロールと手動パトロールの同時実行による二重レポートを防止
- 取得エラー（404、セレクタ不一致など）をダッシュボードに表示

**機能**
- Slack 通知（旧 `cron_crawler.php`）は廃止
- プランの違いを監視ドメイン数だけに整理（スタート 1／ライト 5／ビジネス 30、自動パトロールは全プラン1時間に1回）。無料プランは廃止
- アカウント設定画面（パスワード変更・プラン確認）
- 共有レポートの差分表示を行＋文字単位のハイライトに改善（「9,800円→10,500円」のような数字が細切れにならないよう調整）、「変更箇所の周辺だけ表示」切替、PDF 化ボタンを実装（ブラウザ印刷）
- 監視対象ごとの「今すぐパトロール」ボタン、進捗表示
- 監視対象の削除時にスクリーンショットも R2 から削除
- アカウントは運営が `/admin` で発行（LP からのセルフ登録はなし）

**販売向けアップグレード（2026-12）**
- 価格の自動トラッキング：監視エリア内の「○○円」「¥○○」「○万円」を読み取り、値上げ・値下げを必ず重要度「高」で扱う。詳細ページに価格推移グラフ
- キーワードアラート（出現・消滅）、除外ルール（日付・在庫数などのノイズ行を比較から外す。正規表現可）
- 登録前の抽出テスト（実際に監視される文字と価格をその場で確認）
- メール通知（重要のみ／すべて／なし、追加5宛先、テスト送信）※ `RESEND_API_KEY` が必要
- 週次AIレポート（毎週月曜 9:00 JST 以降に自動作成・メール送付、今すぐ作成、ログイン不要の URL）
- 監視対象の詳細ページ（変更頻度グラフ、一時停止、CSV 出力、設定変更で基準を取り直し）
- クライアント共有ページ（`/r/<トークン>`、会社名入り、公開停止可）
- 変更レポートにスクリーンショットの前後比較スライダー、価格・キーワードのバッジ
- 管理画面：月額売上見込み、契約期限と期限切れ間近の一覧、取得エラー一覧、最終ログイン・直近の利用状況
- 契約期限の案内バナー、利用規約・プライバシーポリシー・特商法表記のひな形
- DB 追加分は `migrations/0002_upgrade.sql`（未適用なら最初のアクセスでも自動適用）

**広告代理店向けアップデート（2026-12-27）**
- クライアント（案件）単位の管理、ページのまとめて登録、監視候補ページの検出
- 訴求カルテと比較表、自社と競合の差の分析
- 表示チェック（薬機法・景品表示法・医療広告・特定商取引法・ステマ規制）と対応記録、CSV。確認の候補を挙げる機能で、違反の判定ではない
- 自社ロゴで出せる提出用レポート（毎月自動作成、担当者コメント、A4 印刷）、見本 `/report/sample`
- メンバー（追加ログイン10人まで）
- プランの上限を「ドメイン数 × 5ページ」に変更（3 / 10 / 30 ドメイン。料金は据え置き）
- LP を広告代理店向けに作り直し
- DB 追加分は `migrations/0003_agency.sql`

## 設定値（`wrangler.jsonc` の `vars`）

| 名前 | 既定値 | 内容 |
| --- | --- | --- |
| `APP_URL` | `https://page-scope.com` | 共有 URL・メールに使う公開 URL |
| `GEMINI_MODEL` | `gemini-2.5-flash` | 使用する Gemini モデル |
| `FREE_AI_DAILY_NEURONS` | `9000` | 無料AI（Workers AI）を1日に使う上限。無料枠は1日 10,000 Neurons |
| `FREE_AI_MODELS` | （未設定） | 無料AIのモデルを変えるとき、カンマ区切りで指定（前から順に試す） |
| `PATROL_BATCH_SIZE` | `15` | 1回の自動パトロールで処理する最大件数 |
| `PASSWORD_HASH_ITERATIONS` | `20000` | パスワードハッシュの強度。Workers Paid なら `100000` 推奨 |
| `MAIL_FROM` | `PageScope <noreply@pagescope.online>` | 通知・週次レポート・パスワード再設定メールの送信元（Resend で認証したドメイン） |
| `FORMSPREE_ID` | `xgaedrrr` | LP のお問い合わせフォーム送信先 |
| `OPERATOR_NAME` ほか `OPERATOR_*` | 空 | 特定商取引法に基づく表記。`OPERATOR_NAME` を入れると `/tokushoho` が公開される |

プランの料金・監視上限、全プラン共通のパトロール間隔は `src/lib/plans.ts` で変更できます（LP の料金表にも自動で反映）。
