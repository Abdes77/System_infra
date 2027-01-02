// What the tests of `@erp/records/erase` share (step T12IS03): a tenant in one of the three storages
// with a type that has every field type, and a search through every table of the tenant for planted
// values. The search asks the tables, never the function under test.
import { commitChange, type DbRole, getTenantDb, type SqlRunner, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { setRecordStorage } from '../../../db/src/storage.ts';
import { inTenant } from '../../../db/test/contract/support.ts';
import { newEntity } from '../../../db/test/documents/support.ts';
import type { FieldDef, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { createRecordStore, type RecordStore, recomputeChanged } from '../../src/index.ts';
import { type EraseInput, type EraseResult, eraseRecordValues } from '../../src/store/erase.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { unitIn } from '../org-unit-field/fixture.ts';
import { publishUnique } from '../unique/fixture.ts';

export const STORES = ['legacy', 'split', 'table'] as const;
/** `legacy` and `split`: a `json` type in the old and in the split tables; `table`: a typed table. */
export type Store = (typeof STORES)[number];

export const USER = newId();
export const actor = { userId: USER, staffId: null, requestId: 'test.erase' };
export const cause = { kind: 'erasure' };

export const fieldOf = (type: RecordTypeDef, key: string): FieldDef => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key} on ${type.key}`);
  return field;
};
export const idOf = (type: RecordTypeDef, key: string): string => fieldOf(type, key).id;
export const idsOf = (type: RecordTypeDef, ...keys: string[]): string[] =>
  keys.map((k) => idOf(type, k));
export const byId = (type: RecordTypeDef, values: Record<string, unknown>): never =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as never;
/** The field keys of ids, sorted; an id the type does not have as it is. */
export const keysOf = (type: RecordTypeDef, ids: readonly string[]): string[] =>
  ids.map((id) => type.fields.find((f) => f.id === id)?.key ?? id).sort();

/** The schema without some fields of a type, as after their removal was published. */
export const without = (schema: SchemaView, type: RecordTypeDef, ...keys: string[]) => {
  const less = { ...type, fields: type.fields.filter((f) => !keys.includes(f.key)) };
  return { schema: { types: schema.types.map((t) => (t.id === type.id ? less : t)) }, type: less };
};

const INDEXED = ['number', 'date', 'dateTime', 'choice', 'reference', 'user', 'orgUnit'];
const TEXTS = ['legalEntity', 'text', 'email', 'phone', 'url'];

/** The option ids of the choices, in place of the sample's: they are searched for like a value. */
const option = (key: string) => `plantedoption${key.replace('_', '')}`;

/**
 * `person`: the sample type of the storage with every field type, unique keys on three fields, a
 * number the store gives, and calculated fields: `label` (with the save), `label_twice` (through
 * it), `town_label` (a job: it reads the record `reference` points at), `town_twice` (with the save,
 * from what the job calculated).
 */
function schemaOf(store: Store): { schema: SchemaView; type: RecordTypeDef; town: RecordTypeDef } {
  const base = sampleSchema();
  const sample = base.types.find(
    (t) => t.storage === (store === 'table' ? 'table' : 'json'),
  ) as RecordTypeDef;
  const town: RecordTypeDef = {
    id: newId(),
    key: 'town',
    storage: 'json',
    fields: [{ id: newId(), key: 'name', type: 'text' }],
  };
  const field = (key: string, type: FieldDef['type'], more: Partial<FieldDef> = {}): FieldDef => ({
    id: newId(),
    key,
    type,
    ...more,
  });
  const fields = sample.fields.map((f): FieldDef => {
    const options = f.options ? { options: [{ id: option(f.key) }, { id: 'other' }] } : {};
    return {
      ...f,
      ...options,
      ...(f.key === 'reference' ? { targetTypeId: town.id } : {}),
      ...(['text', 'email', 'phone'].includes(f.key) ? { unique: true } : {}),
      ...(['text', 'email'].includes(f.key) ? { required: true } : {}),
    };
  });
  const type: RecordTypeDef = {
    ...sample,
    key: 'person',
    fields: [
      ...fields,
      field('links', 'multiReference', { targetTypeId: town.id }),
      field('files', 'attachment'),
      field('unit', 'orgUnit'),
      field('entity', 'legalEntity'),
      field('number_given', 'text', { autoNumber: { prefix: 'P-' } }),
      field('second_money', 'money'),
      field('label', 'text', { computed: { formula: 'text & " / " & email' } }),
      field('label_twice', 'text', { computed: { formula: 'label & " again"' } }),
      field('town_label', 'text', {
        computed: { formula: 'reference.name & " " & text', stored: true },
      }),
      field('town_twice', 'text', { computed: { formula: 'town_label & " twice"' } }),
      field('untouched', 'text'),
      field('untouched_loud', 'text', { computed: { formula: 'untouched & "!"' } }),
    ].map((f) => ([...INDEXED, ...TEXTS].includes(f.type) ? { ...f, indexed: true } : f)),
  };
  const others = base.types.filter((t) => t.id !== sample.id);
  return { schema: { types: [...others, type, town] }, type, town };
}

/** The values of a whole person, and the texts that show a trace of them anywhere. */
export interface Planted {
  values: Record<string, unknown>;
  tokens: string[];
  /** What the values name: their own rows are no trace of the person. */
  named: string[];
}

export interface Hit {
  table: string;
  row: string;
}

export const inChange = <T>(
  db: ReturnType<typeof getTenantDb>,
  apply: Parameters<typeof commitChange<T>>[1]['apply'],
  events: (result: T) => { topic: string; payload: unknown }[] = () => [],
): Promise<T> =>
  commitChange(db, {
    actor,
    action: 'test.erase',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: (r) => {
      const own = events(r);
      return (own.length > 0 ? own : [{ topic: 'test.erase', payload: {} }]) as never;
    },
  });

/** Tenants of one file; `purge` in its `afterAll`. */
export function worlds() {
  const tenants: TestTenant[] = [];
  return {
    purge: async () => {
      for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
    },
    world: (store: Store) => world(store, tenants),
  };
}

async function world(store: Store, tenants: TestTenant[]) {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  await setRecordStorage(tenant.tenantId, store === 'legacy' ? 'legacy' : 'split');
  const db = getTenantDb(tenant.tenantId);
  const { schema, type, town } = schemaOf(store);
  const owner = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
    inTenant('admin', tenant.target, tenant.tenantId, fn, true);
  const table = {
    legacy: 'tenant.records',
    split: 'tenant.records_v2',
    table: 'tenant.rt_sample',
  }[store];
  const index = store === 'legacy' ? 'tenant.record_index' : 'tenant.record_index_v2';
  const storeOf = (s: SchemaView = schema): RecordStore =>
    createRecordStore({ db, schema: s, policy: systemPolicy(), actor });
  const entity = await owner((c) => newEntity(c, tenant.tenantId));
  await publishUnique(db, schema);

  const addTown = async (name: string) =>
    (await storeOf().create(town.id, { values: byId(town, { name }) })).id;
  const addFile = async (): Promise<string> => {
    const id = newId();
    await owner((c) =>
      c.query(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
         values ($1::uuid, $2::uuid, 'attachment', 'note.txt', 'text/plain', 10, 'clean', $3::uuid)`,
        [tenant.tenantId, id, USER],
      ),
    );
    return id;
  };

  /** Every value of a person, each of its own, and what to look for afterwards. */
  const plant = async (): Promise<Planted> => {
    const mark = Math.random()
      .toString(36)
      .slice(2, 10)
      .replace(/[^a-z]/g, 'q');
    const digits = String(10_000_000 + Math.floor(Math.random() * 89_999_999));
    const [home, second, unit, file] = [
      await addTown(`town${mark}`),
      await addTown('Elsewhere'),
      await unitIn(tenant),
      await addFile(),
    ];
    const user = newId();
    const values = {
      text: `Nora${mark}`,
      long_text: `a long story of nora${mark}`,
      number: Number(digits),
      money: { amount: Number(`7${digits}`), currency: 'EUR' },
      second_money: { amount: Number(`8${digits}`), currency: 'CHF' },
      date: '1951-07-23',
      date_time: '1951-07-24T05:06:07.000Z',
      boolean: true,
      choice: option('choice'),
      multi_choice: [option('multi_choice')],
      reference: home,
      user,
      email: `nora.${mark}@erase.example.test`,
      phone: `+49${digits}`,
      url: `https://${mark}.example.test/nora`,
      links: [home, second],
      files: [file],
      unit,
      entity,
    };
    return {
      values,
      tokens: [
        ...[mark, digits, '1951-07-2', 'plantedoption'],
        ...[home, second, unit, file, user, entity],
      ],
      named: [home, second, unit, file, entity],
    };
  };

  const create = async (values: Record<string, unknown>, s: SchemaView = schema) =>
    (await storeOf(s).create(type.id, { values: byId(type, values) })).id;
  const version = async (id: string): Promise<number> =>
    Number(
      (
        await owner((c) =>
          c.query<{ version: number }>(`select version from ${table} where id = $1::uuid`, [id]),
        )
      )[0]?.version,
    );
  const remove = async (id: string) =>
    storeOf().remove(type.id, id, { expectedVersion: await version(id) });
  /** The jobs that follow a save of a record, until nothing is left to calculate. */
  const runJobs = async (typeId: string, id: string): Promise<void> => {
    let sets = [{ typeId, ids: [id], cause: 'saved' as 'saved' | 'values' }];
    for (let n = 0; sets.length > 0 && n < 10; n += 1) {
      const next: typeof sets = [];
      for (const set of sets) {
        const { changed } = await recomputeChanged({ db, schema }, { ...set, limit: 200 });
        next.push(...changed.map((c) => ({ ...c, cause: 'values' as const })));
      }
      sets = next;
    }
  };

  /** Erases as the caller does: the events of the answer go to its `commitChange`. */
  const erase = (
    input: Partial<EraseInput> & { id: string; fieldIds: readonly string[] },
    over: { schema?: SchemaView; role?: DbRole } = {},
  ): Promise<EraseResult> =>
    inChange(
      over.role ? getTenantDb(tenant.tenantId, over.role) : db,
      (tx) =>
        eraseRecordValues(tx, over.schema ?? schema, { typeId: type.id, actor, cause, ...input }),
      (r) => r.events,
    );

  const all = idsOf(type, ...type.fields.map((f) => f.key));
  return {
    ...{ store, tenant, db, schema, type, town, owner, table, index, storeOf, entity, all },
    ...{ addTown, addFile, plant, create, version, remove, runJobs, erase },
    // As the owner of the tables: the staff role may not read every one.
    search: (tokens: readonly string[], named: readonly string[] = []) =>
      inTenant('migrator', tenant.target, tenant.tenantId, (c) =>
        search(c, tenant.tenantId, tokens, named),
      ),
    /** The rows of the tables named, whole and in a fixed order. */
    rowsOf: (...tables: string[]) =>
      owner(async (c) => {
        const out: Record<string, string[]> = {};
        for (const t of tables) {
          const rows = await c.query<{ row: string }>(
            `select to_jsonb(r)::text as row from tenant.${t} r where tenant_id = $1::uuid order by 1`,
            [tenant.tenantId],
          );
          out[t] = rows.map((r) => r.row);
        }
        return out;
      }),
    /** The whole row of a record and the history rows of it, oldest first. */
    stored: (id: string) =>
      owner(async (c) => ({
        row: (
          await c.query<{ row: Record<string, unknown> }>(
            `select to_jsonb(r) as row from ${table} r where id = $1::uuid`,
            [id],
          )
        )[0]?.row as Record<string, unknown>,
        history: await c.query<{ version: number; action: string; changes: never; cause: never }>(
          `select version, action, changes, cause from tenant.record_versions
            where record_id = $1::uuid order by version`,
          [id],
        ),
      })),
  };
}
export type World = Awaited<ReturnType<typeof world>>;

/** The tables whose rows of before a call keep what they held: a trail that other steps empty. */
export const TRAIL = ['record_versions', 'audit_log', 'audit_log_v2', 'outbox', 'outbox_v2'];

/**
 * Every row of every table of the schema `tenant` that holds one of `tokens` in any column, without
 * the rows of the things `named` (a town the person lived in, and its search row).
 */
async function search(
  c: SqlRunner,
  tenantId: string,
  tokens: readonly string[],
  named: readonly string[],
): Promise<Hit[]> {
  const tables = await c.query<{ name: string }>(
    `select r.relname::text as name from pg_class r join pg_namespace n on n.oid = r.relnamespace
      where n.nspname = 'tenant' and r.relkind in ('r', 'p') and not r.relispartition
        and exists (select from pg_attribute a where a.attrelid = r.oid and a.attname = 'tenant_id')
      order by 1`,
  );
  const text = tables
    .map(
      ({ name }) => `select '${name}' as "table", x.j::text as row from (
         select to_jsonb(r) as j from tenant."${name}" r where r.tenant_id = $1::uuid) x
        where exists (select from unnest($2::text[]) t(token)
                       where position(t.token in lower(x.j::text)) > 0)
          and not coalesce(x.j ->> 'id' = any($3::text[]), false)
          and not coalesce(x.j ->> 'record_id' = any($3::text[]), false)`,
    )
    .join(' union all ');
  const wanted = tokens.map((t) => t.toLowerCase());
  return c.query<Hit & Record<string, unknown>>(text, [tenantId, wanted, named]);
}

/** The hits of `after` that are no row of the trail as it was `before`, as table names. */
export function newTraces(before: readonly Hit[], after: readonly Hit[]): string[] {
  const old = new Set(before.filter((h) => TRAIL.includes(h.table)).map((h) => h.table + h.row));
  return after.filter((h) => !old.has(h.table + h.row)).map((h) => `${h.table}: ${h.row}`);
}
