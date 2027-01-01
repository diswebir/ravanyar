(function () {
  'use strict';

  const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const toFa = (n) => String(n).replace(/\d/g, (d) => FA_DIGITS[d]);

  // ---- Theme (Light / Dark) با ماندگاری در localStorage بدون inline script ----
  const THEME_KEY = 'rc_theme';
  function syncThemeButtons(theme) {
    const isDark = theme === 'dark';
    const text = isDark ? 'نمای روشن' : 'نمای تاریک';
    const aria = isDark ? 'فعال‌سازی نمای روشن' : 'فعال‌سازی نمای تاریک';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      const labelEl = btn.querySelector('.theme-toggle-label');
      const sunIcon = btn.querySelector('.icon-sun');
      const moonIcon = btn.querySelector('.icon-moon');
      if (labelEl || sunIcon || moonIcon) {
        if (labelEl) labelEl.textContent = text;
        if (sunIcon) {
          if (isDark) sunIcon.removeAttribute('hidden');
          else sunIcon.setAttribute('hidden', '');
        }
        if (moonIcon) {
          if (isDark) moonIcon.setAttribute('hidden', '');
          else moonIcon.removeAttribute('hidden');
        }
        btn.setAttribute('aria-label', aria);
        btn.setAttribute('title', text);
      } else {
        btn.textContent = text;
      }
    });
  }
  function applyTheme(t) {
    const theme = t === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    syncThemeButtons(theme);
    if (typeof window.rcRehydrateCharts === 'function') window.rcRehydrateCharts();
  }
  const initialTheme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  syncThemeButtons(initialTheme);

  const sidebar = document.querySelector('.sidebar');
  const backdrop = document.querySelector('.sidebar-backdrop');

  function setMenuOpen(open) {
    if (!sidebar) return;
    sidebar.classList.toggle('open', open);
    if (backdrop) backdrop.hidden = !open;
    const btn = document.querySelector('[data-toggle-menu]');
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.classList.toggle('menu-locked', open);
  }

  function updateNoteCounter(ta) {
    if (!ta || !ta.id) return;
    const out = document.querySelector(`[data-count-for="${ta.id}"]`);
    if (!out) return;
    const max = Number(ta.getAttribute('maxlength')) || 5000;
    out.textContent = `${toFa(ta.value.length)} / ${toFa(max)}`;
  }

  function initNoteCounters() {
    document.querySelectorAll('[data-note-input]').forEach(updateNoteCounter);
  }

  function initClientSelects() {
    document.querySelectorAll('[data-client-select]').forEach((sel) => {
      const groupSel = sel.getAttribute('data-client-select');
      const group = document.querySelector(groupSel);
      if (!group) return;
      const sync = () => {
        const hasExisting = Boolean(sel.value);
        group.classList.toggle('is-muted', hasExisting);
        group.querySelectorAll('input, select').forEach((inp) => { inp.disabled = hasExisting; });
      };
      if (!sel.hasAttribute('data-bound-select')) {
        sel.setAttribute('data-bound-select', '1');
        sel.addEventListener('change', sync);
      }
      sync();
    });
  }

  function initPage() {
    initClientSelects();
    initNoteCounters();
    if (typeof window.rcRehydrateCharts === 'function') window.rcRehydrateCharts();
  }
  window.rcInitPage = initPage;

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
  }

  function applyTableFilter(targetSel) {
    const tbl = document.querySelector(targetSel);
    if (!tbl || !tbl.tBodies[0]) return;
    const bar = document.querySelector(`[data-filter-target="${targetSel}"]`);
    const activeChip = bar ? bar.querySelector('[data-tbl-filter].is-active') : null;
    const filterVal = activeChip ? activeChip.getAttribute('data-tbl-filter') : 'all';
    const searchInp = document.querySelector(`[data-tbl-search="${targetSel}"]`);
    const term = searchInp ? searchInp.value.trim().toLowerCase() : '';
    let shown = 0;

    Array.from(tbl.tBodies[0].rows).forEach((tr) => {
      const tags = (tr.getAttribute('data-tags') || '').split(/\s+/);
      const matchTag = filterVal === 'all' || tags.includes(filterVal);
      const matchSearch = !term || tr.textContent.toLowerCase().includes(term);
      const show = matchTag && matchSearch;
      tr.hidden = !show;
      if (show) shown += 1;
    });

    const counter = document.querySelector(`[data-tbl-count="${targetSel}"]`);
    if (counter) counter.textContent = toFa(shown);
  }

  // ---- Lightweight PJAX Soft Navigation (ثابت ماندن سایدبار پنل مدیریت) ----
  const mainEl = document.getElementById('main-content');
  const shellEl = document.querySelector('.app-shell');
  const pjaxBar = document.getElementById('pjax-bar');
  const pjaxEnabled = Boolean(mainEl && shellEl && window.fetch && window.DOMParser && window.history && window.history.pushState);
  let pjaxController = null;
  let barTimer = null;

  const PJAX_SKIP_RE = /^\/(login|logout|install|t|export\.csv|backup|healthz)(\/|$)/;
  const PJAX_SKIP_SUFFIX_RE = /\/(print|cards)$/;

  function isPjaxEligibleUrl(urlObj) {
    if (!urlObj || urlObj.origin !== window.location.origin) return false;
    if (PJAX_SKIP_RE.test(urlObj.pathname)) return false;
    if (PJAX_SKIP_SUFFIX_RE.test(urlObj.pathname)) return false;
    return true;
  }

  function showBar() {
    if (!pjaxBar) return;
    if (barTimer) clearTimeout(barTimer);
    pjaxBar.hidden = false;
    pjaxBar.classList.remove('is-done');
    void pjaxBar.offsetWidth;
    pjaxBar.classList.add('is-loading');
  }

  function hideBar() {
    if (!pjaxBar) return;
    pjaxBar.classList.remove('is-loading');
    pjaxBar.classList.add('is-done');
    barTimer = setTimeout(() => {
      pjaxBar.hidden = true;
      pjaxBar.classList.remove('is-done');
    }, 240);
  }

  function syncSidebar(pathname, doc) {
    document.querySelectorAll('.sidebar .nav-link[data-nav-prefix]').forEach((link) => {
      const prefix = link.getAttribute('data-nav-prefix');
      const active = prefix === '/dashboard'
        ? pathname === '/dashboard'
        : (pathname === prefix || pathname.startsWith(`${prefix}/`) || (prefix === '/assessments' && pathname.startsWith('/reports/')));
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    const newBrand = doc.querySelector('.sidebar .brand-text strong');
    const curBrand = document.querySelector('.sidebar .brand-text strong');
    if (newBrand && curBrand) curBrand.textContent = newBrand.textContent;
    const newMob = doc.querySelector('.mobile-bar strong');
    const curMob = document.querySelector('.mobile-bar strong');
    if (newMob && curMob) curMob.textContent = newMob.textContent;

    const newLogoutCsrf = doc.querySelector('form[action="/logout"] input[name="_csrf"]');
    const curLogoutCsrf = document.querySelector('form[action="/logout"] input[name="_csrf"]');
    if (newLogoutCsrf && curLogoutCsrf) curLogoutCsrf.value = newLogoutCsrf.value;
  }

  async function pjaxNavigate(url, fetchOpts = { method: 'GET' }, pushState = true, opts = {}) {
    if (!pjaxEnabled) {
      window.location.assign(url);
      return;
    }
    if (pjaxController) pjaxController.abort();
    pjaxController = new AbortController();
    const myCtrl = pjaxController;

    showBar();
    try {
      const res = await fetch(url, {
        ...fetchOpts,
        credentials: 'same-origin',
        redirect: 'follow',
        signal: myCtrl.signal,
        headers: {
          ...(fetchOpts.headers || {}),
          'X-Requested-With': 'pjax',
        },
      });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('text/html')) {
        window.location.assign(res.url || url);
        return;
      }
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const newMain = doc.querySelector('#main-content');
      if (!newMain) {
        window.location.assign(res.url || url);
        return;
      }

      const finalUrl = res.url || url;
      const finalObj = new URL(finalUrl, window.location.origin);

      mainEl.innerHTML = newMain.innerHTML;
      document.title = doc.title || document.title;
      syncSidebar(finalObj.pathname, doc);

      const tip = document.getElementById('chart-tooltip');
      if (tip) {
        tip.hidden = true;
        tip.classList.remove('is-rich');
      }
      setMenuOpen(false);

      if (pushState) {
        if (window.location.href === finalObj.href) {
          window.history.replaceState({ pjax: true }, '', finalObj.href);
        } else {
          window.history.pushState({ pjax: true }, '', finalObj.href);
        }
      }

      if (!opts.preserveScroll) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      initPage();
      hideBar();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      hideBar();
      if (opts.fallbackForm) {
        opts.fallbackForm.setAttribute('data-no-pjax', '');
        opts.fallbackForm.submit();
      } else {
        window.location.assign(url);
      }
    } finally {
      if (pjaxController === myCtrl) pjaxController = null;
    }
  }

  if (pjaxEnabled) {
    window.addEventListener('popstate', () => {
      const target = new URL(window.location.href);
      if (isPjaxEligibleUrl(target)) {
        pjaxNavigate(target.href, { method: 'GET' }, false);
      } else {
        window.location.reload();
      }
    });
  }

  // ---- Global Event Delegation ----
  document.addEventListener('click', (e) => {
    const themeBtn = e.target.closest('[data-theme-toggle]');
    if (themeBtn) {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
      applyTheme(next);
      return;
    }

    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      const sel = copyBtn.getAttribute('data-copy');
      const target = document.querySelector(sel);
      if (target) {
        const text = target.value !== undefined ? target.value : (target.textContent || '');
        const done = () => {
          const orig = copyBtn.textContent;
          copyBtn.textContent = 'کپی شد ✓';
          setTimeout(() => { copyBtn.textContent = orig; }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(() => { fallbackCopy(text); done(); });
        } else {
          fallbackCopy(text);
          done();
        }
      }
      return;
    }

    const copyTextBtn = e.target.closest('[data-copy-text]');
    if (copyTextBtn) {
      const text = copyTextBtn.getAttribute('data-copy-text') || '';
      if (!copyTextBtn.dataset.origText) copyTextBtn.dataset.origText = copyTextBtn.textContent;
      const done = () => {
        copyTextBtn.textContent = 'کپی شد ✓';
        clearTimeout(copyTextBtn._copyTimer);
        copyTextBtn._copyTimer = setTimeout(() => { copyTextBtn.textContent = copyTextBtn.dataset.origText; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(() => { fallbackCopy(text); done(); });
      } else {
        fallbackCopy(text);
        done();
      }
      return;
    }

    const toggleHiddenBtn = e.target.closest('[data-toggle-hidden]');
    if (toggleHiddenBtn) {
      const sel = toggleHiddenBtn.getAttribute('data-toggle-hidden');
      const target = sel ? document.querySelector(sel) : null;
      if (target) {
        target.hidden = !target.hidden;
        document.querySelectorAll(`[data-toggle-hidden="${sel}"]`).forEach((b) => {
          b.setAttribute('aria-expanded', target.hidden ? 'false' : 'true');
        });
      }
      return;
    }

    const swapShowBtn = e.target.closest('[data-swap-show]');
    if (swapShowBtn) {
      const showEl = document.querySelector(swapShowBtn.getAttribute('data-swap-show'));
      const hideSel = swapShowBtn.getAttribute('data-swap-hide');
      const hideEl = hideSel ? document.querySelector(hideSel) : null;
      if (hideEl) hideEl.hidden = true;
      if (showEl) {
        showEl.hidden = false;
        const firstInput = showEl.querySelector('input:not([type="hidden"]), textarea, select');
        if (firstInput) firstInput.focus();
      }
      return;
    }

    const fillBtn = e.target.closest('[data-fill-email]');
    if (fillBtn) {
      const emailInput = document.getElementById('email');
      const passInput = document.getElementById('password');
      if (emailInput) emailInput.value = fillBtn.getAttribute('data-fill-email') || '';
      if (passInput) passInput.value = fillBtn.getAttribute('data-fill-pass') || '';
      if (!fillBtn.dataset.origText) fillBtn.dataset.origText = fillBtn.textContent;
      fillBtn.textContent = 'پر شد ✓';
      clearTimeout(fillBtn._fillTimer);
      fillBtn._fillTimer = setTimeout(() => { fillBtn.textContent = fillBtn.dataset.origText; }, 1400);
      const submitBtn = fillBtn.closest('.auth-card')?.querySelector('form button[type="submit"]');
      if (submitBtn) submitBtn.focus();
      return;
    }

    const printBtn = e.target.closest('[data-print]');
    if (printBtn) {
      window.print();
      return;
    }

    const menuBtn = e.target.closest('[data-toggle-menu]');
    if (menuBtn) {
      setMenuOpen(!sidebar || !sidebar.classList.contains('open'));
      return;
    }

    if (e.target.closest('.sidebar-backdrop') || e.target.closest('[data-close-menu]')) {
      setMenuOpen(false);
      return;
    }

    const dismissBtn = e.target.closest('[data-dismiss-alert]');
    if (dismissBtn) {
      const box = dismissBtn.closest('.alert');
      if (box) box.remove();
      return;
    }

    // درج سریع سرفصل‌های بالینی در کارت یادداشت
    const noteChip = e.target.closest('[data-insert-target]');
    if (noteChip) {
      const ta = document.getElementById(noteChip.getAttribute('data-insert-target'));
      if (!ta || ta.readOnly || ta.disabled) return;
      const snippet = noteChip.getAttribute('data-insert-text') || '';
      const prefix = ta.value && !ta.value.endsWith('\n') ? '\n' : '';
      ta.value = `${ta.value}${prefix}${snippet}`;
      ta.focus();
      updateNoteCounter(ta);
      return;
    }

    // فیلتر تعاملی چیپ‌ها برای جدول‌های ۳۰ خرده‌مقیاس و پاسخ‌نامه
    const chip = e.target.closest('[data-tbl-filter]');
    if (chip) {
      const bar = chip.closest('[data-filter-target]');
      if (!bar) return;
      bar.querySelectorAll('[data-tbl-filter]').forEach((c) => c.classList.toggle('is-active', c === chip));
      applyTableFilter(bar.getAttribute('data-filter-target'));
      return;
    }

    // مرتب‌سازی جدول
    const sortBtn = e.target.closest('[data-sort-col]');
    if (sortBtn) {
      const tbl = document.querySelector(sortBtn.getAttribute('data-sort-table'));
      if (!tbl || !tbl.tBodies[0]) return;
      const col = Number(sortBtn.getAttribute('data-sort-col'));
      const dir = sortBtn.getAttribute('data-sort-dir') === 'asc' ? 'desc' : 'asc';
      tbl.querySelectorAll('[data-sort-col]').forEach((b) => { if (b !== sortBtn) b.removeAttribute('data-sort-dir'); });
      sortBtn.setAttribute('data-sort-dir', dir);
      const rows = Array.from(tbl.tBodies[0].rows);
      rows.sort((a, b) => {
        const av = a.cells[col] ? (a.cells[col].getAttribute('data-val') || a.cells[col].textContent.trim()) : '';
        const bv = b.cells[col] ? (b.cells[col].getAttribute('data-val') || b.cells[col].textContent.trim()) : '';
        const an = Number(av);
        const bn = Number(bv);
        const cmp = (!Number.isNaN(an) && !Number.isNaN(bn) && av !== '' && bv !== '')
          ? an - bn
          : av.localeCompare(bv, 'fa');
        return dir === 'asc' ? cmp : -cmp;
      });
      rows.forEach((r) => tbl.tBodies[0].appendChild(r));
      return;
    }

    // PJAX Link Navigation inside admin shell
    if (pjaxEnabled) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest('a[href]');
      if (!a || !shellEl.contains(a)) return;
      if (a.hasAttribute('download') || a.hasAttribute('data-no-pjax')) return;
      const targetAttr = a.getAttribute('target');
      if (targetAttr && targetAttr !== '_self') return;
      const rawHref = a.getAttribute('href');
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('sms:') || rawHref.startsWith('javascript:')) return;
      let parsed;
      try { parsed = new URL(a.href, window.location.origin); } catch (_) { return; }
      if (!isPjaxEligibleUrl(parsed)) return;
      if (parsed.pathname === window.location.pathname && parsed.search === window.location.search && parsed.hash) return;
      e.preventDefault();
      pjaxNavigate(parsed.href, { method: 'GET' }, true);
    }
  });

  document.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-tbl-search]');
    if (inp) {
      applyTableFilter(inp.getAttribute('data-tbl-search'));
      return;
    }
    const ta = e.target.closest('[data-note-input]');
    if (ta) updateNoteCounter(ta);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar && sidebar.classList.contains('open')) {
      setMenuOpen(false);
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    const msg = form.getAttribute && form.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) {
      e.preventDefault();
      return;
    }
    const submitter = e.submitter || form.querySelector('button[type="submit"]');

    // PJAX Form Submission inside admin shell
    if (
      pjaxEnabled &&
      shellEl.contains(form) &&
      !form.hasAttribute('data-no-pjax') &&
      form.id !== 'answer-form' &&
      form.id !== 'prev-form' &&
      form.id !== 'install-form' &&
      (form.getAttribute('enctype') || '').toLowerCase() !== 'multipart/form-data'
    ) {
      const method = (form.getAttribute('method') || 'GET').toUpperCase();
      const rawAction = form.getAttribute('action') || window.location.href;
      let actionUrl;
      try { actionUrl = new URL(rawAction, window.location.origin); } catch (_) { actionUrl = null; }
      if (actionUrl && isPjaxEligibleUrl(actionUrl)) {
        e.preventDefault();
        const fd = new FormData(form);
        if (submitter && submitter.name && !fd.has(submitter.name)) {
          fd.append(submitter.name, submitter.value);
        } else if (submitter && submitter.name && fd.getAll(submitter.name).length === 0) {
          fd.append(submitter.name, submitter.value);
        }
        const params = new URLSearchParams();
        for (const [k, v] of fd.entries()) params.append(k, String(v));

        if (method === 'GET') {
          actionUrl.search = params.toString();
          pjaxNavigate(actionUrl.href, { method: 'GET' }, true, { fallbackForm: form });
          return;
        }
        if (submitter && !submitter.disabled && !form.hasAttribute('data-no-disable')) {
          submitter.setAttribute('aria-busy', 'true');
          submitter.disabled = true;
        }
        const samePath = actionUrl.pathname.replace(/\/(note|lock)$/, '') === window.location.pathname;
        pjaxNavigate(
          actionUrl.href,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: params.toString(),
          },
          true,
          { preserveScroll: samePath, fallbackForm: form }
        );
        return;
      }
    }

    if (form.hasAttribute && form.hasAttribute('data-no-disable')) return;
    if (submitter && !submitter.disabled && form.id !== 'answer-form' && form.id !== 'prev-form' && form.id !== 'install-form') {
      submitter.setAttribute('aria-busy', 'true');
      setTimeout(() => { submitter.disabled = true; }, 0);
    }
  });

  window.addEventListener('pageshow', () => {
    document.querySelectorAll('button[aria-busy="true"]').forEach((b) => {
      b.disabled = false;
      b.removeAttribute('aria-busy');
    });
  });

  initPage();

  if (document.body.getAttribute('data-auto-print') === '1') {
    window.addEventListener('load', () => setTimeout(() => window.print(), 300));
  }
})();
