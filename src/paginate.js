'use strict';
function pageOf(query, perPage = 25) {
  const page = Math.max(1, Math.min(100000, parseInt(query.page, 10) || 1));
  return { page, perPage, offset: (page - 1) * perPage };
}

function pageCount(total, perPage) {
  return Math.max(1, Math.ceil(Number(total || 0) / perPage));
}

module.exports = { pageOf, pageCount };
