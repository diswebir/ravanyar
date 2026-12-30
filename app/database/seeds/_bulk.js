'use strict';
/**
 * Batched INSERT helper for the seeders.
 *
 * The installer used to issue one INSERT per row: 1,160 round trips for the
 * plans+NEO seeds. On a box where MySQL answers in 0.3 ms that is invisible; on
 * shared hosting — where the DB is often a different machine at 5-20 ms — the
 * same work takes 6-25 s inside a single wizard request, and LiteSpeed/Passenger
 * kills the request before `install.lock` is written. The user sees a step that
 * never finishes. That is why the seeds now batch.
 *
 * `rows` are arrays aligned to `cols`; a cell may be `null` or a literal
 * (numbers/strings). `update` lists the columns refreshed on duplicate key —
 * pass [] for a plain INSERT. `NOW()` is replaced by the caller's JS timestamp
 * so a batch stays one statement.
 */

const BT = String.fromCharCode(96);

function ident(name) { return BT + String(name).replace(/`/g, '') + BT; }

async function bulk(ctx, table, cols, rows, update, opts) {
  const o = opts || {};
  const maxPlaceholders = o.maxPlaceholders || 800;
  const per = Math.max(1, Math.floor(maxPlaceholders / cols.length));
  const dup = (update || []).filter((c) => cols.indexOf(c) >= 0);
  const colList = cols.map(ident).join(', ');
  const tuple = '(' + cols.map(() => '?').join(', ') + ')';
  const tail = dup.length
    ? ' ON DUPLICATE KEY UPDATE ' + dup.map((c) => ident(c) + ' = ' + 'VALUES(' + ident(c) + ')').join(', ')
    : '';

  let statements = 0, written = 0;
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const sql = 'INSERT INTO ' + ident(table) + ' (' + colList + ') VALUES ' +
      chunk.map(() => tuple).join(', ') + tail;
    const params = [];
    chunk.forEach((r) => {
      if (r.length !== cols.length) throw new Error(table + ': ' + cols.length + ' ستون ولی ' + r.length + ' مقدار');
      r.forEach((v) => params.push(v === undefined ? null : v));
    });
    const res = await ctx.run(sql, params);
    statements++;
    written += chunk.length;
    if (o.log && res && res.affectedRows !== undefined) { /* tolerated */ }
  }
  return { statements, rows: written, table };
}

module.exports = { bulk };
