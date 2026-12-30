// TS10BS16: while the placement of a type is `switching` or `reverting`, every write to its records
// through the store throws `RecordTypeMovingError` before anything is written; reads and all other
// types go on (docs/contracts/records.md §6.1; docs/design/part-33.md, "Writes in the window").
// On the target `moved` (support.ts); `switching` still reads the shared table, `reverting` the
// generated one.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ForbiddenError, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  applyDeleteRules,
  type FieldDef,
  fillNumbers,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  RecordTypeMovingError,
  recalcComputed,
  reconcileComputed,
  setRecordOwner,
} from '../../src/index.ts';
import { writeComputed } from '../../src/store/computed.ts';
import { insertRawRecord } from '../../src/testing.ts';
import { write } from './sql-support.ts';
import {
  asMigrator,
  cleanUpAfterAll,
  depsOf,
  fid,
  forceState,
  jsonType,
  moveType,
  newTenant,
  rawRows,
  rules,
  SHARED,
  setState,
  storeOf,
  USER,
  vals,
} from './support.ts';

cleanUpAfterAll();

const STATES = ['switching', 'reverting'] as const;
type State = (typeof STATES)[number];

/** Moves the type up to the window: `switching`, or `moved` and on to `reverting`. */
async function window(db: TenantDb, type: RecordTypeDef, state: State): Promise<string> {
  if (state === 'switching') return moveType(db, type, { until: 'switching' });
  const table = await moveType(db, type, { empty: false });
  await setState(db, type, 'reverting');
  return table;
}

/** Ends the window, back in the state before it: writes go on. */
const openWindow = (db: TenantDb, type: RecordTypeDef, state: State): Promise<unknown> =>
  forceState(db, type, state === 'switching' ? 'ready' : 'moved');

/** Everything a write of the tenant can leave behind, and the rows of `type` in both tables. */
async function everything(db: TenantDb, type: RecordTypeDef, table: string): Promise<unknown> {
  const [traces] = await asMigrator(db, (c) =>
    c.query<Record<string, number>>(
      `select
         (select count(*) from tenant.audit_log)::int as audit,
         (select count(*) from tenant.audit_log_v2)::int as audit2,
         (select count(*) from tenant.outbox)::int as events,
         (select count(*) from tenant.record_versions)::int as versions,
         (select count(*) from tenant.command_log)::int as commands,
         (select count(*) from tenant.record_links)::int as links`,
    ),
  );
  return {
    traces,
    shared: await rawRows(db, type, SHARED),
    own: await rawRows(db, type, table),
  };
}

const refusal = async (run: () => Promise<unknown>): Promise<unknown> =>
  run().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
async function expectMoving(run: () => Promise<unknown>, type: RecordTypeDef): Promise<void> {
  const error = await refusal(run);
  expect(error).toBeInstanceOf(RecordTypeMovingError);
  expect(error).toMatchObject({ code: 'RECORD_TYPE_MOVING', typeId: type.id });
}

const plain = () => jsonType('plain', [['name', 'text']]);
const named = (type: RecordTypeDef, name: string) => vals(type, { name });

/** A type with one record, in the window. */
async function seeded(state: State) {
  const db = await newTenant();
  const type = plain();
  const other = jsonType('other', [['name', 'text']]);
  const store = storeOf(db, [type, other]);
  const row = await store.create(type.id, { values: named(type, 'first'), commandId: newId() });
  const table = await window(db, type, state);
  return { db, type, other, store, row, table };
}

describe.each(STATES)('writes while the type is %s', (state) => {
  it('create, update and remove are refused in both states and leave no row, audit entry or event', async () => {
    const { db, type, store, row, table } = await seeded(state);
    const before = await everything(db, type, table);
    const at = { expectedVersion: row.version };
    for (const commandId of [undefined, newId()]) {
      const more = commandId ? { commandId } : {};
      await expectMoving(
        () => store.create(type.id, { values: named(type, 'new'), ...more }),
        type,
      );
      await expectMoving(
        () => store.update(type.id, row.id, { ...at, values: named(type, 'changed'), ...more }),
        type,
      );
      await expectMoving(() => store.remove(type.id, row.id, { ...at, ...more }), type);
    }
    expect(await everything(db, type, table)).toEqual(before);
  }, 60_000);

  it('a new owner is refused and the same command works afterwards', async () => {
    const { db, type, other, store, row, table } = await seeded(state);
    const deps = depsOf(db, [type, other]);
    const input = { expectedVersion: row.version, ownerId: newId(), commandId: newId() };
    const before = await everything(db, type, table);
    await expectMoving(() => setRecordOwner(deps, type.id, row.id, input), type);
    expect(await everything(db, type, table)).toEqual(before);
    await openWindow(db, type, state);
    const handed = await setRecordOwner(deps, type.id, row.id, input);
    expect(handed).toMatchObject({ ownerId: input.ownerId, version: 2 });
    expect((await store.get(type.id, row.id))?.ownerId).toBe(input.ownerId);
  }, 60_000);

  it('the answer is the same for a caller who may not read the type', async () => {
    const { db, type, other, row, table } = await seeded(state);
    const policy: AccessPolicy = {
      types: {
        [type.id]: rules({
          read: { allow: false },
          create: { allow: false },
          update: { allow: false },
          delete: { allow: false },
        }),
      },
    };
    const store = storeOf(db, [type, other], policy);
    const before = await everything(db, type, table);
    const at = { expectedVersion: 1 };
    await expectMoving(() => store.create(type.id, { values: named(type, 'new') }), type);
    for (const id of [row.id, newId()]) {
      await expectMoving(
        () => store.update(type.id, id, { ...at, values: named(type, 'changed') }),
        type,
      );
      await expectMoving(() => store.remove(type.id, id, at), type);
      await expectMoving(
        () => setRecordOwner(depsOf(db, [type], policy), type.id, id, { ...at, ownerId: USER }),
        type,
      );
    }
    expect(await everything(db, type, table)).toEqual(before);
    // Outside the window the policy refuses the same calls, each in its own way.
    await openWindow(db, type, state);
    await expect(store.create(type.id, { values: named(type, 'new') })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(store.remove(type.id, row.id, at)).rejects.toBeInstanceOf(NotFoundError);
  }, 60_000);

  it('reads of the type and writes of another type go on', async () => {
    const { type, other, store, row } = await seeded(state);
    expect((await store.get(type.id, row.id))?.values).toEqual(named(type, 'first'));
    expect((await store.list({ typeId: type.id })).rows.map((r) => r.id)).toEqual([row.id]);
    const made = await store.create(other.id, { values: named(other, 'one') });
    await store.update(other.id, made.id, { expectedVersion: 1, values: named(other, 'two') });
    await store.remove(other.id, made.id, { expectedVersion: 2 });
  }, 60_000);

  it('a delete rule that would write a moving type refuses the whole delete', async () => {
    const db = await newTenant();
    const target = plain();
    const pointing = jsonType('pointing', [
      ['name', 'text'],
      ['cleared', 'reference', { targetTypeId: target.id }],
      ['cascaded', 'reference', { targetTypeId: target.id, onDelete: 'cascade' }],
    ]);
    const schema = { types: [target, pointing] };
    const store = storeOf(db, schema.types);
    const make = async (name: string) =>
      (await store.create(target.id, { values: named(target, name) })).id;
    const [cleared, cascaded, free, gone] = [
      await make('cleared'),
      await make('cascaded'),
      await make('free'),
      await make('gone'),
    ] as [string, string, string, string];
    const point = async (values: Record<string, unknown>) =>
      (await store.create(pointing.id, { values: vals(pointing, { name: 'p', ...values }) })).id;
    const a = await point({ cleared });
    const b = await point({ cascaded });
    const c = await point({ cleared: gone });
    // Deleted before the window: its rules run later, as the job does.
    await store.remove(target.id, gone, { expectedVersion: 1 });
    const table = await window(db, pointing, state);

    const state0 = async () => ({
      pointing: await everything(db, pointing, table),
      target: await rawRows(db, target, SHARED),
    });
    const before = await state0();
    // A caller who may delete the record but not read the pointing type learns nothing of it: the
    // error names the type of the delete.
    const blind = storeOf(db, schema.types, {
      types: { [target.id]: rules(), [pointing.id]: rules({ read: { allow: false } }) },
    });
    for (const id of [cleared, cascaded]) {
      for (const by of [store, blind]) {
        await expectMoving(() => by.remove(target.id, id, { expectedVersion: 1 }), target);
      }
    }
    const rulesOf = () =>
      applyDeleteRules({ db, schema }, { typeId: target.id, recordId: gone, limit: 10 });
    await expectMoving(rulesOf, pointing);
    expect(await state0()).toEqual(before);
    // A record that no record of the moving type points at is deleted as ever.
    await store.remove(target.id, free, { expectedVersion: 1 });

    await openWindow(db, pointing, state);
    await rulesOf();
    expect((await store.get(pointing.id, c))?.values).toEqual(vals(pointing, { name: 'p' }));
    for (const id of [cleared, cascaded]) {
      await store.remove(target.id, id, { expectedVersion: 1 });
      await applyDeleteRules({ db, schema }, { typeId: target.id, recordId: id, limit: 10 });
    }
    expect((await store.get(pointing.id, a))?.values).toEqual(vals(pointing, { name: 'p' }));
    expect(await store.get(pointing.id, b)).toBeNull();
  }, 60_000);

  it('a number fill and a recalculation wait', async () => {
    const db = await newTenant();
    const type = jsonType('item', [
      ['name', 'text'],
      ['no', 'text'],
      ['shout', 'text', { computed: { formula: 'name & "!"' } }],
    ]);
    const no = fid(type, 'no');
    const shout = fid(type, 'shout');
    const numbered: RecordTypeDef = {
      ...type,
      fields: type.fields.map((f): FieldDef => (f.id === no ? { ...f, autoNumber: {} } : f)),
    };
    const schema = { types: [type] };
    const raw: RecordRow = await insertRawRecord(
      db,
      type.id,
      vals(type, { name: 'a', shout: 'old' }),
      { schema },
    );
    await reconcileComputed({ db, schema });
    const table = await window(db, type, state);

    const fill = () =>
      fillNumbers({ db, schema: { types: [numbered] } }, { fieldId: no, limit: 5 });
    const recalc = () => recalcComputed({ db, schema }, { typeId: type.id, limit: 5 });
    const computedState = () =>
      asMigrator(db, (c) =>
        c.query('select state, cursor from tenant.computed_fields where field_id = $1::uuid', [
          shout,
        ]),
      );
    const before = [await everything(db, type, table), await computedState()];
    await expectMoving(fill, type);
    await expectMoving(recalc, type);
    await expectMoving(
      () => write(db, (tx) => writeComputed(tx, type, [{ id: raw.id, values: { [shout]: 'x' } }])),
      type,
    );
    expect([await everything(db, type, table), await computedState()]).toEqual(before);

    await openWindow(db, type, state);
    expect(await fill()).toEqual({ handled: 1, more: false });
    expect(await recalc()).toEqual({ more: false });
    const values = (await storeOf(db, [numbered]).get(type.id, raw.id))?.values;
    expect(values?.[no]).toBe('00001');
    expect(values?.[shout]).toBe('a!');
  }, 60_000);

  it('the same command sent again after the window is written once', async () => {
    const { db, type, store, table } = await seeded(state);
    const input = { values: named(type, 'once'), commandId: newId() };
    const before = await everything(db, type, table);
    await expectMoving(() => store.create(type.id, input), type);
    expect(await everything(db, type, table)).toEqual(before);
    await openWindow(db, type, state);
    const first = await store.create(type.id, input);
    const second = await store.create(type.id, input);
    expect(second.id).toBe(first.id);
    expect((await store.list({ typeId: type.id })).rows).toHaveLength(2);
  }, 60_000);

  it('a command done before the window is answered inside it', async () => {
    const db = await newTenant();
    const type = plain();
    const store = storeOf(db, [type]);
    const create = { values: named(type, 'made'), commandId: newId() };
    const made = await store.create(type.id, create);
    const update = { expectedVersion: 1, values: named(type, 'saved'), commandId: newId() };
    await store.update(type.id, made.id, update);
    const table = await window(db, type, state);
    const before = await everything(db, type, table);
    expect((await store.create(type.id, create)).id).toBe(made.id);
    expect((await store.update(type.id, made.id, update)).values).toEqual(named(type, 'saved'));
    expect(await everything(db, type, table)).toEqual(before);
  }, 60_000);
});

// ---------- the source ----------

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));

interface Fn {
  file: string;
  name: string;
  body: string;
}

/** The top-level functions (and constants) of every source file outside `move/`, comments left out. */
function functions(): Fn[] {
  const out: Fn[] = [];
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => relative(SRC, join(SRC, f)))
    .filter((f) => !f.startsWith('move/'));
  for (const file of files) {
    const text = readFileSync(join(SRC, file), 'utf8').replace(
      /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
      '',
    );
    const starts = [
      ...text.matchAll(/^(?:export )?(?:(?:async )?function\*? |const |let |class )(\w+)/gm),
    ];
    starts.forEach((m, i) => {
      const body = text.slice(m.index, starts[i + 1]?.index ?? text.length);
      out.push({ file, name: m[1] as string, body });
    });
  }
  return out;
}

/** True when `body` holds an `insert`, `update` or `delete` whose table is the one of a type. */
function writesRecords(body: string): boolean {
  const names = [...body.matchAll(/\b(\w+)\s*=\s*tableOf\(/g)].map((m) => m[1]);
  const table = ['tableOf\\(', ...names.map((n) => `${n}\\b`)].join('|');
  return new RegExp(
    `\\b(?:insert\\s+into|update|delete\\s+from)\\s+\\$\\{\\s*(?:${table})`,
    'i',
  ).test(body);
}

/** Writers that need no check, each with its reason. */
const EXEMPT: Record<string, string> = {
  'testing.ts:writeRawRows':
    'a test helper (insertRawRecord, insertRawRecords): it writes rows as given, past every rule',
};

describe('the source of the record store', () => {
  it('every function that writes a record row refuses a moving type', () => {
    const all = functions();
    const checks = (fn: Fn) => fn.body.includes('refuseWhileMoving(');
    /** Guarded: checks itself, or is called, and only by guarded functions. */
    const guarded = (fn: Fn, seen: ReadonlySet<Fn>): boolean => {
      if (checks(fn)) return true;
      const call = new RegExp(`(?<![.\\w])${fn.name}\\(`);
      const callers = all.filter((other) => other !== fn && call.test(other.body));
      return (
        callers.length > 0 &&
        callers.every((c) => !seen.has(c) && guarded(c, new Set([...seen, fn])))
      );
    };
    const writers = all.filter((fn) => writesRecords(fn.body));
    const names = writers.map((fn) => `${fn.file}:${fn.name}`).sort();
    // The scan finds the writers there are: it would be worth nothing if it found none.
    expect(names).toEqual([
      'store/computed.ts:updateComputed',
      'store/documents.ts:updateRow',
      'store/documents.ts:updateRows',
      'store/links.ts:writeRow',
      'store/numbering.ts:numberChange',
      'store/write.ts:insertRows',
      'store/write.ts:locked',
      'testing.ts:writeRawRows',
    ]);
    const bare = writers
      .filter((fn) => !guarded(fn, new Set()))
      .map((fn) => `${fn.file}:${fn.name}`)
      .filter((name) => !(name in EXEMPT));
    expect(bare).toEqual([]);
  });
});
