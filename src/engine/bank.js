'use strict';
const { domains, facets } = require('../../data/neo_items');
const { validityItems } = require('../../data/validity_items');

/**
 * بانک آیتم‌ها (یک بار ساخته و کش می‌شود).
 * آیتم domain: { id: "N1-03", domain, facet, key: +1|-1, text, text_en, review }
 * آیتم کنترل اعتبار: { id: "V-I1", domain: "V", facet: "VAL", key: 0, kind, pair, text }
 */
const cache = new Map();

function build(includeReview) {
  const items = [];
  for (const [facetCode, facet] of Object.entries(facets)) {
    if (facet.review && !includeReview) continue;
    facet.items.forEach(([sign, fa, en], idx) => {
      items.push({
        id: `${facetCode}-${String(idx + 1).padStart(2, '0')}`,
        domain: facet.domain,
        facet: facetCode,
        key: sign === '+' ? 1 : -1,
        text: fa,
        text_en: en,
        review: !!facet.review,
      });
    });
  }
  for (const v of validityItems) {
    items.push({ id: v.id, domain: 'V', facet: 'VAL', key: 0, kind: v.kind, pair: v.pair || null, text: v.text, review: false });
  }
  return items;
}

/** آیتم‌های بانک (شامل کنترل اعتبار)؛ includeReview فقط آیتم‌های حساس فرهنگی را اضافه می‌کند. */
function buildBank({ includeReview = false } = {}) {
  const k = includeReview ? 'review' : 'default';
  if (!cache.has(k)) cache.set(k, build(includeReview));
  return cache.get(k);
}

function itemMap(includeReview = false) {
  const k = includeReview ? 'review-map' : 'default-map';
  if (!cache.has(k)) {
    const m = new Map();
    for (const it of buildBank({ includeReview })) m.set(it.id, it);
    cache.set(k, m);
  }
  return cache.get(k);
}

/** فقط آیتم‌های حوزه‌ها (بدون کنترل اعتبار). */
function domainItems(includeReview = false) {
  return buildBank({ includeReview }).filter((i) => i.domain !== 'V');
}

function isValidityId(id) {
  return typeof id === 'string' && id.startsWith('V-');
}

function domainFacetMeta(includeReview = false) {
  const out = {};
  for (const [code, facet] of Object.entries(facets)) {
    if (facet.review && !includeReview) continue;
    out[code] = { domain: facet.domain, fa: facet.fa, en: facet.en };
  }
  return out;
}

module.exports = { buildBank, itemMap, domainItems, isValidityId, domainFacetMeta, domains, facets };
