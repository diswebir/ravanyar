'use strict';
// Command-line diagnostics (for hosts where you do have a terminal):  node scripts/doctor.js
require('../src/config').loadEnv();
const { runHealth } = require('../src/services/health');
const db = require('../src/db');

(async () => {
  const { checks, summary } = await runHealth();
  for (const c of checks) {
    const mark = c.level === 'ok' ? 'OK   ' : c.level === 'warn' ? 'WARN ' : 'ERROR';
    console.log(`[${mark}] ${c.label}: ${c.detail}`);
  }
  console.log(`\nerrors: ${summary.error}, warnings: ${summary.warn}`);
  await db.close();
  process.exit(summary.error ? 1 : 0);
})();
