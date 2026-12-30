'use strict';

/*
 * Entry point. Works on cPanel "Node.js Application" (Passenger sets PORT) and locally.
 * Run:  npm start   (or: PORT=3000 node server.js)
 */

const config = require('./src/config');
const state = require('./src/state');
const { createApp } = require('./src/app');
const { connectDatabase } = require('./src/bootstrap');
const { SwitchableStore } = require('./src/session-store');

async function main() {
  config.ensureStorage();
  const store = new SwitchableStore();
  const app = createApp({ store });

  let saved = null;
  try {
    saved = config.loadConfig();
  } catch (err) {
    console.error('storage/config.json is unreadable:', err.message);
  }
  if (saved) {
    try {
      await connectDatabase(saved, store);
      console.log('Database connected.');
    } catch (err) {
      console.error('Database connection failed:', err.code || err.message);
    }
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => {
    console.log(`روان‌سنج listening on port ${port} (installed: ${Boolean(state.config)})`);
  });
}

main().catch(err => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
