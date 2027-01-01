// The records `records.list` is timed on in KWS7 (./kws7.mjs): deals of the demo workspace `acme`,
// which tools/seed/index.mjs made before in the same database, written through the record store as its
// administrator. `node --import tsx tools/kpi/sites/kws7-records.mjs <json>` with `{ deals }`.
// The last line it prints is the list that is timed: the deals of one stage, the latest first.
import { loadAccess } from '../../../packages/config/src/server/index.ts';
import { getTenantDb, platformApi } from '../../../packages/db/src/index.ts';
import { createRecordStore } from '../../../packages/records/src/index.ts';
import { findOrCreateUser } from '../../../packages/server/src/auth/index.ts';
import { valueFor } from '../../seed/index.mjs';
import { ADMIN, HOST } from './kws7-people.mjs';

const { deals } = JSON.parse(process.argv[2] ?? '{}');
/** Records written side by side; the limit of a tenant's transactions is four. */
const AT_ONCE = 4;
const PAGE = 50;
/** The dates of `valueFor` lie in one January. */
const DAYS = 28;

const { tenantId } = await platformApi().resolve_host(HOST);
const ownerId = await findOrCreateUser(ADMIN);
const runtime = await platformApi().tenant_runtime(tenantId);
const { schema, policy } = await loadAccess({
  tenantId,
  user: { id: ownerId },
  features: runtime.features,
});
const actor = { userId: ownerId, staffId: null, requestId: 'kws7-records' };
const store = createRecordStore({ db: getTenantDb(tenantId), schema, policy, actor });

const type = schema.types.find(({ key }) => key === 'deal');
const field = (key) => type.fields.find((one) => one.key === key);
const created = new Map();
for (const { targetTypeId } of type.fields) {
  if (targetTypeId === undefined || created.has(targetTypeId)) continue;
  const { rows } = await store.list({ typeId: targetTypeId, limit: 50 });
  created.set(
    targetTypeId,
    rows.map(({ id }) => id),
  );
}
const ctx = { created, ownerId, labelFieldId: type.labelFieldId };
let next = 0;
const writer = async () => {
  while (next < deals) {
    const i = next;
    next += 1;
    const values = {};
    for (const one of type.fields) {
      const value = valueFor(one, type, one.type === 'date' ? i % DAYS : i, ctx);
      if (value !== null) values[one.id] = value;
    }
    await store.create(type.id, { values });
  }
};
await Promise.all(Array.from({ length: AT_ONCE }, writer));

const stage = field('stage');
const query = {
  typeId: type.id,
  filter: {
    v: 1,
    root: { op: 'eq', left: { field: stage.id }, right: { value: stage.options[0].id } },
  },
  sort: [{ field: field('expected_close').id, dir: 'desc' }],
  limit: PAGE,
};
const { rows } = await store.list(query);
if (rows.length < Math.min(PAGE, Math.floor(deals / stage.options.length))) {
  throw new Error(`the list has only ${rows.length} rows`);
}
console.log(JSON.stringify(query));
process.exit(0);
