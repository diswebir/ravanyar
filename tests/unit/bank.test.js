'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const bank = require('../../content/neo/item_bank.json');

describe('item bank (IPIP-NEO-300, Persian)', () => {
  test('has exactly 300 unique items with 10 per facet', () => {
    assert.equal(bank.items.length, 300);
    assert.equal(new Set(bank.items.map((i) => i.id)).size, 300);
    const perFacet = {};
    for (const it of bank.items) perFacet[it.facet] = (perFacet[it.facet] || 0) + 1;
    assert.equal(Object.keys(perFacet).length, 30);
    for (const [facet, n] of Object.entries(perFacet)) assert.equal(n, 10, facet);
  });

  test('every item has a valid key, Persian text and English source', () => {
    for (const it of bank.items) {
      assert.ok([1, -1].includes(it.key), `key of item ${it.id}`);
      assert.ok(it.text_fa && it.text_fa.length > 3, `persian text of item ${it.id}`);
      assert.ok(it.text_en && it.text_en.length > 3, `english text of item ${it.id}`);
      assert.match(it.facet, /^[NEOAC][1-6]$/);
      assert.equal(it.domain, it.facet[0]);
    }
  });

  test('five domains with six facets each', () => {
    assert.deepEqual(Object.keys(bank.domains).sort(), ['A', 'C', 'E', 'N', 'O']);
    for (const d of Object.keys(bank.domains)) {
      assert.equal(Object.keys(bank.facets).filter((f) => f[0] === d).length, 6, d);
    }
  });

  test('response scale has five labelled points', () => {
    assert.deepEqual(bank.scale.map((s) => s.value), [1, 2, 3, 4, 5]);
    for (const s of bank.scale) assert.ok(s.label_fa);
  });

  test('no patient-facing text leaks the scoring key', () => {
    const serialized = JSON.stringify(bank.scale) + bank.items.map((i) => i.text_fa).join('');
    assert.ok(!/"key"/.test(serialized));
  });
});
