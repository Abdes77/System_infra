// T12DS01 (docs/design/part-12.md 2.12; configuration.md §2.3, §3.6; records.md §3.1): a field
// body may carry 1 to 20 classification tags, each once and of the shape `TAG_PATTERN` (built in
// or the tenant's own); anything else is `invalid_shape` at the object. `toSchemaView` carries a
// field's effective tags, sorted, exactly when it has any: a plain field its own, a computed field
// its own plus those of every field its formula reads (own record, reference path, rollup,
// computed chain), and every tag of the schema when its formula does not plan. A schema without
// tags is not planned for it (K3). Pure: no database.
import { BUILT_IN_TAGS, FIELD_TAGS_MAX, type FieldDef, TAG_PATTERN } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { formulaParses } from '../../records/src/formula/plans.ts';
import {
  type ConfigDoc,
  ConfigFormatError,
  type ConfigStack,
  effectiveConfig,
  parseConfigDoc,
  stackIssues,
  toSchemaView,
} from '../src/index.ts';

const id = (n: string) => `0190f312-0000-7000-8000-${n.padStart(12, '0')}`;
const TEMPLATE = id('f00');
const INVOICE = id('100');
const COMPANY = id('200');
const LINE = id('300');
const name = (en: string) => ({ en });

const recordType = (n: string, key: string) => ({
  id: id(n),
  kind: 'record_type' as const,
  key,
  rev: 1,
  body: { name: name(key), pluralName: name(`${key}s`), storage: 'json' as const },
});
const field = (n: string, key: string, typeId: string, body: Record<string, unknown>) => ({
  id: id(n),
  kind: 'field' as const,
  key,
  rev: 1,
  body: { typeId, name: name(key), order: Number.parseInt(n, 16), ...body },
});
const computed = (n: string, key: string, type: string, formula: string, more = {}) =>
  field(n, key, INVOICE, { type, computed: { formula }, ...more });

/** Invoices point at a company; invoice lines point back at the invoice. */
const BASE = [
  recordType('100', 'invoice'),
  recordType('200', 'company'),
  recordType('300', 'invoice_line'),
  field('201', 'company_name', COMPANY, { type: 'text' }),
  field('202', 'note', COMPANY, { type: 'text', tags: ['secret'] }),
  field('203', 'bank', COMPANY, { type: 'text', tags: ['financial', 'personal'] }),
  field('101', 'customer', INVOICE, {
    type: 'reference',
    targetTypeId: COMPANY,
    indexed: true,
    tags: ['crm_link'],
  }),
  field('102', 'quantity', INVOICE, { type: 'number' }),
  field('103', 'title', INVOICE, { type: 'text', tags: ['personal', 'audit'] }),
  field('301', 'invoice', LINE, {
    type: 'reference',
    targetTypeId: INVOICE,
    indexed: true,
    tags: ['line_link'],
  }),
  field('302', 'amount', LINE, { type: 'number', tags: ['financial'] }),
  field('303', 'kind', LINE, { type: 'text', tags: ['pricing'] }),
  field('304', 'plain', LINE, { type: 'number' }),
];

const docOf = (objects: unknown[]): ConfigDoc => ({ schemaVersion: 2, objects }) as ConfigDoc;
const stackOf = (...objects: unknown[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: docOf([...BASE, ...objects]) }],
  doc: docOf([]),
});
const fieldsOf = (stack: ConfigStack): Map<string, FieldDef> =>
  new Map(
    toSchemaView(effectiveConfig(stack))
      .types.flatMap((t) => t.fields)
      .map((f) => [f.id, f]),
  );
const tagsOf = (stack: ConfigStack, n: string) => fieldsOf(stack).get(id(n))?.tags;

/** The shape issues of a document holding one extra field with these tags. */
function shapeIssues(tags: unknown): { path: string; code: string }[] {
  try {
    parseConfigDoc(docOf([...BASE, field('190', 'tagged', INVOICE, { type: 'text', tags })]));
    return [];
  } catch (e) {
    if (!(e instanceof ConfigFormatError)) throw e;
    return e.issues.map((i) => ({ path: i.path, code: i.code }));
  }
}
const REFUSED = [{ path: `objects.${id('190')}`, code: 'invalid_shape' }];
const tagN = (n: number) => `tag_${String(n).padStart(2, '0')}`;

describe('the tags of a field body (§2.3)', () => {
  it('the built-in tags and the limits', () => {
    expect(BUILT_IN_TAGS).toEqual(['personal', 'financial', 'secret']);
    expect(FIELD_TAGS_MAX).toBe(20);
    for (const tag of BUILT_IN_TAGS) expect(TAG_PATTERN.test(tag)).toBe(true);
  });

  it('accepts 20 tags and refuses 21', () => {
    const twenty = Array.from({ length: FIELD_TAGS_MAX }, (_, i) => tagN(i));
    expect(shapeIssues(twenty)).toEqual([]);
    expect(shapeIssues([...twenty, tagN(20)])).toEqual(REFUSED);
  });

  it('refuses a duplicate tag and an empty list', () => {
    expect(shapeIssues(['secret', 'personal', 'secret'])).toEqual(REFUSED);
    expect(shapeIssues([])).toEqual(REFUSED);
  });

  it('refuses a tag that does not match the pattern', () => {
    for (const bad of [
      'Secret',
      '1secret',
      '_secret',
      'se-cret',
      'sécret',
      '',
      `a${'b'.repeat(40)}`,
      7,
      null,
    ]) {
      expect(shapeIssues([bad]), String(bad)).toEqual(REFUSED);
    }
    expect(shapeIssues('secret')).toEqual(REFUSED);
    expect(shapeIssues(null)).toEqual(REFUSED);
    // The longest tag of the pattern is 40 characters.
    expect(shapeIssues([`a${'b'.repeat(39)}`])).toEqual([]);
  });

  it('accepts the built-in tags and a tenant tag of the same shape', () => {
    expect(shapeIssues([...BUILT_IN_TAGS])).toEqual([]);
    expect(shapeIssues(['payroll_2026', 'hr'])).toEqual([]);
    expect(stackIssues(stackOf())).toEqual([]);
  });
});

describe('toSchemaView carries the effective tags (§3.6)', () => {
  it('a plain field carries its own tags, sorted; a field without tags has no member', () => {
    const fields = fieldsOf(stackOf());
    expect(fields.get(id('203'))?.tags).toEqual(['financial', 'personal']);
    expect(fields.get(id('103'))?.tags).toEqual(['audit', 'personal']);
    expect(fields.get(id('102'))).not.toHaveProperty('tags');
    expect(fields.get(id('201'))).not.toHaveProperty('tags');
    expect(fields.get(id('102'))).toStrictEqual({ id: id('102'), key: 'quantity', type: 'number' });
  });

  it('a computed field over fields of its own record: its own tags and theirs', () => {
    const stack = stackOf(
      computed('150', 'c_own', 'text', 'title & quantity', { tags: ['zeta'] }),
      computed('151', 'c_untagged', 'number', 'quantity * 2'),
    );
    expect(stackIssues(stack)).toEqual([]);
    expect(tagsOf(stack, '150')).toEqual(['audit', 'personal', 'zeta']);
    expect(fieldsOf(stack).get(id('151'))).not.toHaveProperty('tags');
  });

  it('a computed field through a reference path: the reference walked and the field reached', () => {
    const stack = stackOf(computed('152', 'c_via', 'text', 'customer.note'));
    expect(stackIssues(stack)).toEqual([]);
    expect(tagsOf(stack, '152')).toEqual(['crm_link', 'secret']);
  });

  it('a computed field over a rollup: the reference walked back, the measure and the condition', () => {
    const stack = stackOf(
      computed('153', 'c_sum', 'number', 'SUM(invoice_line.amount WHERE kind = "x")'),
      computed('154', 'c_count', 'number', 'COUNT(invoice_line WHERE plain > 1)'),
    );
    expect(stackIssues(stack)).toEqual([]);
    expect(tagsOf(stack, '153')).toEqual(['financial', 'line_link', 'pricing']);
    expect(tagsOf(stack, '154')).toEqual(['line_link']);
  });

  it('a computed chain at any depth, across record types, is a fixpoint', () => {
    const stack = stackOf(
      field('204', 'c_company', COMPANY, { type: 'text', computed: { formula: 'bank & ""' } }),
      computed('155', 'c_one', 'text', 'customer.c_company'),
      computed('156', 'c_two', 'text', 'c_one & ""', { tags: ['own'] }),
      computed('157', 'c_three', 'text', 'c_two & c_one'),
    );
    expect(stackIssues(stack)).toEqual([]);
    expect(tagsOf(stack, '204')).toEqual(['financial', 'personal']);
    expect(tagsOf(stack, '155')).toEqual(['crm_link', 'financial', 'personal']);
    expect(tagsOf(stack, '156')).toEqual(['crm_link', 'financial', 'own', 'personal']);
    expect(tagsOf(stack, '157')).toEqual(['crm_link', 'financial', 'own', 'personal']);
  });

  it('a formula that does not plan carries every tag of the schema (fail closed)', () => {
    const stack = stackOf(
      computed('158', 'c_broken', 'number', 'no_such_field * 2'),
      computed('159', 'c_after', 'number', 'quantity + 1'),
    );
    expect(stackIssues(stack).length).toBeGreaterThan(0);
    expect(tagsOf(stack, '158')).toEqual([
      'audit',
      'crm_link',
      'financial',
      'line_link',
      'personal',
      'pricing',
      'secret',
    ]);
    expect(fieldsOf(stack).get(id('159'))).not.toHaveProperty('tags');
  });

  it('a schema in which no field has a tag is not planned for it (K3)', () => {
    const untag = (o: { body: Record<string, unknown> }) => {
      const { tags: _t, ...body } = o.body;
      return { ...o, body };
    };
    // A formula text no earlier case planned, so a plan would parse it.
    const objects = (n: number) => [
      ...BASE.map((o) => untag(o as never)),
      computed('15a', 'c_fresh', 'number', `quantity * ${n}`),
    ];
    const plain: ConfigStack = {
      layers: [{ templateId: TEMPLATE, version: 1, doc: docOf(objects(7919)) }],
      doc: docOf([]),
    };
    const before = formulaParses();
    const view = toSchemaView(effectiveConfig(plain));
    expect(formulaParses()).toBe(before);
    expect(view.types.flatMap((t) => t.fields).some((f) => 'tags' in f)).toBe(false);
    // The same schema with one tag is planned, so the count above would have moved.
    const tagged: ConfigStack = {
      layers: [
        {
          templateId: TEMPLATE,
          version: 1,
          doc: docOf([
            ...objects(7927),
            field('19f', 'flag', INVOICE, { type: 'text', tags: ['x'] }),
          ]),
        },
      ],
      doc: docOf([]),
    };
    toSchemaView(effectiveConfig(tagged));
    expect(formulaParses()).toBeGreaterThan(before);
  });
});
