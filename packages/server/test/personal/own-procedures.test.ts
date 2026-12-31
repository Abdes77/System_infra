// The seven procedures of own fields and own values over HTTP (track TUP2S04; autobuild/SPEC.md
// Q47.204 and Q47.205, docs/design/part-47.md section 9, rows 1, 2, 6, 13, 15 and 16): each refusal
// word for word, what is out of reach answered like what never was, and the start of the app, which
// names the fields a member can use now. The matrix (`matrix.test.ts`) holds the callers against each
// other; the rules of the store stand in own-fields.test.ts and own-values.test.ts.
import { ERRORS } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { registerPreCommitCheck, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessDigest } from '../../src/ai/access.ts';
import { accessFor, permissionsVersion } from '../../src/context.ts';
import { PERSONAL_FIELDS } from '../../src/personal/settings.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { COMPANY, DEAL, NAME, objectOf, ROLE_IDS, STAGE } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import {
  type Desk,
  dropOwn,
  fieldRows,
  logged,
  logText,
  member,
  seedFields,
  sql,
  valueRows,
  valuesOf,
} from './own-support.ts';
import { rows as matrixRows } from './rows/tup2.ts';
import {
  ALL_ON,
  createPersonalWorld,
  type Person,
  type PersonalWorld,
  setPersonal,
  type WireAnswer,
} from './support.ts';

/** Fails the loading of a member's access outside the request path, while `fails` is set. */
const access = vi.hoisted(() => ({ fails: false, failed: 0 }));
vi.mock('../../src/context.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/context.ts')>();
  const accessFor: typeof real.accessFor = async (...args) => {
    if (!access.fails) return real.accessFor(...args);
    access.failed += 1;
    throw new Error('the access is away');
  };
  return { ...real, accessFor };
});

const CASE_MS = 60_000;
const actor = { userId: null, staffId: null, requestId: 'own-procedures' };
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

// ---------- the world: roles that differ in what they reach ----------

/** The unit of a deal. */
const BRANCH = newId();
const allow = { allow: true };
const writes = { create: allow, update: allow, delete: allow };
const role = (id: string, key: string, rules: object): ConfigObject =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: key }, grants: {}, rules } }) as never;
const ROLES = {
  /** Every deal that is not lost, and no other type. */
  deals: newId(),
  /** The same, and companies. */
  both: newId(),
  /** The deals of the member's own unit. */
  unit: newId(),
};
const notLost = { v: 1, root: { op: 'ne', left: { field: STAGE }, right: { value: 'lost' } } };
const ofUnit = {
  v: 1,
  root: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] },
};
const objects: ConfigObject[] = [
  {
    ...{ id: BRANCH, kind: 'field', key: 'x_own_branch', rev: 1 },
    body: { typeId: DEAL, type: 'orgUnit', name: { en: 'Branch' }, order: 200 },
  } as never,
  role(ROLES.deals, 'x_own_deals', { [DEAL]: { ...writes, read: { ...allow, when: notLost } } }),
  role(ROLES.both, 'x_own_both', {
    [DEAL]: { ...writes, read: { ...allow, when: notLost } },
    [COMPANY]: { ...writes, read: allow },
  }),
  role(ROLES.unit, 'x_own_unit', { [DEAL]: { ...writes, read: { ...allow, when: ofUnit } } }),
];

let w: PersonalWorld;
/** Two members of the role `deals`, and one whose access changes while they write. */
let me: Person;
let mate: Person;
let late: Person;

const hold = (person: Person, ...roleIds: string[]) =>
  setUserRoles(w.a.db, actor, person.userId, roleIds);
const deskOf = (person: Person): Desk =>
  person.tenantId === w.a.tenantId
    ? member({ tenantId: w.a.tenantId, db: w.a.db }, person.userId)
    : member({ tenantId: person.tenantId, db: strangers }, person.userId);
let strangers: Desk['t']['db'];

beforeAll(async () => {
  w = await createPersonalWorld(['records.csv']);
  const { sales, viewer, limited } = w.a.members;
  [me, mate, late] = [sales, viewer, limited].map(({ userId, session }) => ({
    ...{ ...w.owner, userId, cookie: session.cookie },
  })) as [Person, Person, Person];
  strangers = (await w.contextOf(w.stranger)).db;
  await commitVersion(w.a.db, actor, {
    ...{ source: 'upgrade', expectedVersion: 1, pins: [w.a.pin] },
    doc: { schemaVersion: 1, objects },
  });
  await hold(me, ROLES.deals);
  await hold(mate, ROLES.deals);
  await hold(late, ROLES.deals);
}, 240_000);
beforeEach(async () => {
  // Read from memory, so that no case counts the statement that reads it.
  usePersonalSwitch(ALL_ON);
  for (const person of [me, mate, late, w.owner, w.colleague, w.stranger]) {
    await dropOwn(deskOf(person));
  }
});
afterEach(() => usePersonalSwitch(null));
afterAll(removeSupportStaff);

// ---------- calls and answers ----------

const api = (who: Person, path: string, input: unknown): Promise<WireAnswer> =>
  w.call(who, `personal.${path}`, input);
async function ok<T>(answer: Promise<WireAnswer>): Promise<T> {
  const { status, data } = await answer;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
}

interface Field {
  id: string;
  typeId: string;
  label: string;
  type: string;
  options: { id: string; label: string }[];
  position: number;
  usable: boolean;
  removedAt: string | null;
}
const create = async (who: Person, over: object = {}): Promise<Field> => {
  const input = { typeId: DEAL, label: 'My note', type: 'text', commandId: newId(), ...over };
  return (await ok<{ field: Field }>(api(who, 'fields.create', input))).field;
};
const list = async (who: Person, input: object = {}): Promise<Field[]> =>
  (await ok<{ fields: Field[] }>(api(who, 'fields.list', input))).fields;
const get = async (who: Person, recordIds: string[], typeId = DEAL) =>
  (await ok<{ values: Record<string, unknown> }>(api(who, 'values.get', { typeId, recordIds })))
    .values;
const set = (who: Person, recordId: string, values: object, typeId = DEAL) =>
  api(who, 'values.set', { typeId, recordId, values });

const refused = (code: 'VALIDATION' | 'NOT_FOUND' | 'FORBIDDEN', data?: object): WireAnswer => {
  const { status, message } = ERRORS[code];
  return { status, data: { defined: true, code, status, message, ...(data ? { data } : {}) } };
};
const invalid = (...issues: { path: string; code: string }[]) => refused('VALIDATION', { issues });
const NOT_FOUND = refused('NOT_FOUND');
const FORBIDDEN = refused('FORBIDDEN');

const record = async (who: Person, typeId: string, values: object): Promise<string> =>
  (await ok<{ id: string }>(w.call(who, 'records.create', { typeId, values }))).id;
const deal = (values: object = {}, who = w.owner) =>
  record(who, DEAL, { [NAME]: 'Roof', [STAGE]: 'lead', ...values });

/** `config.resolved`, whose `personal.fields` are the fields the start of the app names. */
const resolved = (who: Person) =>
  ok<{ version: number; config: unknown; personal?: { fields: { id: string }[] } }>(
    w.call(who, 'config.resolved', undefined),
  );

/** Every procedure with an input that names `field`, `removed` and `recordId`. */
const everyCall = (field: string, removed: string, recordId: string): [string, object][] => [
  ['fields.list', { typeId: DEAL }],
  ['values.get', { typeId: DEAL, recordIds: [recordId] }],
  ['values.set', { typeId: DEAL, recordId, values: { [field]: 'x' } }],
  ['fields.create', { typeId: DEAL, label: 'x', type: 'text', commandId: newId() }],
  ['fields.update', { id: field, label: 'x' }],
  ['fields.remove', { id: field }],
  ['fields.restore', { id: removed }],
];

// ---------- own fields ----------

describe('own procedures: the fields', () => {
  it('own procedures 1: a field is made and listed as it is, for its owner alone', async () => {
    const field = await create(me, {
      ...{ label: '  How urgent ', type: 'choice' },
      options: [{ label: 'Now' }, { label: 'Later' }],
    });
    expect(field).toEqual({
      ...{ id: expect.any(String), typeId: DEAL, label: 'How urgent', type: 'choice' },
      options: [
        { id: expect.any(String), label: 'Now' },
        { id: expect.any(String), label: 'Later' },
      ],
      ...{ position: 0, usable: true, removedAt: null },
    });
    const second = await create(me);
    expect(second.position).toBe(1);
    expect(await list(me)).toEqual([field, second]);
    expect(await list(me, { typeId: DEAL })).toEqual([field, second]);
    expect(await list(me, { typeId: COMPANY })).toEqual([]);
    expect(await list(me, { typeId: 'nonsense' })).toEqual([]);
    expect(await list(mate)).toEqual([]);
  });

  it('own procedures 2: the same command again answers the first field; a colleague’s is their own', async () => {
    const commandId = newId();
    const first = await create(me, { commandId, label: 'First' });
    expect(await create(me, { commandId, label: 'Second' })).toEqual(first);
    const theirs = await create(mate, { commandId, label: 'Theirs' });
    expect(theirs.id).not.toBe(first.id);
    expect(theirs.label).toBe('Theirs');
    expect(await list(me)).toEqual([first]);
  });

  it('own procedures 3: what is wrong with a new field, word for word', async () => {
    const input = { typeId: DEAL, label: 'x', type: 'text', commandId: newId() };
    const choice = { ...input, type: 'choice' };
    const cases: [object, WireAnswer][] = [
      [{ ...input, label: ' ' }, invalid({ path: 'label', code: 'required' })],
      [{ ...input, label: 'x'.repeat(81) }, invalid({ path: 'label', code: 'too_long' })],
      [{ ...input, label: 'a\u0000b' }, invalid({ path: 'label', code: 'invalid_format' })],
      [{ ...input, options: [] }, invalid({ path: 'options', code: 'not_allowed' })],
      [choice, invalid({ path: 'options', code: 'required' })],
      [
        { ...choice, options: Array.from({ length: 51 }, () => ({ label: 'x' })) },
        invalid({ path: 'options', code: 'too_many' }),
      ],
      [
        { ...choice, label: '', options: [{ label: 'Now' }, { label: '' }] },
        invalid({ path: 'label', code: 'required' }, { path: 'options.1.label', code: 'required' }),
      ],
    ];
    for (const [given, want] of cases) {
      expect(await api(me, 'fields.create', given), JSON.stringify(given)).toEqual(want);
    }
    expect(await list(me)).toEqual([]);
  });

  it('own procedures 4: a type the caller cannot read and one there is not are the same unknown type', async () => {
    const input = { label: 'x', type: 'text', commandId: newId() };
    const unknown = invalid({ path: 'typeId', code: 'unknown_type' });
    for (const typeId of [COMPANY, newId(), 'nonsense', DEAL.toUpperCase()]) {
      expect(await api(me, 'fields.create', { ...input, typeId }), typeId).toEqual(unknown);
    }
    // The control: the type is there for whoever may read it.
    expect((await create(w.owner, { typeId: COMPANY })).typeId).toBe(COMPANY);
  });

  it('own procedures 5: a change of the name, the options and the place; what is wrong, word for word', async () => {
    const first = await create(me, {
      ...{ type: 'multiChoice', options: [{ label: 'Now' }, { label: 'Later' }] },
    });
    const second = await create(me, { label: 'Second' });
    const [now, later] = first.options as [Field['options'][0], Field['options'][0]];
    const options = [{ id: later.id, label: 'Some day' }, { label: 'Never' }];
    const change = { id: first.id, label: 'Renamed', options, position: 9 };
    const { field } = await ok<{ field: Field }>(api(me, 'fields.update', change));
    expect(field).toEqual({
      ...{ ...first, label: 'Renamed', position: 1 },
      options: [
        { id: later.id, label: 'Some day' },
        { id: expect.any(String), label: 'Never' },
      ],
    });
    expect(await list(me)).toEqual([{ ...second, position: 0 }, field]);
    const cases: [object, WireAnswer][] = [
      [{}, invalid({ path: 'label', code: 'required' })],
      [{ label: '' }, invalid({ path: 'label', code: 'required' })],
      [{ position: -1 }, invalid({ path: 'position', code: 'out_of_range' })],
      [{ position: 0.5 }, invalid({ path: 'position', code: 'out_of_range' })],
      // Taken away above: it is no option of the field any more.
      [{ options: [now] }, invalid({ path: 'options.0.id', code: 'unknown_option' })],
      [{ options: [] }, invalid({ path: 'options', code: 'required' })],
    ];
    for (const [given, want] of cases) {
      const answer = await api(me, 'fields.update', { id: first.id, ...given });
      expect(answer, JSON.stringify(given)).toEqual(want);
    }
    expect(await list(me)).toEqual([{ ...second, position: 0 }, field]);
  });

  it('own procedures 6: a field is taken away, listed as such and put back behind the others', async () => {
    const recordId = await deal();
    const [first, second] = [await create(me), await create(me, { label: 'Second' })];
    await ok(set(me, recordId, { [first.id]: 'kept' }));
    expect(await api(me, 'fields.remove', { id: first.id })).toEqual({
      ...{ status: 200, data: { ok: true } },
    });
    expect(await list(me)).toEqual([second]);
    const [gone, ...more] = await list(me, { removed: true });
    expect(more).toEqual([]);
    expect(gone).toEqual({ ...first, removedAt: expect.stringMatching(/^\d{4}-.*Z$/) });
    expect(await get(me, [recordId])).toEqual({});
    // Again: it is away, and since the same moment.
    await ok(api(me, 'fields.remove', { id: first.id }));
    expect(await list(me, { removed: true })).toEqual([gone]);
    const back = await ok<{ field: Field }>(api(me, 'fields.restore', { id: first.id }));
    expect(back.field).toEqual({ ...first, position: 2 });
    expect(await get(me, [recordId])).toEqual({ [recordId]: { [first.id]: 'kept' } });
    expect(await list(me, { removed: true })).toEqual([]);
  });

  it('own procedures 7: a field taken away 30 days ago is one nobody has', async () => {
    const { id } = await create(me);
    await ok(api(me, 'fields.remove', { id }));
    await sql(
      deskOf(me).t,
      `update tenant.personal_fields set removed_at = now() - interval '30 days'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [me.tenantId, id],
    );
    expect(await api(me, 'fields.restore', { id })).toEqual(NOT_FOUND);
    expect(await api(me, 'fields.update', { id, label: 'x' })).toEqual(NOT_FOUND);
  });

  it('own procedures 8: the limits are refused by name; fields of a type that is gone count too', async () => {
    const tooMany = invalid({ path: 'fields', code: 'too_many' });
    const input = () => ({ typeId: DEAL, label: 'x', type: 'text', commandId: newId() });
    await seedFields(deskOf(me), 29);
    await seedFields(deskOf(me), 29, { typeId: DEAL });
    const { id } = await create(me);
    expect(await api(me, 'fields.create', input())).toEqual(tooMany);
    await ok(api(me, 'fields.remove', { id }));
    await create(me);
    expect(await api(me, 'fields.restore', { id })).toEqual(tooMany);
    // 59 of 100 in use: those of a type nobody has fill the rest.
    const gone = newId();
    await ok(api(me, 'fields.remove', { id: (await list(me, { typeId: DEAL }))[0]?.id }));
    await seedFields(deskOf(me), 42, { typeId: gone });
    expect(await api(me, 'fields.create', input())).toEqual(tooMany);
    const [unusable] = await list(me, { typeId: gone });
    expect(unusable).toMatchObject({ typeId: gone, usable: false });
    await ok(api(me, 'fields.remove', { id: unusable?.id }));
    await create(me);
  });
});

// ---------- own values ----------

describe('own procedures: the values', () => {
  it('own procedures 9: values of every type are written, read and taken away', async () => {
    const recordId = await deal();
    const options = [{ label: 'Now' }, { label: 'Later' }];
    const field: Record<string, Field> = {};
    for (const type of ['longText', 'number', 'money', 'date', 'boolean', 'url'] as const) {
      field[type] = await create(me, { type });
    }
    for (const type of ['choice', 'multiChoice']) field[type] = await create(me, { type, options });
    const idOf = (type: string) => field[type]?.id as string;
    const optionOf = (type: string, n: number) => field[type]?.options[n]?.id as string;
    const values = {
      [idOf('longText')]: 'Call back\non Monday',
      [idOf('number')]: 1.5,
      [idOf('money')]: { amount: 1250, currency: 'SEK' },
      [idOf('date')]: '2027-02-28',
      [idOf('boolean')]: false,
      [idOf('url')]: 'https://example.test/a',
      [idOf('choice')]: optionOf('choice', 1),
      [idOf('multiChoice')]: [optionOf('multiChoice', 0), optionOf('multiChoice', 1)],
    };
    expect(await set(me, recordId, values)).toEqual({ status: 200, data: { ok: true } });
    expect(await get(me, [recordId, await deal()])).toEqual({ [recordId]: values });
    expect(await get(mate, [recordId])).toEqual({});
    await ok(set(me, recordId, Object.fromEntries(Object.keys(values).map((id) => [id, null]))));
    expect(await get(me, [recordId])).toEqual({});
    expect(await valueRows(deskOf(me))).toEqual([]);
  });

  it('own procedures 10: what is wrong with values, word for word', async () => {
    const recordId = await deal();
    const [text, url] = [await create(me, { type: 'longText' }), await create(me, { type: 'url' })];
    const removed = await create(me);
    await ok(api(me, 'fields.remove', { id: removed.id }));
    const theirs = await create(mate);
    const unknown = invalid({ path: 'values', code: 'unknown_field' });
    const cases: [object, WireAnswer][] = [
      [{}, invalid({ path: 'values', code: 'out_of_range' })],
      [{ [newId()]: 'x' }, unknown],
      [{ [theirs.id]: 'x' }, unknown],
      [{ [removed.id]: 'x' }, unknown],
      [{ [NAME]: 'x' }, unknown],
      [{ nonsense: 'x' }, unknown],
      // One foreign id refuses the whole, and nothing is said of the caller's own beside it.
      [{ [theirs.id]: 'x', [url.id]: 'javascript:alert(1)' }, unknown],
      [
        { [url.id]: 'javascript:alert(1)', [text.id]: 5 },
        invalid(
          { path: `values.${url.id}`, code: 'invalid_format' },
          { path: `values.${text.id}`, code: 'invalid_type' },
        ),
      ],
      [{ [text.id]: 'x'.repeat(17_000) }, invalid({ path: 'values', code: 'too_large' })],
    ];
    for (const [values, want] of cases) {
      const said = JSON.stringify(values).slice(0, 80);
      expect(await set(me, recordId, values), said).toEqual(want);
    }
    expect(await valueRows(deskOf(me))).toEqual([]);
    const recordIds = Array.from({ length: 201 }, () => newId());
    expect(await api(me, 'values.get', { typeId: DEAL, recordIds })).toEqual(
      invalid({ path: 'recordIds', code: 'out_of_range' }),
    );
    expect(await get(me, recordIds.slice(1))).toEqual({});
  });

  /** One id of each kind that must look like a record that never was, of the type `DEAL`. */
  async function outOfReach(): Promise<Record<string, string>> {
    const gone = await deal();
    await ok(w.call(w.owner, 'records.remove', { typeId: DEAL, id: gone, expectedVersion: 1 }));
    return {
      never: newId(),
      deleted: gone,
      'hidden by a condition': await deal({ [STAGE]: 'lost' }),
      'of another workspace': await deal({}, w.stranger),
      'of another type': await record(w.owner, COMPANY, { [COMPANY_NAME]: 'Acme' }),
    };
  }
  /** A value of `me` on every one of them, as if they had been in reach once. */
  const wrote = (fieldId: string, recordIds: string[]) =>
    sql(
      deskOf(me).t,
      `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
       select $1::uuid, $2::uuid, r, $3::uuid, $4::jsonb from unnest($5::uuid[]) r`,
      [me.tenantId, DEAL, me.userId, JSON.stringify({ [fieldId]: 'SENTINEL' }), recordIds],
    );
  /** What a call answers, and how many statements the whole request sent. */
  async function measured(call: () => Promise<WireAnswer>) {
    let answer: WireAnswer | undefined;
    const statements = await countStatements(async () => {
      answer = await call();
    });
    return { answer, statements };
  }

  it('own procedures 11: attack 6: five kinds of ids look the same to values.get, down to the statements', async () => {
    const field = await create(me);
    const ids = await outOfReach();
    await wrote(field.id, Object.values(ids));
    const ask = (id: string) => api(me, 'values.get', { typeId: DEAL, recordIds: [id] });
    await ask(newId());
    const want = await measured(() => ask(ids.never as string));
    expect(want.answer).toEqual({ status: 200, data: { values: {} } });
    expect(want.statements).toBeGreaterThan(0);
    for (const [kind, id] of Object.entries(ids)) {
      expect(await measured(() => ask(id)), kind).toEqual(want);
    }
    // The control: a record in reach is told from them.
    const seen = await deal();
    await ok(set(me, seen, { [field.id]: 'mine' }));
    expect(await get(me, [seen, ...Object.values(ids)])).toEqual({
      [seen]: { [field.id]: 'mine' },
    });
  });

  it('own procedures 12: attack 6: five kinds of ids look the same to values.set, down to the statements', async () => {
    const field = await create(me);
    const ids = await outOfReach();
    await wrote(field.id, Object.values(ids));
    const before = await valueRows(deskOf(me));
    // Whether the field is the caller's or nobody's: the record is judged first.
    for (const fieldId of [field.id, newId()]) {
      await set(me, newId(), { [fieldId]: 'x' });
      const want = await measured(() => set(me, ids.never as string, { [fieldId]: 'x' }));
      expect(want.answer).toEqual(NOT_FOUND);
      expect(want.statements).toBeGreaterThan(0);
      for (const [kind, id] of Object.entries(ids)) {
        expect(await measured(() => set(me, id, { [fieldId]: 'x' })), kind).toEqual(want);
      }
    }
    expect(await valueRows(deskOf(me))).toEqual(before);
  });

  it('own procedures 13: attack 6: an unreadable type, an unknown one and malformed ids answer the same', async () => {
    const field = await create(me);
    const company = await record(w.owner, COMPANY, { [COMPANY_NAME]: 'Acme' });
    const asked: [string, string][] = [
      [COMPANY, company],
      [COMPANY, newId()],
      [newId(), company],
      ['nonsense', company],
      [DEAL, 'nonsense'],
      [DEAL, ''],
      ['', ''],
    ];
    for (const [typeId, id] of asked) {
      expect(await api(me, 'values.get', { typeId, recordIds: [id] }), `${typeId} ${id}`).toEqual({
        ...{ status: 200, data: { values: {} } },
      });
      expect(await set(me, id, { [field.id]: 'x' }, typeId), `${typeId} ${id}`).toEqual(NOT_FOUND);
    }
  });
});

// ---------- somebody else, and what is switched off ----------

describe('own procedures: who asks', () => {
  /** What `me` has: a field with a value, a removed field, and the deal both desks read. */
  async function mine() {
    const recordId = await deal();
    const [field, removed] = [await create(me, { label: 'SECRET' }), await create(me)];
    await ok(set(me, recordId, { [field.id]: 'SECRET value' }));
    await ok(api(me, 'fields.remove', { id: removed.id }));
    const rows = async () => [await fieldRows(deskOf(me)), await valueRows(deskOf(me))];
    return { recordId, field: field.id, removed: removed.id, rows };
  }

  it('own procedures 14: attack 2: a colleague of the same role gets what nobody’s ids get, from every procedure', async () => {
    const { recordId, field, removed, rows } = await mine();
    const before = await rows();
    const nobody = everyCall(newId(), newId(), recordId);
    for (const [n, [path, input]] of everyCall(field, removed, recordId).entries()) {
      const got = await api(mate, path, input);
      expect(JSON.stringify(got), path).not.toMatch(new RegExp(`SECRET|${field}|${removed}`));
      if (path === 'fields.create') expect(got.status).toBe(200);
      else expect(got, path).toEqual(await api(mate, path, nobody[n]?.[1]));
    }
    expect(await rows()).toEqual(before);
    expect(await list(mate)).toHaveLength(1);
  });

  it('own procedures 15: attack 1: a member of another workspace gets what nobody’s ids get, from every procedure', async () => {
    const { recordId, field, removed, rows } = await mine();
    const before = await rows();
    const nobody = everyCall(newId(), newId(), newId());
    for (const [n, [path, input]] of everyCall(field, removed, recordId).entries()) {
      const got = await api(w.stranger, path, input);
      expect(JSON.stringify(got), path).not.toMatch(new RegExp(`SECRET|${field}|${removed}`));
      if (path === 'fields.create') expect(got.status).toBe(200);
      else expect(got, path).toEqual(await api(w.stranger, path, nobody[n]?.[1]));
    }
    expect(await rows()).toEqual(before);
  });

  it('own procedures 16: a support session reads as the member and changes nothing', async () => {
    const recordId = await deal();
    const { id } = await create(w.owner);
    await ok(set(w.owner, recordId, { [id]: 'mine' }));
    const rows = async () => [await fieldRows(deskOf(w.owner)), await valueRows(deskOf(w.owner))];
    const before = await rows();
    for (const [path, input] of everyCall(id, id, recordId)) {
      const answer = await api(w.support, path, input);
      const reads = path === 'fields.list' || path === 'values.get';
      expect(answer, path).toEqual(reads ? await api(w.owner, path, input) : FORBIDDEN);
      if (reads) expect(JSON.stringify(answer.data)).toContain(id);
    }
    expect(await rows()).toEqual(before);
  });

  it.each([
    [
      17,
      'the feature',
      async (run: () => Promise<void>) => {
        // The app reads a tenant's features once: a workspace of its own has it off from the start.
        const off = await createPersonalWorld();
        await overrideFeatures(off.a.tenantId, { 'personal.fields': false });
        const [world, person] = [w, me];
        [w, me] = [off, off.owner];
        try {
          await run();
        } finally {
          [w, me] = [world, person];
        }
      },
    ],
    [
      18,
      'the setting of the workspace',
      async (run: () => Promise<void>) => {
        await setPersonal(w.a.db, PERSONAL_FIELDS, false);
        try {
          await run();
        } finally {
          await setPersonal(w.a.db, PERSONAL_FIELDS, true);
        }
      },
    ],
    [
      19,
      'the stop for everyone',
      async (run: () => Promise<void>) => {
        usePersonalSwitch({ ...ALL_ON, fields: false });
        await run();
      },
    ],
  ])(
    'own procedures %i: with %s off no procedure is there',
    async (_, __, off) => {
      const calls = everyCall(newId(), newId(), newId());
      expect((await api(me, 'fields.list', {})).status).toBe(200);
      await off(async () => {
        for (const [path, input] of calls) {
          expect(await api(me, path, input), path).toEqual(NOT_FOUND);
        }
        expect((await resolved(me)).personal?.fields).toEqual([]);
      });
    },
    240_000,
  );
});

// ---------- the start of the app ----------

describe('own procedures: the start of the app', () => {
  it('own procedures 20: names the fields at the next call, and nothing that decides access changes', async () => {
    const recordId = await deal();
    const versions = async () => {
      const ctx = await w.contextOf(me);
      const { heldRoleIds } = ctx.config;
      return {
        permissionsVersion: permissionsVersion(heldRoleIds, ctx.configVersion, ctx.attributesHash),
        configVersion: ctx.configVersion,
        digest: accessDigest(heldRoleIds, ctx.policy),
      };
    };
    const [before, stood] = [await resolved(me), await versions()];
    expect(before.personal?.fields).toEqual([]);
    const field = await create(me, { type: 'choice', options: [{ label: 'Now' }] });
    await ok(set(me, recordId, { [field.id]: field.options[0]?.id }));
    const { usable: _, removedAt: __, ...shown } = field;
    const after = await resolved(me);
    expect(after.personal?.fields).toEqual([shown]);
    expect([after.version, after.config]).toEqual([before.version, before.config]);
    expect(await versions()).toEqual(stood);
    expect((await resolved(mate)).personal?.fields).toEqual([]);
    await ok(api(me, 'fields.update', { id: field.id, label: 'Renamed' }));
    expect((await resolved(me)).personal?.fields).toEqual([{ ...shown, label: 'Renamed' }]);
    await ok(api(me, 'fields.remove', { id: field.id }));
    expect((await resolved(me)).personal?.fields).toEqual([]);
    expect(await versions()).toEqual(stood);
  });

  it('own procedures 21: a type taken away is not named, its field can be removed, and it is back with the type', async () => {
    await hold(me, ROLES.both);
    try {
      const [company, other] = [
        await create(me, { typeId: COMPANY, label: 'Mine' }),
        await create(me),
      ];
      const spare = await create(me, { typeId: COMPANY, label: 'Spare' });
      const recordId = await record(w.owner, COMPANY, { [COMPANY_NAME]: 'Acme' });
      await ok(set(me, recordId, { [company.id]: 'kept' }, COMPANY));
      const named = async () =>
        ((await resolved(me)).personal?.fields ?? []).map(({ id }) => id).sort();
      expect(await named()).toEqual([company.id, other.id, spare.id].sort());

      await hold(me, ROLES.deals);
      expect(await named()).toEqual([other.id]);
      const unusable = (await list(me)).filter(({ usable }) => !usable);
      expect(unusable).toEqual([
        { ...company, usable: false },
        { ...spare, usable: false },
      ]);
      expect(JSON.stringify(unusable)).not.toMatch(/company/i);
      expect(await get(me, [recordId], COMPANY)).toEqual({});
      expect(await set(me, recordId, { [company.id]: 'x' }, COMPANY)).toEqual(NOT_FOUND);
      await ok(api(me, 'fields.remove', { id: spare.id }));

      await hold(me, ROLES.both);
      expect(await named()).toEqual([company.id, other.id].sort());
      expect(await get(me, [recordId], COMPANY)).toEqual({ [recordId]: { [company.id]: 'kept' } });
    } finally {
      await hold(me, ROLES.deals);
    }
  });

  it('own procedures 22: a record and an import know an own field as little as one nobody has', async () => {
    const { id } = await create(me, { label: 'SECRET' });
    const recordId = await deal();
    const values = (fieldId: string) => ({ [NAME]: 'Roof', [STAGE]: 'lead', [fieldId]: 'x' });
    const calls: [string, (fieldId: string) => object][] = [
      ['records.create', (f) => ({ typeId: DEAL, values: values(f) })],
      [
        'records.update',
        (f) => ({ typeId: DEAL, id: recordId, expectedVersion: 1, values: { [f]: 'x' } }),
      ],
    ];
    for (const [path, input] of calls) {
      expect(await w.call(me, path, input(id)), path).toEqual(
        invalid({ path: id, code: 'unknown_field' }),
      );
    }
    const csv = (column: string) => ({
      ...{ typeId: DEAL, mode: 'create', dryRun: false },
      csv: `name,stage,${column}\r\nRoof,lead,x\r\n`,
    });
    const nobody = newId();
    const answer = await w.call(me, 'records.importCsv', csv(id));
    const unknown = await w.call(me, 'records.importCsv', csv(nobody));
    // The import's word for a column that is no field of the type.
    expect(answer.data).toMatchObject({
      ...{ created: 0, failed: 1, errors: [{ field: id, message: 'unknown_column' }] },
    });
    expect(JSON.stringify(answer)).toBe(JSON.stringify(unknown).replaceAll(nobody, id));
    expect(JSON.stringify(answer)).not.toContain('SECRET');
  });
});

// ---------- access lost while writing, and what is told ----------

describe('own procedures: while a value is written', () => {
  /** Runs `then` in the transaction of the next own change of `person`, before it writes. */
  function atNextChange(person: Person, then: (tx: TenantWriteTx) => Promise<void> | void) {
    let done = false;
    return registerPreCommitCheck(async (change, tx) => {
      if (done || change.action !== 'personal.changed' || change.object.id !== person.userId)
        return;
      done = true;
      await then(tx);
    });
  }
  /** Whether the caches of the process, which keep roles and attributes 30 s, let `late` read it. */
  async function sharedSays(recordId: string): Promise<boolean> {
    const { store } = await accessFor({
      ...{ tenantId: late.tenantId, user: { id: late.userId }, features: [] },
      ...{ db: w.a.db, actor },
    });
    return (await store.getMany(DEAL, [recordId])).length > 0;
  }

  it(
    'own procedures 23: a role taken away between the first question and the commit is NOT_FOUND, and what stood there stands',
    async () => {
      const recordId = await deal();
      const { id } = await create(late);
      await ok(set(late, recordId, { [id]: 'before' }));
      const fresh = await deal();
      expect(await sharedSays(recordId)).toBe(true);
      for (const [target, left] of [
        [recordId, { [recordId]: { [id]: 'before' } }],
        [fresh, {}],
      ] as const) {
        const drop = atNextChange(late, () => hold(late).then(() => {}));
        try {
          expect(await set(late, target, { [id]: 'after' })).toEqual(NOT_FOUND);
          // The shared caches still let the member read it: they were not asked.
          expect(await sharedSays(target)).toBe(true);
        } finally {
          drop();
          await hold(late, ROLES.deals);
        }
        expect(await get(late, [target])).toEqual(left);
      }
      expect(await valueRows(deskOf(late))).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'own procedures 24: a unit taken away meanwhile is NOT_FOUND too, whatever the shared caches keep',
    async () => {
      // Asked for the first time here: the shared cache holds the units of the first question.
      const placed = w.colleague;
      const unit = async (name: string) =>
        (
          await saveOrgUnit(w.a.db, actor, {
            parentId: null,
            kind: 'department',
            name: { en: name },
          })
        ).id;
      const [mine, other] = [await unit('Mine'), await unit('Other')];
      const place = (orgUnitId: string) =>
        setMembership(w.a.db, actor, placed.userId, [{ orgUnitId, isPrimary: true }]);
      await place(mine);
      await hold(placed, ROLES.unit);
      const recordId = await deal({ [BRANCH]: mine });
      const { id } = await create(placed);
      // The control, which also fills the shared cache with the unit of now.
      await ok(set(placed, recordId, { [id]: 'before' }));
      const drop = atNextChange(placed, () => place(other).then(() => {}));
      try {
        expect(await set(placed, recordId, { [id]: 'after' })).toEqual(NOT_FOUND);
      } finally {
        drop();
      }
      expect((await valueRows(deskOf(placed))).map(({ data }) => data)).toEqual([
        { [id]: 'before' },
      ]);
      await hold(placed, ROLE_IDS.admin);
    },
    CASE_MS,
  );

  it('own procedures 25: with the role kept the answer is ok, and the write holds no statement more', async () => {
    const recordId = await deal();
    const { id } = await create(me);
    await ok(set(me, recordId, { [id]: 'first' }));
    /** The statements inside the transaction of the next own change. */
    const written = async (run: () => Promise<unknown>): Promise<string[]> => {
      const texts: string[] = [];
      const drop = atNextChange(me, (tx) => {
        const query = tx.query.bind(tx);
        Object.assign(tx, {
          query: (text: string, params?: unknown[]) => {
            texts.push(text);
            return query(text, params);
          },
        });
      });
      try {
        await run();
      } finally {
        drop();
      }
      return texts;
    };
    // The control: the same write with the store of the request asked twice.
    const { store } = await w.contextOf(me);
    const plain = await written(() =>
      valuesOf(deskOf(me), { store }).set(DEAL, recordId, { [id]: 'second' }),
    );
    expect(plain.length).toBeGreaterThan(5);
    const own = await written(async () => {
      expect(await set(me, recordId, { [id]: 'third' })).toEqual({
        ...{ status: 200, data: { ok: true } },
      });
    });
    expect(own).toEqual(plain);
    expect(await get(me, [recordId])).toEqual({ [recordId]: { [id]: 'third' } });
  });

  it('own procedures 26: no label, option or value in a log line, a trace or an answer to a refusal', async () => {
    const recordId = await deal();
    const mark = `SENTINEL-${newId()}`;
    const refusals: WireAnswer[] = [];
    const log = await logged(async () => {
      const field = await create(me, {
        ...{ label: `${mark} label`, type: 'choice', options: [{ label: `${mark} option` }] },
      });
      const text = await create(me, { label: `${mark} text`, type: 'longText' });
      await ok(set(me, recordId, { [text.id]: `${mark} value` }));
      refusals.push(
        await set(me, recordId, { [text.id]: mark.repeat(400) }),
        await set(me, recordId, { [field.id]: `${mark} no option` }),
        await set(me, newId(), { [text.id]: `${mark} nowhere` }),
        await set(me, recordId, { [newId()]: `${mark} foreign` }),
        await api(me, 'fields.create', {
          ...{ typeId: COMPANY, label: `${mark} type`, type: 'text', commandId: newId() },
        }),
        await api(me, 'fields.update', { id: newId(), label: `${mark} nobody` }),
        await api(me, 'fields.update', { id: text.id, label: mark.repeat(4) }),
        await api(mate, 'fields.remove', { id: text.id }),
      );
      await ok(api(me, 'fields.update', { id: field.id, label: `${mark} renamed` }));
      await ok(api(me, 'fields.remove', { id: field.id }));
      await ok(api(me, 'fields.restore', { id: field.id }));
      await resolved(me);
    });
    expect(refusals.map(({ status }) => status)).toEqual([422, 422, 404, 422, 422, 404, 422, 404]);
    for (const said of [log, JSON.stringify(refusals), await logText(deskOf(me).t)]) {
      expect(said).not.toContain(mark);
    }
  });

  it('own procedures 28: an access that cannot be loaded behind the commit is an error, and the value stays', async () => {
    const recordId = await deal();
    const { id } = await create(me);
    await ok(set(me, recordId, { [id]: 'before' }));
    const drop = atNextChange(me, () => {
      access.fails = true;
    });
    try {
      // Neither "still in reach" nor "out of reach": nobody knows.
      expect((await set(me, recordId, { [id]: 'after' })).status).toBe(500);
    } finally {
      drop();
      access.fails = false;
    }
    expect(access.failed).toBe(1);
    expect(await get(me, [recordId])).toEqual({ [recordId]: { [id]: 'after' } });
  });

  // matrix.test.ts cannot judge an exception by itself: one that always holds would pass there.
  it('own procedures 27: the exceptions of the matrix say no to an answer that holds something of the owner’s', () => {
    const [ownId, removedId, mark, sent] = [newId(), newId(), `owner ${newId()}`, 'sent'];
    const ids = { fieldId: ownId, removedId, mark, sent };
    const answer = (field: object, status = 200): WireAnswer => ({ status, data: { field } });
    const theirs = { id: newId(), typeId: DEAL, label: sent, options: [], position: 0 };
    const { colleague, otherTenant } = matrixRows['personal.fields.create']?.differs ?? {};
    for (const right of [colleague, otherTenant]) {
      expect(right?.holds(answer(theirs), ids)).toBe(true);
      for (const wrong of [
        answer({ ...theirs, id: ownId }),
        answer({ ...theirs, id: removedId }),
        answer({ ...theirs, label: `${mark} label` }),
        answer({ ...theirs, options: [{ id: newId(), label: mark }] }),
        answer(theirs, 500),
        NOT_FOUND,
      ]) {
        expect(right?.holds(wrong, ids), JSON.stringify(wrong)).toBe(false);
      }
    }
  });
});
