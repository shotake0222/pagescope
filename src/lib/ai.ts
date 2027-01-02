/**
 * AI の呼び出し口。どの AI を使うかはここだけで決める。
 *
 *  auto   … Gemini を使い、失敗・上限のときだけ無料AI（Cloudflare Workers AI）に切り替える（標準）
 *  free   … 無料AIだけを使う
 *  gemini … Gemini だけを使う
 *
 * 無料AIは1日の無料枠（10,000 Neurons、アカウント全体で共有）の手前で自動的に止める。
 * Workers を有料プランにすると超過分が課金されるため、上限は必ずこちら側で守る。
 */
import type { Env } from '../env';
import { sleep } from './util';

export type AiMode = 'auto' | 'free' | 'gemini';
export const AI_MODES: { id: AiMode; label: string; note: string }[] = [
  { id: 'auto', label: 'Gemini優先（標準）', note: 'ふだんはGeminiを使い、使えないときだけ無料AIに切り替えます。' },
  { id: 'free', label: '無料AIだけ', note: 'Cloudflareの無料枠だけで動かします。Geminiは使いません。' },
  { id: 'gemini', label: 'Geminiだけ', note: '無料AIには切り替えません。' },
];

export type AiResult = { ok: true; text: string; model: string } | { ok: false; error: string; blocked?: boolean };

/** 無料プランで使えるモデル。前から順に試す（Neurons は100万トークンあたり。公式の料金表より） */
const FREE_MODELS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/zai-org/glm-4.7-flash'];
const RATES: Record<string, { input: number; output: number }> = {
  '@cf/google/gemma-4-26b-a4b-it': { input: 9_091, output: 27_273 },
  '@cf/zai-org/glm-4.7-flash': { input: 5_500, output: 36_400 },
};
const UNKNOWN_RATE = { input: 60_000, output: 300_000 }; // 料金表にないモデルは高めに見積もる

export const freeAiReady = (env: Env) => !!env.AI || !!env.WORKERS_AI_BASE;
export const aiConfigured = (env: Env) => !!env.GEMINI_API_KEY || freeAiReady(env);
export function freeDailyLimit(env: Env): number {
  const n = Number(env.FREE_AI_DAILY_NEURONS);
  return Number.isFinite(n) && n >= 0 && env.FREE_AI_DAILY_NEURONS !== '' ? n : 9_000;
}

// ---------------------------------------------------------------------------
// 設定と利用量
// ---------------------------------------------------------------------------
let modeCache: { mode: AiMode; at: number } | null = null;

export async function getAiMode(env: Env, fresh = false): Promise<AiMode> {
  if (!fresh && modeCache && Date.now() - modeCache.at < 30_000) return modeCache.mode;
  const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'ai_mode'").first<{ value: string }>();
  const mode = AI_MODES.find((m) => m.id === row?.value)?.id ?? 'auto';
  modeCache = { mode, at: Date.now() };
  return mode;
}

export async function setAiMode(env: Env, mode: AiMode) {
  await env.DB.prepare("INSERT INTO app_settings (key, value) VALUES ('ai_mode', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(mode).run();
  modeCache = null;
}

const today = () => new Date().toISOString().slice(0, 10);

async function record(env: Env, model: string, ok: boolean, neurons = 0) {
  try {
    await env.DB.prepare(
      `INSERT INTO ai_usage (day, model, calls, fails, neurons) VALUES (?, ?, 1, ?, ?)
       ON CONFLICT(day, model) DO UPDATE SET calls = calls + 1, fails = fails + excluded.fails, neurons = neurons + excluded.neurons`,
    )
      .bind(today(), model, ok ? 0 : 1, neurons)
      .run();
  } catch (e) {
    console.warn('[ai] 利用量を記録できませんでした', e);
  }
}

export interface AiUsageRow {
  model: string;
  calls: number;
  fails: number;
  neurons: number;
}

export async function usageToday(env: Env): Promise<AiUsageRow[]> {
  const { results } = await env.DB.prepare('SELECT model, calls, fails, neurons FROM ai_usage WHERE day = ? ORDER BY model').bind(today()).all<AiUsageRow>();
  return results;
}

async function neuronsToday(env: Env): Promise<number> {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(neurons), 0) AS n FROM ai_usage WHERE day = ? AND model LIKE '@cf/%'").bind(today()).first<{ n: number }>();
  return r?.n ?? 0;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
/** Gemini が上限に達したあと、しばらくは無駄な再試行をせず無料AIへ回す */
let geminiPausedUntil = 0;

export async function callAi(env: Env, system: string, user: string, schema: object, maxOutputTokens = 2048): Promise<AiResult> {
  const mode = await getAiMode(env);
  if (mode === 'free') return callFreeAi(env, system, user, schema, maxOutputTokens);
  const canFallBack = mode === 'auto' && freeAiReady(env);

  let g: AiResult;
  if (!env.GEMINI_API_KEY) g = { ok: false, error: 'GEMINI_API_KEY 未設定' };
  else if (canFallBack && Date.now() < geminiPausedUntil) g = { ok: false, error: 'Geminiが上限に達しているため待機中' };
  else g = await callGemini(env, system, user, schema, maxOutputTokens, canFallBack);
  // セーフティフィルターで止められた内容は、別のAIに回さない
  if (g.ok || g.blocked || !canFallBack) return g;

  console.warn(`[ai] Gemini が使えないため無料AIに切り替えます: ${g.error}`);
  const f = await callFreeAi(env, system, user, schema, maxOutputTokens);
  return f.ok ? f : { ok: false, error: `Gemini: ${g.error} / 無料AI: ${f.error}` };
}

/** 管理画面の動作テスト。設定に関係なく、それぞれのAIに短い依頼を1回ずつ送る */
export async function testAi(env: Env): Promise<{ name: string; ok: boolean; detail: string }[]> {
  const system = 'あなたはLPの訴求を整理する担当者です。渡された文章だけを根拠に、指定された項目を日本語で答えます。';
  const user = '【ページ本文】\n初回限定 1,980円（2回目以降 6,480円）。いつでも解約できます。';
  const schema = { type: 'OBJECT', properties: { angle: { type: 'STRING', description: '訴求軸を15文字以内で' }, price: { type: 'STRING', description: '主な価格' } }, required: ['angle', 'price'] };
  const run = async (name: string, ready: boolean, call: () => Promise<AiResult>) => {
    if (!ready) return { name, ok: false, detail: '未設定です' };
    const t0 = Date.now();
    const r = await call();
    if (!r.ok) return { name, ok: false, detail: r.error };
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    try {
      const j = parseAiJson(r.text);
      return { name, ok: true, detail: `${r.model}・${sec}秒　訴求軸「${String(j.angle).slice(0, 40)}」／価格「${String(j.price).slice(0, 60)}」` };
    } catch {
      return { name, ok: false, detail: `${r.model} の返答を読み取れませんでした` };
    }
  };
  return Promise.all([
    run('Gemini', !!env.GEMINI_API_KEY, () => callGemini(env, system, user, schema, 400, true)),
    run('無料AI', freeAiReady(env), () => callFreeAi(env, system, user, schema, 400)),
  ]);
}

/** 応答から JSON を取り出す（前後に説明文やコードブロックが付いていても読む） */
export function parseAiJson(raw: string): any {
  const s = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  return JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s);
}

// ---------------------------------------------------------------------------
// 無料AI（Cloudflare Workers AI）
// ---------------------------------------------------------------------------
/** Gemini 用の書き方（type: 'OBJECT'）を標準の JSON Schema に直す */
function toJsonSchema(s: any): any {
  if (Array.isArray(s)) return s.map(toJsonSchema);
  if (!s || typeof s !== 'object') return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'type' && typeof v === 'string') out.type = v.toLowerCase();
    else if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v as object).map(([n, x]) => [n, toJsonSchema(x)]));
    else if (k === 'items') out.items = toJsonSchema(v);
    else out[k] = v;
  }
  if (out.type === 'object') out.additionalProperties = false;
  return out;
}

async function runModel(env: Env, model: string, input: object): Promise<any> {
  if (env.WORKERS_AI_BASE) {
    // テスト用：接続先を差し替える
    const res = await fetch(`${env.WORKERS_AI_BASE.replace(/\/$/, '')}/workers-ai/${model}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    const j = (await res.json()) as any;
    if (!res.ok) throw new Error(j?.error ?? `HTTP ${res.status}`);
    return j;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('時間切れ（60秒）')), 60_000);
  });
  try {
    return await Promise.race([(env.AI as any).run(model, input), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function callFreeAi(env: Env, system: string, user: string, schema: any, maxOutputTokens: number): Promise<AiResult> {
  if (!freeAiReady(env)) return { ok: false, error: '無料AIが設定されていません' };
  const limit = freeDailyLimit(env);
  if ((await neuronsToday(env)) >= limit) return { ok: false, error: `本日の無料枠を使い切りました（朝9時に戻ります）` };

  const models = (env.FREE_AI_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
  const json = toJsonSchema(schema);
  const messages = [
    { role: 'system', content: `${system}\n\n【出力形式】次の JSON Schema に従う JSON だけを出力する。説明文やコードブロックは付けない。値は日本語で書く（enum は指定どおり）。\n${JSON.stringify(json)}` },
    { role: 'user', content: user },
  ];

  let lastError = '不明なエラー';
  for (const model of models.length ? models : FREE_MODELS) {
    // 1回目は JSON 形式を強制、うまくいかなければ指示文だけで1回やり直す
    for (const strict of [true, false]) {
      let out: any;
      try {
        out = await runModel(env, model, {
          messages,
          max_completion_tokens: maxOutputTokens,
          temperature: 0.3,
          chat_template_kwargs: { enable_thinking: false },
          ...(strict ? { response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: json } } } : {}),
        });
      } catch (e) {
        lastError = (e as Error).message || String(e);
        console.warn(`[free-ai] ${model}: ${lastError}`);
        await record(env, model, false);
        // 3036 = 無料枠の超過。ほかのモデルでも同じ結果になるので止める
        if (/3036|daily free allocation/i.test(lastError)) return { ok: false, error: '本日の無料枠を使い切りました（朝9時に戻ります）' };
        // 混雑・時間切れ・廃止・利用不可は次のモデルへ。それ以外（形式指定が通らない等）は指定なしで再試行
        if (/3040|3007|3008|5028|5035|5007|capacity|timeout|時間切れ/i.test(lastError)) break;
      }
      const choice = out?.choices?.[0];
      const content = choice?.message?.content ?? out?.response;
      const text = typeof content === 'string' ? content : content ? JSON.stringify(content) : '';
      const rate = RATES[model] ?? UNKNOWN_RATE;
      // 利用量が返らない場合は、文字数から多めに見積もる
      const inTok = out?.usage?.prompt_tokens ?? messages[0].content.length + user.length;
      const outTok = out?.usage?.completion_tokens ?? Math.max(text.length, 200);
      const neurons = (inTok * rate.input + outTok * rate.output) / 1_000_000;
      try {
        const j = parseAiJson(text);
        const missing = (json.required ?? []).filter((k: string) => !(k in j));
        if (missing.length) throw new Error(`項目が足りません: ${missing.join(', ')}`);
        await record(env, model, true, neurons);
        return { ok: true, text: JSON.stringify(j), model };
      } catch (e) {
        lastError = choice?.finish_reason === 'length' ? '返答が途中で切れました' : `返答を読み取れませんでした（${(e as Error).message.slice(0, 80)}）`;
        console.warn(`[free-ai] ${model}: ${lastError}`);
        await record(env, model, false, neurons);
      }
    }
  }
  return { ok: false, error: lastError };
}

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------
/** Gemini を JSON 出力モードで呼ぶ。切り替え先があるときは長く待たず、早めに失敗を返す */
async function callGemini(env: Env, system: string, user: string, schema: object, maxOutputTokens: number, quick: boolean): Promise<AiResult> {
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

  const maxAttempts = quick ? 2 : 4; // 切り替え先がないときの待機は 5s → 10s → 20s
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
        await record(env, model, false);
        if (data?.promptFeedback?.blockReason || cand?.finishReason === 'SAFETY') return { ok: false, error: 'セーフティフィルター', blocked: true };
        return { ok: false, error: `空の応答（finishReason: ${cand?.finishReason ?? '不明'}）` };
      }
      await record(env, model, true);
      return { ok: true, text, model };
    }

    const err = (await res.json().catch(() => null)) as any;
    lastError = `コード ${res.status} [${err?.error?.status ?? 'UNKNOWN'}] ${err?.error?.message ?? ''}`.trim();
    if (quick && res.status === 429) {
      geminiPausedUntil = Date.now() + 10 * 60_000;
      break;
    }
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < maxAttempts) {
      const wait = quick ? 2000 : res.status === 429 || res.status === 503 ? 5000 * 2 ** (attempt - 1) : 2000 * attempt;
      console.warn(`[gemini] ${res.status} → ${wait / 1000}s 待機して再試行 (${attempt}/${maxAttempts})`);
      await sleep(wait);
      continue;
    }
    break;
  }
  await record(env, model, false);
  return { ok: false, error: lastError };
}
