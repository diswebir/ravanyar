'use strict';
const db = require('../db');

const TESTS = { ipip_neo_300: 'آزمون شخصیت IPIP-NEO (۳۰۰ سؤال)' };

async function listPlans() {
  return (await db.query('SELECT * FROM plans ORDER BY active DESC, id')).map((p) => ({ ...p, tests: JSON.parse(p.tests_json) }));
}

function appErr(msg, status = 400) {
  const e = new Error(msg);
  e.status = status;
  e.expose = true;
  return e;
}

async function createPlan({ name, price, maxPatients, durationDays, tests }) {
  if (!name) throw appErr('نام پلن الزامی است.');
  if (!tests.length) throw appErr('حداقل یک آزمون برای پلن انتخاب کنید.');
  const r = await db.query('INSERT INTO plans (name, price_toman, max_patients, duration_days, tests_json) VALUES (?,?,?,?,?)',
    [name, price, maxPatients, durationDays, JSON.stringify(tests)]);
  return r.insertId;
}

/** Activates a plan for a center (manual payment). The previous active subscription is cancelled. */
async function activateSubscription({ centerId, planId, paymentRef }) {
  return db.tx(async (t) => {
    const plan = await t.one('SELECT * FROM plans WHERE id = ? AND active = 1', [planId]);
    if (!plan) throw appErr('پلن نامعتبر است.');
    const center = await t.one('SELECT id FROM centers WHERE id = ?', [centerId]);
    if (!center) throw appErr('مرکز نامعتبر است.');
    await t.query("UPDATE subscriptions SET status='cancelled' WHERE center_id=? AND status='active'", [centerId]);
    const starts = new Date();
    const ends = new Date(starts.getTime() + plan.duration_days * 86400e3);
    const r = await t.query(`INSERT INTO subscriptions (center_id, plan_id, starts_at, ends_at, patients_quota, tests_json, payment_ref)
      VALUES (?,?,?,?,?,?,?)`, [centerId, planId, starts, ends, plan.max_patients, plan.tests_json, paymentRef || null]);
    return r.insertId;
  });
}

async function activeSubscription(centerId) {
  const s = await db.one(`SELECT * FROM subscriptions WHERE center_id = ? AND status = 'active' AND ends_at > NOW()
    ORDER BY id DESC LIMIT 1`, [centerId]);
  if (!s) return null;
  return { ...s, tests: JSON.parse(s.tests_json), remaining: s.patients_quota - s.patients_used };
}

module.exports = { TESTS, appErr, listPlans, createPlan, activateSubscription, activeSubscription };
