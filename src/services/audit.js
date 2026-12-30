'use strict';

/** Writes one audit row. Never put names, contact data or answers into audit records. */
async function audit(db, { tenantId = null, userId = null, action, entityType = null, entityId = null }) {
  await db.execute(
    'INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)',
    [tenantId, userId, action, entityType, entityId]
  );
}

module.exports = { audit };
