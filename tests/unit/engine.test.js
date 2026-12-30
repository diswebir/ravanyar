'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/assessment/engine');
const { prng } = require('../helpers/random');
const { simulate } = require('../helpers/respondent');

describe('scoring', () => {
  test('reverse-codes negatively keyed items', () => {
    assert.equal(E.scoreValue(5, 1), 5);
    assert.equal(E.scoreValue(5, -1), 1);
    assert.equal(E.scoreValue(1, -1), 5);
    assert.equal(E.scoreValue(3, -1), 3);
  });

  test('bands follow the configured cut-offs', () => {
    assert.equal(E.bandOf(1.5), 'low');
    assert.equal(E.bandOf(3), 'mid');
    assert.equal(E.bandOf(4.2), 'high');
    assert.equal(E.bandOf(null), null);
  });

  test('summarize averages reverse-coded responses per facet and domain', () => {
    const bank = E.loadContent().bank.items;
    const n1 = bank.filter((i) => i.facet === 'N1');
    // Positively keyed items answered 5, negatively keyed answered 5 (= 1 after reversal).
    const answers = n1.map((it) => ({ item_id: it.id, response: 5, rt_ms: 3000 }));
    const s = E.summarize(answers).facets.N1;
    assert.equal(s.n, 10);
    const expected = n1.reduce((acc, it) => acc + E.scoreValue(5, it.key), 0) / n1.length;
    assert.equal(s.mean, Math.round(expected * 100) / 100);
  });
});

describe('stop rule', () => {
  const cfg = E.loadContent().cfg;
  test('needs the minimum number of items', () => {
    assert.equal(E.facetResolved({ n: 2, mean: 1, sd: 0 }, cfg), false);
  });
  test('stops when the confidence interval sits inside one band', () => {
    assert.equal(E.facetResolved({ n: 3, mean: 1.2, sd: 0 }, cfg), true);
  });
  test('keeps asking when the interval straddles a cut-off', () => {
    assert.equal(E.facetResolved({ n: 3, mean: 3, sd: 1.5 }, cfg), false);
  });
  test('stops at the maximum even if uncertain', () => {
    assert.equal(E.facetResolved({ n: 10, mean: 3, sd: 2 }, cfg), true);
  });
});

describe('adaptive item selection', () => {
  test('opens with four items per domain on four different facets', () => {
    const rng = prng(7);
    const answers = [];
    for (let i = 0; i < 20; i++) {
      const it = E.nextItem(answers, { rng });
      answers.push({ item_id: it.id, response: 3, rt_ms: 3000 });
    }
    const bank = E.loadContent().bank.items;
    const byDomain = {};
    const facets = {};
    for (const a of answers) {
      const it = bank.find((x) => x.id === a.item_id);
      byDomain[it.domain] = (byDomain[it.domain] || 0) + 1;
      (facets[it.domain] = facets[it.domain] || new Set()).add(it.facet);
    }
    for (const d of ['N', 'E', 'O', 'A', 'C']) {
      assert.equal(byDomain[d], 4, `domain ${d}`);
      assert.equal(facets[d].size, 4, `distinct facets in ${d}`);
    }
  });

  test('never repeats an item', () => {
    const answers = simulate({ seed: 11 });
    assert.equal(new Set(answers.map((a) => a.item_id)).size, answers.length);
  });

  test('interleaves domains: never asks more than four in a row from one domain', () => {
    const answers = simulate({ seed: 21 });
    const bank = E.loadContent().bank.items;
    let run = 0;
    let max = 0;
    let prev = null;
    for (const a of answers) {
      const d = bank.find((x) => x.id === a.item_id).domain;
      run = d === prev ? run + 1 : 1;
      max = Math.max(max, run);
      prev = d;
    }
    assert.ok(max <= 4, `longest same-domain run was ${max}`);
  });

  test('every facet is measured at least three times for every simulated respondent', () => {
    const facets = Object.keys(E.loadContent().bank.facets);
    for (let seed = 1; seed <= 25; seed++) {
      const answers = simulate({ seed });
      const s = E.summarize(answers).facets;
      for (const f of facets) assert.ok(s[f].n >= 3, `seed ${seed} facet ${f} n=${s[f].n}`);
    }
  });

  test('average length stays well under the hard cap', () => {
    let total = 0;
    const runs = 40;
    for (let seed = 100; seed < 100 + runs; seed++) total += simulate({ seed }).length;
    const avg = total / runs;
    assert.ok(avg > 120 && avg < 260, `average length ${avg}`);
  });
});

describe('validity indicators', () => {
  const bank = E.loadContent().bank.items;

  test('flags straight-lining', () => {
    const straight = bank.slice(0, 20).map((it) => ({ item_id: it.id, response: 3, rt_ms: 3000 }));
    assert.ok(E.validity(straight).flags.some((f) => f.code === 'straight_lining'));
  });

  test('flags acquiescence (agreeing with both keyed directions) as unreliable', () => {
    const yes = bank.slice(0, 40).map((it) => ({ item_id: it.id, response: 5, rt_ms: 3000 }));
    const v = E.validity(yes);
    assert.ok(v.flags.some((f) => f.code === 'acquiescence'));
    assert.equal(v.level, 'unreliable');
  });

  test('flags repeated focus loss from client events', () => {
    const answers = [{ item_id: 1, response: 2, rt_ms: 3000 }];
    const events = Array.from({ length: 6 }, () => ({ type: 'visibility_hidden' }));
    assert.ok(E.validity(answers, events).flags.some((f) => f.code === 'focus_loss'));
  });

  test('a normal-looking respondent is valid', () => {
    const answers = simulate({ seed: 3 });
    const v = E.validity(answers, []);
    assert.notEqual(v.level, 'unreliable');
  });
});
