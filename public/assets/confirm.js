// data-confirm 属性付きフォームの送信前確認
document.querySelectorAll('form[data-confirm]').forEach(function (f) {
  f.addEventListener('submit', function (e) {
    if (!confirm(f.getAttribute('data-confirm'))) e.preventDefault();
  });
});
// 選択を変えたら絞り込みを実行
document.querySelectorAll('[data-autosubmit]').forEach(function (el) {
  el.addEventListener('change', function () {
    if (el.form) el.form.submit();
  });
});
