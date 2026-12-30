'use strict';

const { DomainError } = require('./services/errors');
const { setFlash } = require('./auth');

/** Wraps an async route so rejections reach the error handler. */
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Runs a mutating action. Domain errors become a flash message and a redirect;
 * anything else goes to the generic error handler.
 */
async function runAction(req, res, action, { success, failRedirect, successRedirect }) {
  try {
    const result = await action();
    if (success) setFlash(req, 'success', success);
    return res.redirect(typeof successRedirect === 'function' ? successRedirect(result) : successRedirect);
  } catch (err) {
    if (err instanceof DomainError) {
      setFlash(req, 'error', err.message);
      return res.redirect(failRedirect);
    }
    throw err;
  }
}

/** Returns a positive integer route parameter, or null. */
function idParam(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

module.exports = { asyncRoute, runAction, idParam };
