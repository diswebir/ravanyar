'use strict';

/** Process-wide runtime state. Set by the installer or at boot; read by routes. */
const state = {
  config: null,
  pool: null,
  store: null,
};

module.exports = state;
