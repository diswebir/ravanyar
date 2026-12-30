'use strict';

const { scoreAnswers, TEST_LABEL } = require('../../lib/ipip');
const { audit } = require('./audit');
const { answeredItems } = require('./invitations');
const { DomainError } = require('./errors');

async function listCompletedReports(pool, tenantId) {
  const [rows] = await pool.execute(
    `SELECT i.id, i.completed_at, i.test_code, c.full_name
     FROM invitations i JOIN clients c ON c.id = i.client_id
     WHERE i.tenant_id = ? AND i.status = 'completed'
     ORDER BY i.completed_at DESC LIMIT 200`,
    [tenantId]
  );
  return rows;
}

/**
 * Builds the descriptive raw-score report for a completed invitation.
 * Only the tenant's own completed tests are readable. No norms are ever attached.
 */
async function buildReport(pool, { tenantId, invitationId, viewerId }) {
  const [rows] = await pool.execute(
    `SELECT i.id, i.status, i.completed_at, i.test_code, c.full_name, c.birth_year, t.name AS center_name
     FROM invitations i
     JOIN clients c ON c.id = i.client_id
     JOIN tenants t ON t.id = i.tenant_id
     WHERE i.id = ? AND i.tenant_id = ? LIMIT 1`,
    [invitationId, tenantId]
  );
  const inv = rows[0];
  if (!inv) throw new DomainError('گزارش پیدا نشد.');
  if (inv.status !== 'completed') throw new DomainError('گزارش فقط برای آزمون‌های تکمیل‌شده در دسترس است.');

  const answers = await answeredItems(pool, invitationId);
  const scores = scoreAnswers(answers);
  await audit(pool, { tenantId, userId: viewerId, action: 'report.viewed', entityType: 'invitation', entityId: invitationId });
  return {
    invitation: { id: inv.id, completedAt: inv.completed_at },
    client: { fullName: inv.full_name, birthYear: inv.birth_year },
    centerName: inv.center_name,
    testLabel: TEST_LABEL,
    scores,
  };
}

module.exports = { listCompletedReports, buildReport };
