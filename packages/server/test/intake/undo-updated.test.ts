// The job `intake.undo` over records a load changed (TIMPS2S04; docs/design/part-40-core.md 5.6;
// autobuild/SPEC.md Q40.163, Q40.166): the old values go back, what people changed since stays, and
// where both touched one field the record is left as it is. Also the references a load put into
// records it had made itself, two loads one after the other, and that a stop writes nothing twice.
//
// What a restore of the workspace does to all this is `../../../server-admin/test/restore/
// intake-undo.test.ts`.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { fillNumbers, WRITES_SINCE_MAX } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { publishedSchema } from '../../src/inbox/binding.ts';
import { cancelRun } from '../../src/intake/store.ts';
import { reportEnv } from '../reports/support.ts';
import type { LoadedRun, LoadOf, LoadRow } from './loaded-run.ts';
import { sql } from './support.ts';
import {
  create,
  during,
  endsOf,
  F,
  field,
  finish,
  forgetCommands,
  ITEM,
  idsIn,
  item,
  load,
  moveOwner,
  OLD,
  publishWith,
  ROLES,
  role,
  roleOfOwner,
  runRow,
  save,
  slice,
  startUndo,
  stopAt,
  type UndoWorkspace,
  undo,
  undoIdOf,
  undoIds,
  undoWhile,
  undoWorkspace,
  type Values,
  versionsOf,
} from './undo-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** Many loads in one test. */
const LONG = 60_000;
const DONE = { state: 'done', error: null } as const;
const none = { removed: 0, restored: 0, kept: {} };
const actor = { userId: null, staffId: null, requestId: 'undo-updated-test' };

// ---------- the fields of an item beside the common ones ----------

const X = {
  long: newId(),
  number: newId(),
  money: newId(),
  day: newId(),
  moment: newId(),
  flag: newId(),
  choice: newId(),
  choices: newId(),
  person: newId(),
  email: newId(),
  phone: newId(),
  url: newId(),
  files: newId(),
  entity: newId(),
  /** The role `HIDES` hides it; no plan names it unless a test says so. */
  memo: newId(),
  /** Computed from `number` at each save. */
  double: newId(),
  more: newId(),
  /** Computed from `number` and `more`. */
  sum: newId(),
};
type Name = keyof typeof X;
const [RED, BLUE] = [newId(), newId()];
const COLOURS = [RED, BLUE].map((id, i) => ({ id, label: { en: `Colour ${i}` } }));
const BODIES: Record<Name, object> = {
  long: { type: 'longText' },
  number: { type: 'number' },
  money: { type: 'money' },
  day: { type: 'date' },
  moment: { type: 'dateTime' },
  flag: { type: 'boolean' },
  choice: { type: 'choice', options: COLOURS },
  choices: { type: 'multiChoice', options: COLOURS },
  person: { type: 'user' },
  email: { type: 'email' },
  phone: { type: 'phone' },
  url: { type: 'url' },
  files: { type: 'attachment' },
  entity: { type: 'legalEntity' },
  memo: { type: 'text' },
  double: { type: 'number', computed: { formula: 'x_undo_number * 2' } },
  more: { type: 'number' },
  sum: { type: 'number', computed: { formula: 'x_undo_number + x_undo_more' } },
};
/** `HIDES` sees no `email` and no `memo` and may not write `phone`; `FIXED` changes nothing. */
const [HIDES, FIXED] = [newId(), newId()];
const yes = { allow: true };
const marks = { [X.email]: 'hidden', [X.memo]: 'hidden', [X.phone]: 'readonly' };

/** The objects as every test finds them, with other bodies for some fields; null: without it. */
function objects(changed: Partial<Record<Name, object | null>> = {}): ConfigObject[] {
  const bodies = Object.entries({ ...BODIES, ...changed });
  return [
    ...bodies.flatMap(([name, body]) =>
      body === null ? [] : [field(ITEM, X[name as Name], name, body)],
    ),
    role(
      HIDES,
      'hides',
      { read: yes, create: yes, update: yes, delete: yes, fields: marks },
      false,
    ),
    role(FIXED, 'fixed', { read: yes, create: yes, delete: yes }, false),
  ];
}

// ---------- the workspace ----------

let ws: UndoWorkspace;
beforeAll(async () => {
  reportEnv()();
  ws = await undoWorkspace();
  await publishWith(ws, { more: objects() });
}, 120_000);
afterEach(() => roleOfOwner(ws, ROLES.all));
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

const TABLE = 'Secret table';
const keyOfField = new Map(
  Object.entries({ ...F, ...X }).map(([name, id]) => [id as string, `x_undo_${name}`]),
);
/** A plan that puts a column into each of these fields. */
const planFor = (ids: Iterable<string>, more: object[] = []): IntakePlan =>
  ({
    version: 1,
    objects: [
      {
        ...{ source: TABLE, target: { typeKey: 'x_undo_item' }, sourceId: 'Id' },
        match: { by: 'link' },
        fields: [...[...ids].map((id) => ({ fieldKey: keyOfField.get(id) })), ...more].map(
          (to) => ({
            ...{ to, from: { column: 'Column' } },
            ...{ transform: { kind: 'text' }, onError: 'skip_value' },
          }),
        ),
      },
    ],
  }) as unknown as IntakePlan;
/** A load of these rows with the plan that says what they hold. */
const loaded = (rows: readonly LoadRow[], more: Partial<LoadOf> = {}): Promise<LoadedRun> =>
  load(ws, rows, { plan: planFor(new Set(rows.flatMap((r) => Object.keys(r.values)))), ...more });
/** A row of a load that changes the record: exactly these values. */
const change = (
  recordId: string,
  values: Record<string, unknown>,
  more: Partial<LoadRow> = {},
): LoadRow => item({}, { recordId, values: values as Values, ...more });

/** A record that is there before the load. */
const there = (values: Record<string, unknown> = {}) =>
  create(ws.colleague, { [F.name]: 'Before', [X.email]: 'before@example.test', ...values });
const valuesOf = async (id: string) => (await ws.colleague.get(ITEM, id))?.values;
/** What each write of the record changed, oldest first, by the names of the fields. */
const writesOf = async (id: string) => {
  const rows = await sql<{ version: number; changes: Record<string, [unknown, unknown]> }>(
    ws,
    `select version, changes from tenant.record_versions
      where tenant_id = $1::uuid and record_id = $2::uuid order by version`,
    [id],
  );
  return rows.map(({ version, changes }) => [
    version,
    Object.keys(changes)
      .map((field) => (keyOfField.get(field) ?? field).replace('x_undo_', ''))
      .sort()
      .join(' '),
  ]);
};
/** The links of the record: the version each names, and whether it holds a hash and a time. */
const linksOf = (id: string) =>
  sql(
    ws,
    `select record_version as version, content_hash is not null as hash,
            source_changed_at is not null as time
       from tenant.intake_links where tenant_id = $1::uuid and record_id = $2::uuid
      order by source_key`,
    [id],
  );
const KNOWN = { hash: true, time: true };
const FORGOTTEN = { hash: false, time: false };
/** Undoes `run` as a person with this role; the ends of its rows. */
async function undoneAs(roleId: string, run: LoadedRun): Promise<string[]> {
  await roleOfOwner(ws, roleId);
  await undo(ws, run);
  await roleOfOwner(ws, ROLES.all);
  return endsOf(ws, run.runId);
}
const undone = async (run: LoadedRun): Promise<string[]> => {
  await undo(ws, run);
  return endsOf(ws, run.runId);
};
async function saves(id: string, n: number, values: (i: number) => Record<string, unknown>) {
  for (let i = 0; i < n; i++) await save(ws.colleague, id, values(i));
}

// ---------- the values ----------

describe('the old values', () => {
  /** A file of the owner that no record holds yet. */
  async function file(): Promise<string> {
    const id = newId();
    await sql(
      ws,
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', 'a.txt', 'text/plain', 1, 'clean', $3::uuid)`,
      [id, ws.ownerId],
    );
    return id;
  }

  it('of every type of field go back, empty ones too, and money with its currency', async () => {
    const units = [await moveOwner(ws), await moveOwner(ws)];
    const entities = [newId(), newId()];
    for (const [i, id] of entities.entries()) {
      await sql(
        ws,
        `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency)
         values ($1::uuid, $2::uuid, $3, 'Entity', 'EUR')`,
        [id, `UNDO${i}`],
      );
    }
    const targets = [await there(), await there()] as const;
    const before: Record<string, unknown> = {
      [F.name]: 'Before',
      [X.long]: 'A long text\nin two lines',
      [X.number]: 12.5,
      [X.money]: { amount: 1000, currency: 'EUR' },
      [X.day]: '2024-02-29',
      [X.moment]: '2024-02-29T10:11:12.000Z',
      [X.flag]: true,
      [X.choice]: RED,
      [X.choices]: [RED, BLUE],
      [X.person]: ws.mover.userId,
      [X.email]: 'before@example.test',
      [X.phone]: '+31201234567',
      [X.url]: 'https://before.example.test/',
      [F.clear]: targets[0],
      [F.list]: [targets[0], targets[1]],
      [F.branch]: units[0],
      [X.entity]: entities[0],
    };
    const imported = {
      [F.name]: 'After',
      [X.long]: 'Another one',
      [X.number]: 0,
      // The same amount: only the currency is another.
      [X.money]: { amount: 1000, currency: 'USD' },
      [X.day]: '2025-01-01',
      [X.moment]: '2025-01-01T00:00:00.000Z',
      [X.flag]: false,
      [X.choice]: BLUE,
      [X.choices]: [BLUE],
      [X.person]: ws.ownerId,
      [X.email]: 'after@example.test',
      [X.phone]: '+31207654321',
      [X.url]: 'https://after.example.test/',
      [F.clear]: targets[1],
      [F.list]: [targets[1]],
      [F.branch]: units[1],
      [X.entity]: entities[1],
    };
    const nothing = Object.fromEntries(
      Object.keys(before).flatMap((id) => (id === F.name ? [] : [[id, null]])),
    );
    const [full, empty, emptied] = [
      await create(ws.colleague, before),
      await create(ws.colleague),
      await create(ws.colleague, before),
    ];
    const was = await Promise.all([full, empty, emptied].map(valuesOf));
    expect(Object.keys(was[0] ?? {})).toHaveLength(Object.keys(before).length + 1);
    const run = await loaded([
      change(full, imported),
      change(empty, { ...imported, [X.files]: [await file()] }),
      change(emptied, nothing),
    ]);
    expect(Object.keys((await valuesOf(emptied)) ?? {})).toEqual([F.name]);
    const undoRun = await undo(ws, run);
    expect(await Promise.all([full, empty, emptied].map(valuesOf))).toEqual(was);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone', 'undone']);
    expect(await runRow(ws, undoRun)).toMatchObject({ ...DONE, undo: { ...none, restored: 3 } });
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: undoRun });
    expect(await undoIds(ws, run.runId)).toEqual(Array(3).fill(expect.any(String)));
  });

  it('of files do not: the store takes no file back that has left its record', async () => {
    const id = await create(ws.store, { [X.files]: [await file()] });
    const other = await file();
    const run = await loaded([change(id, { [X.files]: [other] })]);
    expect(await undone(run)).toEqual(['kept cannot_restore']);
    expect(await valuesOf(id)).toMatchObject({ [X.files]: [other] });
  });

  it('an update that changed nothing is undone without a write', async () => {
    const id = await there();
    const run = await loaded([change(id, { [F.name]: 'Before' })]);
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
    expect(await undoIds(ws, run.runId)).toEqual([null]);
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 2 });
    expect(await linksOf(id)).toEqual([{ version: 2, ...FORGOTTEN }]);
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, restored: 1 });
  });

  it('are found behind more saves than a page of the history holds', async () => {
    const id = await there();
    const run = await loaded([change(id, { [F.name]: 'Before' }), change(id, { [F.name]: 'B' })]);
    // Written by nobody in particular: numbers, which do not count.
    const last = 3 + 120;
    await sql(
      ws,
      `insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, cause, changes)
       select $1::uuid, $2::uuid, $3::uuid, v, 'update', '{"kind":"number"}',
              jsonb_build_object($5::text, jsonb_build_array(v, v + 1))
         from generate_series(4, $4::int) v`,
      [ITEM, id, last, X.long],
    );
    await setVersion(id, last);
    expect(await undone(run)).toEqual(['undone', 'undone']);
    expect(await valuesOf(id)).toMatchObject({ [F.name]: 'Before' });
    expect(await versionsOf(ws, [id])).toEqual({ [id]: last + 1 });
  });
});

/** The record at another version, as after writes that left no row of their own here. */
async function setVersion(id: string, version: number): Promise<void> {
  const { records } = await recordTablesOf(ws.db);
  await sql(
    ws,
    `update ${records} set version = $3::int where tenant_id = $1::uuid and id = $2::uuid`,
    [id, version],
  );
}

// ---------- what people changed since ----------

describe('what a person changed after the load', () => {
  const both = { [F.name]: 'Imported', [X.email]: 'imported@example.test' };

  it('in another field stays, and the link does not go over it', async () => {
    const id = await there();
    const run = await loaded([change(id, both)]);
    await save(ws.colleague, id, { [X.phone]: '+31201234567' });
    expect(await undone(run)).toEqual(['undone']);
    expect(await valuesOf(id)).toEqual({
      [F.name]: 'Before',
      [X.email]: 'before@example.test',
      [X.phone]: '+31201234567',
    });
    expect(await writesOf(id)).toEqual([
      [1, 'email name'],
      [2, 'email name'],
      [3, 'phone'],
      [4, 'email name'],
    ]);
    expect(await linksOf(id)).toEqual([{ version: 2, ...FORGOTTEN }]);
  });

  it('in the same field keeps the record as it is: nothing is written', async () => {
    const id = await there();
    const run = await loaded([change(id, both)]);
    await save(ws.colleague, id, { [F.name]: 'By hand' });
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed']);
    expect(await undoIds(ws, run.runId)).toEqual([null]);
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 3 });
    expect(await valuesOf(id)).toEqual({ ...both, [F.name]: 'By hand' });
    expect(await linksOf(id)).toEqual([{ version: 2, ...KNOWN }]);
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, kept: { changed: 1 } });
  });

  it('back to the old value is done already: only the rest is written', async () => {
    const id = await there();
    const all = await there();
    const run = await loaded([change(id, both), change(all, { [F.name]: 'Imported' })]);
    await save(ws.colleague, id, { [F.name]: 'By hand' });
    await save(ws.colleague, id, { [F.name]: 'Before' });
    await save(ws.colleague, all, { [F.name]: 'Before' });
    expect(await undone(run)).toEqual(['undone', 'undone']);
    expect(await writesOf(id)).toEqual([
      [1, 'email name'],
      [2, 'email name'],
      [3, 'name'],
      [4, 'name'],
      [5, 'email'],
    ]);
    expect(await versionsOf(ws, [all])).toEqual({ [all]: 3 });
    expect(await undoIds(ws, run.runId)).toEqual([expect.any(String), null]);
  });

  it(
    'counts up to 50 saves, one of a field the owner does not see among them; 51 are too many',
    async () => {
      const ids = [await there(), await there()] as const;
      const run = await loaded(ids.map((id) => change(id, { [F.name]: 'Imported' })));
      await saves(ids[0], 50, (i) => ({ [X.memo]: `Memo ${i}` }));
      await saves(ids[1], 51, (i) => ({ [X.memo]: `Memo ${i}` }));
      expect(await undoneAs(HIDES, run)).toEqual(['undone', 'kept changed']);
      expect(await valuesOf(ids[0])).toMatchObject({ [F.name]: 'Before', [X.memo]: 'Memo 49' });
      expect(await versionsOf(ws, [...ids])).toEqual({ [ids[0]]: 53, [ids[1]]: 53 });
    },
    LONG,
  );

  it('is a change when there are more writes than are asked for, whatever they are', async () => {
    const id = await there();
    const run = await loaded([change(id, { [F.name]: 'Imported' })]);
    const last = 2 + WRITES_SINCE_MAX;
    await sql(
      ws,
      `insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, cause)
       select $1::uuid, $2::uuid, $3::uuid, v, 'update', '{"kind":"number"}'
         from generate_series(3, $4::int) v`,
      [ITEM, id, last],
    );
    await setVersion(id, last);
    expect(await undone(run)).toEqual(['kept changed']);
  });

  const between: [string, (id: string) => Promise<unknown>, string, object, number][] = [
    [
      'another field',
      (id) => save(ws.colleague, id, { [X.phone]: '+31201234567' }),
      'undone',
      { [F.name]: 'Before', [X.phone]: '+31201234567' },
      4,
    ],
    [
      'the same field',
      (id) => save(ws.colleague, id, { [F.name]: 'By hand' }),
      'kept changed',
      { [F.name]: 'By hand' },
      3,
    ],
    [
      'the same field, and it is gone after',
      async (id) => {
        const version = await save(ws.colleague, id, { [F.name]: 'By hand' });
        await ws.colleague.remove(ITEM, id, { expectedVersion: version });
      },
      'kept gone',
      {},
      0,
    ],
  ];
  it.each(between)(
    'between the reading of the page and the write: %s',
    async (_, happens, end, values, version) => {
      const id = await there();
      const run = await loaded([change(id, { [F.name]: 'Imported' }), item()]);
      await undoWhile(ws, run, () => happens(id));
      expect(await endsOf(ws, run.runId)).toEqual([end, 'undone']);
      expect((await valuesOf(id)) ?? {}).toMatchObject(values);
      expect((await versionsOf(ws, [id]))[id] ?? 0).toBe(version);
    },
  );

  it('who put the old value back before the page is read, and another one after, is not overwritten', async () => {
    const id = await there();
    const run = await loaded([change(id, both), item()]);
    await save(ws.colleague, id, { [F.name]: 'Before' });
    await undoWhile(ws, run, () => save(ws.colleague, id, { [F.name]: 'By hand' }));
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone']);
    expect(await valuesOf(id)).toEqual({
      [F.name]: 'By hand',
      [X.email]: 'before@example.test',
    });
  });
});

// ---------- the rights ----------

describe('the rights of the moment', () => {
  it('who may not read it finds it gone, who may not change it leaves it as forbidden', async () => {
    const ids = [await there(), await there()] as const;
    const rows = () => ids.map((id) => change(id, { [F.name]: `Imported ${newId()}` }));
    const run = await loaded(rows());
    await ws.colleague.remove(ITEM, ids[0], { expectedVersion: 2 });
    expect(await undoneAs(FIXED, run)).toEqual(['kept gone', 'kept forbidden']);
    const next = await loaded([rows()[1] as LoadRow]);
    expect(await undoneAs(ROLES.blind, next)).toEqual(['kept gone']);
    expect(await versionsOf(ws, [ids[1]])).toEqual({ [ids[1]]: 3 });
  });

  it.each([
    ['hidden', X.email, 'imported@example.test'],
    ['read-only', X.phone, '+31201234567'],
  ])('a field of the plan that is %s now keeps the whole record', async (_, id, value) => {
    const [first, second] = [await there(), await there()];
    const run = await loaded([
      change(first, { [F.name]: 'Imported', [id]: value }),
      // Its own row did not touch the field: the plan did.
      change(second, { [F.name]: 'Imported' }),
    ]);
    // Changed as well: the right comes first.
    await save(ws.colleague, first, { [F.name]: 'By hand' });
    expect(await undoneAs(HIDES, run)).toEqual(['kept rights_changed', 'kept rights_changed']);
    expect(await versionsOf(ws, [first, second])).toEqual({ [first]: 3, [second]: 2 });
  });

  it('who may change it but not delete it gives it back', async () => {
    const id = await there();
    const run = await loaded([change(id, { [F.name]: 'Imported' })]);
    expect(await undoneAs(ROLES.keeper, run)).toEqual(['undone']);
    expect(await valuesOf(id)).toMatchObject({ [F.name]: 'Before' });
  });

  it('so does a field the plan made, and one that the load wrote beside its plan', async () => {
    const id = await there();
    const made = { newField: { key: 'x_undo_email', type: 'email', label: 'Email' } };
    const run = await loaded([change(id, { [F.name]: 'Imported' })], {
      plan: planFor([F.name], [made]),
    });
    expect(await undoneAs(HIDES, run)).toEqual(['kept rights_changed']);
    const beside = await loaded([change(id, { [X.phone]: '+31201234567' })], {
      plan: planFor([F.name]),
    });
    expect(await undoneAs(HIDES, beside)).toEqual(['kept rights_changed']);
  });

  it('the owner of a record and a field that is no more are not asked about', async () => {
    const id = await there();
    const plan = planFor([F.name], [{ system: 'ownerId' }, { fieldKey: 'x_undo_never' }]);
    const run = await loaded([change(id, { [F.name]: 'Imported' })], { plan });
    expect(await undoneAs(HIDES, run)).toEqual(['undone']);
    expect(await valuesOf(id)).toMatchObject({ [F.name]: 'Before' });
  });

  it('without the plan, or without its table, nothing says what was written', async () => {
    const id = await there();
    const other = planFor([F.name]);
    for (const object of other.objects) object.source = 'Another table';
    for (const plan of [null, other]) {
      const run = await loaded([change(id, { [F.name]: `Imported ${newId()}` })], { plan });
      expect(await undone(run)).toEqual(['kept rights_changed']);
    }
  });
});

// ---------- what an old value points at ----------

describe('an old reference', () => {
  it('whose target is gone keeps the record, one entry of a list too', async () => {
    const [gone, stays, next] = [await there(), await there(), await there()];
    const [single, list, free, already] = [
      await there({ [F.clear]: gone }),
      await there({ [F.list]: [stays, gone] }),
      await there({ [F.clear]: stays, [F.list]: [stays, next] }),
      await there({ [F.clear]: gone }),
    ];
    const run = await loaded([
      change(single, { [F.clear]: next, [F.name]: 'Imported' }),
      change(list, { [F.list]: [stays] }),
      change(free, { [F.clear]: next, [F.list]: [next] }),
      change(already, { [F.clear]: next, [F.name]: 'Imported' }),
    ]);
    await ws.colleague.remove(ITEM, gone, { expectedVersion: 1 });
    // The dead reference is back already, so that nobody has to write it.
    await save(ws.colleague, already, { [F.clear]: gone });
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual([
      'kept cannot_restore',
      'kept cannot_restore',
      'undone',
      'undone',
    ]);
    expect(await valuesOf(single)).toMatchObject({ [F.clear]: next, [F.name]: 'Imported' });
    expect(await valuesOf(list)).toMatchObject({ [F.list]: [stays] });
    expect(await valuesOf(free)).toMatchObject({ [F.clear]: stays, [F.list]: [stays, next] });
    expect((await runRow(ws, undoRun)).undo).toEqual({
      ...none,
      restored: 2,
      kept: { cannot_restore: 2 },
    });
  });
});

// ---------- what the load itself made ----------

describe('a reference the load put into a record it had made', () => {
  /** Two new records that point at each other, by a second write each. */
  async function pair(): Promise<{ run: LoadedRun; a: string; b: string }> {
    const [a, b] = [newId(), newId()];
    const made = [item({}, { recordId: a }), item({}, { recordId: b })] as const;
    const pointing = (row: LoadRow, to: string): LoadRow => ({
      ...row,
      values: { [F.clear]: to } as Values,
      pass: 2,
    });
    const run = await loaded([...made, pointing(made[0], b), pointing(made[1], a)]);
    return { run, a, b };
  }

  it('is cleared, so that records in a circle go too, each counted once', async () => {
    const { run, a, b } = await pair();
    const undoRun = await undo(ws, run);
    expect(await versionsOf(ws, [a, b])).toEqual({});
    expect(await endsOf(ws, run.runId)).toEqual(Array(4).fill('undone'));
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, removed: 2 });
    expect(await linksOf(a)).toEqual([]);
    expect(await writesOf(a)).toEqual([
      [1, 'name'],
      [2, 'clear'],
      [3, 'clear'],
      [4, ''],
    ]);
  });

  it('stays when somebody wrote the record since; one that is kept without it is told of', async () => {
    const { run, a, b } = await pair();
    // Another field: of a record the load made any save counts.
    await save(ws.colleague, a, { [X.phone]: '+31201234567' });
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual([
      'kept changed',
      'kept in_use',
      'kept changed',
      'undone',
    ]);
    expect(await valuesOf(a)).toMatchObject({ [F.clear]: b });
    expect(await valuesOf(b)).not.toHaveProperty(F.clear);
    expect((await runRow(ws, undoRun)).undo).toEqual({
      ...none,
      kept: { changed: 1, in_use: 1, reference_cleared: 1 },
    });
    // What stays is known to the next import; what was taken from it is not taken for written.
    expect(await linksOf(a)).toEqual([{ version: 2, ...KNOWN }]);
    expect(await linksOf(b)).toEqual([{ version: 3, ...FORGOTTEN }]);
  });

  it('is of no matter once the record itself goes: it counts as removed alone', async () => {
    const [id, target] = [newId(), await there()];
    const row = item({}, { recordId: id });
    const run = await loaded([row, { ...row, values: { [F.clear]: target } as Values, pass: 2 }]);
    // May delete, but not change.
    await roleOfOwner(ws, FIXED);
    const undoRun = await startUndo(ws, run);
    while (!(await endsOf(ws, run.runId)).includes('kept forbidden'))
      await slice(ws, undoRun, { sliceMs: 0 });
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, kept: { forbidden: 1 } });
    await slice(ws, undoRun, { sliceMs: 0 });
    // The run is not over: its count is not the sum of its pages.
    expect(await runRow(ws, undoRun)).toMatchObject({ state: 'running' });
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, removed: 1 });
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone']);
    expect(await undoIds(ws, run.runId)).toEqual([expect.any(String), null]);
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, removed: 1 });
    expect(await versionsOf(ws, [id])).toEqual({});
  });

  it('is not told of when none was taken out', async () => {
    const [twice, same, target] = [newId(), newId(), await there()];
    const row = item({ [F.clear]: target }, { recordId: same });
    const run = await loaded([
      item({}, { recordId: twice }),
      row,
      // Another row of the source, and a reference that was in the record already.
      change(twice, { [F.name]: 'Second' }),
      { ...row, values: { [F.clear]: target } as Values, pass: 2 },
    ]);
    await roleOfOwner(ws, ROLES.keeper);
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual([
      'kept forbidden',
      'kept forbidden',
      'undone',
      'undone',
    ]);
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, kept: { forbidden: 2 } });
    expect(await valuesOf(same)).toMatchObject({ [F.clear]: target });
  });

  it('goes with the record when a later run for people wrote that too', async () => {
    const { run, a, b } = await pair();
    const { object, key } = run.rows[0] as LoadedRun['rows'][number];
    const people = { projectId: run.projectId, kind: 'people' } as const;
    await loaded([change(a, { [X.person]: ws.ownerId }, { object, key, pass: 3 })], people);
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(Array(4).fill('undone'));
    expect(await versionsOf(ws, [a, b])).toEqual({});
  });

  it('kept for another reason than the record: the record counts under that of its first row', async () => {
    const [id, target] = [newId(), await there()];
    const row = item({}, { recordId: id });
    const run = await loaded([row, { ...row, values: { [F.clear]: target } as Values, pass: 2 }]);
    await there({ [F.clear]: id });
    // May delete, but not change.
    await roleOfOwner(ws, FIXED);
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept in_use', 'kept forbidden']);
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, kept: { in_use: 1 } });
  });

  it('a cancelled undo tells of each record once', async () => {
    const { run } = await pair();
    const undoRun = await startUndo(ws, run);
    while ((await endsOf(ws, run.runId)).filter((end) => end === 'undone').length < 3)
      await slice(ws, undoRun, { sliceMs: 0 });
    await cancelRun(ws.db, actor, ws.ownerId, run.projectId, undoRun);
    await slice(ws, undoRun, { sliceMs: 0 });
    expect(await runRow(ws, undoRun)).toMatchObject({ state: 'cancelled' });
    // Both references are out and one record is gone.
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, removed: 1, restored: 1 });
  });

  it('two rows of the source became one new record: it goes', async () => {
    const id = newId();
    const run = await loaded([item({}, { recordId: id }), change(id, { [F.name]: 'Second' })]);
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone']);
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, removed: 1 });
  });

  it('a write of the load that stays is none of a person: the record goes all the same', async () => {
    const id = newId();
    const run = await loaded([
      item({}, { recordId: id }),
      change(id, { [X.email]: 'second@example.test' }),
    ]);
    // Its link is behind, so that the history is asked who wrote the record.
    expect(await linksOf(id)).toMatchObject([{ version: 1 }, { version: 2 }]);
    expect(await undoneAs(HIDES, run)).toEqual(['undone', 'undone']);
    expect(await versionsOf(ws, [id])).toEqual({});
  });
});

// ---------- one load after another ----------

describe('several writes of the intake', () => {
  const row = (id: string, values: Record<string, unknown>) =>
    change(id, values, { key: `same-${id}@example.test` });
  const name = (value: string) => ({ [F.name]: value });

  it('two rows of the source changed one record: the first value comes back', async () => {
    const id = await there();
    const run = await loaded([change(id, name('First')), change(id, name('Second'))]);
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone']);
    expect(await valuesOf(id)).toMatchObject(name('Before'));
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, restored: 1 });
  });

  it('the second load is undone, then the first: the values are those before both', async () => {
    const id = await there();
    const first = await loaded([row(id, name('First'))]);
    const second = await loaded([row(id, name('Second'))], { projectId: first.projectId });
    expect(await undone(second)).toEqual(['undone']);
    expect(await valuesOf(id)).toMatchObject(name('First'));
    expect(await linksOf(id)).toEqual([{ version: 4, ...FORGOTTEN }]);
    expect(await undone(first)).toEqual(['undone']);
    expect(await valuesOf(id)).toMatchObject(name('Before'));
    expect(await linksOf(id)).toEqual([{ version: 5, ...FORGOTTEN }]);
  });

  it('with a save of a person in between: another field stays, the same one stops the first', async () => {
    const ids = [await there(), await there()] as const;
    const first = await loaded(ids.map((id) => row(id, name('First'))));
    await save(ws.colleague, ids[0], { [X.phone]: '+31201234567' });
    await save(ws.colleague, ids[1], name('By hand'));
    const second = await loaded(
      ids.map((id) => row(id, name('Second'))),
      { projectId: first.projectId },
    );
    expect(await undone(second)).toEqual(['undone', 'undone']);
    expect(await undone(first)).toEqual(['undone', 'kept changed']);
    expect(await valuesOf(ids[0])).toMatchObject({
      ...name('Before'),
      [X.phone]: '+31201234567',
    });
    expect(await valuesOf(ids[1])).toMatchObject(name('By hand'));
  });

  it('a second load whose change was kept counts as a change, in its own fields', async () => {
    const ids = [await there(), await there()] as const;
    const first = await loaded(ids.map((id) => row(id, name('First'))));
    const email = { [X.email]: 'second@example.test' };
    const second = await loaded(
      [row(ids[0], { ...name('Second'), ...email }), row(ids[1], email)],
      { projectId: first.projectId },
    );
    expect(await undoneAs(HIDES, second)).toEqual(['kept rights_changed', 'kept rights_changed']);
    // The link is at the record's version, as if nobody but the intake had written it.
    expect(await linksOf(ids[0])).toEqual([{ version: 3, ...KNOWN }]);
    expect(await undone(first)).toEqual(['kept changed', 'undone']);
    expect(await valuesOf(ids[1])).toMatchObject({ ...name('Before'), ...email });
  });

  it('a later run for people that wrote the same field counts as a change', async () => {
    const id = await there();
    const first = await loaded([row(id, name('First'))]);
    const people = { projectId: first.projectId, kind: 'people' } as const;
    await loaded([{ ...row(id, name('Of people')), pass: 3 }], people);
    expect(await undone(first)).toEqual(['kept changed']);
    expect(await valuesOf(id)).toMatchObject(name('Of people'));
  });

  it('a load after the undo writes again, and can be undone again', async () => {
    const id = await there();
    const first = await loaded([row(id, name('First'))]);
    await undo(ws, first);
    expect(await linksOf(id)).toEqual([{ version: 3, ...FORGOTTEN }]);
    const again = await loaded([row(id, name('First'))], { projectId: first.projectId });
    expect(await valuesOf(id)).toMatchObject(name('First'));
    expect(await linksOf(id)).toEqual([{ version: 4, ...KNOWN }]);
    expect(await undone(again)).toEqual(['undone']);
    expect(await valuesOf(id)).toMatchObject(name('Before'));
    expect(await linksOf(id)).toEqual([{ version: 5, ...FORGOTTEN }]);
  });

  it("a link of the row that is another record's by now stays as it is", async () => {
    const [id, other] = [await there(), await there()];
    const run = await loaded([row(id, name('First'))]);
    await sql(
      ws,
      `update tenant.intake_links set record_id = $3::uuid
        where tenant_id = $1::uuid and record_id = $2::uuid`,
      [id, other],
    );
    expect(await undone(run)).toEqual(['undone']);
    expect(await linksOf(other)).toEqual([{ version: 2, ...KNOWN }]);
  });
});

// ---------- a stop ----------

describe('a stop, and writes that were under way', () => {
  it.each([
    ['in one slice', {}, false],
    ['a row a slice', { sliceMs: 0 }, false],
    ['in one slice, with the command log emptied', {}, true],
    ['a row a slice, with the command log emptied', { sliceMs: 0 }, true],
  ] as const)(
    'stopped at every commit, %s: nothing is written twice',
    async (_, options, forgets) => {
      let stops = 0;
      for (let n = 1; ; n++) {
        const [plain, merged, changed] = [await there(), await there(), await there()];
        const made = item();
        const run = await loaded([
          ...[plain, merged, changed].map((id) => change(id, { [F.name]: 'Imported' })),
          made,
          { ...made, values: { [F.clear]: plain } as Values, pass: 2 },
        ]);
        await save(ws.colleague, merged, { [X.phone]: '+31201234567' });
        await save(ws.colleague, changed, { [F.name]: 'By hand' });
        const undoRun = await startUndo(ws, run);
        const { stopped } = await stopAt(n, () => finish(ws, undoRun, options));
        if (stopped) {
          stops += 1;
          if (forgets) await forgetCommands(ws);
          await finish(ws, undoRun, options);
        }
        expect(await endsOf(ws, run.runId)).toEqual([
          'undone',
          'undone',
          'kept changed',
          'undone',
          'undone',
        ]);
        // Each written once: the version tells.
        expect(await versionsOf(ws, idsIn(run))).toEqual({
          [plain]: 3,
          [merged]: 4,
          [changed]: 3,
        });
        expect(await writesOf(run.rows[3]?.recordId as string)).toHaveLength(4);
        for (const id of [plain, merged])
          expect(await valuesOf(id)).toMatchObject({ [F.name]: 'Before' });
        expect(await linksOf(plain)).toEqual([{ version: 3, ...FORGOTTEN }]);
        expect(await linksOf(merged)).toEqual([{ version: 2, ...FORGOTTEN }]);
        expect(await runRow(ws, undoRun)).toMatchObject({
          ...DONE,
          undo: { removed: 1, restored: 2, kept: { changed: 1 } },
        });
        if (!stopped) break;
      }
      // Take-up, settled, ids, three updates, a delete, their record and the end at the least.
      expect(stops).toBeGreaterThanOrEqual(9);
    },
    LONG,
  );

  /** The write of a slice that was cut off, and that the next one could not see yet. */
  const landed = async (id: string) =>
    ws.store.update(ITEM, id, {
      expectedVersion: 2,
      values: { [F.name]: 'Before' } as Values,
      commandId: await undoIdOf(ws, id),
    });

  it('the write of a slice that was cut off lands after the page was read', async () => {
    const [id, over, gone] = [await there(), await there(), await there()];
    const run = await loaded([
      ...[id, over, gone].map((one) => change(one, { [F.name]: 'Imported' })),
      item(),
    ]);
    await undoWhile(ws, run, async () => {
      for (const one of [id, over, gone]) await landed(one);
      await save(ws.colleague, over, { [F.name]: 'By hand' });
      await ws.colleague.remove(ITEM, gone, { expectedVersion: 3 });
    });
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone', 'undone', 'undone']);
    expect(await undoIds(ws, run.runId)).toEqual(Array(4).fill(expect.any(String)));
    expect(await versionsOf(ws, [id, over])).toEqual({ [id]: 3, [over]: 4 });
    expect(await valuesOf(over)).toMatchObject({ [F.name]: 'By hand' });
    // The link tells of the undo's own write, and of nothing after it.
    expect(await linksOf(id)).toEqual([{ version: 3, ...FORGOTTEN }]);
    expect(await linksOf(over)).toEqual([{ version: 3, ...FORGOTTEN }]);
  });

  it('the write of a cut-off slice is known, though the owner sees nothing of it any more', async () => {
    const id = await there();
    const run = await loaded([change(id, { [X.email]: 'imported@example.test' })]);
    const undoRun = await startUndo(ws, run);
    while ((await undoIds(ws, run.runId))[0] === null) await slice(ws, undoRun, { sliceMs: 0 });
    const old = { [X.email]: 'before@example.test' };
    await save(ws.store, id, old, await undoIdOf(ws, id));
    await roleOfOwner(ws, HIDES);
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 3 });
  });

  it('the write of a cut-off slice is known by what it left to others, and not by what they did after', async () => {
    const id = await there();
    const both = { [F.name]: 'Imported', [X.email]: 'imported@example.test' };
    const run = await loaded([change(id, both)]);
    // One value is back already, so the undo writes only the other one.
    await save(ws.colleague, id, { [F.name]: 'Before' });
    const undoRun = await startUndo(ws, run);
    while ((await undoIds(ws, run.runId))[0] === null) await slice(ws, undoRun, { sliceMs: 0 });
    await save(ws.store, id, { [X.email]: 'before@example.test' }, await undoIdOf(ws, id));
    await save(ws.colleague, id, { [X.email]: 'later@example.test' });
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
    expect(await valuesOf(id)).toEqual({ [F.name]: 'Before', [X.email]: 'later@example.test' });
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 5 });
  });

  it('nor is it taken for a save of the owner when it computed something anew', async () => {
    const id = await there({ [X.number]: 5, [X.more]: 1 });
    const run = await loaded([change(id, { [X.number]: 7 })]);
    // The sum the undo makes is none the record ever held.
    await save(ws.colleague, id, { [X.more]: 100 });
    const undoRun = await startUndo(ws, run);
    while ((await undoIds(ws, run.runId))[0] === null) await slice(ws, undoRun, { sliceMs: 0 });
    await save(ws.store, id, { [X.number]: 5 }, await undoIdOf(ws, id));
    await finish(ws, undoRun);
    expect(await valuesOf(id)).toMatchObject({ [X.number]: 5, [X.sum]: 105 });
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
    expect(await undoIds(ws, run.runId)).toEqual([expect.any(String)]);
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 4 });
  });

  it.each([
    ['the same field', { [F.name]: 'Own' }],
    ['another field', { [X.phone]: '+31201234567' }],
    ['one of two old values', { [X.email]: 'before@example.test' }],
    ['one old value and one of their own', { [F.name]: 'Own', [X.email]: 'before@example.test' }],
    ['nothing at all', { [F.name]: 'Imported' }],
  ])('a save of the owner with the id of the undo is a change: %s', async (_, values) => {
    const id = await there();
    const both = { [F.name]: 'Imported', [X.email]: 'imported@example.test' };
    const run = await loaded([change(id, both), item()]);
    const undoRun = await startUndo(ws, run);
    await during(
      { action: 'intake.run.take_back' },
      async () => save(ws.store, id, values, await undoIdOf(ws, id)),
      () => finish(ws, undoRun, { sliceMs: 0 }),
    );
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed', 'undone']);
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 3 });
    expect(await valuesOf(id)).toMatchObject({ [F.name]: 'Imported', ...values });
  });
});

// ---------- another configuration ----------

// Last: each publishes the workspace's configuration again.
describe('after the types changed', () => {
  it('a number the record got since, and what is computed from others, stand in no way', async () => {
    const id = await there({ [X.number]: 5 });
    expect(await valuesOf(id)).toMatchObject({ [X.double]: 10 });
    const run = await loaded([change(id, { [X.number]: 7 })]);
    await publishWith(ws, { serial: true, more: objects() });
    const schema = await publishedSchema(ws.tenantId);
    for (let more = true; more; )
      ({ more } = await fillNumbers({ db: ws.db, schema }, { fieldId: F.serial, limit: 100 }));
    const numbered = await valuesOf(id);
    expect(numbered).toMatchObject({ [X.double]: 14, [F.serial]: expect.any(String) });
    expect(await undone(run)).toEqual(['undone']);
    expect(await valuesOf(id)).toEqual({ ...numbered, [X.number]: 5, [X.double]: 10 });
  });

  it('a field nobody writes by now is not written: computed or numbered', async () => {
    const ids = [await there({ [X.number]: 5 }), await there({ [X.memo]: 'Memo' })] as const;
    const run = await loaded([
      change(ids[0], { [X.number]: 7 }),
      change(ids[1], { [X.memo]: 'Imported' }),
    ]);
    await publishWith(ws, {
      more: objects({
        number: { type: 'number', computed: { formula: '3' } },
        memo: { type: 'text', autoNumber: {} },
      }),
    });
    expect(await undone(run)).toEqual(['undone', 'undone']);
    expect(await undoIds(ws, run.runId)).toEqual([null, null]);
    expect(await versionsOf(ws, [...ids])).toEqual({ [ids[0]]: 2, [ids[1]]: 2 });
    await publishWith(ws, { more: objects() });
  });

  it('an old choice that is no more keeps the record; an old field that is no more does not', async () => {
    const [chosen, dated] = [
      await there({ [X.choice]: RED }),
      await there({ [X.day]: '2024-01-01' }),
    ];
    const run = await loaded([
      change(chosen, { [X.choice]: BLUE, [F.name]: 'Imported' }),
      change(dated, { [X.day]: '2025-01-01', [F.name]: 'Imported' }),
    ]);
    await publishWith(ws, {
      more: objects({ choice: { type: 'choice', options: [COLOURS[1]] }, day: null }),
    });
    expect(await undone(run)).toEqual(['kept cannot_restore', 'undone']);
    expect(await valuesOf(chosen)).toMatchObject({ [X.choice]: BLUE, [F.name]: 'Imported' });
    expect(await valuesOf(dated)).toMatchObject({ [F.name]: 'Before' });
  });

  it('a record of a type that is archived since is gone, and the undo ends all the same', async () => {
    const values = (text: string) => ({ [F.oldName]: text }) as Values;
    const { id } = await ws.colleague.create(OLD, { values: values('Before') });
    const run = await loaded([
      item({}, { typeId: OLD, recordId: id, values: values('Imported') }),
      item(),
    ]);
    await publishWith(ws, { old: false, more: objects() });
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept gone', 'undone']);
    expect(await runRow(ws, undoRun)).toMatchObject({
      ...DONE,
      undo: { removed: 1, restored: 0, kept: { gone: 1 } },
    });
  });
});
