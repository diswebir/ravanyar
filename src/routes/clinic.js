'use strict';
const fs = require('fs');
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const config = require('../config');
const { checkCsrf, hashPassword, passwordError, randomToken, sha256, encryptText } = require('../security');
const { requireAuth, requireRole, canViewReports, flash } = require('../middleware/auth');
const { destroyUserSessions } = require('../sessionStore');
const { audit } = require('../services/audit');
const { getSettings, setSetting } = require('../services/settings');
const { EFF_STATUS, createAssessmentForClient, getAssessmentLink } = require('../services/assessments');
const { summarizeEvents } = require('../services/proctor');
const { DOMAINS, DOMAIN_ORDER, FACETS, BY_CODE, TOTAL_NEO_ITEMS } = require('../assessment/items');
const { analyzeCouple } = require('../assessment/couple');
const { buildIndividualNarrative } = require('../assessment/clinicalNarrative');
const { toCsv } = require('../utils/csv');
const { LIKERT, normalizeIranPhone } = require('../utils/format');
const pkg = require('../../package.json');

const router = express.Router();
const toInt = (v) => parseInt(v, 10) || 0;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.get('/', (req, res) => {
  if (!req.user) return res.redirect('/login');
  return res.redirect('/dashboard');
});

router.use(requireAuth);

// ---------- داشبورد اصلی کلینیک ----------
router.get('/dashboard', async (req, res, next) => {
  try {
    const allowReports = canViewReports(req.user);
    const tz = config.loadConfig().timezone || 'Asia/Tehran';
    const kpiRow = await db.one(`SELECT
        (SELECT COUNT(*) FROM clients) AS clients_total,
        (SELECT COUNT(*) FROM couples WHERE status != 'archived') AS couples_total,
        (SELECT COUNT(*) FROM couples WHERE status = 'completed') AS couples_done,
        (SELECT COUNT(*) FROM assessments WHERE status = 'completed') AS completed_total,
        (SELECT COUNT(*) FROM assessments WHERE status = 'in_progress') AS in_progress_total,
        (SELECT COUNT(*) FROM assessments WHERE status = 'pending' AND expires_at >= NOW()) AS pending_total,
        (SELECT COUNT(*) FROM assessments WHERE status = 'pending' AND expires_at < NOW()) AS expired_total,
        (SELECT COUNT(*) FROM assessments WHERE status IN ('pending','in_progress') AND (status = 'in_progress' OR expires_at >= NOW())) AS open_total,
        (SELECT COUNT(*) FROM assessments WHERE status = 'completed' AND validity_status IN ('caution','invalid')) AS flagged_total`);
    const kpi = {
      ...kpiRow,
      clients_total: Number(kpiRow.clients_total) || 0,
      couples_total: Number(kpiRow.couples_total) || 0,
      couples_done: Number(kpiRow.couples_done) || 0,
      completed_total: Number(kpiRow.completed_total) || 0,
      in_progress_total: Number(kpiRow.in_progress_total) || 0,
      pending_total: Number(kpiRow.pending_total) || 0,
      expired_total: Number(kpiRow.expired_total) || 0,
      open_total: Number(kpiRow.open_total) || 0,
      flagged_total: allowReports ? (Number(kpiRow.flagged_total) || 0) : 0,
    };

    const statusStats = {
      completed: kpi.completed_total,
      inProgress: kpi.in_progress_total,
      pending: kpi.pending_total,
      expired: kpi.expired_total,
      total: kpi.completed_total + kpi.in_progress_total + kpi.pending_total + kpi.expired_total,
    };

    const nowMs = Date.now();
    // روند ۱۴ روز گذشته (دسته‌بندی ایمن در JS با منطقه زمانی کلینیک — سازگار با MySQL و SQLite)
    const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const dayLabelFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: tz, day: 'numeric', month: 'short' });
    const todayLabel = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date(nowMs));

    const trendMap = new Map();
    const trend14 = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(nowMs - i * 86400000);
      const key = dayKeyFmt.format(d);
      const bucket = { key, label: dayLabelFmt.format(d), issued: 0, completed: 0, isToday: i === 0 };
      trendMap.set(key, bucket);
      trend14.push(bucket);
    }
    const sinceDate = new Date(nowMs - 15 * 86400000);
    const sinceParam = db.isSqlite() ? `${sinceDate.toISOString().slice(0, 19)}Z` : sinceDate;
    const trendRows = await db.query(
      'SELECT created_at, completed_at, status FROM assessments WHERE created_at >= ? OR completed_at >= ?',
      [sinceParam, sinceParam]
    );
    let issuedTotal = 0;
    let completedTotal = 0;
    for (const r of trendRows) {
      if (r.created_at) {
        const cd = new Date(r.created_at);
        if (Number.isFinite(cd.getTime())) {
          const b = trendMap.get(dayKeyFmt.format(cd));
          if (b) { b.issued += 1; issuedTotal += 1; }
        }
      }
      if (r.status === 'completed' && r.completed_at) {
        const md = new Date(r.completed_at);
        if (Number.isFinite(md.getTime())) {
          const b = trendMap.get(dayKeyFmt.format(md));
          if (b) { b.completed += 1; completedTotal += 1; }
        }
      }
    }
    const trendSummary = { issuedTotal, completedTotal };

    // آزمون‌های در حال انجام و منتظر شروع (سقف ۴ کارت برای توازن ستون‌ها)
    const activeRaw = await db.query(`
      SELECT a.id, a.status, ${EFF_STATUS} AS eff_status, a.answered_count, a.revision_count, a.tab_switches, a.proctor_score,
             a.proctor_mode, a.couple_id, a.partner_slot, a.created_at, a.started_at, a.expires_at,
             c.id AS client_id, c.full_name, c.phone
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      WHERE a.status IN ('pending','in_progress') AND (a.status = 'in_progress' OR a.expires_at >= NOW())
      ORDER BY (a.status = 'in_progress') DESC, a.id DESC
      LIMIT 4`);
    const active = activeRaw.map((a) => {
      const expMs = a.expires_at ? new Date(a.expires_at).getTime() : NaN;
      const hoursLeft = Number.isFinite(expMs) ? Math.max(0, Math.round((expMs - nowMs) / 3600000)) : null;
      return { ...a, hoursLeft };
    });

    const expiringRaw = await db.query(`
      SELECT a.id, a.expires_at, c.full_name
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      WHERE a.status = 'pending' AND a.expires_at >= NOW()
      ORDER BY a.expires_at ASC
      LIMIT 30`);
    const expiringSoon = expiringRaw
      .map((a) => {
        const expMs = a.expires_at ? new Date(a.expires_at).getTime() : NaN;
        const hoursLeft = Number.isFinite(expMs) ? Math.max(0, Math.round((expMs - nowMs) / 3600000)) : null;
        return { ...a, hoursLeft };
      })
      .filter((a) => a.hoursLeft !== null && a.hoursLeft <= 24)
      .slice(0, 5);

    const recentCompleted = await db.query(`
      SELECT a.id, a.completed_at, a.validity_status, a.couple_id, a.locked_at, a.revision_count,
             c.id AS client_id, c.full_name, c.gender, c.age
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      WHERE a.status = 'completed'
      ORDER BY a.completed_at DESC, a.id DESC
      LIMIT 5`);
    if (!allowReports) {
      for (const r of recentCompleted) r.validity_status = null;
    }

    const recentCouples = await db.query(`
      SELECT cp.id, cp.title, cp.status, cp.created_at,
             c1.full_name AS p1_name, c2.full_name AS p2_name,
             a1.status AS p1_status, a1.answered_count AS p1_answered, a1.result_json AS p1_result_json,
             a2.status AS p2_status, a2.answered_count AS p2_answered, a2.result_json AS p2_result_json
      FROM couples cp
      JOIN clients c1 ON c1.id = cp.partner1_client_id
      JOIN clients c2 ON c2.id = cp.partner2_client_id
      LEFT JOIN assessments a1 ON a1.id = (SELECT MAX(x.id) FROM assessments x WHERE x.couple_id = cp.id AND x.partner_slot = 1)
      LEFT JOIN assessments a2 ON a2.id = (SELECT MAX(y.id) FROM assessments y WHERE y.couple_id = cp.id AND y.partner_slot = 2)
      ORDER BY cp.id DESC
      LIMIT 4`);
    for (const cp of recentCouples) {
      cp.ready = cp.p1_status === 'completed' && cp.p2_status === 'completed';
      cp.harmony = null;
      if (allowReports && cp.ready && cp.p1_result_json && cp.p2_result_json) {
        try {
          const comp = analyzeCouple(JSON.parse(cp.p1_result_json), JSON.parse(cp.p2_result_json), cp.p1_name, cp.p2_name);
          cp.harmony = { score: comp.overallScore, label: comp.overallLabel };
        } catch (_) {
          cp.harmony = null;
        }
      }
      delete cp.p1_result_json;
      delete cp.p2_result_json;
    }

    // توزیع اعتبار آزمون‌های تکمیل‌شده (فقط برای مدیر و روان‌شناس)
    let validityStats = null;
    if (allowReports) {
      const vRow = await db.one(`SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN validity_status = 'valid' THEN 1 ELSE 0 END) AS valid_n,
        SUM(CASE WHEN validity_status = 'caution' THEN 1 ELSE 0 END) AS caution_n,
        SUM(CASE WHEN validity_status = 'invalid' THEN 1 ELSE 0 END) AS invalid_n,
        SUM(CASE WHEN locked_at IS NOT NULL THEN 1 ELSE 0 END) AS locked_n
        FROM assessments WHERE status = 'completed'`);
      const total = Number(vRow.total) || 0;
      const validN = Number(vRow.valid_n) || 0;
      const cautionN = Number(vRow.caution_n) || 0;
      const invalidN = Number(vRow.invalid_n) || 0;
      const lockedN = Number(vRow.locked_n) || 0;
      validityStats = {
        total, validN, cautionN, invalidN, lockedN,
        validPct: total ? Math.round((validN / total) * 100) : 0,
        cautionPct: total ? Math.round((cautionN / total) * 100) : 0,
        invalidPct: total ? Math.round((invalidN / total) * 100) : 0,
      };
    }

    const recentAudit = req.user.role === 'admin'
      ? await db.query(`
          SELECT l.id, l.action, l.target, l.created_at, u.full_name AS actor_name
          FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id
          ORDER BY l.id DESC LIMIT 6`)
      : [];

    res.render('clinic/dashboard', {
      title: 'داشبورد کلینیک',
      todayLabel,
      kpi,
      statusStats,
      trend14,
      trendSummary,
      active,
      expiringSoon,
      recentCompleted,
      recentCouples,
      validityStats,
      recentAudit,
      totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

// ---------- مراجعین ----------
router.get('/clients', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    // Bug #10: پاک‌سازی الگوی جست‌وجو به‌صورت سازگار با MySQL و SQLite
    const like = `%${q}%`;
    const page = Math.max(1, toInt(req.query.page) || 1);
    const perPage = 20;
    const offset = (page - 1) * perPage;

    const totalRow = await db.one(
      "SELECT COUNT(*) AS n FROM clients WHERE (? = '' OR full_name LIKE ? OR phone LIKE ? OR occupation LIKE ?)",
      [q, like, like, like]
    );
    const total = Number(totalRow.n) || 0;
    const clients = await db.query(`
      SELECT c.*, a.id AS last_assess_id, ${EFF_STATUS} AS last_status,
             a.answered_count AS last_answered, a.validity_status AS last_validity, a.completed_at AS last_completed_at
      FROM clients c
      LEFT JOIN assessments a ON a.id = (SELECT MAX(a2.id) FROM assessments a2 WHERE a2.client_id = c.id)
      WHERE (? = '' OR c.full_name LIKE ? OR c.phone LIKE ? OR c.occupation LIKE ?)
      ORDER BY c.id DESC
      LIMIT ? OFFSET ?`, [q, like, like, like, perPage, offset]);

    res.render('clinic/clients', {
      title: 'مدیریت مراجعین',
      clients,
      q,
      pager: { page, pages: Math.max(1, Math.ceil(total / perPage)), total },
      totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

router.post('/clients', checkCsrf, async (req, res, next) => {
  try {
    const b = req.body || {};
    const fullName = String(b.full_name || '').trim().slice(0, 160);
    if (fullName.length < 2) {
      flash(req, 'error', 'نام و نام خانوادگی مراجع باید حداقل ۲ حرف باشد.');
      return res.redirect('/clients');
    }
    const gender = ['female', 'male', 'other'].includes(b.gender) ? b.gender : null;
    const age = b.age ? Math.max(12, Math.min(105, toInt(b.age))) : null;
    const phone = String(b.phone || '').trim().slice(0, 40) || null;
    const education = String(b.education || '').trim().slice(0, 100) || null;
    const marital = String(b.marital_status || '').trim().slice(0, 60) || null;
    const occupation = String(b.occupation || '').trim().slice(0, 120) || null;
    const notes = String(b.notes || '').trim().slice(0, 1500) || null;
    const createQr = b.create_qr !== 'no';

    const r = await db.query(
      `INSERT INTO clients (full_name, phone, gender, age, education, marital_status, occupation, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [fullName, phone, gender, age, education, marital, occupation, notes, req.user.id]
    );
    const clientId = r.insertId;
    await audit(req, 'client.create', { target: `client:${clientId}` });

    if (createQr) {
      const a = await createAssessmentForClient({
        clientId,
        createdBy: req.user.id,
        orderMode: b.order_mode === 'sequential' ? 'sequential' : 'interleaved',
        proctorMode: b.proctor_mode === 'strict' ? 'strict' : 'standard',
      });
      await audit(req, 'assessment.create', { target: `assessment:${a.id}` });
      flash(req, 'ok', 'پرونده مراجع ثبت و کد QR آزمون ساخته شد.');
      return res.redirect(`/assessments/${a.id}`);
    }
    flash(req, 'ok', 'پرونده مراجع با موفقیت ثبت شد.');
    return res.redirect(`/clients/${clientId}`);
  } catch (err) { next(err); }
});

router.get('/clients/:id', async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const allowReports = canViewReports(req.user);
    const client = await db.one('SELECT * FROM clients WHERE id = ?', [id]);
    if (!client) return res.status(404).render('error', { title: 'یافت نشد', message: 'پرونده مراجع پیدا نشد.' });
    const assessments = await db.query(
      `SELECT a.id, a.status, ${EFF_STATUS} AS eff_status, a.answered_count, a.revision_count, a.tab_switches,
              a.proctor_mode, a.order_mode, a.validity_status, a.couple_id, a.partner_slot,
              a.expires_at, a.created_at, a.completed_at, a.locked_at
       FROM assessments a WHERE a.client_id = ? ORDER BY a.id DESC`,
      [id]
    );
    if (!allowReports) {
      for (const a of assessments) a.validity_status = null;
    }
    const couples = await db.query(
      `SELECT cp.id, cp.title, cp.status, cp.created_at,
              c1.full_name AS p1_name, c2.full_name AS p2_name,
              a1.status AS p1_status, a1.result_json AS p1_result_json,
              a2.status AS p2_status, a2.result_json AS p2_result_json
       FROM couples cp
       JOIN clients c1 ON c1.id = cp.partner1_client_id
       JOIN clients c2 ON c2.id = cp.partner2_client_id
       LEFT JOIN assessments a1 ON a1.id = (SELECT MAX(x.id) FROM assessments x WHERE x.couple_id = cp.id AND x.partner_slot = 1)
       LEFT JOIN assessments a2 ON a2.id = (SELECT MAX(y.id) FROM assessments y WHERE y.couple_id = cp.id AND y.partner_slot = 2)
       WHERE cp.partner1_client_id = ? OR cp.partner2_client_id = ?
       ORDER BY cp.id DESC`,
      [id, id]
    );
    for (const cp of couples) {
      cp.ready = cp.p1_status === 'completed' && cp.p2_status === 'completed';
      cp.harmony = null;
      if (allowReports && cp.ready && cp.p1_result_json && cp.p2_result_json) {
        try {
          const comp = analyzeCouple(JSON.parse(cp.p1_result_json), JSON.parse(cp.p2_result_json), cp.p1_name, cp.p2_name);
          cp.harmony = { score: comp.overallScore, label: comp.overallLabel };
        } catch (_) {
          cp.harmony = null;
        }
      }
      delete cp.p1_result_json;
      delete cp.p2_result_json;
    }
    res.render('clinic/client-detail', {
      title: client.full_name,
      record: client,
      assessments,
      couples,
      totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

router.post('/clients/:id/edit', checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const b = req.body || {};
    const fullName = String(b.full_name || '').trim().slice(0, 160);
    if (fullName.length < 2) {
      flash(req, 'error', 'نام مراجع معتبر نیست.');
      return res.redirect(`/clients/${id}`);
    }
    const gender = ['female', 'male', 'other'].includes(b.gender) ? b.gender : null;
    const age = b.age ? Math.max(12, Math.min(105, toInt(b.age))) : null;
    const r = await db.query(
      `UPDATE clients SET full_name = ?, phone = ?, gender = ?, age = ?, education = ?, marital_status = ?, occupation = ?, notes = ?
       WHERE id = ?`,
      [
        fullName,
        String(b.phone || '').trim().slice(0, 40) || null,
        gender,
        age,
        String(b.education || '').trim().slice(0, 100) || null,
        String(b.marital_status || '').trim().slice(0, 60) || null,
        String(b.occupation || '').trim().slice(0, 120) || null,
        String(b.notes || '').trim().slice(0, 1500) || null,
        id,
      ]
    );
    if (!r.affectedRows) {
      flash(req, 'error', 'پرونده مراجع مورد نظر پیدا نشد.');
      return res.redirect('/clients');
    }
    await audit(req, 'client.update', { target: `client:${id}` });
    flash(req, 'ok', 'اطلاعات مراجع ذخیره شد.');
    res.redirect(`/clients/${id}`);
  } catch (err) { next(err); }
});

router.post('/clients/:id/assessments', checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const client = await db.one('SELECT id FROM clients WHERE id = ?', [id]);
    if (!client) return res.status(404).render('error', { title: 'یافت نشد', message: 'پرونده مراجع پیدا نشد.' });
    const a = await createAssessmentForClient({
      clientId: id,
      createdBy: req.user.id,
      orderMode: req.body.order_mode === 'sequential' ? 'sequential' : 'interleaved',
      proctorMode: req.body.proctor_mode === 'strict' ? 'strict' : 'standard',
    });
    await audit(req, 'assessment.create', { target: `assessment:${a.id}` });
    flash(req, 'ok', 'دعوت و QR جدید برای مراجع ساخته شد.');
    res.redirect(`/assessments/${a.id}`);
  } catch (err) { next(err); }
});

router.post('/clients/:id/delete', requireRole('admin'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const r = await db.query('DELETE FROM clients WHERE id = ?', [id]);
    if (r.affectedRows) {
      await audit(req, 'client.delete', { target: `client:${id}` });
      flash(req, 'ok', 'پرونده مراجع و تمام آزمون‌های مرتبط حذف شد.');
    } else {
      flash(req, 'error', 'پرونده مراجع پیدا نشد.');
    }
    res.redirect('/clients');
  } catch (err) { next(err); }
});

// ---------- آزمون‌ها و QR (با جست‌وجو، فیلتر اعتبار و صفحه‌بندی) ----------
router.get('/assessments', async (req, res, next) => {
  try {
    const allowReports = canViewReports(req.user);
    const status = String(req.query.status || '').trim();
    const validity = allowReports ? String(req.query.validity || '').trim() : '';
    const q = String(req.query.q || '').trim().slice(0, 100);
    const validStatuses = ['pending', 'in_progress', 'completed', 'expired', 'cancelled'];
    const validities = ['valid', 'caution', 'invalid'];

    const statusWhereParts = [];
    const statusWhereParams = [];
    if (validities.includes(validity)) {
      statusWhereParts.push('a.validity_status = ?');
      statusWhereParams.push(validity);
    }
    if (q) {
      statusWhereParts.push('(c.full_name LIKE ? OR c.phone LIKE ?)');
      statusWhereParams.push(`%${q}%`, `%${q}%`);
    }
    const statusWhere = statusWhereParts.length ? `WHERE ${statusWhereParts.join(' AND ')}` : '';
    const statusCountRow = await db.one(`
      SELECT COUNT(*) AS all_n,
             SUM(CASE WHEN (${EFF_STATUS}) = 'pending' THEN 1 ELSE 0 END) AS pending_n,
             SUM(CASE WHEN (${EFF_STATUS}) = 'in_progress' THEN 1 ELSE 0 END) AS in_progress_n,
             SUM(CASE WHEN (${EFF_STATUS}) = 'completed' THEN 1 ELSE 0 END) AS completed_n,
             SUM(CASE WHEN (${EFF_STATUS}) = 'expired' THEN 1 ELSE 0 END) AS expired_n
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      ${statusWhere}`, statusWhereParams);
    const statusCounts = {
      all: Number(statusCountRow.all_n) || 0,
      pending: Number(statusCountRow.pending_n) || 0,
      in_progress: Number(statusCountRow.in_progress_n) || 0,
      completed: Number(statusCountRow.completed_n) || 0,
      expired: Number(statusCountRow.expired_n) || 0,
    };

    let validityCounts = null;
    if (allowReports) {
      const valWhereParts = [];
      const valWhereParams = [];
      if (validStatuses.includes(status)) {
        valWhereParts.push(`(${EFF_STATUS}) = ?`);
        valWhereParams.push(status);
      }
      if (q) {
        valWhereParts.push('(c.full_name LIKE ? OR c.phone LIKE ?)');
        valWhereParams.push(`%${q}%`, `%${q}%`);
      }
      const valWhere = valWhereParts.length ? `WHERE ${valWhereParts.join(' AND ')}` : '';
      const valCountRow = await db.one(`
        SELECT SUM(CASE WHEN a.validity_status IN ('valid', 'caution', 'invalid') THEN 1 ELSE 0 END) AS all_n,
               SUM(CASE WHEN a.validity_status = 'valid' THEN 1 ELSE 0 END) AS valid_n,
               SUM(CASE WHEN a.validity_status = 'caution' THEN 1 ELSE 0 END) AS caution_n,
               SUM(CASE WHEN a.validity_status = 'invalid' THEN 1 ELSE 0 END) AS invalid_n
        FROM assessments a
        JOIN clients c ON c.id = a.client_id
        ${valWhere}`, valWhereParams);
      validityCounts = {
        all: Number(valCountRow.all_n) || 0,
        valid: Number(valCountRow.valid_n) || 0,
        caution: Number(valCountRow.caution_n) || 0,
        invalid: Number(valCountRow.invalid_n) || 0,
      };
    }

    const parts = [];
    const params = [];
    if (validStatuses.includes(status)) {
      parts.push(`(${EFF_STATUS}) = ?`);
      params.push(status);
    }
    if (validities.includes(validity)) {
      parts.push('a.validity_status = ?');
      params.push(validity);
    }
    if (q) {
      parts.push('(c.full_name LIKE ? OR c.phone LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    const where = parts.length ? `WHERE ${parts.join(' AND ')}` : '';
    const page = Math.max(1, toInt(req.query.page) || 1);
    const perPage = 25;
    const offset = (page - 1) * perPage;
    const totalRow = await db.one(
      `SELECT COUNT(*) AS n FROM assessments a JOIN clients c ON c.id = a.client_id ${where}`,
      params
    );
    const total = Number(totalRow.n) || 0;
    const rows = await db.query(`
      SELECT a.id, a.status, ${EFF_STATUS} AS eff_status, a.answered_count, a.revision_count, a.tab_switches, a.proctor_score,
             a.proctor_mode, a.order_mode, a.validity_status, a.couple_id, a.partner_slot, a.locked_at,
             a.expires_at, a.started_at, a.completed_at, a.created_at,
             c.id AS client_id, c.full_name, c.phone,
             cp.title AS couple_title
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      LEFT JOIN couples cp ON cp.id = a.couple_id
      ${where}
      ORDER BY a.id DESC
      LIMIT ? OFFSET ?`, [...params, perPage, offset]);
    if (!allowReports) {
      for (const a of rows) {
        a.validity_status = null;
        a.proctor_score = null;
      }
    }
    res.render('clinic/assessments', {
      title: 'لینک‌ها و آزمون‌ها',
      rows,
      statusCounts,
      validityCounts,
      q,
      statusFilter: validStatuses.includes(status) ? status : '',
      validityFilter: validities.includes(validity) ? validity : '',
      pager: { page, pages: Math.max(1, Math.ceil(total / perPage)), total },
      totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

router.get('/assessments/:id', async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const a = await db.one(`
      SELECT a.*, ${EFF_STATUS} AS eff_status, c.full_name, c.phone, c.gender, c.age, c.education, c.occupation,
             cp.title AS couple_title
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      LEFT JOIN couples cp ON cp.id = a.couple_id
      WHERE a.id = ?`, [id]);
    if (!a) return res.status(404).render('error', { title: 'یافت نشد', message: 'آزمون مورد نظر پیدا نشد.' });

    const isLive = a.eff_status === 'pending' || a.eff_status === 'in_progress';
    const link = isLive ? getAssessmentLink(req, a) : null;
    const qr = link ? await QRCode.toDataURL(link, { margin: 1, width: 320, errorCorrectionLevel: 'M' }) : null;
    const inviteText = link
      ? `${a.full_name} عزیز،\nلینک اختصاصی آزمون شخصیت‌شناسی ${res.locals.clinicName}:\n${link}\nلطفاً با آرامش و بدون خروج از صفحه آزمون را تکمیل فرمایید.`
      : '';
    const phoneNorm = normalizeIranPhone(a.phone);
    const waLink = link ? (phoneNorm ? `https://wa.me/${phoneNorm}?text=${encodeURIComponent(inviteText)}` : `https://wa.me/?text=${encodeURIComponent(inviteText)}`) : null;
    const smsLink = link ? `sms:${phoneNorm ? `+${phoneNorm}` : ''}?body=${encodeURIComponent(inviteText)}` : null;

    const events = canViewReports(req.user)
      ? await db.query('SELECT event_type, severity, item_code, detail, created_at FROM proctor_events WHERE assessment_id = ? ORDER BY id DESC LIMIT 100', [id])
      : [];
    const proctorSummary = summarizeEvents(events);
    res.render('clinic/assessment-detail', {
      title: `آزمون ${a.full_name}`,
      a, link, qr, inviteText, waLink, smsLink, events, proctorSummary, totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

router.get('/assessments/:id/print', async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const a = await db.one(`
      SELECT a.*, ${EFF_STATUS} AS eff_status, c.full_name, c.phone, cp.title AS couple_title
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      LEFT JOIN couples cp ON cp.id = a.couple_id
      WHERE a.id = ?`, [id]);
    if (!a) return res.status(404).render('error', { title: 'یافت نشد', message: 'آزمون پیدا نشد.' });
    if (!['pending', 'in_progress'].includes(a.eff_status)) {
      flash(req, 'error', 'این آزمون لینک فعالی برای چاپ ندارد (تکمیل، لغو یا منقضی شده است).');
      return res.redirect(`/assessments/${id}`);
    }
    const link = getAssessmentLink(req, a);
    const qr = link ? await QRCode.toDataURL(link, { margin: 1, width: 380, errorCorrectionLevel: 'H' }) : null;
    res.render('clinic/qr-print', { title: 'کارت QR آزمون', a, link, qr, shell: false });
  } catch (err) { next(err); }
});

router.post('/assessments/:id/regenerate', checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const settings = await getSettings();
    const ttl = Number(settings.token_ttl_hours) || 72;
    const token = randomToken(24);
    const expiresAt = db.isSqlite()
      ? db.hoursFromNowIso(ttl)
      : new Date(Date.now() + Math.max(1, Math.min(720, ttl)) * 3600 * 1000);
    // Bug #27: پاک‌سازی کامل قفل دستگاه و وضعیت قبلی هنگام بازتولید QR
    const r = await db.query(
      `UPDATE assessments
       SET token_hash = ?, token_enc = ?, status = 'pending', expires_at = ?,
           device_hash = NULL, started_at = NULL, last_seen_at = NULL, current_code = NULL, current_shown_at = NULL
       WHERE id = ? AND status IN ('pending','expired')`,
      [sha256(token), encryptText(token), expiresAt, id]
    );
    if (r.affectedRows) {
      await audit(req, 'assessment.regenerate', { target: `assessment:${id}` });
      flash(req, 'ok', 'کد QR جدید تولید و لینک قبلی باطل شد.');
    } else {
      flash(req, 'error', 'فقط آزمون‌های شروع‌نشده یا منقضی‌شده قابل بازتولید هستند.');
    }
    res.redirect(`/assessments/${id}`);
  } catch (err) { next(err); }
});

router.post('/assessments/:id/cancel', checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const r = await db.query(
      "UPDATE assessments SET status = 'cancelled', token_enc = NULL WHERE id = ? AND status IN ('pending','expired')",
      [id]
    );
    if (r.affectedRows) {
      await audit(req, 'assessment.cancel', { target: `assessment:${id}` });
      flash(req, 'ok', 'لینک آزمون با موفقیت لغو شد.');
    } else {
      flash(req, 'error', 'آزمون در حال انجام یا تکمیل‌شده قابل لغو نیست.');
    }
    res.redirect(`/assessments/${id}`);
  } catch (err) { next(err); }
});

// ---------- گزارش گرافیکی فردی (فقط مدیر و روان‌شناس) ----------
router.get('/reports/:id', requireRole('admin', 'psychologist'), async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const a = await db.one(`
      SELECT a.*, c.full_name, c.phone, c.gender, c.age, c.education, c.marital_status, c.occupation,
             u.full_name AS locked_by_name, cp.title AS couple_title
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      LEFT JOIN users u ON u.id = a.locked_by
      LEFT JOIN couples cp ON cp.id = a.couple_id
      WHERE a.id = ? AND a.status = 'completed'`, [id]);
    if (!a || !a.result_json) {
      return res.status(404).render('error', { title: 'گزارش آماده نیست', message: 'این آزمون هنوز تکمیل نشده است.' });
    }
    const result = JSON.parse(a.result_json);
    const events = await db.query(
      'SELECT event_type, severity, item_code, detail, created_at FROM proctor_events WHERE assessment_id = ? ORDER BY id DESC LIMIT 120',
      [id]
    );
    const rawResp = await db.query(
      'SELECT seq, item_code, item_kind, choice, rt_ms FROM responses WHERE assessment_id = ? ORDER BY seq ASC',
      [id]
    );
    const answerSheet = rawResp.map((r) => {
      const it = BY_CODE.get(r.item_code);
      const opt = LIKERT[Number(r.choice)];
      const isNeo = r.item_kind === 'neo' && it;
      const keyed = isNeo ? (it.reverse ? 4 - Number(r.choice) : Number(r.choice)) : null;
      const attOk = !isNeo && it ? Number(r.choice) === it.expected : null;
      return {
        seq: r.seq,
        num: it && it.num ? it.num : null,
        code: r.item_code,
        kind: r.item_kind,
        domain: it && it.domain ? it.domain : 'ATT',
        facet: it && it.facet ? it.facet : 'کنترل',
        text: it ? it.text : r.item_code,
        choice: Number(r.choice),
        choiceLabel: opt ? `${opt.code}: ${opt.label}` : String(r.choice),
        reverse: isNeo ? Boolean(it.reverse) : false,
        keyed,
        attOk,
        rtMs: Number(r.rt_ms) || 0,
      };
    });

    const summaryLines = [
      `خلاصه گزارش آزمون NEO · ${a.full_name}`,
      `وضعیت اعتبار: ${res.locals.labels.validity[result.validity.status] || result.validity.status}`,
      '',
      ...result.domains.map((d) => `• ${d.name} (${d.code}): ${d.score} از ${d.maxScore} — ${d.bandLabel} (بازه ${d.bandRange})`),
      '',
      'محورهای پیشنهادی گفت‌وگو:',
      ...result.talkingPoints.map((tp, idx) => `${idx + 1}. ${tp}`),
    ];

    res.render('clinic/report', {
      title: `گزارش تحلیلی · ${a.full_name}`,
      a,
      result,
      events,
      answerSheet,
      summaryCopyText: summaryLines.join('\n'),
      domainsMeta: DOMAINS,
      printMode: req.query.print === '1',
    });
  } catch (err) { next(err); }
});

// تحلیل جامع بالینی فردی (متن قاعده‌محور آماده چاپ)
router.get('/reports/:id/analysis', requireRole('admin', 'psychologist'), async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const a = await db.one(`
      SELECT a.id, a.couple_id, a.completed_at, a.psychologist_note, a.result_json, c.full_name, c.gender, c.age
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      WHERE a.id = ? AND a.status = 'completed'`, [id]);
    if (!a || !a.result_json) {
      return res.status(404).render('error', { title: 'تحلیل آماده نیست', message: 'این آزمون هنوز تکمیل نشده است.' });
    }
    const narrative = buildIndividualNarrative(JSON.parse(a.result_json), a.full_name);
    delete a.result_json;
    res.render('clinic/analysis', {
      title: `تحلیل بالینی جامع · ${a.full_name}`,
      a,
      n: narrative,
      generatedAt: new Date(),
      printMode: req.query.print === '1',
    });
  } catch (err) { next(err); }
});

router.post('/reports/:id/note', requireRole('admin', 'psychologist'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const a = await db.one('SELECT id, status, locked_at FROM assessments WHERE id = ?', [id]);
    if (!a || a.status !== 'completed') {
      flash(req, 'error', 'این آزمون هنوز تکمیل نشده است.');
      return res.redirect('/assessments');
    }
    if (a.locked_at) {
      flash(req, 'error', 'این گزارش قفل شده است و قابل ویرایش نیست.');
      return res.redirect(`/reports/${id}`);
    }
    const note = String(req.body.psychologist_note || '').trim().slice(0, 5000);
    await db.query("UPDATE assessments SET psychologist_note = ? WHERE id = ? AND status = 'completed'", [note, id]);
    await audit(req, 'assessment.note', { target: `assessment:${id}` });
    flash(req, 'ok', 'یادداشت بالینی با موفقیت ذخیره شد.');
    res.redirect(`/reports/${id}`);
  } catch (err) { next(err); }
});

router.post('/reports/:id/lock', requireRole('admin', 'psychologist'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const r = await db.query(
      "UPDATE assessments SET locked_at = NOW(), locked_by = ? WHERE id = ? AND status = 'completed' AND locked_at IS NULL",
      [req.user.id, id]
    );
    if (!r.affectedRows) {
      flash(req, 'error', 'فقط گزارش آزمون تکمیل‌شده و باز قابل قفل کردن است.');
      return res.redirect('/assessments');
    }
    await audit(req, 'assessment.lock', { target: `assessment:${id}` });
    flash(req, 'ok', 'گزارش تأیید و قفل شد.');
    res.redirect(`/reports/${id}`);
  } catch (err) { next(err); }
});

// ---------- خروجی CSV ----------
router.get('/export.csv', requireRole('admin', 'psychologist'), async (req, res, next) => {
  try {
    const rows = await db.query(`
      SELECT a.id, a.completed_at, a.validity_status, a.tab_switches, a.proctor_score, a.result_json,
             c.full_name, c.phone, c.gender, c.age, c.education, c.marital_status, c.occupation
      FROM assessments a
      JOIN clients c ON c.id = a.client_id
      WHERE a.status = 'completed'
      ORDER BY a.id DESC LIMIT 5000`);
    const headers = [
      'شناسه آزمون', 'نام', 'تلفن', 'جنسیت', 'سن', 'تحصیلات', 'تأهل', 'شغل',
      'تاریخ تکمیل (UTC)', 'اعتبار', 'خروج از تب', 'ریسک ضدتقلب',
      ...DOMAIN_ORDER.map((dc) => `${DOMAINS[dc].name} (${dc})`),
      ...DOMAIN_ORDER.map((dc) => `باند ${dc}`),
      ...FACETS.map((f) => `${f.code} - ${f.short}`),
    ];
    const safeIso = (v) => {
      if (!v) return '';
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    };
    const body = rows.map((r) => {
      const parsed = r.result_json ? JSON.parse(r.result_json) : { domains: [], facets: [] };
      const dBy = Object.fromEntries((parsed.domains || []).map((d) => [d.code, d]));
      const fBy = Object.fromEntries((parsed.facets || []).map((f) => [f.code, f]));
      return [
        r.id, r.full_name, r.phone || '', r.gender || '', r.age || '', r.education || '', r.marital_status || '', r.occupation || '',
        safeIso(r.completed_at), r.validity_status || '', r.tab_switches || 0, r.proctor_score || 0,
        ...DOMAIN_ORDER.map((dc) => (dBy[dc] ? dBy[dc].score : '')),
        ...DOMAIN_ORDER.map((dc) => (dBy[dc] ? dBy[dc].bandLabel : '')),
        ...FACETS.map((f) => (fBy[f.code] ? fBy[f.code].score : '')),
      ];
    });
    await audit(req, 'export.csv', { meta: { rows: body.length } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ravan-clinic-results-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(toCsv(headers, body));
  } catch (err) { next(err); }
});

// ---------- مدیریت کاربران کلینیک (فقط مدیر) ----------
router.get('/staff', requireRole('admin'), async (req, res, next) => {
  try {
    const staff = await db.query('SELECT id, role, full_name, email, status, last_login_at, created_at FROM users ORDER BY id ASC');
    res.render('admin/staff', { title: 'کاربران کلینیک', staff });
  } catch (err) { next(err); }
});

router.post('/staff', requireRole('admin'), checkCsrf, async (req, res, next) => {
  try {
    const b = req.body || {};
    const fullName = String(b.full_name || '').trim().slice(0, 140);
    const email = String(b.email || '').trim().toLowerCase().slice(0, 190);
    const role = ['admin', 'psychologist', 'secretary'].includes(b.role) ? b.role : 'secretary';
    const pwErr = passwordError(b.password);
    if (!fullName || !EMAIL_RE.test(email) || pwErr) {
      flash(req, 'error', pwErr || 'نام و ایمیل معتبر الزامی است.');
      return res.redirect('/staff');
    }
    if (await db.one('SELECT id FROM users WHERE email = ?', [email])) {
      flash(req, 'error', 'این ایمیل قبلاً ثبت شده است.');
      return res.redirect('/staff');
    }
    const r = await db.query(
      "INSERT INTO users (role, full_name, email, password_hash, status) VALUES (?, ?, ?, ?, 'active')",
      [role, fullName, email, await hashPassword(b.password)]
    );
    await audit(req, 'staff.create', { target: `user:${r.insertId}`, meta: { role } });
    flash(req, 'ok', 'کاربر جدید با موفقیت ساخته شد.');
    res.redirect('/staff');
  } catch (err) { next(err); }
});

router.post('/staff/:id/status', requireRole('admin'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    if (id === req.user.id) {
      flash(req, 'error', 'نمی‌توانید حساب خودتان را غیرفعال کنید.');
      return res.redirect('/staff');
    }
    const r = await db.query("UPDATE users SET status = IF(status = 'active', 'disabled', 'active') WHERE id = ?", [id]);
    if (r.affectedRows) {
      await destroyUserSessions(id);
      await audit(req, 'staff.status', { target: `user:${id}` });
      flash(req, 'ok', 'وضعیت کاربر تغییر یافت و نشست‌های فعال او بسته شد.');
    } else {
      flash(req, 'error', 'کاربر مورد نظر یافت نشد.');
    }
    res.redirect('/staff');
  } catch (err) { next(err); }
});

router.post('/staff/:id/password', requireRole('admin'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const pwErr = passwordError(req.body.password);
    if (pwErr) {
      flash(req, 'error', pwErr);
      return res.redirect('/staff');
    }
    const r = await db.query('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', [await hashPassword(req.body.password), id]);
    if (r.affectedRows) {
      await destroyUserSessions(id, id === req.user.id ? req.sessionID : null);
      await audit(req, 'staff.password', { target: `user:${id}` });
      flash(req, 'ok', 'رمز عبور کاربر بازنشانی و سایر نشست‌های او بسته شد.');
    } else {
      flash(req, 'error', 'کاربر مورد نظر یافت نشد.');
    }
    res.redirect('/staff');
  } catch (err) { next(err); }
});

// ---------- تنظیمات کلینیک ----------
router.get('/settings', requireRole('admin'), async (req, res, next) => {
  try {
    const drv = db.getDriver() || config.loadConfig().db.driver;
    res.render('admin/settings', { title: 'تنظیمات کلینیک', s: await getSettings(), dbDriver: drv });
  } catch (err) { next(err); }
});

router.post('/settings', requireRole('admin'), checkCsrf, async (req, res, next) => {
  try {
    const b = req.body || {};
    const name = String(b.clinic_name || '').trim().slice(0, 160);
    if (name.length < 2) {
      flash(req, 'error', 'نام کلینیک را وارد کنید.');
      return res.redirect('/settings');
    }
    const ttl = Math.max(1, Math.min(720, toInt(b.token_ttl_hours) || 72));
    await setSetting('clinic_name', name);
    await setSetting('clinic_phone', String(b.clinic_phone || '').trim().slice(0, 40));
    await setSetting('clinic_address', String(b.clinic_address || '').trim().slice(0, 250));
    await setSetting('token_ttl_hours', String(ttl));
    await setSetting('default_proctor_mode', b.default_proctor_mode === 'strict' ? 'strict' : 'standard');
    await setSetting('completion_message', String(b.completion_message || '').trim().slice(0, 600));
    await audit(req, 'settings.update');
    flash(req, 'ok', 'تنظیمات کلینیک ذخیره شد.');
    res.redirect('/settings');
  } catch (err) { next(err); }
});

// ---------- پشتیبان‌گیری کلینیک (فقط مدیر — سازگار با SQLite و MySQL) ----------
router.get('/backup/json', requireRole('admin'), async (req, res, next) => {
  try {
    const [settings, clients, couples, assessments] = await Promise.all([
      db.query('SELECT skey, svalue, updated_at FROM settings'),
      db.query('SELECT id, full_name, phone, gender, age, education, marital_status, occupation, notes, consent_at, created_at FROM clients ORDER BY id'),
      db.query('SELECT id, title, partner1_client_id, partner2_client_id, partner1_label, partner2_label, status, psychologist_note, locked_at, created_at FROM couples ORDER BY id'),
      db.query('SELECT id, client_id, couple_id, partner_slot, order_mode, proctor_mode, status, answered_count, revision_count, tab_switches, proctor_score, validity_status, result_json, psychologist_note, locked_at, started_at, completed_at, created_at FROM assessments ORDER BY id'),
    ]);
    const payload = {
      app: 'ravan-clinic',
      version: pkg.version,
      driver: db.getDriver() || config.loadConfig().db.driver,
      exportedAt: new Date().toISOString(),
      settings,
      clients,
      couples,
      assessments: assessments.map((a) => ({
        ...a,
        result_json: a.result_json ? JSON.parse(a.result_json) : null,
      })),
    };
    await audit(req, 'backup.download', { meta: { format: 'json', clients: clients.length, assessments: assessments.length } });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ravan-clinic-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) { next(err); }
});

router.get('/backup/sqlite', requireRole('admin'), async (req, res, next) => {
  try {
    if (!db.isSqlite()) {
      flash(req, 'error', 'دانلود مستقیم فایل دیتابیس فقط در حالت SQLite در دسترس است. از خروجی پشتیبان JSON استفاده کنید.');
      return res.redirect('/settings');
    }
    const sp = config.loadConfig().db.sqlitePath;
    if (!fs.existsSync(sp)) {
      flash(req, 'error', 'فایل دیتابیس SQLite پیدا نشد.');
      return res.redirect('/settings');
    }
    await audit(req, 'backup.download', { meta: { format: 'sqlite' } });
    res.download(sp, `ravan-clinic-${new Date().toISOString().slice(0, 10)}.sqlite`);
  } catch (err) { next(err); }
});

// ---------- لاگ فعالیت و عیب‌یابی ----------
router.get('/audit', requireRole('admin'), async (req, res, next) => {
  try {
    const cat = String(req.query.cat || '').trim();
    const catMap = {
      auth: "l.action LIKE 'auth.%'",
      clients: "(l.action LIKE 'client.%' OR l.action LIKE 'couple.%')",
      assessments: "l.action LIKE 'assessment.%'",
      system: "(l.action LIKE 'staff.%' OR l.action LIKE 'settings.%' OR l.action LIKE 'export.%' OR l.action LIKE 'backup.%' OR l.action LIKE 'system.%')",
    };
    const where = catMap[cat] ? `WHERE ${catMap[cat]}` : '';
    const rows = await db.query(`
      SELECT l.id, l.action, l.target, l.meta, l.created_at, u.full_name AS actor_name
      FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id
      ${where}
      ORDER BY l.id DESC LIMIT 200`);
    res.render('admin/audit', { title: 'گزارش فعالیت‌ها (Audit Log)', rows, catFilter: catMap[cat] ? cat : '' });
  } catch (err) { next(err); }
});

router.get('/health', requireRole('admin'), async (req, res, next) => {
  try {
    const checks = [];
    let dbVer = 'خطا';
    let dbOk = false;
    try {
      const r = await db.one('SELECT VERSION() AS v');
      dbVer = r.v;
      dbOk = true;
    } catch (e) { dbVer = e.message; }
    const drv = db.getDriver() || config.loadConfig().db.driver;
    checks.push({ label: 'نسخه سامانه روان‌کلینیک', ok: true, value: `v${pkg.version}` });
    checks.push({ label: `اتصال پایگاه‌داده (${drv === 'sqlite' ? 'SQLite' : 'MySQL'})`, ok: dbOk, value: dbVer });
    checks.push({ label: 'نسخه Node.js', ok: Number(process.versions.node.split('.')[0]) >= 18, value: process.versions.node });
    checks.push({ label: 'فایل پیکربندی storage/config.json', ok: fs.existsSync(config.PATHS.config), value: fs.existsSync(config.PATHS.config) ? 'موجود' : 'ناموجود' });
    if (drv === 'sqlite') {
      const sp = config.loadConfig().db.sqlitePath;
      const sz = fs.existsSync(sp) ? `${(fs.statSync(sp).size / 1024).toFixed(1)} KB` : 'ناموجود';
      checks.push({ label: 'فایل دیتابیس SQLite', ok: fs.existsSync(sp), value: sz });
    }
    checks.push({ label: 'بانک سؤالات بارگذاری‌شده', ok: TOTAL_NEO_ITEMS === 240, value: `${TOTAL_NEO_ITEMS} سؤال + ۶ کنترل توجه` });
    let storageOk = true;
    try { fs.accessSync(config.PATHS.storage, fs.constants.W_OK); } catch (_) { storageOk = false; }
    checks.push({ label: 'دسترسی نوشتن storage/', ok: storageOk, value: storageOk ? 'آماده' : 'خطا' });

    let stats = null;
    if (dbOk) {
      stats = await db.one(`SELECT
        (SELECT COUNT(*) FROM clients) AS clients,
        (SELECT COUNT(*) FROM couples) AS couples,
        (SELECT COUNT(*) FROM assessments) AS assessments,
        (SELECT COUNT(*) FROM assessments WHERE status = 'completed') AS completed,
        (SELECT COUNT(*) FROM responses) AS responses,
        (SELECT COUNT(*) FROM proctor_events) AS events`);
    }
    res.render('admin/health', { title: 'عیب‌یابی و سلامت سامانه', checks, stats, dbDriver: drv });
  } catch (err) { next(err); }
});

module.exports = router;
