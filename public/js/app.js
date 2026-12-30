/* روان‌سنج — رفتارهای سمت مرورگر. هیچ اسکریپت inline نداریم (CSP سخت‌گیرانه است). */
(function () {
  'use strict';

  /* ---------- تأیید برای عملیات حساس ---------- */
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var message = form && form.getAttribute && form.getAttribute('data-confirm');
    if (message && !window.confirm(message)) e.preventDefault();
  });

  /* ---------- چاپ ---------- */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-print]');
    if (btn) window.print();
  });

  /* ---------- نوار پیشرفت: عرض از data-w (در صورت نیاز) ---------- */
  document.querySelectorAll('[data-w]').forEach(function (el) {
    el.style.width = el.getAttribute('data-w') + '%';
  });

  /* ---------- صفحه‌ی آزمون ---------- */
  var form = document.getElementById('answer-form');
  if (!form) return;

  var csrfInput = form.querySelector('input[name="_csrf"]');
  var csrf = csrfInput ? csrfInput.value : '';
  var choices = Array.prototype.slice.call(form.querySelectorAll('button.choice'));
  var sending = false;

  // دکمه‌ها کمی پس از نمایش سؤال فعال می‌شوند تا کلیک تصادفی روی صفحه‌ی قبلی رخ ندهد
  choices.forEach(function (b) { b.disabled = true; });
  setTimeout(function () { choices.forEach(function (b) { b.disabled = false; }); }, 600);

  // نکته: دکمه‌ی غیرفعال از داده‌ی فرم حذف می‌شود؛ پس فقط علامت «در حال ارسال» می‌گذاریم.
  form.addEventListener('submit', function (e) {
    if (sending) { e.preventDefault(); return; }
    sending = true;
    choices.forEach(function (b) { b.classList.add('is-busy'); b.setAttribute('aria-disabled', 'true'); });
  });

  // کلیدهای ۱ تا ۵
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= 5 && !sending) {
      var btn = choices[n - 1];
      if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
    }
  });

  /* ---------- رویدادهای امنیتی (فقط شمارنده؛ تقلب را قطعی نمی‌کند) ---------- */
  function report(type) {
    if (!csrf) return;
    var body = new URLSearchParams();
    body.set('_csrf', csrf);
    body.set('type', type);
    try {
      fetch('/test/event', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRF-Token': csrf },
        body: body.toString(),
      });
    } catch (_) { /* بی‌اثر */ }
  }

  var warned = false;
  function warnOnce() {
    if (warned) return;
    warned = true;
    var box = document.getElementById('integrity-note');
    if (box) box.hidden = false;
    setTimeout(function () { warned = false; }, 4000);
  }

  ['copy', 'cut', 'paste', 'contextmenu', 'dragstart'].forEach(function (name) {
    document.addEventListener(name, function (e) {
      e.preventDefault();
      if (name !== 'dragstart') report(name);
      warnOnce();
    });
  });

  document.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'v', 'u', 's', 'p', 'a'].indexOf(k) !== -1) {
      e.preventDefault();
      var kind = { c: 'copy', x: 'cut', v: 'paste', p: 'print' }[k];
      if (kind) report(kind);
      warnOnce();
    }
    if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && (k === 'i' || k === 'j' || k === 'c'))) {
      e.preventDefault();
      report('devtools');
      warnOnce();
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') report('hidden');
  });

  var focused = document.hasFocus();
  window.addEventListener('blur', function () {
    if (focused) report('blur');
    focused = false;
    warnOnce();
  });
  window.addEventListener('focus', function () { focused = true; });
})();
