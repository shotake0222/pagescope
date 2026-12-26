// 提出用レポート：印刷・URLコピー・削除確認
(function () {
  'use strict';
  document.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));
  document.querySelectorAll('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      const text = b.getAttribute('data-copy');
      try {
        await navigator.clipboard.writeText(text);
        const label = b.textContent;
        b.textContent = 'コピーしました';
        setTimeout(() => (b.textContent = label), 2000);
      } catch {
        prompt('URLをコピーしてください', text);
      }
    }),
  );
  document.querySelectorAll('form[data-confirm]').forEach((f) =>
    f.addEventListener('submit', (e) => {
      if (!confirm(f.getAttribute('data-confirm'))) e.preventDefault();
    }),
  );
})();
