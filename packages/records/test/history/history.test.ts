// The history of records (step T03S03; docs/contracts/records.md §6.13, permissions.md §3.4,
// §3.9; design part 03, D3 and D4): one `record_versions` row per create, update and remove,
// written and rolled back with its write, and `store.history` read through the reader's read rule
// and field modes of now, on both storage settings.
import {
  type Actor,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type ConflictError,
  createRecordStore,
  type HistoryEntry,
  type HistoryPage,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { changedSince } from '../../src/store/history.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const READER = newId();

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
const issuesIn = (e: unknown): unknown =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;

interface StoredVersion {
  version: number;
  action: string;
  changes: Record<string, unknown>;
  base_version: number | null;
  cause: unknown;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  command_id: string | null;
}

describe.each(STORAGES)('record history on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;

  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const byId = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as never;
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
    ...over,
  });
  const typed = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: { [type.id]: rule(over) },
  });
  const store = (
    policy: AccessPolicy = systemPolicy(),
    actor: Partial<Actor> = {},
    schema: SchemaView = sampleSchema(),
  ): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.history', ...actor },
    });
  const writer = () => store();
  /** The stored history rows of a record, oldest first, read as the table owner would. */
  const stored = (id: string): Promise<StoredVersion[]> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<StoredVersion & Record<string, unknown>>(
        `select version, action, changes, base_version, cause, actor_user_id::text,
                actor_staff_id::text, command_id::text
         from tenant.record_versions where record_id = $1::uuid order by version`,
        [id],
      );
      await c.query('rollback');
      return rows;
    });
  /** The `changes` of the audit rows of a record, oldest first. */
  const audited = (id: string): Promise<unknown[]> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query(
        `select detail from tenant.audit_log where object_id = $1 order by (detail->>'version')::int`,
        [id],
      );
      await c.query('rollback');
      return rows.map((r) => (r.detail as { changes: unknown }).changes);
    });
  /** Every page of a history, with the sizes of the pages. */
  const allPages = async (s: RecordStore, id: string, limit: number) => {
    const pages: HistoryPage[] = [];
    let cursor: string | undefined;
    do {
      const page = await s.history(type.id, id, { limit, ...(cursor ? { cursor } : {}) });
      pages.push(page);
      cursor = page.nextCursor;
    } while (cursor && pages.length < 50);
    return pages;
  };
  const versions = (entries: HistoryEntry[]) => entries.map((e) => e.version);

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const found = sampleSchema().types.find((t) => t.storage === storage);
    if (!found) throw new Error(`no ${storage} sample type`);
    type = found;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('create, update (an empty one too) and remove each write one row with the audit changes', async () => {
    const s = writer();
    const made = await s.create(type.id, { values: byId({ text: 'One', number: 1 }) });
    const changed = await s.update(type.id, made.id, {
      expectedVersion: 1,
      values: byId({ text: 'Two', number: 1, long_text: 'note' }),
    });
    const empty = await s.update(type.id, made.id, { expectedVersion: 2, values: {} });
    expect(empty.version).toBe(3);
    await s.remove(type.id, made.id, { expectedVersion: 3 });

    const rows = await stored(made.id);
    expect(rows.map((r) => [r.version, r.action])).toEqual([
      [1, 'create'],
      [2, 'update'],
      [3, 'update'],
      [4, 'delete'],
    ]);
    expect(rows[0]?.changes).toEqual(byId({ text: [null, 'One'], number: [null, 1] }));
    expect(rows[1]?.changes).toEqual(byId({ text: ['One', 'Two'], long_text: [null, 'note'] }));
    expect(rows[2]?.changes).toEqual({});
    expect(rows[3]?.changes).toEqual({});
    for (const r of rows) {
      expect(r).toMatchObject({
        actor_user_id: USER,
        actor_staff_id: null,
        base_version: null,
        cause: null,
        command_id: null,
      });
    }
    // The audit row and its changes stay exactly as they were (records.md §6.12).
    expect(await audited(made.id)).toEqual(rows.map((r) => r.changes));
    expect(changed.version).toBe(2);
  });

  it('a refused write leaves no history row, and a failed history row undoes the write', async () => {
    const s = writer();
    const made = await s.create(type.id, { values: byId({ text: 'Kept' }) });
    // Refused after the row was written: the rule on the new row is false.
    const keep = store(
      typed({
        update: {
          allow: true,
          when: { v: 1, root: { op: 'eq', left: { field: f('text') }, right: { value: 'Kept' } } },
        },
      }),
    );
    expect(
      await errorOf(() =>
        keep.update(type.id, made.id, { expectedVersion: 1, values: byId({ text: 'Gone' }) }),
      ),
    ).toBeInstanceOf(ForbiddenError);
    // Refused by the version rule.
    expect(
      (
        (await errorOf(() =>
          s.update(type.id, made.id, { expectedVersion: 7, values: byId({ text: 'Late' }) }),
        )) as ConflictError
      ).code,
    ).toBe('CONFLICT');
    expect((await stored(made.id)).map((r) => r.version)).toEqual([1]);

    // A history row of version 2 already there: the update's own row fails, so its write is undone.
    await withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(
        `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action)
         values ($1::uuid, $2::uuid, $3::uuid, 2, 'update')`,
        [tenant.tenantId, type.id, made.id],
      );
      await c.query('commit');
    });
    const failed = await errorOf(() =>
      s.update(type.id, made.id, { expectedVersion: 1, values: byId({ text: 'Lost' }) }),
    );
    expect(failed).toBeInstanceOf(Error);
    const row = await s.get(type.id, made.id);
    expect(row?.version).toBe(1);
    expect(row?.values).toEqual(byId({ text: 'Kept' }));
    expect(await audited(made.id)).toHaveLength(1);
    // The same holds for a remove.
    expect(await errorOf(() => s.remove(type.id, made.id, { expectedVersion: 1 }))).toBeInstanceOf(
      Error,
    );
    expect((await s.get(type.id, made.id))?.version).toBe(1);
  });

  it('a create refused on its new row leaves neither the record nor a history row', async () => {
    const id = newId();
    const onlyOpen = store(
      typed({
        create: {
          allow: true,
          when: { v: 1, root: { op: 'eq', left: { field: f('text') }, right: { value: 'open' } } },
        },
      }),
    );
    // The rule is asked on the stored row, so the insert has happened when it is refused.
    expect(
      await errorOf(() => onlyOpen.create(type.id, { id, values: byId({ text: 'shut' }) })),
    ).toBeInstanceOf(ForbiddenError);
    expect(await writer().get(type.id, id)).toBeNull();
    expect(await stored(id)).toEqual([]);
    expect(await audited(id)).toEqual([]);
    // The same id is free, and its create writes the one row.
    await onlyOpen.create(type.id, { id, values: byId({ text: 'open' }) });
    expect((await stored(id)).map((r) => [r.version, r.action])).toEqual([[1, 'create']]);
  });

  it('entries come newest first with the actor; a staff id is never given', async () => {
    const made = await writer().create(type.id, { values: byId({ text: 'A' }) });
    const staffId = newId();
    await store(systemPolicy(), { userId: null, staffId }).update(type.id, made.id, {
      expectedVersion: 1,
      values: byId({ text: 'B' }),
    });
    await store(systemPolicy(), { userId: null, staffId: null }).update(type.id, made.id, {
      expectedVersion: 2,
      values: byId({ text: 'C' }),
    });
    const page = await store(systemPolicy(), { userId: READER }).history(type.id, made.id);
    expect(page.nextCursor).toBeUndefined();
    expect(page.entries.map((e) => [e.version, e.action, e.actor])).toEqual([
      [3, 'update', { userId: null, staff: false, system: true }],
      [2, 'update', { userId: null, staff: true, system: false }],
      [1, 'create', { userId: USER, staff: false, system: false }],
    ]);
    expect(page.entries[0]?.changes).toEqual(byId({ text: ['B', 'C'] }));
    expect(page.entries[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(JSON.stringify(page)).not.toContain(staffId);
    expect(page.entries.every((e) => e.cause === undefined)).toBe(true);
  });

  it('hidden fields are absent as old and new value; an update of hidden fields only is left out', async () => {
    const secret = f('long_text');
    const s = writer();
    const made = await s.create(type.id, { values: byId({ text: 'T', long_text: 'S1' }) });
    await s.update(type.id, made.id, { expectedVersion: 1, values: byId({ long_text: 'S2' }) });
    await s.update(type.id, made.id, {
      expectedVersion: 2,
      values: byId({ text: 'U', long_text: 'S3' }),
    });
    await s.update(type.id, made.id, { expectedVersion: 3, values: {} });

    const reader = store(typed({ hidden: [secret] }), { userId: READER });
    const page = await reader.history(type.id, made.id);
    expect(page.entries.map((e) => [e.version, e.action, e.changes])).toEqual([
      [3, 'update', byId({ text: ['T', 'U'] })],
      [1, 'create', byId({ text: [null, 'T'] })],
    ]);
    const text = JSON.stringify(page);
    for (const value of ['S1', 'S2', 'S3', secret]) expect(text).not.toContain(value);

    // A read-only field is visible, so it is in the history like any other.
    const readonlyReader = store(typed({ readonly: [secret] }), { userId: READER });
    expect(versions((await readonlyReader.history(type.id, made.id)).entries)).toEqual([3, 2, 1]);
  });

  it('a field no longer in the type is absent from every entry', async () => {
    const gone = f('number');
    const s = writer();
    const made = await s.create(type.id, { values: byId({ text: 'N', number: 5 }) });
    await s.update(type.id, made.id, { expectedVersion: 1, values: byId({ number: 6 }) });
    await s.update(type.id, made.id, { expectedVersion: 2, values: byId({ text: 'M' }) });
    const schema = sampleSchema();
    for (const t of schema.types) t.fields = t.fields.filter((x) => x.id !== gone);
    const page = await store(systemPolicy(), { userId: READER }, schema).history(type.id, made.id);
    expect(page.entries.map((e) => [e.version, e.changes])).toEqual([
      [3, byId({ text: ['N', 'M'] })],
      [1, byId({ text: [null, 'N'] })],
    ]);
  });

  it('pages by limit and cursor across omitted entries; nothing shows what was omitted', async () => {
    const secret = f('long_text');
    const s = writer();
    const made = await s.create(type.id, { values: byId({ text: 'v1' }) });
    // Versions 2..13: every third one changes the visible text, the rest only the hidden field.
    for (let v = 1; v <= 12; v++) {
      const values = v % 3 === 0 ? byId({ text: `v${v + 1}` }) : byId({ long_text: `h${v + 1}` });
      await s.update(type.id, made.id, { expectedVersion: v, values });
    }
    const reader = store(typed({ hidden: [secret] }), { userId: READER });
    const all = await reader.history(type.id, made.id, { limit: 100 });
    expect(versions(all.entries)).toEqual([13, 10, 7, 4, 1]);
    expect(all.nextCursor).toBeUndefined();

    for (const limit of [1, 2, 3, 4, 5]) {
      const pages = await allPages(reader, made.id, limit);
      expect(pages.flatMap((p) => versions(p.entries))).toEqual([13, 10, 7, 4, 1]);
      // Every page but the last is full, and the last one is not empty.
      for (const p of pages.slice(0, -1)) expect(p.entries).toHaveLength(limit);
      expect(pages.at(-1)?.entries.length).toBeGreaterThan(0);
      expect(pages.at(-1)?.nextCursor).toBeUndefined();
    }
    // A cursor holds only the lowest version returned; the next page is what lies below it.
    const first = await reader.history(type.id, made.id, { limit: 3 });
    const full = writer();
    const page = await full.history(type.id, made.id, { limit: 6 });
    expect(versions(page.entries)).toEqual([13, 12, 11, 10, 9, 8]);
    expect(
      versions((await full.history(type.id, made.id, { cursor: first.nextCursor })).entries),
    ).toEqual([6, 5, 4, 3, 2, 1]);
    expect(
      versions((await reader.history(type.id, made.id, { cursor: first.nextCursor })).entries),
    ).toEqual([4, 1]);
  });

  it('pages across more omitted entries than one read of the table holds', async () => {
    const secret = f('long_text');
    const s = writer();
    /** History rows `from..to` of a record that each changed only the hidden field. */
    const hiddenUpdates = (recordId: string, from: number, to: number) =>
      withConn('admin', tenant.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        await c.query(
          `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, changes)
           select $1::uuid, $2::uuid, $3::uuid, g, 'update',
                  jsonb_build_object($4::text, jsonb_build_array('h' || g, 'h' || (g + 1)))
           from generate_series($5::int, $6::int) g`,
          [tenant.tenantId, type.id, recordId, secret, from, to],
        );
        await c.query('commit');
      });
    const visibleUpdate = (recordId: string, version: number) =>
      withConn('admin', tenant.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        await c.query(
          `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, changes)
           values ($1::uuid, $2::uuid, $3::uuid, $4::int, 'update', $5::jsonb)`,
          [tenant.tenantId, type.id, recordId, version, JSON.stringify(byId({ text: ['a', 'b'] }))],
        );
        await c.query('commit');
      });
    const reader = store(typed({ hidden: [secret] }), { userId: READER });

    // Version 1 the create, 2..451 hidden only, 452 visible: three reads of 200 rows.
    const long = await s.create(type.id, { values: byId({ text: 'a' }) });
    await hiddenUpdates(long.id, 2, 451);
    await visibleUpdate(long.id, 452);
    const first = await reader.history(type.id, long.id, { limit: 1 });
    expect(versions(first.entries)).toEqual([452]);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await reader.history(type.id, long.id, { limit: 1, cursor: first.nextCursor });
    expect(versions(second.entries)).toEqual([1]);
    expect(second.nextCursor).toBeUndefined();
    const both = await reader.history(type.id, long.id, { limit: 2 });
    expect(versions(both.entries)).toEqual([452, 1]);
    expect(both.nextCursor).toBeUndefined();
    expect(JSON.stringify([first, second, both])).not.toContain(secret);
    // Who sees the field gets every version once, in order, in full pages.
    const pages = await allPages(writer(), long.id, 100);
    expect(pages.map((p) => p.entries.length)).toEqual([100, 100, 100, 100, 52]);
    expect(pages.flatMap((p) => versions(p.entries))).toEqual(
      Array.from({ length: 452 }, (_, i) => 452 - i),
    );

    // Exactly one read of rows, of which only the create is left.
    const exact = await s.create(type.id, { values: byId({ text: 'a' }) });
    await hiddenUpdates(exact.id, 2, 200);
    const page = await reader.history(type.id, exact.id, { limit: 1 });
    expect(versions(page.entries)).toEqual([1]);
    expect(page.nextCursor).toBeUndefined();
  });

  it('an unknown, deleted or unreadable record has no history: NotFoundError', async () => {
    const s = writer();
    const mine = await s.create(type.id, { values: byId({ text: 'open' }) });
    const shut = await s.create(type.id, { values: byId({ text: 'shut' }) });
    const raw = await insertRawRecord(db, type.id, byId({ text: 'raw' }));
    const removed = await s.create(type.id, { values: byId({ text: 'removed' }) });
    await s.remove(type.id, removed.id, { expectedVersion: 1 });

    const open = typed({
      read: {
        allow: true,
        when: { v: 1, root: { op: 'eq', left: { field: f('text') }, right: { value: 'open' } } },
      },
    });
    const reader = store(open, { userId: READER });
    expect((await reader.history(type.id, mine.id)).entries).toHaveLength(1);
    for (const id of [shut.id, removed.id, newId(), 'not-an-id']) {
      expect(await errorOf(() => reader.history(type.id, id))).toBeInstanceOf(NotFoundError);
    }
    expect(await errorOf(() => s.history(newId(), mine.id))).toBeInstanceOf(NotFoundError);
    const closed = store(typed({ read: { allow: false } }), { userId: READER });
    expect(await errorOf(() => closed.history(type.id, mine.id))).toBeInstanceOf(NotFoundError);
    expect(await errorOf(() => store({ types: {} }).history(type.id, mine.id))).toBeInstanceOf(
      NotFoundError,
    );
    // A record written without history (a raw insert) has an empty history.
    expect(await s.history(type.id, raw.id)).toEqual({ entries: [] });
    // The record is looked up before the options are judged.
    expect(await errorOf(() => reader.history(type.id, shut.id, { limit: 0 }))).toBeInstanceOf(
      NotFoundError,
    );
  });

  it('refuses a limit outside 1 to 100 and a cursor of another record', async () => {
    const s = writer();
    const a = await s.create(type.id, { values: byId({ text: 'a' }) });
    await s.update(type.id, a.id, { expectedVersion: 1, values: byId({ text: 'b' }) });
    const b = await s.create(type.id, { values: byId({ text: 'c' }) });
    for (const limit of [0, 101, 1.5, -1, '5' as unknown as number]) {
      expect(issuesIn(await errorOf(() => s.history(type.id, a.id, { limit })))).toEqual([
        { path: 'limit', code: 'out_of_range' },
      ]);
    }
    expect((await s.history(type.id, a.id, { limit: 100 })).entries).toHaveLength(2);
    const first = await s.history(type.id, a.id, { limit: 1 });
    expect(first.nextCursor).toEqual(expect.any(String));
    for (const cursor of ['', 'x', '!!', Buffer.from('{"v":1}').toString('base64url')]) {
      expect(issuesIn(await errorOf(() => s.history(type.id, a.id, { cursor })))).toEqual([
        { path: 'cursor', code: 'invalid_cursor' },
      ]);
    }
    expect(
      issuesIn(await errorOf(() => s.history(type.id, b.id, { cursor: first.nextCursor }))),
    ).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
  });

  it('changedSince lists the fields of a range of versions and the rows found', async () => {
    const s = writer();
    const made = await s.create(type.id, { values: byId({ text: 'a', number: 1 }) });
    await s.update(type.id, made.id, { expectedVersion: 1, values: byId({ number: 2 }) });
    await s.update(type.id, made.id, { expectedVersion: 2, values: byId({ boolean: true }) });
    await s.update(type.id, made.id, { expectedVersion: 3, values: {} });
    const since = (from: number, to: number) =>
      db.read((tx) => changedSince(tx, type, made.id, from, to));
    expect(await since(1, 4)).toEqual({
      fields: new Set([f('number'), f('boolean')]),
      rows: 3,
    });
    expect(await since(2, 3)).toEqual({ fields: new Set([f('boolean')]), rows: 1 });
    expect(await since(3, 4)).toEqual({ fields: new Set(), rows: 1 });
    expect(await since(4, 9)).toEqual({ fields: new Set(), rows: 0 });
  });
});
