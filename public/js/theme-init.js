/* جلوگیری از چشمک‌زدن تم روشن قبل از اعمال نمای تاریک (CSP-safe) */
try {
  if (localStorage.getItem('rc_theme') === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
} catch (_) {}
