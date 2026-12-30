(function () {
  'use strict';

  // ۱) جلوگیری از ارسال دوباره فرم (دوبار کلیک)
  document.querySelectorAll('form[data-once]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if (f.dataset.sent === '1') { e.preventDefault(); return; }
      f.dataset.sent = '1';
    });
  });

  // ۲) تأیید قبل از اقدامات حساس
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if (!window.confirm(f.dataset.confirm)) e.preventDefault();
    });
  });

  // ۳) چاپ گزارش
  document.querySelectorAll('[data-print]').forEach(function (b) {
    b.addEventListener('click', function () { window.print(); });
  });

  // ۴) تست اتصال دیتابیس در نصب‌کننده
  var testBtn = document.getElementById('testDb');
  if (testBtn) {
    testBtn.addEventListener('click', function () {
      var form = document.getElementById('installForm');
      var out = document.getElementById('testResult');
      out.textContent = 'در حال تست…';
      out.className = 'small muted';
      var data = new URLSearchParams(new FormData(form));
      fetch('/install/test', { method: 'POST', body: data, credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          out.textContent = j.ok ? 'اتصال موفق ✔ (MySQL ' + j.version + ')' : j.message;
          out.className = 'small ' + (j.ok ? 'ok-text' : 'bad-text');
        })
        .catch(function () { out.textContent = 'خطا در ارتباط با سرور.'; out.className = 'small bad-text'; });
    });
  }

  // ۵) حالت آزمون: شمارش خروج از تب، بستن کپی/راست‌کلیک و میانبرهای رایج
  if (document.body.getAttribute('data-test') === '1') {
    var key = 'psy-tabs-' + location.pathname;
    var tabs = parseInt(sessionStorage.getItem(key) || '0', 10);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        tabs += 1;
        sessionStorage.setItem(key, String(tabs));
      }
    });
    ['copy', 'cut', 'paste', 'contextmenu', 'dragstart'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); });
    });
    document.addEventListener('keydown', function (e) {
      var k = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'v', 'u', 's', 'p', 'a'].indexOf(k) !== -1) e.preventDefault();
      if (e.key === 'F12') e.preventDefault();
    });
    var q = document.getElementById('question');
    if (q) q.classList.add('test-mode');
    var answer = document.getElementById('answerForm');
    var field = document.getElementById('tabsField');
    if (answer && field) {
      answer.addEventListener('submit', function () { field.value = String(tabs); });
    }
    // بازگشت با دکمه Back به صفحه قبلی کش‌شده: صفحه تازه بارگذاری شود
    window.addEventListener('pageshow', function (e) { if (e.persisted) window.location.reload(); });
  }
})();
