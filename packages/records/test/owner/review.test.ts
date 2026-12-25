// Cases the independent review of `setRecordOwner` added (step TIMPCOS05; docs/contracts/records.md
// §6.17): the maker and owner are those of the row once it is locked, whatever the version says;
// each refusal the function shares with `update` says exactly what `update` says for the same
// record; a link rule that leads back to the record itself follows the new owner; and a repeat
// belongs to the session that sent it, not only to its person. On both storage settings.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type Expr,
  type RecordRow,
  type RecordStoreDeps,
  type SchemaView,
  setRecordOwner,
  type TypePolicy,
  type ValidationError,
} from '../../src/index.ts';
import { sampleSchema, testRecordTable } from '../../src/testing.ts';
import { asOwner, FALSE, other, rule, STORAGES, typeIn } from '../via/support.ts';
import { answerOf, type Refusal } from './set-owner.ts';

const ME = newId();
const ANN = newId();
const BOB = newId();

const own: Expr = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};
const ALLOW: AccessRule = { allow: true };

describe.each(STORAGES)('the review of setRecordOwner on %s storage', (storage) => {
  const parent = newId();
  const sample = sampleSchema();
  const typeId = typeIn(sample, storage).id;
  /** The sample schema; the type under test has a `parent` of its own type. */
  const schema: SchemaView = {
    types: sample.types.map((t) =>
      t.id === typeId
        ? {
            ...t,
            fields: [
              ...t.fields,
              { id: parent, key: 'parent', type: 'reference', targetTypeId: typeId },
            ],
          }
        : t,
    ),
  };
  const type = typeIn(schema, storage);
  const elsewhere = typeIn(schema, other(storage));
  const table = storage === 'json' ? testRecordTable() : `tenant.${type.table}`;
  let tenant: TestTenant;
  let db: TenantDb;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const depsOf = (
    over: Partial<TypePolicy> = {},
    userId = ME,
    staffId: string | null = null,
  ): RecordStoreDeps => {
    const wide = rule({ read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW });
    const policy: AccessPolicy = {
      types: { [typeId]: { ...wide, ...over }, [elsewhere.id]: wide },
    };
    return { db, schema, policy, actor: { userId, staffId, requestId: 'test.owner-review' } };
  };
  const make = (userId = ME, values = {}): Promise<RecordRow> =>
    createRecordStore(depsOf({}, userId)).create(typeId, { values });
  const give = (deps: RecordStoreDeps, row: RecordRow, over = {}) =>
    answerOf(() =>
      setRecordOwner(deps, typeId, row.id, {
        expectedVersion: row.version,
        ownerId: ANN,
        ...over,
      }),
    );
  const stored = async (id: string) =>
    (
      await asOwner<{ owner: string; version: number; traces: number }>(
        tenant,
        `select r.owner_id::text as owner, r.version,
                (select count(*) from tenant.record_versions v where v.record_id = r.id)::int
                  as traces
           from ${table} r where r.id = $1::uuid`,
        [id],
      )
    )[0];

  it('asks the maker and owner of the row once it is locked, not of the row it began with', async () => {
    const row = await make();
    // Another transaction holds the row, gives it to Bob while the hand-over waits, and leaves the
    // version: so nothing but the owner of the locked row can stop the hand-over.
    const answer = await withConn('admin', tenant.target, (watch) =>
      withConn('admin', tenant.target, async (holder) => {
        await holder.query('begin');
        await holder.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        const [held] = await holder.query<{ pid: number }>(
          `select pg_backend_pid() as pid from ${table} where id = $1::uuid for update`,
          [row.id],
        );
        const waits = give(depsOf(), row);
        const until = Date.now() + 10_000;
        for (let blocked = false; !blocked; ) {
          if (Date.now() > until) throw new Error('the hand-over never waited for the row');
          const found = await watch.query(
            'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
            [held?.pid],
          );
          blocked = found.length > 0;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        await holder.query(`update ${table} set owner_id = $2::uuid where id = $1::uuid`, [
          row.id,
          BOB,
        ]);
        await holder.query('commit');
        return waits;
      }),
    );
    expect(answer.outcome).toBe('forbidden');
    expect(await stored(row.id)).toEqual({ owner: BOB, version: 1, traces: 1 });
  });

  it('asks the change rule on the new row also when the owner stays the giver', async () => {
    const row = await make();
    // The rule holds on the stored row, which Ann wrote last, and not on the row the giver writes.
    const by: Expr = { v: 1, root: { op: 'eq', left: { field: 'updatedBy' }, right: ANN } };
    const target = await make();
    const written = await createRecordStore(depsOf({}, ANN)).update(typeId, row.id, {
      expectedVersion: 1,
      values: { [parent]: target.id },
    });
    expect(written).toMatchObject({ ownerId: ME, createdBy: ME, updatedBy: ANN, version: 2 });
    const deps = depsOf({ update: { allow: true, when: by } });
    const update = createRecordStore(deps).update(typeId, row.id, {
      expectedVersion: 2,
      values: { [parent]: null },
    });
    expect((await answerOf(() => update)).outcome).toBe('forbidden');
    expect((await give(deps, written, { ownerId: ME })).outcome).toBe('forbidden');
    expect(await stored(row.id)).toEqual({ owner: ME, version: 2, traces: 2 });
  });

  it('refuses in the words of update for the same record, side by side', async () => {
    const mine = await make();
    const theirs = await make(ANN);
    const gone = await make();
    await createRecordStore(depsOf()).remove(typeId, gone.id, { expectedVersion: 1 });
    const used = newId();
    await createRecordStore(depsOf()).create(typeId, { values: {}, commandId: used });
    const readsOwn = { read: { allow: true, when: own } };
    const broken = { v: 1, root: { op: 'eq' } } as unknown as Expr;

    type Try = [
      what: string,
      wanted: Refusal,
      over: Partial<TypePolicy>,
      type: string,
      id: string,
      input?: { expectedVersion?: number; commandId?: string },
    ];
    const tries: Try[] = [
      ['a type nobody has', 'not_found', {}, newId(), mine.id],
      ['a record that never was', 'not_found', {}, typeId, newId()],
      ['a deleted record', 'not_found', {}, typeId, gone.id, { expectedVersion: 2 }],
      ['a record of the other type', 'not_found', {}, elsewhere.id, mine.id],
      ['an id in capitals', 'not_found', {}, typeId, mine.id.toUpperCase()],
      ['an id that is none', 'not_found', {}, typeId, 'x'],
      ["a colleague's record they may not read", 'not_found', readsOwn, typeId, theirs.id],
      ['a type they may not read', 'not_found', { read: { allow: false } }, typeId, mine.id],
      [
        'a read rule that is broken',
        'not_found',
        { read: { allow: true, when: broken } },
        typeId,
        mine.id,
      ],
      ['no right to change', 'forbidden', { update: { allow: false } }, typeId, mine.id],
      [
        'a change rule that is broken',
        'forbidden',
        { update: { allow: true, when: broken } },
        typeId,
        mine.id,
      ],
      ['a version that is none', 'validation', {}, typeId, mine.id, { expectedVersion: 0 }],
      ['a command id that is none', 'validation', {}, typeId, mine.id, { commandId: 'x' }],
      ['a command id used before', 'validation', {}, typeId, mine.id, { commandId: used }],
      ['a version still to come', 'conflict', {}, typeId, mine.id, { expectedVersion: 2 }],
    ];
    const say = (error: Error) =>
      JSON.stringify({ ...error, name: error.name, message: error.message });
    const absent = new Set<string>();
    for (const [what, wanted, over, at, id, input] of tries) {
      const deps = depsOf(over);
      const sent = { expectedVersion: 1, ...input };
      const byUpdate = await answerOf(() =>
        createRecordStore(deps).update(at, id, { ...sent, values: {} }),
      );
      const byHandOver = await answerOf(() =>
        setRecordOwner(deps, at, id, { ...sent, ownerId: ANN }),
      );
      expect([byUpdate.outcome, byHandOver.outcome], what).toEqual([wanted, wanted]);
      if (byUpdate.outcome === 'done' || byHandOver.outcome === 'done') throw new Error(what);
      expect(say(byHandOver.error), what).toBe(say(byUpdate.error));
      if (wanted === 'not_found' && at !== typeId) continue;
      if (wanted === 'not_found') absent.add(say(byHandOver.error));
    }
    // What is not there and what may not be read cannot be told apart.
    expect(absent.size).toBe(1);
    expect(await stored(mine.id)).toEqual({ owner: ME, version: 1, traces: 1 });
    // Control: with nothing wrong both writes are made.
    expect((await give(depsOf(), mine)).outcome).toBe('done');
  });

  it('follows the new owner through a link rule that leads back to the record itself', async () => {
    /** Reads what they own; changes a record whose parent they may read. */
    const through = {
      read: { allow: true, when: own },
      update: { allow: true, when: FALSE, via: [{ field: parent }] },
    };
    const id = newId();
    const itself = await createRecordStore(depsOf()).create(typeId, {
      id,
      values: { [parent]: id },
    });
    const before = await stored(id);
    // They may change it now (it is its own readable parent), and not once Ann owns it.
    expect((await give(depsOf(through), itself)).outcome).toBe('forbidden');
    expect(await stored(id)).toEqual(before);
    const kept = await createRecordStore(depsOf(through)).update(typeId, id, {
      expectedVersion: 1,
      values: {},
    });
    expect(kept.version).toBe(2);
    // Control: under a parent that stays theirs the same role hands the record over.
    const child = await make(ME, { [parent]: (await make()).id });
    expect((await give(depsOf(through), child)).outcome).toBe('done');
    expect(await stored(child.id)).toMatchObject({ owner: ANN, version: 2 });
  });

  it('answers a repeat to the session that sent it only: a support session of the giver is another', async () => {
    const row = await make();
    const commandId = newId();
    expect((await give(depsOf(), row, { commandId })).outcome).toBe('done');
    const staff = [depsOf({}, ME, newId()), depsOf({}, ANN), depsOf({}, BOB)];
    for (const deps of staff) {
      const answer = await give(deps, row, { commandId });
      expect(answer.outcome).toBe('validation');
      if (answer.outcome === 'done') throw new Error('not reached');
      expect((answer.error as ValidationError).issues).toEqual([
        { path: 'commandId', code: 'key_reused' },
      ]);
    }
    // Control: the giver's own session gets the record.
    expect(await give(depsOf(), row, { commandId })).toMatchObject({
      outcome: 'done',
      value: { id: row.id, ownerId: ANN, version: 2 },
    });
    expect(await stored(row.id)).toMatchObject({ version: 2, traces: 2 });
  });
});
