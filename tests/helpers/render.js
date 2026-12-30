'use strict';
const path = require('path');
const ejs = require('ejs');
const E = require('../../src/assessment/engine');
const { buildReport } = require('../../src/assessment/report');
const { simulate } = require('./respondent');

const VIEWS = path.join(__dirname, '..', '..', 'src', 'views');
const ROLE_FA = { super_admin: 'مدیر سامانه', center_owner: 'مدیر مرکز', secretary: 'منشی', clinician: 'روان‌شناس' };
const GENDER_FA = { female: 'زن', male: 'مرد', other: 'سایر', unspecified: 'ترجیح می‌دهم نگویم' };
const STATUS_FA = { pending: 'منتظر اسکن QR', in_progress: 'در حال انجام', completed: 'تکمیل شده', expired: 'منقضی شده', cancelled: 'لغو شده' };

/** Locals every page receives from the server's default middleware. */
function baseLocals(extra = {}) {
  return {
    siteName: 'مرکز نمونه', csrf: 'tok', user: null, roleFa: ROLE_FA, currentPath: '/',
    flash: null, flashErr: null, title: 'عنوان', patient: false, ...extra,
  };
}

function render(name, locals = {}) {
  const file = path.join(VIEWS, `${name}.ejs`);
  return ejs.renderFile(file, baseLocals(locals), { views: [VIEWS] });
}

const staff = { id: 2, role: 'center_owner', full_name: 'دکتر نمونه', center_name: 'مرکز الف', center_id: 1 };

function sampleReport() {
  const answers = simulate({ seed: 4 });
  return buildReport({ answers, events: [{ type: 'window_blur' }], patient: { name: 'علی احمدی', age: 32, gender: 'male' } });
}

module.exports = { render, baseLocals, staff, sampleReport, ROLE_FA, GENDER_FA, STATUS_FA, E };
