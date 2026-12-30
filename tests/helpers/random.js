'use strict';
/** Deterministic PRNG (LCG) so simulations are reproducible across runs. */
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
module.exports = { prng };
