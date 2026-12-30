// Attachments in the record store (step T03S17; design part 03, D14 and section 4.2). The value of
// an `attachment` field is the list of its file ids; every save claims the ids newly added to it in
// its own transaction, and an id that cannot be claimed is refused with one code, `unknown_file`,
// whatever the reason. An id that leaves the value, every file of a deleted record and every file
// of a record a `cascade` rule deletes is detached. A file that was ever attached outside a record
// (a module holds it, or let it go) is claimed by nobody. On both storage settings.
import {
  type Actor,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  claimFiles,
  createRecordStore,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { asOwner, drainRules, STORAGES, typeIn } from '../links/delete-rules-fixture.ts';

const base = sampleSchema();
/** The target of `owner`: the `json` sample type. */
const TARGET_ID = typeIn(base, 'json').id;
const ADDED = {
  json: { files: newId(), docs: newId(), owner: newId() },
  table: { files: newId(), docs: newId(), owner: newId() },
};

/**
 * The sample schema with two `attachment` fields on each type, `files` and `docs`, and `owner`
 * (`reference` to the `json` type, `cascade`).
 */
function attachmentSchema(): SchemaView {
  return {
    types: base.types.map((t) => {
      const ids = ADDED[t.storage];
      const extra: FieldDef[] = [
        { id: ids.files, key: 'files', type: 'attachment' },
        { id: ids.docs, key: 'docs', type: 'attachment' },
        {
          id: ids.owner,
          key: 'owner',
          type: 'reference',
          targetTypeId: TARGET_ID,
          onDelete: 'cascade',
        },
      ];
      return { ...t, fields: [...t.fields, ...extra] };
    }),
  };
}

/** The id of the sample field `text` of `t`. */
const textOf = (t: RecordTypeDef): string =>
  (t.fields.find((f) => f.key === 'text') as FieldDef).id;

interface FileSpec {
  /** The uploader; default the saving user. */
  by?: string;
  /** Written by the system-file writer: `uploaded_by` null (overrides `by`). */
  system?: boolean;
  status?: 'uploading' | 'scanning' | 'clean' | 'infected' | 'failed';
  kind?: 'attachment' | 'logo';
  /** Bytes deleted (`deleted_at` set). */
  deleted?: boolean;
  /** Held by some record already. */
  held?: boolean;
  /** Held by a module outside any record (`attached_at` alone), or let go by it. */
  module?: 'held' | 'let go';
}
interface FileState {
  type_id: string | null;
  record_id: string | null;
  field_id: string | null;
  attached: boolean;
  detached: boolean;
}

/** One `tenant.file_objects` row of tenant `t`, written as the table owner; its id. */
async function fileIn(t: TestTenant, user: string, spec: FileSpec = {}): Promise<string> {
  const id = newId();
  await asOwner(
    t,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by,
        type_id, record_id, field_id, attached_at, deleted_at, detached_at)
     values ($1::uuid, $2::uuid, $3, $4, 'text/plain', 10, $5, $6::uuid,
             $7::uuid, $8::uuid, $9::uuid, case when $10 then now() end,
             case when $11 then now() end, case when $12 then now() end)`,
    [
      t.tenantId,
      id,
      spec.kind ?? 'attachment',
      `file ${id}.txt`,
      spec.status ?? 'clean',
      spec.system ? null : (spec.by ?? user),
      spec.held ? TARGET_ID : null,
      spec.held ? newId() : null,
      spec.held ? newId() : null,
      spec.held === true || spec.module !== undefined,
      spec.deleted === true,
      spec.module === 'let go',
    ],
  );
  return id;
}

const stateOf = async (t: TestTenant, id: string): Promise<FileState | undefined> =>
  (
    await asOwner<FileState>(
      t,
      `select type_id::text as type_id, record_id::text as record_id, field_id::text as field_id,
              attached_at is not null as attached, detached_at is not null as detached
         from tenant.file_objects where id = $1::uuid`,
      [id],
    )
  )[0];

/** The error `fn` throws, or the text 'no error was thrown'. */
const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
/** True when `e` is the refusal `unknown_file` of exactly the fields `fieldIds`. */
const isUnknownFile = (e: unknown, fieldIds: string[]): boolean =>
  e instanceof ValidationError &&
  JSON.stringify(e.issues) ===
    JSON.stringify(fieldIds.map((path) => ({ path, code: 'unknown_file' })));

describe.each(STORAGES)('attachments on %s storage', (storage) => {
  let tenant: TestTenant;
  let other: TestTenant;
  let db: TenantDb;
  const user = newId();
  const schema = attachmentSchema();
  const type = typeIn(schema, storage);
  const target = typeIn(schema, 'json');
  const FILES = ADDED[storage].files;
  const DOCS = ADDED[storage].docs;
  const OWNER = ADDED[storage].owner;
  const storeOf = (actor: Partial<Actor> = {}, policy: AccessPolicy = systemPolicy()) =>
    createRecordStore({
      db,
      schema,
      policy,
      actor: { userId: user, staffId: null, requestId: 'test.attachments', ...actor },
    }) as RecordStore;
  const store = () => storeOf();
  const file = (spec: FileSpec = {}) => fileIn(tenant, user, spec);
  const state = (id: string) => stateOf(tenant, id);
  const create = (values: Record<string, unknown>) =>
    store().create(type.id, { values: values as never });
  const unattached = { type_id: null, record_id: null, field_id: null, attached: false };

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  it('a create claims each new file for its field of the record, in the transaction of the save', async () => {
    const [a, b, c] = [await file(), await file({ status: 'scanning' }), await file()];
    const row = await create({ [FILES]: [a, b], [DOCS]: [c] });
    expect(row.values[FILES]).toEqual([a, b]);
    expect(row.values[DOCS]).toEqual([c]);
    for (const [id, field] of [
      [a, FILES],
      [b, FILES],
      [c, DOCS],
    ] as const) {
      expect(await state(id)).toEqual({
        type_id: type.id,
        record_id: row.id,
        field_id: field,
        attached: true,
        detached: false,
      });
    }
    // `attached_at` is `now()` of the save's transaction: the time of its audit row.
    const [times] = await asOwner<{ same: boolean }>(
      tenant,
      `select f.attached_at = a.at as same from tenant.file_objects f, tenant.audit_log a
        where f.id = $1::uuid and a.object_id = $2 and a.action = 'record.create'`,
      [a, row.id],
    );
    expect(times?.same).toBe(true);
  });

  it('every reason a file cannot be claimed gives unknown_file, and nothing is written', async () => {
    const foreign = await fileIn(other, user);
    const refused: Record<string, string> = {
      "another user's file": await file({ by: newId() }),
      "another tenant's file": foreign,
      'a file another record holds': await file({ held: true }),
      'a file whose bytes are deleted': await file({ deleted: true }),
      'a failed file': await file({ status: 'failed' }),
      'an infected file': await file({ status: 'infected' }),
      'an unfinished upload': await file({ status: 'uploading' }),
      'a logo': await file({ kind: 'logo' }),
      'an id that names no file': newId(),
    };
    const good = await file();
    for (const [reason, id] of Object.entries(refused)) {
      const before = await state(id);
      const e = await errorOf(() => create({ [FILES]: [good, id] }));
      expect(isUnknownFile(e, [FILES]), `${reason}: ${String(e)}`).toBe(true);
      // The save is rolled back: the good file is not claimed, the refused one is unchanged.
      expect(await state(good), reason).toMatchObject({ ...unattached, detached: false });
      expect(await state(id), reason).toEqual(before);
    }
    expect(await stateOf(other, foreign)).toMatchObject(unattached);
    // Each field with a refused id is named once, in the order of the type's fields.
    const e = await errorOf(() =>
      create({ [FILES]: [refused['a logo'] as string], [DOCS]: [newId()] }),
    );
    expect(isUnknownFile(e, [FILES, DOCS]), String(e)).toBe(true);
  });

  it('an update claims the ids it adds and detaches the ids it removes', async () => {
    const [a, b, c] = [await file(), await file(), await file()];
    const row = await create({ [FILES]: [a, b] });
    const next = await store().update(type.id, row.id, {
      expectedVersion: row.version,
      values: { [FILES]: [b, c] },
    });
    expect(next.values[FILES]).toEqual([b, c]);
    expect(await state(a)).toMatchObject({ record_id: row.id, field_id: FILES, detached: true });
    expect(await state(b)).toMatchObject({ record_id: row.id, field_id: FILES, detached: false });
    expect(await state(c)).toMatchObject({ record_id: row.id, field_id: FILES, detached: false });
    // A detached file stays the record's: it cannot be claimed again, by this record or another.
    expect(
      isUnknownFile(
        await errorOf(() =>
          store().update(type.id, row.id, {
            expectedVersion: next.version,
            values: { [FILES]: [b, c, a] },
          }),
        ),
        [FILES],
      ),
    ).toBe(true);
    expect(isUnknownFile(await errorOf(() => create({ [DOCS]: [a] })), [DOCS])).toBe(true);
    // Clearing the field detaches the rest.
    await store().update(type.id, row.id, {
      expectedVersion: next.version,
      values: { [FILES]: null },
    });
    expect(await state(b)).toMatchObject({ detached: true });
    expect(await state(c)).toMatchObject({ detached: true });
  });

  it('a refused update claims nothing and detaches nothing', async () => {
    const [a, b, theirs] = [await file(), await file(), await file({ by: newId() })];
    const row = await create({ [FILES]: [a] });
    const e = await errorOf(() =>
      store().update(type.id, row.id, {
        expectedVersion: row.version,
        values: { [FILES]: [b, theirs] },
      }),
    );
    expect(isUnknownFile(e, [FILES])).toBe(true);
    expect(await state(a)).toMatchObject({ record_id: row.id, detached: false });
    expect(await state(b)).toMatchObject(unattached);
    expect((await store().get(type.id, row.id))?.values[FILES]).toEqual([a]);
  });

  it('a merged save claims too', async () => {
    const a = await file();
    const row = await create({ [textOf(type)]: 'merge me' });
    await store().update(type.id, row.id, { expectedVersion: 1, values: { [DOCS]: null } });
    const merged = await store().update(type.id, row.id, {
      expectedVersion: 1,
      values: { [FILES]: [a] },
    });
    expect(merged.version).toBe(3);
    expect(await state(a)).toMatchObject({ record_id: row.id, field_id: FILES, detached: false });
  });

  it('two records claiming one file at once: one wins, the other is unknown_file', async () => {
    for (let round = 0; round < 3; round++) {
      const id = await file();
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, () => create({ [FILES]: [id] })),
      );
      const made = results.filter((r) => r.status === 'fulfilled');
      const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(made).toHaveLength(1);
      expect(refused).toHaveLength(5);
      for (const r of refused) expect(isUnknownFile(r.reason, [FILES])).toBe(true);
      const winner = (made[0] as PromiseFulfilledResult<{ id: string }>).value.id;
      expect(await state(id)).toMatchObject({ record_id: winner, field_id: FILES });
    }
  });

  it('a value sent for a read-only or hidden attachment field is dropped and claims nothing', async () => {
    const all = systemPolicy().all as TypePolicy;
    const locked = (rule: 'readonly' | 'hidden'): AccessPolicy => ({
      types: { [target.id]: all, [type.id]: { ...all, [rule]: [FILES] } },
    });
    for (const rule of ['readonly', 'hidden'] as const) {
      const id = await file();
      const row = await storeOf({}, locked(rule)).create(type.id, {
        values: { [FILES]: [id], [textOf(type)]: rule } as never,
      });
      expect((await store().get(type.id, row.id))?.values[FILES]).toBeUndefined();
      expect(await state(id), rule).toMatchObject(unattached);
    }
  });

  it('a write without a user adds no file: unknown_file', async () => {
    const id = await file();
    const e = await errorOf(() =>
      commitChange(db, {
        actor: { userId: null, staffId: null, requestId: 'test.attachments.system' },
        action: 'test.claim',
        object: { kind: 'record', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => claimFiles(tx, type, newId(), { userId: null }, { [FILES]: [null, [id]] }),
        audit: () => ({}),
        events: () => [],
      }),
    );
    expect(isUnknownFile(e, [FILES])).toBe(true);
    expect(await state(id)).toMatchObject(unattached);
  });

  /** `claimFiles` of `id` into a new record's `FILES` in one change of `actor`. */
  const claimAs = (actor: { userId: string | null; staffId: string | null }, id: string) =>
    errorOf(() =>
      commitChange(db, {
        actor: { ...actor, requestId: 'test.attachments.claim' },
        action: 'test.claim',
        object: { kind: 'record', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => claimFiles(tx, type, newId(), actor, { [FILES]: [null, [id]] }),
        audit: () => ({}),
        events: () => [],
      }),
    );
  const noUser = { userId: null, staffId: null };

  it('a system write claims a system file (uploaded_by null), through the store too', async () => {
    const id = await file({ system: true, status: 'scanning' });
    const row = await storeOf({ userId: null }).create(type.id, {
      values: { [FILES]: [id] } as never,
    });
    expect(await state(id)).toMatchObject({
      type_id: type.id,
      record_id: row.id,
      field_id: FILES,
      attached: true,
      detached: false,
    });
    expect((await store().get(type.id, row.id))?.values[FILES]).toEqual([id]);
  });

  it('a system file has every other condition of a claim: held, deleted, failed, infected, uploading or a logo is unknown_file', async () => {
    const specs: FileSpec[] = [
      { held: true },
      { deleted: true },
      { status: 'infected' },
      { status: 'failed' },
      { status: 'uploading' },
      { kind: 'logo' },
    ];
    for (const spec of specs) {
      const id = await file({ ...spec, system: true });
      const before = await state(id);
      expect(isUnknownFile(await claimAs(noUser, id), [FILES]), JSON.stringify(spec)).toBe(true);
      expect(await state(id)).toEqual(before);
    }
    // Another tenant's system file is no file here.
    const elsewhere = await fileIn(other, user, { system: true });
    expect(isUnknownFile(await claimAs(noUser, elsewhere), [FILES])).toBe(true);
  });

  it("a user's write cannot claim a system file, and a system write cannot claim a user's", async () => {
    const system = await file({ system: true });
    const e = await errorOf(() => create({ [FILES]: [system] }));
    expect(isUnknownFile(e, [FILES])).toBe(true);
    expect(await state(system)).toMatchObject(unattached);
    const mine = await file();
    expect(isUnknownFile(await claimAs(noUser, mine), [FILES])).toBe(true);
    expect(await state(mine)).toMatchObject(unattached);
    // A staff write without a user adds no file at all, not even a system file.
    const staff = { userId: null, staffId: newId() };
    expect(isUnknownFile(await claimAs(staff, system), [FILES])).toBe(true);
    expect(await state(system)).toMatchObject(unattached);
  });

  it('a file a module holds or let go is unknown_file to a save by a person and by the system', async () => {
    for (const module of ['held', 'let go'] as const) {
      // With an uploader and without one, so `attached_at` alone refuses each save.
      const ofUser = await file({ module });
      const ofNobody = await file({ module, system: true });
      const before = [await state(ofUser), await state(ofNobody)];
      expect(before[1]).toEqual({ ...unattached, attached: true, detached: module === 'let go' });
      const byUser = await errorOf(() => create({ [FILES]: [ofUser] }));
      expect(isUnknownFile(byUser, [FILES]), `${module}: ${String(byUser)}`).toBe(true);
      const bySystem = await errorOf(() =>
        storeOf({ userId: null }).create(type.id, { values: { [FILES]: [ofNobody] } as never }),
      );
      expect(isUnknownFile(bySystem, [FILES]), `${module}: ${String(bySystem)}`).toBe(true);
      expect([await state(ofUser), await state(ofNobody)]).toEqual(before);
    }
  });

  it('a system file claimed once is refused to a second claim', async () => {
    const id = await file({ system: true });
    const first = await storeOf({ userId: null }).create(type.id, {
      values: { [FILES]: [id] } as never,
    });
    const e = await errorOf(() =>
      storeOf({ userId: null }).create(type.id, { values: { [FILES]: [id] } as never }),
    );
    expect(isUnknownFile(e, [FILES])).toBe(true);
    expect(isUnknownFile(await claimAs(noUser, id), [FILES])).toBe(true);
    expect(await state(id)).toMatchObject({ record_id: first.id, field_id: FILES });
  });

  it('a deleted record detaches every file it holds, matched by type and record', async () => {
    const [a, b, c] = [await file(), await file(), await file()];
    const row = await create({ [FILES]: [a], [DOCS]: [b] });
    // A record of the other type with the same id holds `c`: record ids are unique per type only.
    const twin = typeIn(schema, storage === 'json' ? 'table' : 'json');
    const twinFiles = ADDED[twin.storage].files;
    await store().create(twin.id, { id: row.id, values: { [twinFiles]: [c] } as never });
    await store().remove(type.id, row.id, { expectedVersion: row.version });
    expect(await state(a)).toMatchObject({ record_id: row.id, detached: true });
    expect(await state(b)).toMatchObject({ record_id: row.id, detached: true });
    expect(await state(c)).toMatchObject({ type_id: twin.id, record_id: row.id, detached: false });
  });

  it('a cascade delete by the delete rules detaches the files of the records it deletes', async () => {
    const [a, b] = [await file(), await file()];
    const parent = await store().create(target.id, {
      values: { [textOf(target)]: 'parent' } as never,
    });
    const child = await create({ [OWNER]: parent.id, [FILES]: [a] });
    const keep = await create({ [FILES]: [b] });
    await store().remove(target.id, parent.id, { expectedVersion: parent.version });
    const run = await drainRules(db, schema, { typeId: target.id, id: parent.id });
    expect(run.deleted).toContain(child.id);
    expect(await state(a)).toMatchObject({ record_id: child.id, field_id: FILES, detached: true });
    expect(await state(b)).toMatchObject({ record_id: keep.id, detached: false });
  });
});
