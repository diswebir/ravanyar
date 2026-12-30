/**
 * packages.js — قواعد بسته‌های مراکز (یک مرکز در هر لحظه یک بسته فعال دارد)
 *
 *  - سقف بیمار: تعداد بیمارانی که از زمان واگذاری بسته (granted_at) ثبت شده‌اند
 *  - دسترسی آزمون: فقط آزمون‌های فهرست‌شده در بسته و فعال‌بودن آزمون
 *  - انقضا: expires_at یا غیرفعال‌شدن توسط ابرمدیر
 */
'use strict';

const { query, queryOne } = require('../db/pool');

/** بسته فعال مرکز (یا null) */
async function getActivePackage(centerId) {
  const row = await queryOne(
    `SELECT cp.id AS assignment_id, cp.granted_at, cp.expires_at,
            p.id AS package_id, p.name AS package_name, p.test_ids,
            COALESCE(cp.max_patients_override, p.max_patients) AS quota
       FROM center_packages cp
       JOIN packages p ON p.id = cp.package_id
      WHERE cp.center_id = ? AND cp.is_active = 1 AND p.is_active = 1
        AND (cp.expires_at IS NULL OR cp.expires_at > NOW())
      ORDER BY cp.id DESC LIMIT 1`,
    [centerId]
  );
  if (!row) return null;
  const ids = parseJsonCol(row.test_ids, []);
  row.test_id_list = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
  row.quota = Number(row.quota);
  return row;
}

/** آزمون‌های قابل‌دسترس مرکز (از بسته فعال) */
async function getCoveredTests(centerId) {
  const pkg = await getActivePackage(centerId);
  if (!pkg || !pkg.test_id_list.length) return [];
  const placeholders = pkg.test_id_list.map(() => '?').join(',');
  return query(
    `SELECT id, code, title FROM tests WHERE is_active = 1 AND id IN (${placeholders}) ORDER BY id`,
    pkg.test_id_list
  );
}

/** تعداد بیماران ثبت‌شده در دوره بسته فعال */
async function getQuotaUsage(centerId, pkg) {
  if (!pkg) return { used: 0, quota: 0, left: 0 };
  const row = await queryOne(
    `SELECT COUNT(*) AS c FROM patients WHERE center_id = ? AND created_at >= ?`,
    [centerId, pkg.granted_at]
  );
  const used = Number(row ? row.c : 0);
  return { used, quota: pkg.quota, left: Math.max(0, pkg.quota - used) };
}

module.exports = { getActivePackage, getCoveredTests, getQuotaUsage };
