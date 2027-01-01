'use strict';
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const { checkCsrf } = require('../security');
const { requireAuth, requireRole, flash } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { getSettings } = require('../services/settings');
const { EFF_STATUS, createAssessmentTx, getAssessmentLink } = require('../services/assessments');
const { analyzeCouple } = require('../assessment/couple');
const { buildCoupleNarrative } = require('../assessment/coupleNarrative');
const { TOTAL_NEO_ITEMS } = require('../assessment/items');
const { normalizeIranPhone } = require('../utils/format');

const router = express.Router();
const toInt = (v) => parseInt(v, 10) || 0;

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const status = String(req.query.status || '').trim();
    const validStatuses = ['active', 'completed', 'archived'];
    const like = `%${q}%`;
    const searchWhere = "(? = '' OR cp.title LIKE ? OR c1.full_name LIKE ? OR c2.full_name LIKE ? OR c1.phone LIKE ? OR c2.phone LIKE ?)";
    const searchParams = [q, like, like, like, like, like];
    const parts = [searchWhere];
    const params = [...searchParams];
    if (validStatuses.includes(status)) {
      parts.push('cp.status = ?');
      params.push(status);
    }
    const page = Math.max(1, toInt(req.query.page) || 1);
    const perPage = 20;
    const offset = (page - 1) * perPage;
    const countRow = await db.one(`
      SELECT COUNT(*) AS all_n,
             SUM(CASE WHEN cp.status = 'active' THEN 1 ELSE 0 END) AS active_n,
             SUM(CASE WHEN cp.status = 'completed' THEN 1 ELSE 0 END) AS completed_n
      FROM couples cp
      JOIN clients c1 ON c1.id = cp.partner1_client_id
      JOIN clients c2 ON c2.id = cp.partner2_client_id
      WHERE ${searchWhere}`, searchParams);
    const counts = {
      all: Number(countRow.all_n) || 0,
      active: Number(countRow.active_n) || 0,
      completed: Number(countRow.completed_n) || 0,
    };
    const total = validStatuses.includes(status) ? (counts[status] || 0) : counts.all;
    const couples = await db.query(`
      SELECT cp.*,
             c1.full_name AS p1_name, c1.phone AS p1_phone,
             c2.full_name AS p2_name, c2.phone AS p2_phone,
             a1.id AS p1_assess_id, a1.status AS p1_status, a1.answered_count AS p1_answered, a1.validity_status AS p1_validity, a1.tab_switches AS p1_tabs, a1.result_json AS p1_result_json,
             a2.id AS p2_assess_id, a2.status AS p2_status, a2.answered_count AS p2_answered, a2.validity_status AS p2_validity, a2.tab_switches AS p2_tabs, a2.result_json AS p2_result_json
      FROM couples cp
      JOIN clients c1 ON c1.id = cp.partner1_client_id
      JOIN clients c2 ON c2.id = cp.partner2_client_id
      LEFT JOIN assessments a1 ON a1.id = (SELECT MAX(x.id) FROM assessments x WHERE x.couple_id = cp.id AND x.partner_slot = 1)
      LEFT JOIN assessments a2 ON a2.id = (SELECT MAX(y.id) FROM assessments y WHERE y.couple_id = cp.id AND y.partner_slot = 2)
      WHERE ${parts.join(' AND ')}
      ORDER BY cp.id DESC
      LIMIT ? OFFSET ?`, [...params, perPage, offset]);
    const allowReports = Boolean(res.locals.canViewReports);
    for (const cp of couples) {
      cp.harmony = null;
      if (allowReports && cp.p1_status === 'completed' && cp.p2_status === 'completed' && cp.p1_result_json && cp.p2_result_json) {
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
    res.render('couples/list', {
      title: 'مشاوره پیش از ازدواج (زوجین)',
      couples,
      counts,
      q,
      statusFilter: validStatuses.includes(status) ? status : '',
      pager: { page, pages: Math.max(1, Math.ceil(total / perPage)), total },
      totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

router.get('/new', async (req, res, next) => {
  try {
    const clients = await db.query('SELECT id, full_name, phone, gender FROM clients ORDER BY id DESC LIMIT 200');
    res.render('couples/new', { title: 'ثبت زوج جدید (پیش از ازدواج)', clients });
  } catch (err) { next(err); }
});

router.post('/', checkCsrf, async (req, res, next) => {
  try {
    const b = req.body || {};
    const settings = await getSettings();
    const ttlHours = Number(settings.token_ttl_hours) || 72;
    const proctorMode = b.proctor_mode === 'strict' ? 'strict' : 'standard';
    const orderMode = b.order_mode === 'sequential' ? 'sequential' : 'interleaved';

    const p1Existing = toInt(b.p1_client_id);
    const p2Existing = toInt(b.p2_client_id);
    const p1Name = String(b.p1_name || '').trim().slice(0, 160);
    const p2Name = String(b.p2_name || '').trim().slice(0, 160);
    const p1Label = String(b.p1_label || '').trim().slice(0, 40) || 'نفر اول (خانم / داوطلب ۱)';
    const p2Label = String(b.p2_label || '').trim().slice(0, 40) || 'نفر دوم (آقا / داوطلب ۲)';

    if (!p1Existing && p1Name.length < 2) {
      flash(req, 'error', 'نام نفر اول را وارد کنید یا از لیست مراجعین انتخاب نمایید.');
      return res.redirect('/couples/new');
    }
    if (!p2Existing && p2Name.length < 2) {
      flash(req, 'error', 'نام نفر دوم را وارد کنید یا از لیست مراجعین انتخاب نمایید.');
      return res.redirect('/couples/new');
    }
    if (p1Existing && p2Existing && p1Existing === p2Existing) {
      flash(req, 'error', 'نفر اول و نفر دوم نمی‌توانند یک شخص باشند.');
      return res.redirect('/couples/new');
    }

    const created = await db.tx(async (conn) => {
      let id1 = p1Existing;
      let name1 = p1Name;
      if (id1) {
        const [r1] = await conn.query('SELECT full_name FROM clients WHERE id = ?', [id1]);
        if (!r1.length) throw new Error('مراجع اول یافت نشد.');
        name1 = r1[0].full_name;
      } else {
        // Bug #11: اعتبارسنجی محدوده سن
        const age1 = b.p1_age ? Math.max(12, Math.min(105, toInt(b.p1_age))) : null;
        const [ins1] = await conn.query(
          'INSERT INTO clients (full_name, phone, gender, age, marital_status, created_by) VALUES (?, ?, ?, ?, ?, ?)',
          [p1Name, String(b.p1_phone || '').trim().slice(0, 40) || null, ['female', 'male', 'other'].includes(b.p1_gender) ? b.p1_gender : 'female', age1, 'در آستانه ازدواج', req.user.id]
        );
        id1 = ins1.insertId;
      }

      let id2 = p2Existing;
      let name2 = p2Name;
      if (id2) {
        const [r2] = await conn.query('SELECT full_name FROM clients WHERE id = ?', [id2]);
        if (!r2.length) throw new Error('مراجع دوم یافت نشد.');
        name2 = r2[0].full_name;
      } else {
        const age2 = b.p2_age ? Math.max(12, Math.min(105, toInt(b.p2_age))) : null;
        const [ins2] = await conn.query(
          'INSERT INTO clients (full_name, phone, gender, age, marital_status, created_by) VALUES (?, ?, ?, ?, ?, ?)',
          [p2Name, String(b.p2_phone || '').trim().slice(0, 40) || null, ['female', 'male', 'other'].includes(b.p2_gender) ? b.p2_gender : 'male', age2, 'در آستانه ازدواج', req.user.id]
        );
        id2 = ins2.insertId;
      }

      const title = String(b.title || '').trim().slice(0, 180) || `${name1} و ${name2}`;
      const [cp] = await conn.query(
        'INSERT INTO couples (title, partner1_client_id, partner2_client_id, partner1_label, partner2_label, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        [title, id1, id2, p1Label, p2Label, req.user.id]
      );
      const coupleId = cp.insertId;

      await createAssessmentTx(conn, { clientId: id1, coupleId, partnerSlot: 1, createdBy: req.user.id, orderMode, proctorMode, ttlHours });
      await createAssessmentTx(conn, { clientId: id2, coupleId, partnerSlot: 2, createdBy: req.user.id, orderMode, proctorMode, ttlHours });
      return { coupleId };
    });

    await audit(req, 'couple.create', { target: `couple:${created.coupleId}` });
    flash(req, 'ok', 'پرونده زوج ثبت شد و دو کد QR مجزا با ترتیب سؤال متفاوت تولید گردید.');
    res.redirect(`/couples/${created.coupleId}`);
  } catch (err) { next(err); }
});

async function loadCoupleData(req, id, clinicName = '') {
  const couple = await db.one(`
    SELECT cp.*, u.full_name AS locked_by_name,
           c1.full_name AS p1_name, c1.phone AS p1_phone, c1.gender AS p1_gender, c1.age AS p1_age, c1.education AS p1_education, c1.occupation AS p1_occupation,
           c2.full_name AS p2_name, c2.phone AS p2_phone, c2.gender AS p2_gender, c2.age AS p2_age, c2.education AS p2_education, c2.occupation AS p2_occupation
    FROM couples cp
    JOIN clients c1 ON c1.id = cp.partner1_client_id
    JOIN clients c2 ON c2.id = cp.partner2_client_id
    LEFT JOIN users u ON u.id = cp.locked_by
    WHERE cp.id = ?`, [id]);
  if (!couple) return null;

  const a1 = await db.one(`SELECT a.*, ${EFF_STATUS} AS eff_status FROM assessments a WHERE a.couple_id = ? AND a.partner_slot = 1 ORDER BY a.id DESC LIMIT 1`, [id]);
  const a2 = await db.one(`SELECT a.*, ${EFF_STATUS} AS eff_status FROM assessments a WHERE a.couple_id = ? AND a.partner_slot = 2 ORDER BY a.id DESC LIMIT 1`, [id]);

  const isLive = (a) => a && (a.eff_status === 'pending' || a.eff_status === 'in_progress');
  const link1 = isLive(a1) ? getAssessmentLink(req, a1) : null;
  const link2 = isLive(a2) ? getAssessmentLink(req, a2) : null;
  const qr1 = link1 ? await QRCode.toDataURL(link1, { margin: 1, width: 280, errorCorrectionLevel: 'M' }) : null;
  const qr2 = link2 ? await QRCode.toDataURL(link2, { margin: 1, width: 280, errorCorrectionLevel: 'M' }) : null;

  const makeShare = (name, phone, link) => {
    if (!link) return { inviteText: '', waLink: null, smsLink: null };
    const inviteText = `${name} عزیز،\nلینک اختصاصی آزمون مشاوره پیش از ازدواج ${clinicName}:\n${link}\nلطفاً به‌صورت مستقل و بدون خروج از صفحه آزمون را تکمیل فرمایید.`;
    const ph = normalizeIranPhone(phone);
    return {
      inviteText,
      waLink: ph ? `https://wa.me/${ph}?text=${encodeURIComponent(inviteText)}` : `https://wa.me/?text=${encodeURIComponent(inviteText)}`,
      smsLink: `sms:${ph ? `+${ph}` : ''}?body=${encodeURIComponent(inviteText)}`,
    };
  };

  return {
    couple, a1, a2, link1, link2, qr1, qr2,
    share1: makeShare(couple.p1_name, couple.p1_phone, link1),
    share2: makeShare(couple.p2_name, couple.p2_phone, link2),
  };
}

router.get('/:id', async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const data = await loadCoupleData(req, id, res.locals.clinicName);
    if (!data) return res.status(404).render('error', { title: 'یافت نشد', message: 'پرونده زوج پیدا نشد.' });
    const bothDone = data.a1 && data.a2 && data.a1.status === 'completed' && data.a2.status === 'completed';
    res.render('couples/detail', {
      title: `پرونده زوج · ${data.couple.title}`,
      ...data,
      bothDone,
      totalNeo: TOTAL_NEO_ITEMS,
    });
  } catch (err) { next(err); }
});

router.get('/:id/cards', async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const data = await loadCoupleData(req, id, res.locals.clinicName);
    if (!data) return res.status(404).render('error', { title: 'یافت نشد', message: 'پرونده زوج پیدا نشد.' });
    res.render('couples/cards-print', { title: `کارت‌های QR زوج · ${data.couple.title}`, ...data });
  } catch (err) { next(err); }
});

router.get('/:id/report', requireRole('admin', 'psychologist'), async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const data = await loadCoupleData(req, id, res.locals.clinicName);
    if (!data) return res.status(404).render('error', { title: 'یافت نشد', message: 'پرونده زوج پیدا نشد.' });
    if (!data.a1 || !data.a2 || data.a1.status !== 'completed' || data.a2.status !== 'completed' || !data.a1.result_json || !data.a2.result_json) {
      flash(req, 'error', 'برای مشاهده گزارش مقایسه‌ای، هر دو نفر باید آزمون خود را تکمیل کنند.');
      return res.redirect(`/couples/${id}`);
    }
    const r1 = JSON.parse(data.a1.result_json);
    const r2 = JSON.parse(data.a2.result_json);
    const comparison = analyzeCouple(r1, r2, data.couple.p1_name, data.couple.p2_name);
    const summaryLines = [
      `گزارش هم‌خوانی پیش از ازدواج · ${data.couple.title}`,
      `شاخص کلی هم‌خوانی: ${comparison.overallScore} از ۱۰۰ (${comparison.overallLabel})`,
      '',
      'مقایسه ۵ عامل:',
      ...comparison.domains.map((d) => `• ${d.name} (${d.code}): ${data.couple.p1_name}=${d.p1Score} | ${data.couple.p2_name}=${d.p2Score} | اختلاف Δ=${d.absDiff} (${d.statusLabel})`),
      '',
      'پرسش‌های پیشنهادی جلسه مشاوره:',
      ...comparison.counselingQuestions.map((q, idx) => `${idx + 1}. ${q}`),
    ];
    res.render('couples/report', {
      title: `گزارش هم‌خوانی زوج · ${data.couple.title}`,
      ...data,
      r1,
      r2,
      comparison,
      summaryCopyText: summaryLines.join('\n'),
      printMode: req.query.print === '1',
    });
  } catch (err) { next(err); }
});

// تحلیل جامع بالینی زوج (متن قاعده‌محور آماده چاپ برای روان‌شناس)
router.get('/:id/analysis', requireRole('admin', 'psychologist'), async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const data = await loadCoupleData(req, id, res.locals.clinicName);
    if (!data) return res.status(404).render('error', { title: 'یافت نشد', message: 'پرونده زوج پیدا نشد.' });
    if (!data.a1 || !data.a2 || data.a1.status !== 'completed' || data.a2.status !== 'completed' || !data.a1.result_json || !data.a2.result_json) {
      flash(req, 'error', 'تحلیل بالینی جامع پس از تکمیل آزمون هر دو نفر در دسترس است.');
      return res.redirect(`/couples/${id}`);
    }
    const narrative = buildCoupleNarrative(JSON.parse(data.a1.result_json), JSON.parse(data.a2.result_json), data.couple.p1_name, data.couple.p2_name);
    res.render('couples/analysis', {
      title: `تحلیل بالینی جامع زوج · ${data.couple.title}`,
      couple: data.couple,
      a1: data.a1,
      a2: data.a2,
      n: narrative,
      generatedAt: new Date(),
      printMode: req.query.print === '1',
    });
  } catch (err) { next(err); }
});

router.post('/:id/note', requireRole('admin', 'psychologist'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const cp = await db.one('SELECT id, status, locked_at FROM couples WHERE id = ?', [id]);
    if (!cp || cp.status !== 'completed') {
      flash(req, 'error', 'این پرونده زوج هنوز تکمیل نشده است.');
      return res.redirect('/couples');
    }
    if (cp.locked_at) {
      flash(req, 'error', 'این گزارش زوج قفل شده است.');
      return res.redirect(`/couples/${id}/report`);
    }
    await db.query("UPDATE couples SET psychologist_note = ? WHERE id = ? AND status = 'completed'", [String(req.body.psychologist_note || '').trim().slice(0, 6000), id]);
    await audit(req, 'couple.note', { target: `couple:${id}` });
    flash(req, 'ok', 'یادداشت بالینی زوج ذخیره شد.');
    res.redirect(`/couples/${id}/report`);
  } catch (err) { next(err); }
});

router.post('/:id/lock', requireRole('admin', 'psychologist'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const r = await db.query(
      "UPDATE couples SET locked_at = NOW(), locked_by = ? WHERE id = ? AND status = 'completed' AND locked_at IS NULL",
      [req.user.id, id]
    );
    if (!r.affectedRows) {
      flash(req, 'error', 'فقط گزارش زوج تکمیل‌شده و باز قابل قفل کردن است.');
      return res.redirect('/couples');
    }
    await audit(req, 'couple.lock', { target: `couple:${id}` });
    flash(req, 'ok', 'گزارش هم‌خوانی زوج تأیید و قفل شد.');
    res.redirect(`/couples/${id}/report`);
  } catch (err) { next(err); }
});

router.post('/:id/delete', requireRole('admin'), checkCsrf, async (req, res, next) => {
  try {
    const id = toInt(req.params.id);
    const r = await db.query('DELETE FROM couples WHERE id = ?', [id]);
    if (r.affectedRows) {
      await audit(req, 'couple.delete', { target: `couple:${id}` });
      flash(req, 'ok', 'پرونده زوج حذف شد (پرونده فردی مراجعین حفظ شده است).');
    } else {
      flash(req, 'error', 'پرونده زوج پیدا نشد.');
    }
    res.redirect('/couples');
  } catch (err) { next(err); }
});

module.exports = router;
