/**
 * analytics.js — گزارش‌ها و تحلیل
 *  - گزارش تفصیلی هر جلسه (فقط مرکز مالک یا ابرمدیر)
 *  - فهرست گزارش‌ها با جداسازی مرکز
 *  - داشبورد تحلیلی مرکز (میانگین‌ها، توزیع سطوح، جلسات پرچم‌دار)
 */
'use strict';

const express = require('express');
const { query, queryOne } = require('../db/pool');
const { requireLogin, requireCenterStaff, canAccessCenter } = require('../middleware/auth');
const scoring = require('../services/scoring');

const router = express.Router();

/** خواندن ستون JSON (mysql2 خودش تجزیه می‌کند؛ رشته هم پذیرفته است) */
function parseJson(s, def) {
  return parseJsonCol(s, def);
}

/** warnings در نسخه جدید {items, validity} و در نسخه قدیم آرایه است */
function splitWarnings(raw) {
  const v = parseJson(raw, null);
  if (Array.isArray(v)) return { items: v, validity: null };
  if (v && typeof v === 'object') return { items: v.items || [], validity: v.validity || null };
  return { items: [], validity: null };
}

/* ============ گزارش یک جلسه ============ */

router.get('/report/:sessionId', requireLogin, async (req, res) => {
  try {
    const row = await queryOne(
      `SELECT r.*, s.token, s.created_at AS session_date, s.flag_count AS session_flags,
              s.registered_at, s.started_at, s.completed_at,
              p.full_name AS patient_name, p.national_code, p.gender, p.birth_year,
              t.title AS test_title, c.name AS center_name, s.patient_snapshot
         FROM reports r
         JOIN exam_sessions s ON s.id = r.session_id
         LEFT JOIN patients p ON p.id = r.patient_id
         LEFT JOIN tests t ON t.id = r.test_id
         LEFT JOIN centers c ON c.id = r.center_id
        WHERE r.session_id = ?`,
      [req.params.sessionId]
    );
    if (!row) return res.status(404).render('error', { title: 'یافت نشد', message: 'گزارش مورد نظر وجود ندارد.' });
    if (!canAccessCenter(req.session.user, row.center_id)) {
      return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'این گزارش متعلق به مرکز شما نیست.' });
    }

    const factors = await query(`SELECT id, code, name, description FROM factors WHERE test_id = ? ORDER BY position`, [row.test_id]);
    const scores = parseJson(row.scores, {});
    const confidence = parseJson(row.confidence, {});
    const { items: warnings, validity } = splitWarnings(row.warnings);
    const snapshot = parseJson(row.patient_snapshot, {}) || {};

    const chart = factors.map((f) => {
      const s = scores[f.id] || {};
      return {
        code: f.code,
        name: f.name,
        description: f.description,
        relative: s.relative ?? null,
        raw: s.raw ?? null,
        level: s.level || null,
        label: s.label || '—',
        sd: s.sd ?? null,
        answered: s.answered || 0,
        confidence: Math.round((Number(confidence[f.id]) || 0) * 100),
      };
    });

    const finalValidity = validity || (warnings.length === 0
      ? { status: 'valid', label: 'معتبر' }
      : warnings.length === 1
        ? { status: 'questionable', label: 'نیازمند بررسی' }
        : { status: 'invalid', label: 'نامعتبر — تفسیر با احتیاط' });

    res.render('analytics/report', {
      title: 'گزارش تفصیلی آزمون',
      report: {
        ...row,
        reg_name: snapshot.full_name || row.patient_name || '—',
        reg_age: snapshot.age || null,
        reg_gender: snapshot.gender || row.gender || null,
        reg_education: snapshot.education || null,
        overall_score: row.overall_score,
        overall_confidence: Math.round(Number(row.overall_confidence) * 100),
      },
      chart,
      warnings,
      validity: finalValidity,
      methodNote: scoring.METHOD_NOTE,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/* ============ فهرست گزارش‌ها ============ */

router.get('/', requireLogin, async (req, res) => {
  try {
    const u = req.session.user;
    const isSuper = u.role === 'super_admin';
    let where = '';
    const params = [];
    let selectedCenter = null;
    if (!isSuper) {
      if (!u.center_id) return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'حساب شما به مرکزی متصل نیست.' });
      where = 'WHERE r.center_id = ?';
      params.push(u.center_id);
    } else if (req.query.center_id) {
      selectedCenter = Number(req.query.center_id) || null;
      if (selectedCenter) { where = 'WHERE r.center_id = ?'; params.push(selectedCenter); }
    }
    const reports = await query(
      `SELECT r.id, r.session_id, r.overall_score, r.overall_confidence, r.warnings_count, r.flag_count, r.created_at,
              p.full_name AS patient_name, t.title AS test_title, c.name AS center_name
         FROM reports r
         LEFT JOIN patients p ON p.id = r.patient_id
         LEFT JOIN tests t ON t.id = r.test_id
         LEFT JOIN centers c ON c.id = r.center_id
         ${where}
        ORDER BY r.id DESC LIMIT 300`,
      params
    );
    const centers = isSuper ? await query(`SELECT id, name FROM centers ORDER BY name`) : [];
    res.render('analytics/list', {
      title: 'گزارش‌ها', reports, centers, selectedCenter, isSuper,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/* ============ داشبورد تحلیلی مرکز ============ */

router.get('/dashboard', requireCenterStaff, async (req, res) => {
  try {
    const cid = Number(req.session.user.center_id);
    const reports = await query(
      `SELECT r.scores, r.overall_score, r.overall_confidence, r.warnings_count, r.flag_count, r.test_id
         FROM reports r WHERE r.center_id = ? ORDER BY r.id DESC LIMIT 2000`,
      [cid]
    );
    const factors = reports.length
      ? await query(`SELECT id, code, name FROM factors WHERE test_id = ? ORDER BY position`, [reports[0].test_id])
      : [];

    const total = reports.length;
    const withWarnings = reports.filter((r) => r.warnings_count > 0).length;
    const avgScore = total ? reports.reduce((s, r) => s + Number(r.overall_score), 0) / total : null;
    const avgConf = total ? reports.reduce((s, r) => s + Number(r.overall_confidence), 0) / total : null;

    const byFactor = factors.map((f) => {
      const vals = reports
        .map((r) => parseJson(r.scores, {})[f.id])
        .filter((s) => s && s.relative !== null && s.relative !== undefined)
        .map((s) => Number(s.relative));
      const levels = { low: 0, mid: 0, high: 0 };
      vals.forEach((v) => { levels[scoring.levelOf(v).level] += 1; });
      return {
        code: f.code,
        name: f.name,
        n: vals.length,
        avg: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null,
        levels,
      };
    });

    const recentFlags = await query(
      `SELECT s.id, p.full_name, s.flag_count, s.created_at
         FROM exam_sessions s LEFT JOIN patients p ON p.id = s.patient_id
        WHERE s.center_id = ? AND s.flag_count >= 3
        ORDER BY s.flag_count DESC, s.id DESC LIMIT 10`,
      [cid]
    );

    res.render('analytics/dashboard', {
      title: 'داشبورد تحلیلی',
      totals: {
        total,
        withWarnings,
        avgScore: avgScore === null ? null : Math.round(avgScore * 10) / 10,
        avgConf: avgConf === null ? null : Math.round(avgConf * 100),
      },
      byFactor,
      recentFlags,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

module.exports = router;
