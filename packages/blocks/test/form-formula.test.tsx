// `form/formula.ts`: what a form works out in the browser before a save, against the record store's
// own functions (`applyDefaults`, `validateValues`, `computeStored`). The store's side is fed with
// what the form would send, never with the row the form built. Then the parts of `form/live.tsx` on
// a small form that calls them as the form block will.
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
import { act, type FormEvent, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plansOf } from '../../records/src/formula/server.ts';
import { dropLocked } from '../../records/src/store/access.ts';
import { applyDefaults, computeStored, dropComputed } from '../../records/src/store/computed.ts';
import { dropNumbered, withoutNumberedRequired } from '../../records/src/store/numbering.ts';
import {
  type BlockDataError,
  BlockRuntimeContext,
  type ComputedState,
  ComputedValue,
  FieldInput,
  type TypePlans,
  useAction,
  useRecord,
} from '../src';
import {
  createRow,
  defaultsFor,
  type FormBase,
  hiddenFields,
  liveValues,
  ruleIssues,
} from '../src/blocks/form/formula.ts';
import { FieldMessages, FormMessages, LiveField, useFormLogic } from '../src/blocks/form/live.tsx';
import {
  changedPatch,
  createValues,
  missingRequired,
  resolveSections,
} from '../src/blocks/form/model.ts';
import { type Mounted, mount } from './contract/helpers.tsx';
import { click, type FormRuntime, formRuntime, RECORD, setValue, wait } from './form/helpers.tsx';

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
  /** Runs with a clock that moves by `step` each time it is read, however busy the machine is. */
  const withClock = (step: number, run: () => void) => {
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => {
      clock += step;
      return clock;
    });
    try {
      run();
    } finally {
      now.mockRestore();
    }
  };
  /** `run` with a clock that has passed every limit at its second reading. */
  const withoutTime = (run: () => void) => withClock(1000, run);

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
    withClock(0, () => {
      expect(w.keys(liveValues(w.plans, w.type, row, base)).after).toEqual({ value: 201 });
    });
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

// ---------- the small form ----------

interface Options {
  editing?: boolean;
  /** The keys of the fields, section by section; all fields in one section without it. */
  sections?: string[][];
  defaults?: Record<string, unknown>;
  copied?: Record<string, unknown>;
}

/** The parts in the order the form block calls them (SPEC section 3). */
function SmallForm({ w, options }: { w: World; options: Options }) {
  const editing = options.editing === true;
  const record = useRecord(TYPE, editing ? RECORD : null);
  const actions = useAction();
  const [sections] = useState(() =>
    resolveSections(
      w.type,
      (
        options.sections ?? [
          Object.keys(w.keys(Object.fromEntries(w.type.fields.map((f) => [f.id, 0])))),
        ]
      ).map((keys) => ({ fields: keys.map(w.at) })),
      true,
    ),
  );
  const [starting] = useState(() => ({
    defaults: w.values(options.defaults ?? {}) as Values,
    ...(options.copied ? { copied: w.values(options.copied) as Values } : {}),
  }));
  const [draft, setDraft] = useState<ValuesPatch>({});
  const [submitted, setSubmitted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [invalid, setInvalid] = useState<readonly string[]>([]);
  const logic = useFormLogic({
    type: w.type,
    sections,
    editing,
    submitted,
    draft,
    starting,
    base: editing ? record.row : null,
  });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setFailed(false);
    if (invalid.length > 0 || !logic.check()) return;
    const fields = sections.flatMap((s) => s.fields);
    if (missingRequired(fields, logic.valueFor).length > 0) return;
    try {
      if (editing && record.row) {
        const patch = changedPatch(record.row.values, draft);
        await actions.updateRecord(TYPE, record.row.id, record.row.version, patch);
      } else await actions.createRecord(TYPE, logic.valuesToCreate());
      setDraft({});
      setSubmitted(false);
      logic.reset();
    } catch (error) {
      if (!logic.refused(error as Partial<BlockDataError>)) setFailed(true);
    }
  };
  return (
    <form noValidate onSubmit={save}>
      <FormMessages logic={logic} />
      {failed ? <p data-slot="form-error">failed</p> : null}
      {logic.loading ? (
        <p data-slot="loading">loading</p>
      ) : (
        logic.sections.map((section) => (
          <fieldset key={section.key} data-slot="body">
            {section.fields.map(({ ref, field, name }) => (
              <div key={ref} data-field={ref}>
                <label htmlFor={`f-${ref}`}>{name?.en}</label>
                <LiveField logic={logic} field={field} id={`f-${ref}`}>
                  {(describedBy) => (
                    <FieldInput
                      id={`f-${ref}`}
                      field={field}
                      value={logic.valueFor(ref)}
                      describedBy={describedBy}
                      onChange={(value) => setDraft((d) => ({ ...d, [ref]: value }))}
                      onIssue={(issue) =>
                        setInvalid((cur) => {
                          if (cur.includes(ref) === (issue !== null)) return cur;
                          return issue === null ? cur.filter((x) => x !== ref) : [...cur, ref];
                        })
                      }
                    />
                  )}
                </LiveField>
                <FieldMessages logic={logic} field={ref} />
              </div>
            ))}
          </fieldset>
        ))
      )}
      <button type="submit">Save</button>
    </form>
  );
}

interface Shown {
  w: World;
  rt: FormRuntime;
  computed: ComputedState['values'];
  asked: (readonly string[])[];
  /** When set, the next saves are refused with it. */
  refuse: Partial<BlockDataError> | null;
  q(selector: string): HTMLElement | null;
  input(key: string): HTMLInputElement;
  /** What the computed field shows. */
  output(key: string): string | undefined;
  type(key: string, value: string): Promise<void>;
  save(): Promise<void>;
  /** The message slots under a field. */
  messages(key: string, slot?: string): (string | null)[];
  top(): (string | null)[];
  sent(): Record<string, unknown> | undefined;
}

let view: Mounted;
let plansNow: TypePlans | null;

async function show(w: World, options: Options = {}, record?: Record<string, unknown>) {
  plansNow ??= w.plans;
  const rt = formRuntime({ type: w.type });
  if (record) rt.server.row = newRow(w.values(record) as Values);
  if (record && rt.server.row) rt.server.row.id = RECORD;
  const actions = rt.runtime.useAction();
  const shown = {
    w,
    rt,
    computed: {} as ComputedState['values'],
    asked: [] as (readonly string[])[],
    refuse: null as Partial<BlockDataError> | null,
  } as Shown;
  const refusing = async <T,>(write: () => Promise<T>) => {
    if (shown.refuse) throw Object.assign(new Error('refused'), shown.refuse);
    return write();
  };
  const wrapped = {
    ...actions,
    createRecord: (...a: Parameters<typeof actions.createRecord>) =>
      refusing(() => actions.createRecord(...a)),
    updateRecord: (...a: Parameters<typeof actions.updateRecord>) =>
      refusing(() => actions.updateRecord(...a)),
  };
  rt.runtime.useAction = () => wrapped;
  const plans = plansNow;
  rt.runtime.formulas = {
    usePlans: () => plans,
    useComputed: (_typeId: string, ids: readonly string[]) => {
      shown.asked.push(ids);
      return { values: shown.computed, loading: false, error: null };
    },
  };
  shown.q = (selector) => view.host.querySelector<HTMLElement>(selector);
  shown.input = (key) =>
    shown.q(`[data-field="${w.at(key)}"] :is(input, select)`) as HTMLInputElement;
  shown.output = (key) => shown.q(`[data-field="${w.at(key)}"] output`)?.textContent ?? undefined;
  shown.type = (key, value) => setValue(shown.input(key), value);
  shown.save = () => click(shown.q('button[type="submit"]') as HTMLButtonElement);
  shown.messages = (key, slot = 'field-rule') =>
    [...view.host.querySelectorAll(`[data-field="${w.at(key)}"] [data-slot="${slot}"]`)].map(
      (m) => m.textContent,
    );
  shown.top = () =>
    [...view.host.querySelectorAll('[data-slot="form-rules"] li')].map((m) => m.textContent);
  shown.sent = () => {
    const values = rt.creates.at(-1)?.values ?? rt.updates.at(-1)?.values;
    return values && w.keys(values);
  };
  const render = () =>
    view.render(
      <BlockRuntimeContext.Provider value={rt.runtime}>
        <SmallForm w={w} options={options} />
      </BlockRuntimeContext.Provider>,
    );
  await render();
  for (let i = 0; i < 100 && shown.q('[data-slot="loading"]'); i++) await wait(10);
  return { ...shown, render, ref: shown } as Shown & { render(): Promise<void>; ref: Shown };
}

const money = (amount: number, currency = 'EUR') => ({ amount, currency });
const EDIT = { editing: true };

beforeEach(() => {
  view = mount();
  plansNow = null;
});
afterEach(() => {
  view.unmount();
});

// First among the form's tests: the module of the formulas is loaded once and then kept.
describe('QU05.9: a form whose type has no plans', () => {
  const w = world({ a: { type: 'number' }, twice: { type: 'number', computed: formula('a * 2') } });
  const plain = world({ a: { type: 'number' }, b: { type: 'text' } });

  it('behaves as before and loads no evaluation code; a type with plans loads it', async () => {
    const loads = vi.fn();
    let broken = true;
    vi.doMock('../src/blocks/form/formula.ts', async (original) => {
      loads();
      if (broken) throw new Error('chunk lost');
      return original();
    });
    try {
      plansNow = null;
      const rt = await show({ ...plain, plans: null as unknown as TypePlans }, {});
      await rt.type('a', '4');
      await rt.save();
      expect(rt.sent()).toEqual({ a: 4 });
      expect(loads).not.toHaveBeenCalled();
      view.unmount();

      // The code cannot be loaded: the form works without live values, the server decides.
      view = mount();
      plansNow = null;
      const lost = await show(w);
      for (let i = 0; i < 100 && lost.q('[data-slot="loading"]'); i++) await wait(10);
      expect(loads).toHaveBeenCalled();
      await lost.type('a', '4');
      expect(lost.output('twice')).toBe('Calculated after saving');
      await lost.save();
      expect(lost.sent()).toEqual({ a: 4 });
      view.unmount();

      broken = false;
      vi.doUnmock('../src/blocks/form/formula.ts');
      view = mount();
      const loaded = await show(w);
      await loaded.type('a', '4');
      expect(loaded.output('twice')).toBe('8');
    } finally {
      vi.doUnmock('../src/blocks/form/formula.ts');
    }
  });

  it('imports formula.ts only when asked: live.tsx has no static value import of it', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync('packages/blocks/src/blocks/form/live.tsx', 'utf8');
    const statics = [...source.matchAll(/^import\s+(?!type\b)[^;]*?from '\.\/formula\.ts';/gm)];
    expect(statics).toEqual([]);
  });
});

describe('QU05.1: live values of `save` fields in the form', () => {
  const fields: Record<string, Field> = {
    doubled: { type: 'money', computed: formula('ROUND(total * 2, 2)') },
    total: { type: 'money', computed: formula('ROUND(price * quantity, 2)') },
    code: { type: 'text', computed: formula('nr & "!"') },
    quantity: { type: 'number', defaultValue: formula('2') },
    price: { type: 'money' },
    nr: { type: 'text', autoNumber: { prefix: 'I-' } },
  };
  const w = world(fields);

  it('show read-only after every edit in a new record, and are never sent', async () => {
    const rt = await show(w);
    expect(rt.output('code')).toBe('Calculated after saving');
    await rt.type('price', '10');
    expect(rt.output('total')).toBe('$20.00');
    expect(rt.output('doubled')).toBe('$40.00');
    await rt.type('quantity', '3');
    expect(rt.output('total')).toBe('$30.00');
    expect(rt.input('total')).toBeNull();
    await rt.save();
    expect(rt.sent()).toEqual({ quantity: 3, price: money(1000, 'USD') });
  });

  it('show the saved value until an edit, then the live one, and are never sent', async () => {
    const rt = await show(w, EDIT, { quantity: 1, price: money(500), total: money(500) });
    expect(rt.output('total')).toBe('€5.00');
    await rt.type('quantity', '4');
    expect(rt.output('total')).toBe('€20.00');
    expect(rt.output('doubled')).toBe('€40.00');
    await rt.save();
    expect(rt.sent()).toEqual({ quantity: 4 });
  });

  it('count a default of a field the form does not show', async () => {
    const rt = await show(w, { sections: [['total', 'price']] });
    await rt.type('price', '10');
    expect(rt.output('total')).toBe('$20.00');
    await rt.save();
    expect(rt.sent()).toEqual({ price: money(1000, 'USD') });
  });
});

describe('QU05.2: an evaluation error in the form', () => {
  const w = world({
    a: { type: 'number' },
    b: { type: 'number' },
    x: { type: 'money' },
    y: { type: 'money' },
    ratio: { type: 'number', computed: formula('a / b') },
    sum: { type: 'money', computed: formula('x + y') },
  });

  it('shows the empty value with the mark and the text', async () => {
    const rt = await show(w);
    await rt.type('a', '1');
    await rt.type('b', '0');
    const output = rt.q(`[data-field="${w.at('ratio')}"] output`);
    expect(output?.querySelector('[data-empty]')).not.toBeNull();
    expect(output?.querySelector('[data-kind="error"]')?.getAttribute('title')).toBe(
      'The formula divides by zero.',
    );
    expect(rt.messages('ratio', 'field-computed-error')).toEqual(['The formula divides by zero.']);
    await rt.save();
    expect(rt.sent()).toEqual({ a: 1, b: 0 });
  });

  it('blocks Save on currency_mix found in the browser, with the focus at the field', async () => {
    const rt = await show(w, { copied: { x: money(100), y: money(100, 'USD') } });
    await rt.save();
    expect(rt.rt.creates).toEqual([]);
    expect(rt.messages('sum', 'field-computed-error')).toEqual([
      'The formula mixes two currencies; amounts must be in the same currency.',
    ]);
    expect(document.activeElement).toBe(rt.q(`#f-${w.at('sum')}`));
  });

  it('says it at the top when the field is not on the form', async () => {
    const rt = await show(w, {
      sections: [['x', 'y']],
      copied: { x: money(100), y: money(100, 'USD') },
    });
    await rt.save();
    expect(rt.rt.creates).toEqual([]);
    expect(rt.top()).toEqual([
      'The formula mixes two currencies; amounts must be in the same currency.',
    ]);
    expect(document.activeElement).toBe(rt.q('[data-slot="form-rules"]'));
  });

  it('takes it from the server at the field, and blocks Save until an edit', async () => {
    const rt = await show(w);
    rt.ref.refuse = { code: 'VALIDATION', issues: [{ path: w.at('sum'), code: 'currency_mix' }] };
    await rt.type('a', '1');
    await rt.save();
    expect(rt.messages('sum', 'field-computed-error')).toHaveLength(1);
    expect(rt.q('[data-slot="form-error"]')).toBeNull();
    rt.ref.refuse = null;
    await rt.save();
    expect(rt.rt.creates).toEqual([]);
    await rt.type('a', '2');
    expect(rt.messages('sum', 'field-computed-error')).toEqual([]);
    await rt.save();
    expect(rt.sent()).toEqual({ a: 2 });
  });
});

describe('QU05.3: `read` and `job` fields in the form', () => {
  const w = world({
    company: { type: 'reference', targetTypeId: OTHER, indexed: true },
    note: { type: 'text' },
    read: { type: 'text', computed: formula('company.name') },
    job: { type: 'text', computed: { formula: 'company.name', stored: true } },
  });
  const sections = [['note', 'read', 'job']];

  it('show the saved record’s value in edit mode, never a live one', async () => {
    const rt = await show(w, { editing: true, sections }, { job: 'Stored', note: 'n' });
    expect(rt.asked.at(-1)).toEqual([RECORD]);
    expect(rt.output('job')).toBe('Stored');
    rt.ref.computed = {
      [RECORD]: {
        [w.at('read')]: { value: 'Acme', partial: true },
        [w.at('job')]: { value: 'Newer', partial: false, stale: true },
      },
    };
    await rt.render();
    await rt.type('note', 'edited');
    expect(rt.output('read')).toContain('Acme');
    expect(rt.output('job')).toContain('Newer');
    expect(rt.q(`[data-field="${w.at('read')}"] [data-kind="partial"]`)).not.toBeNull();
    expect(rt.q(`[data-field="${w.at('job')}"] [data-kind="stale"]`)).not.toBeNull();
  });

  it('say "Calculated after saving" in a new record and ask nothing', async () => {
    const rt = await show(w, { sections });
    expect(rt.output('read')).toBe('Calculated after saving');
    expect(rt.output('job')).toBe('Calculated after saving');
    expect(rt.asked.every((ids) => ids.length === 0)).toBe(true);
  });
});

describe('QU05.4: a field whose condition is not true', () => {
  const w = world({
    kind: { type: 'text' },
    detail: { type: 'text', showWhen: formula('kind = "other"') },
  });

  it('is not drawn, keeps its value, is sent, and is announced', async () => {
    const rt = await show(w, { sections: [['detail'], ['kind']] });
    expect(rt.input('detail')).toBeNull();
    const status = () => rt.q('[data-slot="form-changes"]')?.textContent;
    await rt.type('kind', 'other');
    expect(status()).toBe('Shown: detail');
    await rt.type('detail', 'Why');
    const kind = rt.input('kind');
    kind.focus();
    await rt.type('kind', 'x');
    expect(rt.input('detail')).toBeNull();
    expect(status()).toBe('Hidden: detail');
    // The section that went does not remount the one that stays.
    expect(rt.input('kind')).toBe(kind);
    expect(document.activeElement).toBe(kind);
    await rt.type('kind', 'other');
    expect(rt.input('detail').value).toBe('Why');
    await rt.type('kind', 'x');
    await rt.save();
    expect(rt.sent()).toEqual({ kind: 'x', detail: 'Why' });
  });

  it('keeps a value of the record that is hidden', async () => {
    const rt = await show(w, EDIT, { kind: 'a', detail: 'kept' });
    expect(rt.input('detail')).toBeNull();
    await rt.type('kind', 'other');
    expect(rt.input('detail').value).toBe('kept');
  });
});

describe('QU05.4: a condition over a `read` field, in edit mode', () => {
  const w = world({
    company: { type: 'reference', targetTypeId: OTHER, indexed: true },
    remote: { type: 'text', computed: formula('company.name') },
    detail: { type: 'text', showWhen: formula('remote = "Acme"') },
  });
  const answer = (value: string | null, error?: string) => ({
    [RECORD]: { [w.at('remote')]: { value, partial: false, ...(error ? { error } : {}) } },
  });

  it('follows the answer of the server, an empty one too; without one the field is drawn', async () => {
    const rt = await show(w, { editing: true, sections: [['detail']] }, { detail: 'kept' });
    expect(rt.input('detail')).not.toBeNull();
    for (const [computed, drawn] of [
      [answer('Other'), false],
      [answer('Acme'), true],
      [answer(null), false],
      [answer(null, 'div_zero'), true],
    ] as const) {
      rt.ref.computed = computed;
      await rt.render();
      expect(rt.input('detail') !== null).toBe(drawn);
    }
  });
});

describe('QU05.5: a required field without a value', () => {
  const w = world({
    kind: { type: 'text' },
    reason: { type: 'text', required: true, showWhen: formula('kind = "other"') },
  });

  it('is drawn whatever its condition says, and stays while it is typed in', async () => {
    const rt = await show(w);
    const reason = rt.input('reason');
    expect(reason).not.toBeNull();
    reason.focus();
    await rt.type('reason', 'b');
    await rt.type('reason', 'because');
    expect(rt.input('reason')).toBe(reason);
    expect(document.activeElement).toBe(reason);
    // Another edit takes it away now that it has a value.
    await rt.type('kind', 'x');
    expect(rt.input('reason')).toBeNull();
    await rt.save();
    expect(rt.sent()).toEqual({ kind: 'x', reason: 'because' });
  });
});

describe('QU05.6: rules on Save', () => {
  const w = world(
    {
      quantity: { type: 'number' },
      title: { type: 'text' },
      hidden: { type: 'number', defaultValue: formula('1') },
    },
    {
      'quantity > 0': 'More than none.',
      'title = "ok"': 'Title must be ok.',
      'hidden > 0': 'never',
      '10 / quantity > 0': 'Division.',
    },
  );
  const [first] = w.plans.rules;
  if (first) first.fieldId = w.at('quantity');

  it('shows them at the field or at the top, sends nothing and follows the edits', async () => {
    const rt = await show(w, { sections: [['title', 'quantity']] });
    // Left empty, `title` might have a default the browser is not told of: the store decides then.
    await rt.type('title', 'no');
    await rt.type('quantity', '0');
    expect(rt.messages('quantity')).toEqual([]);
    await rt.save();
    expect(rt.rt.creates).toEqual([]);
    expect(rt.messages('quantity')).toEqual(['More than none.']);
    expect(rt.top()).toEqual([
      'Title must be ok.',
      'This rule could not be checked, so the record was not saved: Division.',
    ]);
    const rule = rt.q(`[data-field="${w.at('quantity')}"] [data-slot="field-rule"]`);
    expect(rt.input('quantity').getAttribute('aria-describedby')).toBe(rule?.id);
    expect(document.activeElement).toBe(rt.input('quantity'));
    await rt.type('quantity', '2');
    expect(rt.messages('quantity')).toEqual([]);
    await rt.type('title', 'ok');
    expect(rt.top()).toEqual([]);
    await rt.save();
    expect(rt.sent()).toEqual({ title: 'ok', quantity: 2 });
  });

  it('moves the focus to what stops the save, not to a value that cannot be calculated', async () => {
    const t = world(
      {
        ratio: { type: 'number', computed: formula('1 / a') },
        a: { type: 'number' },
        b: { type: 'number' },
      },
      { 'b > 0': 'at b', 'a + b > 5': 'top' },
    );
    const [atB] = t.plans.rules;
    if (atB) atB.fieldId = t.at('b');
    const rt = await show(t);
    await rt.type('a', '0');
    await rt.type('b', '0');
    expect(rt.messages('ratio', 'field-computed-error')).toHaveLength(1);
    await rt.save();
    expect(document.activeElement).toBe(rt.input('b'));
    await rt.type('b', '1');
    await rt.save();
    expect(rt.top()).toEqual(['top']);
    expect(document.activeElement).toBe(rt.q('[data-slot="form-rules"]'));
    expect(rt.rt.creates).toEqual([]);
  });

  it('puts a rule of a field that is not drawn at the top', async () => {
    const rt = await show(w, { sections: [['title']], copied: { quantity: 0 } });
    await rt.type('title', 'ok');
    await rt.save();
    expect(rt.top()).toContain('More than none.');
  });

  it('never stops a save for a value the store still fills in', async () => {
    const t = world(
      { a: { type: 'text' }, nr: { type: 'text', autoNumber: { prefix: 'I-' } } },
      { 'NOT ISBLANK(nr)': 'number' },
    );
    const rt = await show(t, { sections: [['a']] });
    await rt.save();
    expect(rt.rt.creates).toHaveLength(1);
  });
});

describe('QU05.7: a refusal of the server', () => {
  const w = world(
    { a: { type: 'number' }, company: { type: 'reference', targetTypeId: OTHER, indexed: true } },
    { 'company.name = "Acme"': 'Only Acme.' },
  );
  const [rule] = w.plans.rules;
  if (rule) rule.fieldId = w.at('a');
  const refusal = (
    code: string,
    ruleId: string | undefined,
    path = '',
  ): Partial<BlockDataError> => ({
    code: 'VALIDATION',
    issues: [{ path, code, ...(ruleId ? { ruleId } : {}) }],
  });

  it('shows the message of the rule named by ruleId and keeps the input', async () => {
    const rt = await show(w, { sections: [['a']] });
    await rt.type('a', '5');
    rt.ref.refuse = refusal('rule_failed', rule?.id, w.at('a'));
    await rt.save();
    expect(rt.messages('a')).toEqual(['Only Acme.']);
    expect(rt.input('a').value).toBe('5');
    expect(document.activeElement).toBe(rt.input('a'));
    expect(rt.q('[data-slot="form-error"]')).toBeNull();
    // The browser cannot decide this rule: its message stays through an edit, until the next save.
    await rt.type('a', '6');
    expect(rt.messages('a')).toEqual(['Only Acme.']);
    rt.ref.refuse = null;
    await rt.save();
    expect(rt.messages('a')).toEqual([]);
    expect(rt.sent()).toEqual({ a: 6 });
  });

  it('says rule_error with the message of the rule', async () => {
    const rt = await show(w, { sections: [['a']] });
    rt.ref.refuse = refusal('rule_error', rule?.id);
    await rt.save();
    expect(rt.messages('a')).toEqual([
      'This rule could not be checked, so the record was not saved: Only Acme.',
    ]);
  });

  it('gives the general text for a rule the plans do not hold', async () => {
    const rt = await show(w, { sections: [['a']] });
    rt.ref.refuse = refusal('rule_failed', id(999));
    await rt.save();
    expect(rt.top()).toEqual([
      'A rule of this record type does not hold, so the record was not saved.',
    ]);
  });

  it('leaves another refusal to the form', async () => {
    const rt = await show(w, { sections: [['a']] });
    rt.ref.refuse = { code: 'VALIDATION', issues: [{ path: w.at('a'), code: 'too_long' }] };
    await rt.save();
    expect(rt.q('[data-slot="form-error"]')).not.toBeNull();
  });
});

describe('QU05.8: formula defaults in a new record’s form', () => {
  const w = world({
    source: { type: 'text' },
    note: { type: 'text', defaultValue: formula('"formula " & source') },
  });

  it('a person types: it wins over a copied, a starting value and the formula', async () => {
    const rt = await show(w, { copied: { note: 'copied' }, defaults: { note: 'start' } });
    await rt.type('note', 'typed');
    await rt.save();
    expect(rt.sent()).toEqual({ note: 'typed' });
  });

  it('a copied value wins over a starting value and the formula', async () => {
    const rt = await show(w, { copied: { note: 'copied' }, defaults: { note: 'start' } });
    expect(rt.input('note').value).toBe('copied');
    await rt.save();
    expect(rt.sent()).toEqual({ note: 'copied' });
  });

  it('a starting value wins over the formula', async () => {
    const rt = await show(w, { defaults: { note: 'start' } });
    expect(rt.input('note').value).toBe('start');
    await rt.save();
    expect(rt.sent()).toEqual({ note: 'start' });
  });

  it('the formula default stands alone, follows its inputs and is sent', async () => {
    const rt = await show(w);
    expect(rt.input('note').value).toBe('formula ');
    await rt.type('source', 'web');
    expect(rt.input('note').value).toBe('formula web');
    await rt.save();
    expect(rt.sent()).toEqual({ source: 'web', note: 'formula web' });
  });

  it('a new default takes the place of a refused input, which then stops no save', async () => {
    const n = world({
      quantity: { type: 'number' },
      twice: { type: 'number', defaultValue: formula('quantity * 2') },
    });
    const rt = await show(n);
    await rt.type('quantity', '1');
    await rt.type('twice', 'abc');
    await rt.save();
    expect(rt.rt.creates).toEqual([]);
    await rt.type('quantity', '2');
    expect(rt.input('twice').value).toBe('4');
    await rt.save();
    expect(rt.sent()).toEqual({ quantity: 2, twice: 4 });
  });

  it('a cleared default stays cleared and is sent as null', async () => {
    const rt = await show(w);
    await rt.type('note', '');
    await rt.type('source', 'web');
    expect(rt.input('note').value).toBe('');
    await rt.save();
    expect(rt.sent()).toEqual({ source: 'web', note: null });
  });

  it('a default of a field that is not on the form is left to the store', async () => {
    const rt = await show(w, { sections: [['source']] });
    await rt.type('source', 'web');
    await rt.save();
    expect(rt.sent()).toEqual({ source: 'web' });
  });
});

describe('a save that touches nothing', () => {
  const w = world({
    ...INVOICE,
    // Conditions: one that holds on a new record, one that does not.
    seen: { type: 'text', defaultValue: formula('"seen"'), showWhen: formula('ISBLANK(title)') },
    unseen: { type: 'text', defaultValue: formula('"unseen"'), showWhen: formula('title = "x"') },
    must: { type: 'number', required: true, defaultValue: formula('7') },
    active: { type: 'boolean' },
    entity: { type: 'legalEntity' },
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a new record is the one the store makes by itself', async () => {
    const rt = await show(w);
    await rt.save();
    // Only defaults the person saw are sent: nothing for the locked, the numbered, the computed
    // and the empty fields, the unit and the company, and no `null`.
    expect(rt.sent()).toStrictEqual({ note: ' by  ', day: '2026-03-04', seen: 'seen', must: 7 });
    expect(stores(w, rt.rt.creates[0]?.values ?? {})).toStrictEqual(stores(w, {}));
  });

  it('an edit sends nothing, whatever the record holds beside the form', async () => {
    const rt = await show(
      w,
      { editing: true, sections: [['title', 'quantity', 'note', 'net', 'region', 'unseen']] },
      { title: ' as it was ', quantity: 0, fee: 3, unseen: 'kept', active: false, nr: 'I-1' },
    );
    await rt.save();
    expect(rt.rt.creates).toEqual([]);
    expect(rt.rt.updates.map((u) => u.values)).toEqual([{}]);
    // One field changed: that field alone, no default over an empty one.
    await rt.type('quantity', '4');
    await rt.save();
    expect(rt.sent()).toStrictEqual({ quantity: 4 });
  });
});

describe('a field type this form does not know', () => {
  it('breaks neither the form nor the computed value', async () => {
    const w = world({
      a: { type: 'number' },
      twice: { type: 'number', computed: formula('a * 2') },
    });
    const odd = {
      id: id(901),
      key: 'odd',
      typeId: TYPE,
      type: 'somethingNew',
      name: { en: 'odd' },
    };
    w.type = { ...w.type, fields: [...w.type.fields, odd as unknown as ResolvedField] };
    const names = w.values;
    w.values = (byKey) => {
      const { odd: value, ...rest } = byKey;
      return value === undefined ? names(rest) : { ...names(rest), [odd.id]: value };
    };
    const at = w.at;
    w.at = (key) => (key === 'odd' ? odd.id : at(key));
    const rt = await show(w, { editing: true, sections: [['odd', 'a', 'twice']] }, { odd: 'x' });
    expect(rt.q(`[data-field="${odd.id}"] label`)?.textContent).toBe('odd');
    await rt.type('a', '2');
    expect(rt.output('twice')).toBe('4');
    await rt.save();
    expect(rt.rt.updates.at(-1)?.values).toEqual({ [at('a')]: 2 });
    await act(async () => {
      view.unmount();
    });
    view = mount();
    await view.render(
      <BlockRuntimeContext.Provider value={rt.rt.runtime}>
        <ComputedValue
          field={odd as unknown as ResolvedField}
          value="x"
          entry={{ value: 'y', partial: true }}
        />
      </BlockRuntimeContext.Provider>,
    );
    expect(view.host.querySelector('[data-kind="partial"]')).not.toBeNull();
  });
});
