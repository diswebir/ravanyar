'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ipip = require('../../lib/ipip');
const source = require('@alheimsins/b5-costa-mccrae-300-ipip-neo-pi-r').getItems('en');

function answersWith(valueFor) {
  return Array.from({ length: 300 }, (_, i) => ({ item_no: i + 1, answer_value: valueFor(source[i]) }));
}

test('item set has 300 unique items mapped to source numbers 1..300', () => {
  assert.equal(ipip.ITEMS.length, 300);
  const nums = ipip.ITEMS.map(i => i.sourceNum).sort((a, b) => a - b);
  assert.deepEqual(nums, Array.from({ length: 300 }, (_, i) => i + 1));
  assert.deepEqual(ipip.ITEMS.map(i => i.position), Array.from({ length: 300 }, (_, i) => i + 1));
});

test('every block of 10 consecutive prompts covers 10 different facets', () => {
  for (let block = 0; block < 30; block++) {
    const facets = new Set(ipip.ITEMS.slice(block * 10, block * 10 + 10).map(i => `${i.domain}${i.facet}`));
    assert.equal(facets.size, 10, `block ${block + 1}`);
  }
});

test('pagination helper returns 10 items for pages 1..30 and null outside', () => {
  assert.equal(ipip.PAGE_COUNT, 30);
  for (let p = 1; p <= 30; p++) assert.equal(ipip.itemsForPage(p).length, 10);
  assert.equal(ipip.itemsForPage(0), null);
  assert.equal(ipip.itemsForPage(31), null);
  assert.equal(ipip.itemsForPage('abc'), null);
  assert.equal(ipip.itemsForPage(1.5), null);
});

test('answer validation accepts only integers 1..5', () => {
  for (const v of [1, 2, 3, 4, 5]) assert.equal(ipip.isValidAnswer(v), true);
  for (const v of [0, 6, 2.5, '3', null, undefined, NaN]) assert.equal(ipip.isValidAnswer(v), false, String(v));
});

test('all-neutral answers give 180 for every domain (30 facets x 10 items x 3 mid-scale)', () => {
  const scores = ipip.scoreAnswers(answersWith(() => 3));
  for (const d of scores.domains) {
    assert.equal(d.raw, 180, d.code);
    assert.equal(d.facets.length, 6);
    for (const f of d.facets) assert.equal(f.raw, 30, f.code);
  }
});

test('negative-keyed items are reversed: maximum agreement with minus items scores low', () => {
  // Plus items answered 5, minus items answered 5 -> minus items reversed to 1.
  const scores = ipip.scoreAnswers(answersWith(item => 5));
  const expectedOne = source.reduce((acc, item) => {
    const key = `${item.domain}${item.facet}`;
    acc[key] = (acc[key] || 0) + (item.keyed === 'minus' ? 1 : 5);
    return acc;
  }, {});
  for (const f of scores.facets) assert.equal(f.raw, expectedOne[f.code], f.code);
});

test('raw score bounds are reported with each facet and domain', () => {
  const scores = ipip.scoreAnswers(answersWith(() => 5));
  for (const f of scores.facets) {
    assert.equal(f.rawMin, 10);
    assert.equal(f.rawMax, 50);
  }
  for (const d of scores.domains) {
    assert.equal(d.rawMin, 60);
    assert.equal(d.rawMax, 300);
  }
});

test('scoring refuses incomplete or invalid answer sets', () => {
  const full = answersWith(() => 3);
  assert.throws(() => ipip.scoreAnswers(full.slice(0, 299)), /All 300 answers/);
  const withBad = answersWith(() => 3);
  withBad[0].answer_value = 9;
  assert.throws(() => ipip.scoreAnswers(withBad), /Invalid response value/);
  const withBadItem = answersWith(() => 3);
  withBadItem[0].item_no = 301;
  assert.throws(() => ipip.scoreAnswers(withBadItem), /Invalid item number/);
});

test('output is descriptive raw data only: no norms, percentiles or classifications', () => {
  const scores = ipip.scoreAnswers(answersWith(() => 4));
  assert.equal(scores.metric, 'raw-score-only');
  const serialised = JSON.stringify(scores);
  for (const forbidden of ['percentile', 'tscore', 't-score', 'norm', 'classification', 'diagnos']) {
    assert.equal(serialised.toLowerCase().includes(forbidden), false, forbidden);
  }
});

test('labels are complete and Persian', () => {
  assert.equal(Object.keys(ipip.ANSWER_LABELS).length, 5);
  assert.equal(ipip.DOMAIN_ORDER.length, 5);
  for (const code of ipip.DOMAIN_ORDER) {
    assert.equal(ipip.FACET_LABELS[code].length, 6);
    assert.match(ipip.DOMAIN_LABELS[code], /[\u0600-\u06FF]/);
  }
  assert.match(ipip.TEST_LABEL, /ترجمهٔ کاری/);
});
