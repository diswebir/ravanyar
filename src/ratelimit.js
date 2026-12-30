'use strict';
// محدودکننده نرخ درخواست در حافظه (به‌ازای کلید، مثلاً IP) — مناسب یک پروسه‌ی cPanel
function rateLimit({ windowMs, max, keyFn = (req) => req.ip, message = 'تعداد درخواست‌ها زیاد است؛ کمی صبر کنید و دوباره تلاش کنید.' }) {
  const hits = new Map();
  return function limiter(req, res, next) {
    const now = Date.now();
    const key = String(keyFn(req));
    let rec = hits.get(key);
    if (!rec || now - rec.start >= windowMs) {
      rec = { start: now, count: 0 };
      hits.set(key, rec);
    }
    rec.count += 1;
    if (hits.size > 50000) {
      for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
    }
    if (rec.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((windowMs - (now - rec.start)) / 1000))));
      return res.status(429).render('error', { title: 'درخواست زیاد', message });
    }
    return next();
  };
}

module.exports = { rateLimit };
