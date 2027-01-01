(function () {
  'use strict';
  const btn = document.getElementById('btn-test-db');
  const out = document.getElementById('db-test-result');
  const form = document.getElementById('install-form');
  const submitBtn = document.getElementById('btn-install-submit');
  const panelSqlite = document.getElementById('panel-sqlite');
  const panelMysql = document.getElementById('panel-mysql');
  const cards = document.querySelectorAll('[data-driver-card]');
  const modeCards = document.querySelectorAll('[data-mode-card]');
  if (!form) return;

  function syncMode() {
    const selected = form.querySelector('input[name="installMode"]:checked');
    const mode = selected ? selected.value : 'clean';
    modeCards.forEach((c) => {
      c.classList.toggle('active', c.getAttribute('data-mode-card') === mode);
    });
    if (submitBtn && !submitBtn.disabled) {
      submitBtn.textContent = mode === 'demo'
        ? 'نصب کلینیک همراه با درون‌ریزی دیتای دمو'
        : 'نصب و راه‌اندازی کلینیک';
    }
  }

  form.querySelectorAll('input[name="installMode"]').forEach((r) => {
    r.addEventListener('change', syncMode);
  });
  syncMode();

  function syncDriver() {
    const selected = form.querySelector('input[name="dbDriver"]:checked');
    const drv = selected ? selected.value : 'sqlite';
    if (panelSqlite) panelSqlite.hidden = drv !== 'sqlite';
    if (panelMysql) panelMysql.hidden = drv !== 'mysql';
    cards.forEach((c) => {
      c.classList.toggle('active', c.getAttribute('data-driver-card') === drv);
    });
    // غیرفعال‌سازی فیلدهای پنهان تا اعتبارسنجی مرورگر مانع ارسال SQLite نشود
    if (panelSqlite) panelSqlite.querySelectorAll('input').forEach((el) => { el.disabled = drv !== 'sqlite'; });
    if (panelMysql) panelMysql.querySelectorAll('input').forEach((el) => { el.disabled = drv !== 'mysql'; });
    if (btn) {
      btn.textContent = drv === 'sqlite' ? 'تست زنده فایل SQLite' : 'تست زنده اتصال به MySQL';
    }
    if (out) out.hidden = true;
  }

  form.querySelectorAll('input[name="dbDriver"]').forEach((r) => {
    r.addEventListener('change', syncDriver);
  });
  syncDriver();

  if (btn && out) {
    btn.addEventListener('click', async () => {
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'در حال بررسی...';
      out.className = 'alert alert-info';
      out.hidden = false;
      out.textContent = 'در حال بررسی اتصال پایگاه‌داده...';
      const data = new URLSearchParams(new FormData(form));
      try {
        const res = await fetch('/install/test-db', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: data,
        });
        const json = await res.json();
        out.className = json.ok ? 'alert alert-ok' : 'alert alert-error';
        out.textContent = json.message || (json.ok ? 'اتصال برقرار شد.' : 'اتصال برقرار نشد.');
      } catch (_) {
        out.className = 'alert alert-error';
        out.textContent = 'ارتباط با سرور برقرار نشد.';
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    });
  }

  // جلوگیری از کلیک تکراری روی دکمه نصب (Bug #18)
  form.addEventListener('submit', () => {
    if (submitBtn) {
      const selectedMode = form.querySelector('input[name="installMode"]:checked');
      const isDemo = selectedMode && selectedMode.value === 'demo';
      submitBtn.disabled = true;
      submitBtn.textContent = isDemo
        ? 'در حال نصب و درون‌ریزی دیتای دمو... لطفاً چند ثانیه صبر کنید'
        : 'در حال نصب و ساخت جداول... لطفاً صبر کنید';
    }
  });
})();
