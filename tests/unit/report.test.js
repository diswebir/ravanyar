'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildReport, percentileFor } = require('../../src/assessment/report');
const { simulate } = require('../helpers/respondent');

describe('percentiles', () => {
  test('returns null without norms', () => {
    assert.equal(percentileFor('N', 3, { scales: {} }), null);
  });
  test('maps the mean to 50 and higher values above 50', () => {
    const norms = { scales: { N: { mean: 3, sd: 0.5 } } };
    assert.equal(percentileFor('N', 3, norms), 50);
    assert.ok(percentileFor('N', 4, norms) > 75);
  });
});

describe('buildReport', () => {
  test('contains five domains, thirty facets, validity, and the disclaimer', () => {
    const answers = simulate({ seed: 5 });
    const r = buildReport({ answers, events: [], patient: { name: 'تست', age: 30, gender: 'female' } });
    assert.equal(r.domains.length, 5);
    assert.equal(r.domains.reduce((n, d) => n + d.facets.length, 0), 30);
    assert.equal(r.items_answered, answers.length);
    assert.equal(r.norms_status, 'pending');
    assert.ok(r.disclaimer_fa.length > 20);
    assert.ok(['valid', 'review', 'unreliable'].includes(r.validity.level));
  });

  test('every facet has a quality statement and a score between 0 and 100', () => {
    const r = buildReport({ answers: simulate({ seed: 9 }) });
    for (const d of r.domains) {
      assert.ok(d.score_0_100 >= 0 && d.score_0_100 <= 100);
      for (const f of d.facets) {
        assert.ok(f.quality === 'sufficient' || f.quality === 'limited');
        assert.ok(f.quality_fa);
      }
    }
  });

  test('is JSON-serialisable (it is stored as JSON)', () => {
    const r = buildReport({ answers: simulate({ seed: 13 }) });
    assert.deepEqual(JSON.parse(JSON.stringify(r)).domains.length, 5);
  });
});
