import type { FC } from 'hono/jsx';
import type { UserRow } from '../env';
import { MAX_EXTRA_RECIPIENTS } from '../lib/notify';
import { describeInterval, type Plan } from '../lib/plans';
import { formatJst } from '../lib/util';
import { AppShell } from './app-shell';
import { Alert, Icon } from './layout';

const FLASH: Record<string, { kind: 'success' | 'error' | 'info'; title: string }> = {
  password_ok: { kind: 'success', title: 'パスワードを変更しました。他の端末ではログアウトされます。' },
  password_wrong: { kind: 'error', title: '現在のパスワードが正しくありません。' },
  password_short: { kind: 'error', title: '新しいパスワードは8文字以上で入力してください。' },
  password_mismatch: { kind: 'error', title: '新しいパスワード（確認）が一致しません。' },
  notify_ok: { kind: 'success', title: '通知設定を保存しました。' },
  notify_invalid: { kind: 'error', title: '追加の通知先に正しくないメールアドレスが含まれています。' },
  test_ok: { kind: 'success', title: 'テストメールを送信しました。受信箱（迷惑メールフォルダも）をご確認ください。' },
  test_ng: { kind: 'error', title: 'テストメールの送信に失敗しました。時間をおいて再度お試しください。' },
  mail_disabled: { kind: 'info', title: 'メール通知は運営側の設定完了後にご利用いただけます。' },
  profile_ok: { kind: 'success', title: 'アカウント情報を保存しました。' },
};

const input =
  'w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-xs text-slate-100 transition';
const label = 'block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5';

export const SettingsPage: FC<{ user: UserRow; plan: Plan; mailEnabled: boolean; flash?: string }> = (p) => {
  const flash = p.flash ? FLASH[p.flash] : undefined;
  const u = p.user;
  return (
    <AppShell title="アカウント設定" email={u.email} active="settings" contractUntil={u.contract_until}>
      <main class="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <h1 class="text-2xl font-bold text-white">アカウント設定</h1>
        {flash && <Alert kind={flash.kind} title={flash.title} />}

        <section class="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl">
          <h2 class="text-sm font-bold text-white mb-4">ご契約内容</h2>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <Spec k="プラン" v={p.plan.label} />
            <Spec k="監視上限" v={`${p.plan.maxTargets}件`} />
            <Spec k="月額（税別）" v={p.plan.price} />
            <Spec k="契約期限" v={u.contract_until ? formatJst(u.contract_until).slice(0, 10) : '—'} />
          </div>
          <p class="text-[11px] text-slate-500 mt-4">
            自動パトロールは全プラン共通で{describeInterval()}です。プランの変更・契約更新のご相談は{' '}
            <a href="/#contact" class="text-emerald-400 hover:underline">お問い合わせフォーム</a> からご連絡ください。
          </p>
        </section>

        <section class="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl">
          <h2 class="text-sm font-bold text-white mb-1 flex items-center gap-2">
            <Icon name="bell" class="w-4 h-4 text-emerald-400" />
            メール通知
          </h2>
          {!p.mailEnabled && (
            <p class="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 mt-3">
              メール通知は運営側の設定完了後にご利用いただけます。設定は先に保存しておけます。
            </p>
          )}
          <form method="post" action="/settings/notifications" class="space-y-4 mt-4">
            <fieldset>
              <legend class={label}>変更を検知したとき</legend>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Radio name="notify_mode" value="important" checked={u.notify_mode !== 'all' && u.notify_mode !== 'off'} title="重要な変更のみ" desc="重要度「中」以上・価格変化・キーワード検知" />
                <Radio name="notify_mode" value="all" checked={u.notify_mode === 'all'} title="すべての変更" desc="軽微な修正も含めて毎回通知" />
                <Radio name="notify_mode" value="off" checked={u.notify_mode === 'off'} title="通知しない" desc="ダッシュボードで確認する" />
              </div>
            </fieldset>
            <div>
              <label class={label} for="emails">追加の通知先（任意・最大{MAX_EXTRA_RECIPIENTS}件）</label>
              <input id="emails" name="notify_emails" value={u.notify_emails} placeholder="team@example.com, boss@example.com" class={input} />
              <p class="text-[10px] text-slate-500 mt-1">ログイン用アドレス（{u.email}）には常に送信されます。カンマ区切りで入力してください。</p>
            </div>
            <label class="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
              <input type="checkbox" name="weekly_email" value="1" checked={!!u.weekly_email} class="mt-0.5 accent-emerald-500" />
              <span>
                週次AIレポートをメールで受け取る（毎週月曜 9:00）
              </span>
            </label>
            <div class="flex flex-wrap gap-2">
              <button type="submit" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2 px-4 rounded-xl text-xs transition">保存する</button>
            </div>
          </form>
          {p.mailEnabled && (
            <form method="post" action="/settings/notifications/test" class="mt-3">
              <button type="submit" class="text-xs text-slate-400 hover:text-emerald-300 underline">テストメールを送信する</button>
            </form>
          )}
        </section>

        <section class="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl">
          <h2 class="text-sm font-bold text-white mb-4">アカウント情報</h2>
          <form method="post" action="/settings/profile" class="space-y-3 max-w-sm">
            <div>
              <p class={label}>ログインID（メールアドレス）</p>
              <p class="text-sm text-slate-200 font-mono">{u.email}</p>
            </div>
            <div>
              <label class={label} for="company">会社名・屋号（任意）</label>
              <input id="company" name="company_name" value={u.company_name} maxlength={100} class={input} />
            </div>
            <button type="submit" class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-2 px-4 rounded-xl text-xs border border-slate-700 transition">保存する</button>
          </form>
        </section>

        <section class="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl">
          <h2 class="text-sm font-bold text-white mb-4 flex items-center gap-2">
            <Icon name="shield" class="w-4 h-4 text-emerald-400" />
            パスワード変更
          </h2>
          <form method="post" action="/settings/password" class="space-y-3 max-w-sm">
            <div>
              <label class={label} for="cur">現在のパスワード</label>
              <input id="cur" type="password" name="current" required autocomplete="current-password" class={input} />
            </div>
            <div>
              <label class={label} for="new">新しいパスワード（8文字以上）</label>
              <input id="new" type="password" name="password" required minlength={8} autocomplete="new-password" class={input} />
            </div>
            <div>
              <label class={label} for="new2">新しいパスワード（確認）</label>
              <input id="new2" type="password" name="password2" required minlength={8} autocomplete="new-password" class={input} />
            </div>
            <button type="submit" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2 px-4 rounded-xl text-xs transition">変更する</button>
          </form>
        </section>
      </main>
    </AppShell>
  );
};

const Spec: FC<{ k: string; v: string }> = ({ k, v }) => (
  <div class="bg-slate-950 border border-slate-800 rounded-xl p-3">
    <p class="text-[10px] text-slate-500 font-bold">{k}</p>
    <p class="text-sm font-bold text-slate-100 mt-1">{v}</p>
  </div>
);

const Radio: FC<{ name: string; value: string; checked: boolean; title: string; desc: string }> = (p) => (
  <label class="relative flex flex-col gap-0.5 bg-slate-950 border border-slate-800 rounded-xl p-3 cursor-pointer has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-500/5 transition">
    <input type="radio" name={p.name} value={p.value} checked={p.checked} class="sr-only" />
    <span class="text-xs font-bold text-slate-100">{p.title}</span>
    <span class="text-[10px] text-slate-500 leading-relaxed">{p.desc}</span>
  </label>
);
