'use strict';
/** جدول مجوزها. هر تصمیم دسترسی در برنامه باید از این جدول بگذرد. */
const PERMISSIONS = Object.freeze({
  invite: ['manager', 'secretary'],
  viewClients: ['manager', 'secretary', 'specialist'],
  viewReports: ['manager', 'specialist'],
  deleteClient: ['manager'],
  manageStaff: ['manager'],
  viewActivity: ['manager'],
});

function can(user, permission) {
  return Boolean(user && PERMISSIONS[permission] && PERMISSIONS[permission].includes(user.role));
}

module.exports = { PERMISSIONS, can };
