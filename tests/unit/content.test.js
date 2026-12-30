'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../../src/assessment/engine');

describe('narrative and configuration content', () => {
  const content = E.loadContent();

  test('every domain has low / mid / high narratives', () => {
    for (const d of Object.keys(content.bank.domains)) {
      for (const band of ['low', 'mid', 'high']) {
        assert.ok(content.narratives.domain[d][band], `${d}.${band}`);
      }
    }
  });

  test('scoring configuration is internally consistent', () => {
    const a = content.cfg.adaptive;
    assert.ok(a.min_items_per_facet <= a.max_items_per_facet);
    assert.ok(a.max_total_items >= 30 * a.min_items_per_facet);
    assert.ok(content.cfg.bands.low_upper < content.cfg.bands.high_lower);
  });

  test('Persian UI fonts are bundled locally (no external requests)', () => {
    for (const f of ['Vazirmatn-Regular.woff2', 'Vazirmatn-Medium.woff2', 'Vazirmatn-Bold.woff2']) {
      assert.ok(fs.existsSync(path.join(__dirname, '..', '..', 'public', 'fonts', f)), f);
    }
  });
});
