import type { FC } from 'hono/jsx';
import type { MemberRow, UserRow } from '../env';
import { MAX_EXTRA_RECIPIENTS } from '../lib/notify';
import { describeInterval, MAX_MEMBERS, PAGES_PER_DOMAIN, type Plan } from '../lib/plans';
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
  profile_ok: { kind: 'success', title: '提出物の表示設定を保存しました。' },
  logo_size: { kind: 'error', title: 'ロゴ画像は500KB以下にしてください。' },
  logo_type: { kind: 'error', title: 'ロゴ画像は PNG・JPEG・WebP のいずれかにしてください。' },
  member_invalid: { kind: 'error', title: 'メンバーのメールアドレスを正しく入力してください。' },
  member_exists: { kind: 'error', title: 'このメールアドレスはすでに使われています。' },
  member_limit: { kind: 'error', title: `メンバーは${MAX_MEMBERS}人まで追加できます。` },
  member_deleted: { kind: 'info', title: 'メンバーを削除しました。以後ログインできません。' },
  owner_only: { kind: 'error', title: 'この操作は契約者本人だけが行えます。' },
};

const input =
  'w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-xs text-slate-100 transition';
const label = 'block text-xs font-bold text-slate-300 mb-1.5';

export const SettingsPage: FC<{ user: UserRow; member: MemberRow | null; members: MemberRow[]; plan: Plan; mailEnabled: boolean; flash?: string; issued?: { email: string; password: string } }> = (p) => {
  const flash = p.flash ? FLASH[p.flash] : undefined;
  const u = p.user;
  return (
    <AppShell title="設定" email={(p.member ?? u).email} active="settings" contractUntil={u.contract_until}>
      <main class="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <h1 class="text-2xl font-bold text-white">設定</h1>
        {flash && <Alert kind={flash.kind} title={flash.title} />}
        {p.issued && (
          <div class="bg-emerald-500/10 border border-emerald-500/40 rounded-2xl p-5" role="status">
            <p class="text-sm font-bold text-emerald-300">メンバーのログイン情報を発行しました</p>
            <p class="text-xs text-slate-300 mt-1 leading-relaxed">この画面を閉じると、パスワードは再表示できません。コピーして本人に伝えてください。</p>
            <dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt class="text-slate-400">メール</dt>
              <dd class="font-mono text-white break-all">{p.issued.email}</dd>
              <dt class="text-slate-400">パスワード</dt>
              <dd class="font-mono text-white select-all" data-issued>{p.issued.password}</dd>
            </dl>
          </div>
        )}

        <section class="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl">
          <h2 class="text-sm font-bold text-white mb-4">ご契約内容</h2>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <Spec k="プラン" v={p.plan.label} />
            <Spec k="監視上限" v={`${p.plan.maxDomains}ドメイン`} />
            <Spec k="月額（税別）" v={p.plan.price} />
            <Spec k="契約期限" v={u.contract_until ? formatJst(u.contract_until).slice(0, 10) : '—'} />
          </div>
          <p class="text-[11px] text-slate-500 mt-4">
            1ドメインにつき{PAGES_PER_DOMAIN}ページまで登録できます。自動チェックは全プラン共通で{describeInterval()}です。プランの変更・契約更新のご相談は{' '}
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

        <section id="brand" class="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl">
          <h2 class="text-sm font-bold text-white">提出物に載せる会社情報</h2>
          <p class="text-xs text-slate-400 mt-1 mb-4 leading-relaxed">クライアントに出すレポートと共有ページに表示されます。提出用レポートに PageScope の名前は出ません。</p>
          <form method="post" action="/settings/profile" enctype="multipart/form-data" class="space-y-4 max-w-md">
            <div>
              <label class={label} for="company">会社名・屋号</label>
              <input id="company" name="company_name" value={u.company_name} maxlength={100} class={input} />
            </div>
            <div>
              <label class={label} for="logo">ロゴ画像（PNG・JPEG・WebP、500KBまで）</label>
              {u.logo_key && (
                <div class="flex items-center gap-4 mb-2">
                  <img src={`/brand/${u.logo_key}`} alt="登録中のロゴ" class="bg-white rounded-lg p-2 max-h-14 max-w-[180px] object-contain" />
                  <label class="text-xs text-slate-300 flex items-center gap-1.5">
                    <input type="checkbox" name="remove_logo" value="1" class="accent-emerald-500" />
                    ロゴを外す
                  </label>
                </div>
              )}
              <input id="logo" type="file" name="logo" accept="image/png,image/jpeg,image/webp" class="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-700 file:text-slate-100 file:font-bold" />
            </div>
            <div>
              <label class={label} for="color">レポート上部の色</label>
              <input id="color" type="color" name="brand_color" value={u.brand_color} class="h-10 w-20 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer" />
            </div>
            <button type="submit" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2 px-4 rounded-xl text-xs transition">保存する</button>
          </form>
        </section>

        {!p.member && (
          <section id="members" class="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl">
            <h2 class="text-sm font-bold text-white">メンバー（{p.members.length}/{MAX_MEMBERS}人）</h2>
            <p class="text-xs text-slate-400 mt-1 mb-4 leading-relaxed">同じ契約を、1人ずつ別のログインで使えます。表示チェックの記録には、対応した人の名前が残ります。</p>
            {p.members.length > 0 && (
              <ul class="divide-y divide-slate-800 mb-5">
                {p.members.map((m) => (
                  <li class="py-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="text-sm font-bold text-slate-100">{m.name || '（名前なし）'}</p>
                      <p class="text-xs text-slate-400 font-mono break-all">{m.email}</p>
                      <p class="text-[11px] text-slate-400">最終ログイン {m.last_login_at ? formatJst(m.last_login_at) : 'なし'}</p>
                    </div>
                    <div class="flex gap-4 text-xs">
                      <form method="post" action={`/settings/members/${m.id}/reset`} data-confirm="新しいパスワードを発行しますか？ いまのパスワードは使えなくなります。">
                        <button type="submit" class="text-slate-300 hover:text-white underline underline-offset-2">パスワード再発行</button>
                      </form>
                      <form method="post" action={`/settings/members/${m.id}/delete`} data-confirm="このメンバーを削除しますか？">
                        <button type="submit" class="text-red-400 hover:text-red-300 underline underline-offset-2">削除</button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <form method="post" action="/settings/members" class="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
              <div>
                <label class={label} for="m-name">名前</label>
                <input id="m-name" name="name" maxlength={60} required class={input} />
              </div>
              <div>
                <label class={label} for="m-email">メールアドレス</label>
                <input id="m-email" type="email" name="email" required class={input} />
              </div>
              <button type="submit" class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-2.5 px-4 rounded-xl text-xs border border-slate-700 transition">追加する</button>
            </form>
          </section>
        )}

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
      <script src="/assets/confirm.js" defer></script>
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
