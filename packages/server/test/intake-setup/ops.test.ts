// The draft operations of a confirmed set-up (Q40.512 to Q40.514): what they are, that the builder
// takes them, that a call after a cut gives the rest, and what they need. No database.
import type {
  ConfigDoc,
  DraftOp,
  FieldBody,
  FieldOption,
  LiveObject,
  RecordTypeBody,
  RoleBody,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { proposeSetup, reviseSetup } from '../../src/intake-setup/match.ts';
import { setupOps } from '../../src/intake-setup/ops.ts';
import type {
  SetupItem,
  SetupOps,
  TemplateHints,
  Wishes,
  WishField,
  WishOption,
  WishType,
} from '../../src/intake-setup/types.ts';
import {
  applyBatches,
  EMPTY,
  ids,
  type Layer,
  liveOf,
  SMALL,
  SMALL_IDS,
  unsound,
  wishes,
} from './support.ts';

const { thing: THING, state: STATE, admin: ADMIN, editor: EDITOR, plain: PLAIN } = SMALL_IDS;
const NONE: TemplateHints = { types: {} };
const HINTS: TemplateHints = {
  types: { thing: { stage: { field: 'state', won: 'closed', lost: 'open' } } },
};
/** Ids of what is in the workspace before; those of a set-up start at 1. */
const id = (n: number): string => ids(0xb000 + n)();
const ALLOW = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};

// ---------- wishes ----------

const type = (key: string, label: string, pluralLabel = `${label}s`): WishType => ({
  key,
  label,
  pluralLabel,
});
const field = (label: string, more: Partial<WishField> = {}): WishField => ({
  key: label.toLowerCase(),
  owner: { typeId: THING },
  label,
  type: 'text',
  ...more,
});
const opts = (...labels: string[]): WishOption[] =>
  labels.map((label, order) => ({ key: label.toLowerCase(), label, order }));
const choice = (label: string, options: string[], more: Partial<WishField> = {}): WishField =>
  field(label, { type: 'choice', options: opts(...options), ...more });
const forState = (key: string, ...labels: string[]): Wishes['options'][number] => ({
  key,
  typeId: THING,
  fieldId: STATE,
  options: opts(...labels),
});
const many = (n: number, prefix: string): string[] =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`);

// ---------- a workspace ----------

const add = (of: string, kind: LiveObject['kind'], key: string, body: unknown): DraftOp =>
  ({ op: 'add', object: { id: of, kind, key, body } }) as DraftOp;
const ownType = (of: string, key: string, name: string): DraftOp =>
  add(of, 'record_type', key, {
    name: { en: name },
    pluralName: { en: `${name}s` },
    storage: 'json',
  });
const ownField = (of: string, key: string, body: Partial<FieldBody>): DraftOp =>
  add(of, 'field', key, { typeId: THING, type: 'text', name: { en: key }, order: 30, ...body });
const existing = (...labels: string[]): FieldOption[] =>
  labels.map((label) => ({ id: label.toLowerCase(), label: { en: label } }));
const doc = (...ops: DraftOp[]): ConfigDoc => applyBatches(SMALL, EMPTY, [ops]);

const find = (live: readonly LiveObject[], of: string): LiveObject =>
  live.find((o) => o.id === of) ?? expect.fail(`no object ${of}`);
const fieldOf = (live: readonly LiveObject[], of: string): FieldBody => {
  const o = find(live, of);
  return o.kind === 'field' ? o.body : expect.fail(`${of} is no field`);
};
const roleOf = (live: readonly LiveObject[], of: string): RoleBody => {
  const o = find(live, of);
  return o.kind === 'role' ? o.body : expect.fail(`${of} is no role`);
};
const labels = (body: FieldBody): (string | undefined)[] =>
  (body.options ?? []).map((o) => o.label.en);

// ---------- a run ----------

type Change = (items: SetupItem[]) => SetupItem[];
/** The items a person changed, by their place. */
const set =
  (...changes: [place: number, more: Partial<SetupItem>][]): Change =>
  (items) =>
    items.map((item, i) => ({ ...item, ...changes.find(([place]) => place === i)?.[1] }));

interface Options {
  doc?: ConfigDoc;
  layer?: Layer;
  hints?: TemplateHints;
  /** What the person sees; all by default. */
  sees?: (o: LiveObject) => boolean;
  /** What the person changes, before the items are matched again. */
  change?: Change;
  /** The items as they are given to `setupOps`, when they are not matched again. */
  raw?: Change;
}

const flat = (out: Pick<SetupOps, 'batches'>): DraftOp[] => out.batches.flat();

/** The document after the operations, however many there are. */
function publish(layer: Layer, before: ConfigDoc, ops: DraftOp[]): ConfigDoc {
  const batches: DraftOp[][] = [];
  for (let i = 0; i < ops.length; i += 200) batches.push(ops.slice(i, i + 200));
  const after = applyBatches(layer, before, batches, { objects: 20_000 });
  expect(unsound(layer, before, after)).toEqual([]);
  return after;
}

/**
 * Proposes, lets the person change items, publishes the operations, and shows that a second run on
 * the result gives none. With a choice of a person the second run keeps it (`reviseSetup`).
 */
function run(part: Partial<Wishes>, o: Options = {}) {
  const { layer = SMALL, doc: before = EMPTY, hints = NONE, sees = () => true } = o;
  const w = wishes(part);
  const live = liveOf(layer, before);
  const newId = ids();
  const proposed = proposeSetup(w, live.filter(sees), hints, newId);
  let items = proposed;
  let chosen = new Set<string>();
  if (o.change) {
    items = o.change(proposed);
    chosen = new Set(items.filter((item, i) => !same(item, proposed[i])).map((i) => i.key));
    items = reviseSetup(items, w, live.filter(sees), hints, newId, chosen);
  }
  if (o.raw) {
    items = o.raw(items);
    chosen = new Set(items.map((i) => i.key));
  }
  const out = setupOps(items, w, live);
  const result = applyBatches(layer, before, out.batches);
  expect(unsound(layer, before, result)).toEqual([]);
  const now = liveOf(layer, result);
  const visible = now.filter((x) => sees(x));
  const again =
    chosen.size > 0
      ? reviseSetup(items, w, visible, hints, newId, chosen)
      : proposeSetup(w, visible, hints, newId);
  expect(setupOps(again, w, now)).toMatchObject({ batches: [], grants: [], features: [] });
  return { w, live, items, out, ops: flat(out), result, now };
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The operations and problems of items the person changed, not matched again. */
function given(part: Partial<Wishes>, raw: Change, o: Options = {}) {
  const w = wishes(part);
  const live = liveOf(SMALL, o.doc ?? EMPTY);
  const items = raw(proposeSetup(w, live, o.hints ?? NONE, ids()));
  const out = setupOps(items, w, live);
  return { w, live, items, out, ops: flat(out), codes: out.problems.map((p) => p.code) };
}

const kinds = (ops: DraftOp[], live: readonly LiveObject[] = []): string[] => {
  const kind = new Map(live.map((o) => [o.id, o.kind]));
  for (const op of ops) if (op.op === 'add') kind.set(op.object.id, op.object.kind);
  return ops.map((op) => `${op.op} ${op.op === 'add' ? op.object.kind : kind.get(op.id)}`);
};

describe('ops: types and fields', () => {
  it('ops: a new type has the names of the wish in English and in the language', () => {
    const { ops } = run({ language: 'sv', types: [type('b', 'Båt', 'Båtar')] });
    expect(ops).toEqual([
      add(ids()(), 'record_type', 'x_bat', {
        name: { en: 'Båt', sv: 'Båt' },
        pluralName: { en: 'Båtar', sv: 'Båtar' },
        storage: 'json',
      }),
      {
        op: 'update',
        id: ADMIN,
        body: { name: { en: 'Admin' }, grants: { customize: true }, rules: { [ids()()]: ALLOW } },
      },
    ]);
  });

  it('ops: a type label the person changed is its plural too, and gives the key', () => {
    const { ops } = run(
      { types: [type('b', 'Boat')] },
      { raw: set([0, { label: ' Ship\u0000 ' }]) },
    );
    expect(ops[0]).toMatchObject({
      object: { key: 'x_ship', body: { name: { en: 'Ship' }, pluralName: { en: 'Ship' } } },
    });
    // Only the signs around it differ: the wish's own label, so its own plural.
    const same = run({ types: [type('b', 'Boat')] }, { raw: set([0, { label: 'Boat ' }]) });
    expect(same.ops[0]).toMatchObject({ object: { body: { pluralName: { en: 'Boats' } } } });
  });

  it('ops: fields stand after the last one, never required or unique', () => {
    const before = doc(ownField(id(1), 'x_old', { order: 70, type: 'number' }));
    const { ops } = run(
      { fields: [field('Size', { type: 'number' }), field('Note', { type: 'longText' })] },
      { doc: before },
    );
    expect(ops).toEqual([
      add(ids()(), 'field', 'x_size', {
        typeId: THING,
        type: 'number',
        name: { en: 'Size' },
        order: 80,
      }),
      add(ids(2)(), 'field', 'x_note', {
        typeId: THING,
        type: 'longText',
        name: { en: 'Note' },
        order: 90,
      }),
    ]);
  });

  it('ops: the last field is the one with the highest order, not the newest one', () => {
    const before = doc(
      ownField(id(1), 'x_far', { order: 90, type: 'number' }),
      ownField(id(2), 'x_near', { order: 40, type: 'number' }),
    );
    const { ops } = run({ fields: [field('Size', { type: 'number' })] }, { doc: before });
    expect(ops[0]).toMatchObject({ object: { body: { order: 100 } } });
  });

  it('ops: the name and the key come from the label of the item, cleaned again', () => {
    const { ops } = run(
      { fields: [field('Ref', { type: 'number' })] },
      { raw: set([0, { label: '\u202e Order\u0007 no ' }]) },
    );
    expect(ops[0]).toMatchObject({
      object: { key: 'x_order_no', body: { name: { en: 'Order no' } } },
    });
    const empty = run(
      { fields: [field('Ref', { type: 'number' })] },
      { raw: set([0, { label: '\u0000' }]) },
    );
    expect(empty.ops[0]).toMatchObject({ object: { key: 'x_ref', body: { name: { en: 'Ref' } } } });
  });

  it('ops: a reference names a published type, a new one, and one behind a mapped item', () => {
    const w = {
      types: [type('b', 'Boat'), type('c', 'Crate')],
      fields: [
        field('To thing', { type: 'reference', target: { typeId: THING } }),
        field('To boat', { type: 'reference', target: { newType: 'b' } }),
        field('To crates', { type: 'multiReference', target: { newType: 'c' } }),
      ],
    };
    const { ops, items } = run(w, { raw: set([1, { choice: 'map', mapTo: THING }]) });
    const targets = ops.flatMap((op) =>
      op.op === 'add' && op.object.kind === 'field'
        ? [(op.object.body as FieldBody).targetTypeId]
        : [],
    );
    expect(targets).toEqual([THING, items[0]?.objectId, THING]);
  });

  it('ops: a type switched to `map` takes the new fields, and no role changes', () => {
    const { ops, now, items } = run(
      {
        types: [type('b', 'Boat')],
        fields: [field('Hull', { owner: { newType: 'b' }, type: 'number' })],
      },
      { raw: set([0, { choice: 'map', mapTo: THING }]) },
    );
    expect(kinds(ops, now)).toEqual(['add field']);
    expect(fieldOf(now, items[1]?.objectId as string)).toMatchObject({ typeId: THING, order: 30 });
  });

  it('ops: a type may be mapped to one that a later item creates', () => {
    const { ops, items, out } = run(
      {
        types: [type('a', 'Boat'), type('b', 'Ship')],
        fields: [field('Hull', { owner: { newType: 'a' } })],
      },
      { raw: (all) => set([0, { choice: 'map', mapTo: all[1]?.objectId }])(all) },
    );
    expect(out.problems).toEqual([]);
    expect(kinds(ops, SMALL.doc.objects as LiveObject[])).toEqual([
      'add record_type',
      'update role',
      'add field',
      'update record_type',
    ]);
    expect(ops[2]).toMatchObject({ object: { body: { typeId: items[1]?.objectId } } });
  });

  it('ops: a reference that became text because its target is hidden stays text', () => {
    const HIDDEN = id(1);
    const before = doc(ownType(HIDDEN, 'x_secret', 'Secret'));
    const { ops, out } = run(
      { fields: [field('Link', { type: 'reference', target: { typeId: HIDDEN } })] },
      { doc: before, sees: (o) => o.id !== HIDDEN },
    );
    expect(out.problems).toEqual([]);
    expect(ops[0]).toMatchObject({ object: { body: { type: 'text' } } });
    expect(JSON.stringify(out)).not.toContain(HIDDEN);
  });

  it('ops: a field with the key of a pipeline, and a type and a field without a Latin letter', () => {
    const { ops } = run({
      types: [type('b', 'ボート', 'ボート')],
      fields: [
        field('名前', { owner: { newType: 'b' } }),
        choice('Säljflöde', ['A', 'B'], { role: 'pipeline' }),
      ],
    });
    const keys = ops.flatMap((op) => (op.op === 'add' ? [op.object.key] : []));
    expect(keys).toEqual(['x_type', 'x_field', 'x_pipeline']);
  });
});

describe('ops: options', () => {
  it('ops: options are added last, with the published body as it was', () => {
    const before = doc({
      op: 'update',
      id: STATE,
      body: { ...fieldOf(liveOf(SMALL, EMPTY), STATE), required: true, order: 25 },
    });
    const { ops, items } = run({ options: [forState('s', 'Open', 'Waiting')] }, { doc: before });
    expect(ops).toEqual([
      {
        op: 'update',
        id: STATE,
        body: {
          typeId: THING,
          type: 'choice',
          name: { en: 'State' },
          order: 25,
          required: true,
          options: [
            ...existing('Open', 'Closed'),
            { id: items[0]?.optionIds?.waiting, label: { en: 'Waiting' } },
          ],
        },
      },
    ]);
  });

  it('ops: `first` of one item puts all added options before the others', () => {
    const { now } = run(
      { options: [forState('s', 'Waiting'), forState('t', 'New', 'Paused')] },
      { raw: set([1, { order: 'first' }]) },
    );
    expect(labels(fieldOf(now, STATE))).toEqual(['Waiting', 'New', 'Paused', 'Open', 'Closed']);
    // Also when the item that says so has nothing to add itself.
    const other = run(
      { options: [forState('s', 'Waiting'), forState('t', 'Open')] },
      { raw: set([1, { order: 'first' }]) },
    );
    expect(labels(fieldOf(other.now, STATE))).toEqual(['Waiting', 'Open', 'Closed']);
  });

  it('ops: an item with `map` and without `order` adds nothing', () => {
    const { ops, out } = run(
      { options: [forState('s', 'Open', 'Waiting')], fields: [choice('State', ['Open', 'New'])] },
      {
        change: (items) =>
          items.map(({ order: _order, ...item }) => ({
            ...item,
            choice: 'map' as const,
            mapTo: STATE,
          })),
      },
    );
    expect(ops).toEqual([]);
    expect(out).toEqual({ batches: [], grants: [], features: [], problems: [] });
  });

  it('ops: two pipelines on a new type give one field with the stages of both', () => {
    const on = { owner: { newType: 'd' }, role: 'stage' } as const;
    const { ops, now, items } = run({
      types: [type('d', 'Case')],
      fields: [
        choice('Stage A', ['New', 'Won'], { ...on, key: 'a' }),
        choice('Stage B', ['Won', 'Review'], { ...on, key: 'b' }),
      ],
    });
    expect(kinds(ops, now)).toEqual(['add record_type', 'update role', 'add field']);
    expect(labels(fieldOf(now, items[1]?.objectId as string))).toEqual(['New', 'Won', 'Review']);
    expect(items[2]).toMatchObject({ choice: 'map', order: 'last' });
  });

  it('ops: a field can be made by an item that stands after one mapped to it', () => {
    const part = {
      types: [type('d', 'Case')],
      fields: [
        choice('Stage A', ['New'], { key: 'a', owner: { newType: 'd' }, role: 'stage' }),
        choice('Stage B', ['Review'], { key: 'b', owner: { newType: 'd' }, role: 'stage' }),
      ],
    };
    const { now, items } = run(part, {
      change: ([t, a, b]) => [
        t as SetupItem,
        { ...(a as SetupItem), choice: 'map', mapTo: b?.objectId, order: 'last' },
        { ...(b as SetupItem), choice: 'create', order: undefined },
      ],
    });
    const made = items.find((i) => i.kind === 'field' && i.choice === 'create');
    expect(made?.key).toBe('field:new:d:b');
    expect(labels(fieldOf(now, made?.objectId as string))).toEqual(['Review', 'New']);
  });

  it('ops: stages go to the closing options of a template without needing room', () => {
    const stages: WishOption[] = [
      { key: 'x', label: 'Signed', order: 0, outcome: 'won' },
      { key: 'y', label: 'Talks', order: 1, outcome: 'open' },
    ];
    const { now, items, out } = run(
      { fields: [field('Stage', { type: 'choice', role: 'stage', options: stages })] },
      { hints: HINTS },
    );
    expect(out.problems).toEqual([]);
    expect(items[0]?.optionIds?.x).toBe('closed');
    expect(labels(fieldOf(now, STATE))).toEqual(['Open', 'Closed', 'Talks']);
  });

  it('ops: `stale` when the person chose another field, gone after `reviseSetup`', () => {
    const OTHER = id(1);
    const before = doc(
      ownField(OTHER, 'x_phase', {
        type: 'choice',
        name: { en: 'Phase' },
        options: existing('One'),
      }),
    );
    const part = { fields: [choice('State', ['Open', 'Waiting'])] };
    const change = set([0, { mapTo: OTHER, order: 'last' }]);
    const raw = given(part, change, { doc: before });
    expect(raw.out).toEqual({
      batches: [],
      grants: [],
      features: [],
      problems: [{ key: raw.items[0]?.key, code: 'stale' }],
    });
    const { out, now } = run(part, { doc: before, change });
    expect(out.problems).toEqual([]);
    expect(labels(fieldOf(now, OTHER))).toEqual(['One', 'Open', 'Waiting']);
    expect(labels(fieldOf(now, STATE))).toEqual(['Open', 'Closed']);
  });

  it('ops: `stale` when a colleague published the label, gone after `reviseSetup`', () => {
    const part = { options: [forState('s', 'Waiting', 'Paused')] };
    const w = wishes(part);
    const items = proposeSetup(w, liveOf(SMALL, EMPTY), NONE, ids());
    const state = fieldOf(liveOf(SMALL, EMPTY), STATE);
    const before = doc({
      op: 'update',
      id: STATE,
      body: { ...state, options: [...(state.options ?? []), ...existing('WAITING')] },
    });
    const out = setupOps(items, w, liveOf(SMALL, before));
    expect(out).toMatchObject({ batches: [], problems: [{ key: 'options:s', code: 'stale' }] });
    const { now, out: repaired } = run(part, {
      doc: before,
      raw: () => reviseSetup(items, w, liveOf(SMALL, before), NONE, ids(50), new Set()),
    });
    expect(repaired.problems).toEqual([]);
    expect(labels(fieldOf(now, STATE))).toEqual(['Open', 'Closed', 'WAITING', 'Paused']);
  });
});

describe('ops: items and batches', () => {
  it('ops: gives the same for the same input, and changes nothing it was handed', () => {
    const freeze = <T>(x: T): T => {
      if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
        Object.freeze(x);
        for (const v of Object.values(x)) freeze(v);
      }
      return x;
    };
    const { w, live, items, out } = run({
      types: [type('b', 'Boat')],
      fields: [field('Hull', { owner: { newType: 'b' } }), choice('State', ['Open', 'New'])],
      look: { appName: 'Harbour' },
    });
    expect(setupOps(freeze(items), freeze(w), freeze(live))).toEqual(out);
  });

  it('ops: in the order types, roles, fields, label, options, look', () => {
    const { ops, now } = run({
      types: [type('b', 'Boat'), type('c', 'Crate')],
      fields: [
        choice('State', ['Open', 'New']),
        field('Hull', { owner: { newType: 'b' } }),
        field('Weight', { owner: { newType: 'c' }, type: 'number' }),
      ],
      look: { appName: 'Harbour' },
    });
    expect(kinds(ops, now)).toEqual([
      'add record_type',
      'add record_type',
      'update role',
      'add field',
      'add field',
      'update record_type',
      'update field',
      'add theme',
    ]);
  });

  it('ops: at most 200 in a batch, and none is empty', () => {
    const fields = many(401, 'F').map((label) => field(label, { type: 'number' }));
    expect(run({ fields }).out.batches.map((b) => b.length)).toEqual([200, 200, 1]);
    expect(run({ fields: fields.slice(0, 200) }).out.batches.map((b) => b.length)).toEqual([200]);
  });

  it('ops: at most 1,000,000 bytes in a batch', () => {
    // Three bytes a character, in two languages.
    const long = (n: number) => many(n, 'オ'.repeat(150));
    const { out } = run({
      language: 'ja',
      fields: many(12, 'F').map((label) => choice(label, long(200))),
    });
    const sizes = out.batches.map((b) => new TextEncoder().encode(JSON.stringify(b)).length);
    expect(sizes.length).toBeGreaterThan(1);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(1_000_000);
    // As full as they can be: the next operation did not fit.
    for (const [i, size] of sizes.slice(1).entries()) {
      const next = new TextEncoder().encode(JSON.stringify(out.batches[i + 1]?.[0])).length;
      expect(size).toBeGreaterThan(0);
      expect((sizes[i] as number) + next + 1).toBeGreaterThan(1_000_000);
    }
  });

  it('ops: an item that is in the list twice counts once, the first', () => {
    const { ops, out } = run(
      { fields: [field('Size', { type: 'number' }), field('Mass', { type: 'number' })] },
      { raw: (items) => [...items, { ...(items[0] as SetupItem), label: 'Other' }] },
    );
    expect(out.problems).toEqual([]);
    expect(ops.map((op) => op.op === 'add' && op.object.key)).toEqual(['x_size', 'x_mass']);
  });

  it('ops: an object that is published already is not added again', () => {
    const first = run({ fields: [field('Size', { type: 'number' })] });
    const now = liveOf(SMALL, first.result);
    expect(first.items[0]?.choice).toBe('create');
    expect(setupOps(first.items, first.w, now)).toEqual({
      batches: [],
      grants: [],
      features: [],
      problems: [],
    });
  });
});

describe('roles', () => {
  const SECOND = id(1);
  const role = (rules: Record<string, unknown>, more: Partial<RoleBody> = {}): DraftOp =>
    add(SECOND, 'role', 'x_lead', {
      name: { en: 'Lead' },
      grants: { customize: true, manageMembers: true },
      rules,
      order: 5,
      ...more,
    });

  it('roles: only those with `customize` get the rule, and nothing else of them changes', () => {
    const before = doc(
      role({ [THING]: { read: { allow: true }, fields: { [SMALL_IDS.name]: 'hidden' } } }),
    );
    const { now, live, items } = run({ types: [type('b', 'Boat')] }, { doc: before });
    const boat = items[0]?.objectId as string;
    for (const who of [ADMIN, SECOND]) {
      const was = roleOf(live, who);
      expect(roleOf(now, who)).toEqual({ ...was, rules: { ...was.rules, [boat]: ALLOW } });
    }
    for (const who of [EDITOR, PLAIN]) expect(find(now, who)).toEqual(find(live, who));
  });

  it('roles: `customize: false` is no grant', () => {
    const before = doc(role({}, { grants: { customize: false } }));
    const { ops } = run({ types: [type('b', 'Boat')] }, { doc: before });
    expect(ops.flatMap((op) => (op.op === 'update' ? [op.id] : []))).toEqual([ADMIN]);
  });

  it('roles: a rule for the type that is there stays as it is', () => {
    const first = run({ types: [type('b', 'Boat')] });
    const boat = first.items[0]?.objectId as string;
    const narrow = { read: { allow: true }, delete: { allow: false } };
    const before = applyBatches(SMALL, EMPTY, [
      [first.ops[0] as DraftOp, role({ [boat]: narrow })],
    ]);
    const out = setupOps(first.items, first.w, liveOf(SMALL, before));
    expect(flat(out)).toEqual([first.ops[1]]);
    const now = liveOf(SMALL, applyBatches(SMALL, before, out.batches));
    expect(roleOf(now, SECOND).rules[boat]).toEqual(narrow);
  });

  it('roles: a published type of the set-up without rules still gets them', () => {
    const first = run({ types: [type('b', 'Boat')] });
    const before = applyBatches(SMALL, EMPTY, [[first.ops[0] as DraftOp]]);
    const out = setupOps(first.items, first.w, liveOf(SMALL, before));
    expect(flat(out)).toEqual([first.ops[1]]);
    expect(out.grants).toEqual(['customize', 'config.publish']);
  });

  it('roles: a set-up without a new type changes none', () => {
    const BOAT = id(2);
    const before = doc(ownType(BOAT, 'x_boat', 'Boat'));
    const { ops, now } = run(
      { types: [type('b', 'Boat')], fields: [field('Hull', { owner: { newType: 'b' } })] },
      { doc: before },
    );
    expect(kinds(ops, now)).toEqual(['add field', 'update record_type']);
  });
});

describe('cut', () => {
  const SECOND = id(1);
  const before = doc(
    add(SECOND, 'role', 'x_lead', { name: { en: 'Lead' }, grants: { customize: true }, rules: {} }),
  );
  const part: Partial<Wishes> = {
    language: 'sv',
    types: [type('b', 'Boat'), type('c', 'Crate')],
    fields: [
      field('Weight', { owner: { newType: 'b' }, type: 'number' }),
      field('Hull', { owner: { newType: 'b' } }),
      field('Mark', { owner: { newType: 'c' }, type: 'email' }),
      choice('Kind', ['A', 'B'], { owner: { newType: 'c' } }),
      ...many(250, 'Hull').map((key) => field('Hull', { key, type: 'number' })),
      choice('State', ['Open', 'Waiting']),
    ],
    options: [forState('s', 'New')],
    look: { appName: 'Harbour' },
  };
  const w = wishes(part);
  const items = proposeSetup(w, liveOf(SMALL, before), NONE, ids());
  const whole = setupOps(items, w, liveOf(SMALL, before));
  const all = flat(whole);
  const end = liveOf(SMALL, publish(SMALL, before, all));
  const name = kinds(all, end);
  /** Publishes the first `n` operations, then what a call with the same items gives. */
  const resume = (n: number) => {
    const cut = n === 0 ? before : publish(SMALL, before, all.slice(0, n));
    const out = setupOps(items, w, liveOf(SMALL, cut));
    expect(out.problems).toEqual([]);
    expect(flat(out)).toHaveLength(all.length - n);
    // Published in two versions: only `rev` tells.
    const plain = (live: LiveObject[]) => live.map(({ rev: _rev, ...o }) => o);
    const after = n === all.length ? cut : publish(SMALL, cut, flat(out));
    expect(plain(liveOf(SMALL, after))).toEqual(plain(end));
    return out;
  };

  it('cut: the whole set-up takes more than one batch', () => {
    expect(whole.batches.map((b) => b.length)).toEqual([200, 62]);
    expect(name.slice(0, 5)).toEqual([
      'add record_type',
      'add record_type',
      'update role',
      'update role',
      'add field',
    ]);
    expect(name.slice(-4)).toEqual([
      'update record_type',
      'update record_type',
      'update field',
      'add theme',
    ]);
  });

  it('cut: after the types without their roles, or with one of them', () => {
    for (const n of [1, 2, 3]) {
      const out = resume(n);
      expect(out.grants).toContain('customize');
    }
    expect(kinds(flat(resume(2)), end).slice(0, 2)).toEqual(['update role', 'update role']);
  });

  it('cut: after the roles, among the fields, and after the first batch', () => {
    for (const n of [4, 5, 7, 8, 100, 200]) {
      expect(resume(n).grants).toEqual(['config.edit.pages', 'config.edit.data', 'config.publish']);
    }
  });

  it('cut: before the label fields, and between them', () => {
    const labelled = name.indexOf('update record_type');
    expect(kinds(flat(resume(labelled)), end)).toEqual(name.slice(labelled));
    resume(labelled + 1);
  });

  it('cut: before the options, and before the look', () => {
    const options = name.indexOf('update field');
    expect(kinds(flat(resume(options)), end)).toEqual(['update field', 'add theme']);
    expect(resume(options + 1)).toMatchObject({
      grants: ['config.edit.pages', 'config.publish'],
      features: ['builder', 'builder.theme'],
    });
  });

  it('cut: a complete result gives nothing', () => {
    expect(resume(all.length)).toEqual({ batches: [], grants: [], features: [], problems: [] });
  });
});

describe('problems', () => {
  const only = (part: Partial<Wishes>, raw: Change, o: Options = {}) => given(part, raw, o).codes;
  const boat = {
    types: [type('b', 'Boat')],
    fields: [field('Hull', { owner: { newType: 'b' }, type: 'number' })],
  };
  const size = { fields: [field('Size', { type: 'number' })] };

  it('problems: each leaves out its item only, in the order of the items', () => {
    const { ops, out } = given(
      {
        types: [type('b', 'Boat'), type('c', 'Crate')],
        fields: [
          field('Hull', { owner: { newType: 'b' }, type: 'number' }),
          field('Size', { type: 'number' }),
          field('Boat', { type: 'reference', target: { newType: 'b' } }),
        ],
      },
      set([0, { choice: 'leave' }]),
    );
    expect(out.problems).toEqual([
      { key: 'field:new:b:hull', code: 'parent_left' },
      { key: `field:${THING}:boat`, code: 'target_left' },
    ]);
    expect(kinds(ops, SMALL.doc.objects as LiveObject[])).toEqual([
      'add record_type',
      'update role',
      'add field',
    ]);
  });

  it('problems: a target that is left out is text once the items are matched again', () => {
    const { out, ops } = run(
      {
        types: [type('b', 'Boat')],
        fields: [field('Link', { type: 'reference', target: { newType: 'b' } })],
      },
      { change: set([0, { choice: 'leave' }]) },
    );
    expect(out.problems).toEqual([]);
    expect(ops[0]).toMatchObject({ object: { body: { type: 'text' } } });
  });

  it('problems: an item that is left out gives neither an operation nor a problem', () => {
    const { out } = given(
      { ...boat, options: [forState('s', 'New')], look: { appName: 'A' } },
      (l) => l.map((item) => ({ ...item, choice: 'leave' })),
    );
    expect(out).toEqual({ batches: [], grants: [], features: [], problems: [] });
  });

  it('problems: `unknown_item` for a key no wish of that kind has', () => {
    expect(only(size, set([0, { key: 'field:x' }]))).toEqual(['unknown_item']);
    expect(only(size, set([0, { kind: 'type' }]))).toEqual(['unknown_item']);
    expect(only({ look: { appName: 'A' } }, set([0, { key: 'look2' }]))).toEqual(['unknown_item']);
    expect(only({ options: [forState('s', 'New')] }, set([0, { key: 'options:t' }]))).toEqual([
      'unknown_item',
    ]);
    const { items, live } = given({ look: { appName: 'A' } }, (l) => l);
    expect(setupOps(items, wishes(), live).problems).toEqual([
      { key: 'look', code: 'unknown_item' },
    ]);
  });

  it('problems: `unknown_type` for an owner that is not there', () => {
    const { items, live } = given(size, (l) => l);
    const gone = live.filter((o) => o.id !== THING);
    expect(setupOps(items, wishes(size), gone).problems[0]?.code).toBe('unknown_type');
    expect(only(boat, set([0, { choice: 'map', mapTo: id(9) }]))).toEqual([
      'unknown_type',
      'unknown_type',
    ]);
    const lost = { fields: [field('Hull', { owner: { newType: 'none' } })] };
    expect(only(lost, set([0, { choice: 'create' }]))).toEqual(['unknown_type']);
  });

  it('problems: `not_fitting` for a missing, unknown or unfit `mapTo`', () => {
    expect(only(boat, set([0, { choice: 'map' }]))).toEqual(['not_fitting', 'parent_left']);
    expect(only(size, set([0, { choice: 'map' }]))).toEqual(['not_fitting']);
    expect(only(size, set([0, { choice: 'map', mapTo: id(9) }]))).toEqual(['not_fitting']);
    expect(only(size, set([0, { choice: 'map', mapTo: SMALL_IDS.name }]))).toEqual(['not_fitting']);
    expect(only(size, set([0, { choice: 'map', mapTo: THING }]))).toEqual(['not_fitting']);
  });

  it('problems: an options item with a `mapTo` that is not its `objectId` is `not_fitting`', () => {
    const OTHER = id(1);
    const before = doc(ownField(OTHER, 'x_phase', { type: 'choice', options: existing('One') }));
    const part = { options: [forState('s', 'Open')] };
    for (const more of [
      { mapTo: OTHER },
      { mapTo: OTHER, order: 'last' as const },
      { mapTo: undefined },
    ]) {
      const { out } = given(part, set([0, { choice: 'map', ...more }]), { doc: before });
      expect(out).toMatchObject({ batches: [], problems: [{ code: 'not_fitting' }] });
    }
    expect(only(part, set([0, { objectId: OTHER, mapTo: OTHER }]), { doc: before })).toEqual([
      'not_fitting',
    ]);
  });

  it('problems: `too_many_options` when a field has no room for all', () => {
    const of = id(1);
    const full = doc(
      ownField(of, 'x_big', { type: 'choice', options: existing(...many(199, 'o')) }),
    );
    const w = { fields: [choice('Big', ['o1', 'New 1', 'New 2'])] };
    const code = only(w, set([0, { choice: 'map', mapTo: of, order: 'last' }]), { doc: full });
    expect(code).toEqual(['too_many_options']);
    // Matched again, the item has no id for what it lacks: the reason stays the same.
    const live = liveOf(SMALL, full);
    const items = proposeSetup(wishes(w), live, NONE, ids()).map((item) => ({
      ...item,
      choice: 'map' as const,
      mapTo: of,
      order: 'last' as const,
    }));
    const again = reviseSetup(
      items,
      wishes(w),
      live,
      NONE,
      ids(50),
      new Set(items.map((i) => i.key)),
    );
    expect(setupOps(again, wishes(w), live).problems.map((p) => p.code)).toEqual([
      'too_many_options',
    ]);
  });

  it('problems: `stale` for an option without `order`, without an id, or without a wish', () => {
    const part = { options: [forState('s', 'New')] };
    expect(only(part, set([0, { choice: 'map', mapTo: STATE, order: undefined }]))).toEqual([
      'stale',
    ]);
    expect(only(part, set([0, { optionIds: undefined }]))).toEqual(['stale']);
    expect(only(part, set([0, { optionIds: { new: id(5), gone: id(6) } }]))).toEqual(['stale']);
    expect(only(part, set([0, { optionIds: { new: 'not an id' } }]))).toEqual(['stale']);
    const two = { fields: [choice('Kind', ['A', 'B'])] };
    expect(only(two, set([0, { optionIds: { a: id(5), b: id(5) } }]))).toEqual(['stale']);
  });

  it('problems: `stale` for an option of another field, published or added here', () => {
    const two = { fields: [choice('Kind', ['A']), choice('Sort', ['B'])] };
    expect(only(two, set([1, { optionIds: { b: 'open' } }]))).toEqual(['stale']);
    expect(
      only(two, set([0, { optionIds: { a: id(5) } }], [1, { optionIds: { b: id(5) } }])),
    ).toEqual(['stale']);
  });

  it('problems: `stale` for one new id with two labels in the same field', () => {
    const part = { options: [forState('s', 'New'), forState('t', 'Old')] };
    const { ops, out } = given(
      part,
      set([0, { optionIds: { new: id(5) } }], [1, { optionIds: { old: id(5) } }]),
    );
    expect(out.problems).toEqual([{ key: 'options:t', code: 'stale' }]);
    // The first one's option is added; the second one's rows would have gone into it.
    expect(ops).toHaveLength(1);
    expect((ops[0] as { body: FieldBody }).body.options?.at(-1)).toEqual({
      id: id(5),
      label: { en: 'New' },
    });
  });

  it('problems: `id_taken` for an id that serves something else', () => {
    expect(only(boat, set([0, { objectId: STATE }]))).toEqual(['id_taken', 'parent_left']);
    expect(only(size, set([0, { objectId: THING }]))).toEqual(['id_taken']);
    expect(only(size, set([0, { objectId: STATE }]))).toEqual(['id_taken']);
    expect(only(size, set([0, { objectId: 'x' }]))).toEqual(['id_taken']);
    expect(only({ look: { appName: 'A' } }, set([0, { objectId: ADMIN }]))).toEqual(['id_taken']);
    const two = { fields: [field('Size', { type: 'number' }), field('Mass', { type: 'number' })] };
    expect(only(two, set([0, { objectId: id(3) }], [1, { objectId: id(3) }]))).toEqual([
      'id_taken',
    ]);
  });
});

describe('review 1: one update per object', () => {
  it('review 1: two new types and two roles give one update each, with both rules', () => {
    const SECOND = id(1);
    const before = doc(
      add(SECOND, 'role', 'x_lead', {
        name: { en: 'Lead' },
        grants: { customize: true },
        rules: {},
      }),
    );
    const { ops, now, items } = run(
      { types: [type('b', 'Boat'), type('c', 'Crate')] },
      { doc: before },
    );
    expect(kinds(ops, now)).toEqual([
      'add record_type',
      'add record_type',
      'update role',
      'update role',
    ]);
    const both = Object.fromEntries(items.map((i) => [i.objectId, ALLOW]));
    for (const who of [ADMIN, SECOND]) expect(roleOf(now, who).rules).toEqual(both);
  });

  it('review 1: options of two wishes give one update of their field', () => {
    const { ops, now } = run({
      fields: [choice('State', ['Open', 'Waiting'])],
      options: [forState('s', 'Waiting', 'Paused')],
    });
    expect(kinds(ops, now)).toEqual(['update field']);
    expect(labels(fieldOf(now, STATE))).toEqual(['Open', 'Closed', 'Waiting', 'Paused']);
  });
});

describe('review 2: the label field', () => {
  it('review 2: a new type gets the first line-sized field, in one update after its fields', () => {
    const on = { owner: { newType: 'b' } } as const;
    const { ops, now, items } = run({
      types: [type('b', 'Boat')],
      fields: [
        field('Weight', { ...on, type: 'number' }),
        field('Name', on),
        field('Home', { ...on, type: 'url' }),
      ],
    });
    expect(kinds(ops, now)).toEqual([
      'add record_type',
      'update role',
      'add field',
      'add field',
      'add field',
      'update record_type',
    ]);
    const boat = find(now, items[0]?.objectId as string);
    expect(boat.body).toEqual({
      name: { en: 'Boat' },
      pluralName: { en: 'Boats' },
      storage: 'json',
      labelFieldId: items[2]?.objectId,
    });
  });

  it('review 2: a published type of its own gets one too, unless it has one or none fits', () => {
    const [BOAT, NOTE] = [id(1), id(2)];
    const text = ownField(NOTE, 'x_note', { typeId: BOAT, name: { en: 'Note' } });
    const before = doc(ownType(BOAT, 'x_boat', 'Boat'), text);
    const mail = { fields: [field('Mail', { owner: { typeId: BOAT }, type: 'email' })] };
    const { ops, now } = run(mail, { doc: before });
    expect(kinds(ops, now)).toEqual(['add field', 'update record_type']);
    const labelled = applyBatches(SMALL, before, [
      [
        {
          op: 'update',
          id: BOAT,
          body: { ...(find(liveOf(SMALL, before), BOAT).body as object), labelFieldId: NOTE },
        } as DraftOp,
      ],
    ]);
    expect(kinds(run(mail, { doc: labelled }).ops, now)).toEqual(['add field']);
    const number = { fields: [field('Weight', { owner: { typeId: BOAT }, type: 'number' })] };
    expect(kinds(run(number, { doc: before }).ops, now)).toEqual(['add field']);
  });

  it('review 2: a type of the template without a label field gets none', () => {
    const objects = SMALL.doc.objects.map((o) => {
      if (o.id !== THING || !('body' in o)) return o;
      const { labelFieldId: _label, ...body } = o.body as RecordTypeBody;
      return { ...o, body };
    });
    const layer: Layer = { id: SMALL.id, doc: { ...SMALL.doc, objects } as ConfigDoc };
    const { ops, now } = run({ fields: [field('Hull')] }, { layer });
    expect(kinds(ops, now)).toEqual(['add field']);
  });
});

describe('review 3: the grants', () => {
  it('review 3: `customize` for a new type, and only then', () => {
    const { grants } = run({ types: [type('b', 'Boat')] }).out;
    expect(grants).toEqual(['customize', 'config.edit.data', 'config.publish']);
    const without = ['config.edit.data', 'config.publish'];
    expect(run({ fields: [field('Size', { type: 'number' })] }).out.grants).toEqual(without);
    expect(run({ options: [forState('s', 'New')] }).out.grants).toEqual(without);
  });

  it('review 3: also when no role has it, never `config.edit.roles`', () => {
    const layer: Layer = {
      id: SMALL.id,
      doc: { ...SMALL.doc, objects: SMALL.doc.objects.filter((o) => o.id !== ADMIN) },
    };
    const { ops, out } = run({ types: [type('b', 'Boat')] }, { layer });
    expect(ops).toHaveLength(1);
    expect(out.grants).toEqual(['customize', 'config.edit.data', 'config.publish']);
  });
});

describe('review 4: the look', () => {
  const LOGO = id(7);
  const look = { appName: 'Harbour', logoFileId: LOGO };

  it('review 4: without a theme one is added, with the feature and the grant it needs', () => {
    const { ops, out } = run({ look });
    expect(ops).toEqual([add(ids()(), 'theme', 'x_theme', look)]);
    expect(out.grants).toEqual(['config.edit.pages', 'config.publish']);
    expect(out.features).toEqual(['builder', 'builder.theme']);
  });

  it('review 4: a published theme is updated and keeps its other members', () => {
    const THEME = id(8);
    const colors = { primary: '#112233' };
    const before = doc(add(THEME, 'theme', 'x_theme', { appName: 'Old', shortName: 'O', colors }));
    const { ops } = run({ look }, { doc: before });
    expect(ops).toEqual([{ op: 'update', id: THEME, body: { ...look, shortName: 'O', colors } }]);
    // Published after the proposal: a workspace never gets a second theme.
    const items = given({ look }, (l) => l).items;
    expect(items[0]?.choice).toBe('create');
    expect(flat(setupOps(items, wishes({ look }), liveOf(SMALL, before)))).toEqual(ops);
  });

  it('review 4: equal values give nothing', () => {
    const before = doc(add(id(8), 'theme', 'x_theme', { ...look, shortName: 'O' }));
    expect(run({ look }, { doc: before }).out).toEqual({
      batches: [],
      grants: [],
      features: [],
      problems: [],
    });
  });

  it('review 4: a set-up without a look does not need the feature of the theme', () => {
    expect(run({ types: [type('b', 'Boat')] }).out.features).toEqual(['builder']);
    const both = run({ types: [type('b', 'Boat')], look }).out;
    expect(both.features).toEqual(['builder', 'builder.theme']);
    expect(both.grants).toEqual([
      'customize',
      'config.edit.pages',
      'config.edit.data',
      'config.publish',
    ]);
  });
});

describe('review 5: keys', () => {
  it('review 5: the key of a hidden field is avoided, and nothing says why', () => {
    const HIDDEN = id(1);
    const before = doc(ownField(HIDDEN, 'x_phone', { type: 'number', name: { en: 'Private' } }));
    const { ops, items, out } = run(
      { fields: [field('Phone', { type: 'phone' })] },
      { doc: before, sees: (o) => o.id !== HIDDEN },
    );
    expect(ops[0]).toMatchObject({ object: { key: 'x_phone_00001' } });
    expect(items[0]?.notes).toEqual([]);
    expect(out.problems).toEqual([]);
    expect(JSON.stringify([items, out])).not.toContain(HIDDEN);
  });

  it('review 5: equal labels in one call get different keys, per type', () => {
    const on = { owner: { newType: 'b' }, type: 'number' } as const;
    const { ops } = run({
      types: [type('b', 'Boat'), type('c', 'Boat!', 'Fleet')],
      fields: [
        field('Hull', on),
        field('Hull', { ...on, key: 'h2' }),
        field('Hull', { type: 'date' }),
      ],
    });
    const keys = ops.flatMap((op) => (op.op === 'add' ? [op.object.key] : []));
    expect(keys).toEqual(['x_boat', 'x_hull', 'x_hull_00004', 'x_hull']);
    // Two types of one name because the person wants both.
    const two = run(
      { types: [type('b', 'Boat'), type('c', 'Boat', 'Fleet')] },
      { raw: set([1, { choice: 'create', mapTo: undefined }]) },
    );
    expect(two.ops.flatMap((op) => (op.op === 'add' ? [op.object.key] : []))).toEqual([
      'x_boat',
      'x_boat_00002',
    ]);
  });
});

describe('review 6: how much fits', () => {
  const big: Partial<Wishes> = {
    types: [type('b', 'Boat')],
    fields: many(5000, 'Field ').map((label) =>
      field(label, { owner: { newType: 'b' }, type: 'number' }),
    ),
  };

  it('review 6: 5,000 fields without `room` are not judged', () => {
    const w = wishes(big);
    const live = liveOf(SMALL, EMPTY);
    const items = proposeSetup(w, live, NONE, ids());
    const out = setupOps(items, w, live);
    expect(out.problems).toEqual([]);
    expect(out.batches).toHaveLength(26);
    const after = applyBatches(SMALL, EMPTY, out.batches, { objects: 20_000 });
    expect(unsound(SMALL, EMPTY, after)).toEqual([]);
    const now = liveOf(SMALL, after);
    expect(now.filter((o) => o.kind === 'field')).toHaveLength(5002);
    expect(setupOps(items, w, now).batches).toEqual([]);

    const small = setupOps(items, w, live, 100);
    // The type and the role of the template take two.
    expect(small).toEqual({
      batches: [],
      grants: [],
      features: [],
      problems: [{ key: items[99]?.key, code: 'too_large' }],
    });
    expect(setupOps(items, w, live, 5002)).toEqual(out);
    expect(setupOps(items, w, live, 5001).problems).toEqual([
      { key: items[5000]?.key, code: 'too_large' },
    ]);
  });

  it('review 6: counts a changed template object once, and an own one or an override not', () => {
    const w = wishes({ options: [forState('s', 'New')] });
    const items = proposeSetup(w, liveOf(SMALL, EMPTY), NONE, ids());
    const codes = (live: LiveObject[], room: number) =>
      setupOps(items, w, live, room).problems.map((p) => p.code);
    expect(codes(liveOf(SMALL, EMPTY), 0)).toEqual(['too_large']);
    expect(codes(liveOf(SMALL, EMPTY), 1)).toEqual([]);
    const body = { ...fieldOf(liveOf(SMALL, EMPTY), STATE), order: 5 };
    expect(codes(liveOf(SMALL, doc({ op: 'update', id: STATE, body })), 0)).toEqual([]);
    const OWN = id(1);
    const before = doc(ownField(OWN, 'x_own', { type: 'choice', options: existing('One') }));
    const own = wishes({ options: [{ ...forState('s', 'New'), fieldId: OWN }] });
    const live = liveOf(SMALL, before);
    const out = setupOps(proposeSetup(own, live, NONE, ids()), own, live, 0);
    expect(out.problems).toEqual([]);
    expect(flat(out)).toHaveLength(1);
  });

  it('review 6: an operation too long for any batch is `too_large`', () => {
    const LONG = id(1);
    const rules = Object.fromEntries(many(9000, '').map((_, i) => [ids(0x10000 + i)(), ALLOW]));
    const live = [
      ...liveOf(SMALL, EMPTY),
      {
        id: LONG,
        kind: 'role' as const,
        key: 'x_long',
        rev: 1,
        body: { name: { en: 'Long' }, grants: { customize: true }, rules },
      } as LiveObject,
    ];
    const w = wishes({ types: [type('b', 'Boat')] });
    const out = setupOps(proposeSetup(w, live, NONE, ids()), w, live);
    expect(out).toMatchObject({ batches: [], problems: [{ key: 'type:b', code: 'too_large' }] });
  });
});
