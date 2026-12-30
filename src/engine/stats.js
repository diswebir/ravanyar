'use strict';

/**
 * نمره‌ی T و بازه‌ی اطمینان برای مجموعه‌ای از پاسخ‌های (معکوس‌شده) ۱ تا ۵.
 * sdFloor: کف انحراف معیار. بدون آن، پاسخ‌های کاملاً یکنواخت (sd=0) دقت کاذب می‌سازند
 * و آزمون زودتر از موعد برای آن حوزه تمام می‌شود.
 */
function tStats(values, normMean, normSd, z = 1.96, sdFloor = 0) {
  const n = values.length;
  if (n === 0) {
    return { n: 0, mean: null, sd: null, se: null, t: null, tSe: null, ciLow: null, ciHigh: null, level: 'uncertain' };
  }
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sampleSd = n > 1 ? Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0;
  const sd = sampleSd;
  const sdEff = Math.max(sampleSd, sdFloor);
  const se = sdEff / Math.sqrt(n);
  const t = 50 + (10 * (mean - normMean)) / normSd;
  const tSe = (10 * se) / normSd;
  const ciLow = t - z * tSe;
  const ciHigh = t + z * tSe;
  return { n, mean, sd, se, t, tSe, ciLow, ciHigh, level: levelOf(t) };
}

function levelOf(t) {
  if (t === null || t === undefined || Number.isNaN(t)) return 'uncertain';
  if (t < 45) return 'low';
  if (t > 55) return 'high';
  return 'mid';
}

module.exports = { tStats, levelOf };
