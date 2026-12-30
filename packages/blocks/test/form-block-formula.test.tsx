// The formulas of a record type on the real form block: live values, defaults, conditions and
// rules (docs/design/part-07.md 4.7). The store's own functions work on what the block sends.
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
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
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConfigObject, resolveConfig } from '../../config/src/index.ts';
import { plansOf } from '../../records/src/formula/server.ts';
import { dropLocked } from '../../records/src/store/access.ts';
import { applyDefaults, computeStored, dropComputed } from '../../records/src/store/computed.ts';
import { dropNumbered, withoutNumberedRequired } from '../../records/src/store/numbering.ts';
import {
  BlockBoundary,
  type BlockDataError,
  type BlockRegistry,
  BlockRuntimeContext,
  type ComputedState,
  createRegistry,
  type MoneyState,
  registerStandardBlocks,
  type TypePlans,
} from '../src';
import { formBlock } from '../src/blocks/form/definition.ts';
import { type Mounted, mount } from './contract/helpers.tsx';
import { click, type FormRuntime, formRuntime, RECORD, setValue, wait } from './form/helpers.tsx';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const OTHER = id(2);
const SOURCE = id(3);
const USER = '0190a2c4-0000-7000-8000-0000000000ff';
const NOW = new Date('2026-03-04T10:30:00.000Z');

type Field = Partial<FieldDef> & { type: string; readonly?: true };
const formula = (text: string) => ({ formula: text });

/** A record type of `fields` (by key) and `rules` (text to message), with its published plans. */
function world(fields: Record<string, Field>, rules: Record<string, string> = {}) {
  const keys = Object.keys(fields);
  const at = (key: string) => {
    if (!keys.includes(key)) throw new Error(`no field ${key}`);
    return id(100 + keys.indexOf(key));
  };
  const defs = Object.entries(fields).map(([key, { readonly: _, ...body }]) => ({
    id: at(key),
    key,
    ...body,
  })) as FieldDef[];
  const ruleDefs: RecordRuleDef[] = Object.entries(rules).map(([check, message], i) => ({
    id: id(500 + i),
    check,
    message: { en: message },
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
  const count = (member: 'computed' | 'defaultValue' | 'showWhen') =>
    defs.filter((f) => f[member] !== undefined).length;
  // Every formula of a test plans: a mistake in one would silently test nothing.
  expect([
    planned?.computed.size ?? 0,
    planned?.defaults.size ?? 0,
    planned?.showWhen.size ?? 0,
    planned?.rules.length ?? 0,
  ]).toEqual([count('computed'), count('defaultValue'), count('showWhen'), ruleDefs.length]);
  const plans = JSON.parse(
    JSON.stringify({
      computed: Object.fromEntries(planned?.computed ?? []),
      defaults: Object.fromEntries(planned?.defaults ?? []),
      showWhen: Object.fromEntries(planned?.showWhen ?? []),
      rules: (planned?.rules ?? []).map((r, i) => ({ ...r, message: ruleDefs[i]?.message })),
    }),
  ) as TypePlans;
  const allow = { allow: true };
  const type = {
    ...def,
    name: { en: 'Invoice' },
    pluralName: { en: 'Invoices' },
    fields: defs.map((f, order) => ({
      ...f,
      typeId: TYPE,
      name: { en: f.key },
      order,
      readonly: fields[f.key]?.readonly === true,
    })) as unknown as ResolvedField[],
    access: { read: allow, create: allow, update: allow, delete: allow },
  } as unknown as ResolvedRecordType;
  return {
    schema,
    type,
    def,
    plans,
    at,
    values: <V,>(byKey: Record<string, V>): Record<string, V> =>
      Object.fromEntries(Object.entries(byKey).map(([k, v]) => [at(k), v])),
    keys: <V,>(byId: Record<string, V>): Record<string, V> =>
      Object.fromEntries(
        Object.entries(byId).map(([k, v]) => [keys[Number(k.slice(-3)) - 100], v]),
      ),
  };
}
type World = ReturnType<typeof world>;

const newRow = (values: Values, more: Partial<RecordRow> = {}): RecordRow => ({
  id: RECORD,
  typeId: TYPE,
  ownerId: USER,
  createdAt: NOW.toISOString(),
  createdBy: USER,
  updatedAt: NOW.toISOString(),
  updatedBy: USER,
  version: 1,
  values,
  ...more,
});

/** The store's own create up to the computed values (store/write.ts), without unit and number. */
function stores(w: World, sent: ValuesPatch) {
  const ctx = { schema: w.schema, now: () => new Date(), actor: { userId: USER } };
  const locked = new Set(w.type.fields.filter((f) => f.readonly).map((f) => f.id));
  const filled = applyDefaults(
    ctx,
    w.def,
    dropComputed(w.def, dropNumbered(w.def, dropLocked(sent, locked))),
    { id: RECORD },
  );
  const { values, issues } = validateValues(withoutNumberedRequired(w.def), filled, 'create');
  const computed = computeStored(ctx, w.def, newRow(values as Values));
  return { values: w.keys(values), computed: w.keys(computed), issues };
}

interface Options {
  editing?: boolean;
  sections?: string[][];
  defaults?: Record<string, string | number | boolean>;
  copied?: Record<string, unknown>;
  /** False: the form is left as it is while its evaluation code loads. */
  waits?: false;
}

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;
let current: { w: World; options: Options };
/** What the fake runtime answers; a test changes it and renders again. */
let state: {
  plans: TypePlans | null;
  computed: ComputedState;
  source: { status: 'pending' | 'success' | 'error'; row: RecordRow | null };
  money: MoneyState | null;
  refuse: Partial<BlockDataError> | null;
  asked: (readonly string[])[];
};

beforeAll(async () => {
  await formBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  state = {
    plans: null,
    computed: { values: {}, loading: false, error: null },
    source: { status: 'success', row: null },
    money: null,
    refuse: null,
    asked: [],
  };
});
afterEach(() => {
  view.unmount();
  vi.useRealTimers();
});

async function render() {
  const { w, options } = current;
  const all = w.type.fields.map((f) => f.key);
  const settings = {
    typeId: TYPE,
    ...(options.editing
      ? { mode: 'edit', recordId: { var: 'page.item' } }
      : {
          mode: 'create',
          defaults: Object.entries(options.defaults ?? {}).map(([key, value]) => ({
            field: w.at(key),
            from: { value },
          })),
          ...(options.copied
            ? {
                copyFrom: [
                  {
                    typeId: SOURCE,
                    recordId: { var: 'page.deal' },
                    fields: Object.keys(options.copied).map((k) => ({
                      from: w.at(k),
                      to: w.at(k),
                    })),
                  },
                ],
              }
            : {}),
        }),
    sections: (options.sections ?? [all]).map((keys) => ({ fields: keys.map(w.at) })),
  };
  const node = { id: id(900), type: 'form', v: 1, settings } as BlockNode;
  await view.render(
    <BlockRuntimeContext.Provider value={{ ...rt.runtime }}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
}

async function show(w: World, options: Options = {}, record?: Record<string, unknown>) {
  current = { w, options };
  state.plans = w.plans;
  if (options.copied) state.source.row = newRow(w.values(options.copied) as Values);
  rt = formRuntime({ type: w.type, page: { item: RECORD, deal: id(700) } });
  if (record) rt.server.row = newRow(w.values(record) as Values);
  const own = rt.runtime.useRecord;
  rt.runtime.useRecord = (typeId, recordId) =>
    typeId === SOURCE && recordId
      ? { ...state.source, error: null, refetch: () => {} }
      : own(typeId, recordId);
  const actions = rt.runtime.useAction();
  const refusing = <A extends unknown[], T>(write: (...a: A) => Promise<T>) => {
    return async (...a: A) => {
      if (state.refuse) throw Object.assign(new Error('refused'), state.refuse);
      return write(...a);
    };
  };
  const wrapped = {
    ...actions,
    createRecord: refusing(actions.createRecord),
    updateRecord: refusing(actions.updateRecord),
  };
  rt.runtime.useAction = () => wrapped;
  rt.runtime.formulas = {
    usePlans: () => state.plans,
    useComputed: (_typeId, ids) => {
      state.asked.push(ids);
      return state.computed;
    },
  };
  if (state.money) rt.runtime.useMoney = () => state.money as MoneyState;
  await render();
  if (options.waits !== false) await settled();
}

/** Until the evaluation code is there; a source still being read holds the form back as well. */
async function settled() {
  const reading = state.source.status === 'pending';
  const loading = () => !saveButton() || (saveButton().textContent === 'Loading…' && !reading);
  for (let i = 0; i < 300 && loading(); i++) await wait(10);
}

const q = (selector: string) => view.host.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...view.host.querySelectorAll<HTMLElement>(selector)];
const at = (key: string) => `[data-field="${current.w.at(key)}"]`;
const input = (key: string) => q(`${at(key)} :is(input, select)`) as HTMLInputElement;
const output = (key: string) => q(`${at(key)} output`)?.textContent ?? undefined;
const type = (key: string, value: string) => setValue(input(key), value);
const saveButton = () => q('button[type="submit"]') as HTMLButtonElement;
const save = () => click(saveButton());
const messages = (key: string, slot = 'field-rule') =>
  all(`${at(key)} [data-slot="${slot}"]`).map((m) => m.textContent);
const top = () => all('[data-slot="form-rules"] li').map((m) => m.textContent);
const saves = () => rt.creates.length + rt.updates.length;
/** The values of the last save, by field key. */
const sent = () => current.w.keys((rt.creates.at(-1) ?? rt.updates.at(-1))?.values ?? {});
const money = (amount: number, currency = 'EUR') => ({ amount, currency });
const AFTER = 'Calculated after saving';
const EDIT = { editing: true };

// First: the module of the formulas is loaded once and then kept.
describe('QU05.9: a form whose type has no plans', () => {
  it('behaves as before and loads no evaluation code; until that is there nothing is saved', async () => {
    const loads = vi.fn();
    let open = () => {};
    const gate = new Promise<void>((done) => {
      open = done;
    });
    vi.doMock('../src/blocks/form/formula.ts', async (original) => {
      loads();
      await gate;
      return original();
    });
    try {
      const w = world({
        a: { type: 'number' },
        twice: { type: 'number', computed: formula('a * 2') },
      });
      const plain = world({ a: { type: 'number' }, b: { type: 'text' } });
      await show({ ...plain, plans: null as unknown as TypePlans });
      await type('a', '4');
      await save();
      expect(sent()).toEqual({ a: 4 });
      expect(loads).not.toHaveBeenCalled();
      view.unmount();

      view = mount();
      await show(w, { waits: false });
      for (let i = 0; i < 300 && loads.mock.calls.length === 0; i++) await wait(10);
      expect(loads).toHaveBeenCalled();
      expect(q('[data-field]')).toBeNull();
      expect(view.host.textContent).toContain('Loading…');
      expect(saveButton().disabled).toBe(true);
      q('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await wait(0);
      expect(rt.creates).toEqual([]);
      open();
      await settled();
      await type('a', '4');
      expect(output('twice')).toBe('8');
    } finally {
      open();
      vi.doUnmock('../src/blocks/form/formula.ts');
    }
  });
});

describe('QU05.1: live values of `save` fields', () => {
  const w = world({
    gross: { type: 'number', computed: formula('net * 2') },
    net: { type: 'number', computed: formula('quantity * 10 - discount') },
    quantity: { type: 'number' },
    discount: { type: 'number', defaultValue: formula('quantity / 4') },
    nr: { type: 'text', autoNumber: { prefix: 'I-' } },
    code: { type: 'text', computed: formula('nr & "!"') },
  });

  it('equal what the store computes from what the block sends, over 20 new records', async () => {
    await show(w);
    expect(output('code')).toBe(AFTER);
    expect(input('net')).toBeNull();
    const plain = (key: string) => {
      const text = output(key) ?? '';
      return text === '—' ? null : Number(text.replaceAll(',', ''));
    };
    for (let n = 1; n <= 20; n++) {
      await type('quantity', String((n * 7) % 13));
      if (n % 3 === 0) await type('discount', String(n / 4));
      if (n % 5 === 0) await type('discount', '');
      const shown = { net: plain('net'), gross: plain('gross') };
      await save();
      expect(rt.creates, `record ${n}`).toHaveLength(n);
      expect(Object.keys(sent()).sort()).toEqual(['discount', 'quantity']);
      const { computed } = stores(w, rt.creates.at(-1)?.values ?? {});
      expect(shown, `record ${n}`).toEqual({ net: computed.net, gross: computed.gross });
    }
  });

  it('in edit mode: the saved value until an edit, then the live one, never sent', async () => {
    await show(w, EDIT, { quantity: 1, discount: 0, net: 10, gross: 20, nr: 'I-1' });
    expect(output('net')).toBe('10');
    await type('quantity', '4');
    expect([output('net'), output('gross'), output('code')]).toEqual(['40', '80', 'I-1!']);
    await save();
    expect(sent()).toEqual({ quantity: 4 });
  });
});

describe('QU05.2: an evaluation error', () => {
  const w = world({
    a: { type: 'number' },
    b: { type: 'number' },
    x: { type: 'money' },
    y: { type: 'money' },
    ratio: { type: 'number', computed: formula('a / b') },
    sum: { type: 'money', computed: formula('x + y') },
  });

  it('shows the empty value with its mark and text, and stops no save', async () => {
    await show(w);
    await type('a', '1');
    await type('b', '0');
    expect(q(`${at('ratio')} [data-kind="error"]`)).not.toBeNull();
    expect(messages('ratio', 'field-computed-error')).toEqual(['The formula divides by zero.']);
    await save();
    expect(sent()).toEqual({ a: 1, b: 0 });
  });

  it('currency_mix stops the save, found in the browser or refused by the server', async () => {
    const mix = 'The formula mixes two currencies; amounts must be in the same currency.';
    await show(w, { copied: { x: money(100), y: money(100, 'USD') } });
    await save();
    expect(rt.creates).toEqual([]);
    expect(messages('sum', 'field-computed-error')).toEqual([mix]);
    view.unmount();

    view = mount();
    state.refuse = { code: 'VALIDATION', issues: [{ path: w.at('sum'), code: 'currency_mix' }] };
    await show(w);
    await type('a', '1');
    await save();
    expect(messages('sum', 'field-computed-error')).toEqual([mix]);
    expect(q('[data-slot="form-error"]')).toBeNull();
    state.refuse = null;
    await save();
    expect(rt.creates).toEqual([]);
    await type('a', '2');
    await save();
    expect(sent()).toEqual({ a: 2 });
  });
});

describe('QU05.3: `read` and `job` fields', () => {
  const w = world({
    company: { type: 'reference', targetTypeId: OTHER, indexed: true },
    note: { type: 'text' },
    read: { type: 'text', computed: formula('company.name') },
    job: { type: 'text', computed: { formula: 'company.name', stored: true } },
  });
  const sections = [['note', 'read', 'job']];
  const answer = (fields: Record<string, unknown>, error: BlockDataError | null = null) => {
    state.computed = {
      values: { [RECORD]: w.values(fields) } as ComputedState['values'],
      loading: false,
      error,
    };
    return render();
  };
  const acme = { read: { value: 'Acme', partial: true } };

  it('say "Calculated after saving" in a new record and ask nothing', async () => {
    await show(w, { sections });
    expect([output('read'), output('job')]).toEqual([AFTER, AFTER]);
    expect(state.asked.flat()).toEqual([]);
  });

  it('show the saved record’s value; a finished job field is read again, under edits too', async () => {
    await show(w, { ...EDIT, sections }, { job: 'Old', note: 'n' });
    expect(state.asked.at(-1)).toEqual([RECORD]);
    await answer({ ...acme, job: { value: 'Old', partial: false, stale: true } });
    await type('note', 'edited');
    expect(output('read')).toContain('Acme');
    expect(q(`${at('job')} [data-kind="stale"]`)).not.toBeNull();
    expect(rt.refetch).not.toHaveBeenCalled();
    await answer(acme);
    expect(rt.refetch).toHaveBeenCalledTimes(1);
    rt.server.row = newRow(w.values({ job: 'New', note: 'theirs' }), { version: 2 });
    await render();
    expect(output('job')).toBe('New');
    expect(input('note').value).toBe('edited');
    await save();
    expect(rt.updates).toMatchObject([
      { expectedVersion: 1, values: { [w.at('note')]: 'edited' } },
    ]);
  });

  it('a refused read takes the values away, and a later fault does not bring them back', async () => {
    await show(w, { ...EDIT, sections }, { note: 'n' });
    await answer(acme);
    expect(output('read')).toContain('Acme');
    // The runtime keeps its last answer beside the error.
    await answer(acme, { code: 'FORBIDDEN', message: 'x' });
    expect(output('read')).not.toContain('Acme');
    await answer(acme, { code: 'INTERNAL_SERVER_ERROR', message: 'x' });
    expect(output('read')).not.toContain('Acme');
    await answer(acme);
    expect(output('read')).toContain('Acme');
  });
});

describe('QU05.4: a field whose condition is not true', () => {
  const w = world({
    kind: { type: 'text' },
    detail: { type: 'text', showWhen: formula('kind = "other"') },
    size: { type: 'number', showWhen: formula('kind = "other"') },
  });
  const sections = [['detail', 'size'], ['kind']];

  it('is not drawn, keeps its value, is sent, and the section below keeps its input', async () => {
    await show(w, { sections });
    expect(input('detail')).toBeNull();
    const kind = input('kind');
    kind.focus();
    await type('kind', 'other');
    expect(q('[data-slot="form-changes"]')?.textContent).toBe('Shown: detail, size');
    await type('detail', 'Why');
    await type('kind', 'x');
    expect(input('detail')).toBeNull();
    expect(input('kind')).toBe(kind);
    expect(document.activeElement).toBe(kind);
    await type('kind', 'other');
    expect(input('detail').value).toBe('Why');
    await type('kind', 'x');
    await save();
    expect(sent()).toEqual({ kind: 'x', detail: 'Why' });
  });

  it('takes its refused text with it: that keeps nobody from saving, nor when it is back', async () => {
    await show(w, { ...EDIT, sections }, { kind: 'other', size: 3 });
    await type('size', 'abc');
    await save();
    expect(rt.updates).toEqual([]);
    await type('kind', 'x');
    expect(input('size')).toBeNull();
    await type('kind', 'other');
    expect(input('size').value).toBe('3');
    await type('kind', 'y');
    await save();
    expect(sent()).toEqual({ kind: 'y' });
  });
});

describe('QU05.5: a required field without a value', () => {
  it('is drawn whatever its condition says, but for a company the store fills', async () => {
    const w = world({
      kind: { type: 'text' },
      reason: { type: 'text', required: true, showWhen: formula('kind = "other"') },
      entity: { type: 'legalEntity', required: true, showWhen: formula('kind = "other"') },
    });
    await show(w);
    expect(input('entity')).toBeNull();
    await type('reason', 'because');
    expect(input('reason')).not.toBeNull();
    await type('kind', 'x');
    expect(input('reason')).toBeNull();
    await save();
    expect(sent()).toEqual({ kind: 'x', reason: 'because' });
  });
});

describe('QU05.6: rules on Save', () => {
  const w = world(
    { quantity: { type: 'number' }, title: { type: 'text' }, more: { type: 'number' } },
    { 'quantity > 0': 'More than none.', 'title = "ok"': 'Title must be ok.', 'more > 1': 'More.' },
  );
  for (const [i, key] of ['quantity', undefined, 'more'].entries()) {
    const rule = w.plans.rules[i];
    if (rule && key) rule.fieldId = w.at(key);
  }

  it('shows them at the field, or at the top without one, sends nothing, follows edits', async () => {
    await show(w, { sections: [['title', 'quantity']], defaults: { more: 1 } });
    await type('title', 'no');
    await type('quantity', '0');
    expect(messages('quantity')).toEqual([]);
    await save();
    expect(rt.creates).toEqual([]);
    expect(messages('quantity')).toEqual(['More than none.']);
    // `more` is not on the form.
    expect(top()).toEqual(['Title must be ok.', 'More.']);
    const rule = q(`${at('quantity')} [data-slot="field-rule"]`);
    expect(input('quantity').getAttribute('aria-describedby')).toBe(rule?.id);
    expect(document.activeElement).toBe(input('quantity'));
    await type('quantity', '2');
    await type('title', 'ok');
    expect([messages('quantity'), top()]).toEqual([[], ['More.']]);
  });

  it('never stops a save for a value the store still fills in', async () => {
    const t = world(
      {
        a: { type: 'text' },
        nr: { type: 'text', autoNumber: { prefix: 'I-' } },
        // Its default is there, but reads something this person may not see: no plan came.
        odd: { type: 'number', defaultValue: formula('1') },
      },
      { 'NOT ISBLANK(nr)': 'number', 'odd > 0': 'odd' },
    );
    t.plans.defaults = {};
    await show(t, { sections: [['a', 'odd']] });
    await save();
    expect(rt.creates).toHaveLength(1);
    expect(sent()).toEqual({});
  });
});

describe('QU05.7: a refusal of the server', () => {
  const w = world(
    { a: { type: 'number' }, company: { type: 'reference', targetTypeId: OTHER, indexed: true } },
    { 'company.name = "Acme"': 'Only Acme.' },
  );
  const [rule] = w.plans.rules;
  if (rule) rule.fieldId = w.at('a');
  const refusal = (code: string, ruleId?: string) => ({
    code: 'VALIDATION',
    issues: [{ path: '', code, ...(ruleId ? { ruleId } : {}) }],
  });
  const sections = [['a']];

  it.each([
    ['rule_failed', 'Only Acme.'],
    ['rule_error', 'This rule could not be checked, so the record was not saved: Only Acme.'],
  ])(
    '%s: the message of the rule named, at its field, and the input is kept',
    async (code, says) => {
      await show(w, { sections });
      await type('a', '5');
      state.refuse = refusal(code, rule?.id);
      await save();
      expect(messages('a')).toEqual([says]);
      expect(input('a').value).toBe('5');
      expect(q('[data-slot="form-error"]')).toBeNull();
      expect(q('[data-slot="form-saved"]')).toBeNull();
      state.refuse = null;
      await save();
      expect(messages('a')).toEqual([]);
      expect(sent()).toEqual({ a: 5 });
    },
  );

  it('gives the general text for an unknown rule, and leaves another refusal to the form', async () => {
    await show(w, { sections });
    state.refuse = refusal('rule_failed', id(999));
    await save();
    expect(top()).toEqual([
      'A rule of this record type does not hold, so the record was not saved.',
    ]);
    state.refuse = refusal('too_long');
    await save();
    expect(top()).toEqual([]);
    expect(q('[data-slot="form-error"]')).not.toBeNull();
    // Cancel forgets a refusal.
    state.refuse = refusal('rule_failed', rule?.id);
    await save();
    expect(messages('a')).toHaveLength(1);
    await click(all('[data-slot="form-footer"] button')[0]);
    expect(messages('a')).toEqual([]);
  });
});

describe('QU05.8: the starting value of a field in a new record', () => {
  const w = world({
    source: { type: 'text' },
    note: { type: 'text', defaultValue: formula('"formula " & source') },
    fixed: { type: 'number', defaultValue: formula('5') },
  });

  it('is what was typed, then copied, then of the block, then of the formula', async () => {
    const defaults = { note: 'start' };
    const copied = { note: 'copied' };
    const steps: [Options, string | undefined, string][] = [
      [{}, undefined, 'formula'],
      [{ defaults }, undefined, 'start'],
      [{ defaults, copied }, undefined, 'copied'],
      [{ defaults, copied }, 'typed', 'typed'],
    ];
    for (const [options, typed, wins] of steps) {
      await show(w, options);
      if (typed) await type('note', typed);
      expect(input('note').value.trim()).toBe(wins);
      await save();
      expect(String(sent().note).trim()).toBe(wins);
      view.unmount();
      view = mount();
    }
  });

  it('an untouched default follows its inputs; Save waits for a source still read', async () => {
    state.source = { status: 'pending', row: null };
    current = { w, options: {} };
    await show(w, { copied: { source: 'web' } });
    state.source = { status: 'pending', row: null };
    await render();
    expect(saveButton().disabled).toBe(true);
    await save();
    expect(rt.creates).toEqual([]);
    state.source = { status: 'success', row: newRow(w.values({ source: 'web' })) };
    await render();
    expect(input('note').value).toBe('formula web');
    await type('source', 'shop');
    expect(input('note').value).toBe('formula shop');
    await save();
    expect(sent()).toEqual({ source: 'shop', note: 'formula shop', fixed: 5 });
  });

  it('an emptied one is sent as empty and stays empty, with a fixed and a worked out default', async () => {
    await show(w);
    await type('note', '');
    await type('fixed', '');
    await type('source', 'x');
    expect([input('note').value, input('fixed').value]).toEqual(['', '']);
    await save();
    expect(sent()).toStrictEqual({ source: 'x', note: null, fixed: null });
    expect(stores(w, rt.creates[0]?.values ?? {}).values).toEqual({ source: 'x' });
  });

  it('typed and emptied again is sent as empty when the browser does not know the default', async () => {
    state.plans = null;
    const plans = null as unknown as TypePlans;
    await show({ ...w, plans });
    await type('fixed', '7');
    await type('fixed', '');
    await save();
    expect(sent()).toStrictEqual({ fixed: null });
  });

  it('a rule over an emptied one stops the save: it is known to stay empty', async () => {
    const r = world({ n: { type: 'number', defaultValue: formula('5') } }, { 'n > 1': 'More.' });
    await show(r);
    await type('n', '');
    await save();
    expect(rt.creates).toEqual([]);
    expect(top()).toEqual(['More.']);
  });

  it('an emptied required field is refused in words', async () => {
    const r = world({ must: { type: 'number', required: true, defaultValue: formula('7') } });
    await show(r);
    expect(input('must').value).toBe('7');
    await type('must', '');
    await save();
    expect(rt.creates).toEqual([]);
    expect(messages('must', 'field-required')).toEqual(['This field is required.']);
  });
});

describe('a save that touches nothing', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });
  const w = world(
    {
      title: { type: 'text' },
      quantity: { type: 'number' },
      twice: { type: 'number', computed: formula('quantity * 2') },
      note: { type: 'text', defaultValue: formula('"by " & title') },
      day: { type: 'date', defaultValue: formula('TODAY()') },
      region: { type: 'text', readonly: true, defaultValue: formula('"north"') },
      nr: { type: 'text', autoNumber: { prefix: 'I-' } },
      unseen: { type: 'text', defaultValue: formula('"u"'), showWhen: formula('title = "x"') },
      must: { type: 'boolean', required: true, defaultValue: formula('TRUE') },
      active: { type: 'boolean' },
      entity: { type: 'legalEntity' },
    },
    { 'quantity < 100': 'Few.' },
  );

  it('a new record is the one the store makes by itself', async () => {
    const open = world(
      Object.fromEntries(
        Object.entries({
          title: { type: 'text' },
          note: { type: 'text', defaultValue: formula('"by " & title') },
          day: { type: 'date', defaultValue: formula('TODAY()') },
          region: { type: 'text', readonly: true, defaultValue: formula('"north"') },
          must: { type: 'boolean', required: true, defaultValue: formula('TRUE') },
          active: { type: 'boolean' },
          entity: { type: 'legalEntity' },
          unseen: { type: 'text', defaultValue: formula('"u"'), showWhen: formula('title = "x"') },
        }) as [string, Field][],
      ),
    );
    await show(open);
    await save();
    expect(Object.keys(sent()).sort()).toEqual(['day', 'must', 'note']);
    expect(stores(open, rt.creates[0]?.values ?? {})).toStrictEqual(stores(open, {}));
  });

  it('an edit writes nothing, whatever the record holds beside the form', async () => {
    await show(w, EDIT, { title: ' as it was ', quantity: 0, unseen: 'kept', nr: 'I-1' });
    await save();
    q('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(0);
    expect(saves()).toBe(0);
    await type('quantity', '4');
    await save();
    // One field changed: that field alone, no default over an empty one, no yes/no filled in.
    expect(sent()).toStrictEqual({ quantity: 4 });
  });

  it('a required yes/no nobody touched is not sent; one ticked and unticked is sent as "no"', async () => {
    const b = world({
      agreed: { type: 'boolean', required: true },
      plain: { type: 'boolean' },
    });
    await show(b);
    await save();
    expect(sent()).toStrictEqual({});
    view.unmount();

    view = mount();
    await show(b);
    await click(input('agreed'));
    await click(input('agreed'));
    await save();
    expect(sent()).toStrictEqual({ agreed: false });
  });

  it('the store’s refusal of an unanswered field is said at it and goes with the answer', async () => {
    const b = world({
      agreed: { type: 'boolean', required: true },
      title: { type: 'text' },
      off: { type: 'boolean', required: true },
    });
    await show(b, { sections: [['agreed', 'title']] });
    const required = (key: string) => ({ path: b.at(key), code: 'required' });
    state.refuse = { code: 'VALIDATION', issues: [required('agreed')] };
    await save();
    expect(messages('agreed')).toEqual(['This field is required.']);
    expect(document.activeElement).toBe(input('agreed'));
    expect(q('[data-slot="form-error"]')).toBeNull();
    await type('title', 'x');
    expect(messages('agreed')).toHaveLength(1);
    await click(input('agreed'));
    expect(messages('agreed')).toEqual([]);
    // One that is not on the form has no place to say it: the form says that nothing was saved.
    state.refuse = { code: 'VALIDATION', issues: [required('off')] };
    await save();
    expect(q('[data-slot="form-error"]')).not.toBeNull();
  });
});

describe('a required yes/no whose condition is not true', () => {
  it('is drawn once the store asks for its answer, and is sent with it', async () => {
    const b = world({
      kind: { type: 'text' },
      agreed: { type: 'boolean', required: true, showWhen: formula('kind = "a"') },
    });
    await show(b);
    await type('kind', 'b');
    expect(input('agreed')).toBeNull();
    state.refuse = {
      code: 'VALIDATION',
      issues: [{ path: b.at('agreed'), code: 'required' }],
    };
    await save();
    expect(messages('agreed')).toEqual(['This field is required.']);
    expect(document.activeElement).toBe(input('agreed'));
    await type('kind', 'c');
    await click(input('agreed'));
    state.refuse = null;
    await save();
    expect(sent()).toStrictEqual({ kind: 'c', agreed: true });
  });
});

describe('a default that reads a field hidden from the person', () => {
  const w = world(
    {
      secret: { type: 'number' },
      agreed: {
        type: 'boolean',
        required: true,
        defaultValue: formula('ISBLANK(secret)'),
      },
      level: { type: 'number', defaultValue: formula('IF(ISBLANK(secret), 7, 1)') },
      twice: { type: 'number', computed: formula('level * 2') },
      title: { type: 'text' },
    },
    {
      'agreed = TRUE': 'agreed',
      'level > 5': 'level',
      'twice > 10': 'twice',
      'title <> "no"': 'title',
    },
  );

  /** `w` as the real resolver gives it to a person who does not see `secret`. */
  function forClerk(): World {
    const object = (objectId: string, kind: string, key: string, body: object) =>
      ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
    const allow = { allow: true };
    const resolved = resolveConfig(
      {
        layers: [
          {
            templateId: id(98),
            version: 1,
            doc: {
              schemaVersion: 2,
              objects: [
                object(TYPE, 'record_type', 'invoice', {
                  name: { en: 'Invoice' },
                  pluralName: { en: 'Invoices' },
                  storage: 'json',
                  rules: w.def.rules,
                }),
                ...w.def.fields.map(({ id: fieldId, key, ...body }, order) =>
                  object(fieldId, 'field', key, {
                    typeId: TYPE,
                    name: { en: key },
                    order,
                    ...body,
                  }),
                ),
                object(id(20), 'role', 'clerk', {
                  name: { en: 'Clerk' },
                  grants: {},
                  rules: {
                    [TYPE]: {
                      read: allow,
                      create: allow,
                      update: allow,
                      delete: allow,
                      fields: { [w.at('secret')]: 'hidden' },
                    },
                  },
                }),
              ],
            },
          },
        ],
        doc: { schemaVersion: 2, objects: [] },
        features: ['core', 'records.formulas'],
      },
      [id(20)],
      { id: USER },
    );
    const seen = resolved.recordTypes.find((t) => t.id === TYPE) as ResolvedRecordType;
    // `formulas.plans` leaves out the same defaults (`visiblePlans`).
    const known = seen.fields.filter((f) => f.defaultValue !== undefined).map((f) => f.id);
    const defaults = Object.fromEntries(
      Object.entries(w.plans.defaults).filter(([fieldId]) => known.includes(fieldId)),
    );
    return { ...w, type: seen, plans: { ...w.plans, defaults } };
  }
  const sections = [['agreed', 'level', 'twice', 'title']];

  it('leaves no trace in what the browser gets: the field is hidden as what it reads is', () => {
    const { type: seen, plans } = forClerk();
    // With it goes what is calculated from it (configuration.md 5.5).
    expect(seen.fields.map((f) => f.key)).toEqual(['title']);
    expect(plans.defaults).toEqual({});
  });

  it('is never overwritten by the form, and no rule over it stops the save', async () => {
    await show(forClerk(), { sections });
    for (const key of ['agreed', 'level', 'twice']) expect(input(key), key).toBeNull();
    await save();
    expect(top()).toEqual([]);
    expect(sent()).toStrictEqual({});
    const made = stores(w, rt.creates[0]?.values ?? {});
    expect(made).toStrictEqual(stores(w, {}));
    expect(made).toMatchObject({ values: { agreed: true, level: 7 }, issues: [] });
  });

  it('a rule over what the person typed still stops the save', async () => {
    await show(forClerk(), { sections });
    await type('title', 'no');
    await save();
    expect(rt.creates).toEqual([]);
    // The rules over the hidden fields are left to the store.
    expect(top()).toEqual(['title']);
  });

  it('nor in a record that still waits on this device', async () => {
    await show(forClerk(), { ...EDIT, sections }, {});
    rt.server.row = newRow({}, { version: 0 });
    await render();
    await type('title', 'x');
    await save();
    expect(top()).toEqual([]);
    expect(sent()).toStrictEqual({ title: 'x' });
  });
});

describe('amounts whose currency is not known yet', () => {
  const w = world(
    {
      price: { type: 'money' },
      cost: { type: 'money' },
      total: { type: 'money', computed: formula('price + cost') },
      fee: { type: 'money', defaultValue: formula('ROUND(MONEY(10, "USD"), 2)') },
      size: { type: 'number' },
      share: { type: 'money', defaultValue: formula('price') },
    },
    { 'CURRENCY(price) = "EUR"': 'Euro only.', 'OR(ISBLANK(size), size < 10)': 'Too big.' },
  );
  const loading: MoneyState = { status: 'loading', context: null, rates: null };
  const answer = async (baseCurrency: string) => {
    state.money = {
      status: 'ready',
      context: { entities: [], defaultEntityId: null, baseCurrency, currencies: [baseCurrency] },
      rates: null,
    };
    await render();
    await wait(0);
  };

  it('no live value and no rule is worked out over a guessed one, then the save goes on', async () => {
    state.money = loading;
    await show(w, { copied: { cost: money(500) } });
    await type('price', '10');
    expect(output('total')).toBe(AFTER);
    await save();
    expect(saves()).toBe(0);
    expect(saveButton().textContent).toBe('Waiting for the currency…');
    expect([top(), messages('total', 'field-computed-error')]).toEqual([[], []]);
    await answer('EUR');
    expect(rt.creates).toHaveLength(1);
    expect(sent()).toEqual({
      price: money(1000),
      cost: money(500),
      fee: money(1000, 'USD'),
      share: money(1000),
    });
  });

  it('a default over a guessed one is not shown before the currency is known', async () => {
    state.money = loading;
    await show(w);
    await type('price', '10');
    expect(input('share').value).toBe('');
    expect(input('fee').value).toBe('10.00');
    await answer('EUR');
    expect(input('share').value).toBe('10.00');
  });

  it('once it is known the rules hold a waiting save back, and values are live', async () => {
    state.money = loading;
    await show(w, { copied: { cost: money(500, 'GBP') } });
    await type('price', '10');
    await save();
    await answer('GBP');
    expect(saves()).toBe(0);
    expect(top()).toEqual(['Euro only.']);
    expect(saveButton().disabled).toBe(false);
    expect(output('total')).toBe('£15.00');
  });

  it('a rule over other fields still stops a save at once', async () => {
    state.money = loading;
    await show(w);
    await type('price', '10');
    await type('size', '11');
    await save();
    expect(top()).toEqual(['Too big.']);
    expect(saveButton().textContent).toBe('Save');
  });

  it('an amount typed over a default keeps the currency of the default', async () => {
    state.money = loading;
    await show(w, { copied: { price: money(100) } });
    await type('fee', '12');
    await save();
    // Nothing is guessed: nothing to wait for.
    expect(sent().fee).toEqual(money(1200, 'USD'));
    await answer('EUR');
    await type('fee', '');
    await type('fee', '13');
    await save();
    expect(sent().fee).toEqual(money(1300, 'USD'));
  });

  it('but not of a default over a guessed amount', async () => {
    state.money = loading;
    await show(w);
    await type('price', '10');
    await type('share', '4');
    await answer('EUR');
    await save();
    expect(sent()).toMatchObject({ price: money(1000), share: money(400) });
  });

  it('an amount under a refused text that is hidden is not saved in the guessed currency', async () => {
    const h = world({
      kind: { type: 'text' },
      price: { type: 'money', showWhen: formula('kind = "a"') },
    });
    for (const known of [false, true]) {
      state.money = loading;
      await show(h);
      await type('kind', 'a');
      await type('price', '12.50');
      if (known) await answer('EUR');
      await type('price', '12.505');
      await type('kind', 'b');
      if (!known) await answer('EUR');
      await save();
      expect(sent()).toEqual({ kind: 'b' });
      view.unmount();
      view = mount();
    }
  });

  it('a field to be entered again is drawn although its condition is not true', async () => {
    const h = world({
      kind: { type: 'text' },
      price: { type: 'money', showWhen: formula('kind = "a"') },
    });
    state.money = loading;
    await show(h);
    await type('kind', 'a');
    await type('price', '12.50');
    await type('kind', 'b');
    expect(input('price')).toBeNull();
    await answer('JPY');
    expect(q(`${at('price')} [data-slot="field-enter-again"]`)).not.toBeNull();
    await save();
    expect(saves()).toBe(0);
  });
});

it('a field of a type the form does not know breaks nothing beside the formulas', async () => {
  const w = world({ a: { type: 'number' }, twice: { type: 'number', computed: formula('a * 2') } });
  const odd = {
    ...w.type.fields[0],
    id: id(102),
    key: 'odd',
    name: { en: 'odd' },
    type: 'somethingNew',
  };
  w.type.fields = [...w.type.fields, odd as unknown as ResolvedField];
  const find = w.at;
  w.at = (key) => (key === 'odd' ? id(102) : find(key));
  await show(w, EDIT, {});
  rt.server.row = newRow({ [odd.id]: 'x' });
  await render();
  expect(q(`[data-field="${odd.id}"] label`)?.textContent).toBe('odd');
  await type('a', '2');
  expect(output('twice')).toBe('4');
  await save();
  expect(sent()).toEqual({ a: 2 });
});

describe('a record type with 100 formulas', () => {
  // A chain of 60, 20 defaults and 20 conditions, with the 50 rules a type may have.
  const fields: Record<string, Field> = {
    base: { type: 'number' },
    other: { type: 'number' },
  };
  for (let n = 1; n <= 60; n += 1) {
    const before = n === 1 ? 'base' : `c${n - 1}`;
    fields[`c${n}`] = { type: 'number', computed: formula(`${before} + ${n}`) };
  }
  for (let n = 1; n <= 20; n += 1) {
    fields[`d${n}`] = { type: 'number', defaultValue: formula(`base * ${n}`) };
    fields[`s${n}`] = { type: 'text', showWhen: formula(`c60 > ${1830 + n}`) };
  }
  const rules = Object.fromEntries(
    Array.from({ length: 50 }, (_, n) => [`c60 > ${n}`, `Rule ${n}`]),
  );

  it('follows every key, and the browser and the store come to the same', async () => {
    const w = world(fields, rules);
    // A section of a form holds at most 60 fields.
    const keys = Object.keys(fields);
    await show(w, { sections: [keys.slice(0, 60), keys.slice(60)] });
    const times: number[] = [];
    for (const typed of ['1', '10', '100', '-3000']) {
      const from = performance.now();
      await type('base', typed);
      times.push(performance.now() - from);
      expect(output('c60')).toBe((Number(typed) + 1830).toLocaleString('en'));
      expect(input('d20').value).toBe(String(Number(typed) * 20));
      expect(input('s20') === null).toBe(Number(typed) <= 20);
    }
    // Far above what it takes, and far below what a formula running out of its time would cost.
    expect(Math.max(...times)).toBeLessThan(1_500);
    await save();
    expect(saves()).toBe(0);
    expect(top()).toHaveLength(50);
    await type('base', '100');
    expect(top()).toEqual([]);
    await save();
    expect(sent()).toMatchObject({ base: 100, d20: 2000 });
    expect(stores(w, w.values(sent()) as ValuesPatch).computed.c60).toBe(1930);
  });
});

describe('text that looks like something else', () => {
  const HTML = '<img src=x onerror=alert(1)><b>no</b>';
  const HEBREW = 'הסכום חייב להיות חיובי';
  const w = world(
    {
      amount: { type: 'number' },
      note: { type: 'text', showWhen: formula('amount > 5') },
      label: { type: 'text', computed: formula(`"${HTML}" & amount`) },
    },
    { 'amount > 0': HTML, 'amount > 1': HEBREW },
  );
  w.type.fields = w.type.fields.map((f) => (f.key === 'note' ? { ...f, name: { en: HTML } } : f));

  it('is shown as it is written, in a value, a name and the message of a rule', async () => {
    await show(w);
    await type('amount', '9');
    // The name of a field that appears is announced.
    expect(q('[data-slot="form-changes"]')?.textContent).toContain(HTML);
    expect(output('label')).toContain('<b>no</b>');
    await type('amount', '0');
    await save();
    expect(top()).toEqual([HTML, HEBREW]);
    expect(view.host.querySelector('img, b')).toBeNull();
  });
});
