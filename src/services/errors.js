'use strict';

/** Errors that are safe to show to the user (validation, permissions, business rules). */
class DomainError extends Error {
  constructor(message, code = 'DOMAIN') {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

module.exports = { DomainError };
