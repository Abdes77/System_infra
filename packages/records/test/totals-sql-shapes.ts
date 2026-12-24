// T10BS01: the SQL text of a totals query without `thenBy` must not change (K3 and its repair
// tests depend on it). Run as `node --import tsx packages/records/test/totals-sql-shapes.ts <dir>`
// with `<dir>` a `src` folder of `@erp/records` (`packages/records/src`, or the code before the
// step in `packages/records/.t10b-base`, where the gate extracts it): it
// builds a store over `sampleSchema()` with `systemPolicy()` and a `TenantDb` whose read
// transactions record every statement and answer no rows (so no guard and no database), runs six
// totals queries without `thenBy` on both sample types, and prints each statement's text, one per
// line, in order. Two printouts are compared with `cmp`; only names both versions export are used.
import { AsyncLocalStorage } from 'node:async_hooks';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

interface Sent {
  text: string;
}
interface FieldDef {
  id: string;
  key: string;
}
interface TypeDef {
  id: string;
  storage: string;
  fields: FieldDef[];
}

const dir = process.argv[2];
const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../src');
const BASE = resolve(here, '../.t10b-base');
const BASE_SRC = resolve(BASE, 'src');
const src = dir ? resolve(dir) : '';
if (![SRC, BASE, BASE_SRC].includes(src)) {
  console.error(`usage: totals-sql-shapes.ts <dir>, <dir> being ${SRC} or ${BASE}`);
  process.exit(2);
}
// Only literal module paths (the no-eval check): this `src`, or the copy of the code before the
// step that the gate extracts into `packages/records/.t10b-base/` (or its `src` folder).
async function load() {
  if (src === SRC) {
    return Promise.all([
      import('../src/index.ts'),
      import('../src/testing.ts'),
      import('../src/system.ts'),
    ]);
  }
  if (src === BASE) {
    return Promise.all([
      import('../.t10b-base/index.ts'),
      import('../.t10b-base/testing.ts'),
      import('../.t10b-base/system.ts'),
    ]);
  }
  return Promise.all([
    import('../.t10b-base/src/index.ts'),
    import('../.t10b-base/src/testing.ts'),
    import('../.t10b-base/src/system.ts'),
  ]);
}
const [records, testing, system] = await load();

// The record tables are named from the storage state of the running tenant transaction
// (`currentTenantStorage` of `@erp/db`), which lives on this one store of the process.
const SCOPES_KEY = Symbol.for('erp.db.tenantStorage');
const holder = globalThis as { [SCOPES_KEY]?: AsyncLocalStorage<unknown> };
holder[SCOPES_KEY] ??= new AsyncLocalStorage<unknown>();
const scopes = holder[SCOPES_KEY];

const TENANT = '0190a5e0-0000-7000-8000-00000000f00d';
const storage = Object.freeze({ records: 'split' as const, types: {} });

function recordingDb(sent: Sent[]) {
  const tx = {
    tenantId: TENANT,
    storage,
    query: async (text: string): Promise<never[]> => {
      sent.push({ text });
      return [];
    },
  };
  return {
    tenantId: TENANT,
    read: <T>(fn: (t: typeof tx) => Promise<T>): Promise<T> => {
      const scope = { storage, ended: false };
      return scopes.run(scope, async () => {
        try {
          return await fn(tx);
        } finally {
          scope.ended = true;
        }
      });
    },
  };
}

const sent: Sent[] = [];
const store = records.createRecordStore({
  db: recordingDb(sent),
  schema: testing.sampleSchema(),
  policy: system.systemPolicy(),
  actor: { userId: '0190a5e0-0000-7000-8000-00000000beef', staffId: null, requestId: 'shapes' },
  now: () => new Date('2026-12-11T12:00:00.000Z'),
});

const types = testing.sampleSchema().types as TypeDef[];
for (const storageKind of ['json', 'table']) {
  const type = types.find((t) => t.storage === storageKind);
  if (!type) throw new Error(`no ${storageKind} sample type`);
  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const eq = (key: string, value: unknown) => ({
    v: 1,
    root: { op: 'eq', left: { field: f(key) }, right: { value } },
  });
  const queries = [
    // (1) count, ungrouped
    { typeId: type.id, measures: [{ fn: 'count' }] },
    // (2) count by the choice field
    { typeId: type.id, groupBy: { field: f('choice') }, measures: [{ fn: 'count' }] },
    // (3) money sum by the text field
    {
      typeId: type.id,
      groupBy: { field: f('text') },
      measures: [{ fn: 'sum', field: f('money') }],
    },
    // (4) number avg by the date field, by month
    {
      typeId: type.id,
      groupBy: { field: f('date'), period: 'month' },
      measures: [{ fn: 'avg', field: f('number') }],
    },
    // (5) count by the date-time field, by week, with an eq filter
    {
      typeId: type.id,
      filter: eq('choice', 'todo'),
      groupBy: { field: f('date_time'), period: 'week' },
      measures: [{ fn: 'count' }],
    },
    // (6) number sum and count by the number field, with a filter
    {
      typeId: type.id,
      filter: eq('text', 'a'),
      groupBy: { field: f('number') },
      measures: [{ fn: 'sum', field: f('number') }, { fn: 'count' }],
    },
  ];
  for (const q of queries) await store.totals(q);
}
for (const s of sent) console.log(s.text.replace(/\s*\n\s*/g, ' '));
