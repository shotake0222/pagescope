import type { Env } from '../env';
import { sleep } from './util';

export interface AiInsight {
  summary: string;
  importance: 'high' | 'medium' | 'low' | 'none';
  tags: string[];
  error?: boolean;
}

export interface WeeklyDigest {
  headline: string;
  summary: string;
  highlights: string[];
  actions: string[];
  error?: boolean;
}

const INSIGHT_PROMPT = `あなたは個人事業主や中小企業（SMB）のマーケティング支援に特化した、極めて優秀な戦略コンサルタントです。
競合のランディングページ（LP）で検知されたテキスト差分を分析します。

【厳守するルール】
1. マークダウン記号（** や # など）は一切使わず、プレーンテキストで書くこと。段落の区切りは改行で表す。
2. 空白・改行・日付・アクセスカウンター・システム的な記号など「意味のある変更」がない場合は、summary を「特筆すべき変更はありません。」の一文のみとし、importance を none にすること。
3. 意味のある変更がある場合は、まず「何がどう変わったか」を具体的な数字・文言を引用して1〜2文で示すこと。価格の変化が提示されていれば必ず金額と差額に触れること。
4. 次に、人が気づきにくい背後にある「競合の戦略的意図」を鋭く推論すること。
5. その推論を元に、個人・中小企業が取るべき「具体的な対抗策（次の一手）」を2〜3個提案すること。
6. 全体で800文字以内に、要点を突いた簡潔な表現でまとめ、文章を途中で途切れさせないこと。
7. importance は、価格・オファー・主要な訴求の変化なら high、構成や補足情報の変化なら medium、軽微な文言修正なら low とすること。
8. tags には「プライシング変更」「オファー内容変更」「キャッチコピー変更」「CTA変更」「機能・仕様変更」「キャンペーン開始」「キャンペーン終了」「信頼性訴求の変更」「デザイン・構成変更」などから該当するものを最大3個入れること。`;

const INSIGHT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING', description: 'プレーンテキストの分析レポート' },
    importance: { type: 'STRING', enum: ['high', 'medium', 'low', 'none'] },
    tags: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['summary', 'importance', 'tags'],
};

const WEEKLY_PROMPT = `あなたは中小企業のマーケティング責任者を支える競合インテリジェンスのアナリストです。
1週間分の「競合LPの変更検知レポート」を読み、経営者が3分で読める週次ブリーフィングを作成します。

【厳守するルール】
1. マークダウン記号は使わず、プレーンテキストで書くこと。
2. headline は今週の競合の動きを一言で表す40文字以内の見出し。
3. summary は今週の全体傾向（値上げ・値下げ、キャンペーンの開始/終了、訴求の変化など）を300文字以内でまとめる。複数の競合に共通する動きがあれば指摘する。
4. highlights は特に重要な変化を最大5件。各項目は「競合名：何がどう変わったか」の形で60文字以内。
5. actions は来週自社が取るべき具体的なアクションを最大3件。各60文字以内。
6. 推測で事実を作らないこと。レポートに書かれていないことは書かない。`;

const WEEKLY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING' },
    summary: { type: 'STRING' },
    highlights: { type: 'ARRAY', items: { type: 'STRING' } },
    actions: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['headline', 'summary', 'highlights', 'actions'],
};

type GeminiResult = { ok: true; text: string } | { ok: false; error: string; blocked?: boolean };

/** Gemini を JSON 出力モードで呼ぶ（429/503 は指数バックオフで再試行） */
async function callGemini(env: Env, system: string, user: string, schema: object, maxOutputTokens = 2048): Promise<GeminiResult> {
  if (!env.GEMINI_API_KEY) return { ok: false, error: 'GEMINI_API_KEY 未設定' };
  const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
  const generationConfig: Record<string, unknown> = {
    temperature: 0.3,
    maxOutputTokens,
    responseMimeType: 'application/json',
    responseSchema: schema,
  };
  // 2.5 Flash は思考トークンが出力枠を食い、レポートが途中で切れることがあるため無効化
  if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig,
  });
  const apiBase = (env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
  const url = `${apiBase}/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const maxAttempts = 4; // 待機 5s → 10s → 20s
  let lastError = '不明なエラー';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      lastError = `通信エラー: ${(e as Error).message}`;
      if (attempt < maxAttempts) {
        await sleep(2000 * attempt);
        continue;
      }
      break;
    }

    if (res.ok) {
      const data = (await res.json()) as any;
      const cand = data?.candidates?.[0];
      const text: string | undefined = cand?.content?.parts?.map((p: any) => p.text ?? '').join('');
      if (!text) {
        if (data?.promptFeedback?.blockReason || cand?.finishReason === 'SAFETY') return { ok: false, error: 'セーフティフィルター', blocked: true };
        lastError = `空の応答（finishReason: ${cand?.finishReason ?? '不明'}）`;
        break;
      }
      return { ok: true, text };
    }

    const err = (await res.json().catch(() => null)) as any;
    lastError = `コード ${res.status} [${err?.error?.status ?? 'UNKNOWN'}] ${err?.error?.message ?? ''}`.trim();
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < maxAttempts) {
      const wait = res.status === 429 || res.status === 503 ? 5000 * 2 ** (attempt - 1) : 2000 * attempt;
      console.warn(`[gemini] ${res.status} → ${wait / 1000}s 待機して再試行 (${attempt}/${maxAttempts})`);
      await sleep(wait);
      continue;
    }
    break;
  }
  return { ok: false, error: lastError };
}

function cleanText(s: string): string {
  return s.replace(/\*\*|__|`{1,3}|^#+\s*|^-{3,}$/gm, '').trim();
}

function parseJson(raw: string): any {
  return JSON.parse(raw.replace(/^```(?:json)?|```$/g, '').trim());
}

export async function generateInsight(
  env: Env,
  input: { targetName: string; url: string; diffExcerpt: string; before: string; after: string; priceChange?: string | null; keywordNote?: string | null },
): Promise<AiInsight> {
  if (!env.GEMINI_API_KEY) {
    return { summary: '【AI未設定】GEMINI_API_KEY が登録されていないため、AIサマリーを生成できませんでした。', importance: 'none', tags: [], error: true };
  }
  const extras = [
    input.priceChange ? `【検知した価格の変化】${input.priceChange}` : '',
    input.keywordNote ? `【キーワードアラート】${input.keywordNote}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const userText = `【監視対象】${input.targetName}（${input.url}）
${extras}

【変更箇所の抜粋】（"- " は削除された行、"+ " は追加された行、"  " は前後の文脈）
${input.diffExcerpt}

【参考：変更後のテキスト冒頭】
${input.after.slice(0, 1500)}`;

  const r = await callGemini(env, INSIGHT_PROMPT, userText, INSIGHT_SCHEMA);
  if (!r.ok) {
    if (r.blocked) return { summary: '【AI取得エラー】Googleのセーフティフィルターによりブロックされました。差分は下記でご確認ください。', importance: 'none', tags: [], error: true };
    return { summary: `【APIエラー】AIサマリーを生成できませんでした（${r.error}）。差分は下記でご確認ください。`, importance: 'none', tags: [], error: true };
  }
  try {
    const j = parseJson(r.text);
    const importance = ['high', 'medium', 'low', 'none'].includes(j.importance) ? j.importance : 'medium';
    const tags = Array.isArray(j.tags) ? j.tags.filter((t: unknown) => typeof t === 'string').slice(0, 3) : [];
    return { summary: cleanText(String(j.summary ?? '')), importance, tags };
  } catch {
    return { summary: cleanText(r.text), importance: 'medium', tags: [] };
  }
}

export async function generateWeeklyDigest(env: Env, reportsText: string, periodLabel: string): Promise<WeeklyDigest> {
  const r = await callGemini(env, WEEKLY_PROMPT, `【対象期間】${periodLabel}\n\n【今週の変更検知レポート】\n${reportsText}`, WEEKLY_SCHEMA, 3000);
  if (!r.ok) {
    return { headline: '週次レポート（AI要約なし）', summary: `AIによる要約を生成できませんでした（${r.error}）。下の一覧から各レポートをご確認ください。`, highlights: [], actions: [], error: true };
  }
  try {
    const j = parseJson(r.text);
    const list = (v: unknown, n: number) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => cleanText(x)).slice(0, n) : []);
    return {
      headline: cleanText(String(j.headline ?? '')).slice(0, 80) || '今週の競合動向',
      summary: cleanText(String(j.summary ?? '')),
      highlights: list(j.highlights, 5),
      actions: list(j.actions, 3),
    };
  } catch {
    return { headline: '今週の競合動向', summary: cleanText(r.text), highlights: [], actions: [] };
  }
}
