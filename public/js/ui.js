/* xses — رفتارهای کوچک رابط (بدون onclick درون HTML؛ سازگار با CSP). */
(function () {
  'use strict';
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-print],[data-back]') : null;
    if (!t) return;
    if (t.hasAttribute('data-print')) {
      e.preventDefault();
      window.print();
      return;
    }
    if (t.hasAttribute('data-back')) {
      if (window.history.length > 1) {
        e.preventDefault();
        window.history.back();
      }
    }
  });
})();
