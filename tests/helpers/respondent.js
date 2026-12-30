'use strict';
const E = require('../../src/assessment/engine');
const { prng } = require('./random');

/**
 * Simulates a respondent with a fixed trait profile (1..5 per facet) answering the
 * adaptive test. Returns the answers in order, exactly like the server stores them.
 */
function simulate({ seed = 1, profile = null, noise = 1.1 } = {}) {
  const rng = prng(seed);
  const facets = Object.keys(E.loadContent().bank.facets);
  const p = profile || Object.fromEntries(facets.map((f) => [f, 1 + rng() * 4]));
  const answers = [];
  let it;
  while ((it = E.nextItem(answers, { rng }))) {
    const raw = Math.min(5, Math.max(1, Math.round(p[it.facet] + (rng() - 0.5) * 2 * noise)));
    answers.push({ item_id: it.id, response: it.key === 1 ? raw : 6 - raw, rt_ms: 3000 });
    if (answers.length > 300) throw new Error('engine did not stop');
  }
  return answers;
}

module.exports = { simulate };
