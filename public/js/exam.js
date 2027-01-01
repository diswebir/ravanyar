/* پایش ضدتقلب و ثبت پاسخ بدون رفرش صفحه (JSON + fallback فرم عادی · بدون اسکریپت inline) */
(function () {
  'use strict';

  const root = document.querySelector('[data-exam-token]');
  if (!root) return;

  const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const FA_KEY_TO_IDX = { '۱': 0, '۲': 1, '۳': 2, '۴': 3, '۵': 4 };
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
  const qStageEl = document.getElementById('exam-q-stage');
  const qTextEl = document.getElementById('exam-q-text');
  const qIdxEl = document.getElementById('exam-q-index');
  const qTotalEl = document.getElementById('exam-q-total');
  const topCounterEl = document.getElementById('exam-top-counter');
  const pctBadgeEl = document.getElementById('exam-percent-badge');
  const progTrackEl = document.getElementById('exam-progress-track');
  const progFillEl = document.getElementById('exam-progress-fill');
  const reviewBadgeEl = document.getElementById('exam-review-badge');
  const reviewHintEl = document.getElementById('exam-review-hint');
  const statusTextEl = document.getElementById('exam-status-text');
  const milestoneEl = document.getElementById('exam-milestone');
  const errBoxEl = document.getElementById('exam-error');
  const errTextEl = document.getElementById('exam-error-text');
  const liveAnnouncerEl = document.getElementById('exam-live-announcer');

  let pageLoadedAt = Date.now();
  let currentCode = codeInput ? codeInput.value : '';
  let inFlight = false;
  let navigatingAway = false;
  let idleTimer = null;
  let stageAnimTimer = null;
  let pointerOrigin = null;
  let lastPointerDown = null;
  let awaitPointerMove = false;
  let hoverLockUntil = 0;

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

  function blurIfInside(container) {
    const ae = document.activeElement;
    if (ae && container && container.contains(ae) && typeof ae.blur === 'function') {
      ae.blur();
    }
  }

  function clearSelected() {
    if (!form) return;
    form.classList.remove('is-submitting');
    form.removeAttribute('aria-busy');
    form.querySelectorAll('.likert-btn').forEach((b) => {
      b.classList.remove('is-selected');
      b.removeAttribute('aria-busy');
      b.disabled = false;
    });
  }

  function resetOptionButtons(prevChoice, shouldRecreate) {
    if (!form) return;
    form.classList.remove('is-submitting');
    form.removeAttribute('aria-busy');
    if (shouldRecreate) {
      awaitPointerMove = true;
      hoverLockUntil = Date.now() + 300;
      pointerOrigin = lastPointerDown;
      form.classList.add('await-pointer-move');
    }
    form.querySelectorAll('.likert-btn').forEach((btn) => {
      const val = Number(btn.getAttribute('data-choice'));
      const isPrev = prevChoice !== null && val === prevChoice;
      btn.classList.remove('is-selected');
      btn.removeAttribute('aria-busy');
      btn.classList.toggle('is-previous', isPrev);
      btn.setAttribute('aria-pressed', isPrev ? 'true' : 'false');
      btn.disabled = false;
      const badge = btn.querySelector('.prev-badge');
      if (badge) badge.hidden = !isPrev;

      // جایگزینی دکمه هنگام تغییر سؤال، هرگونه حالت :hover / :active / :focus
      // باقی‌مانده در مرورگرهای لمسی (iOS Safari / Android Chrome / WebView) را کاملاً پاک می‌کند.
      if (shouldRecreate) {
        const fresh = btn.cloneNode(true);
        btn.replaceWith(fresh);
      }
    });
  }

  function animateStage(direction) {
    if (!qStageEl) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (stageAnimTimer) clearTimeout(stageAnimTimer);
    qStageEl.classList.remove('is-enter-next', 'is-enter-prev');
    void qStageEl.offsetWidth;
    const cls = direction === 'prev' ? 'is-enter-prev' : 'is-enter-next';
    qStageEl.classList.add(cls);
    stageAnimTimer = setTimeout(() => {
      qStageEl.classList.remove('is-enter-next', 'is-enter-prev');
    }, 260);
  }

  function applyState(state, direction = 'next') {
    if (!state || !state.q) return;
    const q = state.q;
    const pct = Math.max(0, Math.min(100, Number(state.percent) || 0));
    const total = Number(state.total) || q.total;
    const isNewQuestion = q.code !== currentCode;
    const focusWasInForm = Boolean(form && document.activeElement && form.contains(document.activeElement));

    if (isNewQuestion) {
      blurIfInside(form);
    }

    currentCode = q.code;
    if (codeInput) codeInput.value = q.code;
    if (qTextEl) qTextEl.textContent = q.text;
    if (qIdxEl) qIdxEl.textContent = fa(q.index);
    if (qTotalEl) qTotalEl.textContent = fa(total);
    if (topCounterEl) topCounterEl.textContent = `سؤال ${fa(q.index)} از ${fa(total)}`;
    if (pctBadgeEl) pctBadgeEl.textContent = `${fa(pct)}٪`;
    if (progTrackEl) progTrackEl.setAttribute('aria-valuenow', String(pct));
    if (progFillEl) progFillEl.style.width = `${pct}%`;

    const isRev = Boolean(state.isReviewing);
    if (reviewBadgeEl) reviewBadgeEl.hidden = !isRev;
    if (reviewHintEl) reviewHintEl.hidden = !isRev;
    if (statusTextEl) statusTextEl.hidden = isRev;

    if (milestoneEl) {
      if (state.milestone) {
        milestoneEl.textContent = state.milestone;
        milestoneEl.hidden = false;
      } else {
        milestoneEl.hidden = true;
      }
    }

    if (prevBtn) {
      prevBtn.disabled = !state.canGoBack;
      if (!state.canGoBack && document.activeElement === prevBtn) prevBtn.blur();
    }

    const prevChoice = state.prevChoice !== null && state.prevChoice !== undefined ? Number(state.prevChoice) : null;
    resetOptionButtons(prevChoice, isNewQuestion);

    if (isNewQuestion) {
      animateStage(direction);
      if (focusWasInForm && qTextEl && typeof qTextEl.focus === 'function') {
        try { qTextEl.focus({ preventScroll: true }); } catch (_) { qTextEl.focus(); }
      }
      if (liveAnnouncerEl) {
        liveAnnouncerEl.textContent = `سؤال ${fa(q.index)} از ${fa(total)}: ${q.text}`;
      }
      if (window.scrollY > 36) {
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { window.scrollTo(0, 0); }
      }
    }

    document.title = `سؤال ${q.index} از ${total}`;
    pageLoadedAt = Date.now();
    resetIdleTimer();
  }

  async function postJson(url, params) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const err = new Error('offline');
      err.code = 'OFFLINE';
      throw err;
    }
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        signal: ctrl ? ctrl.signal : undefined,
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
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function errorMessageFor(err) {
    if (err && err.code === 'OFFLINE') {
      return 'اتصال اینترنت قطع است؛ پاسخ‌های قبلی شما محفوظ است. پس از وصل شدن دوباره تلاش کنید.';
    }
    if (err && err.name === 'AbortError') {
      return 'پاسخ سرور طولانی شد؛ لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.';
    }
    return 'خطا در ارتباط با سرور — پاسخ قبلی شما محفوظ است؛ لطفاً دوباره کلیک کنید.';
  }

  window.addEventListener('pageshow', () => {
    inFlight = false;
    navigatingAway = false;
    clearSelected();
    blurIfInside(form);
  });

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      lastPointerDown = { x: e.clientX, y: e.clientY };
    } else {
      lastPointerDown = null;
    }
  }, true);

  if (form) {
    form.addEventListener('pointermove', (e) => {
      if (!awaitPointerMove || e.pointerType !== 'mouse') return;
      if (Date.now() < hoverLockUntil) return;
      if (!pointerOrigin || Math.hypot(e.clientX - pointerOrigin.x, e.clientY - pointerOrigin.y) > 8) {
        awaitPointerMove = false;
        pointerOrigin = null;
        form.classList.remove('await-pointer-move');
      }
    });

    form.addEventListener('pointerleave', (e) => {
      if (!awaitPointerMove) return;
      if (Date.now() < hoverLockUntil || e.target !== form) return;
      awaitPointerMove = false;
      pointerOrigin = null;
      form.classList.remove('await-pointer-move');
    });

    form.addEventListener('submit', async (e) => {
      if (typeof window.fetch !== 'function') return;
      e.preventDefault();
      if (inFlight || navigatingAway) return;
      const btn = e.submitter || (document.activeElement && form.contains(document.activeElement) ? document.activeElement : null);
      const choice = btn ? btn.getAttribute('value') : '';
      const code = codeInput ? codeInput.value : '';
      if (!code || choice === '' || choice === null) return;

      inFlight = true;
      hideError();
      form.classList.add('is-submitting');
      form.setAttribute('aria-busy', 'true');
      if (btn) {
        btn.classList.add('is-selected');
        btn.setAttribute('aria-busy', 'true');
      }

      try {
        const { data } = await postJson(`/t/${encodeURIComponent(token)}/answer`, { code, choice });
        if (data.done || data.redirect) {
          navigatingAway = true;
          window.location.assign(data.redirect || `/t/${encodeURIComponent(token)}`);
          return;
        }
        if (data.state) {
          applyState(data.state, 'next');
        } else {
          clearSelected();
        }
        if (!data.ok && data.error) {
          showError(data.error);
        }
      } catch (err) {
        clearSelected();
        blurIfInside(form);
        showError(errorMessageFor(err));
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
      if (prevBtn) {
        prevBtn.disabled = true;
        prevBtn.blur();
      }

      try {
        const { data } = await postJson(`/t/${encodeURIComponent(token)}/prev`, {});
        if (data.done || data.redirect) {
          navigatingAway = true;
          window.location.assign(data.redirect || `/t/${encodeURIComponent(token)}`);
          return;
        }
        if (data.state) {
          applyState(data.state, 'prev');
        } else if (prevBtn) {
          prevBtn.disabled = false;
        }
        if (!data.ok && data.error) {
          showError(data.error);
        }
      } catch (err) {
        if (prevBtn) prevBtn.disabled = false;
        showError(errorMessageFor(err));
      } finally {
        inFlight = false;
      }
    });
  }

  // میانبر صفحه‌کلید ۱ تا ۵ (انگلیسی و فارسی) و جهت راست (بازگشت)
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(e.key.toUpperCase())) {
      sendEvent('devtools_shortcut', e.key);
      return;
    }
    if (e.key === 'F12') {
      sendEvent('devtools_shortcut', 'F12');
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (overlay && !overlay.hidden) return;
    if (Date.now() - pageLoadedAt < 220) return;
    if (inFlight || navigatingAway) return;

    let idx = null;
    if (e.key >= '1' && e.key <= '5') {
      idx = Number(e.key) - 1;
    } else if (Object.prototype.hasOwnProperty.call(FA_KEY_TO_IDX, e.key)) {
      idx = FA_KEY_TO_IDX[e.key];
    }

    if (idx !== null && form) {
      const btn = form.querySelector(`button[name="choice"][value="${idx}"]`);
      if (btn) {
        e.preventDefault();
        btn.click();
      }
    } else if (e.key === 'ArrowRight' && prevBtn && !prevBtn.disabled) {
      e.preventDefault();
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

  try {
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
  } catch (_) {}

  // تمام‌صفحه هوشمند (فقط روی مرورگرهایی که پشتیبانی می‌کنند نمایش داده می‌شود)
  const docEl = document.documentElement;
  const reqFs = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
  const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
  const fsSupported = Boolean(reqFs && (document.fullscreenEnabled === true || document.webkitFullscreenEnabled === true));

  function getFsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function syncFullscreenButton() {
    if (!fsBtn) return;
    const active = Boolean(getFsElement());
    fsBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    fsBtn.setAttribute('aria-label', active ? 'خروج از حالت تمام‌صفحه' : 'حالت تمام‌صفحه');
    fsBtn.setAttribute('title', active ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه');
    const enterIcon = fsBtn.querySelector('.icon-fs-enter');
    const exitIcon = fsBtn.querySelector('.icon-fs-exit');
    const label = fsBtn.querySelector('.exam-btn-label');
    if (enterIcon) {
      if (active) enterIcon.setAttribute('hidden', '');
      else enterIcon.removeAttribute('hidden');
    }
    if (exitIcon) {
      if (active) exitIcon.removeAttribute('hidden');
      else exitIcon.setAttribute('hidden', '');
    }
    if (label) label.textContent = active ? 'خروج' : 'تمام‌صفحه';
  }

  if (fsBtn && fsSupported) {
    fsBtn.hidden = false;
    syncFullscreenButton();
    fsBtn.addEventListener('click', () => {
      if (getFsElement()) {
        if (exitFs) {
          Promise.resolve(exitFs.call(document)).catch(() => {});
        }
      } else if (reqFs) {
        Promise.resolve(reqFs.call(docEl)).catch(() => {});
      }
      fsBtn.blur();
    });
  }

  function handleFsChange() {
    syncFullscreenButton();
    if (!getFsElement() && !navigatingAway) {
      sendEvent('fullscreen_exit', '');
      if (strict && overlay) overlay.hidden = false;
    }
  }
  document.addEventListener('fullscreenchange', handleFsChange);
  document.addEventListener('webkitfullscreenchange', handleFsChange);

  if (resumeBtn && overlay) {
    resumeBtn.addEventListener('click', () => {
      overlay.hidden = true;
      if (strict && !getFsElement() && reqFs) {
        Promise.resolve(reqFs.call(docEl)).catch(() => {});
      }
    });
  }

  resetIdleTimer();
})();
