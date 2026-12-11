// Says whether the K3 data set's record index is ready: `node tools/kpi/k3-ready.mjs [--db name]`.
// Exit 0 and `k3-ready: ready (...)` when RECORD_INDEX is not off, every row of
// tenant.record_index_fields is ready (and there is one), the K3 marker exists and each indexed
// field of its type has a ready row. Exit 1 and `k3-ready: not ready: <reason>` otherwise. Exit 2
// and `k3-ready: cannot check: <psql message>` on stderr when a query cannot run. Plain Node, no
// shell: queries go through `psql` of tools/db/lib.mjs. It reads the state once; no wait or retry.
import { psql } from '../db/lib.mjs';
import { isMain } from './lib.mjs';

export const MARKER_ID = 'k3-volume-v2';
export const INDEXED_KEYS = ['status', 'amount', 'day'];
const DB_NAME = /^[a-z_][a-z0-9_]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The pure verdict. facts: { total, ready, marker (state object or null), readyRows (array of
// { tenant_id, type_id, field_id }) }.
export function verdict(facts, env = process.env) {
  const no = (why) => ({ code: 1, line: `k3-ready: not ready: ${why}` });
  if (env.RECORD_INDEX === 'off') return no('RECORD_INDEX=off');
  const { total, ready, marker, readyRows = [] } = facts;
  if (!(total > 0)) return no('tenant.record_index_fields has no rows');
  if (ready !== total) return no(`${total - ready} of ${total} index fields are not ready`);
  if (!marker) return no(`perf_seed.marker has no row ${MARKER_ID}`);
  const { bigTenantId, typeId, fields } = marker;
  for (const key of INDEXED_KEYS) {
    const id = fields?.[key];
    const found = readyRows.some(
      (r) => r.tenant_id === bigTenantId && r.type_id === typeId && r.field_id === id,
    );
    if (!found) return no(`field ${key} has no ready row for the K3 tenant and type`);
  }
  return {
    code: 0,
    line: `k3-ready: ready (${ready} of ${total} index fields ready, fields ${INDEXED_KEYS.join(', ')})`,
  };
}

function read(db) {
  // One statement, so the counts and the T08C test see the same rows (two queries could let a
  // row added in between make the counts look all ready while the T08C test says not).
  const counts = psql(
    `select count(*) filter (where ready) || '|' || count(*) || '|' ||
            (count(*) filter (where ready) = count(*) and count(*) > 0)
       from tenant.record_index_fields`,
    { db },
  );
  const [readyText, totalText, allReady] = counts.split('|');
  const ready = Number(readyText);
  const total = Number(totalText);
  const markerText = psql(`select state::text from perf_seed.marker where id = '${MARKER_ID}'`, {
    db,
  });
  const marker = markerText === '' ? null : JSON.parse(markerText);
  let readyRows = [];
  if (marker) {
    const ids = [marker.bigTenantId, marker.typeId, ...INDEXED_KEYS.map((k) => marker.fields?.[k])];
    if (ids.every((id) => typeof id === 'string' && UUID.test(id))) {
      const out = psql(
        `select tenant_id || '|' || type_id || '|' || field_id from tenant.record_index_fields
          where ready and tenant_id = '${marker.bigTenantId}' and type_id = '${marker.typeId}'`,
        { db },
      );
      readyRows =
        out === ''
          ? []
          : out.split('\n').map((l) => {
              const [tenant_id, type_id, field_id] = l.split('|');
              return { tenant_id, type_id, field_id };
            });
    }
  }
  return { total, ready: allReady === 't' ? total : ready, marker, readyRows };
}

function main(argv) {
  let db = 'erp_perf';
  const i = argv.indexOf('--db');
  if (i >= 0) db = argv[i + 1] ?? '';
  if (!DB_NAME.test(db)) {
    console.error(`k3-ready: cannot check: bad database name ${JSON.stringify(db)}`);
    return 2;
  }
  if (process.env.RECORD_INDEX === 'off') {
    console.log(verdict({}, process.env).line);
    return 1;
  }
  let facts;
  try {
    facts = read(db);
  } catch (e) {
    console.error(`k3-ready: cannot check: ${String(e.message).replaceAll('\n', ' ')}`);
    return 2;
  }
  const v = verdict(facts, process.env);
  console.log(v.line);
  return v.code;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
