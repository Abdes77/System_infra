// `form/formula.ts`: what a form works out in the browser before a save, against the record store's
// own functions (`applyDefaults`, `validateValues`, `computeStored`). The store's side is fed with
// what the form would send, never with the row the form built.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import {
  type FieldDef,
  type RecordRow,
  type RecordRuleDef,
  type RecordTypeDef,
  type SchemaView,
  type Values,
  type ValuesPatch,
  validateValues,
} from '@erp/records/model';
import { describe, expect, it, vi } from 'vitest';
import { plansOf } from '../../records/src/formula/server.ts';
import { dropLocked } from '../../records/src/store/access.ts';
import { applyDefaults, computeStored, dropComputed } from '../../records/src/store/computed.ts';
import { dropNumbered, withoutNumberedRequired } from '../../records/src/store/numbering.ts';
import type { TypePlans } from '../src';
import {
  createRow,
  defaultsFor,
  type FormBase,
  hiddenFields,
  liveValues,
  ruleIssues,
} from '../src/blocks/form/formula.ts';
import { createValues } from '../src/blocks/form/model.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const OTHER = id(2);
const USER = id(9);
const NOW = new Date('2026-03-04T10:30:00.000Z');
const base: FormBase = { now: NOW, userId: USER };

type Field = Partial<FieldDef> & { type: string; readonly?: true };
const formula = (text: string) => ({ formula: text });

interface World {
  schema: SchemaView;
  type: ResolvedRecordType;
  def: RecordTypeDef;
  plans: TypePlans;
  /** The field id of a key. */
  at(key: string): string;
  /** Values by field id, from values by key. */
  values<V>(byKey: Record<string, V>): Record<string, V>;
  /** Values by key, from values by field id. */
  keys<V>(byId: Record<string, V>): Record<string, V>;
  set(...keys: string[]): ReadonlySet<string>;
}

/** A record type of `fields` (by key, in order) and `rules`, its plans as `formulas.plans` sends them. */
function world(fields: Record<string, Field>, rules: Record<string, string> = {}): World {
  const ids = new Map(Object.keys(fields).map((key, i) => [key, id(100 + i)]));
  const at = (key: string) => {
    const found = ids.get(key);
    if (found === undefined) throw new Error(`no field ${key}`);
    return found;
  };
  const names = new Map([...ids].map(([key, fieldId]) => [fieldId, key]));
  const defs = Object.entries(fields).map(([key, { readonly: _, ...body }]) => ({
    id: at(key),
    key,
    ...body,
  })) as FieldDef[];
  const ruleDefs: RecordRuleDef[] = Object.entries(rules).map(([check, name], i) => ({
    id: id(500 + i),
    check,
    message: { en: name },
  }));
  const def: RecordTypeDef = {
    id: TYPE,
    key: 'invoice',
    storage: 'json',
    fields: defs,
    ...(ruleDefs.length > 0 ? { rules: ruleDefs } : {}),
  };
  const other: RecordTypeDef = {
    id: OTHER,
    key: 'company',
    storage: 'json',
    fields: [{ id: id(300), key: 'name', type: 'text' }],
  };
  const schema: SchemaView = { types: [def, other] };
  const planned = plansOf(schema).types.get(TYPE);
  if (planned === undefined) throw new Error('no plans');
  // Every formula of a test plans: a mistake in one would silently test nothing.
  const count = (member: 'computed' | 'defaultValue' | 'showWhen') =>
    defs.filter((f) => f[member] !== undefined).length;
  expect([planned.computed.size, planned.defaults.size, planned.showWhen.size]).toEqual([
    count('computed'),
    count('defaultValue'),
    count('showWhen'),
  ]);
  expect(planned.rules).toHaveLength(ruleDefs.length);
  const plans = JSON.parse(
    JSON.stringify({
      computed: Object.fromEntries(
        [...planned.computed].map(([k, c]) => [k, { plan: c.plan, mode: c.mode }]),
      ),
      defaults: Object.fromEntries(planned.defaults),
      showWhen: Object.fromEntries(planned.showWhen),
      rules: planned.rules.map((r, i) => ({
        id: r.id,
        plan: r.plan,
        message: ruleDefs[i]?.message,
      })),
    }),
  ) as TypePlans;
  const type = {
    ...def,
    name: { en: 'Invoice' },
    pluralName: { en: 'Invoices' },
    fields: defs.map(
      (f, order) =>
        ({
          ...f,
          typeId: TYPE,
          name: { en: f.key },
          order,
          readonly: fields[f.key]?.readonly === true,
        }) as unknown as ResolvedField,
    ),
    access: { read: { allow: true }, create: { allow: true }, update: { allow: true } },
  } as unknown as ResolvedRecordType;
  return {
    schema,
    type,
    def,
    plans,
    at,
    values: (byKey) => Object.fromEntries(Object.entries(byKey).map(([k, v]) => [at(k), v])),
    keys: (byId) =>
      Object.fromEntries(Object.entries(byId).map(([k, v]) => [names.get(k) ?? k, v])),
    set: (...keys) => new Set(keys.map(at)),
  };
}

const newRow = (values: Values): RecordRow => ({
  id: id(7),
  typeId: TYPE,
  ownerId: USER,
  createdAt: NOW.toISOString(),
  createdBy: USER,
  updatedAt: NOW.toISOString(),
  updatedBy: USER,
  version: 1,
  values,
});

const context = (w: World) => ({ schema: w.schema, now: () => NOW, actor: { userId: USER } });

/** What the form sends for a new record: the entries, `null` for a cleared default, shown defaults. */
function sends(w: World, draft: ValuesPatch, drawn: ReadonlySet<string>): ValuesPatch {
  const entered = createValues(draft);
  const cleared = Object.keys(draft).filter((k) => draft[k] === null && w.plans.defaults[k]);
  const shown = Object.entries(defaultsFor(w.plans, w.type, entered, base)).filter(
    ([k]) => drawn.has(k) && !cleared.includes(k),
  );
  return {
    ...entered,
    ...Object.fromEntries(shown),
    ...Object.fromEntries(cleared.map((k) => [k, null])),
  };
}

/** The store's own create up to the computed values (store/write.ts), without unit and number. */
function stores(w: World, sent: ValuesPatch) {
  const locked = new Set(w.type.fields.filter((f) => f.readonly).map((f) => f.id));
  const filled = applyDefaults(
    context(w),
    w.def,
    dropComputed(w.def, dropNumbered(w.def, dropLocked(sent, locked))),
    { id: id(7) },
  );
  const { values, issues } = validateValues(withoutNumberedRequired(w.def), filled, 'create');
  expect(issues).toEqual([]);
  return {
    values: values as Values,
    computed: computeStored(context(w), w.def, newRow(values as Values)),
  };
}

/** Failed rules by message and code, and the messages of the undecided ones. */
function rulesOf(w: World, row: RecordRow, open?: ReadonlySet<string>) {
  const name = (ruleId: string) => w.plans.rules.find((r) => r.id === ruleId)?.message.en;
  const { failed, undecided } = ruleIssues(w.plans, w.type, row, base, open);
  return { failed: failed.map((f) => [name(f.id), f.code]), undecided: undecided.map(name) };
}

/** Numbers from a seed (mulberry32), so that a failure can be repeated. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Dependent `save` fields before the ones they read, and defaults of every kind. */
const INVOICE: Record<string, Field> = {
  gross: { type: 'money', computed: formula('ROUND(net * 1.25, 2)') },
  caption: { type: 'text', computed: formula('title & " / " & discount & " / " & note & region') },
  net: { type: 'money', computed: formula('ROUND(price * charged, 2)') },
  charged: { type: 'number', computed: formula('quantity - discount') },
  each: { type: 'number', computed: formula('fee / quantity') },
  late: { type: 'boolean', computed: formula('day > DATE(2026, 3, 1)') },
  stamp: { type: 'text', computed: formula('nr & "!"') },
  stamp2: { type: 'text', computed: formula('stamp & title') },
  place: { type: 'boolean', computed: formula('ISBLANK(unit)') },
  title: { type: 'text' },
  quantity: { type: 'number' },
  price: { type: 'money' },
  discount: { type: 'number', defaultValue: formula('quantity / 4') },
  fee: { type: 'number', defaultValue: formula('discount * 10 + 1') },
  note: { type: 'text', defaultValue: formula('" by " & title & " "') },
  day: { type: 'date', defaultValue: formula('TODAY()') },
  region: { type: 'text', readonly: true, defaultValue: formula('"north " & quantity') },
  nr: { type: 'text', autoNumber: { prefix: 'I-' } },
  unit: { type: 'orgUnit', orgUnitDefault: 'creator' },
};
const DRAWN = ['title', 'quantity', 'price', 'discount', 'day', 'region', 'nr', 'unit'];

describe('QU05.1, KU5d: `save` fields equal what the store saves', () => {
  const w = world(INVOICE);
  const drawn = w.set(...DRAWN);

  const draftOf = (seed: number): ValuesPatch => {
    const next = random(seed);
    const maybe = <T,>(make: () => T): T | null | undefined => {
      const p = next();
      const value = make();
      return p < 0.65 ? value : p < 0.8 ? null : undefined;
    };
    const byKey = {
      title: maybe(() => `  Item ${Math.floor(next() * 90)} `),
      quantity: maybe(() => Math.floor(next() * 12)),
      price: maybe(() => ({
        amount: Math.floor(next() * 100_000),
        currency: next() < 0.5 ? 'EUR' : 'JPY',
      })),
      discount: maybe(() => Math.floor(next() * 300) / 100),
      day: maybe(() => `2026-0${1 + Math.floor(next() * 6)}-15`),
    };
    return w.values(
      Object.fromEntries(Object.entries(byKey).filter(([, v]) => v !== undefined)),
    ) as ValuesPatch;
  };

  it('20 generated new records, dependent fields and defaults included: 0 differences', () => {
    let compared = 0;
    let defaulted = 0;
    let differences = 0;
    for (let seed = 1; seed <= 20; seed += 1) {
      const draft = draftOf(seed);
      const store = stores(w, sends(w, draft, drawn));
      // The form's side sees the entries only, and must reach the row the store builds.
      const made = createRow(w.plans, w.type, draft, drawn, base);
      expect(made.row.values, `seed ${seed}`).toEqual(store.values);
      defaulted += Object.keys(store.values).length - Object.keys(createValues(draft)).length;
      const live = liveValues(w.plans, w.type, made.row, base, made.open);
      // `each` reads `fee`, which is not on the form: known only when its default gave a value.
      const known = ['caption', 'charged', 'gross', 'late', 'net'];
      if (store.values[w.at('fee')] !== undefined) known.push('each');
      expect(Object.keys(w.keys(live)).sort()).toEqual(known.sort());
      for (const [field, { value }] of Object.entries(live)) {
        compared += 1;
        if (JSON.stringify(value) !== JSON.stringify(store.computed[field])) differences += 1;
      }
    }
    expect(differences).toBe(0);
    expect(compared).toBeGreaterThan(100);
    expect(defaulted).toBeGreaterThan(40);
  });

  it('gives the same row when what is sent already holds the shown defaults', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const draft = draftOf(seed);
      const raw = createRow(w.plans, w.type, draft, drawn, base);
      const sent = createRow(w.plans, w.type, sends(w, draft, drawn), drawn, base);
      expect(sent.row).toEqual(raw.row);
      expect([...sent.open].sort()).toEqual([...raw.open].sort());
    }
  });

  it('20 generated edits of a saved record: 0 differences', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const saved = stores(w, sends(w, draftOf(seed), drawn));
      const kept = Object.entries({ ...saved.values, ...saved.computed, [w.at('nr')]: 'I-1' });
      const stored = Object.fromEntries(kept.filter(([, v]) => v !== null)) as Values;
      const patch = validateValues(w.def, draftOf(seed + 100), 'update').values;
      const merged = Object.fromEntries(
        Object.entries({ ...stored, ...patch }).filter(([, v]) => v !== null),
      ) as Values;
      const live = liveValues(w.plans, w.type, newRow(merged), base);
      const values = Object.fromEntries(Object.entries(live).map(([k, v]) => [k, v.value]));
      expect(values, `seed ${seed}`).toEqual(computeStored(context(w), w.def, newRow(merged)));
      expect(w.keys(values)).toHaveProperty('stamp2');
    }
  });

  it('evaluates a field after those it reads, whatever their order in the type', () => {
    const { row, open } = createRow(
      w.plans,
      w.type,
      w.values({ quantity: 4, price: { amount: 1000, currency: 'EUR' } }) as ValuesPatch,
      drawn,
      base,
    );
    const live = w.keys(liveValues(w.plans, w.type, row, base, open));
    expect(live.charged).toEqual({ value: 3 });
    expect(live.net).toEqual({ value: { amount: 3000, currency: 'EUR' } });
    expect(live.gross).toEqual({ value: { amount: 3750, currency: 'EUR' } });
  });

  it('gives no live value over a number or the creator’s unit, directly or through another', () => {
    const made = createRow(w.plans, w.type, {}, drawn, base);
    // `fee` is not on the form and its default gives nothing without a quantity.
    expect(made.open).toEqual(
      new Set(['id', 'createdAt', 'updatedAt', w.at('nr'), w.at('unit'), w.at('fee')]),
    );
    const live = w.keys(liveValues(w.plans, w.type, made.row, base, made.open));
    for (const field of ['stamp', 'stamp2', 'place']) expect(live).not.toHaveProperty(field);
    // A unit the person chose is known.
    const chosen = createRow(w.plans, w.type, { [w.at('unit')]: id(40) }, drawn, base);
    const known = w.keys(liveValues(w.plans, w.type, chosen.row, base, chosen.open));
    expect(known.place).toEqual({ value: false });
  });

  it('counts a default of a field that is not on the form and of a locked one', () => {
    const made = createRow(w.plans, w.type, w.values({ quantity: 4 }), w.set('quantity'), base);
    expect(w.keys(made.row.values)).toEqual({
      quantity: 4,
      discount: 1,
      note: 'by',
      day: '2026-03-04',
      region: 'north 4',
    });
    const live = w.keys(liveValues(w.plans, w.type, made.row, base, made.open));
    expect(live.charged).toEqual({ value: 3 });
    // The title is empty and not on the form: nobody can say what the caption becomes.
    expect(live).not.toHaveProperty('caption');
    // Once the form sends the discount, the store reads it for the default of the fee.
    const sent = createRow(w.plans, w.type, w.values({ quantity: 4 }), drawn, base);
    expect(w.keys(sent.row.values)).toMatchObject({ discount: 1, fee: 11 });
  });

  it('takes nothing sent for a locked, a numbered or a computed field, as the store', () => {
    const sent = w.values({ quantity: 4, region: 'mine', nr: 'X', net: 5 }) as ValuesPatch;
    const made = createRow(w.plans, w.type, sent, drawn, base);
    expect(made.row.values).toEqual(stores(w, sends(w, sent, drawn)).values);
    expect(w.keys(made.row.values)).toMatchObject({ region: 'north 4' });
    expect(w.keys(made.row.values)).not.toHaveProperty('nr');
  });

  it('leaves out a field over the time of the save, a job field and the id of a new record', () => {
    const t = world({
      company: { type: 'reference', targetTypeId: OTHER, indexed: true },
      name: { type: 'text', computed: { formula: 'company.name', stored: true } },
      read: { type: 'text', computed: formula('company.name') },
      shout: { type: 'text', computed: formula('name & "!"') },
      changed: { type: 'dateTime', computed: formula('updated_at') },
      mine: { type: 'boolean', computed: formula('updated_by = created_by') },
    });
    expect(t.plans.computed[t.at('shout')]?.mode).toBe('save');
    const made = createRow(t.plans, t.type, {}, t.set('company'), base);
    expect(made.open.has(t.at('name'))).toBe(true);
    expect(made.open.has(t.at('read'))).toBe(true);
    expect(t.keys(liveValues(t.plans, t.type, made.row, base, made.open))).toEqual({
      mine: { value: true },
    });
    // An edit: the stored value of the job field is known, and the save writes who changed it.
    const row = { ...newRow({ [t.at('name')]: 'Acme' }), updatedBy: id(8) };
    expect(t.keys(liveValues(t.plans, t.type, row, base))).toEqual({
      shout: { value: 'Acme!' },
      mine: { value: true },
    });
  });

  it('reads the stored value of a job field as the formula gave it, spaces included', () => {
    const t = world({
      company: { type: 'reference', targetTypeId: OTHER, indexed: true },
      name: { type: 'text', computed: { formula: '" " & company.name & " "', stored: true } },
      shout: { type: 'text', computed: formula('name & "!"') },
    });
    const row = newRow({ [t.at('name')]: ' Acme ' });
    const store = computeStored(context(t), t.def, row);
    expect(t.keys(store)).toEqual({ shout: ' Acme !' });
    expect(t.keys(liveValues(t.plans, t.type, row, base))).toEqual({ shout: { value: ' Acme !' } });
  });
});

describe('QU05.2: an evaluation error of a `save` field', () => {
  const w = world({
    a: { type: 'number' },
    b: { type: 'number' },
    x: { type: 'money' },
    y: { type: 'money' },
    ratio: { type: 'number', computed: formula('a / b') },
    next: { type: 'number', computed: formula('ratio + 1') },
    sum: { type: 'money', computed: formula('x + y') },
  });

  it('gives the empty value with its code, and a field that reads it reads empty, as the store', () => {
    const row = newRow(w.values({ a: 1, b: 0 }) as Values);
    const live = w.keys(liveValues(w.plans, w.type, row, base));
    expect(live.ratio).toEqual({ value: null, error: 'div_zero' });
    const store = computeStored(context(w), w.def, row);
    expect(store[w.at('ratio')]).toBeNull();
    expect(live.next).toEqual({ value: store[w.at('next')] });
  });

  it('never keeps the stored value of a field that now has none', () => {
    const row = newRow(w.values({ a: 1, b: 0, ratio: 5 }) as Values);
    expect(w.keys(liveValues(w.plans, w.type, row, base)).next).toEqual({
      value: computeStored(context(w), w.def, row)[w.at('next')],
    });
  });

  it('gives currency_mix where the store refuses the save', () => {
    const row = newRow(
      w.values({
        x: { amount: 100, currency: 'EUR' },
        y: { amount: 100, currency: 'USD' },
      }) as Values,
    );
    expect(w.keys(liveValues(w.plans, w.type, row, base)).sum).toEqual({
      value: null,
      error: 'currency_mix',
    });
    expect(() => computeStored(context(w), w.def, row)).toThrow();
  });

  it('counts a plan it cannot read as an error result', () => {
    const plans = structuredClone(w.plans);
    const ratio = plans.computed[w.at('ratio')];
    if (ratio) ratio.plan = { ...ratio.plan, ast: { k: 'later' } as never };
    const live = liveValues(plans, w.type, newRow({}), base)[w.at('ratio')];
    expect(live).toEqual({ value: null, error: 'bad_number' });
  });
});

describe('QU05.2, QU05.6: a formula the browser has no time for', () => {
  const wide = (n: number): string =>
    n === 1 ? 'a' : `(${wide(Math.floor(n / 2))} + ${wide(Math.ceil(n / 2))})`;
  /** `run` with a clock that has passed every limit at its second reading. */
  const withoutTime = (run: () => void) => {
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => {
      clock += 1000;
      return clock;
    });
    try {
      run();
    } finally {
      now.mockRestore();
    }
  };

  it('a default it has no time for leaves the field open: the store may fill it', () => {
    const w = world(
      { a: { type: 'number' }, b: { type: 'number', defaultValue: formula(wide(200)) } },
      { 'b > 0': 'filled' },
    );
    const drawn = w.set('a', 'b');
    const sent = w.values({ a: 1 }) as ValuesPatch;
    expect(w.keys(createRow(w.plans, w.type, sent, drawn, base).row.values)).toMatchObject({
      b: 200,
    });
    withoutTime(() => {
      const made = createRow(w.plans, w.type, sent, drawn, base);
      expect(w.keys(made.row.values)).toEqual({ a: 1 });
      expect(made.open.has(w.at('b'))).toBe(true);
      expect(rulesOf(w, made.row, made.open)).toEqual({ failed: [], undecided: ['filled'] });
    });
  });

  it('a condition over a value it has no time for hides nothing', () => {
    const w = world({
      a: { type: 'number' },
      slow: { type: 'number', computed: formula(wide(200)) },
      extra: { type: 'text', showWhen: formula('slow > 100') },
    });
    const row = newRow(w.values({ a: 1 }) as Values);
    const less = newRow(w.values({ a: 0 }) as Values);
    expect([...hiddenFields(w.plans, w.type, row, base)]).toEqual([]);
    expect([...hiddenFields(w.plans, w.type, less, base)]).toEqual([w.at('extra')]);
    withoutTime(() => expect([...hiddenFields(w.plans, w.type, row, base)]).toEqual([]));
  });

  it('gives no error and stops no save: the store has more time', () => {
    const w = world(
      {
        a: { type: 'number' },
        slow: { type: 'number', computed: formula(wide(200)) },
        after: { type: 'number', computed: formula('slow + 1') },
      },
      { [`${wide(200)} < 0`]: 'slow rule', 'after < 0': 'after', 'a < 0': 'quick' },
    );
    const row = newRow(w.values({ a: 1 }) as Values);
    expect(w.keys(liveValues(w.plans, w.type, row, base)).after).toEqual({ value: 201 });
    withoutTime(() => {
      expect(liveValues(w.plans, w.type, row, base)).toEqual({});
      expect(rulesOf(w, row)).toEqual({
        failed: [['quick', 'rule_failed']],
        undecided: ['slow rule', 'after'],
      });
    });
  });
});

describe('QU05.6: rules before the save', () => {
  const fields: Record<string, Field> = {
    title: { type: 'text' },
    quantity: { type: 'number', defaultValue: formula('1') },
    limit: { type: 'number', readonly: true, defaultValue: formula('10') },
    locked: { type: 'text', readonly: true },
    aside: { type: 'text' },
    nr: { type: 'text', autoNumber: { prefix: 'I-' } },
    unit: { type: 'orgUnit', orgUnitDefault: 'creator' },
    company: { type: 'reference', targetTypeId: OTHER, indexed: true },
    twice: { type: 'number', computed: formula('quantity * 2') },
    label: { type: 'text', computed: formula('nr & title') },
    remote: { type: 'text', computed: formula('company.name') },
  };
  const w = world(fields, {
    'quantity > 0': 'quantity',
    'twice <= limit': 'limit',
    'NOT ISBLANK(title)': 'title',
    '10 / quantity > 0': 'division',
    'NOT ISBLANK(nr)': 'number',
    'LEN(label) > 20': 'through',
    'NOT ISBLANK(unit)': 'unit',
    'NOT ISBLANK(locked)': 'locked',
    'NOT ISBLANK(aside)': 'aside',
    'company.name = "Acme"': 'cross',
    'ISBLANK(remote)': 'remote',
    'created_at > NOW()': 'time',
  });
  const ALWAYS = ['number', 'through', 'unit', 'locked', 'aside', 'cross', 'remote', 'time'];
  const check = (sent: ValuesPatch, drawn: ReadonlySet<string>) => {
    const made = createRow(w.plans, w.type, sent, drawn, base);
    return rulesOf(w, made.row, made.open);
  };
  const DRAWN_HERE = w.set('title', 'quantity', 'locked', 'nr', 'unit', 'company');

  it('a rule over a default that is not on the form, or locked, never stops a save', () => {
    const drawn = w.set('title', 'unit', 'company');
    expect(check(w.values({ title: 'A' }), drawn)).toEqual({ failed: [], undecided: ALWAYS });
  });

  it('a rule that fails over what is on the form is failed; one with an error is rule_error', () => {
    expect(check({}, DRAWN_HERE)).toEqual({
      failed: [['title', 'rule_failed']],
      undecided: ALWAYS,
    });
    expect(check(w.values({ title: 'A', quantity: 0 }), DRAWN_HERE)).toEqual({
      failed: [
        ['quantity', 'rule_failed'],
        ['division', 'rule_error'],
      ],
      undecided: ALWAYS,
    });
    // Over a computed field and the default of a locked one.
    expect(check(w.values({ title: 'A', quantity: 6 }), DRAWN_HERE).failed).toEqual([
      ['limit', 'rule_failed'],
    ]);
  });

  it('a cleared default stays empty, so a rule over it fails', () => {
    expect(check(w.values({ title: 'A', quantity: null }), DRAWN_HERE).failed).toContainEqual([
      'quantity',
      'rule_failed',
    ]);
  });

  it('an empty numbered, unit, locked or undrawn field leaves the rule to the server', () => {
    const { failed, undecided } = check(w.values({ title: 'A' }), DRAWN_HERE);
    expect(failed).toEqual([]);
    for (const name of ['number', 'through', 'unit', 'locked', 'aside']) {
      expect(undecided).toContain(name);
    }
    // The same field drawn, or with a value: decided.
    const all = new Set([...DRAWN_HERE, w.at('aside')]);
    expect(check(w.values({ title: 'A' }), all).failed).toEqual([['aside', 'rule_failed']]);
    expect(check(w.values({ title: 'A', unit: id(40) }), DRAWN_HERE).undecided).not.toContain(
      'unit',
    );
  });

  it('a default the browser cannot work out leaves the rule to the server', () => {
    const plans = structuredClone(w.plans);
    delete plans.defaults[w.at('quantity')];
    const made = createRow(plans, w.type, {}, DRAWN_HERE, base);
    expect(made.open.has(w.at('quantity'))).toBe(true);
    const { undecided } = ruleIssues(plans, w.type, made.row, base, made.open);
    expect(undecided).toContain(plans.rules[0]?.id);
  });

  it('a rule whose plan is withheld is undecided', () => {
    const plans = { ...w.plans, rules: w.plans.rules.map((r) => ({ ...r, plan: null })) };
    const { failed, undecided } = ruleIssues(plans, w.type, newRow({}), base);
    expect(failed).toEqual([]);
    expect(undecided).toHaveLength(plans.rules.length);
  });

  it('on an edit nothing is open: only other records, read fields and the save time are', () => {
    const row = newRow(w.values({ title: 'A', quantity: 1, limit: 10 }) as Values);
    expect(rulesOf(w, row)).toEqual({
      failed: [
        ['number', 'rule_failed'],
        ['through', 'rule_failed'],
        ['unit', 'rule_failed'],
        ['locked', 'rule_failed'],
        ['aside', 'rule_failed'],
        ['time', 'rule_failed'],
      ],
      undecided: ['cross', 'remote'],
    });
  });

  it('an edit of a record that still waits on this device stops over nothing the store fills', () => {
    const row = {
      ...newRow(w.values({ title: 'A', limit: 10 }) as Values),
      version: 0,
    };
    const { failed, undecided } = rulesOf(w, row);
    // `aside` has no default: nobody but the person fills it.
    expect(failed).toEqual([['aside', 'rule_failed']]);
    for (const name of ['quantity', 'number', 'through', 'unit', 'locked', 'time']) {
      expect(undecided).toContain(name);
    }
    // What is on the row is decided as ever.
    const over = { ...row, values: { ...row.values, [w.at('quantity')]: 0 } };
    expect(rulesOf(w, over).failed).toContainEqual(['quantity', 'rule_failed']);
  });
});

describe('an empty company, which the store fills with the default one of the tenant', () => {
  const w = world(
    {
      title: { type: 'text' },
      company: { type: 'legalEntity', required: true },
      seller: { type: 'legalEntity' },
      noCompany: { type: 'boolean', computed: formula('ISBLANK(company)') },
      noSeller: { type: 'boolean', computed: formula('ISBLANK(seller)') },
    },
    { 'NOT(ISBLANK(company))': 'company', 'NOT(ISBLANK(seller))': 'seller' },
  );
  const drawn = w.set('title', 'company', 'seller');

  it.each([
    ['not named', { title: 'A' }],
    ['cleared', { title: 'A', company: null }],
    ['blank', { title: 'A', company: ' ' }],
  ])('%s: a required one is open, an optional one is empty', (_name, sent) => {
    const { row, open } = createRow(w.plans, w.type, w.values(sent) as ValuesPatch, drawn, base);
    expect([open.has(w.at('company')), open.has(w.at('seller'))]).toEqual([true, false]);
    expect(w.keys(liveValues(w.plans, w.type, row, base, open))).toEqual({
      noSeller: { value: true },
    });
    expect(rulesOf(w, row, open)).toEqual({
      failed: [['seller', 'rule_failed']],
      undecided: ['company'],
    });
    // The same record, waiting on this device; and the saved one, which the store fills no more.
    expect(rulesOf(w, { ...row, version: 0 }).undecided).toEqual(['company']);
    expect(rulesOf(w, row).undecided).toEqual([]);
  });

  it('a chosen one is known', () => {
    const sent = w.values({ company: id(41) }) as ValuesPatch;
    const { row, open } = createRow(w.plans, w.type, sent, drawn, base);
    expect(open.has(w.at('company'))).toBe(false);
    expect(liveValues(w.plans, w.type, row, base, open)).toHaveProperty(w.at('noCompany'));
    expect(rulesOf(w, row, open).undecided).toEqual([]);
  });
});

describe('QU05.8: formula defaults of a new record', () => {
  const w = world({
    ...INVOICE,
    self: { type: 'text', defaultValue: formula('"mine"') },
    pointer: { type: 'boolean', defaultValue: formula('ISBLANK(id)') },
  });
  const shown = (byKey: Record<string, unknown>) =>
    w.keys(defaultsFor(w.plans, w.type, w.values(byKey) as Values, base));

  it('follow their inputs and are evaluated on the sent values only', () => {
    // No `fee`: it reads the discount, which was not sent; its default does not count.
    expect(shown({ quantity: 4, title: 'A' })).toEqual({
      discount: 1,
      note: ' by A ',
      day: '2026-03-04',
      self: 'mine',
    });
    expect(shown({ quantity: 8 })).toMatchObject({ discount: 2 });
    expect(shown({ quantity: 8, discount: 3 })).toMatchObject({ fee: 31 });
  });

  it('never for a field with a value, a locked, a numbered or a computed one', () => {
    const given = shown({ discount: 3, self: 'yours' });
    for (const key of ['discount', 'self', 'region', 'nr', 'net']) {
      expect(given).not.toHaveProperty(key);
    }
  });

  it('a default over the id is left to the store', () => {
    expect(shown({})).not.toHaveProperty('pointer');
    const made = createRow(w.plans, w.type, {}, w.set('pointer'), base);
    expect(made.open.has(w.at('pointer'))).toBe(true);
  });

  it('a cleared one stays cleared, in the row and in the store', () => {
    const sent = w.values({ quantity: 4, discount: null }) as ValuesPatch;
    const drawn = w.set('quantity', 'discount');
    const made = createRow(w.plans, w.type, sent, drawn, base);
    expect(w.keys(made.row.values)).not.toHaveProperty('discount');
    expect(made.open.has(w.at('discount'))).toBe(false);
    expect(sends(w, sent, drawn)[w.at('discount')]).toBeNull();
    expect(stores(w, sends(w, sent, drawn)).values).not.toHaveProperty(w.at('discount'));
  });
});

describe('QU05.4: fields with a condition', () => {
  const w = world({
    kind: { type: 'text' },
    n: { type: 'number' },
    company: { type: 'reference', targetTypeId: OTHER, indexed: true },
    double: { type: 'number', computed: formula('n * 2') },
    remote: { type: 'text', computed: formula('company.name') },
    detail: { type: 'text', showWhen: formula('kind = "other"') },
    many: { type: 'text', showWhen: formula('double > 10') },
    broken: { type: 'text', showWhen: formula('1 / n > 0') },
    far: { type: 'text', showWhen: formula('remote = "Acme"') },
  });
  const hidden = (byKey: Record<string, unknown>) =>
    Object.keys(
      w.keys(
        Object.fromEntries(
          [...hiddenFields(w.plans, w.type, newRow(w.values(byKey) as Values), base)].map((f) => [
            f,
            true,
          ]),
        ),
      ),
    ).sort();

  it('are hidden while it is not true, over a computed field too', () => {
    expect(hidden({ n: 1 })).toEqual(['detail', 'many']);
    expect(hidden({ n: 6, kind: 'other' })).toEqual([]);
  });

  it('are shown when the condition cannot be evaluated', () => {
    expect(hidden({ n: 0, kind: 'other' })).toEqual(['many']);
  });

  it('are shown over a `read` field, unless the row holds its value', () => {
    expect(hidden({ n: 6, kind: 'other' })).not.toContain('far');
    expect(hidden({ n: 6, kind: 'other', remote: 'Beta' })).toEqual(['far']);
    expect(hidden({ n: 6, kind: 'other', remote: 'Acme' })).toEqual([]);
  });
});
