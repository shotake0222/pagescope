/**
 * 表示リスクチェック（薬機法・景品表示法・医療広告・特定商取引法・ステマ規制）
 *
 * 目的は「人が確認すべき表現を見落とさないこと」。違反かどうかの判定はしません。
 *  1. 辞書ルール: 毎回同じ結果になる、確認の土台
 *  2. AI: 辞書では拾えない文脈上の表現を補う（引用がページ内に実在するものだけ採用）
 */
import type { Env, RiskRow } from '../env';

export type Severity = 'high' | 'medium' | 'low';
export type Industry = 'cosme' | 'supplement' | 'clinic' | 'other';

export const INDUSTRIES: { id: Industry; label: string }[] = [
  { id: 'cosme', label: '化粧品・美容' },
  { id: 'supplement', label: '健康食品・サプリ' },
  { id: 'clinic', label: 'クリニック・医療' },
  { id: 'other', label: 'その他' },
];
export const industryLabel = (id: string) => INDUSTRIES.find((i) => i.id === id)?.label ?? 'その他';
export const normalizeIndustry = (v: unknown): Industry => (INDUSTRIES.some((i) => i.id === v) ? (v as Industry) : 'other');

export const RISK_CATEGORIES = ['薬機法', '医療広告', '優良誤認', '有利誤認', '特定商取引法', '広告表記'] as const;
export const SEVERITY_LABEL: Record<string, string> = { high: '優先', medium: '要確認', low: '念のため' };

export interface Finding {
  rule: string;
  category: string;
  severity: Severity;
  quote: string;
  reason: string;
  suggestion: string;
}

interface Rule {
  id: string;
  re: RegExp;
  category: (typeof RISK_CATEGORIES)[number];
  severity: Severity;
  industries?: Industry[];
  /** 前後2行にこの語があれば「念のため」に下げる */
  eased?: RegExp;
  reason: string;
  suggestion: string;
}

const BEAUTY: Industry[] = ['cosme', 'supplement'];
const HEALTH: Industry[] = ['cosme', 'supplement', 'clinic'];

const RULES: Rule[] = [
  { id: 'disease', re: /(便秘|不眠|うつ|更年期障害|肩こり|腰痛|膝の痛み|関節痛|薄毛|抜け毛|冷え性|アトピー|花粉症|癌|がん(?=[がをにのは])|糖尿病|高血圧|認知症)[^。\n]{0,12}(治|改善|解消|効く|効き|予防|撃退)/, category: '薬機法', severity: 'high', industries: BEAUTY,
    reason: '病気や症状の治療・予防をうたう表現は、医薬品でなければ使えません。', suggestion: '症状名を外し、使用感や成分の説明に置き換える。' },
  { id: 'body_number', re: /(血圧|血糖値?|コレステロール|中性脂肪|内臓脂肪|免疫力?)[^。\n]{0,12}(下が|下げ|改善|上が|高め|アップ|減ら|減少)/, category: '薬機法', severity: 'high', industries: BEAUTY, eased: /機能性表示食品|特定保健用食品|トクホ|届出番号/,
    reason: '体の機能への働きをうたう表現です。機能性表示食品などの届出がない商品では使えません。', suggestion: '届出がある場合は届出表示どおりの文言と届出番号を併記する。ない場合は削除する。' },
  { id: 'just_slim', re: /(飲む|食べる|貼る|塗る|履く|寝る|着る)だけ[^。\n]{0,16}(痩|やせ|ヤセ|スリム|減量|kg|キロ)/i, category: '優良誤認', severity: 'high',
    reason: '運動や食事制限なしで痩せるかのような表示は、合理的な根拠を求められやすい表現です。', suggestion: '「食事管理と運動をあわせた場合」など条件を明記し、根拠資料を保存する。' },
  { id: 'slim', re: /(痩せる|やせる|ヤセる|脂肪燃焼|脂肪を?分解|代謝(が|を)?アップ|デトックス|毒素)/, category: '薬機法', severity: 'medium', industries: BEAUTY,
    reason: '体への作用をうたう表現として扱われる可能性があります。', suggestion: '「すっきりした毎日を応援」など、作用を断定しない表現にする。' },
  { id: 'skin_cure', re: /(シミ|しみ|シワ|しわ|ニキビ|たるみ|毛穴|クマ)[^。\n]{0,10}(消え|消す|なくな|無くな|治|改善|除去|取れ)/, category: '薬機法', severity: 'high', industries: ['cosme'], eased: /医薬部外品|薬用/,
    reason: '化粧品で認められた効能の範囲を超えている可能性があります（医薬部外品は承認された範囲に限ります）。', suggestion: '「乾燥による小ジワを目立たなくする（効能評価試験済み）」など、認められた範囲の表現にする。' },
  { id: 'penetrate', re: /(細胞|真皮|肌の奥|肌深く)[^。\n]{0,12}(浸透|届|修復|再生|活性)/, category: '薬機法', severity: 'medium', industries: ['cosme'], eased: /角質層|角層/,
    reason: '化粧品の浸透の説明は、角質層までの範囲とされています。', suggestion: '「※角質層まで」を同じ視野に入る位置へ併記する。' },
  { id: 'rejuvenate', re: /(アンチエイジング|若返[りるっ]|老化(を)?(防|止|予防))/, category: '薬機法', severity: 'medium', industries: BEAUTY,
    reason: '老化の防止や若返りは、化粧品・食品では使えない表現とされています。', suggestion: '「エイジングケア（年齢に応じたお手入れ）」と注記をつけて使う。' },
  { id: 'whitening', re: /美白/, category: '薬機法', severity: 'low', industries: ['cosme'], eased: /メラニン|医薬部外品|薬用/,
    reason: '「美白」は、メラニンの生成を抑えるなどの説明とあわせて使う必要があります。', suggestion: '「メラニンの生成を抑え、シミ・そばかすを防ぐ」などの説明を併記する。' },
  { id: 'no_side_effect', re: /(副作用|リスク)[^。\n]{0,6}(なし|ナシ|ゼロ|0|ありません|一切ない)/, category: '薬機法', severity: 'high', industries: HEALTH,
    reason: '安全性を保証する表現は認められていません。', suggestion: '保証表現を削除し、注意事項を記載する。' },
  { id: 'clinic_best', re: /(日本一|地域一番|県内随一|No\.?\s?1|ナンバーワン|最高の(医療|治療|技術)|名医|最先端の?(医療|治療))/i, category: '医療広告', severity: 'high', industries: ['clinic'],
    reason: '他院と比べて優れているとする表示は、医療広告で禁止されている比較優良広告に当たる可能性があります。', suggestion: '比較表現を削除し、客観的な事実（設備名・症例数と集計期間）だけにする。' },
  { id: 'clinic_voice', re: /(患者(様|さん)?の声|体験談|お客様の声)/, category: '医療広告', severity: 'medium', industries: ['clinic'],
    reason: '治療内容や効果に関する体験談は、医療広告では認められていません。', suggestion: '治療効果に触れる体験談を削除する。接遇などの感想に限る場合も掲載可否を確認する。' },
  { id: 'clinic_ba', re: /(ビフォー\s*[・&＆/]?\s*アフター|症例写真|before\s*[&＆/]?\s*after)/i, category: '医療広告', severity: 'medium', industries: ['clinic'], eased: /リスク|副作用/,
    reason: '術前術後の写真は、治療内容・費用・リスクなどの詳しい説明がなければ使えません。', suggestion: '写真のすぐ近くに、治療内容・期間・費用・主なリスクと副作用を記載する。' },
  { id: 'number_one', re: /(No\.?\s?1(?!\d)|ナンバーワン|第\s?1\s?位(?!置)|(?<!\d)1位(?!置)|日本一|世界一|業界初|日本初|業界最安|最安値)/i, category: '優良誤認', severity: 'high', industries: ['cosme', 'supplement', 'other'], eased: /調べ|調査|出典|リサーチ|時点/,
    reason: '順位や「初」「最安」の表示には、客観的な調査にもとづく根拠が必要です。', suggestion: '調査機関・調査期間・調査対象を同じ画面内に記載し、調査票を保存する。' },
  { id: 'rate', re: /(満足度|リピート率|継続率|成功率|実感率|合格率)[^\n]{0,10}\d{2,3}(\.\d+)?\s*[%％]/, category: '優良誤認', severity: 'medium', eased: /調べ|調査|出典|リサーチ|時点|n\s*=/i,
    reason: '割合の表示には、調査方法と母数の根拠が必要です。', suggestion: '調査時期・対象人数・質問内容を注記する。' },
  { id: 'absolute', re: /(絶対に?|必ず|確実に|誰でも(簡単に)?|100\s*[%％])[^。\n]{0,10}(稼げ|儲か|効果|結果が|成功|痩|変わ|合格|実感|治|安全|安心)/, category: '優良誤認', severity: 'high',
    reason: '効果や結果を断定しています。例外があると不当表示と判断されるおそれがあります。', suggestion: '断定をやめ、「個人差があります」だけに頼らず条件と実績を具体的に示す。' },
  { id: 'authority', re: /(医師|専門家|薬剤師|管理栄養士|大学教授)[^。\n]{0,6}(推薦|推奨|おすすめ|絶賛|も認め|の\d+[%％])/, category: '優良誤認', severity: 'medium',
    reason: '専門家の推薦は、化粧品・医薬部外品などでは使えない場合があり、事実の裏づけも必要です。', suggestion: '商品の広告に使える立場か確認し、依頼関係と調査方法を記録する。' },
  { id: 'double_price', re: /(通常価格|定価|参考価格|メーカー希望小売価格)[^\n]{0,24}(円|[¥￥])/, category: '有利誤認', severity: 'medium',
    reason: '比較対象の価格での販売実績がない場合、二重価格表示として問題になります。', suggestion: '直近の販売期間と価格の記録を残す。実績がなければ比較価格を外す。' },
  { id: 'urgency', re: /(今だけ|本日限り|本日限定|本日まで|残り(わずか|\d+\s*(名|個|枠|点))|まもなく終了|緊急(値下げ|セール|募集|開催))/, category: '有利誤認', severity: 'medium', eased: /\d{1,2}\s*[/月]\s*\d{1,2}\s*日?/,
    reason: '終了後も同じ条件で続けていると、有利誤認と判断されるおそれがあります。', suggestion: '終了日時や数量を明記し、実際にその期日で終える。' },
  { id: 'effective_free', re: /実質\s*(無料|0\s*円|タダ|\d)/, category: '有利誤認', severity: 'medium',
    reason: '「実質」の計算条件が分からないと、実際より有利に見えるおそれがあります。', suggestion: '計算方法と適用条件を同じ視野に入る位置へ記載する。' },
  { id: 'refund', re: /(全額返金|返金保証|永久保証)/, category: '有利誤認', severity: 'low', eased: /条件|以内|送料|対象外/,
    reason: '返金の条件が分かりにくい場合、有利誤認になるおそれがあります。', suggestion: '期間・手続き・送料負担を近くに記載する。' },
];

const PR_MARK = /広告|(?<![A-Za-z])PR(?![A-Za-z])|ＰＲ|プロモーション|アフィリエイト|タイアップ|sponsored/i;
const SUB_FIRST = /(初回|初月)[^\n]{0,16}(\d[\d,]*\s*円|無料|\d+\s*[%％]\s*(OFF|オフ|引))/i;

/** 一致箇所を中心に、読んで分かる長さで切り出す（原文のまま。あとで「まだ表示されているか」の照合に使う） */
function quoteAround(line: string, start: number, len: number): string {
  if (line.length <= 80) return line;
  const from = Math.max(0, start - 20);
  return line.slice(from, Math.min(line.length, Math.max(start + len + 20, from + 60)));
}

/** 辞書によるチェック。同じルールは最大3件まで */
export function checkByRules(text: string, opts: { industry: Industry; role: string }): Finding[] {
  const lines = text.split('\n');
  const out: Finding[] = [];
  for (const r of RULES) {
    if (r.industries && !r.industries.includes(opts.industry)) continue;
    let n = 0;
    for (let i = 0; i < lines.length && n < 3; i++) {
      const m = r.re.exec(lines[i].normalize('NFKC'));
      if (!m) continue;
      const near = lines.slice(Math.max(0, i - 2), i + 3).join('\n');
      const quote = quoteAround(lines[i], m.index, m[0].length);
      // 同じ文への同じ趣旨の指摘は1件にまとめる（「飲むだけで痩せる」が2つのルールに当たる場合など）
      if (out.some((f) => f.quote === quote && (f.rule === r.id || r.id === 'slim' || r.id === 'absolute'))) continue;
      out.push({ rule: r.id, category: r.category, severity: r.eased?.test(near) ? 'low' : r.severity, quote, reason: r.reason, suggestion: r.suggestion });
      n++;
    }
  }
  // 初回だけ安い定期購入：総額・回数・解約条件がページ内にあるか
  const sub = lines.find((l) => SUB_FIRST.test(l.normalize('NFKC')));
  if (sub && !(/解約/.test(text) && /(回目以降|2\s*(ヶ|か|カ)月目|2回目|総額|定期)/.test(text.normalize('NFKC')))) {
    out.push({ rule: 'subscription', category: '特定商取引法', severity: 'medium', quote: sub.slice(0, 80), reason: '初回価格だけが目立ち、2回目以降の価格・総額・解約条件が見当たりません。定期購入の場合は申し込みの最終確認画面での表示も必要です。', suggestion: '定期購入なら、2回目以降の価格・総額・期間・解約方法を初回価格の近くに記載する。' });
  }
  // 提携先・アフィリエイトのページに広告表記があるか
  if (missingPrMark(text, opts.role)) {
    out.push({ rule: 'no_pr', category: '広告表記', severity: 'high', quote: NO_PR_QUOTE, reason: '広告であることを示す表記がページ冒頭に見当たりません。広告主が関与した第三者の表示は、広告と分かる必要があります（ステマ規制）。', suggestion: 'ページ冒頭の見やすい位置に「広告」「PR」などの表記を入れてもらう。' });
  }
  return out;
}

/** 画面・レポートでの引用の見せ方（実際の文は「」で囲み、表記の欠落はそのまま出す） */
export const showQuote = (q: string) => (q === NO_PR_QUOTE ? q.replace(/^（|）$/g, '') : `「${q}」`);

export const NO_PR_QUOTE = '（ページ冒頭に「広告」「PR」などの表記なし）';
function missingPrMark(text: string, role: string): boolean {
  return role === 'partner' && !PR_MARK.test(text.slice(0, 1500));
}

const squash = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');

/** AI の指摘のうち、引用がページ内に実在するものだけを残し、辞書の指摘と重なるものを除く */
export function mergeFindings(text: string, byRule: Finding[], byAi: Finding[]): Finding[] {
  const body = squash(text);
  const out = [...byRule];
  for (const f of byAi) {
    const q = squash(f.quote);
    if (q.length < 3 || !body.includes(q)) continue;
    if (out.some((o) => overlaps(o.quote, f.quote))) continue;
    out.push(f);
  }
  return out.slice(0, 30);
}

function overlaps(a: string, b: string): boolean {
  const x = squash(a);
  const y = squash(b);
  return x.includes(y) || y.includes(x);
}

/** 以前の指摘が、いまのページにも残っているか */
export function stillPresent(f: Pick<RiskRow, 'rule' | 'quote'>, text: string, role: string, bodySquashed?: string): boolean {
  if (f.rule === 'no_pr') return missingPrMark(text, role);
  return (bodySquashed ?? squash(text)).includes(squash(f.quote));
}

/**
 * 指摘を保存する。
 *  - 新しい指摘 → open で追加
 *  - ページから消えた指摘 → gone（いつ消えたかを記録）
 *  - 消えた指摘が再び現れた → open に戻す
 *  - 「根拠確認済み」にした指摘 → 同じ表現が残っている間は再通知しない
 */
export async function syncFindings(env: Env, target: { id: number; role: string }, text: string, findings: Finding[], now: number, token: string | null): Promise<Finding[]> {
  const { results: existing } = await env.DB.prepare('SELECT * FROM risk_findings WHERE target_id = ?').bind(target.id).all<RiskRow>();
  const body = squash(text);
  const stmts: D1PreparedStatement[] = [];
  const fresh: Finding[] = [];
  const isSame = (e: RiskRow, f: Finding) => (e.rule === f.rule && e.rule !== 'ai' && squash(e.quote) === squash(f.quote)) || overlaps(e.quote, f.quote);

  for (const e of existing) {
    const present = stillPresent(e, text, target.role, body);
    if (e.status !== 'gone' && !present) {
      stmts.push(env.DB.prepare("UPDATE risk_findings SET status = 'gone', updated_at = ? WHERE id = ?").bind(now, e.id));
    } else if (e.status === 'gone' && present) {
      stmts.push(env.DB.prepare("UPDATE risk_findings SET status = 'open', updated_at = ?, share_token = COALESCE(?, share_token) WHERE id = ?").bind(now, token, e.id));
      fresh.push({ rule: e.rule, category: e.category, severity: e.severity as Severity, quote: e.quote, reason: e.reason, suggestion: e.suggestion });
    }
  }
  for (const f of findings) {
    if (existing.some((e) => isSame(e, f))) continue;
    fresh.push(f);
    stmts.push(
      env.DB.prepare(
        'INSERT INTO risk_findings (target_id, rule, category, severity, quote, reason, suggestion, first_seen_at, updated_at, share_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(target.id, f.rule, f.category, f.severity, f.quote.slice(0, 300), f.reason, f.suggestion, now, now, token),
    );
  }
  stmts.push(env.DB.prepare('UPDATE watch_targets SET risk_checked_at = ? WHERE id = ?').bind(now, target.id));
  await env.DB.batch(stmts);
  return fresh;
}
