/* NEOSAAS — رفتارهای سراسری کوچک (تأیید حذف/لغو، جلوگیری از ارسال دوباره) */
(function () {
  'use strict';
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.hasAttribute('data-confirm') && !window.confirm(f.getAttribute('data-confirm'))) {
      e.preventDefault();
      return;
    }
    var btn = f.querySelector('button[type="submit"][data-busy]');
    if (btn) {
      btn.disabled = true;
      btn.setAttribute('data-label', btn.textContent);
      btn.textContent = 'لطفاً صبر کنید…';
    }
  });
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var v = b.getAttribute('data-copy');
      if (navigator.clipboard) navigator.clipboard.writeText(v).then(function () { b.textContent = 'کپی شد ✓'; });
    });
  });
})();
