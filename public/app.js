/* روان‌سنج · رفتارهای کوچک سمت مرورگر. هیچ اسکریپت inline وجود ندارد (CSP: script-src 'self'). */
(function () {
  'use strict';

  // Confirm destructive or irreversible actions: <form data-confirm="...">
  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (form && form.dataset && form.dataset.confirm) {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    }
  });

  // Print / save-as-PDF buttons
  document.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-print]') : null;
    if (target) {
      event.preventDefault();
      window.print();
      return;
    }
    var copyBtn = event.target.closest ? event.target.closest('[data-copy]') : null;
    if (copyBtn) {
      var source = document.querySelector(copyBtn.getAttribute('data-copy'));
      if (!source || !navigator.clipboard) return;
      navigator.clipboard.writeText(source.textContent.trim()).then(function () {
        var original = copyBtn.textContent;
        copyBtn.textContent = 'کپی شد ✓';
        setTimeout(function () { copyBtn.textContent = original; }, 1800);
      });
    }
  });

  // Live progress on the test pages: count answered questions as the participant chooses.
  var questions = document.querySelectorAll('.question');
  if (questions.length) {
    var answeredHere = function () {
      var n = 0;
      questions.forEach(function (q) {
        if (q.querySelector('input[type=radio]:checked')) {
          n += 1;
          q.classList.add('is-answered');
        } else {
          q.classList.remove('is-answered');
        }
      });
      var label = document.querySelector('.take-page-hint');
      if (label) label.textContent = 'در این صفحه ' + n + ' از ' + questions.length + ' عبارت پاسخ داده‌اید.';
    };
    document.addEventListener('change', function (event) {
      if (event.target && event.target.type === 'radio') answeredHere();
    });
    answeredHere();
  }
})();
