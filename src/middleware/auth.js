'use strict';
const db = require('../db');

function flash(req, type, msg) {
  if (req && req.session) req.session.flash = { type, msg };
}

async function loadUser(req, res, next) {
  req.user = null;
  if (!req.session || !req.session.userId || !db.hasPool()) return next();
  try {
    const u = await db.one(
      'SELECT id, role, full_name, email, status FROM users WHERE id = ?',
      [req.session.userId]
    );
    if (!u || u.status !== 'active') {
      req.session.userId = null;
      return next();
    }
    req.user = u;
    res.locals.user = u;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.redirect('/login');
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) {
      return res.status(403).render('error', {
        title: 'دسترسی غیرمجاز',
        message: 'حساب کاربری شما مجوز مشاهده این بخش را ندارد.',
      });
    }
    next();
  };
}

const canViewReports = (u) => !!u && (u.role === 'admin' || u.role === 'psychologist');
const canManageInvites = (u) => !!u && (u.role === 'admin' || u.role === 'secretary' || u.role === 'psychologist');

module.exports = { flash, loadUser, requireAuth, requireRole, canViewReports, canManageInvites };
