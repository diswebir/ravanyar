/**
 * exam.js — منطق سمت کلاینت آزمون
 *  - دریافت سوال بعدی از موتور، ارسال پاسخ با زمان سنجی
 *  - ضدتقلب سطح پایه: کپی/چسباندن/راست‌کلیک/میان‌برهای توسعه‌دهنده، خروج از تب
 *    (رویدادهای تکراری یک تغییر تب حذف می‌شوند)
 *  - بازیابی خطا: 409 → بازخوانی سوال؛ خطای شبکه → تلاش مجدد با تأخیر
 */
(function () {
  'use strict';

  var CFG = window.__EXAM__ || {};
  var token = CFG.token;
  var flagLimit = CFG.flagLimit || 5;

  var state = { item: null, startedAt: 0, busy: false, finished: false, flagsSent: 0, suppressBlurUntil: 0 };

  var el = {
    text: document.getElementById('questionText'),
    opts: document.getElementById('scaleOpts'),
    fill: document.getElementById('progressFill'),
    pct: document.getElementById('progressPct'),
    done: document.getElementById('pDone'),
    warn: document.getElementById('warnBox'),
    card: document.getElementById('questionCard'),
    shell: document.getElementById('examShell'),
  };

  function api(path, method, body) {
    return fetch('/exam/' + token + path, {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return { error: 'پاسخ نامعتبر از سرور' }; })
        .then(function (j) { j.__status = r.status; return j; });
    });
  }

  function notify(msg, kind) {
    if (!el.warn) return;
    el.warn.className = 'exam-warn ' + (kind === 'info' ? 'info' : '');
    el.warn.textContent = msg;
    el.warn.style.display = '';
    clearTimeout(notify._t);
    notify._t = setTimeout(function () { el.warn.style.display = 'none'; }, 5000);
  }

  /* ===================== ضدتقلب ===================== */

  function sendEvent(type, meta) {
    if (finishedOrBlocked()) return;
    if (state.flagsSent >= flagLimit + 3) return; // سقف ارسال، سرور خودش شمارش را نگه می‌دارد
    state.flagsSent += 1;
    api('/event', 'POST', { type: type, meta: meta || {} }).then(function (j) {
      if (j && typeof j.flags === 'number' && j.flags >= flagLimit) {
        notify('⚠️ تعداد خروج‌ها و رویدادهای ثبت‌شده زیاد است. لطفاً در طول آزمون صفحه را ترک نکنید.');
      }
    }).catch(function () { /* شبکه: رویداد از دست می‌رود؛ آزمون مختل نمی‌شود */ });
  }

  function finishedOrBlocked() { return state.finished; }

  // تغییر تب/پنجره — visibilitychange و blur برای یک رویداد دو بار فعال می‌شوند؛ یکی را ثبت می‌کنیم
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      state.suppressBlurUntil = Date.now() + 1200;
      sendEvent('tab_switch', { at: Date.now() });
    }
  });
  window.addEventListener('blur', function () {
    if (Date.now() < state.suppressBlurUntil) return;
    sendEvent('blur', { at: Date.now() });
  });

  ['copy', 'cut'].forEach(function (evt) {
    document.addEventListener(evt, function (e) { e.preventDefault(); sendEvent('copy', { evt: evt }); });
  });
  document.addEventListener('paste', function (e) { e.preventDefault(); sendEvent('paste', {}); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); sendEvent('right_click', {}); });
  document.addEventListener('dragstart', function (e) { e.preventDefault(); });

  document.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    var ctrl = e.ctrlKey || e.metaKey;
    var devtools = k === 'f12' || (ctrl && e.shiftKey && (k === 'i' || k === 'j' || k === 'c'));
    if (devtools) { e.preventDefault(); sendEvent('devtools', { key: k }); return; }
    if (ctrl && ['c', 'v', 'x', 'u', 's', 'p'].indexOf(k) !== -1) {
      e.preventDefault();
      sendEvent(k === 'v' ? 'paste' : (k === 'c' || k === 'x') ? 'copy' : 'devtools', { key: k });
    }
  });

  /* ===================== جریان سوالات ===================== */

  function renderQuestion(q) {
    state.item = q.item_id;
    state.startedAt = Date.now();
    el.text.textContent = q.text;
    el.opts.innerHTML = '';
    (q.scale || []).forEach(function (opt) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scale-opt';
      btn.setAttribute('data-value', String(opt.value));
      btn.innerHTML = '<span class="dot"></span><span class="lbl"></span>';
      btn.querySelector('.lbl').textContent = opt.label;
      btn.addEventListener('click', function () { answer(opt.value, btn); });
      el.opts.appendChild(btn);
    });
    el.card.classList.remove('fade-in');
    void el.card.offsetWidth; // ری‌استارت انیمیشن
    el.card.classList.add('fade-in');
    setBusy(false);
  }

  function setBusy(b) {
    state.busy = b;
    Array.prototype.forEach.call(el.opts.children, function (c) { c.disabled = b; });
  }

  function updateProgress(p) {
    if (!p) return;
    var pct = Math.max(0, Math.min(100, p.percent || 0));
    el.fill.style.width = pct + '%';
    if (el.pct) el.pct.textContent = pct + '%';
    if (el.done) el.done.textContent = p.answered || 0;
  }

  function answer(value, btn) {
    if (state.busy || state.finished || state.item === null) return;
    setBusy(true);
    Array.prototype.forEach.call(el.opts.children, function (c) { c.classList.remove('selected'); });
    btn.classList.add('selected');
    var elapsed = Date.now() - state.startedAt;

    api('/answer', 'POST', { item_id: state.item, value: value, elapsed_ms: elapsed }).then(function (j) {
      if (j.__status === 409) { // سوال قبلاً ثبت شده یا ترتیب تغییر کرده → وضعیت تازه
        notify('ℹ️ ' + (j.error || 'وضعیت آزمون به‌روز شد.'), 'info');
        return loadNext();
      }
      if (j.error) {
        notify('⚠️ ' + j.error);
        setBusy(false);
        btn.classList.remove('selected');
        return;
      }
      if (j.flagged) notify('ℹ️ زمان این پاسخ غیرمعمول ثبت شد. لطفاً با دقت و آرامش پاسخ دهید.', 'info');
      return loadNext();
    }).catch(function () {
      notify('⚠️ ارتباط با سرور برقرار نشد. دوباره تلاش می‌شود…');
      setTimeout(function () { setBusy(false); btn.classList.remove('selected'); }, 1500);
    });
  }

  function loadNext() {
    return api('/question', 'GET').then(function (j) {
      if (j.finished) return doFinish(j);
      if (j.__status && j.__status !== 200) {
        notify('⚠️ ' + (j.error || 'خطا در دریافت سوال.'));
        return;
      }
      updateProgress(j.progress);
      renderQuestion(j.question);
    }).catch(function () {
      notify('⚠️ خطا در دریافت سوال بعدی؛ تلاش مجدد…');
      setTimeout(loadNext, 2500);
    });
  }

  function doFinish(j) {
    if (state.finished) return;
    state.finished = true;
    api('/finish', 'POST', {}).catch(function () {});
    if (el.shell) {
      el.shell.innerHTML =
        '<div class="question-card done">' +
        '<div class="done-icon">✓</div>' +
        '<h2>آزمون با موفقیت تکمیل شد</h2>' +
        '<p class="muted">پاسخ‌های شما ثبت شد. نتیجه توسط مرکز بررسی و تفسیر می‌شود.</p>' +
        '<p class="muted small">می‌توانید این صفحه را ببندید. از همکاری شما سپاسگزاریم.</p>' +
        '</div>';
    }
    if (j && j.progress) updateProgress(j.progress);
  }

  loadNext();
})();
