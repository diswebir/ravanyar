'use strict';
const { PERMISSIONS } = require('./permissions');

/** منوی کناری بر اساس نقش */
function navFor(user) {
  if (!user) return [];
  if (user.role === 'admin') {
    return [
      { href: '/admin', label: 'داشبورد و مراکز', icon: '▦' },
      { href: '/admin/packages', label: 'بسته‌های فروش', icon: '◫' },
      { href: '/admin/activity', label: 'فعالیت سامانه', icon: '≡' },
      { href: '/account', label: 'حساب کاربری', icon: '⚙' },
    ];
  }
  const items = [{ href: '/center', label: 'داشبورد', icon: '▦' }];
  if (PERMISSIONS.invite.includes(user.role)) items.push({ href: '/center/invites', label: 'دعوت و QR', icon: '⌗' });
  if (PERMISSIONS.viewClients.includes(user.role)) items.push({ href: '/center/clients', label: 'مراجعین و پرونده‌ها', icon: '☰' });
  if (PERMISSIONS.manageStaff.includes(user.role)) items.push({ href: '/center/staff', label: 'کاربران مرکز', icon: '☷' });
  if (PERMISSIONS.viewActivity.includes(user.role)) items.push({ href: '/center/activity', label: 'فعالیت‌های مرکز', icon: '≡' });
  items.push({ href: '/account', label: 'حساب کاربری', icon: '⚙' });
  return items;
}

function dashboardFor(user) {
  if (!user) return '/login';
  return user.role === 'admin' ? '/admin' : '/center';
}

module.exports = { navFor, dashboardFor };
