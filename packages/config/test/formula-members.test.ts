// The members of T07D in the configuration format (docs/design/part-07.md 4.6; configuration.md
// §2.2, §2.3, §3.6, §4.2): a field's `computed`, `defaultValue`, `showWhen` and number pattern,
// a record type's `rules`. They parse within their limits, reach `toSchemaView` exactly when the
// body has them, their schema issues are reported at the field or record type they belong to, and
// a tenant's patch of a template field can change them.
import { describe, expect, it } from 'vitest';
import {
  applyOps,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigStack,
  diffBody,
  effectiveConfig,
  type FieldBody,
  isObjectPatch,
  isPatchEntry,
  type LiveObject,
  type PatchEntry,
  parseConfigDoc,
  type RecordTypeBody,
  stackIssues,
  toSchemaView,
} from '../src/index.ts';

const id = (n: string) => `0190f300-0000-7000-8000-${n.padStart(12, '0')}`;
const TEMPLATE = id('f00');
const TYPE = id('100');
const OTHER = id('200');
const name = (en: string) => ({ en });

const recordType = (n: string, key: string, more: Partial<RecordTypeBody> = {}) => ({
  id: id(n),
  kind: 'record_type' as const,
  key,
  rev: 1,
  body: { name: name(key), pluralName: name(`${key}s`), storage: 'json' as const, ...more },
});
const field = (n: string, key: string, body: Record<string, unknown>, typeId = TYPE) => ({
  id: id(n),
  kind: 'field' as const,
  key,
  rev: 1,
  body: { typeId, name: name(key), order: Number.parseInt(n, 16), ...body },
});
const rule = (n: string, check: string, more: Record<string, unknown> = {}) => ({
  id: id(n),
  check,
  message: { en: 'Not allowed', fr: 'Interdit' },
  ...more,
});
/** The fields every case reads: a number, a date and a choice of the type `deal`. */
const BASE_FIELDS = [
  field('301', 'quantity', { type: 'number' }),
  field('302', 'closed_on', { type: 'date' }),
  field('303', 'stage', { type: 'choice', options: [{ id: 'open', label: name('Open') }] }),
];
/** A template of the types `deal` (with `rules` when given) and `contact`, and the objects. */
const layerDoc = (rules: unknown[] | undefined, ...objects: unknown[]): ConfigDoc =>
  ({
    schemaVersion: 2,
    objects: [
      recordType('100', 'deal', rules === undefined ? {} : { rules: rules as never }),
      recordType('200', 'contact'),
      ...BASE_FIELDS,
      ...objects,
    ],
  }) as ConfigDoc;
const stackOf = (rules: unknown[] | undefined, ...objects: unknown[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: layerDoc(rules, ...objects) }],
  doc: { schemaVersion: 2, objects: [] },
});
const shapeIssues = (rules: unknown[] | undefined, ...objects: unknown[]) => {
  try {
    parseConfigDoc(layerDoc(rules, ...objects));
    return [];
  } catch (e) {
    if (!(e instanceof ConfigFormatError)) throw e;
    return e.issues.map((i) => ({ path: i.path, code: i.code }));
  }
};
const at = (n: string, code: string) => ({ path: `objects.${id(n)}`, code });

const COMPUTED = field('401', 'double', { type: 'number', computed: { formula: 'quantity * 2' } });
const STORED = field('402', 'twice', {
  type: 'number',
  computed: { formula: 'quantity * 2', stored: false },
});
const DEFAULTED = field('403', 'note', {
  type: 'text',
  defaultValue: { formula: '"hello"' },
  showWhen: { formula: 'quantity > 1' },
});
const NUMBERED = field('404', 'number', {
  type: 'text',
  autoNumber: { pattern: 'INV-{YYYY}-{####}', dateFieldId: id('302'), perFieldId: id('303') },
});
const RULES = [rule('901', 'quantity >= 0', { fieldId: id('301') }), rule('902', 'quantity < 9')];

describe('the bodies (§2.2, §2.3)', () => {
  it('accept every new member', () => {
    expect(shapeIssues(RULES, COMPUTED, STORED, DEFAULTED, NUMBERED)).toEqual([]);
    expect(shapeIssues([], COMPUTED)).toEqual([]);
  });

  it('accept a formula of 4,000 characters and 50 rules', () => {
    const long = `quantity + ${'1'.repeat(4000 - 'quantity + '.length)}`;
    expect(long).toHaveLength(4000);
    expect(
      shapeIssues(undefined, field('401', 'x', { type: 'number', computed: { formula: long } })),
    ).toEqual([]);
    const fifty = Array.from({ length: 50 }, (_, i) => rule(String(1000 + i), 'quantity > 0'));
    expect(shapeIssues(fifty)).toEqual([]);
  });

  const tooLong = 'x'.repeat(4001);
  it.each([
    ['a computed formula of 4,001 characters', { computed: { formula: tooLong } }],
    ['a default of 4,001 characters', { defaultValue: { formula: tooLong } }],
    ['a show-when of 4,001 characters', { showWhen: { formula: tooLong } }],
    ['an empty formula', { computed: { formula: '' } }],
    ['a computed without formula', { computed: { stored: true } }],
    ['a computed with another member', { computed: { formula: '1', mode: 'save' } }],
    ['stored that is no boolean', { computed: { formula: '1', stored: 'yes' } }],
    ['a default with another member', { defaultValue: { formula: '1', stored: true } }],
    ['a show-when that is a string', { showWhen: 'quantity > 1' }],
    ['a pattern of 61 characters', { autoNumber: { pattern: 'x'.repeat(61) } }],
    ['a dateFieldId that is no id', { autoNumber: { pattern: '{####}', dateFieldId: 'closed' } }],
    ['a perFieldId that is no id', { autoNumber: { pattern: '{####}', perFieldId: 7 } }],
  ])('refuse %s as invalid_shape', (_what, body) => {
    expect(shapeIssues(undefined, field('401', 'f', { type: 'text', ...body }))).toEqual([
      at('401', 'invalid_shape'),
    ]);
  });

  it.each([
    ['a 51st rule', Array.from({ length: 51 }, (_, i) => rule(String(1000 + i), 'quantity > 0'))],
    ['a rule check of 4,001 characters', [rule('901', 'x'.repeat(4001))]],
    ['an empty rule check', [rule('901', '')]],
    ['a rule without message', [{ id: id('901'), check: 'quantity > 0' }]],
    ['a rule message without en', [rule('901', 'quantity > 0', { message: { fr: 'Non' } })]],
    ['a rule id that is no id', [rule('901', 'quantity > 0', { id: 'r1' })]],
    ['a rule fieldId that is no id', [rule('901', 'quantity > 0', { fieldId: 'quantity' })]],
    ['a rule with another member', [rule('901', 'quantity > 0', { when: {} })]],
    ['rules that are no list', { [id('901')]: rule('901', 'quantity > 0') }],
  ])('refuse %s as invalid_shape', (_what, rules) => {
    expect(shapeIssues(rules as never)).toEqual([at('100', 'invalid_shape')]);
  });
});

describe('toSchemaView (§3.6)', () => {
  it('carries every member through', () => {
    const view = toSchemaView(
      effectiveConfig(stackOf(RULES, COMPUTED, STORED, DEFAULTED, NUMBERED)),
    );
    const deal = view.types.find((t) => t.id === TYPE);
    expect(deal?.rules).toStrictEqual([
      {
        id: id('901'),
        check: 'quantity >= 0',
        message: { en: 'Not allowed', fr: 'Interdit' },
        fieldId: id('301'),
      },
      { id: id('902'), check: 'quantity < 9', message: { en: 'Not allowed', fr: 'Interdit' } },
    ]);
    expect(deal?.fields.slice(3)).toStrictEqual([
      { id: id('401'), key: 'double', type: 'number', computed: { formula: 'quantity * 2' } },
      {
        id: id('402'),
        key: 'twice',
        type: 'number',
        computed: { formula: 'quantity * 2', stored: false },
      },
      {
        id: id('403'),
        key: 'note',
        type: 'text',
        defaultValue: { formula: '"hello"' },
        showWhen: { formula: 'quantity > 1' },
      },
      {
        id: id('404'),
        key: 'number',
        type: 'text',
        autoNumber: { pattern: 'INV-{YYYY}-{####}', dateFieldId: id('302'), perFieldId: id('303') },
      },
    ]);
  });

  it('leaves every member out where the body has none (never undefined)', () => {
    const view = toSchemaView(effectiveConfig(stackOf(undefined, COMPUTED)));
    const deal = view.types.find((t) => t.id === TYPE);
    const contact = view.types.find((t) => t.id === OTHER);
    for (const t of [deal, contact]) expect(Object.keys(t ?? {})).not.toContain('rules');
    for (const f of deal?.fields ?? []) {
      const keys = Object.keys(f);
      for (const m of ['defaultValue', 'showWhen', 'autoNumber']) expect(keys).not.toContain(m);
      if (f.id !== id('401')) expect(keys).not.toContain('computed');
      expect(Object.values(f)).not.toContain(undefined);
    }
    expect(deal?.fields.find((f) => f.id === id('401'))?.computed).toStrictEqual({
      formula: 'quantity * 2',
    });
    // An empty list of rules is a list, carried as it is.
    const empty = toSchemaView(effectiveConfig(stackOf([])));
    expect(empty.types.find((t) => t.id === TYPE)?.rules).toStrictEqual([]);
  });

  it('copies the members: the view shares no object with the body', () => {
    const effective = effectiveConfig(stackOf(RULES, COMPUTED));
    const view = toSchemaView(effective);
    const deal = view.types.find((t) => t.id === TYPE);
    const body = effective.objects.find((o) => o.id === TYPE)?.body as RecordTypeBody;
    expect(deal?.rules?.[0]).not.toBe(body.rules?.[0]);
    expect(deal?.rules?.[0]?.message).not.toBe(body.rules?.[0]?.message);
    const computed = effective.objects.find((o) => o.id === id('401'))?.body as FieldBody;
    expect(deal?.fields.find((f) => f.id === id('401'))?.computed).not.toBe(computed.computed);
  });
});

describe('stackIssues (§4.2)', () => {
  it('a sound stack with every member has no issue', () => {
    expect(stackIssues(stackOf(RULES, COMPUTED, STORED, DEFAULTED))).toEqual([]);
  });

  it('reports formula_cycle at each field of a cycle in the draft', () => {
    const tenantDoc = {
      schemaVersion: 2,
      objects: [
        field('5a1', 'x_a', { type: 'number', computed: { formula: 'x_b + 1' } }),
        field('5a2', 'x_b', { type: 'number', computed: { formula: 'x_a + 1' } }),
      ],
    } as ConfigDoc;
    const stack = { ...stackOf(undefined), doc: tenantDoc };
    expect(stackIssues(stack)).toEqual([at('5a1', 'formula_cycle'), at('5a2', 'formula_cycle')]);
  });

  it('reports a rule with an unknown fieldId as invalid_setting at the record type', () => {
    const rules = [rule('901', 'quantity > 0', { fieldId: id('999') })];
    expect(stackIssues(stackOf(rules))).toEqual([at('100', 'invalid_setting')]);
  });

  it('reports each formula code at the field or record type it belongs to', () => {
    expect(
      stackIssues(
        stackOf(
          undefined,
          field('401', 'x', { type: 'number', computed: { formula: 'quantity >' } }),
        ),
      ),
    ).toEqual([at('401', 'invalid_formula')]);
    expect(
      stackIssues(
        stackOf(
          undefined,
          field('401', 'x', { type: 'date', computed: { formula: 'quantity * 2' } }),
        ),
      ),
    ).toEqual([at('401', 'formula_type')]);
    expect(
      stackIssues(
        stackOf(undefined, field('401', 'x', { type: 'text', showWhen: { formula: 'quantity' } })),
      ),
    ).toEqual([at('401', 'formula_type')]);
    expect(stackIssues(stackOf([rule('901', 'quantity + 1')]))).toEqual([
      at('100', 'formula_type'),
    ]);
    expect(stackIssues(stackOf([rule('901', 'quantity >')]))).toEqual([
      at('100', 'invalid_formula'),
    ]);
    expect(
      stackIssues(
        stackOf(
          undefined,
          field('401', 'x', {
            type: 'number',
            required: true,
            computed: { formula: 'quantity * 2' },
          }),
        ),
      ),
    ).toEqual([at('401', 'invalid_setting')]);
  });

  it('reports too_many_formulas at the record type and needs_index at the field', () => {
    const many = Array.from({ length: 101 }, (_, i) =>
      field(String(0x600 + i), `x${i}`, { type: 'text', showWhen: { formula: 'quantity > 1' } }),
    );
    expect(stackIssues(stackOf(undefined, ...many))).toEqual([at('100', 'too_many_formulas')]);

    // `contact.deal` is a reference that is not indexed; a stored path through it needs an index.
    const reference = field('501', 'deal', { type: 'reference', targetTypeId: TYPE }, OTHER);
    const path = field(
      '502',
      'deal_quantity',
      { type: 'number', computed: { formula: 'deal.quantity', stored: true } },
      OTHER,
    );
    expect(stackIssues(stackOf(undefined, reference, path))).toEqual([at('502', 'needs_index')]);
    const indexed = { ...reference, body: { ...reference.body, indexed: true } };
    expect(stackIssues(stackOf(undefined, indexed, path))).toEqual([]);
  });
});

describe('patches (T04 units)', () => {
  const live = (stack: ConfigStack, n: string) =>
    effectiveConfig(stack).objects.find((o) => o.id === id(n)) as LiveObject;
  const patchEntry = (n: string, kind: string, key: string, patch: unknown): PatchEntry =>
    ({ id: id(n), kind, key, rev: 2, base: { layer: TEMPLATE, rev: 1 }, patch }) as PatchEntry;

  it('a patch entry changing computed applies', () => {
    const patch = { set: { '/computed': { formula: 'quantity * 3', stored: false } } };
    expect(isObjectPatch('field', patch)).toBe(true);
    const stack: ConfigStack = {
      ...stackOf(undefined, COMPUTED),
      doc: {
        schemaVersion: 2,
        objects: [patchEntry('401', 'field', 'double', patch)],
      } as ConfigDoc,
    };
    expect(stackIssues(stack)).toEqual([]);
    expect((live(stack, '401').body as FieldBody).computed).toEqual({
      formula: 'quantity * 3',
      stored: false,
    });
    const view = toSchemaView(effectiveConfig(stack));
    const double = view.types.find((t) => t.id === TYPE)?.fields.find((f) => f.id === id('401'));
    expect(double?.computed).toStrictEqual({ formula: 'quantity * 3', stored: false });
  });

  it('a patch can unset a member and set defaultValue, showWhen and rules', () => {
    const fieldPatch = {
      set: { '/defaultValue': { formula: '2' }, '/showWhen': { formula: 'quantity > 0' } },
      unset: ['/computed'],
    };
    const typePatch = { set: { '/rules': [rule('903', 'quantity > 1')] } };
    expect(isObjectPatch('field', fieldPatch)).toBe(true);
    expect(isObjectPatch('record_type', typePatch)).toBe(true);
    const stack: ConfigStack = {
      ...stackOf(RULES, COMPUTED),
      doc: {
        schemaVersion: 2,
        objects: [
          patchEntry('100', 'record_type', 'deal', typePatch),
          patchEntry('401', 'field', 'double', fieldPatch),
        ],
      } as ConfigDoc,
    };
    expect(stackIssues(stack)).toEqual([]);
    const body = live(stack, '401').body as FieldBody;
    expect(body.computed).toBeUndefined();
    expect(body.defaultValue).toEqual({ formula: '2' });
    expect(body.showWhen).toEqual({ formula: 'quantity > 0' });
    expect((live(stack, '100').body as RecordTypeBody).rules).toEqual([
      rule('903', 'quantity > 1'),
    ]);
  });

  it('an update of a template field through applyOps is stored as a patch of the member', () => {
    const before = COMPUTED.body as unknown as FieldBody;
    const after = { ...before, computed: { formula: 'quantity * 4' } };
    expect(diffBody('field', before, after)).toEqual({
      set: { '/computed': { formula: 'quantity * 4' } },
    });
    const stack = stackOf(RULES, COMPUTED);
    const doc = applyOps(
      { owner: 'tenant', layers: stack.layers, base: stack.doc, doc: stack.doc, patches: true },
      [
        { op: 'update', id: id('401'), body: after },
        {
          op: 'update',
          id: TYPE,
          body: { ...recordType('100', 'deal').body, rules: [rule('904', 'quantity > 2')] },
        },
      ],
    );
    expect(doc.objects.every(isPatchEntry)).toBe(true);
    const next = { layers: stack.layers, doc };
    expect(stackIssues(next)).toEqual([]);
    const view = toSchemaView(effectiveConfig(next));
    const deal = view.types.find((t) => t.id === TYPE);
    expect(deal?.fields.find((f) => f.id === id('401'))?.computed).toStrictEqual({
      formula: 'quantity * 4',
    });
    expect(deal?.rules).toStrictEqual([
      { id: id('904'), check: 'quantity > 2', message: { en: 'Not allowed', fr: 'Interdit' } },
    ]);
  });
});
