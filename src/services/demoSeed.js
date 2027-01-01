'use strict';
const db = require('../db');
const { randomToken, sha256, encryptText, hashPassword } = require('../security');
const { BY_CODE, TOTAL_NEO_ITEMS } = require('../assessment/items');
const { mulberry32, hashSeed, buildSequence, scoreAssessment } = require('../assessment/engine');
const { summarizeEvents } = require('./proctor');

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function fmtDate(ms, withMs = false) {
  const d = new Date(ms);
  if (db.isSqlite()) {
    const iso = d.toISOString();
    return withMs ? iso : `${iso.slice(0, 19)}Z`;
  }
  return d;
}

function roundToChoice(val) {
  return clamp(Math.round(val), 0, 4);
}

// تولید پاسخ‌های واقعی ۲۴۰ سؤال NEO + ۶ سؤال کنترل توجه با نیم‌رخ مشخص
function generatePersonaData({ seed, orderMode = 'interleaved', domainTargets, facetTweaks = {}, style = 'normal', maxNeoCount = TOTAL_NEO_ITEMS, startMs }) {
  const rng = mulberry32(hashSeed(`demo:${seed}`));
  const seq = buildSequence(seed, orderMode);
  const responses = [];
  const proctorEvents = [];
  let cursorMs = startMs;
  let neoAnswered = 0;
  let attFailIdx = 0;

  // نقاط خطای کنترل توجه برای سبک احتیاطی/نامعتبر
  const failAttCodes = style === 'invalid'
    ? new Set(['ATT-1', 'ATT-2', 'ATT-3', 'ATT-4'])
    : style === 'caution'
      ? new Set(['ATT-2'])
      : new Set();

  for (let i = 0; i < seq.length; i++) {
    const code = seq[i];
    const item = BY_CODE.get(code);
    if (!item) continue;
    if (item.kind === 'neo' && neoAnswered >= maxNeoCount) break;
    if (item.kind === 'attention' && neoAnswered >= maxNeoCount) break;

    let rtMs;
    if (style === 'invalid') {
      rtMs = Math.round(550 + rng() * 850); // خیلی سریع (مشکوک)
    } else if (style === 'caution') {
      rtMs = Math.round(1700 + rng() * 2400);
    } else {
      rtMs = Math.round(3100 + rng() * 4800);
    }

    const shownMs = cursorMs;
    const answeredMs = shownMs + rtMs;
    cursorMs = answeredMs + Math.round(250 + rng() * 650);

    let choice;
    if (item.kind === 'attention') {
      if (failAttCodes.has(code)) {
        choice = (item.expected + 2 + attFailIdx) % 5;
        attFailIdx += 1;
      } else {
        choice = item.expected;
      }
    } else {
      if (style === 'invalid' && neoAnswered >= 20 && neoAnswered < 58) {
        // پاسخ یکنواخت (Straightlining) عمدی برای نمایش هشدار نامعتبر
        choice = 2;
      } else {
        const baseTarget = domainTargets[item.domain] !== undefined ? domainTargets[item.domain] : 2.0;
        const tweak = facetTweaks[item.facet] || 0;
        const noise = (rng() - 0.5) * (style === 'caution' ? 1.9 : 1.35);
        const keyed = roundToChoice(baseTarget + tweak + noise);
        choice = item.reverse ? (4 - keyed) : keyed;
      }
      neoAnswered += 1;
    }

    responses.push({
      seq: i + 1,
      item_code: code,
      item_kind: item.kind,
      choice,
      shown_ms: shownMs,
      answered_ms: answeredMs,
      rt_ms: rtMs,
    });
  }

  // رویدادهای پایش ضدتقلب واقعی
  if (style === 'caution') {
    const t0 = startMs + 90 * 1000;
    proctorEvents.push(
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[25] || null, detail: 'خروج موقت از تب آزمون (۲۲ ثانیه)', created_ms: t0 },
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[110] || null, detail: 'بازگشت به تب دیگر (۱۵ ثانیه)', created_ms: t0 + 8 * 60 * 1000 },
      { event_type: 'fullscreen_exit', severity: 'warn', item_code: seq[140] || null, detail: 'خروج از حالت تمام‌صفحه', created_ms: t0 + 11 * 60 * 1000 },
      { event_type: 'answer_revised', severity: 'info', item_code: seq[60] || null, detail: 'بازنگری پاسخ سؤال قبلی', created_ms: t0 + 5 * 60 * 1000 },
    );
  } else if (style === 'invalid') {
    const t0 = startMs + 25 * 1000;
    proctorEvents.push(
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[12] || null, detail: 'خروج مکرر از تب آزمون', created_ms: t0 },
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[40] || null, detail: 'خروج از تب آزمون', created_ms: t0 + 40 * 1000 },
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[78] || null, detail: 'خروج از تب آزمون', created_ms: t0 + 85 * 1000 },
      { event_type: 'copy_attempt', severity: 'warn', item_code: seq[52] || null, detail: 'تلاش برای کپی متن سؤال', created_ms: t0 + 55 * 1000 },
      { event_type: 'multi_tab', severity: 'critical', item_code: seq[64] || null, detail: 'باز شدن هم‌زمان لینک در تب دیگر', created_ms: t0 + 70 * 1000 },
      { event_type: 'multi_tab', severity: 'critical', item_code: seq[92] || null, detail: 'تکرار نشست هم‌زمان در تب دوم', created_ms: t0 + 100 * 1000 },
      { event_type: 'devtools_shortcut', severity: 'critical', item_code: seq[105] || null, detail: 'کلید میانبر ابزار توسعه‌دهنده', created_ms: t0 + 115 * 1000 },
    );
  } else if (maxNeoCount < TOTAL_NEO_ITEMS && maxNeoCount >= 80) {
    proctorEvents.push(
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[30] || null, detail: 'پاسخ به تماس روی تلفن همراه', created_ms: startMs + 4 * 60 * 1000 },
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[65] || null, detail: 'جابه‌جایی موقت بین برنامه‌ها', created_ms: startMs + 9 * 60 * 1000 },
      { event_type: 'answer_revised', severity: 'info', item_code: seq[18] || null, detail: 'اصلاح پاسخ قبلی', created_ms: startMs + 2 * 60 * 1000 },
      { event_type: 'answer_revised', severity: 'info', item_code: seq[44] || null, detail: 'اصلاح پاسخ قبلی', created_ms: startMs + 6 * 60 * 1000 },
    );
  } else if (maxNeoCount === 142) {
    proctorEvents.push(
      { event_type: 'visibility_hidden', severity: 'warn', item_code: seq[50] || null, detail: 'خروج موقت از صفحه آزمون', created_ms: startMs + 7 * 60 * 1000 },
    );
  }

  return { seq, responses, proctorEvents, neoAnswered, endMs: cursorMs };
}

async function bulkInsertResponses(conn, assessmentId, responses) {
  if (!responses.length) return;
  const CHUNK = 60; // ۶۰ × ۸ = ۴۸۰ پارامتر (کاملاً زیر سقف ۹۹۹ در SQLite)
  for (let i = 0; i < responses.length; i += CHUNK) {
    const slice = responses.slice(i, i + CHUNK);
    const placeholders = slice.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const params = [];
    for (const r of slice) {
      params.push(
        assessmentId,
        r.seq,
        r.item_code,
        r.item_kind,
        r.choice,
        fmtDate(r.shown_ms, true),
        fmtDate(r.answered_ms, true),
        r.rt_ms
      );
    }
    await conn.query(
      `INSERT INTO responses (assessment_id, seq, item_code, item_kind, choice, shown_at, answered_at, rt_ms)
       VALUES ${placeholders}`,
      params
    );
  }
}

async function seedDemoData({ adminId = null } = {}) {
  const now = Date.now();
  const [adminHash, doctorHash, secHash] = await Promise.all([
    hashPassword('Clinic#2026!Ok'),
    hashPassword('Doctor#2026!Ok'),
    hashPassword('Sec#2026!Ok'),
  ]);

  const counts = { staff: 0, clients: 0, couples: 0, assessments: 0, responses: 0, accounts: [] };

  await db.tx(async (conn) => {
    // ۱. کاربران نمونه کلینیک (در صورت عدم تداخل ایمیل با مدیر فعلی)
    let demoAdminEmail = 'admin@clinic.local';
    const [existingPrimaryAdmin] = await conn.query('SELECT id FROM users WHERE email = ? LIMIT 1', [demoAdminEmail]);
    if (existingPrimaryAdmin && existingPrimaryAdmin.length) {
      demoAdminEmail = 'demo-admin@clinic.local';
    }
    const demoStaff = [
      { role: 'admin', roleLabel: 'مدیر کلینیک (دمو)', full_name: 'مدیر دمو', email: demoAdminEmail, password: 'Clinic#2026!Ok', hash: adminHash, showOnLogin: true },
      { role: 'psychologist', roleLabel: 'روان‌شناس', full_name: 'دکتر مریم شریفی', email: 'doctor@clinic.local', password: 'Doctor#2026!Ok', hash: doctorHash, showOnLogin: true },
      { role: 'psychologist', roleLabel: 'روان‌شناس', full_name: 'دکتر بهرام نادری', email: 'naderi@clinic.local', password: 'Doctor#2026!Ok', hash: doctorHash, showOnLogin: false },
      { role: 'secretary', roleLabel: 'منشی', full_name: 'زهرا کریمی', email: 'secretary@clinic.local', password: 'Sec#2026!Ok', hash: secHash, showOnLogin: true },
    ];
    let primaryDoctorId = adminId;
    for (const st of demoStaff) {
      const [exists] = await conn.query('SELECT id FROM users WHERE email = ? LIMIT 1', [st.email]);
      if (exists && exists.length) {
        if (!primaryDoctorId && st.role === 'psychologist') primaryDoctorId = exists[0].id;
        continue;
      }
      const [ins] = await conn.query(
        "INSERT INTO users (role, full_name, email, password_hash, status) VALUES (?, ?, ?, ?, 'active')",
        [st.role, st.full_name, st.email, st.hash]
      );
      counts.staff += 1;
      if (st.showOnLogin) {
        counts.accounts.push({ role: st.role, roleLabel: st.roleLabel, email: st.email, password: st.password });
      }
      if (st.email === 'doctor@clinic.local') primaryDoctorId = ins.insertId;
    }

    const creatorId = adminId || primaryDoctorId;
    const doctorId = primaryDoctorId || adminId;

    async function insertClient(c) {
      const [ins] = await conn.query(
        `INSERT INTO clients (full_name, phone, gender, age, education, marital_status, occupation, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          c.full_name,
          c.phone || null,
          c.gender || null,
          c.age || null,
          c.education || null,
          c.marital_status || null,
          c.occupation || null,
          c.notes || null,
          creatorId,
          fmtDate(c.createdMs || (now - 10 * DAY_MS)),
        ]
      );
      counts.clients += 1;
      return ins.insertId;
    }

    async function insertAssessment(opts) {
      const token = randomToken(24);
      const seed = randomToken(16);
      const orderMode = opts.orderMode || 'interleaved';
      const proctorMode = opts.proctorMode || 'standard';
      const createdMs = opts.createdMs || (now - 4 * DAY_MS);
      const expiresMs = opts.expiresMs || (now + 72 * HOUR_MS);

      let status = opts.status || 'pending';
      let answeredCount = 0;
      let revisionCount = opts.revisionCount || 0;
      let tabSwitches = 0;
      let proctorScore = 0;
      let validityStatus = null;
      let resultJson = null;
      let startedMs = null;
      let completedMs = null;
      let lastSeenMs = null;
      let currentCode = null;
      let responses = [];
      let proctorEvents = [];

      if (status === 'completed' || status === 'in_progress') {
        startedMs = opts.startedMs || (createdMs + 3 * HOUR_MS);
        const maxNeo = status === 'completed' ? TOTAL_NEO_ITEMS : (opts.answered || 45);
        const gen = generatePersonaData({
          seed,
          orderMode,
          domainTargets: opts.domainTargets || { N: 1.8, E: 2.2, O: 2.4, A: 2.5, C: 2.4 },
          facetTweaks: opts.facetTweaks || {},
          style: opts.style || 'normal',
          maxNeoCount: maxNeo,
          startMs: startedMs,
        });
        responses = gen.responses;
        proctorEvents = gen.proctorEvents;
        answeredCount = gen.neoAnswered;
        lastSeenMs = gen.endMs;
        if (proctorEvents.length) {
          const sum = summarizeEvents(proctorEvents);
          tabSwitches = sum.tabSwitches;
          proctorScore = sum.score;
          if (!revisionCount && sum.counts.answer_revised) revisionCount = sum.counts.answer_revised;
        }
        if (status === 'completed') {
          completedMs = gen.endMs;
          const scored = scoreAssessment(responses, proctorEvents, { proctorMode });
          validityStatus = scored.validity.status;
          resultJson = JSON.stringify(scored);
          tabSwitches = scored.validity.proctor.tabSwitches;
          proctorScore = scored.validity.proctor.score;
        } else {
          const nextIdx = responses.length;
          currentCode = gen.seq[nextIdx] || gen.seq[gen.seq.length - 1];
        }
      }

      const [ins] = await conn.query(
        `INSERT INTO assessments
          (client_id, couple_id, partner_slot, created_by, token_hash, token_enc, seed, order_mode, proctor_mode,
           status, expires_at, started_at, last_seen_at, completed_at, current_code, answered_count, revision_count,
           tab_switches, proctor_score, validity_status, result_json, psychologist_note, locked_at, locked_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          opts.clientId,
          opts.coupleId || null,
          opts.partnerSlot || null,
          creatorId,
          sha256(token),
          encryptText(token),
          seed,
          orderMode,
          proctorMode,
          status,
          fmtDate(expiresMs),
          startedMs ? fmtDate(startedMs) : null,
          lastSeenMs ? fmtDate(lastSeenMs) : null,
          completedMs ? fmtDate(completedMs) : null,
          currentCode,
          answeredCount,
          revisionCount,
          tabSwitches,
          proctorScore,
          validityStatus,
          resultJson,
          opts.note || null,
          opts.locked ? fmtDate(completedMs ? completedMs + 2 * HOUR_MS : now - HOUR_MS) : null,
          opts.locked ? doctorId : null,
          fmtDate(createdMs),
        ]
      );
      const assessId = ins.insertId;
      counts.assessments += 1;

      if (responses.length) {
        await bulkInsertResponses(conn, assessId, responses);
        counts.responses += responses.length;
      }
      for (const ev of proctorEvents) {
        await conn.query(
          `INSERT INTO proctor_events (assessment_id, event_type, severity, item_code, detail, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [assessId, ev.event_type, ev.severity, ev.item_code, ev.detail, fmtDate(ev.created_ms, true)]
        );
      }
      return assessId;
    }

    async function insertCouple(cp) {
      const [ins] = await conn.query(
        `INSERT INTO couples
          (title, partner1_client_id, partner2_client_id, partner1_label, partner2_label,
           status, psychologist_note, locked_at, locked_by, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cp.title,
          cp.p1Id,
          cp.p2Id,
          cp.p1Label || 'نفر اول (خانم)',
          cp.p2Label || 'نفر دوم (آقا)',
          cp.status || 'active',
          cp.note || null,
          cp.locked ? fmtDate(cp.lockedMs || (now - DAY_MS)) : null,
          cp.locked ? doctorId : null,
          creatorId,
          fmtDate(cp.createdMs || (now - 5 * DAY_MS)),
        ]
      );
      counts.couples += 1;
      return ins.insertId;
    }

    async function addAudit(action, target, meta, createdMs) {
      await conn.query(
        'INSERT INTO audit_logs (actor_id, action, target, meta, created_at) VALUES (?, ?, ?, ?, ?)',
        [doctorId, action, target, meta ? JSON.stringify(meta) : null, fmtDate(createdMs)]
      );
    }

    // =========================================================================
    // ۲. ۶ زوج پیش از ازدواج (۱۲ مراجع) با سناریوهای متنوع هم‌خوانی و وضعیت
    // =========================================================================

    // زوج ۱: تکمیل‌شده، هم‌خوانی بالا، معتبر و قفل‌شده
    const cSara = await insertClient({
      full_name: 'سارا محمدی', phone: '09121112233', gender: 'female', age: 27,
      education: 'کارشناسی ارشد', marital_status: 'در آستانه ازدواج', occupation: 'معمار',
      notes: 'ارجاع برای ارزیابی پیش از ازدواج. همکاری بسیار خوب و پاسخ‌دهی آرام.',
      createdMs: now - 12 * DAY_MS,
    });
    const cAmir = await insertClient({
      full_name: 'امیر حسینی', phone: '09123334455', gender: 'male', age: 30,
      education: 'کارشناسی', marital_status: 'در آستانه ازدواج', occupation: 'مهندس نرم‌افزار',
      notes: 'ارجاع مشترک با خانم سارا محمدی.',
      createdMs: now - 12 * DAY_MS,
    });
    const cp1 = await insertCouple({
      title: 'مشاوره پیش از ازدواج سارا محمدی و امیر حسینی',
      p1Id: cSara, p2Id: cAmir, status: 'completed', locked: true,
      createdMs: now - 11 * DAY_MS, lockedMs: now - 8 * DAY_MS,
      note: '• نقاط قوت مشترک: همدلی بالا، صداقت در گفت‌وگو و هم‌راستایی چشمگیر در وظیفه‌شناسی.\n• توافق‌های کلیدی: تعیین زمان مشخص برای فعالیت‌های اجتماعی مشترک و زمان خلوت فردی.\n• توصیه جلسات بعدی: پیگیری ۳ ماهه پس از نامزدی برای حفظ کیفیت ارتباط.',
    });
    const aSara = await insertAssessment({
      clientId: cSara, coupleId: cp1, partnerSlot: 1, status: 'completed',
      createdMs: now - 11 * DAY_MS, startedMs: now - 10 * DAY_MS,
      domainTargets: { N: 1.5, E: 2.6, O: 2.7, A: 3.1, C: 2.9 },
      facetTweaks: { A3: 0.3, C3: 0.3 },
      note: 'پاسخ‌نامه کاملاً معتبر؛ ثبات هیجانی مناسب و مهارت ارتباطی قوی.', locked: true,
    });
    const aAmir = await insertAssessment({
      clientId: cAmir, coupleId: cp1, partnerSlot: 2, status: 'completed',
      createdMs: now - 11 * DAY_MS, startedMs: now - 10 * DAY_MS + 2 * HOUR_MS,
      domainTargets: { N: 1.4, E: 2.3, O: 2.5, A: 2.9, C: 3.0 },
      facetTweaks: { C2: 0.3, A1: 0.2 },
      note: 'نیم‌رخ متعادل با وجدان‌کاری بالا و رویکرد حمایتی در رابطه.', locked: true,
    });

    // زوج ۲: تکمیل‌شده، هم‌خوانی مکمل/متوسط (باز برای ویرایش یادداشت و قفل در دمو)
    const cNegin = await insertClient({
      full_name: 'نگین رضایی', phone: '09124455661', gender: 'female', age: 26,
      education: 'کارشناسی', marital_status: 'در آستانه ازدواج', occupation: 'طراح گرافیک',
      notes: 'علاقه‌مند به گفت‌وگوی باز درباره تفاوت‌های سبک زندگی.',
      createdMs: now - 9 * DAY_MS,
    });
    const cArash = await insertClient({
      full_name: 'آرش کامرانی', phone: '09124455662', gender: 'male', age: 29,
      education: 'کارشناسی ارشد', marital_status: 'در آستانه ازدواج', occupation: 'تحلیلگر مالی',
      notes: 'دقیق، برنامه‌ریز و درون‌گراتر از شریک عاطفی.',
      createdMs: now - 9 * DAY_MS,
    });
    const cp2 = await insertCouple({
      title: 'مشاوره پیش از ازدواج نگین رضایی و آرش کامرانی',
      p1Id: cNegin, p2Id: cArash, status: 'completed', locked: false,
      createdMs: now - 8 * DAY_MS,
      note: '• نقاط قوت مشترک: احترام متقابل و پذیرش تفاوت‌های فردی.\n• محور گفت‌وگو: هماهنگی در سطح انرژی اجتماعی (برون‌گرایی) و انعطاف در برنامه‌ریزی مالی.',
    });
    await insertAssessment({
      clientId: cNegin, coupleId: cp2, partnerSlot: 1, status: 'completed',
      createdMs: now - 8 * DAY_MS, startedMs: now - 7 * DAY_MS,
      domainTargets: { N: 1.9, E: 3.1, O: 3.2, A: 2.7, C: 1.9 },
      facetTweaks: { E2: 0.4, O2: 0.3, C2: -0.4 },
    });
    await insertAssessment({
      clientId: cArash, coupleId: cp2, partnerSlot: 2, status: 'completed',
      createdMs: now - 8 * DAY_MS, startedMs: now - 7 * DAY_MS + 3 * HOUR_MS,
      domainTargets: { N: 1.6, E: 1.3, O: 1.9, A: 2.6, C: 3.3 },
      facetTweaks: { E1: -0.3, C6: 0.4 },
    });

    // زوج ۳: تکمیل‌شده، چالشی / شکاف‌های قابل توجه (N بالا، A پایین + یکی caution)
    const cParisa = await insertClient({
      full_name: 'پریسا اکبری', phone: '09131112244', gender: 'female', age: 25,
      education: 'کارشناسی', marital_status: 'در آستانه ازدواج', occupation: 'معلم',
      notes: 'درخواست مشاوره برای بررسی مدیریت استرس و تعارض.',
      createdMs: now - 7 * DAY_MS,
    });
    const cKeyvan = await insertClient({
      full_name: 'کیوان بهرامی', phone: '09131112245', gender: 'male', age: 31,
      education: 'کارشناسی', marital_status: 'در آستانه ازدواج', occupation: 'مدیر فروش',
      notes: 'تمایل به تصمیم‌گیری سریع و صراحت بالا در بحث‌ها.',
      createdMs: now - 7 * DAY_MS,
    });
    const cp3 = await insertCouple({
      title: 'مشاوره پیش از ازدواج پریسا اکبری و کیوان بهرامی',
      p1Id: cParisa, p2Id: cKeyvan, status: 'completed', locked: false,
      createdMs: now - 6 * DAY_MS,
      note: 'نیازمند ۲ جلسه تکمیلی روی مهارت‌های تنظیم هیجان، شنیدن فعال و بازبینی پاسخ‌های احتیاطی کیوان.',
    });
    await insertAssessment({
      clientId: cParisa, coupleId: cp3, partnerSlot: 1, status: 'completed',
      createdMs: now - 6 * DAY_MS, startedMs: now - 5 * DAY_MS,
      domainTargets: { N: 3.1, E: 1.9, O: 2.1, A: 2.9, C: 2.6 },
      facetTweaks: { N1: 0.4, N6: 0.3 },
    });
    await insertAssessment({
      clientId: cKeyvan, coupleId: cp3, partnerSlot: 2, status: 'completed', style: 'caution',
      createdMs: now - 6 * DAY_MS, startedMs: now - 5 * DAY_MS + 4 * HOUR_MS,
      domainTargets: { N: 2.8, E: 3.0, O: 1.5, A: 1.1, C: 1.6 },
      facetTweaks: { N2: 0.5, A4: -0.5, A3: -0.4 },
    });

    // زوج ۴: فعال (نفر اول تکمیل، نفر دوم در حال پاسخ‌دهی ۸۶/۲۴۰)
    const cMahsa = await insertClient({
      full_name: 'مهسا فرهادی', phone: '09127778899', gender: 'female', age: 28,
      education: 'کارشناسی ارشد', marital_status: 'در آستانه ازدواج', occupation: 'داروساز',
      createdMs: now - 3 * DAY_MS,
    });
    const cPouya = await insertClient({
      full_name: 'پویا راد', phone: '09129990011', gender: 'male', age: 30,
      education: 'کارشناسی ارشد', marital_status: 'در آستانه ازدواج', occupation: 'مهندس عمران',
      createdMs: now - 3 * DAY_MS,
    });
    const cp4 = await insertCouple({
      title: 'مشاوره پیش از ازدواج مهسا فرهادی و پویا راد',
      p1Id: cMahsa, p2Id: cPouya, status: 'active',
      createdMs: now - 3 * DAY_MS,
    });
    await insertAssessment({
      clientId: cMahsa, coupleId: cp4, partnerSlot: 1, status: 'completed',
      createdMs: now - 3 * DAY_MS, startedMs: now - 2 * DAY_MS,
      domainTargets: { N: 1.8, E: 2.4, O: 2.8, A: 2.9, C: 3.1 },
    });
    await insertAssessment({
      clientId: cPouya, coupleId: cp4, partnerSlot: 2, status: 'in_progress', answered: 86, revisionCount: 3,
      createdMs: now - 3 * DAY_MS, startedMs: now - 10 * HOUR_MS, expiresMs: now + 48 * HOUR_MS,
      domainTargets: { N: 1.7, E: 2.1, O: 2.2, A: 2.4, C: 2.5 },
    });

    // زوج ۵: فعال با یک لینک در آستانه انقضا (۸ ساعت مانده — نمایش در ویجت داشبورد)
    const cTaraneh = await insertClient({
      full_name: 'ترانه صفوی', phone: '09192223311', gender: 'female', age: 24,
      education: 'کارشناسی', marital_status: 'در آستانه ازدواج', occupation: 'مترجم',
      createdMs: now - 2 * DAY_MS,
    });
    const cSina = await insertClient({
      full_name: 'سینا مرادی', phone: '09192223312', gender: 'male', age: 28,
      education: 'کارشناسی', marital_status: 'در آستانه ازدواج', occupation: 'برنامه‌نویس',
      createdMs: now - 2 * DAY_MS,
    });
    const cp5 = await insertCouple({
      title: 'مشاوره پیش از ازدواج ترانه صفوی و سینا مرادی',
      p1Id: cTaraneh, p2Id: cSina, status: 'active',
      createdMs: now - 2 * DAY_MS,
    });
    await insertAssessment({
      clientId: cTaraneh, coupleId: cp5, partnerSlot: 1, status: 'in_progress', answered: 34,
      createdMs: now - 2 * DAY_MS, startedMs: now - 5 * HOUR_MS, expiresMs: now + 36 * HOUR_MS,
      domainTargets: { N: 2.1, E: 2.5, O: 3.0, A: 2.8, C: 2.4 },
    });
    await insertAssessment({
      clientId: cSina, coupleId: cp5, partnerSlot: 2, status: 'pending',
      createdMs: now - 2 * DAY_MS, expiresMs: now + 8 * HOUR_MS,
    });

    // زوج ۶: هر دو در انتظار شروع (کدهای QR تازه و آماده اسکن در ارائه زنده)
    const cElham = await insertClient({
      full_name: 'الهام موسوی', phone: '09351112299', gender: 'female', age: 27,
      education: 'دکتری حرفه‌ای', marital_status: 'در آستانه ازدواج', occupation: 'دندانپزشک',
      createdMs: now - 4 * HOUR_MS,
    });
    const cFarhad = await insertClient({
      full_name: 'فرهاد زمانی', phone: '09351112298', gender: 'male', age: 32,
      education: 'کارشناسی ارشد', marital_status: 'در آستانه ازدواج', occupation: 'مدیر محصول',
      createdMs: now - 4 * HOUR_MS,
    });
    const cp6 = await insertCouple({
      title: 'مشاوره پیش از ازدواج الهام موسوی و فرهاد زمانی',
      p1Id: cElham, p2Id: cFarhad, status: 'active',
      createdMs: now - 4 * HOUR_MS,
    });
    await insertAssessment({
      clientId: cElham, coupleId: cp6, partnerSlot: 1, status: 'pending',
      createdMs: now - 4 * HOUR_MS, expiresMs: now + 72 * HOUR_MS, proctorMode: 'strict',
    });
    await insertAssessment({
      clientId: cFarhad, coupleId: cp6, partnerSlot: 2, status: 'pending',
      createdMs: now - 4 * HOUR_MS, expiresMs: now + 72 * HOUR_MS, proctorMode: 'strict',
    });

    // =========================================================================
    // ۳. ۶ مراجع فردی (۸ آزمون با تمام وضعیت‌ها و سطوح اعتبار)
    // =========================================================================

    // فردی ۱: نیما کاظمی (۲ آزمون: یکی caution + یکی pending strict برای نمایش هم‌ترازی کارت‌ها)
    const cNima = await insertClient({
      full_name: 'نیما کاظمی', phone: '09125556677', gender: 'male', age: 33,
      education: 'دکتری و بالاتر', marital_status: 'مجرد', occupation: 'پژوهشگر',
      notes: 'به دلیل خروج از تب در نوبت اول، لینک جدید با نظارت سخت‌گیرانه صادر شده است.',
      createdMs: now - 15 * DAY_MS,
    });
    const aNima1 = await insertAssessment({
      clientId: cNima, status: 'completed', style: 'caution',
      createdMs: now - 14 * DAY_MS, startedMs: now - 13 * DAY_MS,
      domainTargets: { N: 2.3, E: 1.5, O: 3.3, A: 2.2, C: 2.9 },
      note: 'به‌دلیل ۲ خروج از تب و یک خطای توجه، تکرار آزمون توصیه شد.',
    });
    await insertAssessment({
      clientId: cNima, status: 'pending', proctorMode: 'strict',
      createdMs: now - 1 * DAY_MS, expiresMs: now + 60 * HOUR_MS,
    });

    // فردی ۲: دکتر لیلا احمدی (تکمیل‌شده، معتبر و قفل‌شده)
    const cLeila = await insertClient({
      full_name: 'دکتر لیلا احمدی', phone: '09128889900', gender: 'female', age: 36,
      education: 'دکتری و بالاتر', marital_status: 'متأهل', occupation: 'پزشک متخصص',
      notes: 'ارزیابی فردی در راستای پیشگیری از فرسودگی شغلی.',
      createdMs: now - 18 * DAY_MS,
    });
    const aLeila = await insertAssessment({
      clientId: cLeila, status: 'completed', locked: true,
      createdMs: now - 17 * DAY_MS, startedMs: now - 16 * DAY_MS,
      domainTargets: { N: 1.6, E: 2.7, O: 3.0, A: 2.8, C: 3.4 },
      facetTweaks: { C4: 0.4, C3: 0.3 },
      note: '• ارزیابی کلی: وجدان‌کاری بسیار بالا همراه با تعادل هیجانی خوب.\n• توصیه: تمرین مرزبندی بین ساعت کاری و استراحت فردی برای کاهش کمال‌گرایی.',
    });

    // فردی ۳: رضا تهرانی (تکمیل‌شده، معتبر و باز)
    const cReza = await insertClient({
      full_name: 'رضا تهرانی', phone: '09126667788', gender: 'male', age: 29,
      education: 'کارشناسی', marital_status: 'مجرد', occupation: 'کارآفرین',
      notes: 'مراجعه جهت شناخت نقاط قوت در تصمیم‌گیری و مدیریت تیم.',
      createdMs: now - 6 * DAY_MS,
    });
    await insertAssessment({
      clientId: cReza, status: 'completed',
      createdMs: now - 5 * DAY_MS, startedMs: now - 4 * DAY_MS,
      domainTargets: { N: 1.7, E: 3.2, O: 2.9, A: 1.9, C: 2.7 },
    });

    // فردی ۴: شیرین قاسمی (تکمیل‌شده، نامعتبر — نمایش هشدار قرمز در داشبورد و فیلتر)
    const cShirin = await insertClient({
      full_name: 'شیرین قاسمی', phone: '09365554433', gender: 'female', age: 23,
      education: 'کارشناسی', marital_status: 'مجرد', occupation: 'دانشجو',
      notes: 'نیازمند گفت‌وگوی حضوری درباره اهمیت پاسخ‌دهی دقیق و بدون عجله.',
      createdMs: now - 5 * DAY_MS,
    });
    const aShirin = await insertAssessment({
      clientId: cShirin, status: 'completed', style: 'invalid',
      createdMs: now - 5 * DAY_MS, startedMs: now - 4 * DAY_MS + 5 * HOUR_MS,
      domainTargets: { N: 2.0, E: 2.0, O: 2.0, A: 2.0, C: 2.0 },
      note: 'پاسخ‌نامه به دلیل سرعت غیرعادی، پاسخ‌های یکنواخت و خروج مکرر از تب نامعتبر است.',
    });

    // فردی ۵: حسین جلالی (در حال انجام ۱۴۲/۲۴۰ با نظارت سخت‌گیرانه)
    const cHossein = await insertClient({
      full_name: 'حسین جلالی', phone: '09107776655', gender: 'male', age: 35,
      education: 'کارشناسی ارشد', marital_status: 'متأهل', occupation: 'مدیر منابع انسانی',
      createdMs: now - 1 * DAY_MS,
    });
    await insertAssessment({
      clientId: cHossein, status: 'in_progress', answered: 142, proctorMode: 'strict', revisionCount: 4,
      createdMs: now - 1 * DAY_MS, startedMs: now - 6 * HOUR_MS, expiresMs: now + 50 * HOUR_MS,
      domainTargets: { N: 1.9, E: 2.6, O: 2.3, A: 2.7, C: 2.8 },
    });

    // فردی ۶: مریم یوسفی (۲ آزمون: یکی منقضی‌شده + یکی تکمیل‌شده معتبر)
    const cMaryam = await insertClient({
      full_name: 'مریم یوسفی', phone: '09123338877', gender: 'female', age: 31,
      education: 'کارشناسی ارشد', marital_status: 'مجرد', occupation: 'حسابدار ارشد',
      notes: 'لینک اول به دلیل سفر کاری منقضی شد؛ لینک دوم با موفقیت تکمیل شده است.',
      createdMs: now - 14 * DAY_MS,
    });
    await insertAssessment({
      clientId: cMaryam, status: 'pending',
      createdMs: now - 13 * DAY_MS, expiresMs: now - 6 * DAY_MS,
    });
    await insertAssessment({
      clientId: cMaryam, status: 'completed',
      createdMs: now - 7 * DAY_MS, startedMs: now - 6 * DAY_MS,
      domainTargets: { N: 2.2, E: 1.8, O: 2.1, A: 2.8, C: 3.2 },
    });

    // ۴. ثبت گزارش فعالیت‌های واقعی در داشبورد و /audit
    const auditEntries = [
      ['couple.create', `couple:${cp1}`, { title: 'سارا محمدی و امیر حسینی' }, now - 11 * DAY_MS],
      ['assessment.complete', `assessment:${aSara}`, { validity: 'valid' }, now - 10 * DAY_MS],
      ['assessment.complete', `assessment:${aAmir}`, { validity: 'valid' }, now - 10 * DAY_MS + 3 * HOUR_MS],
      ['couple.lock', `couple:${cp1}`, { note: 'تأیید نهایی گزارش زوج' }, now - 8 * DAY_MS],
      ['assessment.lock', `assessment:${aLeila}`, { role: 'psychologist' }, now - 15 * DAY_MS],
      ['couple.create', `couple:${cp2}`, { title: 'نگین رضایی و آرش کامرانی' }, now - 8 * DAY_MS],
      ['couple.note', `couple:${cp2}`, { section: 'premarital' }, now - 6 * DAY_MS],
      ['couple.create', `couple:${cp3}`, { title: 'پریسا اکبری و کیوان بهرامی' }, now - 6 * DAY_MS],
      ['assessment.complete', `assessment:${aNima1}`, { validity: 'caution' }, now - 13 * DAY_MS],
      ['assessment.complete', `assessment:${aShirin}`, { validity: 'invalid' }, now - 4 * DAY_MS + 6 * HOUR_MS],
      ['assessment.note', `assessment:${aShirin}`, { reason: 'پایش نامعتبر' }, now - 4 * DAY_MS + 7 * HOUR_MS],
      ['couple.create', `couple:${cp4}`, { title: 'مهسا فرهادی و پویا راد' }, now - 3 * DAY_MS],
      ['couple.create', `couple:${cp5}`, { title: 'ترانه صفوی و سینا مرادی' }, now - 2 * DAY_MS],
      ['client.create', `client:${cHossein}`, { full_name: 'حسین جلالی' }, now - 1 * DAY_MS],
      ['assessment.create', `assessment:${counts.assessments}`, { proctor_mode: 'strict' }, now - 4 * HOUR_MS],
      ['couple.create', `couple:${cp6}`, { title: 'الهام موسوی و فرهاد زمانی' }, now - 4 * HOUR_MS],
    ];
    for (const [action, target, meta, ts] of auditEntries) {
      await addAudit(action, target, meta, ts);
    }
  });

  return counts;
}

module.exports = { seedDemoData };
