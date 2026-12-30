/** کمکی‌های مشترک تست‌ها: ساخت داده ساختگی بدون نیاز به دیتابیس */
'use strict';

const neoFFI = require('../src/services/neoFFI');

/** عامل‌ها با شناسه عددی (مانند جدول factors) */
function makeFactors() {
  return neoFFI.FACTORS.map((f, i) => ({ id: i + 1, code: f.slug, name: f.name }));
}

/** آیتم‌های استاندارد با شناسه عددی و کلیدگذاری، مانند جدول items */
function makeItems(factors) {
  const items = [];
  let id = 1000;
  for (const f of factors) {
    const slug = f.code;
    neoFFI.ITEMS[slug].forEach((text, i) => {
      const reverse = neoFFI.REVERSE_INDICES[slug].includes(i);
      items.push({ id: id++, factor_id: f.id, keying: reverse ? 'reverse' : 'normal' });
    });
  }
  return items;
}

/** آیتم‌های اعتبارسنجی با همان قالب کوئری patient.js */
function makeValidation() {
  return neoFFI.VALIDATION_ITEMS.map((v, i) => ({
    id: 5000 + i,
    check: v.check,
    expected: v.expected,
    relatedFactor: v.relatedFactor,
  }));
}

/** پاسخ‌گوی شبیه‌سازی‌شده: مقدار مشخص بر اساس تابع (item) */
function simulateValue(item, rnd, mode) {
  if (mode === 'uniform') return 2;
  if (item.check === 'attention') return 4;
  if (item.check === 'attention2') return 1;
  if (item.check === 'honesty') return 1;
  if (item.check === 'consistency_a' || item.check === 'consistency_b') return 3;
  return Math.floor(rnd() * 5);
}

/** مولد عدد تصادفی قابل تکرار (LCG) */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

module.exports = { makeFactors, makeItems, makeValidation, simulateValue, seeded };
