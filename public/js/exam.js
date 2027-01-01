/* پایش ضدتقلب و ثبت پاسخ بدون رفرش صفحه (JSON + fallback فرم عادی · بدون اسکریپت inline) */
(function () {
  'use strict';

  const root = document.querySelector('[data-exam-token]');
  if (!root) return;

  const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const fa = (n) => String(n).replace(/\d/g, (d) => FA[d]);

  const token = root.getAttribute('data-exam-token');
  const strict = root.getAttribute('data-proctor-mode') === 'strict';
  const overlay = document.getElementById('proctor-overlay');
  const resumeBtn = document.getElementById('proctor-resume');
  const fsBtn = document.getElementById('btn-fullscreen');
  const form = document.getElementById('answer-form');
  const prevForm = document.getElementById('prev-form');
  const prevBtn = document.getElementById('btn-prev-q');
  const codeInput = document.getElementById('answer-code-input');
  const qTextEl = document.getElementById('exam-q-text');
  const qIdxEl = document.getElementById('exam-q-index');
  const qTotalEl = document.getElementById('exam-q-total');
  const topCounterEl = document.getElementById('exam-top-counter');
  const pctBadgeEl = document.getElementById('exam-percent-badge');
  const progFillEl = document.getElementById('exam-progress-fill');
  const reviewBadgeEl = document.getElementById('exam-review-badge');
  const statusTextEl = document.getElementById('exam-status-text');
  const milestoneEl = document.getElementById('exam-milestone');
  const errBoxEl = document.getElementById('exam-error');
  const errTextEl = document.getElementById('exam-error-text');

  let pageLoadedAt = Date.now();
  let inFlight = false;
  let navigatingAway = false;
  let idleTimer = null;

  const lastSent = {};
  function sendEvent(type, detail) {
    const now = Date.now();
    if (lastSent[type] && now - lastSent[type] < 2000) return;
    lastSent[type] = now;
    const url = `/t/${encodeURIComponent(token)}/event`;
    const body = JSON.stringify({ type, detail: detail || '' });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
        return;
      }
    } catch (_) {}
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  }

  function resetIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!inFlight && !navigatingAway) sendEvent('idle_gap', '90s');
    }, 90000);
  }

  function showError(msg) {
    if (!errBoxEl || !errTextEl) return;
    errTextEl.textContent = msg;
    errBoxEl.hidden = false;
  }

  function hideError() {
    if (errBoxEl) errBoxEl.hidden = true;
  }

  function clearSelected() {
    if (!form) return;
    form.querySelectorAll('.likert-btn').forEach((b) => {
      b.classList.remove('is-selected');
      b.disabled = false;
    });
  }

  function applyState(state) {
    if (!state || !state.q) return;
    const q = state.q;
    const pct = Number(state.percent) || 0;
    const total = Number(state.total) || q.total;

    if (codeInput) codeInput.value = q.code;
    if (qTextEl) qTextEl.textContent = q.text;
    if (qIdxEl) qIdxEl.textContent = fa(q.index);
    if (qTotalEl) qTotalEl.textContent = fa(total);
    if (topCounterEl) topCounterEl.textContent = `سؤال ${fa(q.index)} از ${fa(total)}`;
    if (pctBadgeEl) pctBadgeEl.textContent = `${fa(pct)}٪`;
    if (progFillEl) progFillEl.style.width = `${pct}%`;

    const isRev = Boolean(state.isReviewing);
    if (reviewBadgeEl) reviewBadgeEl.hidden = !isRev;
    if (statusTextEl) statusTextEl.hidden = isRev;

    if (milestoneEl) {
      if (state.milestone) {
        milestoneEl.textContent = state.milestone;
        milestoneEl.hidden = false;
      } else {
        milestoneEl.hidden = true;
      }
    }

    if (prevBtn) prevBtn.disabled = !state.canGoBack;

    const prevChoice = state.prevChoice !== null && state.prevChoice !== undefined ? Number(state.prevChoice) : null;
    if (form) {
      form.querySelectorAll('.likert-btn').forEach((btn) => {
        const val = Number(btn.getAttribute('data-choice'));
        const isPrev = prevChoice !== null && val === prevChoice;
        btn.classList.remove('is-selected');
        btn.classList.toggle('is-previous', isPrev);
        btn.disabled = false;
        const badge = btn.querySelector('.prev-badge');
        if (badge) badge.hidden = !isPrev;
      });
    }

    document.title = `سؤال ${q.index} از ${total}`;
    pageLoadedAt = Date.now();
    resetIdleTimer();
  }

  async function postJson(url, params) {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
        'X-Requested-With': 'fetch',
      },
      body: new URLSearchParams(params).toString(),
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      throw new Error('non-json');
    }
    return { status: res.status, data: await res.json() };
  }

  window.addEventListener('pageshow', () => {
    inFlight = false;
    navigatingAway = false;
    clearSelected();
  });

  if (form) {
    form.addEventListener('submit', async (e) => {
      if (typeof window.fetch !== 'function') return;
      e.preventDefault();
      if (inFlight || navigatingAway) return;
      const btn = e.submitter;
      const choice = btn ? btn.getAttribute('value') : '';
      const code = codeInput ? codeInput.value : '';
      if (!code || choice === '') return;

      inFlight = true;
      hideError();
      if (btn) btn.classList.add('is-selected');

      try {
        const { data } = await postJson(`/t/${encodeURIComponent(token)}/answer`, { code, choice });
        if (data.done || data.redirect) {
          navigatingAway = true;
          window.location.assign(data.redirect || `/t/${encodeURIComponent(token)}`);
          return;
        }
        if (data.state) {
          applyState(data.state);
        }
        if (!data.ok && data.error) {
          showError(data.error);
        }
      } catch (_) {
        clearSelected();
        showError('خطا در ارتباط با سرور — پاسخ قبلی شما محفوظ است؛ لطفاً دوباره کلیک کنید.');
      } finally {
        inFlight = false;
      }
    });
  }

  if (prevForm) {
    prevForm.addEventListener('submit', async (e) => {
      if (typeof window.fetch !== 'function') return;
      e.preventDefault();
      if (inFlight || navigatingAway || (prevBtn && prevBtn.disabled)) return;

      inFlight = true;
      hideError();
      if (prevBtn) prevBtn.disabled = true;

      try {
        const { data } = await postJson(`/t/${encodeURIComponent(token)}/prev`, {});
        if (data.done || data.redirect) {
          navigatingAway = true;
          window.location.assign(data.redirect || `/t/${encodeURIComponent(token)}`);
          return;
        }
        if (data.state) {
          applyState(data.state);
        } else if (prevBtn) {
          prevBtn.disabled = false;
        }
      } catch (_) {
        if (prevBtn) prevBtn.disabled = false;
        showError('امکان بازگشت به سؤال قبلی در این لحظه وجود ندارد؛ دوباره تلاش کنید.');
      } finally {
        inFlight = false;
      }
    });
  }

  // میانبر صفحه‌کلید ۱ تا ۵ و جهت راست (بازگشت)
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(e.key.toUpperCase())) {
      sendEvent('devtools_shortcut', e.key);
      return;
    }
    if (e.key === 'F12') {
      sendEvent('devtools_shortcut', 'F12');
      return;
    }
    if (overlay && !overlay.hidden) return;
    if (Date.now() - pageLoadedAt < 220) return;
    if (inFlight || navigatingAway) return;
    if (e.key >= '1' && e.key <= '5' && form) {
      const idx = Number(e.key) - 1;
      const btn = form.querySelector(`button[name="choice"][value="${idx}"]`);
      if (btn) btn.click();
    } else if (e.key === 'ArrowRight' && prevBtn && !prevBtn.disabled) {
      prevBtn.click();
    }
  });

  if (window.innerWidth > 900) {
    window.addEventListener('resize', () => {
      const dw = window.outerWidth - window.innerWidth;
      const dh = window.outerHeight - window.innerHeight;
      if ((dw > 220 || dh > 220) && !navigatingAway) {
        sendEvent('devtools_resize', `${dw}x${dh}`);
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !navigatingAway) {
      sendEvent('visibility_hidden', '');
      if (overlay) overlay.hidden = false;
    }
  });

  window.addEventListener('blur', () => {
    if (!navigatingAway && !document.hidden) sendEvent('window_blur', '');
  });

  document.addEventListener('copy', (e) => { e.preventDefault(); sendEvent('copy_attempt', ''); });
  document.addEventListener('cut', (e) => { e.preventDefault(); sendEvent('cut_attempt', ''); });
  document.addEventListener('paste', () => { sendEvent('paste_attempt', ''); });
  document.addEventListener('contextmenu', (e) => { e.preventDefault(); sendEvent('context_menu', ''); });

  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(`rc-exam-${token.slice(0, 12)}`);
    ch.postMessage({ type: 'ping' });
    ch.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'ping') {
        ch.postMessage({ type: 'pong' });
        sendEvent('multi_tab', 'duplicate_tab');
        if (overlay) overlay.hidden = false;
      } else if (ev.data && ev.data.type === 'pong') {
        sendEvent('multi_tab', 'duplicate_tab');
      }
    });
  }

  if (fsBtn) {
    fsBtn.addEventListener('click', () => {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    });
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && !navigatingAway) {
      sendEvent('fullscreen_exit', '');
      if (strict && overlay) overlay.hidden = false;
    }
  });

  if (resumeBtn && overlay) {
    resumeBtn.addEventListener('click', () => {
      overlay.hidden = true;
      if (strict && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    });
  }

  resetIdleTimer();
})();
