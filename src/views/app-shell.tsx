import type { Child, FC } from 'hono/jsx';
import { formatJst, nowSec } from '../lib/util';
import { Icon, Layout, LogoMark, Wordmark } from './layout';

type Active = 'dashboard' | 'clients' | 'risks' | 'reports' | 'settings' | 'target';

const NAV: { key: Active; href: string; label: string; short: string; icon: 'list' | 'doc' | 'cog' | 'link' | 'shield' }[] = [
  { key: 'dashboard', href: '/dashboard', label: 'ダッシュボード', short: 'ホーム', icon: 'list' },
  { key: 'clients', href: '/clients', label: 'クライアント', short: '案件', icon: 'link' },
  { key: 'risks', href: '/risks', label: '表示チェック', short: '表示', icon: 'shield' },
  { key: 'reports', href: '/reports', label: '週次レポート', short: '週次', icon: 'doc' },
  { key: 'settings', href: '/settings', label: '設定', short: '設定', icon: 'cog' },
];

/** ログイン後画面の共通ヘッダー */
export const AppShell: FC<{ title: string; email: string; active: Active; actions?: Child; contractUntil?: number | null; children?: Child }> = (p) => {
  const now = nowSec();
  const daysLeft = p.contractUntil ? Math.ceil((p.contractUntil - now) / 86400) : null;
  return (
    <Layout title={`${p.title} - PageScope`} noindex bodyClass="bg-slate-950 text-slate-100 min-h-screen antialiased selection:bg-emerald-500/30 overflow-x-hidden">
      <nav class="border-b border-slate-800 bg-slate-950/80 backdrop-blur-md sticky top-0 z-50 px-4 py-3 sm:px-6 shadow-xl shadow-slate-900/50">
        <div class="max-w-7xl mx-auto flex justify-between items-center h-12 gap-3">
          <div class="flex items-center gap-4 lg:gap-8 min-w-0">
            <a href="/dashboard" class="flex items-center gap-3 shrink-0">
              <span class="hidden sm:block"><LogoMark /></span>
              <Wordmark class="text-lg hidden xl:inline" />
            </a>
            <div class="flex items-center gap-1">
              {NAV.map((n) => {
                const on = p.active === n.key || (n.key === 'dashboard' && p.active === 'target');
                return (
                  <a
                    href={n.href}
                    class={`flex flex-col lg:flex-row items-center gap-0.5 lg:gap-1.5 px-2.5 lg:px-3 py-1.5 lg:py-2 rounded-lg text-xs font-bold transition ${on ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-900'}`}
                    title={n.label}
                    aria-label={n.label}
                    aria-current={on ? 'page' : undefined}
                  >
                    <Icon name={n.icon} class="w-4 h-4" />
                    <span class="hidden lg:inline whitespace-nowrap">{n.label}</span>
                    <span class="lg:hidden text-[10px] leading-none whitespace-nowrap">{n.short}</span>
                  </a>
                );
              })}
            </div>
          </div>
          <div class="flex items-center gap-2 sm:gap-4">
            {p.actions}
            <div class="flex items-center gap-1 sm:gap-3 pl-2 sm:pl-4 border-l border-slate-800">
              <div class="hidden 2xl:flex flex-col text-right">
                <span class="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Logged in as</span>
                <span class="text-xs font-semibold text-slate-300">{p.email}</span>
              </div>
              <form method="post" action="/logout">
                <button type="submit" class="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition" title="ログアウト">
                  <Icon name="logout" class="w-5 h-5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </nav>
      {daysLeft !== null && daysLeft <= 14 && (
        <div class={`px-4 py-2 text-center text-xs font-bold ${daysLeft < 0 ? 'bg-red-500/15 text-red-300' : 'bg-amber-500/10 text-amber-300'}`}>
          {daysLeft < 0
            ? `ご契約期間（${formatJst(p.contractUntil).slice(0, 10)}まで）が終了しています。継続のお手続きは`
            : `ご契約期間は ${formatJst(p.contractUntil).slice(0, 10)} までです（残り${daysLeft}日）。更新のお手続きは`}
          <a href="/#contact" class="underline ml-1">お問い合わせフォーム</a>からご連絡ください。
        </div>
      )}
      {p.children}
    </Layout>
  );
};
