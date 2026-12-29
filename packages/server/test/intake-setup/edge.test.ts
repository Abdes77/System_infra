// What the generator of `generated.test.ts` does not reach: very many things, workspaces that lost
// parts of their template, items that were stored, and texts at the edge of Unicode. Results only;
// no test here asserts a time. No database.
import type {
  ConfigDoc,
  ConfigLimits,
  DraftOp,
  FieldBody,
  LiveObject,
  RoleBody,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { proposeSetup, reviseSetup } from '../../src/intake-setup/match.ts';
import { setupOps } from '../../src/intake-setup/ops.ts';
import type { Wishes, WishField, WishOption } from '../../src/intake-setup/types.ts';
import { hintsOf } from './gen.ts';
import {
  applyBatches,
  CRM,
  EMPTY,
  ids,
  type Layer,
  liveOf,
  SMALL,
  SMALL_IDS,
  unsound,
  wishes,
} from './support.ts';

const { thing: THING, name: NAME, state: STATE, admin: ADMIN } = SMALL_IDS;
/** Ids of what is in the workspace before; those of a set-up start at 0x100000. */
const id = (n: number): string => ids(0xb000 + n)();
const NEW = 0x100000;
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

const wish = (key: string, label: string, more: Partial<WishField> = {}): WishField => ({
  key,
  owner: { typeId: THING },
  label,
  type: 'text',
  ...more,
});
const opts = (...labels: string[]): WishOption[] =>
  labels.map((label, order) => ({ key: `k${order + 1}`, label, order }));
const boat = { key: 't', label: 'Boat', pluralLabel: 'Boats' };

const add = (of: string, kind: LiveObject['kind'], key: string, body: unknown): DraftOp =>
  ({ op: 'add', object: { id: of, kind, key, body } }) as DraftOp;
const field = (n: number, key: string, name: string, more: Partial<FieldBody> = {}): DraftOp =>
  add(id(n), 'field', key, { typeId: THING, type: 'text', name: { en: name }, order: 50, ...more });
const doc = (...ops: DraftOp[]): ConfigDoc => applyBatches(SMALL, EMPTY, [ops]);

interface Options {
  layer?: Layer;
  doc?: ConfigDoc;
  limits?: Partial<ConfigLimits>;
  sees?: (o: LiveObject) => boolean;
}

/** Proposes and publishes; a second run on the result must give nothing. */
function run(part: Partial<Wishes>, o: Options = {}) {
  const { layer = SMALL, doc: before = EMPTY, limits, sees = () => true } = o;
  const w = wishes(part);
  const live = liveOf(layer, before);
  const items = proposeSetup(w, live.filter(sees), hintsOf(layer), ids(NEW));
  const out = setupOps(items, w, live);
  expect(out.problems).toEqual([]);
  const after = applyBatches(layer, before, out.batches, limits);
  expect(unsound(layer, before, after)).toEqual([]);
  const now = liveOf(layer, after);
  const again = proposeSetup(w, now.filter(sees), hintsOf(layer), ids(2 * NEW));
  expect(again.filter((i) => i.choice === 'create')).toEqual([]);
  expect(setupOps(again, w, now).batches).toEqual([]);
  return { w, live, items, out, now, choices: items.map((i) => i.choice) };
}
const fieldsOf = (live: readonly LiveObject[], typeId: string) =>
  live.filter((o) => o.kind === 'field').filter((f) => f.body.typeId === typeId);
const bytes = (batch: DraftOp[]): number => Buffer.byteLength(JSON.stringify(batch));

// The limit is only for a machine that is busy with other suites.
describe('large', { timeout: 60_000 }, () => {
  it('large: 5,000 fields of one label on a new type', () => {
    const count = 5_000;
    const fields = range(count).map((n) => wish(`f${n}`, 'Name', { owner: { newType: 't' } }));
    const { items, out, now } = run({ types: [boat], fields }, { limits: { objects: 20_000 } });
    const made = fieldsOf(now, items[0]?.objectId as string);
    expect(made).toHaveLength(count);
    expect(new Set(made.map((f) => f.key)).size).toBe(count);
    // The type, a role, the fields and the label field.
    expect(out.batches.flat()).toHaveLength(count + 3);
    expect(out.batches.every((b) => b.length <= 200)).toBe(true);
  });

  it('large: 500 types with a field each, and 20 roles', () => {
    const roles = range(20).map((n) =>
      add(id(n), 'role', `x_role_${n}`, {
        name: { en: `Role ${n}` },
        grants: { customize: n % 2 === 0 },
        rules: { [THING]: { read: { allow: true }, fields: { [NAME]: 'readonly' } } },
      }),
    );
    const types = range(500).map((n) => ({ key: `t${n}`, label: `Table ${n}`, pluralLabel: '' }));
    const fields = types.map((t) => wish('name', 'Name', { owner: { newType: t.key } }));
    const { live, out, now } = run({ types, fields }, { doc: doc(...roles) });
    const rules = (list: readonly LiveObject[]) =>
      new Map(list.filter((o) => o.kind === 'role').map((o) => [o.id, o.body.rules]));
    const before = rules(live);
    for (const role of now.filter((o) => o.kind === 'role')) {
      const { [THING]: thing, ...others } = role.body.rules;
      expect(thing).toEqual(before.get(role.id)?.[THING]);
      expect(Object.keys(others)).toHaveLength(role.body.grants.customize ? 500 : 0);
    }
    const updates = out.batches.flat().flatMap((op) => (op.op === 'update' ? [op.id] : []));
    // Ten of the roles and that of the template, and the label field of every type.
    expect(updates).toHaveLength(511);
    expect(new Set(updates).size).toBe(511);
    expect(Math.max(...out.batches.map(bytes))).toBeLessThanOrEqual(1_000_000);
  });

  it('large: 200 fields with 200 long options each stay under the size of a batch', () => {
    const long = (n: number, f: number) => `${f} ${n} ${'漢'.repeat(190)}`;
    const fields = range(200).map((f) =>
      wish(`f${f}`, `Choice ${f}`, {
        type: 'choice',
        options: opts(...range(200).map((n) => long(n, f))),
      }),
    );
    const w = wishes({ language: 'ja', fields });
    const live = liveOf(SMALL, EMPTY);
    const { batches, problems } = setupOps(
      proposeSetup(w, live, hintsOf(SMALL), ids(NEW)),
      w,
      live,
    );
    expect(problems).toEqual([]);
    expect(batches.flat()).toHaveLength(200);
    expect(batches.length).toBeGreaterThan(40);
    expect(Math.max(...batches.map(bytes))).toBeLessThanOrEqual(1_000_000);
    // All of them make a document of 48 MB, which `applyOps` reads again for every batch.
    const after = applyBatches(SMALL, EMPTY, batches.slice(0, 2));
    expect(unsound(SMALL, EMPTY, after)).toEqual([]);
  });

  it('large: 500 types of one name whose choices have no room for each other', () => {
    const types = range(500).map((n) => ({ ...boat, key: `t${n}` }));
    const fields = types.map((t, n) =>
      wish('c', 'Grade', {
        owner: { newType: t.key },
        type: 'choice',
        options: opts(...range(101).map((i) => `${n} ${i}`)),
      }),
    );
    const { choices } = run({ types, fields });
    // One type, and a field for every list.
    expect(choices.filter((c) => c === 'create')).toHaveLength(501);
  });
});

describe('edge: a workspace that lost parts', () => {
  const removed = (...of: string[]): ConfigDoc =>
    doc(...of.map((x): DraftOp => ({ op: 'remove', id: x })));

  it('makes anew what the workspace removed from its template', () => {
    const { choices, now } = run(
      { fields: [wish('s', 'State', { type: 'choice', options: opts('Open', 'New') })] },
      { doc: removed(STATE) },
    );
    expect(choices).toEqual(['create']);
    expect(fieldsOf(now, THING).map((f) => f.key)).toEqual(['name', 'x_state']);
  });

  it('gives stages a field of their own when the one of the template is removed', () => {
    const { items } = run(
      {
        fields: ['a', 'b'].map((key) =>
          wish(key, 'Phase', { role: 'stage', options: opts('New', 'Done') }),
        ),
      },
      { doc: removed(STATE) },
    );
    expect(items.map((i) => i.mapTo ?? i.choice)).toEqual(['create', items[0]?.objectId]);
  });

  it('adds a won stage when the closing option was removed', () => {
    const live = liveOf(SMALL, EMPTY).find((o) => o.id === STATE);
    const body = { ...(live?.body as FieldBody), options: [{ id: 'open', label: { en: 'Open' } }] };
    const { now } = run(
      {
        fields: [
          wish('s', 'State', {
            role: 'stage',
            options: [{ key: 'w', label: 'Signed', order: 0, outcome: 'won' }],
          }),
        ],
      },
      { doc: doc({ op: 'update', id: STATE, body }) },
    );
    const state = fieldsOf(now, THING).find((f) => f.id === STATE);
    expect(state?.body.options?.map((o) => o.label.en)).toEqual(['Open', 'Signed']);
  });

  it('follows a field the workspace gave another name', () => {
    const live = liveOf(SMALL, EMPTY).find((o) => o.id === NAME);
    const body = { ...(live?.body as FieldBody), name: { en: 'Call sign' } };
    const { items } = run(
      { fields: [wish('c', 'call sign'), wish('n', 'Name', { type: 'email' })] },
      { doc: doc({ op: 'update', id: NAME, body }) },
    );
    // `name` is still its key, but the source uses the field already.
    expect(items.map((i) => i.mapTo ?? i.choice)).toEqual([NAME, 'create']);
  });
});

describe('edge: what the person does not see', () => {
  it('makes a type beside a hidden one of its name, with another key', () => {
    const before = doc(
      add(id(1), 'record_type', 'x_boat', {
        name: { en: 'Boat' },
        pluralName: { en: 'Boats' },
        storage: 'json',
      }),
      field(2, 'x_hull', 'Hull', { typeId: id(1) }),
    );
    const w = wishes({ types: [boat], fields: [wish('h', 'Hull', { owner: { newType: 't' } })] });
    const live = liveOf(SMALL, before);
    const seen = live.filter((o) => o.id !== id(1) && o.id !== id(2));
    const items = proposeSetup(w, seen, hintsOf(SMALL), ids(NEW));
    const out = setupOps(items, w, live);
    const after = applyBatches(SMALL, before, out.batches);
    expect(unsound(SMALL, before, after)).toEqual([]);
    const types = liveOf(SMALL, after).filter((o) => o.kind === 'record_type');
    expect(types.map((t) => t.key).sort()).toEqual(['thing', 'x_boat', 'x_boat_00000']);
    // Nothing in the items or the answer tells of the hidden type.
    expect(JSON.stringify([items, out.problems])).not.toContain(id(1));
    expect(JSON.stringify(items)).not.toContain('other_type_exists');
  });
});

describe('edge: items that were stored', () => {
  const part: Partial<Wishes> = {
    types: [{ ...boat, key: '__proto__' }],
    fields: [
      wish('constructor', '__proto__', {
        owner: { newType: '__proto__' },
        type: 'choice',
        options: ['__proto__', 'constructor', 'toString'].map((key, order) => ({
          key,
          label: key,
          order,
        })),
      }),
      wish('__proto__', 'constructor'),
    ],
    look: { appName: '__proto__' },
  };

  it('gives the same operations for items and wishes that went through JSON', () => {
    const { w, live, items, out, now } = run(part);
    const back = <T>(v: T): T => JSON.parse(JSON.stringify(v));
    expect(setupOps(back(items), back(w), back(live))).toEqual(out);
    const chosen = new Set(items.map((i) => i.key));
    expect(reviseSetup(back(items), back(w), live, hintsOf(SMALL), () => '', chosen)).toEqual(
      items,
    );
    const made = fieldsOf(now, items[0]?.objectId as string)[0];
    expect(made?.body.options?.map((o) => o.label.en)).toEqual([
      '__proto__',
      'constructor',
      'toString',
    ]);
  });

  it('leads to the same objects when the items stand in another order', () => {
    const { w, live, items, out } = run(part);
    const other = setupOps([...items].reverse(), w, live);
    expect(other.problems).toEqual([]);
    const added = (batches: DraftOp[][]) =>
      batches.flat().flatMap((op) => (op.op === 'add' ? [op.object.id] : []));
    expect(added(other.batches).sort()).toEqual(added(out.batches).sort());
    const after = applyBatches(SMALL, EMPTY, other.batches);
    expect(unsound(SMALL, EMPTY, after)).toEqual([]);
  });

  it('refuses one id for two things instead of making one of them', () => {
    const w = wishes({ fields: [wish('a', 'One'), wish('b', 'Two')] });
    const live = liveOf(SMALL, EMPTY);
    const items = proposeSetup(w, live, hintsOf(SMALL), () => id(9));
    const { batches, problems } = setupOps(items, w, live);
    expect(problems.map((p) => p.code)).toEqual(['id_taken']);
    expect(batches.flat()).toHaveLength(1);
  });

  it('finds what was made when the language of the workspace changed since', () => {
    const w = wishes({ language: 'sv', types: [boat], fields: [wish('f', 'Färg')] });
    const live = liveOf(SMALL, EMPTY);
    const items = proposeSetup(w, live, hintsOf(SMALL), ids(NEW));
    const now = liveOf(SMALL, applyBatches(SMALL, EMPTY, setupOps(items, w, live).batches));
    for (const language of ['en', 'ja', '__proto__']) {
      const again = proposeSetup({ ...w, language }, now, hintsOf(SMALL), ids(2 * NEW));
      expect(again.map((i) => i.choice)).toEqual(['map', 'map']);
      expect(setupOps(items, { ...w, language }, now).batches).toEqual([]);
    }
  });

  it('gives a colleague who made the same in the meantime no second one after a revision', () => {
    const w = wishes({ types: [boat], fields: [wish('f', 'Colour'), wish('g', 'Size')] });
    const items = proposeSetup(w, liveOf(SMALL, EMPTY), hintsOf(SMALL), ids(NEW));
    const now = liveOf(SMALL, doc(field(1, 'x_colour', 'colour')));
    const revised = reviseSetup(items, w, now, hintsOf(SMALL), ids(2 * NEW), new Set());
    expect(revised.map((i) => i.mapTo ?? i.choice)).toEqual(['create', id(1), 'create']);
    const { batches, problems } = setupOps(revised, w, now);
    expect(problems).toEqual([]);
    const keys = batches.flat().flatMap((op) => (op.op === 'add' ? [op.object.key] : []));
    expect(keys).toEqual(['x_boat', 'x_size']);
  });
});

describe('edge: texts and numbers', () => {
  it('meets names over Unicode forms, and keeps apart what only looks alike', () => {
    const before = doc(
      field(1, 'x_istanbul', 'İstanbul'),
      field(2, 'x_sms', 'ＳＭＳ', { order: 51 }),
      field(3, 'x_cafe', 'Cafe\u0301'.normalize('NFC'), { order: 52 }),
      field(4, 'x_field', 'Ελλάς', { order: 53 }),
      field(5, 'x_field_2', 'かが', { order: 54 }),
    );
    const names = ['istanbul', 'sms', 'Cafe\u0301', 'ΕΛΛΆΣ', 'か\u304b\u3099', 'Сafe', 'かか'];
    const { items } = run({ fields: names.map((n, i) => wish(`f${i}`, n)) }, { doc: before });
    expect(items.map((i) => i.mapTo ?? i.choice)).toEqual([
      id(1),
      id(2),
      id(3),
      id(4),
      id(5),
      // A Cyrillic letter that looks like a C, and two letters without the voice mark.
      'create',
      'create',
    ]);
  });

  it('takes two labels that are equal once they are cut to 200 characters', () => {
    const same = 'y'.repeat(200);
    const { choices, now } = run({
      fields: [wish('a', `${same}1`), wish('b', `${same}2`)],
      options: [{ key: 'o', typeId: THING, fieldId: STATE, options: opts(`${same}1`, `${same}2`) }],
    });
    expect(choices).toEqual(['create', 'create', 'create']);
    const state = fieldsOf(now, THING).find((f) => f.id === STATE);
    expect(state?.body.options).toHaveLength(3);
  });

  it('puts new fields after one with the highest order there is', () => {
    const before = doc(field(1, 'x_far', 'Far', { order: Number.MAX_VALUE }));
    const { now } = run({ fields: [wish('a', 'One'), wish('b', 'One')] }, { doc: before });
    const orders = fieldsOf(now, THING).map((f) => f.body.order);
    expect(orders.every(Number.isFinite)).toBe(true);
    expect(orders.filter((o) => o === Number.MAX_VALUE)).toHaveLength(3);
  });

  it('uses a field with more than 200 options, and adds none to it', () => {
    const options = range(250).map((n) => ({ id: `o${n}`, label: { en: `Item ${n}` } }));
    const before = doc(field(1, 'x_item', 'Item', { type: 'choice', options }));
    const choice = (key: string, ...labels: string[]) =>
      wish(key, 'Item', { type: 'choice', options: opts(...labels) });
    const has = run({ fields: [choice('a', 'Item 7', 'item 249')] }, { doc: before });
    expect(has.items[0]).toMatchObject({ mapTo: id(1), optionIds: { k1: 'o7', k2: 'o249' } });
    const lacks = run({ fields: [choice('a', 'Item 7', 'More')] }, { doc: before });
    expect(lacks.items[0]).toMatchObject({ choice: 'create', notes: ['too_many_options'] });
  });
});

describe('edge: roles', () => {
  it('leaves a role that already says something about the type as it is', () => {
    const w = wishes({ types: [boat] });
    const live = liveOf(SMALL, EMPTY);
    const items = proposeSetup(w, live, hintsOf(SMALL), ids(NEW));
    const { batches } = setupOps(items, w, live);
    const made = applyBatches(SMALL, EMPTY, batches);
    // Between two runs of one set-up someone narrowed the rule of the new type.
    const admin = liveOf(SMALL, made).find((o) => o.id === ADMIN)?.body as RoleBody;
    const rules = { ...admin.rules, [items[0]?.objectId as string]: { read: { allow: true } } };
    const narrowed = applyBatches(SMALL, made, [
      [{ op: 'update', id: ADMIN, body: { ...admin, rules } }],
    ]);
    expect(setupOps(items, w, liveOf(SMALL, narrowed)).batches).toEqual([]);
  });

  it('gives no rule for a new type to the roles of the CRM template without the grant', () => {
    const { live, now, items } = run({ types: [boat] }, { layer: CRM });
    const made = items[0]?.objectId as string;
    const roles = now.filter((o) => o.kind === 'role');
    expect(roles.filter((r) => Object.hasOwn(r.body.rules, made)).map((r) => r.key)).toEqual([
      'admin',
    ]);
    for (const role of roles.filter((r) => r.key !== 'admin')) {
      expect(role).toEqual(live.find((o) => o.id === role.id));
    }
  });
});
