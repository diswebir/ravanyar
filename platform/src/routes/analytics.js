/**
 * analytics.js — تحلیل و آنالیتیکس (گزارش‌ها و بینش‌های حرفه‌ای)
 * - گزارش تفصیلی هر جلسه (نمودار پارامترها، اطمینان، هشدارها)
 * - فهرست گزارش‌های مرکز (با جداسازی)
 * - داشبورد آماری مرکز
 * - خروجی چاپی/PDF‌مآب (print stylesheet)
 */
'use strict';

const express = require('express');

const { query, queryOne } = require('../db/pool');
const { requireLogin, requireCenterStaff, injectCenterScope } = require('../middleware/auth');

const router = express.Router();

/* ============ گزارش یک جلسه (برای مرکز خودش) ============ */

router.get('/report/:sessionId', requireLogin, injectCenterScope, async (req, res) => {
  try {
    const report = await queryOne(
      `SELECT r.*, s.token, s.created_at AS session_date, s.flag_count,
              p.full_name AS patient_name, p.national_code, p.gender, p.birth_year,
              t.title AS test_title, c.name AS center_name,
              JSON_UNQUOTE(JSON_EXTRACT(s.patient_snapshot, '$.full_name')) AS reg_name,
              CAST(JSON_EXTRACT(s.patient_snapshot, '$.age') AS UNSIGNED) AS reg_age,
              JSON_UNQUOTE(JSON_EXTRACT(s.patient_snapshot, '$.gender')) AS reg_gender,
              JSON_UNQUOTE(JSON_EXTRACT(s.patient_snapshot, '$.education')) AS reg_education
       FROM reports r
       JOIN exam_sessions s ON s.id = r.session_id
       LEFT JOIN patients p ON p.id = r.patient_id
       LEFT JOIN tests t ON t.id = r.test_id
       LEFT JOIN centers c ON c.id = r.center_id
       WHERE r.session_id = ?`,
      [req.params.sessionId]
    );
    if (!report) return res.status(404).render('error', { title: 'یافت نشد', message: 'گزارش یافت نشد.' });

    // جداسازی داده‌ها: مرکز فقط گزارش‌های خودش را ببیند
    const u = req.session.user;
    if (u.role !== 'super_admin' && Number(report.center_id) !== Number(u.center_id)) {
      return res.status(403).render('error', { title: 'دسترسی غیرمجاز', message: 'این گزارش متعلق به مرکز شما نیست.' });
    }

    const factors = await query(`SELECT id, code, name, description FROM factors WHERE test_id = ? ORDER BY position`, [report.test_id]);
    const scores = safeParse(report.scores, {});
    const confidence = safeParse(report.confidence, {});
    const warnings = safeParse(report.warnings, []);

    // ساخت آرایه نمودار
    const chart = factors.map((f) => ({
      code: f.code,
      name: f.name,
      norm: scores[f.id] ? scores[f.id].norm : 0,
      level: scores[f.id] ? scores[f.id].level : 'mid',
      label: scores[f.id] ? scores[f.id].label : '—',
      confidence: confidence[f.id] !== undefined ? Math.round(confidence[f.id] * 100) : 0,
      answered: scores[f.id] ? scores[f.id].answered : 0,
    }));

    res.render('analytics/report', {
      title: 'گزارش تفصیلی آزمون',
      report,
      chart,
      warnings,
      scores,
      user: req.session.user,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

function safeParse(s, def) {
  try { return s ? JSON.parse(s) : def; } catch (_) { return def; }
}

/* ============ فهرست گزارش‌های مرکز ============ */

router.get('/', requireLogin, injectCenterScope, async (req, res) => {
  try {
    const u = req.session.user;
    const isSuper = u.role === 'super_admin';
    const cid = req.centerScope;

    let where = '';
    const params = [];
    if (!isSuper) {
      where = 'WHERE s.center_id = ?';
      params.push(u.center_id);
    } else if (cid) {
      where = 'WHERE s.center_id = ?';
      params.push(cid);
    }

    const reports = await query(
      `SELECT r.id, r.session_id, r.overall_score, r.overall_confidence, r.warnings_count, r.flag_count, r.created_at,
              p.full_name AS patient_name, t.title AS test_title, c.name AS center_name
       FROM reports r
       JOIN exam_sessions s ON s.id = r.session_id
       LEFT JOIN patients p ON p.id = r.patient_id
       LEFT JOIN tests t ON t.id = r.test_id
       LEFT JOIN centers c ON c.id = r.center_id
       ${where}
       ORDER BY r.id DESC LIMIT 200`,
      params
    );

    const centers = isSuper ? await query(`SELECT id, name FROM centers ORDER BY name`) : [];

    res.render('analytics/list', {
      title: 'گزارش‌ها و تحلیل‌ها',
      reports,
      centers,
      selectedCenter: cid || null,
      isSuper,
      user: req.session.user,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

/* ============ داشبورد آماری مرکز ============ */

router.get('/dashboard', requireCenterStaff, injectCenterScope, async (req, res) => {
  const cid = Number(req.session.user.center_id);
  try {
    const [totals, byLevel, avgConf, recentFlags] = await Promise.all([
      query(
        `SELECT COUNT(*) total,
                SUM(CASE WHEN r.warnings_count > 0 THEN 1 ELSE 0 END) with_warnings,
                AVG(r.overall_score) avg_score,
                AVG(r.overall_confidence) avg_conf
         FROM reports r JOIN exam_sessions s ON s.id = r.session_id WHERE s.center_id = ?`,
        [cid]
      ),
      query(
        `SELECT f.code, f.name,
                AVG(CAST(JSON_UNQUOTE(JSON_EXTRACT(r.scores, CONCAT('$."', f.id, '".norm'))) AS DECIMAL(5,2))) AS avg_norm,
                COUNT(*) AS n
         FROM reports r
         JOIN exam_sessions s ON s.id = r.session_id
         JOIN factors f ON f.test_id = r.test_id
         WHERE s.center_id = ?
         GROUP BY f.id, f.code, f.name, f.position
         ORDER BY f.position`,
        [cid]
      ),
      query(
        `SELECT AVG(r.overall_confidence) c FROM reports r JOIN exam_sessions s ON s.id = r.session_id WHERE s.center_id = ?`,
        [cid]
      ),
      query(
        `SELECT s.id, p.full_name, s.flag_count, s.created_at
         FROM exam_sessions s LEFT JOIN patients p ON p.id = s.patient_id
         WHERE s.center_id = ? AND s.flag_count >= 3
         ORDER BY s.flag_count DESC LIMIT 10`,
        [cid]
      ),
    ]);

    res.render('analytics/dashboard', {
      title: 'داشبورد تحلیلی مرکز',
      totals: totals[0],
      byLevel,
      avgConf: avgConf[0].c ? Math.round(avgConf[0].c * 100) : 0,
      recentFlags,
      user: req.session.user,
    });
  } catch (e) {
    console.error(e);
    res.status(500).render('error', { title: 'خطا', message: 'خطای داخلی سرور.' });
  }
});

module.exports = router;
