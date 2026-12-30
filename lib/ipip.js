'use strict';

/*
 * IPIP-NEO-300 (working Persian translation) — item order, raw scoring and labels.
 *
 * Scope rules (see docs/IPIP-ALTERNATIVE-DECISION.md):
 *  - This is an IPIP-based instrument. It is NOT the official NEO-PI-R / NEO-PI-3.
 *  - The Persian wording is an unvalidated working translation for pilot use only.
 *  - Output is limited to descriptive RAW scores. No norms, percentiles, T-scores,
 *    classifications, diagnoses or treatment recommendations are produced here.
 */

const source = require('@alheimsins/b5-costa-mccrae-300-ipip-neo-pi-r');
const faText = require('../data/ipip-neo-300-fa-working.json');

const SOURCE_ITEMS = source.getItems('en');
if (SOURCE_ITEMS.length !== 300 || faText.length !== 300) {
  throw new Error('IPIP-NEO-300 item set must contain exactly 300 ordered entries.');
}

const TEST_CODE = 'ipip-neo-300-fa-working';
const TEST_LABEL = 'IPIP-NEO-300 (ترجمهٔ کاری فارسی)';
const ITEM_COUNT = 300;
const PAGE_SIZE = 10;
const PAGE_COUNT = ITEM_COUNT / PAGE_SIZE;
const MIN_ANSWER = 1;
const MAX_ANSWER = 5;

const DOMAIN_ORDER = ['N', 'E', 'O', 'A', 'C'];
const DOMAIN_LABELS = {
  N: 'روان‌رنجوری (هیجان‌پذیری منفی)',
  E: 'برون‌گرایی',
  O: 'گشودگی به تجربه',
  A: 'توافق‌پذیری',
  C: 'وظیفه‌شناسی',
};
const FACET_LABELS = {
  N: ['اضطراب', 'خشم', 'افسردگی', 'خودآگاهی اجتماعی', 'بی‌مهاری', 'آسیب‌پذیری'],
  E: ['صمیمیت', 'جمع‌گرایی', 'جرأت‌مندی', 'سطح فعالیت', 'هیجان‌جویی', 'هیجان مثبت'],
  O: ['تخیل', 'علایق هنری', 'هیجان‌پذیری', 'ماجراجویی', 'فکری بودن', 'لیبرالیسم'],
  A: ['اعتماد', 'صراحت', 'نوع‌دوستی', 'همکاری', 'فروتنی', 'همدلی'],
  C: ['خودکارآمدی', 'نظم', 'وظیفه‌شناسی', 'تلاش برای موفقیت', 'خودانضباطی', 'احتیاط'],
};

const ANSWER_LABELS = {
  1: 'کاملاً نادرست',
  2: 'تا حدی نادرست',
  3: 'نه درست نه نادرست',
  4: 'تا حدی درست',
  5: 'کاملاً درست',
};

// Attach Persian text and metadata to each source item (source number is the stored item_no).
const byFacet = new Map();
for (const item of SOURCE_ITEMS) {
  const row = {
    sourceNum: item.num,
    keyed: item.keyed,
    domain: item.domain,
    facet: item.facet,
    text: faText[item.num - 1],
    domainLabel: DOMAIN_LABELS[item.domain],
    facetLabel: FACET_LABELS[item.domain][item.facet - 1],
  };
  const key = `${item.domain}${item.facet}`;
  if (!byFacet.has(key)) byFacet.set(key, []);
  byFacet.get(key).push(row);
}

// Deterministic presentation order: each block of 10 consecutive prompts covers 10 different facets.
// This is a pilot presentation choice, not an official or validated form order.
const facetKeys = DOMAIN_ORDER.flatMap(domain => Array.from({ length: 6 }, (_, i) => `${domain}${i + 1}`));
const ITEMS = [];
for (let round = 0; round < 10; round++) {
  for (const key of facetKeys) {
    ITEMS.push({ ...byFacet.get(key)[round], position: ITEMS.length + 1 });
  }
}

/** Returns the presented items for a 1-based page number (10 items per page). */
function itemsForPage(page) {
  const n = Number(page);
  if (!Number.isInteger(n) || n < 1 || n > PAGE_COUNT) return null;
  return ITEMS.slice((n - 1) * PAGE_SIZE, n * PAGE_SIZE);
}

function isValidAnswer(value) {
  return Number.isInteger(value) && value >= MIN_ANSWER && value <= MAX_ANSWER;
}

/**
 * Raw scoring. answerRows: [{ item_no, answer_value }] with item_no = source number (1..300).
 * Returns descriptive raw sums only.
 */
function scoreAnswers(answerRows) {
  const answers = new Map();
  for (const row of answerRows) {
    const itemNo = Number(row.item_no);
    const value = Number(row.answer_value);
    if (!Number.isInteger(itemNo) || itemNo < 1 || itemNo > ITEM_COUNT) throw new Error('Invalid item number.');
    if (!isValidAnswer(value)) throw new Error('Invalid response value.');
    answers.set(itemNo, value);
  }
  if (answers.size !== ITEM_COUNT) throw new Error('All 300 answers are required to calculate the raw profile.');

  const facetSums = new Map();
  for (const item of SOURCE_ITEMS) {
    const response = answers.get(item.num);
    const keyed = item.keyed === 'minus' ? (MAX_ANSWER + 1) - response : response;
    const key = `${item.domain}${item.facet}`;
    facetSums.set(key, (facetSums.get(key) || 0) + keyed);
  }

  const facets = [];
  const domains = [];
  for (const code of DOMAIN_ORDER) {
    const domainFacets = [];
    for (let facet = 1; facet <= 6; facet++) {
      const row = {
        code: `${code}${facet}`,
        label: FACET_LABELS[code][facet - 1],
        domainCode: code,
        raw: facetSums.get(`${code}${facet}`),
        rawMin: 10,
        rawMax: 50,
      };
      domainFacets.push(row);
      facets.push(row);
    }
    domains.push({
      code: code,
      label: DOMAIN_LABELS[code],
      raw: domainFacets.reduce((sum, f) => sum + f.raw, 0),
      rawMin: 60,
      rawMax: 300,
      facets: domainFacets,
    });
  }
  return { domains, facets, itemCount: ITEM_COUNT, metric: 'raw-score-only' };
}

module.exports = {
  ITEMS,
  ITEM_COUNT,
  PAGE_SIZE,
  PAGE_COUNT,
  TEST_CODE,
  TEST_LABEL,
  DOMAIN_ORDER,
  DOMAIN_LABELS,
  FACET_LABELS,
  ANSWER_LABELS,
  itemsForPage,
  isValidAnswer,
  scoreAnswers,
};
