import type { Env, UserRow } from '../env';
import { isValidEmail } from './util';

export const MAX_EXTRA_RECIPIENTS = 5;

export function mailEnabled(env: Env): boolean {
  return !!env.RESEND_API_KEY;
}

/** Resend API でメール送信（RESEND_API_KEY 未設定なら false） */
export async function sendMail(env: Env, to: string | string[], subject: string, text: string, html?: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;
  const base = (env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: Array.isArray(to) ? to : [to], subject, text, ...(html ? { html } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn(`[mail] Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.ok;
  } catch (e) {
    console.warn(`[mail] 送信失敗: ${(e as Error).message}`);
    return false;
  }
}

/** 追加の通知先（カンマ・改行区切り）を検証して返す */
export function parseRecipients(input: string | null | undefined): { ok: string[]; invalid: string[] } {
  const ok: string[] = [];
  const invalid: string[] = [];
  for (const raw of (input ?? '').split(/[\s,、;]+/)) {
    const v = raw.trim().toLowerCase();
    if (!v) continue;
    if (!isValidEmail(v)) invalid.push(v);
    else if (!ok.includes(v)) ok.push(v);
  }
  return { ok: ok.slice(0, MAX_EXTRA_RECIPIENTS), invalid };
}

export function recipientsOf(user: Pick<UserRow, 'email' | 'notify_emails'>): string[] {
  const list = [user.email.toLowerCase(), ...parseRecipients(user.notify_emails).ok];
  return [...new Set(list)];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** シンプルな HTML メール（多くのメールソフトで崩れないよう table + インライン CSS） */
export function mailHtml(opts: { title: string; lead?: string; rows?: [string, string][]; body?: string; ctaLabel?: string; ctaUrl?: string; footer: string }): string {
  const rows = (opts.rows ?? [])
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#64748b;font-size:12px;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0f172a;font-size:13px">${esc(v)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="ja"><body style="margin:0;background:#f1f5f9;font-family:-apple-system,'Hiragino Sans','Noto Sans JP',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:#020617;padding:16px 24px;color:#fff;font-weight:800;font-size:18px">Page<span style="color:#34d399">Scope</span></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 8px;font-size:18px;color:#0f172a">${esc(opts.title)}</h1>
${opts.lead ? `<p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.7">${esc(opts.lead)}</p>` : ''}
${rows ? `<table cellpadding="0" cellspacing="0" style="margin:0 0 16px">${rows}</table>` : ''}
${opts.body ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 16px;color:#1e293b;font-size:13px;line-height:1.8;white-space:pre-wrap">${esc(opts.body)}</div>` : ''}
${opts.ctaUrl ? `<p style="margin:24px 0 0"><a href="${esc(opts.ctaUrl)}" style="display:inline-block;background:#10b981;color:#020617;font-weight:700;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:14px">${esc(opts.ctaLabel ?? '詳細を見る')}</a></p>` : ''}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:11px;line-height:1.6">${esc(opts.footer)}</td></tr>
</table></td></tr></table></body></html>`;
}
