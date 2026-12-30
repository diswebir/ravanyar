'use strict';

const crypto = require('crypto');

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** High-entropy URL-safe token (256 bits). Only its SHA-256 hash is stored. */
function createOpaqueToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString('base64url');
}

function hashOpaqueToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function isWellFormedToken(token) {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

/** Constant-time comparison of two strings (length-safe). */
function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/** MySQL database names: letters, digits, underscore, dollar and dash; max 64 chars. */
function validateDatabaseIdentifier(value) {
  return /^[a-zA-Z0-9_$-]{1,64}$/.test(String(value ?? ''));
}

module.exports = {
  createOpaqueToken,
  hashOpaqueToken,
  isWellFormedToken,
  safeEqual,
  validateDatabaseIdentifier,
};
