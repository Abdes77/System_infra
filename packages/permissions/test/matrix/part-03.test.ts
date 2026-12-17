// The record-store permission matrix of part 03 (docs/design/part-03.md section 5, "Cases for
// K2"; D18; KPI K2 beside the frozen `../contract/matrix.test.ts`). Every case of
// `part-03-oracle.ts` runs through `buildAccessPolicy` and the record store on both storage
// settings: history, merging of stale saves, replayed commands, unique refusals and the delete
// rules. Other users' records and saves are made through a `systemPolicy()` store, the stored
// state is read through one, and what is observed must be what the reference model expects.
// The file rows (T03S21) read and download files through `attachedFiles` and `fileForDownload`,
// the gate of `files.info` and `files.download`, and save attachment values through the store.
import { isDeepStrictEqual } from 'node:util';
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  applyDeleteRules,
  attachedFiles,
  buildUniqueKeys,
  ConflictError,
  createRecordStore,
  fileForDownload,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  ReferencedError,
  reconcileFieldSettings,
  type SchemaView,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type HeldConn, heldConn } from '../../../db/test/held-conn.ts';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import { actorOf, fieldId, OTHER, STORAGES, tableOf, USER } from '../contract/support.ts';
import {
  adminRole,
  FILE_RECORD,
  FILES,
  type FileCase,
  type FileOutcome,
  HELD,
  type Held,
  type KeyValues,
  type Operation,
  type Origin,
  type Outcome,
  originOf,
  type Part03Case,
  POINTING,
  POINTING_STATES,
  part03Cases,
  part03FileCases,
  part03FileSchema,
  part03Schema,
  valuesOf,
  withoutField,
} from './part-03-oracle.ts';

const SCHEMA = part03Schema();
const typeIn = (schema: SchemaView, storage: string): RecordTypeDef => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} type`);
  return found;
};

/** The refusals the oracle names; any other error is thrown on. */
function refusal(e: unknown): 'not_found' | 'forbidden' {
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ForbiddenError) return 'forbidden';
  throw e;
}

it('the matrix of part 03 has at least 90 cases (design part 03, section 5)', () => {
  const count = STORAGES.reduce((n, s) => n + part03Cases(typeIn(SCHEMA, s)).length, 0);
  expect(count).toBeGreaterThanOrEqual(90);
});

describe.each(STORAGES)('permission matrix of part 03 on %s storage', (storage) => {
  const type = typeIn(SCHEMA, storage);
  const typeId = type.id;
  const key = new Map(type.fields.map((f) => [f.id, f.key]));
  let tenant: TestTenant;
  let db: TenantDb;
  let token = 0;

  const sys = (actor = OTHER): RecordStore =>
    createRecordStore({ db, schema: SCHEMA, policy: systemPolicy(), actor: actorOf(actor) });
  const as = (roles: RoleDef[], schema = SCHEMA): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy: buildAccessPolicy(roles, { id: USER }),
      actor: actorOf(USER),
    });
  const stored = (id: string) => sys().get(typeId, id);
  /** The table owner's connection, kept open between the reads of the cases (`heldConn`). */
  let owner: HeldConn;
  /** Runs `sql` as the table owner, under the tenant's row security. */
  const asOwner = <T>(sql: string, params: unknown[]): Promise<T[]> =>
    owner.run(async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, params);
      await c.query('commit');
      return rows as T[];
    });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    owner = heldConn('admin', tenant.target);
    // `text` is unique: start its keys the way a publish does, and build them to the end.
    for (const { fieldId: field } of await reconcileFieldSettings({ db, schema: SCHEMA })) {
      for (let more = true; more; ) {
        ({ more } = await buildUniqueKeys({ db, schema: SCHEMA }, { fieldId: field, limit: 500 }));
      }
    }
  });
  afterAll(async () => {
    owner?.close();
    await purgeTenant(tenant.tenantId);
  });

  /** Field keys of a row, in the order the oracle reports them. */
  const shownIn = (op: Operation, row: RecordRow) =>
    [op.field, 'long_text'].filter((k) => row.values[fieldId(type, k)] !== undefined);
  const originsIn = (op: Operation, row: RecordRow | null, keys: string[]) =>
    Object.fromEntries(
      keys.map((k) => [k, originOf(op, k, row?.values[fieldId(type, k)])]),
    ) as Record<string, Origin>;
  /** The refusal as the oracle names it, provided the stored row did not change. */
  async function unchanged(id: string, before: RecordRow | null, outcome: Outcome) {
    return isDeepStrictEqual(await stored(id), before)
      ? outcome
      : `${JSON.stringify(outcome)}, yet changed`;
  }

  /** A record of another user with the operation's base values and, after it, their save. */
  async function theirRecord(op: Operation): Promise<RecordRow> {
    const made = await sys().create(typeId, { values: valuesOf(type, op.base) });
    if (!op.theirs) return made;
    const values = valuesOf(type, op.theirs);
    return sys().update(typeId, made.id, { expectedVersion: 1, values });
  }

  async function history(c: Part03Case): Promise<Outcome | string> {
    const { op } = c;
    const made = await sys().create(typeId, { values: valuesOf(type, op.base) });
    let version = 1;
    for (const save of op.saves ?? []) {
      await sys().update(typeId, made.id, {
        expectedVersion: version++,
        values: valuesOf(type, save),
      });
    }
    const store = op.removed ? as(c.roles, withoutField(SCHEMA, op.removed)) : as(c.roles);
    const options = op.limit === undefined ? {} : { limit: op.limit };
    try {
      const page = await store.history(typeId, made.id, options);
      const text = JSON.stringify(page);
      const valuesOfField = (k: string) =>
        [op.base, ...(op.saves ?? [])].flatMap((v) => (k in v ? [JSON.stringify(v[k])] : []));
      const seen = (k: string) =>
        text.includes(fieldId(type, k)) || valuesOfField(k).some((v) => text.includes(v));
      if (op.removed === undefined && op.limit === undefined) {
        const named = page.entries.some((e) => fieldId(type, op.field) in e.changes);
        return { named, valueSeen: valuesOfField(op.field).some((v) => text.includes(v)) };
      }
      const versions = page.entries.map((e) => e.version);
      const more = page.nextCursor !== undefined;
      return op.removed === undefined
        ? { versions, more }
        : { versions, more, removedSeen: seen(op.removed) };
    } catch (e) {
      return refusal(e);
    }
  }

  async function update(c: Part03Case, n: number): Promise<Outcome | string> {
    const { op } = c;
    // The value another record holds is the case's own, so the unique cases do not meet.
    const mark = (v: KeyValues): KeyValues =>
      typeof v.text === 'string' ? { ...v, text: `${v.text}-${n}` } : v;
    const holder = op.holder
      ? await sys().create(typeId, { values: valuesOf(type, mark(op.holder)) })
      : null;
    const record = await theirRecord(op);
    const before = await stored(record.id);
    const values = valuesOf(type, mark(op.patch ?? {}));
    try {
      const saved = await as(c.roles).update(typeId, record.id, { expectedVersion: 1, values });
      const after = await stored(record.id);
      const keys = [op.field, 'long_text'];
      // A marked value that was stored is the caller's.
      const origins = originsIn(op, after, keys);
      if (op.field === 'text' && after?.values[fieldId(type, 'text')] === `taken-${n}`) {
        origins.text = 'mine';
      }
      return { saved: { version: saved.version, stored: origins, shown: shownIn(op, saved) } };
    } catch (e) {
      if (e instanceof ConflictError) {
        const conflict = e.fields === undefined ? null : e.fields.map((id) => key.get(id) ?? id);
        return unchanged(record.id, before, { conflict, shown: shownIn(op, e.current) });
      }
      if (e instanceof ValidationError && holder) {
        return unchanged(record.id, before, refused(e, holder, `taken-${n}`));
      }
      return unchanged(record.id, before, refusal(e));
    }
  }

  /** A unique refusal: its issues by field key, and which secret any part of it gives away. */
  function refused(e: ValidationError, holder: RecordRow, value: string): Outcome {
    const texts = [
      e.message,
      String(e),
      e.stack ?? '',
      JSON.stringify(e),
      JSON.stringify(e.issues),
    ];
    const leaks = [
      ...(texts.some((t) => t.includes(holder.id)) ? ['record id'] : []),
      ...(texts.some((t) => t.includes(value)) ? ['value'] : []),
    ];
    const issues = e.issues.map((i) => ({ field: key.get(i.path) ?? i.path, code: i.code }));
    return { refused: issues, leaks };
  }

  async function create(c: Part03Case, n: number): Promise<Outcome | string> {
    const { op } = c;
    const value = `taken-${n}`;
    const holder = await sys().create(typeId, {
      values: valuesOf(type, { ...op.holder, text: value }),
    });
    const id = newId();
    const values = valuesOf(type, { ...op.patch, text: value });
    try {
      const made = await as(c.roles).create(typeId, { id, values });
      const after = await stored(id);
      const origins = originsIn(op, after, [op.field, 'long_text']);
      if (after?.values[fieldId(type, 'text')] === value) origins.text = 'mine';
      return { saved: { version: made.version, stored: origins, shown: shownIn(op, made) } };
    } catch (e) {
      const outcome = e instanceof ValidationError ? refused(e, holder, value) : refusal(e);
      return (await stored(id)) === null ? outcome : `${JSON.stringify(outcome)}, yet stored`;
    }
  }

  async function remove(c: Part03Case): Promise<Outcome | string> {
    const record = await theirRecord(c.op);
    const before = await stored(record.id);
    try {
      await as(c.roles).remove(typeId, record.id, { expectedVersion: 1 });
      return (await stored(record.id)) === null ? 'deleted' : 'deleted, yet still stored';
    } catch (e) {
      if (e instanceof ConflictError) {
        const conflict = e.fields === undefined ? null : e.fields.map((id) => key.get(id) ?? id);
        return unchanged(record.id, before, { conflict, shown: shownIn(c.op, e.current) });
      }
      return unchanged(record.id, before, refusal(e));
    }
  }

  const countRows = async () =>
    Number(
      (
        await asOwner<{ n: string }>(
          `select count(*)::text as n from ${tableOf(type)} where type_id = $1::uuid`,
          [typeId],
        )
      )[0]?.n,
    );

  async function replay(c: Part03Case): Promise<Outcome | string> {
    const { op } = c;
    const commandId = newId();
    const admin = as([adminRole(type)]);
    if (op.kind === 'replay create') {
      const input = { values: valuesOf(type, op.base), commandId };
      const first = await admin.create(typeId, input);
      const rows = await countRows();
      try {
        const again = await as(c.roles).create(typeId, input);
        const shown = originsIn(op, again, shownIn(op, again));
        const outcome = {
          replayed: { same: again.id === first.id, version: again.version, shown },
        };
        return (await countRows()) === rows
          ? outcome
          : `${JSON.stringify(outcome)}, yet written again`;
      } catch (e) {
        const outcome = refusal(e);
        return (await countRows()) === rows ? outcome : `${outcome}, yet written again`;
      }
    }
    const made = await sys().create(typeId, { values: valuesOf(type, op.base) });
    const input = { expectedVersion: 1, values: valuesOf(type, op.patch ?? {}), commandId };
    await admin.update(typeId, made.id, input);
    await sys().update(typeId, made.id, {
      expectedVersion: 2,
      values: valuesOf(type, op.theirs ?? {}),
    });
    const before = await stored(made.id);
    try {
      const again = await as(c.roles).update(typeId, made.id, input);
      const shown = originsIn(op, again, shownIn(op, again));
      return unchanged(made.id, before, {
        replayed: { same: again.id === made.id, version: again.version, shown },
      });
    } catch (e) {
      return unchanged(made.id, before, refusal(e));
    }
  }

  /** The pointing record after the delete rules ran: its newest history row and stored state. */
  async function pointingState(op: Operation, pointing: string, target: string): Promise<string> {
    const [last] = await asOwner<{
      version: number;
      action: string;
      cause: unknown;
      user_id: string | null;
      staff_id: string | null;
    }>(
      `select version, action, cause, actor_user_id::text as user_id, actor_staff_id::text as staff_id
       from tenant.record_versions where record_id = $1::uuid order by version desc limit 1`,
      [pointing],
    );
    const row = await stored(pointing);
    const link = row?.values[fieldId(type, op.via ?? '')];
    if (last?.version === 1 && row?.version === 1 && link === target)
      return POINTING_STATES.unchanged;
    const bySystem =
      last !== undefined &&
      last.user_id === null &&
      last.staff_id === null &&
      isDeepStrictEqual(last.cause, { kind: 'link', typeId, recordId: target });
    if (bySystem && last.action === 'update' && row !== null && link === undefined) {
      return POINTING_STATES.cleared;
    }
    if (bySystem && last.action === 'delete' && row === null) return POINTING_STATES.deleted;
    return JSON.stringify({ last, link: link ?? null, live: row !== null });
  }

  async function link(c: Part03Case): Promise<Outcome | string> {
    const { op } = c;
    const via = op.via as string;
    const target = await sys(USER).create(typeId, { values: valuesOf(type, op.base) });
    const pointing = await sys(OTHER).create(typeId, {
      values: valuesOf(type, { ...POINTING, [via]: target.id }),
    });
    const caller = as(c.roles);
    // Whether the caller sees the pointing record, and whether it may edit it (it may not).
    const pointingSeen = (await caller.getMany(typeId, [pointing.id])).length > 0;
    const probe = { expectedVersion: 1, values: valuesOf(type, { long_text: 'probe' }) };
    const pointingEditable = await caller.update(typeId, pointing.id, probe).then(
      () => true,
      (e: unknown) => refusal(e) === undefined,
    );
    const before = await stored(target.id);
    let outcome: 'deleted' | 'referenced' | 'not_found' | 'forbidden';
    try {
      await caller.remove(typeId, target.id, { expectedVersion: 1 });
      outcome = 'deleted';
    } catch (e) {
      if (e instanceof ReferencedError) {
        // The refusal names no pointing record.
        if (`${e.message} ${JSON.stringify(e)}`.includes(pointing.id))
          return 'referenced, naming it';
        outcome = 'referenced';
      } else {
        outcome = refusal(e);
      }
    }
    const after = await stored(target.id);
    if (outcome === 'deleted' ? after !== null : !isDeepStrictEqual(after, before)) {
      return `${outcome}, yet the target is ${after === null ? 'gone' : 'changed'}`;
    }
    // What the job `records.links.apply` does after the delete (or nothing, for a live target).
    for (let more = true; more; ) {
      ({ more } = await applyDeleteRules(
        { db, schema: SCHEMA },
        { typeId, recordId: target.id, limit: 200 },
      ));
    }
    return {
      target: outcome,
      pointing: await pointingState(op, pointing.id, target.id),
      pointingSeen,
      pointingEditable,
    };
  }

  function observe(c: Part03Case, n: number): Promise<Outcome | string> {
    switch (c.op.kind) {
      case 'history':
        return history(c);
      case 'update':
        return update(c, n);
      case 'create':
        return create(c, n);
      case 'remove':
        return remove(c);
      case 'replay update':
      case 'replay create':
        return replay(c);
      case 'link':
        return link(c);
    }
  }

  it.each(part03Cases(type))('$name (part 03, section 5)', async (c) => {
    expect(await observe(c, ++token)).toEqual(c.expected);
  });
});

const FILE_SCHEMA = part03FileSchema();

it('the file rows of the matrix of part 03 have at least 120 cases (design part 03, section 5)', () => {
  const count = STORAGES.reduce((n, s) => n + part03FileCases(typeIn(FILE_SCHEMA, s)).length, 0);
  expect(count).toBeGreaterThanOrEqual(120);
});

describe.each(STORAGES)(
  'file rows of the permission matrix of part 03 on %s storage',
  (storage) => {
    const type = typeIn(FILE_SCHEMA, storage);
    const typeId = type.id;
    const filesField = fieldId(type, FILES);
    let tenant: TestTenant;
    let db: TenantDb;

    const sys = (actor = OTHER): RecordStore =>
      createRecordStore({ db, schema: FILE_SCHEMA, policy: systemPolicy(), actor: actorOf(actor) });
    /** The caller's store and what `files.info` and `files.download` read with. */
    const access = (roles: RoleDef[]) => {
      const policy = buildAccessPolicy(roles, { id: USER });
      const store = createRecordStore({ db, schema: FILE_SCHEMA, policy, actor: actorOf(USER) });
      return { db, store, schema: FILE_SCHEMA, policy };
    };
    /** The table owner's connection, kept open between the writes of the cases (`heldConn`). */
    let owner: HeldConn;
    const asOwner = <T>(sql: string, params: unknown[]): Promise<T[]> =>
      owner.run(async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        const rows = await c.query<T & Record<string, unknown>>(sql, params);
        await c.query('commit');
        return rows as T[];
      });

    /** An unattached attachment uploaded by `by`, `clean` or still `scanning`. */
    async function upload(by: string, status: 'clean' | 'scanning' = 'clean'): Promise<string> {
      const id = newId();
      await asOwner(
        `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', $3, 'text/plain', 10, $4, $5::uuid)`,
        [tenant.tenantId, id, `file ${id}.txt`, status, by],
      );
      return id;
    }
    /** Who holds file `id` now: this record (`held`, `detached` once let go), nobody (`free`). */
    async function fileState(id: string, recordId: string): Promise<string> {
      const [row] = await asOwner<{ record_id: string | null; detached: boolean }>(
        `select record_id::text as record_id, detached_at is not null as detached
         from tenant.file_objects where id = $1::uuid`,
        [id],
      );
      if (!row) return 'missing';
      if (row.record_id === null) return 'free';
      if (row.record_id !== recordId) return `held by ${row.record_id}`;
      return row.detached ? 'detached' : 'held';
    }

    /**
     * Another user's record holding the files of `HELD` in `files`, in that order; the scanner's
     * verdict `infected` and the removal of the bytes are written after the claim, as the jobs do.
     */
    async function heldRecord(): Promise<{ row: RecordRow; ids: Record<Held, string> }> {
      const ids = {} as Record<Held, string>;
      for (const h of HELD) ids[h] = await upload(OTHER, h === 'scanning' ? 'scanning' : 'clean');
      const row = await sys().create(typeId, {
        values: valuesOf(type, { ...FILE_RECORD, [FILES]: HELD.map((h) => ids[h]) }),
      });
      await asOwner(`update tenant.file_objects set status = 'infected' where id = $1::uuid`, [
        ids.infected,
      ]);
      await asOwner(`update tenant.file_objects set deleted_at = now() where id = $1::uuid`, [
        ids.deleted,
      ]);
      return { row, ids };
    }

    beforeAll(async () => {
      tenant = await createTestTenant();
      db = getTenantDb(tenant.tenantId);
      owner = heldConn('admin', tenant.target);
      for (const { fieldId: field } of await reconcileFieldSettings({ db, schema: FILE_SCHEMA })) {
        for (let more = true; more; ) {
          ({ more } = await buildUniqueKeys(
            { db, schema: FILE_SCHEMA },
            { fieldId: field, limit: 500 },
          ));
        }
      }
    });
    afterAll(async () => {
      owner?.close();
      await purgeTenant(tenant.tenantId);
    });

    async function read(c: FileCase): Promise<FileOutcome | string> {
      const { row, ids } = await heldRecord();
      const caller = access(c.roles);
      try {
        if (c.op.kind === 'info') {
          const files = await attachedFiles(caller, typeId, row.id, filesField);
          return { files: files.map((f) => (f.deleted ? `${f.status}, deleted` : f.status)) };
        }
        let fileId: string;
        if (c.op.file === 'elsewhere') {
          const other = await upload(OTHER);
          await sys().create(typeId, {
            values: valuesOf(type, { ...FILE_RECORD, [FILES]: [other] }),
          });
          fileId = other;
        } else {
          fileId = ids[c.op.file ?? 'clean'];
        }
        const check = await fileForDownload(caller, {
          typeId,
          recordId: row.id,
          fieldId: filesField,
          fileId,
        });
        return 'refused' in check
          ? check.refused
          : check.file.id === fileId
            ? 'link'
            : 'another file';
      } catch (e) {
        return refusal(e);
      }
    }

    async function save(c: FileCase): Promise<FileOutcome | string> {
      const { store } = access(c.roles);
      const mine = await upload(USER);
      if (c.op.kind === 'create') {
        const id = newId();
        try {
          await store.create(typeId, {
            id,
            values: valuesOf(type, { ...FILE_RECORD, [FILES]: [mine] }),
          });
        } catch (e) {
          const outcome = refusal(e);
          const state = await fileState(mine, id);
          return state === 'free' ? outcome : `${outcome}, yet the file is ${state}`;
        }
        const value = (await sys().get(typeId, id))?.values[filesField];
        const sent = isDeepStrictEqual(value, [mine]);
        return {
          saved: {
            value: sent ? 'sent' : value === undefined ? 'none' : 'unchanged',
            file: (await fileState(mine, id)) as 'held',
          },
        };
      }
      const { row, ids } = await heldRecord();
      const held = HELD.map((h) => ids[h]);
      const sent = c.op.kind === 'add' ? [...held, mine] : held.filter((id) => id !== ids.clean);
      const watched = c.op.kind === 'add' ? mine : ids.clean;
      const before = await sys().get(typeId, row.id);
      try {
        await store.update(typeId, row.id, {
          expectedVersion: 1,
          values: valuesOf(type, { long_text: 'f2', [FILES]: sent }),
        });
      } catch (e) {
        const outcome = refusal(e);
        const state = await fileState(watched, row.id);
        const unchanged = isDeepStrictEqual(await sys().get(typeId, row.id), before);
        const expected = c.op.kind === 'add' ? 'free' : 'held';
        return unchanged && state === expected ? outcome : `${outcome}, yet changed (${state})`;
      }
      const value = (await sys().get(typeId, row.id))?.values[filesField];
      return {
        saved: {
          value: isDeepStrictEqual(value, sent)
            ? 'changed'
            : isDeepStrictEqual(value, held)
              ? 'unchanged'
              : 'none',
          file: (await fileState(watched, row.id)) as 'held',
        },
      };
    }

    it.each(part03FileCases(type))('$name (part 03, section 5)', async (c) => {
      const observed = c.op.kind === 'info' || c.op.kind === 'download' ? read(c) : save(c);
      expect(await observed).toEqual(c.expected);
    });
  },
);
