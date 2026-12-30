// What a hand-over writes (step TIMPCOS03; docs/design/part-40-settings.md P13 and 4.2;
// autobuild/SPEC.md Q40.502, Q40.503): the version it needs, the same command sent again, the
// `save` values and rules evaluated with the new owner, the history row, audit row and event, the
// kept totals, and what happens when another write of the record comes at the same time. Who may
// hand a record over is `rights.test.ts`. On both storage settings, with computed fields in
// columns and in `data` or `extra`; `RECORDS_TEST_LAYOUT=legacy` runs the old layout.
//
// The writes at the same time are steered by a lock: another connection holds the record's row,
// the first write is seen waiting for it, then the second is seen waiting behind the first, and
// only then the row is let go (`inLine`).
import { type Actor, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  createTotalsMemory,
  type Expr,
  ensureRecordIndexFields,
  type FieldDef,
  fillRecordIndex,
  type RecordRow,
  type RecordStoreDeps,
  type RecordTypeDef,
  recomputeChanged,
  type SchemaView,
  type SetOwnerInput,
  setRecordOwner,
  type TypePolicy,
  tsQueryText,
  type ValidationError,
  type Values,
} from '../../src/index.ts';
import { indexPlanCounts, resetIndexPlanCounts } from '../../src/store/index-plan.ts';
import { insertRawRecord, sampleSchema, testRecordTable } from '../../src/testing.ts';
import { asOwner, eq, f, rule, STORAGES, type Storage, typeIn } from '../via/support.ts';
import { type Answered, answerOf, type Refusal } from './set-owner.ts';

const ME = newId();
const ANN = newId();
const BOB = newId();
const REQUEST = 'test.owner-write';

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const usd = (amount: number) => ({ amount, currency: 'USD' });
const MINE = 'owner = created_by';

/**
 * The sample schema with fields that read the owner on the sample type of `storage`: `text` (the
 * column `c_text` on the table type), `money` (`c_money`), `stage` (indexed) and `share`, whose
 * value goes away with the maker (a division by zero gives no value). `echo` reads `secret`. A
 * `note` points at the record; its `whose` is a `job` value that reads the record's owner.
 */
function owned(storage: Storage): SchemaView {
  const noteId = newId();
  const computed = (formula: string) => ({ computed: { formula } });
  const types = sampleSchema().types.map((t): RecordTypeDef => {
    if (t.storage !== storage) return t;
    const fields = t.fields.map((x): FieldDef => {
      if (x.key === 'text') return { ...x, ...computed(`IF(${MINE}, "mine", "given")`) };
      if (x.key === 'money') return { ...x, ...computed(`IF(${MINE}, price, price + fee)`) };
      return x;
    });
    const added: FieldDef[] = [
      { id: newId(), key: 'price', type: 'money' },
      { id: newId(), key: 'fee', type: 'money' },
      { id: newId(), key: 'secret', type: 'text' },
      { id: newId(), key: 'echo', type: 'text', ...computed('"echo " & secret') },
      {
        id: newId(),
        key: 'stage',
        type: 'text',
        indexed: true,
        ...computed(`IF(${MINE}, "keptstage", "handedstage")`),
      },
      { id: newId(), key: 'share', type: 'number', ...computed(`10 / IF(${MINE}, 1, 0)`) },
    ];
    return { ...t, fields: [...fields, ...added] };
  });
  const about = newId();
  const note: RecordTypeDef = {
    id: noteId,
    key: 'note',
    storage: 'json',
    labelFieldId: about,
    fields: [
      {
        id: about,
        key: 'about',
        type: 'reference',
        targetTypeId: typeIn({ types }, storage).id,
        indexed: true,
      },
      {
        id: newId(),
        key: 'whose',
        type: 'text',
        computed: { formula: 'IF(about.owner = about.created_by, "mine", "given")', stored: true },
      },
    ],
  };
  return { types: [...types, note] };
}

/** `schema` with one rule on its type of `storage`. */
const ruled = (schema: SchemaView, storage: Storage, check: string) => {
  const id = newId();
  const types = schema.types.map((t) =>
    t.id === typeIn(schema, storage).id ? { ...t, rules: [{ id, check, message: {} }] } : t,
  );
  const view: SchemaView = { types };
  // A rule that does not plan would be checked by nothing.
  expect(plansOf(view).types.get(typeIn(view, storage).id)?.rules).toHaveLength(1);
  return { schema: view, ruleId: id };
};

describe.each(STORAGES)('what setRecordOwner writes on %s storage', (storage) => {
  /** Without computed fields and with them; the type has the same id in both. */
  const plain = sampleSchema();
  const formulas = owned(storage);
  const type = typeIn(formulas, storage);
  const note = formulas.types.find((t) => t.key === 'note') as RecordTypeDef;
  const id = (key: string) => f(type, key);
  const vals = (values: Record<string, unknown>): Values =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [id(k), v])) as Values;
  const table = storage === 'json' ? testRecordTable() : `tenant.${type.table}`;
  let tenant: TestTenant;
  let db: TenantDb;

  /** A tenant with the fields of `formulas` ready, as `tenant` and `db`. */
  const prepare = async (placement?: 'shared') => {
    tenant = await createTestTenant({ placement });
    db = getTenantDb(tenant.tenantId);
    // The stored values and the index are used as they are, not computed again on each read.
    const plans = plansOf(formulas);
    for (const [typeId, p] of plans.types) {
      for (const [fieldId, field] of p.computed) {
        if (field.mode === 'read') throw new Error('every computed field here is stored');
        await asOwner(
          tenant,
          `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
           values ($1::uuid, $2::uuid, $3::uuid, $4, 'ready')`,
          [tenant.tenantId, fieldId, typeId, formulaHash(plans, fieldId)],
        );
      }
    }
    await ensureRecordIndexFields(db, formulas);
    // The fill takes a field a minute after it was flagged.
    const now = () => new Date(Date.now() + 61_000);
    const budget = { remainingMs: () => 5_000, expired: () => false };
    expect((await fillRecordIndex(db, formulas, budget, { now })).done).toBe(true);
  };
  /** Runs `run` in a tenant whose types are all in the shared record table: their index is the subject. */
  const inSharedTable = async (run: () => Promise<void>) => {
    const own = { tenant, db };
    try {
      await prepare('shared');
      await run();
    } finally {
      if (tenant !== own.tenant) await purgeTenant(tenant.tenantId);
      ({ tenant, db } = own);
    }
  };

  beforeAll(() => prepare());
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  // ---------- the callers ----------

  const ALLOW = { allow: true };
  const wide = (over: Partial<TypePolicy> = {}): AccessPolicy => {
    const all = rule({ read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW });
    return { types: { [note.id]: all, [type.id]: { ...all, ...over } } };
  };
  const depsOf = (
    schema: SchemaView = plain,
    over: Partial<TypePolicy> = {},
    actor: Partial<Actor> = {},
  ): RecordStoreDeps => ({
    db,
    schema,
    policy: wide(over),
    actor: { userId: ME, staffId: null, requestId: REQUEST, ...actor },
  });
  const storeOf = (...args: Parameters<typeof depsOf>) => createRecordStore(depsOf(...args));
  const mine = (values: Record<string, unknown> = {}, schema: SchemaView = plain) =>
    storeOf(schema).create(type.id, { values: vals(values) });
  const give = (deps: RecordStoreDeps, record: RecordRow, input: Partial<SetOwnerInput> = {}) =>
    setRecordOwner(deps, type.id, record.id, {
      expectedVersion: record.version,
      ownerId: ANN,
      ...input,
    });

  // ---------- what is stored ----------

  /** The row's own columns, and all that writes left of the record, oldest first. */
  const kept = (recordId: string) =>
    withConn('admin', tenant.target, async (c) => {
      const query = (sql: string) => c.query<Record<string, unknown>>(sql, [recordId]);
      await c.query(`select set_config('app.tenant_id', $1, false)`, [tenant.tenantId]);
      const [row] = await query(
        `select owner_id::text as owner, created_by::text as maker, updated_by::text as updater,
                version, deleted_at is not null as deleted
           from ${table} where id = $1::uuid`,
      );
      return {
        row,
        history: await query(
          `select version, action, changes, base_version, cause, command_id::text as command,
                  actor_user_id::text as "user", actor_staff_id::text as staff
             from tenant.record_versions where record_id = $1::uuid order by version`,
        ),
        audit: await query(
          `select action, object_kind as kind, detail, request_id as request,
                  actor_user_id::text as "user", actor_staff_id::text as staff
             from tenant.audit_log where object_id = $1::text and action <> 'record.raw_insert'
             order by at, id`,
        ),
        events: await query(
          `select topic, payload from tenant.outbox
            where payload ->> 'id' = $1::text and topic <> 'record.raw_inserted'
            order by created_at, id`,
        ),
        commands: await query(
          `select command_id::text as id, action from tenant.command_log
            where object_id = $1::text order by command_id`,
        ),
      };
    });
  /** The error of a call that is refused with `wanted` and leaves everything as it was. */
  const refused = async (
    recordId: string,
    wanted: Refusal,
    call: () => Promise<unknown>,
  ): Promise<Error> => {
    const before = await kept(recordId);
    const answer = await answerOf(call);
    expect(answer.outcome).toBe(wanted);
    expect(await kept(recordId)).toEqual(before);
    if (answer.outcome === 'done') throw new Error('not reached');
    return answer.error;
  };
  const issuesOf = (error: Error) => (error as ValidationError).issues;
  const textOf = (error: Error) =>
    JSON.stringify([error.message, error.stack, ...Object.values(error)]);

  it('beforeWrite runs first, with and without a commandId: what it throws leaves the record and the command id as they were', async () => {
    const record = await mine();
    const before = await kept(record.id);
    const stop = new Error('stop');
    let refuse = true;
    const asked: string[] = [];
    const guarded: RecordStoreDeps = {
      ...depsOf(),
      beforeWrite: async (tx) => {
        asked.push(tx.tenantId);
        if (refuse) throw stop;
      },
    };
    const commandId = newId();
    await expect(give(guarded, record)).rejects.toBe(stop);
    await expect(give(guarded, record, { commandId })).rejects.toBe(stop);
    expect(asked).toEqual([tenant.tenantId, tenant.tenantId]);
    expect(await kept(record.id)).toEqual(before);

    // Once it lets the write go, the same command id is free.
    refuse = false;
    const given = await give(guarded, record, { commandId });
    expect(given).toMatchObject({ ownerId: ANN, version: record.version + 1 });
    expect(asked).toHaveLength(3);
  });

  // ---------- the version ----------

  it('refuses every version but the stored one with a conflict that names no fields', async () => {
    const record = await mine({ number: 1 });
    // The change since version 1 is of another field than the owner: `update` would merge.
    const now = await storeOf().update(type.id, record.id, {
      expectedVersion: 1,
      values: vals({ number: 2 }),
    });
    for (const expectedVersion of [1, 3, 2_147_483_647]) {
      const error = await refused(record.id, 'conflict', () =>
        give(depsOf(), record, { expectedVersion }),
      );
      expect(error).toBeInstanceOf(ConflictError);
      expect(error).not.toHaveProperty('fields');
      expect((error as ConflictError).current).toEqual(now);
    }
    // Control: the stored version is taken.
    expect(await give(depsOf(), now)).toMatchObject({ ownerId: ANN, version: 3 });
  });

  it('shows in a conflict no hidden field and no computed field that reads one', async () => {
    const record = await mine({ secret: 'whisper', number: 4 }, formulas);
    const stale = { expectedVersion: 7 };
    const hiding = depsOf(formulas, { hidden: [id('secret')] });
    const error = await refused(record.id, 'conflict', () => give(hiding, record, stale));
    const { values } = (error as ConflictError).current;
    expect(values).not.toHaveProperty(id('secret'));
    expect(values).not.toHaveProperty(id('echo'));
    expect(textOf(error)).not.toContain('whisper');
    expect((error as ConflictError).current).toEqual(
      await createRecordStore(hiding).get(type.id, record.id),
    );
    // Control: whoever may see them gets both.
    const open = await refused(record.id, 'conflict', () => give(depsOf(formulas), record, stale));
    expect((open as ConflictError).current.values).toMatchObject(
      vals({ secret: 'whisper', echo: 'echo whisper', number: 4 }),
    );
  });

  it('lets a later update merge from the version before the hand-over', async () => {
    const record = await mine({ number: 1 });
    await give(depsOf(), record);
    const merged = await storeOf().update(type.id, record.id, {
      expectedVersion: 1,
      values: vals({ number: 2 }),
    });
    expect(merged).toMatchObject({ ownerId: ANN, version: 3, values: vals({ number: 2 }) });
    const { history } = await kept(record.id);
    expect(history.map((h) => [h.version, h.action, h.changes, h.base_version])).toEqual([
      [1, 'create', vals({ number: [null, 1] }), null],
      [2, 'update', {}, null],
      [3, 'update', vals({ number: [1, 2] }), 1],
    ]);
  });

  // ---------- the same command again ----------

  it('writes once for a command sent twice and keeps its id in the history row', async () => {
    const record = await mine({ number: 1 });
    const commandId = newId();
    const first = await give(depsOf(), record, { commandId });
    const once = await kept(record.id);
    expect(once.history.map((h) => [h.version, h.command])).toEqual([
      [1, null],
      [2, commandId],
    ]);
    expect(once.audit.map((a) => a.action)).toEqual(['record.create', 'record.owner']);
    expect(once.events.map((e) => e.topic)).toEqual(['record.created', 'record.updated']);
    expect(once.commands).toEqual([{ id: commandId, action: 'record.owner' }]);
    // The giver no longer owns the record, so as a new command this would be refused.
    expect(await give(depsOf(), record, { commandId })).toEqual(first);
    expect(await kept(record.id)).toEqual(once);
    await refused(record.id, 'forbidden', () => give(depsOf(), first, { commandId: newId() }));
  });

  it('answers a repeat with the first new owner, whatever owner and version it carries', async () => {
    const record = await mine();
    const commandId = newId();
    const first = await give(depsOf(), record, { commandId });
    const once = await kept(record.id);
    for (const input of [{ ownerId: BOB }, { ownerId: 'nobody' }, { expectedVersion: 0 }]) {
      expect(await give(depsOf(), record, { ...input, commandId })).toEqual(first);
    }
    expect(await kept(record.id)).toEqual(once);
  });

  it('does not find the record on a repeat once the giver may no longer read it', async () => {
    const record = await mine({ long_text: 'whisper' });
    const commandId = newId();
    const own: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
    };
    const deps = depsOf(plain, { read: { allow: true, when: own } });
    // The hand-over itself still answers, as an `update` out of one's own sight does.
    expect(await give(deps, record, { commandId })).toMatchObject({ ownerId: ANN, version: 2 });
    const error = await refused(record.id, 'not_found', () => give(deps, record, { commandId }));
    expect(textOf(error)).not.toContain('whisper');
    // The same when the type is not readable at all any more.
    const blind = depsOf(plain, { read: { allow: false } });
    await refused(record.id, 'not_found', () => give(blind, record, { commandId }));
  });

  it('does not find the record on a repeat once it is deleted', async () => {
    const record = await mine();
    const commandId = newId();
    await give(depsOf(), record, { commandId });
    await storeOf().remove(type.id, record.id, { expectedVersion: 2 });
    await refused(record.id, 'not_found', () => give(depsOf(), record, { commandId }));
  });

  it('leaves out of a repeat a field hidden since and the computed field that reads it', async () => {
    const record = await mine({ secret: 'whisper', number: 4 }, formulas);
    const commandId = newId();
    const first = await give(depsOf(formulas), record, { commandId });
    expect(first.values).toMatchObject(vals({ secret: 'whisper', echo: 'echo whisper' }));
    const once = await kept(record.id);
    const hiding = depsOf(formulas, { hidden: [id('secret')] });
    const again = await give(hiding, record, { commandId });
    const { [id('secret')]: _secret, [id('echo')]: _echo, ...visible } = first.values;
    expect(again).toEqual({ ...first, values: visible });
    expect(await kept(record.id)).toEqual(once);
  });

  it('refuses the id of a command of somebody else or for something else and tells nothing', async () => {
    const record = await mine({ long_text: 'whisper' });
    const commandId = newId();
    const given = await give(depsOf(), record, { commandId });
    const others: (() => Promise<unknown>)[] = [
      // The new owner, a third person, and a support session of the giver.
      () => give(depsOf(plain, {}, { userId: ANN }), given, { commandId }),
      () => give(depsOf(plain, {}, { userId: BOB }), given, { commandId }),
      () => give(depsOf(plain, {}, { staffId: newId() }), record, { commandId }),
      // Another action on the record.
      () => storeOf().update(type.id, record.id, { expectedVersion: 2, values: {}, commandId }),
      () => storeOf().remove(type.id, record.id, { expectedVersion: 2, commandId }),
    ];
    for (const call of others) {
      const error = await refused(record.id, 'validation', call);
      expect(issuesOf(error)).toEqual([{ path: 'commandId', code: 'key_reused' }]);
      for (const told of ['whisper', record.id, ANN]) expect(textOf(error)).not.toContain(told);
    }
    // Another record, and the id of an earlier update of this very record.
    const next = await mine();
    const reused = await refused(next.id, 'validation', () => give(depsOf(), next, { commandId }));
    expect(issuesOf(reused)).toEqual([{ path: 'commandId', code: 'key_reused' }]);
    const saved = newId();
    const changed = await storeOf().update(type.id, next.id, {
      expectedVersion: 1,
      values: {},
      commandId: saved,
    });
    const taken = await refused(next.id, 'validation', () =>
      give(depsOf(), changed, { commandId: saved }),
    );
    expect(issuesOf(taken)).toEqual([{ path: 'commandId', code: 'key_reused' }]);
  });

  it('refuses a malformed command id together with the rest, and a refusal claims no id', async () => {
    const record = await mine();
    const issue = { path: 'commandId', code: 'invalid_format' };
    for (const commandId of ['', 'again', newId().toUpperCase(), 7 as unknown as string]) {
      const error = await refused(record.id, 'validation', () =>
        give(depsOf(), record, { commandId }),
      );
      expect(issuesOf(error)).toEqual([issue]);
    }
    const all = await refused(record.id, 'validation', () =>
      give(depsOf(), record, { commandId: 'again', ownerId: 'nobody', expectedVersion: 0 }),
    );
    expect(issuesOf(all)).toEqual([
      issue,
      { path: 'expectedVersion', code: 'out_of_range' },
      { path: 'ownerId', code: 'invalid_id' },
    ]);
    // The id of a refused hand-over is still free.
    const commandId = newId();
    await refused(record.id, 'conflict', () =>
      give(depsOf(), record, { commandId, expectedVersion: 2 }),
    );
    expect(await give(depsOf(), record, { commandId })).toMatchObject({ ownerId: ANN, version: 2 });
  });

  // ---------- the input, the values and the rules ----------

  it('takes any lower-case UUID as the new owner and reports a bad one beside a bad version', async () => {
    const record = await mine();
    const invalid = { path: 'ownerId', code: 'invalid_id' };
    for (const ownerId of [
      '',
      'nobody',
      ANN.toUpperCase(),
      ` ${ANN}`,
      `{${ANN}}`,
      null,
      undefined,
      7,
      [ANN],
    ]) {
      const error = await refused(record.id, 'validation', () =>
        give(depsOf(), record, { ownerId: ownerId as string }),
      );
      expect(issuesOf(error)).toEqual([invalid]);
    }
    const both = await refused(record.id, 'validation', () =>
      give(depsOf(), record, { ownerId: 'nobody', expectedVersion: 1.5 }),
    );
    expect(issuesOf(both)).toEqual([{ path: 'expectedVersion', code: 'out_of_range' }, invalid]);
    // The store knows no members: nobody has this id.
    const stranger = newId();
    expect((await give(depsOf(), record, { ownerId: stranger })).ownerId).toBe(stranger);
  });

  it('stores the save fields that read the owner anew and lists them in the changes', async () => {
    const sent = { number: 4, secret: 'whisper', price: eur(100), fee: eur(25) };
    const record = await mine(sent, formulas);
    expect(record.values).toEqual(
      vals({
        ...sent,
        text: 'mine',
        money: eur(100),
        echo: 'echo whisper',
        stage: 'keptstage',
        share: 10,
      }),
    );
    const given = await give(depsOf(formulas), record);
    // `share` has no value any more; what does not read the owner stays.
    expect(given.values).toEqual(
      vals({
        ...sent,
        text: 'given',
        money: eur(125),
        echo: 'echo whisper',
        stage: 'handedstage',
      }),
    );
    // A schema without the formulas shows what is stored, not what a read computes.
    const bare: SchemaView = {
      types: formulas.types.map((t) => ({
        ...t,
        fields: t.fields.map(({ computed: _computed, ...x }) => x),
      })),
    };
    expect(await storeOf(bare).get(type.id, record.id)).toEqual(given);
    const changes = vals({
      text: ['mine', 'given'],
      money: [eur(100), eur(125)],
      stage: ['keptstage', 'handedstage'],
      share: [10, null],
    });
    const { history, audit } = await kept(record.id);
    expect(history[1]?.changes).toEqual(changes);
    expect(audit[1]?.detail).toEqual({ typeId: type.id, version: 2, changes, owner: [ME, ANN] });
  });

  it('is found in lists and search under the new value of a save field, not under the old', () =>
    inSharedTable(async () => {
      const record = await mine({ price: eur(100) }, formulas);
      const store = storeOf(formulas);
      const listed = async (stage: string) => {
        resetIndexPlanCounts();
        const { rows } = await store.list({ typeId: type.id, filter: eq(id('stage'), stage) });
        // The record index answered, not a scan of the rows.
        expect(indexPlanCounts()).toMatchObject({ lookup: 1, scan: 0 });
        return rows.some((r) => r.id === record.id);
      };
      /** The candidates of the search index, as `records.search` takes them. */
      const searched = async (word: string) => {
        const found = await asOwner<{ id: string }>(
          tenant,
          `select record_id::text as id from tenant.search_index
          where type_id = $1::uuid and tsv @@ to_tsquery('simple', $2)`,
          [type.id, tsQueryText([word])],
        );
        return found.some((r) => r.id === record.id);
      };
      const found = async () => ({
        kept: [await listed('keptstage'), await searched('keptstage')],
        handed: [await listed('handedstage'), await searched('handedstage')],
      });
      expect(await found()).toEqual({ kept: [true, true], handed: [false, false] });
      await give(depsOf(formulas), record);
      expect(await found()).toEqual({ kept: [false, false], handed: [true, true] });
    }));

  it('leaves lists and search with the new value only, wherever the type lives', async () => {
    const record = await mine({ price: eur(100) }, formulas);
    const found = async (stage: string) => {
      const { rows } = await storeOf(formulas).list({
        typeId: type.id,
        filter: eq(id('stage'), stage),
      });
      const hits = await asOwner<{ id: string }>(
        tenant,
        `select record_id::text as id from tenant.search_index
          where type_id = $1::uuid and tsv @@ to_tsquery('simple', $2)`,
        [type.id, tsQueryText([stage])],
      );
      return [rows, hits].map((list) => list.some((r) => r.id === record.id));
    };
    expect([await found('keptstage'), await found('handedstage')]).toEqual([
      [true, true],
      [false, false],
    ]);
    await give(depsOf(formulas), record);
    expect([await found('keptstage'), await found('handedstage')]).toEqual([
      [false, false],
      [true, true],
    ]);
  });

  it('lets a job value of a linked record that reads the owner follow once the job has run', async () => {
    const record = await mine({}, formulas);
    const whose = f(note, 'whose');
    const store = storeOf(formulas);
    const about = await store.create(note.id, { values: { [f(note, 'about')]: record.id } });
    /** What the job `formula.recompute` does with the newest event of `recordId`. */
    const runJob = async (recordId: string) => {
      const { payload } = (await kept(recordId)).events.at(-1) as {
        payload: { typeId: string; id: string };
      };
      await recomputeChanged(
        { db, schema: formulas },
        { typeId: payload.typeId, ids: [payload.id], cause: 'saved', limit: 100 },
      );
    };
    const stored = async () => (await store.get(note.id, about.id))?.values[whose];
    await runJob(about.id);
    expect(await stored()).toBe('mine');
    await give(depsOf(formulas), record);
    expect(await stored()).toBe('mine');
    await runJob(record.id);
    expect(await stored()).toBe('given');
  });

  it('refuses a new owner a rule of the type does not allow and keeps nothing', async () => {
    const record = await mine();
    const { schema, ruleId } = ruled(plain, storage, MINE);
    const error = await refused(record.id, 'validation', () => give(depsOf(schema), record));
    expect(issuesOf(error)).toEqual([{ path: '', code: 'rule_failed', ruleId }]);
    // The version comes before the rule. The same owner again breaks no rule.
    await refused(record.id, 'conflict', () =>
      give(depsOf(schema), record, { expectedVersion: 2 }),
    );
    expect((await give(depsOf(schema), record, { ownerId: ME })).version).toBe(2);
  });

  it('checks the rules on the row as it will be: new owner, new values and the giver as updater', async () => {
    const record = await mine({}, formulas);
    // The last to save it was a colleague.
    const now = await storeOf(formulas, {}, { userId: ANN }).update(type.id, record.id, {
      expectedVersion: 1,
      values: {},
    });
    expect(now.updatedBy).toBe(ANN);
    // It fails on the stored row in each of its three parts.
    const next = 'owner <> created_by AND stage = "handedstage" AND updated_by = created_by';
    const holds = ruled(formulas, storage, next);
    const fails = ruled(formulas, storage, `NOT (${next})`);
    const error = await refused(record.id, 'validation', () => give(depsOf(fails.schema), now));
    expect(issuesOf(error)).toEqual([{ path: '', code: 'rule_failed', ruleId: fails.ruleId }]);
    // The giver is stored as the updater, not the colleague who was it before.
    const given = await give(depsOf(holds.schema), now);
    expect(given).toMatchObject({ ownerId: ANN, updatedBy: ME, version: 3 });
    expect((await kept(record.id)).row).toMatchObject({ owner: ANN, updater: ME, version: 3 });
  });

  it('reads `now` in the update rule from the clock of the deps, as the store does', async () => {
    const record = await mine();
    const past: Expr = {
      v: 1,
      root: { op: 'lt', left: { field: 'createdAt' }, right: { var: 'now' } },
    };
    const at = (ms: number): RecordStoreDeps => ({
      ...depsOf(plain, { update: { allow: true, when: past } }),
      now: () => new Date(Date.parse(record.createdAt) + ms),
    });
    const update = () =>
      createRecordStore(at(-60_000)).update(type.id, record.id, { expectedVersion: 1, values: {} });
    await refused(record.id, 'forbidden', update);
    await refused(record.id, 'forbidden', () => give(at(-60_000), record));
    expect(await give(at(60_000), record)).toMatchObject({ ownerId: ANN, version: 2 });
  });

  it('refuses a new owner whose save value would mix currencies, unless the giver may not see it', async () => {
    const mixed = { price: eur(100), fee: usd(25) };
    const record = await mine(mixed, formulas);
    expect(record.values[id('money')]).toEqual(eur(100));
    const error = await refused(record.id, 'validation', () => give(depsOf(formulas), record));
    expect(issuesOf(error)).toEqual([{ path: id('money'), code: 'currency_mix' }]);
    // Hidden, it has no value and the refusal would tell about `fee`: as for `update`.
    const hiding = depsOf(formulas, { hidden: [id('fee')] });
    const given = await give(hiding, record);
    expect(given.values).not.toHaveProperty(id('money'));
    const { history } = await kept(record.id);
    expect(history[1]?.changes).toMatchObject(vals({ money: [eur(100), null] }));
  });

  // ---------- what is written ----------

  it('writes the owner, one history row, one audit row and one event, exactly', async () => {
    const record = await mine({ number: 1 });
    const before = await kept(record.id);
    const staffId = newId();
    // A support session of the giver: their user, and the staff member behind it.
    const given = await give(depsOf(plain, {}, { staffId }), record);
    expect(given).toEqual({
      ...record,
      ownerId: ANN,
      updatedAt: given.updatedAt,
      updatedBy: ME,
      version: 2,
    });
    expect(given.updatedAt > record.updatedAt).toBe(true);
    expect(await storeOf().get(type.id, record.id)).toEqual(given);
    expect(await kept(record.id)).toEqual({
      row: { owner: ANN, maker: ME, updater: ME, version: 2, deleted: false },
      history: [
        ...before.history,
        {
          version: 2,
          action: 'update',
          changes: {},
          base_version: null,
          cause: null,
          command: null,
          user: ME,
          staff: staffId,
        },
      ],
      audit: [
        ...before.audit,
        {
          action: 'record.owner',
          kind: 'record',
          detail: { typeId: type.id, version: 2, changes: {}, owner: [ME, ANN] },
          request: REQUEST,
          user: ME,
          staff: staffId,
        },
      ],
      events: [
        ...before.events,
        { topic: 'record.updated', payload: { typeId: type.id, id: record.id, version: 2 } },
      ],
      commands: [],
    });
  });

  it('writes the same owner again like an update without values', async () => {
    const record = await mine({ number: 1 });
    const saved = await mine({ number: 1 });
    const again = await give(depsOf(), record, { ownerId: ME });
    const updated = await storeOf().update(type.id, saved.id, { expectedVersion: 1, values: {} });
    expect(again).toMatchObject({ ownerId: ME, version: 2, values: updated.values });
    const a = await kept(record.id);
    const b = await kept(saved.id);
    expect(a.row).toEqual(b.row);
    expect(a.history).toEqual(b.history);
    expect(a.audit[1]?.detail).toEqual({ ...(b.audit[1]?.detail as object), owner: [ME, ME] });
    // It is still the giver's to hand over.
    expect(await give(depsOf(), again)).toMatchObject({ ownerId: ANN, version: 3 });
  });

  it('is in a list filtered by owner under the new owner and no longer under the old', async () => {
    const record = await mine();
    const ownedBy = async (owner: string) => {
      const filter: Expr = {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'eq', left: { field: 'id' }, right: { value: record.id } },
            { op: 'eq', left: { field: 'ownerId' }, right: { value: owner } },
          ],
        },
      };
      return (await storeOf().list({ typeId: type.id, filter })).rows.length;
    };
    expect([await ownedBy(ME), await ownedBy(ANN)]).toEqual([1, 0]);
    await give(depsOf(), record);
    expect([await ownedBy(ME), await ownedBy(ANN)]).toEqual([0, 1]);
  });

  it("forgets the tenant's kept totals once it is written, not when it is refused", async () => {
    const record = await mine();
    const newOwner = newId();
    const memory = createTotalsMemory();
    const deps: RecordStoreDeps = { ...depsOf(), totals: { memory, head: () => 1n, version: 1 } };
    const store = createRecordStore(deps);
    const count = async () =>
      (
        await store.totals({
          typeId: type.id,
          measures: [{ fn: 'count' }],
          filter: eq('ownerId', newOwner),
        })
      ).groups[0]?.values[0] ?? 0;
    const elsewhere = `${newId()}:total`;
    memory.write(elsewhere, 1n, { groups: [], truncated: false });
    expect(await count()).toBe(0);
    expect(memory.size).toBe(2);
    await refused(record.id, 'conflict', () =>
      give(deps, record, { ownerId: newOwner, expectedVersion: 2 }),
    );
    expect(memory.size).toBe(2);
    await give(deps, record, { ownerId: newOwner });
    // Only the other tenant's total is left, and this tenant's is counted again.
    expect(memory.size).toBe(1);
    expect(memory.read(elsewhere, 1n)).toEqual({ groups: [], truncated: false });
    expect(await count()).toBe(1);
  });

  // ---------- at the same time ----------

  /**
   * Runs `first` and `second` on the record at the same time, `first` before `second`: another
   * connection holds the record's row until both are seen waiting, one behind the other.
   */
  const inLine = async <A, B>(
    recordId: string,
    first: () => Promise<A>,
    second: () => Promise<B>,
  ): Promise<[Answered<A>, Answered<B>]> =>
    withConn('admin', tenant.target, (watch) =>
      withConn('admin', tenant.target, async (holder) => {
        /** The one other backend that waits for a lock one of `pids` holds (10 s at most). */
        const waiting = async (pids: number[]): Promise<number> => {
          const until = Date.now() + 10_000;
          while (Date.now() < until) {
            const rows = await watch.query<{ pid: number }>(
              `select pid from pg_locks
                where not granted and pg_blocking_pids(pid) && $1::int[] and pid <> all($1::int[])
                  -- not an index built concurrently by another file: it waits for all
                  and locktype <> 'virtualxid'`,
              [pids],
            );
            if (rows[0]) return rows[0].pid;
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          throw new Error('the write never waited for the row');
        };
        await holder.query('begin');
        await holder.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        const locked = await holder.query<{ pid: number }>(
          `select pg_backend_pid() as pid from ${table} where id = $1::uuid for update`,
          [recordId],
        );
        expect(locked).toHaveLength(1);
        const pid = locked[0]?.pid as number;
        const a = answerOf(first);
        const ahead = await waiting([pid]);
        const b = answerOf(second);
        await waiting([pid, ahead]);
        await holder.query('commit');
        return Promise.all([a, b]);
      }),
    );
  /** What is left of the record in short: each kind of trace must tell of the same writes. */
  const ends = async (recordId: string) => {
    const { row, history, audit, events } = await kept(recordId);
    return {
      row,
      history: history.map((h) => [h.version, h.action]),
      audit: audit.map((a) => a.action),
      events: events.map((e) => e.topic),
    };
  };

  it('gives a record to one of two new owners at the same time; the other hand-over is forbidden', async () => {
    const record = await mine();
    const [first, second] = await inLine(
      record.id,
      () => give(depsOf(), record),
      () => give(depsOf(), record, { ownerId: BOB }),
    );
    expect(first).toMatchObject({ outcome: 'done', value: { ownerId: ANN, version: 2 } });
    // Judged on the row the first one left, which is no longer the giver's: not a conflict.
    expect(second.outcome).toBe('forbidden');
    expect(await ends(record.id)).toEqual({
      row: { owner: ANN, maker: ME, updater: ME, version: 2, deleted: false },
      history: [
        [1, 'create'],
        [2, 'update'],
      ],
      audit: ['record.create', 'record.owner'],
      events: ['record.created', 'record.updated'],
    });
  });

  it('does not delete a record handed over just before the delete', async () => {
    const record = await mine();
    const [given, removed] = await inLine(
      record.id,
      () => give(depsOf(), record),
      () => storeOf().remove(type.id, record.id, { expectedVersion: 1 }),
    );
    expect(given.outcome).toBe('done');
    expect(removed).toMatchObject({
      outcome: 'conflict',
      error: { current: { ownerId: ANN, version: 2 } },
    });
    expect(await ends(record.id)).toEqual({
      row: { owner: ANN, maker: ME, updater: ME, version: 2, deleted: false },
      history: [
        [1, 'create'],
        [2, 'update'],
      ],
      audit: ['record.create', 'record.owner'],
      events: ['record.created', 'record.updated'],
    });
  });

  it('does not find a record deleted just before the hand-over', async () => {
    const record = await mine();
    const [removed, given] = await inLine(
      record.id,
      () => storeOf().remove(type.id, record.id, { expectedVersion: 1 }),
      () => give(depsOf(), record),
    );
    expect(removed.outcome).toBe('done');
    expect(given.outcome).toBe('not_found');
    expect(await ends(record.id)).toEqual({
      row: { owner: ME, maker: ME, updater: ME, version: 2, deleted: true },
      history: [
        [1, 'create'],
        [2, 'delete'],
      ],
      audit: ['record.create', 'record.delete'],
      events: ['record.created', 'record.deleted'],
    });
  });

  it('merges an update that comes just after the hand-over and keeps the new owner', async () => {
    const record = await mine({ number: 1 });
    const [given, updated] = await inLine(
      record.id,
      () => give(depsOf(), record),
      () =>
        storeOf().update(type.id, record.id, { expectedVersion: 1, values: vals({ number: 2 }) }),
    );
    expect(given.outcome).toBe('done');
    expect(updated).toMatchObject({
      outcome: 'done',
      value: { ownerId: ANN, version: 3, values: vals({ number: 2 }) },
    });
    expect(await ends(record.id)).toEqual({
      row: { owner: ANN, maker: ME, updater: ME, version: 3, deleted: false },
      history: [
        [1, 'create'],
        [2, 'update'],
        [3, 'update'],
      ],
      audit: ['record.create', 'record.owner', 'record.update'],
      events: ['record.created', 'record.updated', 'record.updated'],
    });
  });

  it('is a conflict when an update comes just before the hand-over', async () => {
    const record = await mine({ number: 1 });
    const [updated, given] = await inLine(
      record.id,
      () =>
        storeOf().update(type.id, record.id, { expectedVersion: 1, values: vals({ number: 2 }) }),
      () => give(depsOf(), record),
    );
    expect(updated.outcome).toBe('done');
    // The conflict shows the row the update left.
    expect(given).toMatchObject({
      outcome: 'conflict',
      error: { current: { ownerId: ME, version: 2, values: vals({ number: 2 }) } },
    });
    expect(await ends(record.id)).toEqual({
      row: { owner: ME, maker: ME, updater: ME, version: 2, deleted: false },
      history: [
        [1, 'create'],
        [2, 'update'],
      ],
      audit: ['record.create', 'record.update'],
      events: ['record.created', 'record.updated'],
    });
  });

  it('writes no history, audit or event for a record it cannot hand over in full', async () => {
    // The history row of version 2 is there already, so the last step of the write fails.
    const record = await insertRawRecord(db, type.id, vals({ number: 1 }), {
      schema: plain,
      createdBy: ME,
      ownerId: ME,
    });
    await asOwner(
      tenant,
      `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action)
       values ($1::uuid, $2::uuid, $3::uuid, 2, 'update')`,
      [tenant.tenantId, type.id, record.id],
    );
    const before = await kept(record.id);
    await expect(give(depsOf(), record, { commandId: newId() })).rejects.toMatchObject({
      code: '23505',
    });
    expect(await kept(record.id)).toEqual(before);
  });
});
