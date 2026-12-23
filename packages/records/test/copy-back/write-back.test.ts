// Writing a record back from a copy (step TS6ES01; docs/design/part-30.md 2.26; Q30.84): the
// record store puts one record back as an older copy of it says, brings a deleted one back, and
// keeps links, unique keys, files, search, index, history, audit and events right. The copies here
// are what `readCopied` read of the same tenant earlier. On both storage settings; with
// `RECORDS_TEST_LAYOUT=legacy` on the legacy layout.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Actor,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TenantReadTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as recordsIndex from '../../src/index.ts';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  type FieldDef,
  NotFoundError,
  type RecordTypeDef,
  reconcileFieldSettings,
  type SchemaView,
  type TypePolicy,
  UNIQUE_BUILD_JOB,
  type Values,
} from '../../src/index.ts';
import {
  type CopiedRecord,
  type CopySource,
  readCopied,
  systemPolicy,
  type WriteBackResult,
  writeBackRecord,
} from '../../src/system.ts';
import {
  insertRawRecord,
  sampleSchema,
  testIndexTable,
  testRecordTable,
} from '../../src/testing.ts';
import {
  asOwner,
  byId,
  drainRules,
  fieldOf,
  STORAGES,
  typeIn,
} from '../links/delete-rules-fixture.ts';
import { drainBuild, isNotUnique } from '../unique/fixture.ts';

const AT = '2026-12-01T08:30:00.000Z';
const TARGET_ID = typeIn(sampleSchema(), 'json').id;
const USER = newId();
const STAFF = newId();

/**
 * The sample schema with, on each type: `email` unique, `number` and `text` indexed, two
 * attachment fields, a numbered `serial`, `double` (`number * 2`), `many` (`multiReference`),
 * `owner` (`reference`, `cascade`), an `orgUnit` field and a rule on `number`.
 */
function copySchema(): SchemaView {
  return {
    types: sampleSchema().types.map((t): RecordTypeDef => {
      const fields = t.fields.map((f): FieldDef => {
        if (f.key === 'email') return { ...f, unique: true };
        return f.key === 'number' || f.key === 'text' ? { ...f, indexed: true } : f;
      });
      const link = { targetTypeId: TARGET_ID };
      const added: FieldDef[] = [
        { id: newId(), key: 'files', type: 'attachment' },
        { id: newId(), key: 'docs', type: 'attachment' },
        { id: newId(), key: 'serial', type: 'text', autoNumber: { prefix: 'S' } },
        { id: newId(), key: 'double', type: 'number', computed: { formula: 'number * 2' } },
        { id: newId(), key: 'many', type: 'multiReference', ...link },
        { id: newId(), key: 'owner', type: 'reference', ...link, onDelete: 'cascade' },
        { id: newId(), key: 'unit', type: 'orgUnit' },
      ];
      return {
        ...t,
        fields: [...fields, ...added],
        rules: [
          { id: newId(), check: 'ISBLANK(number) OR number <= 1000', message: { en: 'Too much' } },
        ],
      };
    }),
  };
}

const errorOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
/** The issues of a refusal as `[path, code]`. */
const issuesOf = async (p: Promise<unknown>): Promise<[string, string][]> => {
  const e = await errorOf(p);
  if (!(e instanceof ValidationError)) throw new Error(`no ValidationError: ${String(e)}`);
  return e.issues.map((i) => [i.path, i.code]);
};
const NOTHING_WRITTEN = { rows: 0, audit: 0, events: 0 };

describe.each(STORAGES)('writing back from a copy on %s storage', (storage) => {
  let tenant: TestTenant;
  let other: TestTenant;
  let db: TenantDb;
  const schema = copySchema();
  const type = typeIn(schema, storage);
  const target = typeIn(schema, 'json');
  const twin = typeIn(schema, storage === 'json' ? 'table' : 'json');
  const f = (key: string) => fieldOf(type, key);
  const allFields = new Set(type.fields.map((x) => x.id));

  const storeOf = (actor: Partial<Actor> = {}, view = schema) =>
    createRecordStore({
      db,
      schema: view,
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.copy-back.user', ...actor },
    });
  const create = (values: Record<string, unknown>) =>
    storeOf().create(type.id, { values: byId(type, values) });
  const update = (id: string, expectedVersion: number, values: Record<string, unknown>) =>
    storeOf().update(type.id, id, { expectedVersion, values: byId(type, values) });
  const remove = (id: string, expectedVersion: number) =>
    storeOf().remove(type.id, id, { expectedVersion });
  const get = async (id: string) => (await storeOf().get(type.id, id)) ?? undefined;
  /** The values of a live record, by field key. */
  const live = async (id: string) => {
    const row = await get(id);
    return row && byKeys(row.values);
  };
  const byKeys = (values: Values): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(values).map(([k, v]) => [type.fields.find((x) => x.id === k)?.key ?? k, v]),
    );

  const source = (over: Partial<CopySource> = {}): CopySource => ({
    copyId: newId(),
    requestId: newId(),
    at: AT,
    ...over,
  });
  const copyOf = async (id: string): Promise<CopiedRecord> => {
    const [copy] = await readCopied(db, type, [id]);
    if (!copy) throw new Error('the record was not copied');
    return copy;
  };
  const back = (
    copy: CopiedRecord,
    opts: {
      from?: CopySource;
      view?: SchemaView;
      policy?: AccessPolicy;
      then?: ReadonlySet<string>;
    } = {},
  ): Promise<WriteBackResult> =>
    writeBackRecord(
      {
        db,
        schema: opts.view ?? schema,
        policy: opts.policy ?? systemPolicy(),
        actor: { userId: null, staffId: STAFF, requestId: 'test.copy-back' },
      },
      type.id,
      copy,
      opts.from ?? source(),
      opts.then ?? allFields,
    );
  /** The schema with `change` made to the type under test. */
  const withType = (change: (t: RecordTypeDef) => RecordTypeDef): SchemaView => ({
    types: schema.types.map((t) => (t.id === type.id ? change(t) : t)),
  });

  const table = () => (type.storage === 'json' ? testRecordTable() : `tenant."${type.table}"`);
  const stored = async (id: string) =>
    (
      await asOwner<{
        deleted: boolean;
        version: number;
        updated_by: string | null;
        owner_id: string | null;
        created_by: string | null;
        created: string;
      }>(
        tenant,
        `select deleted_at is not null as deleted, version, updated_by::text as updated_by,
                owner_id::text as owner_id, created_by::text as created_by,
                created_at::text as created
           from ${table()} where type_id = $1::uuid and id = $2::uuid`,
        [type.id, id],
      )
    )[0];
  /** How many history rows, audit rows and events name the record. */
  const written = async (id: string) => {
    const [n] = await asOwner<{ rows: number; audit: number; events: number }>(
      tenant,
      `select (select count(*)::int from tenant.record_versions where record_id = $1::uuid) as rows,
              (select count(*)::int from (select object_id from tenant.audit_log
                 union all select object_id from tenant.audit_log_v2) a
                where object_id::text = $1::uuid::text) as audit,
              (select count(*)::int from (select payload from tenant.outbox
                 union all select payload from tenant.outbox_v2) o
                where payload->>'id' = $1::uuid::text) as events`,
      [id],
    );
    return n as typeof NOTHING_WRITTEN;
  };
  /** Runs `fn`; how many history rows, audit rows and events of the record it added. */
  const added = async (id: string, fn: () => Promise<unknown>) => {
    const a = await written(id);
    await fn();
    const b = await written(id);
    return { rows: b.rows - a.rows, audit: b.audit - a.audit, events: b.events - a.events };
  };
  const versions = (id: string) =>
    asOwner<{
      version: number;
      action: string;
      changes: Record<string, unknown>;
      cause: Record<string, unknown> | null;
      actor_user_id: string | null;
      actor_staff_id: string | null;
    }>(
      tenant,
      `select version, action, changes, cause, actor_user_id::text as actor_user_id,
              actor_staff_id::text as actor_staff_id
         from tenant.record_versions where type_id = $1::uuid and record_id = $2::uuid
        order by version`,
      [type.id, id],
    );
  const linksOf = async (id: string) =>
    (
      await asOwner<{ link: string }>(
        tenant,
        `select field_id::text || ' ' || to_record_id::text as link from tenant.record_links
          where from_type_id = $1::uuid and from_record_id = $2::uuid order by 1`,
        [type.id, id],
      )
    ).map((r) => r.link);
  const keyHolders = async (id: string) =>
    (
      await asOwner<{ field_id: string }>(
        tenant,
        `select field_id::text as field_id from tenant.record_unique_keys
          where type_id = $1::uuid and record_id = $2::uuid`,
        [type.id, id],
      )
    ).map((r) => r.field_id);
  const indexed = async (id: string) =>
    (
      await asOwner<{ v_num: string }>(
        tenant,
        `select v_num::text as v_num from ${testIndexTable()}
          where type_id = $1::uuid and record_id = $2::uuid and field_id = $3::uuid`,
        [type.id, id, f('number')],
      )
    ).map((r) => Number(r.v_num));
  const searchHits = async (word: string) =>
    (
      await asOwner<{ id: string }>(
        tenant,
        `select record_id::text as id from tenant.search_index
          where type_id = $1::uuid and tsv @@ to_tsquery('simple', $2)`,
        [type.id, word],
      )
    ).map((r) => r.id);
  /** A word no other record has. */
  const word = () => `w${newId().replaceAll('-', '')}`;
  const mail = () => `${word()}@example.com`;

  const fileIn = async (
    t: TestTenant,
    held: { type: string; record: string; field: string } | null,
  ) => {
    const id = newId();
    await asOwner(
      t,
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by,
          type_id, record_id, field_id, attached_at)
       values ($1::uuid, $2::uuid, 'attachment', 'a.txt', 'text/plain', 10, 'clean', $3::uuid,
               $4::uuid, $5::uuid, $6::uuid, case when $4::uuid is null then null else now() end)`,
      [t.tenantId, id, USER, held?.type ?? null, held?.record ?? null, held?.field ?? null],
    );
    return id;
  };
  const file = () => fileIn(tenant, null);
  const fileState = async (id: string, t = tenant) =>
    (
      await asOwner<{ record_id: string | null; field_id: string | null; detached: boolean }>(
        t,
        `select record_id::text as record_id, field_id::text as field_id,
                detached_at is not null as detached
           from tenant.file_objects where id = $1::uuid`,
        [id],
      )
    )[0];
  /** What the daily sweep does to a file detached 30 days ago. */
  const swept = (id: string) =>
    asOwner(tenant, 'update tenant.file_objects set deleted_at = now() where id = $1::uuid', [id]);
  const targetRecord = (values: Record<string, unknown> = {}) =>
    storeOf().create(target.id, { values: byId(target, values) });

  /**
   * Holds the row of record `id` while `fn` starts its writes, until `waiting` transactions wait
   * for a row or transaction lock in this case's database; then lets them go.
   */
  const whileLocked = async <T>(id: string, waiting: number, fn: () => Promise<T>): Promise<T> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(
        `select 1 from ${table()} where type_id = $1::uuid and id = $2::uuid for update`,
        [type.id, id],
      );
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      const running = fn();
      running.catch(() => {});
      // Waiters queue behind this session, directly or behind one another.
      for (let n = 0; ; n++) {
        // A transaction keeps its first picture of the activity, without sessions opened later.
        await c.query('select pg_stat_clear_snapshot()');
        const [row] = await c.query<{ n: number }>(
          `with recursive w(pid) as (
             select a.pid from pg_stat_activity a where $1::int = any(pg_blocking_pids(a.pid))
             union
             select a.pid from pg_stat_activity a join w on w.pid = any(pg_blocking_pids(a.pid)))
           select count(*)::int as n from w`,
          [me?.pid],
        );
        if ((row?.n ?? 0) >= waiting) break;
        if (n > 300) throw new Error('the writes never waited for the row');
        await new Promise((r) => setTimeout(r, 10));
      }
      await c.query('commit');
      return running;
    });

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const job of await reconcileFieldSettings({ db, schema })) {
      if (job.job === UNIQUE_BUILD_JOB) await drainBuild(db, schema, job.fieldId);
    }
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  // ---------- the four outcomes ----------

  it('a record changed since gets every value of the copy, and loses what the copy has not', async () => {
    const row = await create({
      text: 'then',
      long_text: 'long then',
      money: { amount: 500, currency: 'EUR' },
      date: '2026-01-02',
      date_time: '2026-01-02T03:04:05.000Z',
      boolean: true,
      choice: 'todo',
      multi_choice: ['red', 'blue'],
      phone: '+4930555',
    });
    const copy = await copyOf(row.id);
    await update(row.id, 1, {
      text: 'now',
      long_text: null,
      money: { amount: 7, currency: 'USD' },
      date: null,
      date_time: '2026-05-05T00:00:00.000Z',
      boolean: false,
      choice: 'done',
      multi_choice: ['green'],
      phone: null,
      url: 'https://example.com/new',
      number: 5,
    });
    expect(await back(copy)).toEqual({ outcome: 'updated', version: 3, missingFiles: [] });
    const now = await get(row.id);
    expect(now?.version).toBe(3);
    expect(now?.values).toEqual(copy.values);
    expect(await copyOf(row.id)).toEqual(copy);
  });

  it('a record deleted since is brought back with the values of the copy, not of its last save', async () => {
    const row = await create({ text: 'then', number: 4, long_text: 'long' });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { text: 'later', choice: 'done', long_text: 'longer' });
    await remove(row.id, 2);
    expect(await live(row.id)).toBeUndefined();
    expect(await back(copy)).toEqual({ outcome: 'restored', version: 4, missingFiles: [] });
    expect((await get(row.id))?.values).toEqual(copy.values);
    // The history lists what differs from the deleted row, nothing else.
    expect((await versions(row.id)).at(-1)?.changes).toEqual({
      [f('text')]: ['later', 'then'],
      [f('choice')]: ['done', null],
      [f('long_text')]: ['longer', 'long'],
    });
  });

  it('a deleted record that was as the copy has it comes back with an empty change list', async () => {
    const row = await create({ text: 'same' });
    const copy = await copyOf(row.id);
    await remove(row.id, 1);
    expect(await back(copy)).toMatchObject({ outcome: 'restored', version: 3 });
    expect((await versions(row.id)).at(-1)).toMatchObject({ version: 3, changes: {} });
    expect(await live(row.id)).toMatchObject({ text: 'same' });
  });

  it('a live record that does not differ is unchanged: no version, history, audit or event', async () => {
    const row = await create({ text: 'same', multi_choice: ['red'], number: 3 });
    const copy = await copyOf(row.id);
    let result: unknown;
    const n = await added(row.id, async () => {
      result = await back(copy);
    });
    expect(result).toEqual({ outcome: 'unchanged', version: 1, missingFiles: [] });
    expect(n).toEqual(NOTHING_WRITTEN);
    expect(await stored(row.id)).toMatchObject({ version: 1, updated_by: USER });
    // Also when one of its values would be refused today: nothing is written that could not fit.
    const narrowed = withType((t) => ({
      ...t,
      fields: t.fields.map((x) =>
        x.key === 'multi_choice' ? { ...x, options: [{ id: 'blue' }] } : x,
      ),
    }));
    expect(await back(copy, { view: narrowed })).toMatchObject({ outcome: 'unchanged' });
  });

  it('a record that no longer exists is purged, also when another type has its id', async () => {
    const id = newId();
    const copy: CopiedRecord = { id, values: byId(type, { text: 'gone' }) };
    await storeOf().create(twin.id, { id, values: byId(twin, { text: 'twin' }) });
    let result: unknown;
    const n = await added(id, async () => {
      result = await back(copy);
    });
    expect(result).toEqual({ outcome: 'purged', version: null, missingFiles: [] });
    expect(n).toEqual(NOTHING_WRITTEN);
    expect(await stored(id)).toBeUndefined();
    expect(await storeOf().get(twin.id, id)).toMatchObject({ version: 1 });
  });

  // ---------- who may ----------

  it('any policy that does not allow everything on the type is refused, nothing written', async () => {
    const row = await create({ text: 'then' });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { text: 'now' });
    const all = systemPolicy().all as TypePolicy;
    const always = { v: 1, root: { value: true } } as never;
    const less: Record<string, Partial<TypePolicy>> = {};
    for (const action of ['read', 'create', 'update', 'delete'] as const) {
      less[`no ${action}`] = { [action]: { allow: false } };
      less[`${action} with a condition`] = { [action]: { allow: true, when: always } };
      less[`${action} with a link rule`] = { [action]: { allow: true, via: [] } };
    }
    less['a hidden field'] = { hidden: [f('boolean')] };
    less['a hidden computed field'] = { hidden: [f('double')] };
    less['a read-only field'] = { readonly: [f('boolean')] };
    const n = await added(row.id, async () => {
      for (const [name, over] of Object.entries(less)) {
        const policy: AccessPolicy = { types: { [type.id]: { ...all, ...over } } };
        expect(await errorOf(back(copy, { policy })), name).toBeInstanceOf(ForbiddenError);
        // The entry of the type decides, not `all`; and `all` is judged the same way.
        const both = { types: policy.types, all };
        expect(await errorOf(back(copy, { policy: both })), name).toBeInstanceOf(ForbiddenError);
        const only = { types: {}, all: { ...all, ...over } };
        expect(await errorOf(back(copy, { policy: only })), name).toBeInstanceOf(ForbiddenError);
      }
      expect(await errorOf(back(copy, { policy: { types: {} } }))).toBeInstanceOf(ForbiddenError);
    });
    expect(n).toEqual(NOTHING_WRITTEN);
    // An unreadable record is refused, not reported purged.
    expect(await errorOf(back({ ...copy, id: newId() }, { policy: { types: {} } }))).toBeInstanceOf(
      ForbiddenError,
    );
    // Read-only computed fields are every policy's (permissions.md §3.10).
    const policy = { types: { [type.id]: { ...all, readonly: [f('double')] } } };
    expect(await back(copy, { policy })).toMatchObject({ outcome: 'updated' });
  });

  it('a type the schema does not have is NotFoundError', async () => {
    const row = await create({ text: 'then' });
    const copy = await copyOf(row.id);
    const view = { types: schema.types.filter((t) => t.id !== type.id) };
    expect(await errorOf(back(copy, { view }))).toBeInstanceOf(NotFoundError);
  });

  // ---------- run again, and at once ----------

  it('the same request again answers the first write and writes nothing, also after a later save', async () => {
    const row = await create({ text: 'then' });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { text: 'now' });
    const from = source();
    const first = await back(copy, { from });
    expect(first).toEqual({ outcome: 'updated', version: 3, missingFiles: [] });
    expect(
      await added(row.id, async () => expect(await back(copy, { from })).toEqual(first)),
    ).toEqual(NOTHING_WRITTEN);
    await update(row.id, 3, { text: 'saved by a person' });
    expect(
      await added(row.id, async () => expect(await back(copy, { from })).toEqual(first)),
    ).toEqual(NOTHING_WRITTEN);
    expect(await live(row.id)).toMatchObject({ text: 'saved by a person' });
    // Another request is another intent: it writes.
    expect(await back(copy)).toMatchObject({ outcome: 'updated', version: 5 });
    expect(await live(row.id)).toMatchObject({ text: 'then' });
  });

  it('the same request after it brought a record back answers restored, also once deleted again', async () => {
    const kept = await file();
    const lost = await file();
    const row = await create({ text: 'then', files: [kept, lost] });
    const copy = await copyOf(row.id);
    await remove(row.id, 1);
    await swept(lost);
    const from = source();
    const first = await back(copy, { from });
    expect(first).toEqual({ outcome: 'restored', version: 3, missingFiles: [lost] });
    expect(await back(copy, { from })).toEqual(first);
    await remove(row.id, 3);
    expect(await back(copy, { from })).toEqual(first);
    expect(await stored(row.id)).toMatchObject({ deleted: true, version: 4 });
  });

  it('two write-backs of one record at once: one waits, both are in the history', async () => {
    const row = await create({ text: 'zero' });
    const zero = await copyOf(row.id);
    await update(row.id, 1, { text: 'one' });
    const one = await copyOf(row.id);
    await update(row.id, 2, { text: 'two' });
    const results = await whileLocked(row.id, 2, () => Promise.all([back(zero), back(one)]));
    expect(results.map((r) => r.outcome)).toEqual(['updated', 'updated']);
    expect(results.map((r) => r.version).sort()).toEqual([4, 5]);
    const last = (results[0] as WriteBackResult).version === 5 ? 'zero' : 'one';
    expect(await live(row.id)).toMatchObject({ text: last });
    const rows = (await versions(row.id)).slice(3);
    expect(rows.map((r) => r.version)).toEqual([4, 5]);
    const between = last === 'zero' ? 'one' : 'zero';
    expect(rows.map((r) => r.changes)).toEqual([
      { [f('text')]: ['two', between] },
      { [f('text')]: [between, last] },
    ]);
  });

  it('one request sent twice at once writes once', async () => {
    const row = await create({ text: 'then' });
    const copy = await copyOf(row.id);
    await remove(row.id, 1);
    const from = source();
    const results = await whileLocked(row.id, 2, () =>
      Promise.all([back(copy, { from }), back(copy, { from })]),
    );
    const once = { outcome: 'restored', version: 3, missingFiles: [] };
    expect(results).toEqual([once, once]);
    expect(await versions(row.id)).toHaveLength(3);
  });

  it("beside a user's save: one waits for the other, both are in the history", async () => {
    const row = await create({ text: 'then', number: 1 });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { text: 'now' });
    const [result, saved] = await whileLocked(row.id, 2, () =>
      Promise.all([back(copy), update(row.id, 2, { boolean: true })]),
    );
    expect(result.outcome).toBe('updated');
    expect([result.version, saved.version].sort()).toEqual([3, 4]);
    const rows = await versions(row.id);
    expect(rows.map((r) => r.version)).toEqual([1, 2, 3, 4]);
    expect(rows.filter((r) => r.cause?.kind === 'copy')).toHaveLength(1);
    expect(rows.filter((r) => r.actor_user_id === USER)).toHaveLength(3);
    // Whoever came last is what the record says: the write-back clears what the copy has not.
    const now = await live(row.id);
    expect(now).toMatchObject({ text: 'then', number: 1 });
    expect(now?.boolean).toBe(result.version === 4 ? undefined : true);
  });

  it('a save with an old expectedVersion after a write-back merges, or conflicts on its fields', async () => {
    const row = await create({ text: 'then', number: 1 });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { text: 'now' });
    await back(copy);
    const e = await errorOf(update(row.id, 2, { text: 'mine' }));
    expect(e).toBeInstanceOf(ConflictError);
    expect((e as ConflictError).fields).toEqual([f('text')]);
    expect((await update(row.id, 2, { boolean: true })).version).toBe(4);
    expect(await live(row.id)).toMatchObject({ text: 'then', boolean: true });
  });

  // ---------- what follows the row ----------

  it('a record brought back is found again by list, search, index and unique value, with its links', async () => {
    const [a, b] = [await targetRecord(), await targetRecord()];
    const [name, email] = [word(), mail()];
    const number = 77;
    const values = { text: name, email, number, reference: a.id, many: [a.id, b.id] };
    const row = await create(values);
    const facts = async () => ({
      links: await linksOf(row.id),
      keys: await keyHolders(row.id),
      index: await indexed(row.id),
      search: await searchHits(name),
    });
    const before = await facts();
    expect(before).toMatchObject({ keys: [f('email')], index: [77], search: [row.id] });
    expect(before.links).toHaveLength(3);
    const copy = await copyOf(row.id);
    await remove(row.id, 1);
    expect(await facts()).toEqual({ links: [], keys: [], index: [], search: [] });

    expect(await back(copy)).toMatchObject({ outcome: 'restored' });
    expect(await facts()).toEqual(before);
    const listed = await storeOf().list({
      typeId: type.id,
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'eq', left: { field: f('number') }, right: { value: number } },
            { op: 'eq', left: { field: f('text') }, right: { value: name } },
          ],
        },
      },
    });
    expect(listed.rows.map((r) => r.id)).toEqual([row.id]);
    // It holds its unique value again.
    expect(await issuesOf(create({ email: email.toUpperCase() }))).toEqual([
      [f('email'), 'not_unique'],
    ]);
  });

  it('a changed record gets its links, unique key, index and search words of the copy back', async () => {
    const [a, b] = [await targetRecord(), await targetRecord()];
    const [name, later, email] = [word(), word(), mail()];
    const row = await create({ text: name, email, number: 8, many: [a.id] });
    const copy = await copyOf(row.id);
    const newMail = mail();
    await update(row.id, 1, { text: later, email: newMail, number: 9, many: [b.id] });
    await back(copy);
    expect(await linksOf(row.id)).toEqual([`${f('many')} ${a.id}`]);
    expect(await indexed(row.id)).toEqual([8]);
    expect(await searchHits(name)).toEqual([row.id]);
    expect(await searchHits(later)).toEqual([]);
    // The value it let go is free, the one it took back is not.
    await create({ email: newMail });
    expect(await issuesOf(create({ email }))).toEqual([[f('email'), 'not_unique']]);
  });

  it('a unique value another record took since is refused, live or deleted, nothing written', async () => {
    const email = mail();
    const gone = await create({ text: 'gone', email });
    const goneCopy = await copyOf(gone.id);
    await remove(gone.id, 1);
    const changed = await create({ text: 'changed', email });
    const changedCopy = await copyOf(changed.id);
    await update(changed.id, 1, { email: mail(), text: 'moved' });
    const taker = await create({ email });
    for (const copy of [goneCopy, changedCopy]) {
      const n = await added(copy.id, async () => {
        const e = await errorOf(back(copy));
        expect(isNotUnique(e, [f('email')]), String(e)).toBe(true);
      });
      expect(n).toEqual(NOTHING_WRITTEN);
    }
    expect(await stored(gone.id)).toMatchObject({ deleted: true, version: 2 });
    expect(await live(changed.id)).toMatchObject({ text: 'moved' });
    expect(await keyHolders(taker.id)).toEqual([f('email')]);
    // Once the other record lets it go, the same record comes back.
    await update(taker.id, 1, { email: null });
    expect(await back(goneCopy)).toMatchObject({ outcome: 'restored' });
  });

  it('a record a cascade deleted is brought back, its link to the deleted parent as the copy has it', async () => {
    const parent = await targetRecord({ text: 'parent' });
    const [parentCopy] = await readCopied(db, target, [parent.id]);
    const email = mail();
    const child = await create({ text: 'child', owner: parent.id, email });
    const copy = await copyOf(child.id);
    await storeOf().remove(target.id, parent.id, { expectedVersion: 1 });
    await drainRules(db, schema, { typeId: target.id, id: parent.id });
    expect(await stored(child.id)).toMatchObject({ deleted: true, version: 2 });
    expect(await back(copy)).toMatchObject({ outcome: 'restored', version: 3 });
    expect((await get(child.id))?.values).toEqual(copy.values);
    expect(await linksOf(child.id)).toEqual([`${f('owner')} ${parent.id}`]);
    expect(await keyHolders(child.id)).toEqual([f('email')]);
    // The link works again: with the parent back too, a new delete of it reaches the child.
    const deps = {
      db,
      schema,
      policy: systemPolicy(),
      actor: { userId: null, staffId: STAFF, requestId: 'test.copy-back' },
    };
    const targetFields = new Set(target.fields.map((x) => x.id));
    expect(
      await writeBackRecord(deps, target.id, parentCopy as CopiedRecord, source(), targetFields),
    ).toMatchObject({ outcome: 'restored', version: 3 });
    expect(await stored(child.id)).toMatchObject({ deleted: false, version: 3 });
    await storeOf().remove(target.id, parent.id, { expectedVersion: 3 });
    const run = await drainRules(db, schema, { typeId: target.id, id: parent.id });
    expect(run.deleted).toEqual([child.id]);
  });

  // ---------- files ----------

  it('files come back with a brought back and with a changed record, and leave with the value', async () => {
    const [a, b, c] = [await file(), await file(), await file()];
    const row = await create({ text: 'then', files: [a, b] });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { files: [b, c] });
    expect(await fileState(a)).toMatchObject({ detached: true });
    expect(await back(copy)).toEqual({ outcome: 'updated', version: 3, missingFiles: [] });
    expect((await live(row.id))?.files).toEqual([a, b]);
    const held = { record_id: row.id, field_id: f('files') };
    expect(await fileState(a)).toEqual({ ...held, detached: false });
    expect(await fileState(b)).toEqual({ ...held, detached: false });
    expect(await fileState(c)).toEqual({ ...held, detached: true });

    await remove(row.id, 3);
    expect(await fileState(a)).toMatchObject({ detached: true });
    expect(await back(copy)).toEqual({ outcome: 'restored', version: 5, missingFiles: [] });
    expect(await fileState(a)).toEqual({ ...held, detached: false });
    expect(await fileState(b)).toEqual({ ...held, detached: false });
    expect(await fileState(c)).toEqual({ ...held, detached: true });
  });

  it('a file the sweep removed is left out and named, an emptied value is no value', async () => {
    const [a, b, c] = [await file(), await file(), await file()];
    const row = await create({ text: 'then', files: [a, b], docs: [c] });
    const copy = await copyOf(row.id);
    await remove(row.id, 1);
    await swept(b);
    await swept(c);
    const result = await back(copy);
    expect(result).toEqual({ outcome: 'restored', version: 3, missingFiles: [b, c] });
    const now = await live(row.id);
    expect(now?.files).toEqual([a]);
    expect(now).not.toHaveProperty('docs');
    expect((await versions(row.id)).at(-1)?.changes).toEqual({
      [f('files')]: [[a, b], [a]],
      [f('docs')]: [[c], null],
    });
    // Once more: nothing differs but the missing ids, which are named again.
    expect(await back(copy)).toEqual({ outcome: 'unchanged', version: 3, missingFiles: [b, c] });
  });

  it('a file of another record, field, type or tenant, or of none, is never taken', async () => {
    const row = await create({ text: 'then' });
    const neighbour = await create({ text: 'neighbour' });
    const at = (typeId: string, record: string, field: string) => ({
      type: typeId,
      record,
      field,
    });
    const foreign = await fileIn(other, at(type.id, row.id, f('files')));
    const wrong = [
      await fileIn(tenant, at(type.id, neighbour.id, f('files'))),
      await fileIn(tenant, at(type.id, row.id, f('docs'))),
      await fileIn(tenant, at(twin.id, row.id, f('files'))),
      await fileIn(tenant, null),
      newId(),
    ];
    await asOwner(
      tenant,
      'update tenant.file_objects set detached_at = now() where id = any($1::uuid[])',
      [wrong],
    );
    const states = () => Promise.all(wrong.map((id) => fileState(id)));
    const before = await states();
    const copy = { id: row.id, values: byId(type, { text: 'back', files: [...wrong, foreign] }) };
    expect(await back(copy)).toEqual({
      outcome: 'updated',
      version: 2,
      missingFiles: [...wrong, foreign],
    });
    expect(await live(row.id)).not.toHaveProperty('files');
    expect(await states()).toEqual(before);
    expect(await fileState(foreign, other)).toMatchObject({ detached: false });
  });

  // ---------- fields added, removed and changed since ----------

  it('a field added since keeps its value, on a live and on a brought back record', async () => {
    const [kept, lost] = [await file(), await file()];
    const row = await create({ text: 'then' });
    const copy = await copyOf(row.id);
    const added = ['boolean', 'docs', 'url'].map(f);
    const then = new Set([...allFields].filter((id) => !added.includes(id)));
    const url = 'https://example.com/kept';
    await update(row.id, 1, { text: 'now', boolean: true, url, docs: [kept, lost] });
    expect(await back(copy, { then })).toMatchObject({ outcome: 'updated', missingFiles: [] });
    expect(await live(row.id)).toMatchObject({ text: 'then', boolean: true, docs: [kept, lost] });
    await remove(row.id, 3);
    // Its files were detached with the record; one was removed before it came back.
    await swept(lost);
    expect(await back(copy, { then })).toEqual({
      outcome: 'restored',
      version: 5,
      missingFiles: [lost],
    });
    expect(await live(row.id)).toMatchObject({ text: 'then', boolean: true, url, docs: [kept] });
    expect(await fileState(kept)).toMatchObject({ detached: false });
  });

  it('a value of a field the type no longer has is dropped', async () => {
    const row = await create({ text: 'then', phone: '+4930555' });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { text: 'now', phone: null });
    const view = withType((t) => ({ ...t, fields: t.fields.filter((x) => x.key !== 'phone') }));
    const strange = { ...copy, values: { ...copy.values, [newId()]: 'x', 'no field': 'y' } };
    expect(await back(strange, { view })).toMatchObject({ outcome: 'updated' });
    expect((await versions(row.id)).at(-1)?.changes).toEqual({ [f('text')]: ['now', 'then'] });
    expect(await live(row.id)).not.toHaveProperty('phone');
  });

  it('a value that no longer fits is refused as update refuses it, nothing written', async () => {
    const row = await create({ text: 'then', choice: 'todo' });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { text: 'now', choice: 'done' });
    const change = (over: (x: FieldDef) => FieldDef) =>
      withType((t) => ({ ...t, fields: t.fields.map(over) }));
    const narrowed = change((x) => (x.key === 'choice' ? { ...x, options: [{ id: 'done' }] } : x));
    const required = change((x) => (x.key === 'boolean' ? { ...x, required: true } : x));
    const n = await added(row.id, async () => {
      expect(await issuesOf(back(copy, { view: narrowed }))).toEqual([
        [f('choice'), 'unknown_option'],
      ]);
      expect(await issuesOf(back(copy, { view: required }))).toEqual([[f('boolean'), 'required']]);
    });
    expect(n).toEqual(NOTHING_WRITTEN);
    await remove(row.id, 2);
    expect(await issuesOf(back(copy, { view: narrowed }))).toEqual([
      [f('choice'), 'unknown_option'],
    ]);
    expect(await stored(row.id)).toMatchObject({ deleted: true, version: 3 });
  });

  it('an org unit archived since is refused when the record has another one, kept when it is its own', async () => {
    const unit = async () => {
      const id = newId();
      await asOwner(
        tenant,
        `insert into tenant.org_units (tenant_id, id, parent_id, kind, name)
         values ($1::uuid, $2::uuid, null, 'branch', '{"en":"Unit"}'::jsonb)`,
        [tenant.tenantId, id],
      );
      return id;
    };
    const [old, next] = [await unit(), await unit()];
    const row = await create({ text: 'then', unit: old });
    const copy = await copyOf(row.id);
    const moved = await create({ text: 'moved', unit: old });
    const movedCopy = await copyOf(moved.id);
    await update(row.id, 1, { text: 'now' });
    await update(moved.id, 1, { unit: next });
    await asOwner(tenant, 'update tenant.org_units set archived_at = now() where id = $1::uuid', [
      old,
    ]);
    expect(await issuesOf(back(movedCopy))).toEqual([[f('unit'), 'archived_org_unit']]);
    expect(await back(copy)).toMatchObject({ outcome: 'updated' });
  });

  it('numbers stay, whatever the copy says, and computed values are computed again', async () => {
    const row = await create({ text: 'then', number: 10 });
    const serial = row.values[f('serial')];
    expect(serial).toMatch(/^S\d{5}$/);
    const copy = await copyOf(row.id);
    const other: CopiedRecord = {
      id: row.id,
      values: { ...copy.values, [f('serial')]: 'S99999', [f('double')]: 12345 },
    };
    await update(row.id, 1, { number: 30 });
    expect(await live(row.id)).toMatchObject({ double: 60 });
    expect(await back(other)).toMatchObject({ outcome: 'updated' });
    expect(await live(row.id)).toMatchObject({ number: 10, double: 20, serial });
    expect((await versions(row.id)).at(-1)?.changes).toEqual({
      [f('number')]: [30, 10],
      [f('double')]: [60, 20],
    });
    // A copy that differs in nothing but these is no difference.
    expect(await back(other)).toMatchObject({ outcome: 'unchanged' });
    await remove(row.id, 3);
    expect(await back(other)).toMatchObject({ outcome: 'restored' });
    expect(await live(row.id)).toMatchObject({ number: 10, double: 20, serial });
    // No number was used up: the next record gets the next one.
    const next = await create({});
    expect(Number(String(next.values[f('serial')]).slice(1))).toBe(
      Number(String(serial).slice(1)) + 1,
    );
  });

  it('a rule of the type that does not hold refuses, live or deleted, nothing written', async () => {
    const row = await create({ text: 'then', number: 900 });
    const copy = await copyOf(row.id);
    await update(row.id, 1, { number: 5 });
    const ruleId = newId();
    const view = withType((t) => ({
      ...t,
      rules: [{ id: ruleId, check: 'number <= 100', message: { en: 'Less' } }],
    }));
    const refused = async () => {
      const e = await errorOf(back(copy, { view }));
      expect((e as ValidationError).issues).toEqual([{ path: '', code: 'rule_failed', ruleId }]);
    };
    expect(await added(row.id, refused)).toEqual(NOTHING_WRITTEN);
    await remove(row.id, 2);
    expect(await added(row.id, refused)).toEqual(NOTHING_WRITTEN);
    expect(await stored(row.id)).toMatchObject({ deleted: true, version: 3 });
  });

  // ---------- what is recorded ----------

  it('writes the exact history row, audit row and event, and keeps owner and creation', async () => {
    const row = await create({ text: 'then', number: 2 });
    const copy = await copyOf(row.id);
    const born = await stored(row.id);
    await update(row.id, 1, { text: 'now' });
    const [first, second] = [source(), source()];
    await back(copy, { from: first });
    await remove(row.id, 3);
    await back(copy, { from: second });

    const text = { [f('text')]: ['now', 'then'] };
    const cause = (s: CopySource, restored: boolean) => ({ kind: 'copy', ...s, restored });
    const by = { actor_user_id: null, actor_staff_id: STAFF };
    const rows = await versions(row.id);
    expect(rows[2]).toEqual({
      version: 3,
      action: 'update',
      changes: text,
      cause: cause(first, false),
      ...by,
    });
    expect(rows[4]).toEqual({
      version: 5,
      action: 'update',
      changes: {},
      cause: cause(second, true),
      ...by,
    });

    const audit = await asOwner(
      tenant,
      `select action, object_kind, actor_user_id::text as actor_user_id,
              actor_staff_id::text as actor_staff_id, request_id, detail
         from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where object_id::text = $1 and request_id = 'test.copy-back' order by at, id`,
      [row.id],
    );
    const common = { object_kind: 'record', ...by, request_id: 'test.copy-back' };
    expect(audit).toEqual([
      {
        action: 'record.update',
        ...common,
        detail: { typeId: type.id, version: 3, changes: text, restoredFrom: first.copyId, at: AT },
      },
      {
        action: 'record.restore',
        ...common,
        detail: { typeId: type.id, version: 5, changes: {}, restoredFrom: second.copyId, at: AT },
      },
    ]);

    const events = await asOwner(
      tenant,
      `select topic, payload
         from (select * from tenant.outbox union all select * from tenant.outbox_v2) o
        where payload->>'id' = $1 order by (payload->>'version')::int`,
      [row.id],
    );
    const event = (topic: string, version: number) => ({
      topic,
      payload: { typeId: type.id, id: row.id, version },
    });
    expect(events).toEqual([
      event('record.created', 1),
      event('record.updated', 2),
      event('record.restored', 3),
      event('record.deleted', 4),
      event('record.restored', 5),
    ]);
    const feed = await asOwner<{ kind: string }>(
      tenant,
      `select kind from tenant.change_log where record_id = $1::uuid order by version`,
      [row.id],
    );
    expect(feed.map((r) => r.kind)).toEqual([
      'created',
      'updated',
      'restored',
      'deleted',
      'restored',
    ]);
    expect(await stored(row.id)).toEqual({ ...born, version: 5, updated_by: null });
    // The history reads on, and tells that staff wrote it, never who.
    const { entries } = await storeOf().history(type.id, row.id);
    expect(entries.find((e) => e.version === 3)).toMatchObject({
      action: 'update',
      actor: { userId: null, staff: true, system: false },
      changes: text,
    });
  });

  it("forgets the tenant's kept totals once it wrote, and only then", async () => {
    const row = await create({ text: 'then' });
    const copy = await copyOf(row.id);
    const forgotten: string[] = [];
    const memory = { forget: (prefix: string) => void forgotten.push(prefix) };
    const deps = {
      db,
      schema,
      policy: systemPolicy(),
      actor: { userId: null, staffId: STAFF, requestId: 'test.copy-back' },
      totals: { memory, head: () => null, version: 1 } as never,
    };
    await writeBackRecord(deps, type.id, copy, source(), allFields);
    expect(forgotten).toEqual([]);
    await remove(row.id, 1);
    await writeBackRecord(deps, type.id, copy, source(), allFields);
    expect(forgotten).toEqual([`${tenant.tenantId}:`]);
  });

  it('a record of another type with the same id keeps its row, links, keys and files', async () => {
    const parent = await targetRecord();
    const [mine, theirs] = [await file(), await file()];
    const [email, twinMail] = [mail(), mail()];
    const row = await create({ text: 'then', email, files: [mine], owner: parent.id });
    await storeOf().create(twin.id, {
      id: row.id,
      values: byId(twin, { text: 'twin', email: twinMail, files: [theirs], owner: parent.id }),
    });
    const copy = await copyOf(row.id);
    const twinFacts = async () => ({
      row: await storeOf().get(twin.id, row.id),
      file: await fileState(theirs),
      rows: await asOwner(
        tenant,
        `select (select count(*)::int from tenant.record_links
                  where from_type_id = $1::uuid and from_record_id = $2::uuid) as links,
                (select count(*)::int from tenant.record_unique_keys
                  where type_id = $1::uuid and record_id = $2::uuid) as keys`,
        [twin.id, row.id],
      ),
    });
    const before = await twinFacts();
    expect(before.rows).toEqual([{ links: 1, keys: 1 }]);
    await remove(row.id, 1);
    await back(copy);
    await update(row.id, 3, { email: null, files: null });
    await back(copy);
    expect((await get(row.id))?.values).toEqual(copy.values);
    expect(await twinFacts()).toEqual(before);
  });

  // ---------- reading a copy ----------

  it('readCopied answers the live records asked for, each once, in the order asked', async () => {
    const a = await create({
      text: 'a',
      long_text: 'long a',
      money: { amount: 1, currency: 'EUR' },
    });
    const b = await create({ text: 'b' });
    const gone = await create({ text: 'gone' });
    await remove(gone.id, 1);
    const elsewhere = await storeOf().create(twin.id, { values: byId(twin, { text: 'twin' }) });
    const foreign = await createRecordStore({
      db: getTenantDb(other.tenantId),
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.copy-back' },
    }).create(type.id, { values: {} });
    const asked = [b.id, gone.id, 'no id', a.id, elsewhere.id, b.id, foreign.id, newId()];
    expect(await readCopied(db, type, asked)).toEqual([
      { id: b.id, values: b.values },
      { id: a.id, values: a.values },
    ]);
    // Only the fields of the type it is given.
    const lesser = { ...type, fields: type.fields.filter((x) => x.key === 'text') };
    expect(await readCopied(db, lesser, [a.id])).toEqual([
      { id: a.id, values: byId(type, { text: 'a' }) },
    ]);
    expect(await readCopied(db, type, [])).toEqual([]);
    const many = Array.from({ length: 201 }, () => newId());
    expect(await issuesOf(readCopied(db, type, many))).toEqual([['ids', 'out_of_range']]);
    expect(await readCopied(db, type, many.slice(1))).toEqual([]);
  });

  it('readCopied reads the layout of the copy, whatever the live tenant has', async () => {
    const plain = typeIn(sampleSchema(), storage);
    const values = byId(plain, { text: 'copied', long_text: 'long copied', number: 6 });
    for (const [layout, liveLayout] of [
      ['legacy', 'split'],
      ['split', 'legacy'],
      ['copying', 'split'],
    ] as const) {
      const [copied, running] = [await createTestTenant(), await createTestTenant()];
      try {
        await setRecordStorage(copied.tenantId, layout === 'copying' ? 'legacy' : layout);
        await setRecordStorage(running.tenantId, liveLayout);
        const copyDb = getTenantDb(copied.tenantId);
        const made = await createRecordStore({
          db: copyDb,
          schema: sampleSchema(),
          policy: systemPolicy(),
          actor: { userId: USER, staffId: null, requestId: 'test.copy-back' },
        }).create(plain.id, { values });
        const raw = await insertRawRecord(copyDb, plain.id, values);
        const wanted = [
          { id: made.id, values },
          { id: raw.id, values },
        ];
        const ids = [made.id, raw.id];
        expect(await readCopied(copyDb, plain, ids), layout).toEqual(wanted);
        // A handle that is no `getTenantDb`: only its own transaction says the layout.
        const foreignDb: Pick<TenantDb, 'read'> = {
          read: (fn) =>
            withConn('admin', copied.target, async (c) => {
              await c.query('begin');
              await c.query(`select set_config('app.tenant_id', $1, true)`, [copied.tenantId]);
              try {
                return await fn({
                  tenantId: copied.tenantId,
                  storage: { records: layout },
                  query: (text, params) => c.query(text, params as unknown[]),
                } as TenantReadTx);
              } finally {
                await c.query('rollback');
              }
            }),
        };
        expect(await readCopied(foreignDb, plain, ids), layout).toEqual(wanted);
        // Also from inside a transaction of a live tenant in the other layout.
        const inside = await getTenantDb(running.tenantId).read(() =>
          readCopied(foreignDb, plain, ids),
        );
        expect(inside, layout).toEqual(wanted);
      } finally {
        await purgeTenant(copied.tenantId);
        await purgeTenant(running.tenantId);
      }
    }
  });
});

// ---------- who can reach it ----------

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const MODULE = 'packages/records/src/store/write-back';
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"`])([^'"`\n]+)\1/g;
const SKIPPED = new Set(['node_modules', 'dist', '.next', '.turbo', 'coverage']);

function codeFiles(dir: string): string[] {
  if (!existsSync(join(root, dir))) return [];
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : codeFiles(path);
    return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(entry.name) ? [path] : [];
  });
}
/** True when the text of `file` names `store/write-back`, relatively or through the package. */
const importsIt = (file: string, text: string): boolean =>
  [...text.matchAll(SPECIFIER)].some(([, , specifier = '']) => {
    const plain = specifier.replace(/\.[a-z]+$/, '');
    if (!specifier.startsWith('.')) return /(^|\/)store\/write-back$/.test(plain);
    return posix.join(posix.dirname(file), plain) === MODULE;
  });

describe('who can reach a write-back', () => {
  it('the scan sees every way to import the file', () => {
    const at = 'packages/records/src/store/get.ts';
    expect(importsIt(at, `import { x } from './write-back.ts';`)).toBe(true);
    expect(importsIt(at, `const m = await import('./write-back');`)).toBe(true);
    expect(
      importsIt('apps/a/src/b.ts', `export * from '@erp/records/src/store/write-back.ts';`),
    ).toBe(true);
    expect(
      importsIt('tools/x/y.mjs', `import '../../packages/records/src/store/write-back.ts';`),
    ).toBe(true);
    expect(importsIt(at, `import { x } from './write.ts';`)).toBe(false);
  });

  it('nothing but src/system.ts imports store/write-back.ts, tests included', () => {
    const files = ['packages', 'apps', 'tools'].flatMap(codeFiles);
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain(`${MODULE}.ts`);
    const self = 'packages/records/test/copy-back/write-back.test.ts';
    const importers = files.filter(
      (file) => file !== self && importsIt(file, readFileSync(join(root, file), 'utf8')),
    );
    expect(importers).toEqual(['packages/records/src/system.ts']);
  });

  it('src/index.ts exports neither function, and a store has no such member', () => {
    expect(recordsIndex).not.toHaveProperty('writeBackRecord');
    expect(recordsIndex).not.toHaveProperty('readCopied');
    const store = createRecordStore({
      db: getTenantDb(newId()),
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor: { userId: null, staffId: STAFF, requestId: 'test.copy-back' },
    });
    expect(Object.keys(store).filter((k) => /back|restore|copi/i.test(k))).toEqual([]);
  });

  it('the topics workflows.trigger acts on do not hold record.restored', () => {
    const file = 'packages/server/src/jobs/workflows-trigger.ts';
    const text = readFileSync(join(root, file), 'utf8');
    const map = /const TOPICS = new Map<[^>]*>\(\[([\s\S]*?)\]\);/.exec(text)?.[1] ?? '';
    const topics = [...map.matchAll(/\[\s*'([^']+)'/g)].map((m) => m[1]);
    expect(topics.sort()).toEqual(['record.created', 'record.deleted', 'record.updated']);
    // The map alone decides: an event of another topic ends the job before it looks further.
    expect(text).toMatch(/TOPICS\.get\(/);
  });
});
