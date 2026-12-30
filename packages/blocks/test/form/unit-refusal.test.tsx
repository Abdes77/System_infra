// A save the store refuses for a unit, on a form whose record type also has rules and an amount:
// the unit's sentence and a rule's stand together at their fields, and neither hides the other.
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
import type { FieldDef, RecordTypeDef, SchemaView } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { plansOf } from '../../../records/src/formula/server.ts';
import {
  BlockBoundary,
  type BlockDataError,
  BlockRuntimeContext,
  createRegistry,
  type MoneyState,
  registerStandardBlocks,
  type TypePlans,
  unitOptions,
} from '../../src';
import { formBlock } from '../../src/blocks/form/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, type FormRuntime, formRuntime, RECORD, row, setValue, wait } from './helpers.tsx';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const TITLE = id(100);
const UNIT = id(101);
const QTY = id(102);
const PRICE = id(103);
const DOUBLE = id(104);
const OSLO = id(201);
const BERGEN = id(202);
const UNIT_RULE = id(500);
const TITLE_RULE = id(501);
const UNKNOWN = 'Choose a unit of this organization.';
const ARCHIVED = 'This unit is archived. Choose an active unit.';

const FIELDS = [
  { id: TITLE, key: 'title', type: 'text' },
  { id: UNIT, key: 'unit', type: 'orgUnit' },
  { id: QTY, key: 'quantity', type: 'number' },
  { id: PRICE, key: 'price', type: 'money' },
  { id: DOUBLE, key: 'double', type: 'number', computed: { formula: 'quantity * 2' } },
] as FieldDef[];
const DEF: RecordTypeDef = {
  id: TYPE,
  key: 'item',
  storage: 'json',
  fields: FIELDS,
  rules: [
    { id: UNIT_RULE, check: 'quantity < 10', message: { en: 'Too many here' }, fieldId: UNIT },
    { id: TITLE_RULE, check: 'quantity <> 5', message: { en: 'Not five' }, fieldId: TITLE },
  ],
};
const planned = plansOf({ types: [DEF] } as SchemaView).types.get(TYPE);
const PLANS = JSON.parse(
  JSON.stringify({
    computed: Object.fromEntries(planned?.computed ?? []),
    defaults: {},
    showWhen: {},
    rules: (planned?.rules ?? []).map((r) => ({
      ...r,
      fieldId: DEF.rules?.find((d) => d.id === r.id)?.fieldId,
      message: DEF.rules?.find((d) => d.id === r.id)?.message,
    })),
  }),
) as TypePlans;
const allow = { allow: true };
const type = {
  ...DEF,
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  fields: FIELDS.map((f, order) => ({
    ...f,
    typeId: TYPE,
    name: { en: f.key },
    order,
  })) as unknown as ResolvedField[],
  access: { read: allow, create: allow, update: allow, delete: allow },
} as unknown as ResolvedRecordType;

const units = unitOptions(
  [
    { id: OSLO, parentId: null, name: { en: 'Oslo' }, archived: false },
    { id: BERGEN, parentId: null, name: { en: 'Bergen' }, archived: false },
  ],
  'en',
);
const unitIssue = (code = 'unknown_org_unit') => ({ path: UNIT, code });
const ruleIssue = (ruleId: string, path: string) => ({ path, code: 'rule_failed', ruleId });

let view: Mounted;
let rt: FormRuntime;
let refuse: Partial<BlockDataError> | null;
let asked: unknown[];

beforeAll(async () => {
  await formBlock.component();
});
beforeEach(() => {
  view = mount();
  refuse = null;
  asked = [];
});
afterEach(() => view.unmount());

async function show(mode: 'create' | 'edit' = 'edit') {
  rt = formRuntime({ type });
  rt.server.row = {
    ...row(7),
    typeId: TYPE,
    values: { [TITLE]: 'Stored', [UNIT]: OSLO, [QTY]: 2 },
  };
  const own = rt.runtime.useAction();
  const actions = {
    ...own,
    createRecord: async (typeId: string, values: never) => {
      asked.push(values);
      if (refuse) throw Object.assign(new Error('refused'), refuse);
      return own.createRecord(typeId, values);
    },
    updateRecord: async (typeId: string, recordId: string, version: number, values: never) => {
      asked.push(values);
      if (refuse) throw Object.assign(new Error('refused'), refuse);
      return own.updateRecord(typeId, recordId, version, values);
    },
  };
  rt.runtime.useAction = () => actions as ReturnType<typeof rt.runtime.useAction>;
  rt.runtime.orgUnits = { useUnits: () => ({ status: 'success', units, refetch: () => {} }) };
  const money: MoneyState = {
    status: 'ready',
    context: { entities: [], defaultEntityId: null, baseCurrency: 'NOK', currencies: ['NOK'] },
    rates: null,
  };
  rt.runtime.useMoney = () => money;
  rt.runtime.formulas = {
    usePlans: () => PLANS,
    useComputed: () => ({ values: {}, loading: false, error: null }),
  };
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const settings = {
    typeId: TYPE,
    mode,
    ...(mode === 'edit' ? { recordId: { var: 'page.item' } } : {}),
    sections: [{ fields: [TITLE, UNIT, QTY, PRICE, DOUBLE] }],
  };
  const node = { id: id(900), type: 'form', v: 1, settings } as BlockNode;
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 300 && !input(TITLE); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector<HTMLElement>(sel);
const input = (field: string) => q(`[data-field="${field}"] input`) as HTMLInputElement;
const refused = () => q(`[data-field="${UNIT}"] [data-slot="field-refused"]`);
const rule = (field: string) => q(`[data-field="${field}"] [data-slot="field-rule"]`);
const formError = () => q('[data-slot="form-error"]');
const save = () => click(q('button[type="submit"]'));
const button = (name: string) =>
  [...view.host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
/** What the control of a field is described by, as it is read out. */
const described = (field: string) =>
  (input(field).getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((ref) => document.getElementById(ref)?.textContent);
async function pickBergen() {
  await act(async () => input(UNIT).focus());
  const option = [...view.host.querySelectorAll('[role="option"]')].find((o) =>
    o.textContent?.includes('Bergen'),
  );
  await click(option);
}

describe('a save refused for a unit, a rule or both', () => {
  it('plans both rules', () => {
    expect(PLANS.rules.map((r) => r.id)).toEqual([UNIT_RULE, TITLE_RULE]);
  });

  it.each([
    ['unknown_org_unit', UNKNOWN],
    ['archived_org_unit', ARCHIVED],
  ])('%s alone: at its field and above the form', async (code, sentence) => {
    await show();
    await setValue(input(TITLE), 'Typed');
    refuse = { code: 'VALIDATION', issues: [unitIssue(code)] };
    await save();
    expect(refused()?.textContent).toBe(sentence);
    expect(described(UNIT)).toEqual([sentence]);
    expect(formError()).not.toBeNull();
    expect(rule(UNIT)).toBeNull();
    expect(input(TITLE).value).toBe('Typed');
  });

  it('a rule alone: no word about the unit, the focus at the field of the rule', async () => {
    await show();
    await setValue(input(QTY), '3');
    refuse = { code: 'VALIDATION', issues: [ruleIssue(TITLE_RULE, TITLE)] };
    await save();
    expect(rule(TITLE)?.textContent).toBe('Not five');
    expect(refused()).toBeNull();
    expect(described(UNIT)).toEqual([]);
    expect(formError()).toBeNull();
    expect(document.activeElement).toBe(input(TITLE));
  });

  it('both in one answer: each at its field, the unit described by both, nothing typed is lost', async () => {
    await show();
    await setValue(input(QTY), '3');
    await setValue(input(PRICE), '12.50');
    refuse = {
      code: 'VALIDATION',
      issues: [unitIssue(), ruleIssue(UNIT_RULE, UNIT), ruleIssue(TITLE_RULE, TITLE)],
    };
    await save();
    expect(refused()?.textContent).toBe(UNKNOWN);
    expect(rule(UNIT)?.textContent).toBe('Too many here');
    expect(rule(TITLE)?.textContent).toBe('Not five');
    expect(described(UNIT)).toEqual(['Too many here', UNKNOWN]);
    expect(formError()).toBeNull();
    expect(document.activeElement).toBe(input(TITLE));
    expect(input(QTY).value).toBe('3');
    expect(input(PRICE).value).toContain('12.50');

    // The next save sends the same again, now accepted: no message is left.
    refuse = null;
    await save();
    expect(asked).toHaveLength(2);
    expect(asked[1]).toEqual(asked[0]);
    expect(asked[0]).toMatchObject({ [QTY]: 3, [PRICE]: { amount: 1250, currency: 'NOK' } });
    expect(refused()).toBeNull();
    expect(described(UNIT)).toEqual([]);
  });

  it('a rule broken after the refusal joins it; another unit takes only the refusal away', async () => {
    await show();
    await setValue(input(TITLE), 'Typed');
    refuse = { code: 'VALIDATION', issues: [unitIssue()] };
    await save();
    await setValue(input(QTY), '12');
    await save();
    // The browser's own verdict: nothing was sent, and the unit is still the refused one.
    expect(asked).toHaveLength(1);
    expect(described(UNIT)).toEqual(['Too many here', UNKNOWN]);
    await pickBergen();
    expect(refused()).toBeNull();
    expect(described(UNIT)).toEqual(['Too many here']);
    refuse = null;
    await setValue(input(QTY), '4');
    await save();
    expect(asked[1]).toEqual({ [TITLE]: 'Typed', [QTY]: 4, [UNIT]: BERGEN });
  });

  it('an edit of another field keeps the mark; cancel takes it, and an untouched save sends nothing', async () => {
    await show();
    await setValue(input(TITLE), 'Typed');
    refuse = { code: 'VALIDATION', issues: [unitIssue()] };
    await save();
    await setValue(input(QTY), '3');
    expect(refused()?.textContent).toBe(UNKNOWN);
    expect(formError()).toBeNull();
    await click(button('Cancel'));
    expect(refused()).toBeNull();
    expect(described(UNIT)).toEqual([]);
    expect(input(TITLE).value).toBe('Stored');
    q('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(0);
    expect(asked).toHaveLength(1);
  });

  it('a conflict after the refusal, then reload: no mark is left', async () => {
    await show();
    await setValue(input(TITLE), 'Typed');
    refuse = { code: 'VALIDATION', issues: [unitIssue(), ruleIssue(UNIT_RULE, UNIT)] };
    await save();
    expect(described(UNIT)).toHaveLength(2);
    refuse = { code: 'CONFLICT', current: { ...row(7), id: RECORD, typeId: TYPE, version: 9 } };
    await save();
    await click(button('Reload'));
    expect(refused()).toBeNull();
    expect(described(UNIT)).toEqual([]);
    expect(rt.refetch).toHaveBeenCalled();
  });

  it('a new record: the same two messages, and the typed values stay', async () => {
    await show('create');
    await setValue(input(TITLE), 'New');
    await setValue(input(QTY), '3');
    await pickBergen();
    refuse = { code: 'VALIDATION', issues: [unitIssue(), ruleIssue(UNIT_RULE, UNIT)] };
    await save();
    expect(asked).toEqual([{ [TITLE]: 'New', [QTY]: 3, [UNIT]: BERGEN }]);
    expect(described(UNIT)).toEqual(['Too many here', UNKNOWN]);
    expect(input(TITLE).value).toBe('New');
    expect(q('[data-slot="unit-selected"]')?.textContent).toBe('Bergen');
  });
});
