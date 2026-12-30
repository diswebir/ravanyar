/* xses client helpers — no inline scripts (CSP). Anti-cheat is a deterrent and a signal;
   the server enforces all rules. */
(function () {
  'use strict';

  // 1) Confirm dialogs on forms with data-confirm.
  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    var msg = form && form.getAttribute && form.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) ev.preventDefault();
  });

  // 2) Print button.
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-action="print"]') : null;
    if (t) window.print();
  });

  var body = document.body;
  var eventUrl = body && body.getAttribute('data-event-url');
  var answerForm = document.getElementById('answer-form');

  // 3) Test page only: focus / clipboard events, shortcuts, double-submit lock.
  if (eventUrl) {
    var csrfInput = document.querySelector('input[name="_csrf"]');
    var lastSent = {};

    var send = function (type) {
      // Throttle identical events so a flapping tab does not flood the server.
      var now = Date.now();
      if (lastSent[type] && now - lastSent[type] < 1000) return;
      lastSent[type] = now;
      try {
        fetch(eventUrl, {
          method: 'POST',
          credentials: 'same-origin',
          keepalive: true,
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfInput ? csrfInput.value : '' },
          body: JSON.stringify({ type: type }),
        });
      } catch (e) { /* offline: nothing to do */ }
    };

    document.addEventListener('visibilitychange', function () {
      send(document.visibilityState === 'hidden' ? 'visibility_hidden' : 'visibility_visible');
    });
    window.addEventListener('blur', function () { send('window_blur'); });
    ['copy', 'cut', 'paste'].forEach(function (name) {
      document.addEventListener(name, function (ev) { ev.preventDefault(); send(name); });
    });
    document.addEventListener('contextmenu', function (ev) { ev.preventDefault(); send('contextmenu'); });

    document.addEventListener('keydown', function (ev) {
      var key = (ev.key || '').toLowerCase();
      if ((ev.ctrlKey || ev.metaKey) && ['c', 'v', 'x', 'u', 's', 'p', 'a'].indexOf(key) !== -1) ev.preventDefault();
      // Keys 1–5 choose an answer, as a convenience for keyboard users.
      if (answerForm && /^[1-5]$/.test(key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        var btn = answerForm.querySelector('button[data-key="' + key + '"]');
        if (btn) btn.click();
      }
    });

    // Lock answers once one is sent, so a double tap cannot submit twice.
    if (answerForm) {
      answerForm.addEventListener('submit', function () {
        // Defer: disabling now would drop the chosen answer from the submitted form data.
        setTimeout(function () {
          Array.prototype.forEach.call(answerForm.querySelectorAll('button'), function (b) { b.disabled = true; });
        }, 0);
      });
    }
  }
})();
