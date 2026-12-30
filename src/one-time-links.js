'use strict';

/**
 * Holds a freshly created invitation URL for a few minutes so the staff member can see the QR once.
 * Kept in process memory only: raw tokens are never written to the database or session store.
 */
const TTL_MS = 5 * 60 * 1000;
const links = new Map();

function key(sessionId, invitationId) {
  return `${sessionId}:${invitationId}`;
}

function remember(sessionId, invitationId, url) {
  prune();
  links.set(key(sessionId, invitationId), { url, expiresAt: Date.now() + TTL_MS });
}

/** Returns the URL once, then removes it. */
function take(sessionId, invitationId) {
  const k = key(sessionId, invitationId);
  const entry = links.get(k);
  links.delete(k);
  if (!entry || entry.expiresAt < Date.now()) return null;
  return entry.url;
}

function prune() {
  const now = Date.now();
  for (const [k, v] of links) if (v.expiresAt < now) links.delete(k);
}

module.exports = { remember, take, TTL_MS };
