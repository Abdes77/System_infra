// `config.resolved` without computed fields over hidden inputs (step T07DS15; configuration.md
// §5.5, §5.8; permissions.md §3.10; docs/design/part-07.md 2.25). `resolveConfig` makes the held
// roles' policy effective before the record types are resolved: for a role that may not see an
// input, the computed field over it (directly, two computed fields deep, through a `via` to a
// hidden target field, as a rollup over a hidden measure, as a `job` field whose source type the
// role may not read) is in no `fields` list and no string of `recordTypes` names the hidden field;
// every listed computed field is `readonly: true`, for the administrator too; a default, a
// show-when condition and a rule over the hidden field are left out and those over visible fields
// kept; a `when` naming a hidden computed field is `opaque`. A stack without formulas resolves to
// what `buildAccessPolicy` alone gives, equal arguments give deep-equal results, and no argument
// is changed.
import { buildAccessPolicy } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  type ConfigInput,
  type ConfigObject,
  type ResolvedConfig,
  type ResolvedRecordType,
  resolveConfig,
} from '../src/index.ts';

const id = (n: string): string => `0190f715-0000-7000-8000-${n.padStart(12, '0')}`;
const TEMPLATE = id('f00');
const USER = id('f99');

const DEAL = id('100');
const ITEM = id('200');
const LINE = id('300');
const CUSTOMER = id('400');

const F = {
  price: id('101'),
  qty: id('102'),
  total: id('103'),
  double: id('104'),
  deep: id('105'),
  item: id('106'),
  itemSecret: id('107'),
  linesSum: id('108'),
  customer: id('109'),
  country: id('10a'),
  qty2: id('10b'),
  dHidden: id('10c'),
  dVisible: id('10d'),
  sHidden: id('10e'),
  sVisible: id('10f'),
  secret: id('201'),
  itemName: id('202'),
  lineDeal: id('301'),
  amount: id('302'),
  countryOf: id('401'),
};
const R = { hidden: id('150'), visible: id('151'), atHidden: id('152') };
const ROLE = { clerk: id('500'), admin: id('501') };

const name = (en: string) => ({ en });
const recordType = (typeId: string, key: string, more: Record<string, unknown> = {}) =>
  ({
    id: typeId,
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: name(key), pluralName: name(`${key}s`), storage: 'json', ...more },
  }) as ConfigObject;
const field = (fieldId: string, typeId: string, key: string, body: Record<string, unknown>) =>
  ({
    id: fieldId,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: name(key), order: Number.parseInt(fieldId.slice(-4), 16), ...body },
  }) as ConfigObject;
const computed = (formula: string, stored?: boolean) => ({
  type: 'number',
  computed: stored === undefined ? { formula } : { formula, stored },
});

const ALL = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const gt = (fieldId: string) => ({
  v: 1,
  root: { op: 'gt', left: { field: fieldId }, right: { value: 0 } },
});
/** The clerk: may not see the price, an item's secret, a line's amount, nor read customers. */
const clerk = {
  id: ROLE.clerk,
  kind: 'role',
  key: 'clerk',
  rev: 1,
  body: {
    name: name('clerk'),
    grants: {},
    rules: {
      [DEAL]: {
        read: { allow: true },
        create: { allow: true },
        // A condition on a hidden computed field, and one on a visible field.
        update: { allow: true, when: gt(F.total) },
        delete: { allow: true, when: gt(F.qty) },
        fields: { [F.price]: 'hidden' },
      },
      [ITEM]: { read: { allow: true }, fields: { [F.secret]: 'hidden' } },
      [LINE]: { read: { allow: true }, fields: { [F.amount]: 'hidden' } },
    },
  },
} as ConfigObject;
const admin = {
  id: ROLE.admin,
  kind: 'role',
  key: 'admin',
  rev: 1,
  body: {
    name: name('admin'),
    grants: { customize: true },
    rules: { [DEAL]: ALL, [ITEM]: ALL, [LINE]: ALL, [CUSTOMER]: ALL },
  },
} as ConfigObject;

const rule = (ruleId: string, check: string, fieldId?: string) => ({
  id: ruleId,
  check,
  message: name(`rule ${check}`),
  ...(fieldId === undefined ? {} : { fieldId }),
});

/** The objects of the stack with formulas. */
const formulaObjects = (): ConfigObject[] => [
  recordType(DEAL, 'deal', {
    rules: [
      rule(R.hidden, 'price >= 0'),
      rule(R.visible, 'qty >= 0'),
      // A rule over a visible field, shown at the hidden price: kept, without its `fieldId`.
      rule(R.atHidden, 'qty < 1000', F.price),
    ],
  }),
  recordType(ITEM, 'item', { labelFieldId: F.itemName }),
  recordType(LINE, 'line'),
  recordType(CUSTOMER, 'customer'),
  field(F.price, DEAL, 'price', { type: 'number' }),
  field(F.qty, DEAL, 'qty', { type: 'number' }),
  field(F.total, DEAL, 'total', computed('price * qty')),
  field(F.double, DEAL, 'double', computed('total * 2')),
  field(F.deep, DEAL, 'deep', computed('double + 1')),
  field(F.item, DEAL, 'item', { type: 'reference', targetTypeId: ITEM }),
  field(F.itemSecret, DEAL, 'item_secret', computed('item.secret')),
  field(F.linesSum, DEAL, 'lines_sum', computed('SUM(line.amount)')),
  field(F.customer, DEAL, 'customer', { type: 'reference', targetTypeId: CUSTOMER }),
  field(F.country, DEAL, 'country', {
    type: 'text',
    computed: { formula: 'customer.country', stored: true },
  }),
  field(F.qty2, DEAL, 'qty2', computed('qty * 2')),
  field(F.dHidden, DEAL, 'd_hidden', { type: 'number', defaultValue: { formula: 'price + 1' } }),
  field(F.dVisible, DEAL, 'd_visible', { type: 'number', defaultValue: { formula: 'qty + 1' } }),
  field(F.sHidden, DEAL, 's_hidden', { type: 'text', showWhen: { formula: 'price > 1' } }),
  field(F.sVisible, DEAL, 's_visible', { type: 'text', showWhen: { formula: 'qty > 1' } }),
  field(F.secret, ITEM, 'secret', { type: 'number' }),
  field(F.itemName, ITEM, 'item_name', { type: 'text' }),
  field(F.lineDeal, LINE, 'deal', { type: 'reference', targetTypeId: DEAL, indexed: true }),
  field(F.amount, LINE, 'amount', { type: 'number' }),
  field(F.countryOf, CUSTOMER, 'country', { type: 'text' }),
  clerk,
  admin,
];

const inputOf = (objects: ConfigObject[]): ConfigInput => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects } }],
  doc: { schemaVersion: 2, objects: [] },
  features: ['core'],
});

const resolve = (roles: string[], input = inputOf(formulaObjects())): ResolvedConfig =>
  resolveConfig(input, roles, { id: USER });
const typeOf = (r: ResolvedConfig, typeId: string): ResolvedRecordType => {
  const type = r.recordTypes.find((t) => t.id === typeId);
  if (type === undefined) throw new Error(`type ${typeId} is not resolved`);
  return type;
};
const fieldIds = (t: ResolvedRecordType) => t.fields.map((f) => f.id);

/** The computed fields of the clerk over a hidden input, with how they reach it. */
const HIDDEN_COMPUTED: [string, string][] = [
  ['direct (price * qty)', F.total],
  ['one computed field deep (total * 2)', F.double],
  ['two computed fields deep (double + 1)', F.deep],
  ['a via to a hidden target field (item.secret)', F.itemSecret],
  ['a rollup over a hidden measure (SUM(line.amount))', F.linesSum],
  ['a job field whose source type the role may not read (customer.country)', F.country],
];

describe('resolveConfig with computed fields (configuration.md §5.5, §5.8)', () => {
  it.each(HIDDEN_COMPUTED)(
    'the computed field over a hidden input, %s, is in no field list',
    (_how, fieldId) => {
      const r = resolve([ROLE.clerk]);
      for (const type of r.recordTypes) expect(fieldIds(type)).not.toContain(fieldId);
      expect(JSON.stringify(r.recordTypes)).not.toContain(fieldId);
    },
  );

  it('no string of recordTypes names a hidden field, and the visible fields stay', () => {
    const r = resolve([ROLE.clerk]);
    const text = JSON.stringify(r.recordTypes);
    for (const hidden of [F.price, F.secret, F.amount, F.countryOf]) {
      expect(text, hidden).not.toContain(hidden);
    }
    // No formula text of a hidden input either.
    for (const formula of ['price', 'item.secret', 'line.amount', 'customer.country']) {
      expect(text, formula).not.toContain(formula);
    }
    expect(r.recordTypes.map((t) => t.id).sort()).toEqual([DEAL, ITEM, LINE].sort());
    expect(fieldIds(typeOf(r, DEAL))).toEqual([
      F.qty,
      F.item,
      F.customer,
      F.qty2,
      F.dVisible,
      F.sHidden,
      F.sVisible,
    ]);
  });

  it('every listed computed field is read-only, for every role, the administrator included', () => {
    const clerkView = resolve([ROLE.clerk]);
    expect(typeOf(clerkView, DEAL).fields.find((f) => f.id === F.qty2)).toMatchObject({
      readonly: true,
      computed: { formula: 'qty * 2' },
    });
    const adminView = resolve([ROLE.admin]);
    const deal = typeOf(adminView, DEAL);
    const listed = deal.fields.filter((f) => f.computed !== undefined);
    expect(listed.map((f) => f.id)).toEqual([
      F.total,
      F.double,
      F.deep,
      F.itemSecret,
      F.linesSum,
      F.country,
      F.qty2,
    ]);
    for (const f of listed) expect(f.readonly, f.key).toBe(true);
    // A field without a formula stays writable for the administrator.
    expect(deal.fields.find((f) => f.id === F.price)?.readonly).toBe(false);
    for (const view of [clerkView, adminView]) {
      for (const type of view.recordTypes) {
        for (const f of type.fields) if (f.computed !== undefined) expect(f.readonly).toBe(true);
      }
    }
  });

  it('a field with a default, a show-when condition and a rule over the hidden field are left out; those over visible fields are kept', () => {
    const deal = typeOf(resolve([ROLE.clerk]), DEAL);
    const byId = new Map(deal.fields.map((f) => [f.id, f]));
    // Not its default alone: a record starts with a copy of the hidden value in it, so the whole
    // field is hidden (permissions.md §3.10; review finding F2a).
    expect(byId.has(F.dHidden)).toBe(false);
    expect(byId.get(F.dVisible)?.defaultValue).toEqual({ formula: 'qty + 1' });
    expect(byId.get(F.sHidden)?.showWhen).toBeUndefined();
    expect(byId.get(F.sHidden)).toMatchObject({ key: 's_hidden', type: 'text' });
    expect(byId.get(F.sVisible)?.showWhen).toEqual({ formula: 'qty > 1' });
    expect(deal.rules).toEqual([rule(R.visible, 'qty >= 0'), rule(R.atHidden, 'qty < 1000')]);

    // The administrator sees all of them as stored.
    const whole = typeOf(resolve([ROLE.admin]), DEAL);
    const all = new Map(whole.fields.map((f) => [f.id, f]));
    expect(all.get(F.dHidden)?.defaultValue).toEqual({ formula: 'price + 1' });
    expect(all.get(F.sHidden)?.showWhen).toEqual({ formula: 'price > 1' });
    expect(whole.rules).toEqual([
      rule(R.hidden, 'price >= 0'),
      rule(R.visible, 'qty >= 0'),
      rule(R.atHidden, 'qty < 1000', F.price),
    ]);
  });

  it('a when naming a hidden computed field is opaque; one naming a visible field is sent', () => {
    const deal = typeOf(resolve([ROLE.clerk]), DEAL);
    expect(deal.access.update).toEqual({ allow: true, opaque: true });
    expect(deal.access.delete).toEqual({ allow: true, when: gt(F.qty) });
    expect(deal.access.read).toEqual({ allow: true });
  });

  it('a stack without formulas gives the result of buildAccessPolicy alone', () => {
    const plain = formulaObjects()
      .filter((o) => o.kind !== 'field' || !('computed' in (o.body as object)))
      .map((o) => {
        if (o.kind === 'record_type') {
          const { rules: _rules, ...body } = o.body as Record<string, unknown>;
          return { ...o, body } as ConfigObject;
        }
        if (o.kind !== 'field') return o;
        const { defaultValue: _d, showWhen: _s, ...body } = o.body as Record<string, unknown>;
        return { ...o, body } as ConfigObject;
      })
      // The clerk's update condition named the computed total; here it names the price.
      .map((o) =>
        o.id === ROLE.clerk
          ? (JSON.parse(JSON.stringify(o).replaceAll(F.total, F.price)) as ConfigObject)
          : o,
      );
    const input = inputOf(plain);
    for (const roleId of [ROLE.clerk, ROLE.admin]) {
      const r = resolveConfig(input, [roleId], { id: USER });
      const role = plain.find((o) => o.id === roleId) as ConfigObject;
      const policy = buildAccessPolicy(
        [{ id: roleId, ...(role.body as { grants: never; rules: never }) }],
        { id: USER },
      );
      for (const type of r.recordTypes) {
        const p = policy.types[type.id];
        expect(p, type.key).toBeDefined();
        const hidden = new Set(p?.hidden);
        const readonly = new Set(p?.readonly);
        const expected = plain
          .filter((o) => o.kind === 'field' && (o.body as { typeId: string }).typeId === type.id)
          .filter((o) => !hidden.has(o.id))
          .map((o) => [o.id, readonly.has(o.id)]);
        expect(type.fields.map((f) => [f.id, f.readonly])).toEqual(expected);
      }
    }
    // The clerk's update condition names the hidden price: opaque, as before this step.
    const clerkDeal = typeOf(resolveConfig(input, [ROLE.clerk], { id: USER }), DEAL);
    expect(clerkDeal.access.update).toEqual({ allow: true, opaque: true });
    expect(clerkDeal.fields.map((f) => f.id)).not.toContain(F.price);
  });

  it('equal arguments give deep-equal results, and no argument is changed', () => {
    const input = inputOf(formulaObjects());
    const before = structuredClone(input);
    const roles = [ROLE.clerk];
    const user = { id: USER };
    const first = resolveConfig(input, roles, user);
    const second = resolveConfig(inputOf(formulaObjects()), [ROLE.clerk], { id: USER });
    expect(second).toEqual(first);
    expect(resolveConfig(input, roles, user)).toEqual(first);
    expect(input).toEqual(before);
    expect(roles).toEqual([ROLE.clerk]);
    expect(user).toEqual({ id: USER });
    // Changing the result changes nothing of the next one.
    typeOf(first, DEAL).fields.length = 0;
    expect(resolveConfig(input, roles, user)).toEqual(second);
  });
});

// T07D close: a number pattern dated by, or counted per, a field hidden from the user
// (`autoNumber.dateFieldId`, `perFieldId`; records.md §3.1) shows parts of that field's value in
// the number. The number field is hidden from that user exactly like a computed field over a hidden
// input (permissions.md §3.10), so neither the hidden field's id nor the number reaches the browser.
const INV = id('600');
const N = {
  issued: id('601'),
  due: id('602'),
  region: id('603'),
  byIssued: id('604'),
  byRegion: id('605'),
  byDue: id('606'),
  plain: id('607'),
  numLen: id('608'),
};
const NROLE = { noDate: id('650'), noRegion: id('651'), admin: id('652') };
const invRole = (roleId: string, key: string, fields: Record<string, string>) =>
  ({
    id: roleId,
    kind: 'role',
    key,
    rev: 1,
    body: { name: name(key), grants: {}, rules: { [INV]: { ...ALL, fields } } },
  }) as ConfigObject;
/** A stack whose only formula-like settings are number patterns; `more` adds objects. */
const numberObjects = (more: ConfigObject[] = []): ConfigObject[] => [
  recordType(INV, 'invoice'),
  field(N.issued, INV, 'issued', { type: 'date' }),
  field(N.due, INV, 'due', { type: 'date' }),
  field(N.region, INV, 'region', {
    type: 'choice',
    options: [
      { id: 'north', label: name('North') },
      { id: 'south', label: name('South') },
    ],
  }),
  field(N.byIssued, INV, 'by_issued', {
    type: 'text',
    autoNumber: { pattern: 'INV-{YYYY}-{MM}-{seq:4}', dateFieldId: N.issued },
  }),
  field(N.byRegion, INV, 'by_region', {
    type: 'text',
    autoNumber: { pattern: 'R-{seq:4}', perFieldId: N.region },
  }),
  field(N.byDue, INV, 'by_due', {
    type: 'text',
    autoNumber: { pattern: 'D-{YYYY}-{seq:4}', dateFieldId: N.due },
  }),
  field(N.plain, INV, 'plain', { type: 'text', autoNumber: { pattern: 'P-{YYYY}-{seq:4}' } }),
  invRole(NROLE.noDate, 'no_date', { [N.issued]: 'hidden' }),
  invRole(NROLE.noRegion, 'no_region', { [N.region]: 'hidden' }),
  {
    id: NROLE.admin,
    kind: 'role',
    key: 'inv_admin',
    rev: 1,
    body: { name: name('inv_admin'), grants: { customize: true }, rules: { [INV]: ALL } },
  } as ConfigObject,
  ...more,
];

describe('resolveConfig with number patterns over hidden fields (T07D close)', () => {
  it('a number dated by a hidden date field is in no field list, and no string names the date field', () => {
    const r = resolve([NROLE.noDate], inputOf(numberObjects()));
    const inv = typeOf(r, INV);
    expect(fieldIds(inv)).toEqual([N.due, N.region, N.byRegion, N.byDue, N.plain]);
    const text = JSON.stringify(r.recordTypes);
    for (const gone of [N.issued, N.byIssued]) expect(text, gone).not.toContain(gone);
    // The numbers over visible fields keep their pattern as stored.
    expect(inv.fields.find((f) => f.id === N.byDue)?.autoNumber).toEqual({
      pattern: 'D-{YYYY}-{seq:4}',
      dateFieldId: N.due,
    });
    expect(inv.fields.find((f) => f.id === N.byRegion)?.autoNumber).toEqual({
      pattern: 'R-{seq:4}',
      perFieldId: N.region,
    });
  });

  it('a number counted per a hidden field is in no field list, and no string names that field', () => {
    const r = resolve([NROLE.noRegion], inputOf(numberObjects()));
    const inv = typeOf(r, INV);
    expect(fieldIds(inv)).toEqual([N.issued, N.due, N.byIssued, N.byDue, N.plain]);
    const text = JSON.stringify(r.recordTypes);
    for (const gone of [N.region, N.byRegion]) expect(text, gone).not.toContain(gone);
  });

  it('the administrator sees every number field with its pattern as stored', () => {
    const inv = typeOf(resolve([NROLE.admin], inputOf(numberObjects())), INV);
    expect(fieldIds(inv)).toEqual([
      N.issued,
      N.due,
      N.region,
      N.byIssued,
      N.byRegion,
      N.byDue,
      N.plain,
    ]);
    expect(inv.fields.find((f) => f.id === N.byIssued)).toMatchObject({
      readonly: false,
      autoNumber: { pattern: 'INV-{YYYY}-{MM}-{seq:4}', dateFieldId: N.issued },
    });
  });

  it('a computed field over a number hidden in turn is hidden too; one over a visible number is kept', () => {
    const more = [
      field(N.numLen, INV, 'num_len', computed('LEN(by_issued)')),
      field(id('609'), INV, 'due_len', computed('LEN(by_due)')),
    ];
    const hiddenView = typeOf(resolve([NROLE.noDate], inputOf(numberObjects(more))), INV);
    expect(fieldIds(hiddenView)).not.toContain(N.numLen);
    expect(JSON.stringify(hiddenView)).not.toContain(N.numLen);
    expect(fieldIds(hiddenView)).toContain(id('609'));
    const regionView = typeOf(resolve([NROLE.noRegion], inputOf(numberObjects(more))), INV);
    expect(fieldIds(regionView)).toEqual(expect.arrayContaining([N.byIssued, N.numLen]));
  });
});
