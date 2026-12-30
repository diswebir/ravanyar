'use strict';
/**
 * Seed: the NEO-PI-R assessment — test header, 35 parameters, 295 bank items,
 * normative table, interpretive bands and the narrative content blocks.
 *
 * Idempotent: re-running updates by natural keys and never duplicates rows.
 */

const ids = require('../../src/core/ids');
const bank = require('../../src/domain/neo-bank');
const { bulk } = require('./_bulk');
const meta = require('../../src/domain/neo-meta');
const text = require('../../src/domain/neo-text');

const TEST_CODE = 'NEO-PIR';

const TEST_ROW = {
  code: TEST_CODE,
  name: 'نئو پرسیون — فرم بلند (بازنویسی ساده‌شده)',
  subtitle: 'پنج عامل شخصیت و ۳۰ ریزمقیاس، با اجرای تطبیقی و نمایه‌های اعتبار',
  category: 'personality',
  version: '1.0',
  language: 'fa',
  scale_type: 'likert5',
  scale_labels: JSON.stringify(meta.SCALE.map((s) => s.label)),
  est_minutes: 30,
  min_items: 100,
  target_items: 140,
  max_items: 295,
  mode: 'adaptive',
  scoring_engine: 'neo-grm',
  norms_key: 'iran-adult-pilot-1.0',
  price_minor: 900000,
  is_public: 1,
  requires_prescription: 0,
  min_age: 15,
  max_age: 90,
  description: 'پرسش‌نامه شخصیت نئو بر پایه مدل پنج‌عاملی. نسخه XSES با نگارش ساده (قابل‌فهم از ۱۲ سال)، ' +
    'بانک ۲۵۰ سوالی + ۴۵ سوال سنجش اعتبار، اجرای تطبیقی با توقف بر پایه خطای معیار، ' +
    'و گزارش تحلیلی همراه با خطای هر نمره ارائه می‌شود.',
  instructions: JSON.stringify({
    title: 'چطور پاسخ دهیم',
    slides: [
      { h: 'یک جمله، پنج گزینه', b: 'هر سوال یک جمله است. بگویید چقدر با آن موافقید: از «کاملاً مخالفم» تا «کاملاً موافقم».' },
      { h: 'اولین جواب، معمولاً درست‌ترین جواب است', b: 'زیاد فکر نکنید. جوابی که به ذهنتان می‌رسد را انتخاب کنید. جواب درست یا غلطی وجود ندارد.' },
      { h: 'درباره خودِ واقعی‌تان فکر کنید، نه آدمی که دوست دارید باشید', b: 'اگر سوالی سخت بود یا درباره شما صدق نمی‌کند، گزینه‌ای را انتخاب کنید که به واقعیت شما نزدیک‌تر است.' },
      { h: 'به سوال قبلی برنمی‌گردید', b: 'برای این‌که نتیجه دقیق بماند، پاسخ‌ها قفل می‌شوند. پس با دقت بخوانید و بعد انتخاب کنید.' }
    ],
    notice: 'این آزمون برچسب تشخیصی نیست. نتیجه توصیفی از الگوهای رفتاری شماست و باید با مصاحبه تخصصی تکمیل شود.'
  }),
  rubric: JSON.stringify({
    bands: meta.BANDS.map((b) => ({ code: b.code, label: b.label, min: b.min, max: b.max, color: b.color })),
    scale: meta.SCALE,
    thresholds: { se_pass: 0.25, se_warn: 0.35, band_confidence: 0.78, min_items_per_domain: 20, max_items_per_domain: 34 }
  }),
  status: 'active'
};

function paramRows() {
  const rows = [];
  meta.DOMAINS.forEach((d, di) => {
    rows.push({
      code: d.code, level: 'domain', parent_code: null, name: d.name, plain: d.plain, color: d.color,
      weight: 1, min_items: 20, max_items: 34, se_threshold: 0.25, band_confidence: 0.78,
      norm_mean: meta.DOMAIN_NORMS[d.code].m, norm_sd: meta.DOMAIN_NORMS[d.code].sd, sort: (di + 1) * 10
    });
    d.facets.forEach((f, fi) => {
      rows.push({
        code: f.code, level: 'facet', parent_code: d.code, name: f.name, plain: f.plain, color: d.color,
        weight: 1, min_items: 3, max_items: 9, se_threshold: 0.4, band_confidence: 0.7,
        norm_mean: f.m, norm_sd: f.sd, sort: (di + 1) * 100 + fi
      });
    });
  });
  return rows;
}

function normRows() {
  const rows = [];
  const params = paramRows();
  params.forEach((p) => {
    ['male', 'female'].forEach((g) => {
      meta.AGE_BANDS.forEach((ab) => {
        const go = (meta.GENDER_OFF[g] || {})[p.level === 'domain' ? p.code : p.parent_code] || 0;
        const fo = p.level === 'facet' && meta.FACET_GENDER_OFF[p.code] ? (meta.FACET_GENDER_OFF[p.code][g] || 0) : 0;
        const ao = p.level === 'domain' ? ((ab.off || {})[p.code] || 0) : ((ab.off || {})[p.parent_code] || 0) * 0.35;
        rows.push({
          param_code: p.code, norm_key: TEST_ROW.norms_key, gender: g, age_band: ab.key,
          mean: Math.round((p.norm_mean + go + fo + ao) * 100) / 100,
          sd: Math.round(p.norm_sd * 100) / 100,
          n: ab.n || 100,
          source: 'XSES pilot normative model (v1) — بازهنجاریابی محلی توصیه می‌شود',
          version: '1.0'
        });
      });
    });
  });
  return rows;
}

function bandRows() {
  const rows = [];
  meta.DOMAINS.forEach((d) => {
    meta.BANDS.forEach((b, i) => {
      rows.push({ param_code: d.code, band_code: b.code, min_t: b.min, max_t: b.max, label: b.label, color: b.color, sort: i });
      d.facets.forEach((f) => {
        rows.push({ param_code: f.code, band_code: b.code, min_t: b.min, max_t: b.max, label: b.label, color: b.color, sort: i });
      });
    });
  });
  return rows;
}

function blockRows() {
  const rows = [];
  Object.keys(text.FACETS).forEach((code) => {
    const f = text.FACETS[code];
    rows.push({ param_code: code, band_code: '*', field: 'kid', body: f.kid });
    rows.push({ param_code: code, band_code: 'L', field: 'body', body: f.low });
    rows.push({ param_code: code, band_code: 'VL', field: 'body', body: f.low });
    rows.push({ param_code: code, band_code: 'A', field: 'body', body: f.mid });
    rows.push({ param_code: code, band_code: 'H', field: 'body', body: f.high });
    rows.push({ param_code: code, band_code: 'VH', field: 'body', body: f.high });
    rows.push({ param_code: code, band_code: '*', field: 'tip', body: f.tip });
  });
  Object.keys(text.DOMAINS).forEach((code) => {
    const d = text.DOMAINS[code];
    Object.keys(d.headline).forEach((band) => rows.push({ param_code: code, band_code: band, field: 'body', body: d.headline[band] }));
    rows.push({ param_code: code, band_code: '*', field: 'work', body: d.work });
    rows.push({ param_code: code, band_code: '*', field: 'relation', body: d.relation });
    rows.push({ param_code: code, band_code: '*', field: 'stress', body: d.stress });
    rows.push({ param_code: code, band_code: '*', field: 'growth', body: d.growth });
    rows.push({ param_code: code, band_code: '*', field: 'watch', body: d.watch });
  });
  rows.push({ param_code: '*', band_code: '*', field: 'method', body: 'نمره T: میانگین ۵۰ و انحراف معیار ۱۰ بر اساس هنجار ' + TEST_ROW.norms_key + '. فاصله اطمینان ۹۵٪ از SE محاسبه می‌شود.' });
  text.COMBINATIONS.forEach((c, i) => {
    rows.push({ param_code: 'COMBO', band_code: String(i), field: 'body', body: JSON.stringify(c) });
  });
  rows.forEach((r) => { r.audience = 'client'; r.variant = 0; });
  return rows;
}

async function seed(ctx, log) {
  const now = ids.sqlDate(new Date());
  let testId = await ctx.value('SELECT id FROM tests WHERE code = ?', [TEST_CODE]);
  const trow = Object.assign({}, TEST_ROW, { created_at: now, updated_at: now, item_count: bank.ITEMS.length, param_count: paramRows().length });
  if (testId) {
    delete trow.created_at;
    await ctx.update('tests', trow, 'id = ?', [testId]);
  } else {
    testId = await ctx.insert('tests', trow);
  }
  if (log) log(`  آزمون #${testId} ثبت شد`, 'info');

  // params — one batched statement instead of 35 round trips (see seeds/_bulk.js)
  const pCols = ['test_id', 'code', 'level', 'parent_code', 'name', 'plain', 'color', 'weight', 'min_items',
    'max_items', 'se_threshold', 'band_confidence', 'norm_mean', 'norm_sd', 'sort'];
  const pRows = paramRows().map((p) => {
    const row = Object.assign({ test_id: testId }, p);
    return pCols.map((c) => row[c]);
  });
  await bulk(ctx, 'test_params', pCols, pRows,
    ['name', 'plain', 'color', 'min_items', 'max_items', 'se_threshold', 'band_confidence', 'norm_mean', 'norm_sd', 'sort']);

  // items — 295 rows used to be 295 separate INSERTs
  const iCols = ['test_id', 'code', 'domain', 'facet', 'facet_name', 'stem', 'keying', 'a', 'b', 'loading',
    'reserve', 'kind', 'scale', 'must_answer', 'mirror', 'words', 'min_ms', 'gloss', 'status', 'usage_count', 'created_at'];
  const iRows = bank.ITEMS.map((it) => [testId, it.code, it.domain, it.facet, it.facet_name, it.stem, it.keying,
    it.a, it.b, it.loading, it.reserve ? 1 : 0, it.kind, it.scale,
    (it.must === undefined || it.must === null) ? null : it.must, it.mirror || null, it.words, it.min_ms,
    it.gloss || null, 'active', 0, now]);
  const iRes = await bulk(ctx, 'test_items', iCols, iRows,
    ['stem', 'keying', 'a', 'b', 'loading', 'reserve', 'kind', 'scale', 'must_answer', 'mirror', 'words',
      'min_ms', 'gloss', 'facet_name']);
  const inserted = iRes.rows;
  if (log) log(`  ${inserted} آیتم بانک سوال`, 'ok');

  // norms + bands + blocks
  const nCols = ['test_id', 'param_code', 'norm_key', 'gender', 'age_band', 'mean', 'sd', 'n', 'source', 'version'];
  await bulk(ctx, 'test_norms', nCols, normRows().map((r) => [testId, r.param_code, r.norm_key, r.gender, r.age_band, r.mean, r.sd, r.n, r.source, r.version]),
    ['mean', 'sd', 'n', 'source', 'version']);
  const bCols = ['test_id', 'param_code', 'band_code', 'min_t', 'max_t', 'label', 'color', 'sort'];
  await bulk(ctx, 'test_bands', bCols, bandRows().map((r) => [testId, r.param_code, r.band_code, r.min_t, r.max_t, r.label, r.color, r.sort]),
    ['min_t', 'max_t', 'label', 'color', 'sort']);

  const cCols = ['test_id', 'param_code', 'band_code', 'audience', 'variant', 'field', 'body', 'updated_at'];
  const cRes = await bulk(ctx, 'content_blocks', cCols, blockRows().map((r) => [testId, r.param_code, r.band_code, r.audience, r.variant, r.field, r.body, now]),
    ['body', 'updated_at'], { maxPlaceholders: 200 }); // Persian bodies are long: smaller chunks than the default

  // report templates
  const tpl = [
    { code: 'full', name: 'گزارش کامل (بالینی + مراجع)', audience: 'both', is_default: 1 },
    { code: 'clinical', name: 'برگه بالینی (مخصوص متخصص)', audience: 'clinical', is_default: 0 },
    { code: 'brief', name: 'خلاصه یک‌صفحه‌ای', audience: 'client', is_default: 0 },
    { code: 'org', name: 'گزارش سازمانی (بدون جزئیات حساس)', audience: 'org', is_default: 0 }
  ];
  const tCols = ['test_id', 'code', 'name', 'audience', 'sections', 'is_default', 'created_at'];
  await bulk(ctx, 'report_templates', tCols, tpl.map((t) => [testId, t.code, t.name, t.audience, JSON.stringify(sectionsFor(t.code)), t.is_default, now]),
    ['name', 'sections', 'audience']);

  // link the test into every seeded plan
  const plans = await ctx.all('SELECT id, code FROM plans');
  const tests = await ctx.all('SELECT id, code FROM tests');
  const ptCols = ['plan_id', 'test_id', 'enabled', 'min_items', 'max_items'];
  const ptRows = [];
  for (const p of plans) {
    for (const t of tests) {
      // NB: it used to read `VALUES (?,?,1,?,?,?)` against 5 columns — a value
      // count mismatch (MySQL error 1136) that aborted the whole install.
      ptRows.push([p.id, t.id, 1, 100, p.code === 'TRIAL' ? 120 : 170]);
    }
  }
  await bulk(ctx, 'plan_tests', ptCols, ptRows, ['enabled', 'min_items', 'max_items']);
  return { testId, items: inserted };
}

function sectionsFor(code) {
  const all = ['identity', 'headline', 'validity', 'chart_radar', 'domains', 'facets', 'combinations', 'strengths', 'plan', 'questions', 'referrals', 'methodology', 'signature'];
  if (code === 'brief') return ['identity', 'headline', 'chart_radar', 'domains', 'validity_brief', 'plan'];
  if (code === 'clinical') return ['identity', 'validity', 'chart_radar', 'domains', 'facets', 'combinations', 'referrals', 'item_log', 'methodology', 'signature'];
  if (code === 'org') return ['identity', 'headline', 'chart_radar', 'domains', 'strengths', 'validity_brief'];
  return all;
}

module.exports = { name: 'neo-pir', seed, TEST_ROW, paramRows, normRows, bandRows, blockRows };
