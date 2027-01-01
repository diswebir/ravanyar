'use strict';
const db = require('../db');
const config = require('../config');

async function getSettings() {
  const def = {
    clinic_name: config.loadConfig().clinicName || config.DEFAULT_CLINIC.name,
    clinic_phone: '',
    clinic_address: '',
    token_ttl_hours: '72',
    default_proctor_mode: 'standard',
    completion_message: config.DEFAULT_CLINIC.completionMessage,
  };
  if (!db.hasPool()) return def;
  try {
    const rows = await db.query('SELECT skey, svalue FROM settings');
    const out = { ...def };
    for (const r of rows) out[r.skey] = r.svalue;
    return out;
  } catch (_) {
    return def;
  }
}

async function setSetting(key, value) {
  await db.upsertSetting(key, value);
}

module.exports = { getSettings, setSetting };
