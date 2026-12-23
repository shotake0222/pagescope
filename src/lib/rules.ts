/**
 * 監視対象ごとのルール
 *  - 除外ルール: 一致した行を比較から外す（日付・在庫数・アクセスカウンター等のノイズ対策）
 *  - キーワードアラート: 指定した語の出現・消滅を検知する
 */

export const MAX_RULES = 30;
export const MAX_RULE_LEN = 200;

export interface KeywordHits {
  appeared: string[];
  disappeared: string[];
}

/** テキストエリアの入力を行ごとのリストに（空行・重複を除く） */
export function parseLines(input: string | null | undefined, max = MAX_RULES): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of (input ?? '').split(/\r?\n|,|、/)) {
    const v = raw.trim().slice(0, MAX_RULE_LEN);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

/** 除外ルールは改行区切りのみ（正規表現内のカンマを壊さないため） */
export function parseRuleLines(input: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of (input ?? '').split(/\r?\n/)) {
    const v = raw.trim().slice(0, MAX_RULE_LEN);
    if (v && !out.includes(v)) out.push(v);
    if (out.length >= MAX_RULES) break;
  }
  return out;
}

type Matcher = (line: string) => boolean;

/** "/.../flags" は正規表現、それ以外は部分一致 */
export function compileRule(rule: string): Matcher | null {
  const m = rule.match(/^\/(.+)\/([imsu]*)$/);
  if (m) {
    try {
      const re = new RegExp(m[1], m[2]);
      return (line) => re.test(line);
    } catch {
      return null;
    }
  }
  return (line) => line.includes(rule);
}

/** 不正な正規表現を返す（入力チェック用） */
export function invalidRules(rules: string[]): string[] {
  return rules.filter((r) => compileRule(r) === null);
}

export function applyIgnoreRules(text: string, rulesText: string | null | undefined): string {
  const matchers = parseRuleLines(rulesText)
    .map(compileRule)
    .filter((m): m is Matcher => m !== null);
  if (!matchers.length) return text;
  return text
    .split('\n')
    .filter((line) => !matchers.some((m) => m(line)))
    .join('\n');
}

const norm = (s: string) => s.normalize('NFKC').toLowerCase();

export function findKeywordHits(before: string, after: string, keywordsText: string | null | undefined): KeywordHits | null {
  const kws = parseLines(keywordsText);
  if (!kws.length) return null;
  const b = norm(before);
  const a = norm(after);
  const appeared: string[] = [];
  const disappeared: string[] = [];
  for (const k of kws) {
    const kk = norm(k);
    const inB = b.includes(kk);
    const inA = a.includes(kk);
    if (inA && !inB) appeared.push(k);
    if (inB && !inA) disappeared.push(k);
  }
  return appeared.length || disappeared.length ? { appeared, disappeared } : null;
}

/** 現在のテキストに含まれているキーワード（詳細ページ表示用） */
export function presentKeywords(text: string, keywordsText: string | null | undefined): string[] {
  const t = norm(text);
  return parseLines(keywordsText).filter((k) => t.includes(norm(k)));
}

export function parseKeywordHits(json: string | null | undefined): KeywordHits | null {
  try {
    const v = JSON.parse(json ?? 'null');
    if (!v || !Array.isArray(v.appeared) || !Array.isArray(v.disappeared)) return null;
    return { appeared: v.appeared.map(String), disappeared: v.disappeared.map(String) };
  } catch {
    return null;
  }
}
