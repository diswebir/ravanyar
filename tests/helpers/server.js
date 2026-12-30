'use strict';
const http = require('node:http');

/** Starts the real Express app on a random local port. Returns { base, close }. */
async function startApp() {
  const { app } = require('../../src/server');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { startApp };
