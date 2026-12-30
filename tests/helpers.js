'use strict';
// داده‌ی پایه‌ی قالب‌ها برای رندر مستقل از سرور
const { makeFmt, ROLE_LABEL, STATUS_LABEL, GENDER_LABEL, AUDIT_LABEL } = require('../src/format');
const reportText = require('../src/report-text');

function baseLocals(extra = {}) {
  return {
    siteName: 'سایت تست',
    text: reportText,
    fmt: makeFmt('Asia/Tehran'),
    labels: { role: ROLE_LABEL, status: STATUS_LABEL, gender: GENDER_LABEL, audit: AUDIT_LABEL },
    user: null,
    shell: false,
    nav: '/',
    testMode: false,
    csrf: 'tok',
    flash: null,
    title: 'تست',
    ...extra,
  };
}

module.exports = { baseLocals };
