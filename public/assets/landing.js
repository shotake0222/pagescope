// LP：負担の計算と、申し込みボタンから用件を選んだ状態でフォームへ
(function () {
  'use strict';
  const calc = document.querySelector('[data-calc]');
  if (calc) {
    const [c, h, r] = ['q-clients', 'q-hours', 'q-rate'].map((id) => document.getElementById(id));
    const update = () => {
      [c, h, r].forEach((i) => {
        const o = calc.querySelector('output[for="' + i.id + '"]');
        o.textContent = Number(i.value).toLocaleString('ja-JP') + o.dataset.unit;
      });
      const hours = c.value * h.value;
      calc.querySelector('[data-out-hours]').textContent = hours.toLocaleString('ja-JP');
      calc.querySelector('[data-out-yen]').textContent = (hours * r.value).toLocaleString('ja-JP');
    };
    calc.addEventListener('input', update);
    update();
  }
  const select = document.getElementById('c-plan');
  document.querySelectorAll('[data-plan]').forEach((a) =>
    a.addEventListener('click', () => {
      const opt = select.querySelector('[data-key="' + a.dataset.plan + '"]');
      if (opt) select.value = opt.value;
    }),
  );
})();
