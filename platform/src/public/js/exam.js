/**
 * exam.js — منطق سمت کلاینت آزمون (ضدتقلب + جریان سوالات)
 */
(function () {
  'use strict';

  var CFG = window.__EXAM__ || {};
  var token = CFG.token;
  var questionStart = 0;
  var currentItemId = null;
  var finished = false;
  var flagsSent = 0;

  var elText = document.getElementById('questionText');
  var elOpts = document.getElementById('scaleOpts');
  var elFill = document.getElementById('progressFill');
  var elDone = document.getElementById('pDone');
  var elWarn = document.getElementById('warnBox');
  var elFinish = document.getElementById('finishBtn');

  function api(path, method, body) {
    return fetch('/exam/' + token + path, {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) { return r.json(); });
  }

  /* ===== ضدتقلب ===== */

  function sendEvent(type, meta) {
    if (flagsSent >= CFG.flagLimit) return;
    flagsSent++;
    api('/event', 'POST', { type: type, meta: meta || {} }).then(function (j) {
      if (j && typeof j.flags === 'number' && j.flags >= (CFG.flagLimit || 5)) {
        showWarn('⚠️ تعداد هشدارهای شما زیاد شده است. لطفاً شرایط آزمون را رعایت کنید. ادامه روند آزمون ثبت می‌شود.');
      }
    }).catch(function () {});
  }

  function showWarn(msg) {
    if (!elWarn) return;
    elWarn.style.display = '';
    elWarn.textContent = msg;
    setTimeout(function () { elWarn.style.display = 'none'; }, 6000);
  }

  // تغییر تب / مخفی شدن صفحه
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && !finished) sendEvent('tab_switch', { t: Date.now() });
  });
  window.addEventListener('blur', function () {
    if (!finished) sendEvent('blur', { t: Date.now() });
  });

  // کپی/پیست/کلیک راست
  document.addEventListener('copy', function (e) {
    if (!finished) { e.preventDefault(); sendEvent('copy', {}); }
  });
  document.addEventListener('paste', function (e) {
    if (!finished) { e.preventDefault(); sendEvent('paste', {}); }
  });
  document.addEventListener('contextmenu', function (e) {
    if (!finished) { e.preventDefault(); sendEvent('right_click', {}); }
  });

  // میان‌برهای کپی/DevTools
  document.addEventListener('keydown', function (e) {
    if (!finished && (e.ctrlKey || e.metaKey)) {
      var k = (e.key || '').toLowerCase();
      if (k === 'c' || k === 'v' || k === 'x' || k === 'u' || k === 's' || k === 'p' || k === 'f12') {
        e.preventDefault();
        sendEvent('devtools', { key: k });
      }
    }
  });

  /* ===== جریان سوالات ===== */

  function renderQuestion(q) {
    currentItemId = q.item_id;
    questionStart = Date.now();
    elText.textContent = q.text;
    elOpts.innerHTML = '';
    (q.options || []).forEach(function (opt, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scale-opt';
      btn.innerHTML = '<span class="dot"></span><span>' + opt + '</span>';
      btn.addEventListener('click', function () { answer(i, btn); });
      elOpts.appendChild(btn);
    });
  }

  function answer(value, btn) {
    if (btn.classList.contains('selected')) return;
    var elapsed = Date.now() - questionStart;
    // انتخاب بصری فوری
    Array.prototype.forEach.call(elOpts.children, function (c) { c.classList.remove('selected'); });
    btn.classList.add('selected');

    api('/answer', 'POST', { item_id: currentItemId, value: value, elapsed_ms: elapsed })
      .then(function (j) {
        if (j.error) {
          showWarn('⚠️ ' + j.error);
          // پاسخ قبلاً ثبت شده (مثلاً پاسخ قبلی رسیده بود) → سوال بعدی
          if (j.error.indexOf('قبلاً') !== -1) { loadNext(); return; }
          // خطای زمانی/شبکه: امکان پاسخ مجدد بده (رویداد تقلب در سرور ثبت شد)
          setTimeout(function () {
            btn.classList.remove('selected');
            questionStart = Date.now();
          }, 1200);
          return;
        }
        loadNext();
      })
      .catch(function () {
        showWarn('⚠️ خطا در ارسال پاسخ. اتصال اینترنت را بررسی کنید.');
        btn.classList.remove('selected');
      });
  }

  function loadNext() {
    api('/question', 'GET').then(function (j) {
      if (j.error) {
        showWarn('⚠️ ' + j.error);
        if (j.finished) doFinish();
        return;
      }
      if (j.finished) { doFinish(); return; }
      if (j.progress) {
        elDone.textContent = j.progress.answered;
        var pct = j.progress.total ? Math.round((j.progress.answered / j.progress.total) * 100) : 0;
        elFill.style.width = pct + '%';
      }
      renderQuestion(j.question);
    }).catch(function () {
      showWarn('⚠️ خطا در دریافت سوال بعدی. دوباره تلاش می‌شود...');
      setTimeout(loadNext, 3000);
    });
  }

  function doFinish() {
    if (finished) return;
    finished = true;
    api('/finish', 'POST', {}).catch(function () {});
    document.querySelector('.exam-shell').innerHTML =
      '<div class="question-card center">' +
      '<div style="font-size:3rem">✅</div>' +
      '<h2>آزمون با موفقیت تکمیل شد</h2>' +
      '<p class="muted">پاسخ‌های شما ثبت شد. نتیجه توسط مرکز بررسی می‌شود. می‌توانید این صفحه را ببندید.</p>' +
      '</div>';
  }

  // دکمه پایان دستی (فقط بعد از ۸۰٪ پیشرفت)
  elFinish.addEventListener('click', function () {
    if (confirm('آیا مطمئنید آزمون را پایان می‌دهید؟')) doFinish();
  });

  // شروع
  loadNext();
})();
