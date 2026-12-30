'use strict';
/**
 * server/services/bank.js — بارگذاری بانک آیتم از دیتابیس (با کش ۳۰ ثانیه‌ای).
 * خروجی: { byCode, normal, attention, sd, domains, facets, scale, config }
 */
const db = require('../db');
const V = require('../lib/validate');
const U = require('../lib/util');
const DATA = require('../data');
const cache = new Map();
const TTL = 30000;

async function load(testId, force) {
  const key = String(testId);
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.v;
  const test = await db.tests.findOne({ where: { id: Number(testId) } });
  if (!test) { const e = new Error('آزمون یافت نشد'); e.http = 404; throw e; }
  const rows = await db.items.find({ where: { test_id: Number(testId), status: 'active' } });
  const byCode = {};
  const normal = [], attention = [], sd = [];
  const domains = {};
  for (const r of rows) {
    const it = {
      id: r.id, code: r.code, domain: r.domain, facet: r.facet, facet_name: r.facet_name,
      text: r.text, hint: r.hint, reverse: Number(r.reverse) | 0,
      a: Number(r.a) || 1, b: Number(r.b) || 0, kind: r.kind || 'normal',
      pair_id: r.pair_id, source: r.source,
    };
    byCode[r.code] = it;
    if (it.kind === 'attention') attention.push(it);
    else if (it.kind === 'validity_sd') sd.push(it);
    else if (it.domain) normal.push(it);
    if (it.domain) (domains[it.domain] = domains[it.domain] || []).push(it);
  }
  for (const d of Object.keys(domains)) domains[d].sort((x, y) => (x.code < y.code ? -1 : 1));
  attention.sort((x, y) => (x.code < y.code ? -1 : 1));
  sd.sort((x, y) => (x.code < y.code ? -1 : 1));
  const cfg = test.config || {};
  const v = { test, byCode, normal, attention, sd, domains, scale: cfg.scale, norms: cfg.norms, facets: cfg.facets, engine: cfg.engine, time: cfg.time };
  cache.set(key, { v, at: Date.now() });
  return v;
}
function clear(id) { if (id) cache.delete(String(id)); else cache.clear(); }
/** تجزیه CSV ایمپورت بانک (با پشتیبانی از نقل‌قول دوتایی و BOM) */
function parseCsv(txt) {
  const lines = String(txt).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const head = splitCsv(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((l) => {
    const cells = splitCsv(l);
    const o = {};
    head.forEach((h, i) => { o[h] = (cells[i] || '').trim(); });
    return o;
  });
}
function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * ایمپورت مدارمانه: یک ردیف خراب نباید کل فایل را باطل کند.
 * خروجی: { items:[…قابل درج], errors:[{row, code, reason}] } (test_id به‌صورت خودکار پر می‌شود)
 */
function normalizeRows(rows, testId) {
  const fnames = DATA.facetNames();
  const items = [], errors = [], seen = new Map();
  rows.forEach((x, i) => {
    const row = i + 2; // ردیف ۱ = سرستون
    const bad = [];
    let code = '', text = '', domain = null, facet = null, kind = 'normal';
    try { code = V.str(x.code, { label: 'کد', required: true, max: 20 }).toUpperCase(); } catch (e) { bad.push('کد'); }
    try { text = V.str(x.text, { label: 'متن سوال', required: true, max: 400 }); } catch (e) { bad.push('متن سوال'); }
    try { facet = x.facet ? V.str(x.facet, { max: 8 }).toUpperCase().replace(/[^A-Z0-9]/g, '') : ''; } catch (e) { bad.push('فست'); }
    try { domain = x.domain ? V.oneOf(String(x.domain).toUpperCase().slice(0, 1), ['N', 'E', 'O', 'A', 'C'], { label: 'دامنه' }) : ''; } catch (e) { bad.push('دامنه'); }
    try { if (x.kind) kind = V.oneOf(String(x.kind).toLowerCase(), ['normal', 'attention', 'validity_sd'], { label: 'نوع' }); } catch (e) { bad.push('نوع (normal/attention/validity_sd)'); }
    if (!domain && facet && /^[NEOAC]/.test(facet)) domain = facet[0];      // دامنه از فست استنتاج شود
    if (kind !== 'normal' && !facet && code) facet = code[0] + (code.match(/[1-6]/) || ['1'])[0];
    if (!facet) bad.push('فست (مانند N1)');
    else if (!/^[NEOAC][1-6]$/.test(facet)) bad.push('قالب فست (مانند N1)');
    if (!domain) bad.push('دامنه (N/E/O/A/C)');
    else if (facet && facet[0] !== domain) bad.push('دامنه با فست هم‌خوان نیست');
    if (bad.length) { errors.push({ row, code: code || '(بی‌کد)', reason: 'ستون نامعتبر/ناقص: ' + bad.join('، ') }); return; }
    if (seen.has(code)) { errors.push({ row, code, reason: 'کد تکراری در همین فایل (ردیف ' + seen.get(code) + ')' }); return; }
    seen.set(code, row);
    items.push({
      code, domain, facet, test_id: testId,
      facet_name: x.facet_name ? V.str(x.facet_name, { max: 80 }) : ((fnames[facet] || {}).name || null),
      text, hint: x.hint ? V.str(x.hint, { max: 200 }) : null,
      reverse: V.bool(x.reverse) ? 1 : 0,
      a: U.clamp(U.num(x.a, 1), 0.1, 4), b: U.clamp(U.num(x.b, 0), -4, 4),
      source: V.str(x.source, { max: 30 }) || 'licensed', kind,
      pair_id: x.pair_id ? V.str(x.pair_id, { max: 20 }) : null, status: 'active',
    });
  });
  return { items, errors };
}

module.exports = { load, clear, parseCsv, splitCsv, normalizeRows };
