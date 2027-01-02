// The plan: its shape and limits, one issue per fault with its code and place, and the order in
// which its objects load (design part 40, 14.3).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import {
  applyPlan,
  type IntakePlan,
  loadOrder,
  type PlanField,
  type PlanIssue,
  type PlanIssueCode,
  type PlanObject,
  planIssues,
  planSchema,
  type TargetField,
  type TargetType,
  type Transform,
} from '../src/index.ts';
import { goodPlan, goodTables, goodTargets } from './plan-samples.ts';

const COMPANIES = 0;
const PEOPLE = 1;
const DEALS = 2;

function objectAt(plan: IntakePlan, o: number): PlanObject {
  const object = plan.objects[o];
  if (!object) throw new Error(`no object ${o}`);
  return object;
}
function fieldAt(plan: IntakePlan, o: number, f: number): PlanField {
  const field = objectAt(plan, o).fields[f];
  if (!field) throw new Error(`no field ${o}.${f}`);
  return field;
}
const setTransform = (plan: IntakePlan, o: number, f: number, transform: Transform) => {
  fieldAt(plan, o, f).transform = transform;
};
const push = (plan: IntakePlan, o: number, field: Partial<PlanField> & Pick<PlanField, 'to'>) => {
  const rest: Omit<PlanField, 'to'> = {
    from: { constant: 'x' },
    transform: { kind: 'text' },
    onError: 'skip_value',
  };
  objectAt(plan, o).fields.push({ ...rest, ...field });
};
const toNew = (key: string, type: TargetField['type'] = 'text', label = 'Label') => ({
  newField: { key, type, label },
});

const issuesOf = (plan: IntakePlan, tables = goodTables(), targets = goodTargets()) =>
  planIssues(plan, { tables, targets });
const after = (change: (plan: IntakePlan) => void) => {
  const plan = goodPlan();
  change(plan);
  return issuesOf(plan);
};
const error = (path: string, code: PlanIssueCode): PlanIssue => ({ path, code, level: 'error' });
const warning = (path: string, code: PlanIssueCode): PlanIssue => ({
  path,
  code,
  level: 'warning',
});

/** A plan of bare objects; `refs` names the objects each one refers to. */
function bare(refs: Record<string, string[]>): IntakePlan {
  return {
    version: 1,
    objects: Object.entries(refs).map(([source, targets]) => ({
      source,
      target: { newType: { key: source, label: source } },
      sourceId: 'id',
      match: { by: 'link' },
      fields: targets.map((object, n) => ({
        to: toNew(`ref_${n}`, 'reference'),
        from: { column: 'id' },
        transform: { kind: 'reference', object, by: 'sourceId' },
        onError: 'skip_value',
      })),
    })),
  };
}
const bareIssues = (plan: IntakePlan) =>
  planIssues(plan, {
    tables: plan.objects.map(({ source }) => ({ name: source, columns: ['id'] })),
    targets: [],
  });

describe('a good plan', () => {
  it('good: goodPlan() passes planSchema unchanged and has no issue, no warning', () => {
    const plan = goodPlan();
    expect(planSchema.parse(plan)).toEqual(plan);
    expect(issuesOf(plan)).toEqual([]);
  });

  it('good: goodPlan() uses every transform kind', () => {
    const kinds = goodPlan().objects.flatMap(({ fields }) => fields.map((f) => f.transform.kind));
    expect(new Set(kinds).size).toBe(14);
  });

  it('good: it loads in three levels with nothing for later', () => {
    expect(loadOrder(goodPlan())).toEqual({
      levels: [['companies'], ['people'], ['deals']],
      later: [],
    });
  });
});

describe('one change, one issue', () => {
  it('code: unknown_source', () => {
    const issues = after((plan) => {
      objectAt(plan, DEALS).source = 'orders';
    });
    expect(issues).toEqual([error('objects.2.source', 'unknown_source')]);
  });

  it('code: duplicate_source', () => {
    const issues = after((plan) => {
      plan.objects.push(objectAt(goodPlan(), COMPANIES));
    });
    expect(issues).toEqual([error('objects.3.source', 'duplicate_source')]);
  });

  it('code: unknown_column', () => {
    const issues = after((plan) => {
      fieldAt(plan, PEOPLE, 0).from = { column: 'Nope' };
    });
    expect(issues).toEqual([error('objects.1.fields.0.from.column', 'unknown_column')]);
  });

  it('code: unknown_type', () => {
    const issues = after((plan) => {
      objectAt(plan, COMPANIES).target = { typeKey: 'vendor' };
    });
    expect(issues).toEqual([error('objects.0.target.typeKey', 'unknown_type')]);
  });

  it('code: unknown_field', () => {
    const issues = after((plan) => {
      fieldAt(plan, PEOPLE, 5).to = { fieldKey: 'nope' };
    });
    expect(issues).toEqual([error('objects.1.fields.5.to.fieldKey', 'unknown_field')]);
  });

  it('code: duplicate_target', () => {
    const issues = after((plan) => {
      push(plan, COMPANIES, { to: { fieldKey: 'website' }, transform: { kind: 'url' } });
    });
    expect(issues).toEqual([error('objects.0.fields.7.to.fieldKey', 'duplicate_target')]);
  });

  it('code: field_not_writable', () => {
    const issues = after((plan) => {
      push(plan, PEOPLE, {
        to: { fieldKey: 'score' },
        transform: { kind: 'number', decimal: '.' },
      });
    });
    expect(issues).toEqual([error('objects.1.fields.7.to.fieldKey', 'field_not_writable')]);
  });

  it('code: transform_not_for_type', () => {
    const issues = after((plan) => {
      setTransform(plan, PEOPLE, 5, { kind: 'text' });
    });
    expect(issues).toEqual([error('objects.1.fields.5.transform.kind', 'transform_not_for_type')]);
  });

  it('code: unknown_option', () => {
    const issues = after((plan) => {
      const map = { partner: { optionId: 'gone' } };
      setTransform(plan, COMPANIES, 5, { kind: 'multiChoice', separator: ';', map, other: 'new' });
    });
    expect(issues).toEqual([
      error('objects.0.fields.5.transform.map.0.optionId', 'unknown_option'),
    ]);
  });

  it('code: bad_format', () => {
    const issues = after((plan) => {
      setTransform(plan, PEOPLE, 4, { kind: 'date', format: 'YYYY-MM-DD' });
    });
    expect(issues).toEqual([error('objects.1.fields.4.transform.format', 'bad_format')]);
  });

  it('code: bad_zone', () => {
    const issues = after((plan) => {
      const format = 'dd/MM/yyyy HH:mm';
      setTransform(plan, DEALS, 6, { kind: 'dateTime', format, zone: 'Mars/Olympus' });
    });
    expect(issues).toEqual([error('objects.2.fields.6.transform.zone', 'bad_zone')]);
  });

  it('code: unknown_currency', () => {
    const issues = after((plan) => {
      const currency = { fixed: 'XYZ' };
      setTransform(plan, COMPANIES, 6, { kind: 'money', decimal: '.', currency });
    });
    expect(issues).toEqual([
      error('objects.0.fields.6.transform.currency.fixed', 'unknown_currency'),
    ]);
  });

  it('code: unknown_reference_object', () => {
    const issues = after((plan) => {
      setTransform(plan, DEALS, 4, { kind: 'reference', object: 'nobody', by: 'sourceId' });
    });
    expect(issues).toEqual([
      error('objects.2.fields.4.transform.object', 'unknown_reference_object'),
    ]);
  });

  it('code: reference_cycle', () => {
    const issues = after((plan) => {
      push(plan, COMPANIES, {
        to: { fieldKey: 'contact' },
        from: { column: 'Name' },
        transform: { kind: 'reference', object: 'people', by: 'sourceId' },
      });
    });
    expect(issues).toEqual([
      error('objects.0.fields.7.transform.object', 'reference_cycle'),
      error('objects.1.fields.3.transform.object', 'reference_cycle'),
    ]);
  });

  it('code: match_field_unknown', () => {
    const issues = after((plan) => {
      objectAt(plan, COMPANIES).match = { by: 'field', fieldKey: 'nope' };
    });
    expect(issues).toEqual([error('objects.0.match.fieldKey', 'match_field_unknown')]);
  });

  it('code: match_field_not_indexed', () => {
    const issues = after((plan) => {
      objectAt(plan, COMPANIES).match = { by: 'field', fieldKey: 'employees' };
    });
    expect(issues).toEqual([error('objects.0.match.fieldKey', 'match_field_not_indexed')]);
  });

  it('code: too_large', () => {
    const issues = after((plan) => {
      fieldAt(plan, DEALS, 6).to = toNew('last_call', 'dateTime', 'x'.repeat(201));
    });
    expect(issues).toEqual([error('objects.2.fields.6.to.newField.label', 'too_large')]);
  });

  it('code: required_not_mapped', () => {
    const issues = after((plan) => {
      objectAt(plan, PEOPLE).fields.splice(1, 1);
    });
    expect(issues).toEqual([warning('objects.1.target.last_name', 'required_not_mapped')]);
  });

  it('code: column_not_used', () => {
    const issues = after((plan) => {
      objectAt(plan, COMPANIES).fields.splice(1, 1);
    });
    expect(issues).toEqual([warning('objects.0.columns.2', 'column_not_used')]);
  });
});

describe('issues beside the plain cases', () => {
  it('code: unknown_column, at every member that names a column', () => {
    const issues = after((plan) => {
      objectAt(plan, COMPANIES).sourceId = 'Key';
      fieldAt(plan, DEALS, 0).from = { columns: ['Title', 'Nope'], join: ' ' };
      const currency = { column: 'Valuta' };
      setTransform(plan, DEALS, 1, { kind: 'money', decimal: ',', currency });
      const by = { column: 'Mail' };
      setTransform(plan, DEALS, 3, { kind: 'reference', object: 'people', by });
    });
    expect(issues.filter((issue) => issue.code === 'unknown_column')).toEqual([
      error('objects.0.sourceId', 'unknown_column'),
      error('objects.2.fields.0.from.columns.1', 'unknown_column'),
      error('objects.2.fields.1.transform.currency.column', 'unknown_column'),
      error('objects.2.fields.3.transform.by.column', 'unknown_column'),
    ]);
  });

  it('code: unknown_column, by sourceId to an object without one', () => {
    const issues = after((plan) => {
      delete objectAt(plan, COMPANIES).sourceId;
    });
    expect(issues).toEqual([
      warning('objects.0.columns.0', 'column_not_used'),
      error('objects.1.fields.3.transform.by', 'unknown_column'),
      error('objects.2.fields.4.transform.by', 'unknown_column'),
    ]);
  });

  it('code: column_not_used, not for a column a reference of another object names', () => {
    const issues = after((plan) => {
      objectAt(plan, PEOPLE).fields.splice(2, 1);
    });
    expect(issues).toEqual([]);
  });

  it('code: unknown_source, without the columns of the missing table', () => {
    const issues = after((plan) => {
      objectAt(plan, COMPANIES).source = 'firms';
    });
    expect(issues).toEqual([
      error('objects.0.source', 'unknown_source'),
      error('objects.1.fields.3.transform.object', 'unknown_reference_object'),
      error('objects.2.fields.4.transform.object', 'unknown_reference_object'),
    ]);
  });

  it('code: duplicate_source, once for an unknown table named twice', () => {
    const issues = after((plan) => {
      const object: PlanObject = {
        source: 'orders',
        target: { newType: { key: 'order', label: 'Order' } },
        match: { by: 'link' },
        fields: [],
      };
      plan.objects.push(object, object);
    });
    expect(issues.map((issue) => [issue.path, issue.code])).toEqual([
      ['objects.3.source', 'unknown_source'],
      ['objects.4.source', 'duplicate_source'],
    ]);
  });

  it('code: unknown_field, any fieldKey under a new type, and no warning of required fields', () => {
    const issues = after((plan) => {
      objectAt(plan, COMPANIES).target = { newType: { key: 'firm', label: 'Firm' } };
      objectAt(plan, COMPANIES).match = { by: 'link' };
    });
    expect(issues).toEqual([
      ...[0, 1, 2, 3, 4, 5, 6].map((f) =>
        error(`objects.0.fields.${f}.to.fieldKey`, 'unknown_field'),
      ),
      error('objects.1.fields.3.transform.object', 'unknown_reference_object'),
      error('objects.2.fields.4.transform.object', 'unknown_reference_object'),
    ]);
  });

  it('code: duplicate_target, one name space of fields, new fields and ownerId', () => {
    const issues = after((plan) => {
      push(plan, DEALS, { to: toNew('stage') });
      push(plan, DEALS, {
        to: { system: 'ownerId' },
        transform: { kind: 'user', by: 'email' },
      });
    });
    expect(issues).toEqual([
      error('objects.2.fields.9.to.newField.key', 'duplicate_target'),
      error('objects.2.fields.10.to.system', 'duplicate_target'),
    ]);
  });

  it('code: duplicate_target, a new field with the key of a field nothing fills', () => {
    const issues = after((plan) => {
      push(plan, PEOPLE, { to: toNew('manager') });
    });
    expect(issues).toEqual([error('objects.1.fields.7.to.newField.key', 'duplicate_target')]);
  });

  it('code: duplicate_target, a new type with the key of an existing type', () => {
    const plan = bare({ person: [] });
    expect(planIssues(plan, { tables: goodTables(), targets: goodTargets() })).toEqual([
      error('objects.0.source', 'unknown_source'),
      error('objects.0.target.newType.key', 'duplicate_target'),
    ]);
  });

  it('code: duplicate_target, one new type under two labels', () => {
    const plan = bare({ a: [], b: [], c: [] });
    for (const object of plan.objects) object.target = { newType: { key: 'item', label: 'Item' } };
    expect(bareIssues(plan).filter((issue) => issue.level === 'error')).toEqual([]);
    objectAt(plan, 2).target = { newType: { key: 'item', label: 'Thing' } };
    expect(bareIssues(plan).filter((issue) => issue.level === 'error')).toEqual([
      error('objects.2.target.newType.key', 'duplicate_target'),
    ]);
  });

  it.each([
    ['the same type and label', 'person', toNew('nickname'), []],
    ['another field type', 'person', toNew('nickname', 'longText'), ['duplicate_target']],
    ['another label', 'person', toNew('nickname', 'text', 'Other'), ['duplicate_target']],
    ['in another type', 'organisation', toNew('nickname', 'longText', 'Other'), []],
  ])('code: duplicate_target, one new field key twice: %s', (_, typeKey, to, codes) => {
    const issues = after((plan) => {
      push(plan, PEOPLE, { to: toNew('nickname') });
      objectAt(plan, COMPANIES).target = { typeKey };
      objectAt(plan, COMPANIES).match = { by: 'link' };
      objectAt(plan, COMPANIES).fields = [];
      push(plan, COMPANIES, { to });
    });
    const found = issues.filter((issue) => issue.code === 'duplicate_target');
    expect(found.map((issue) => issue.code)).toEqual(codes);
  });

  it('code: duplicate_target, one new reference field to two types', () => {
    const plan = bare({ a: ['c'], b: ['d'], c: [], d: [] });
    for (const o of [0, 1]) objectAt(plan, o).target = { newType: { key: 'item', label: 'Item' } };
    for (const o of [0, 1]) fieldAt(plan, o, 0).to = toNew('owner_of', 'reference');
    expect(bareIssues(plan).filter((issue) => issue.level === 'error')).toEqual([
      error('objects.1.fields.0.to.newField.key', 'duplicate_target'),
    ]);
  });

  it('code: transform_not_for_type, without the options or the reference of the wrong field', () => {
    const issues = after((plan) => {
      const map = { a: { optionId: 'nope' } };
      setTransform(plan, PEOPLE, 5, { kind: 'choice', map, other: 'new' });
      setTransform(plan, PEOPLE, 4, { kind: 'reference', object: 'companies', by: 'sourceId' });
    });
    expect(issues).toEqual([
      error('objects.1.fields.4.transform.kind', 'transform_not_for_type'),
      error('objects.1.fields.5.transform.kind', 'transform_not_for_type'),
    ]);
  });

  it('code: unknown_option, a new field has none', () => {
    const issues = after((plan) => {
      fieldAt(plan, PEOPLE, 6).to = toNew('tongue', 'choice');
    });
    expect(issues).toEqual([
      error('objects.1.fields.6.transform.map.0.optionId', 'unknown_option'),
      error('objects.1.fields.6.transform.map.1.optionId', 'unknown_option'),
    ]);
  });

  it('code: unknown_reference_object, a target that is not the referenceTo of the field', () => {
    const issues = after((plan) => {
      setTransform(plan, DEALS, 4, { kind: 'reference', object: 'people', by: 'sourceId' });
    });
    expect(issues).toEqual([
      error('objects.2.fields.4.transform.object', 'unknown_reference_object'),
    ]);
  });

  it.each([
    ['equal to decimal', ','],
    ['another sign', '_'],
    ['empty', ''],
    ['a no-break space', '\u00a0'],
  ])('code: bad_format, thousands %s', (_, thousands) => {
    const issues = after((plan) => {
      setTransform(plan, COMPANIES, 4, { kind: 'number', decimal: ',', thousands });
    });
    expect(issues).toEqual([error('objects.0.fields.4.transform.thousands', 'bad_format')]);
  });

  it('code: reference_cycle, once per object, also beside a reference to itself', () => {
    const plan = bare({ a: ['a', 'b', 'b'], b: ['a'], c: ['a'] });
    expect(bareIssues(plan)).toEqual([
      error('objects.0.fields.1.transform.object', 'reference_cycle'),
      error('objects.1.fields.0.transform.object', 'reference_cycle'),
    ]);
  });

  it('code: reference_cycle, not for the way from one cycle into another', () => {
    const plan = bare({ a: ['c', 'b'], b: ['a'], c: ['d'], d: ['c'] });
    expect(bareIssues(plan).map((issue) => issue.path)).toEqual([
      'objects.0.fields.1.transform.object',
      'objects.1.fields.0.transform.object',
      'objects.2.fields.0.transform.object',
      'objects.3.fields.0.transform.object',
    ]);
  });

  it('code: match_field_unknown, a field that no field of the object fills', () => {
    const issues = after((plan) => {
      objectAt(plan, PEOPLE).match = { by: 'field', fieldKey: 'manager' };
    });
    expect(issues).toEqual([error('objects.1.match.fieldKey', 'match_field_unknown')]);
  });

  it('code: match_field_not_indexed, a new field never is', () => {
    const issues = after((plan) => {
      objectAt(plan, DEALS).match = { by: 'field', fieldKey: 'last_call' };
    });
    expect(issues).toEqual([error('objects.2.match.fieldKey', 'match_field_not_indexed')]);
  });

  it.each<[string, string, (plan: IntakePlan) => void]>([
    [
      'columns',
      'objects.2.fields.0.from.columns',
      (plan) => {
        fieldAt(plan, DEALS, 0).from = { columns: Array(21).fill('Title'), join: '' };
        push(plan, DEALS, { to: toNew('code'), from: { column: 'Code' } });
      },
    ],
    [
      'join',
      'objects.2.fields.0.from.join',
      (plan) => {
        fieldAt(plan, DEALS, 0).from = { columns: ['Title', 'Code'], join: '-'.repeat(21) };
      },
    ],
    [
      'maxLength',
      'objects.0.fields.0.transform.maxLength',
      (plan) => {
        setTransform(plan, COMPANIES, 0, { kind: 'text', maxLength: 100_001 });
      },
    ],
    [
      'separator',
      'objects.0.fields.5.transform.separator',
      (plan) => {
        const separator = ';'.repeat(11);
        setTransform(plan, COMPANIES, 5, { kind: 'multiChoice', separator, map: {}, other: 'new' });
      },
    ],
    [
      'newOption',
      'objects.0.fields.5.transform.map.0.newOption',
      (plan) => {
        const map = { vip: { newOption: 'x'.repeat(201) } };
        setTransform(plan, COMPANIES, 5, {
          kind: 'multiChoice',
          separator: ';',
          map,
          other: 'new',
        });
      },
    ],
    [
      'map',
      'objects.0.fields.5.transform.map',
      (plan) => {
        const map = Object.fromEntries(
          Array.from({ length: 2001 }, (_, n) => [`v${n}`, { newOption: 'x' }]),
        );
        setTransform(plan, COMPANIES, 5, {
          kind: 'multiChoice',
          separator: ';',
          map,
          other: 'new',
        });
      },
    ],
    [
      'fields',
      'objects.0.fields',
      (plan) => {
        for (let n = 0; n < 194; n++) push(plan, COMPANIES, { to: toNew(`extra_${n}`) });
      },
    ],
    [
      'the label of a new type',
      'objects.3.target.newType.label',
      (plan) => {
        plan.objects.push({
          source: 'extra',
          target: { newType: { key: 'extra', label: 'x'.repeat(201) } },
          match: { by: 'link' },
          fields: [],
        });
      },
    ],
  ])('code: too_large, built in code: %s', (_, path, change) => {
    const issues = after(change);
    expect(issues.filter((issue) => issue.code === 'too_large')).toEqual([
      error(path, 'too_large'),
    ]);
  });

  it('code: too_large, objects and bytes of the whole plan come first', () => {
    const plan = bare(Object.fromEntries(Array.from({ length: 51 }, (_, n) => [`t${n}`, []])));
    expect(bareIssues(plan)).toEqual([error('objects', 'too_large')]);
    const heavy = goodPlan();
    fieldAt(heavy, COMPANIES, 6).from = { constant: '0'.repeat(524_288) };
    expect(issuesOf(heavy)).toEqual([error('', 'too_large')]);
  });

  it('code: several faults come in the order of the plan', () => {
    const issues = after((plan) => {
      objectAt(plan, DEALS).match = { by: 'field', fieldKey: 'nope' };
      setTransform(plan, PEOPLE, 4, { kind: 'date', format: 'DD' });
      objectAt(plan, COMPANIES).fields.splice(1, 1);
      fieldAt(plan, COMPANIES, 0).from = { column: 'Nope' };
    });
    expect(issues.map((issue) => issue.path)).toEqual([
      'objects.0.fields.0.from.column',
      'objects.0.columns.1',
      'objects.0.columns.2',
      'objects.1.fields.4.transform.format',
      'objects.2.match.fieldKey',
    ]);
  });

  it('code: names of prototype members are names like any other', () => {
    const plan = bare({ constructor: ['toString'], toString: [] });
    fieldAt(plan, 0, 0).to = toNew('constructor', 'reference');
    expect(bareIssues(plan)).toEqual([]);
    expect(loadOrder(plan).levels).toEqual([['toString'], ['constructor']]);
    const map = { constructor: { optionId: 'toString' } };
    const targets: TargetType[] = [{ key: 'constructor', labels: [], fields: [] }];
    const object = objectAt(plan, 1);
    object.target = { typeKey: 'constructor' };
    object.match = { by: 'field', fieldKey: '__proto__' };
    object.fields = [
      {
        to: { fieldKey: 'toString' },
        from: { column: '__proto__' },
        transform: { kind: 'choice', map, other: 'new' },
        onError: 'skip_value',
      },
    ];
    const tables = [{ name: 'toString', columns: ['id'] }];
    expect(planIssues(plan, { tables, targets }).filter((i) => i.path.includes('.1.'))).toEqual([
      error('objects.1.match.fieldKey', 'match_field_unknown'),
      error('objects.1.fields.0.to.fieldKey', 'unknown_field'),
      error('objects.1.fields.0.from.column', 'unknown_column'),
    ]);
  });
});

// The design's sentence, written out here and not read from `src`.
const KINDS = {
  text: ['text', 'longText'],
  name_part: ['text', 'longText'],
  email: ['email', 'text'],
  phone: ['phone', 'text'],
  url: ['url', 'text'],
  number: ['number'],
  money: ['money'],
  date: ['date'],
  boolean: ['boolean'],
  choice: ['choice'],
  multiChoice: ['multiChoice'],
  dateTime: ['dateTime'],
  reference: ['reference'],
  user: ['user'], // and ownerId
} satisfies Record<Transform['kind'], TargetField['type'][]>;

const FIELD_TYPES = Object.keys({
  text: 0,
  longText: 0,
  number: 0,
  money: 0,
  date: 0,
  dateTime: 0,
  boolean: 0,
  choice: 0,
  multiChoice: 0,
  reference: 0,
  user: 0,
  email: 0,
  phone: 0,
  url: 0,
  multiReference: 0,
  attachment: 0,
  orgUnit: 0,
  legalEntity: 0,
} satisfies Record<TargetField['type'], 0>) as TargetField['type'][];

const TRANSFORMS: Record<Transform['kind'], Transform> = {
  text: { kind: 'text' },
  name_part: { kind: 'name_part', part: 'first' },
  email: { kind: 'email' },
  url: { kind: 'url' },
  phone: { kind: 'phone' },
  number: { kind: 'number', decimal: '.' },
  money: { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } },
  date: { kind: 'date', format: 'dd.MM.yy' },
  dateTime: { kind: 'dateTime', format: "yyyy-MM-dd'T'HH:mm:ss", zone: 'UTC' },
  boolean: { kind: 'boolean', trueValues: ['1'], falseValues: ['0'] },
  choice: { kind: 'choice', map: {}, other: 'new' },
  multiChoice: { kind: 'multiChoice', separator: '|', map: {}, other: 'new' },
  reference: { kind: 'reference', object: 'b', by: 'sourceId' },
  user: { kind: 'user', by: 'email' },
};

/** The errors of one field in an object of an existing type, beside an object to refer to. */
function pairCodes(to: PlanField['to'], transform: Transform, type: TargetField['type']) {
  const plan = bare({ a: [], b: [] });
  objectAt(plan, 0).target = { typeKey: 'a' };
  objectAt(plan, 0).fields = [{ to, from: { column: 'id' }, transform, onError: 'skip_value' }];
  const field = { key: 'f', labels: [], type, required: false, writable: true, indexed: false };
  const tables = [
    { name: 'a', columns: ['id'] },
    { name: 'b', columns: ['id'] },
  ];
  // `b` is the new type of the second object; an existing reference field points at it.
  const targets: TargetType[] = [
    { key: 'a', labels: [], fields: [{ ...field, referenceTo: 'b' }] },
  ];
  return planIssues(plan, { tables, targets }).map((issue) => issue.code);
}

const PAIRS = (Object.keys(KINDS) as Transform['kind'][]).flatMap((kind) =>
  FIELD_TYPES.map((type) => [kind, type] as const),
);

describe('which transform fills which field', () => {
  it.each(PAIRS)('pair: %s to %s', (kind, type) => {
    const fits = (KINDS[kind] as TargetField['type'][]).includes(type);
    const wanted = fits ? [] : ['transform_not_for_type'];
    expect(pairCodes({ fieldKey: 'f' }, TRANSFORMS[kind], type)).toEqual(wanted);
    expect(pairCodes(toNew('g', type), TRANSFORMS[kind], type)).toEqual(wanted);
  });

  it.each(Object.keys(KINDS) as Transform['kind'][])('pair: %s to ownerId', (kind) => {
    const wanted = kind === 'user' ? [] : ['transform_not_for_type'];
    expect(pairCodes({ system: 'ownerId' }, TRANSFORMS[kind], 'text')).toEqual(wanted);
  });
});

describe('loadOrder', () => {
  it('order: levels, inside a level in the order of the plan', () => {
    const plan = bare({ d: ['c', 'a'], c: ['b'], b: [], a: [], e: ['b', 'b'] });
    expect(loadOrder(plan)).toEqual({
      levels: [['b', 'a'], ['c', 'e'], ['d']],
      later: [],
    });
  });

  it('order: a reference to itself is filled later, by the key of the value', () => {
    const plan = bare({ a: ['a', 'b'], b: ['b'] });
    fieldAt(plan, 1, 0).to = { fieldKey: 'parent' };
    expect(loadOrder(plan)).toEqual({
      levels: [['b'], ['a']],
      later: [
        { object: 'a', field: 'ref_0' },
        { object: 'b', field: 'parent' },
      ],
    });
  });

  it('order: a reference to an unknown object makes no order', () => {
    const plan = bare({ a: ['ghost', 'b'], b: ['ghost'] });
    expect(loadOrder(plan)).toEqual({ levels: [['b'], ['a']], later: [] });
  });

  it('order: a cycle of two and what hangs on it are one last level', () => {
    const plan = bare({ c: ['a'], a: ['b'], free: [], b: ['a'] });
    expect(loadOrder(plan)).toEqual({ levels: [['free'], ['c', 'a', 'b']], later: [] });
  });

  it('order: a cycle of three is one level, and each of its objects is reported', () => {
    const plan = bare({ a: ['b'], b: ['c'], c: ['a'] });
    expect(loadOrder(plan)).toEqual({ levels: [['a', 'b', 'c']], later: [] });
    expect(bareIssues(plan)).toEqual(
      [0, 1, 2].map((o) => error(`objects.${o}.fields.0.transform.object`, 'reference_cycle')),
    );
  });

  it('order: every source once, also one named by two objects', () => {
    const plan = bare({ a: ['b'], b: [] });
    plan.objects.push(objectAt(plan, 0));
    expect(loadOrder(plan)).toEqual({ levels: [['b'], ['a']], later: [] });
  });

  it('order: no object, no level', () => {
    expect(loadOrder({ version: 1, objects: [] })).toEqual({ levels: [], later: [] });
  });
});

// ---- the shape

/** The places where `planSchema` refuses a plan; none when it takes it. */
function refusedAt(plan: unknown): string[] {
  const result = planSchema.safeParse(plan);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}
const changed = (change: (plan: IntakePlan) => void) => {
  const plan = goodPlan();
  change(plan);
  return refusedAt(plan);
};

const emptyObject = (): PlanObject => ({
  source: 's',
  target: { typeKey: 't' },
  match: { by: 'link' },
  fields: [],
});
const withObjects = (count: number) => ({
  version: 1,
  objects: Array.from({ length: count }, emptyObject),
});
const withFields = (count: number) => {
  const field = fieldAt(goodPlan(), COMPANIES, 0);
  return { version: 1, objects: [{ ...emptyObject(), fields: Array(count).fill(field) }] };
};
const withColumns = (count: number) =>
  changed((plan) => {
    fieldAt(plan, DEALS, 0).from = { columns: Array(count).fill('Title'), join: '' };
  });
const withMap = (count: number) =>
  changed((plan) => {
    const map = Object.fromEntries(
      Array.from({ length: count }, (_, n) => [`v${n}`, { newOption: 'x' }]),
    );
    setTransform(plan, COMPANIES, 5, { kind: 'multiChoice', separator: ';', map, other: 'new' });
  });
const withKey = (key: string) =>
  changed((plan) => {
    fieldAt(plan, DEALS, 6).to = toNew(key, 'dateTime');
  });
const withTypeKey = (key: string) =>
  changed((plan) => {
    objectAt(plan, DEALS).target = { newType: { key, label: 'L' } };
  });
const withLabel = (label: string) =>
  changed((plan) => {
    fieldAt(plan, DEALS, 6).to = toNew('k', 'dateTime', label);
    objectAt(plan, COMPANIES).target = { newType: { key: 'k', label } };
  });
const withNewOption = (newOption: string) =>
  changed((plan) => {
    const map = { a: { newOption } };
    setTransform(plan, COMPANIES, 5, { kind: 'multiChoice', separator: ';', map, other: 'new' });
  });
const withJoin = (join: string) =>
  changed((plan) => {
    fieldAt(plan, DEALS, 0).from = { columns: ['Title'], join };
  });
const withSeparator = (separator: string) =>
  changed((plan) => {
    setTransform(plan, COMPANIES, 5, { kind: 'multiChoice', separator, map: {}, other: 'new' });
  });
const withMaxLength = (maxLength: number) =>
  changed((plan) => {
    setTransform(plan, COMPANIES, 0, { kind: 'text', maxLength });
  });
const withCountry = (defaultCountry: string) =>
  changed((plan) => {
    setTransform(plan, COMPANIES, 3, { kind: 'phone', defaultCountry });
  });
/** `goodPlan()` padded to `bytes` of UTF-8, mostly with a sign of two bytes and one code unit. */
function ofBytes(bytes: number): IntakePlan {
  const plan = goodPlan();
  const size = () => new TextEncoder().encode(JSON.stringify(plan)).length;
  fieldAt(plan, COMPANIES, 6).from = { constant: '' };
  const missing = bytes - size();
  const constant = 'å'.repeat(Math.floor(missing / 2)) + 'a'.repeat(missing % 2);
  fieldAt(plan, COMPANIES, 6).from = { constant };
  expect(size()).toBe(bytes);
  return plan;
}

describe('planSchema', () => {
  it('schema: the type of planSchema is IntakePlan', () => {
    expectTypeOf<z.infer<typeof planSchema>>().toEqualTypeOf<IntakePlan>();
    expectTypeOf<z.input<typeof planSchema>>().toEqualTypeOf<IntakePlan>();
  });

  it('schema: objects: 0 and 50 are taken', () => {
    expect(refusedAt(withObjects(0))).toEqual([]);
    expect(refusedAt(withObjects(50))).toEqual([]);
  });
  it('schema: objects: 51 are refused', () => {
    expect(refusedAt(withObjects(51))).toEqual(['objects']);
  });

  it('schema: fields: 0 and 200 are taken', () => {
    expect(refusedAt(withFields(0))).toEqual([]);
    expect(refusedAt(withFields(200))).toEqual([]);
  });
  it('schema: fields: 201 are refused', () => {
    expect(refusedAt(withFields(201))).toEqual(['objects.0.fields']);
  });

  it('schema: columns: 1 and 20 are taken', () => {
    expect(withColumns(1)).toEqual([]);
    expect(withColumns(20)).toEqual([]);
  });
  it('schema: columns: 0 and 21 are refused', () => {
    expect(withColumns(0)).not.toEqual([]);
    expect(withColumns(21)).not.toEqual([]);
  });

  it('schema: map: 0 and 2,000 entries are taken', () => {
    expect(withMap(0)).toEqual([]);
    expect(withMap(2000)).toEqual([]);
  });
  it('schema: map: 2,001 entries are refused', () => {
    expect(withMap(2001)).toEqual(['objects.0.fields.5.transform.map']);
  });

  it('schema: key: 1 and 40 characters are taken', () => {
    for (const key of ['a', 'a'.repeat(40), 'a_1']) {
      expect([key, withKey(key), withTypeKey(key)]).toEqual([key, [], []]);
    }
  });
  it('schema: key: 41 characters and other signs are refused', () => {
    for (const key of ['', 'a'.repeat(41), 'A', '1a', '_a', 'a-b', 'å', '__proto__']) {
      expect([key, withKey(key).length, withTypeKey(key).length]).toEqual([key, 1, 1]);
    }
  });

  it('schema: label: 1 and 200 characters are taken', () => {
    expect(withLabel('x')).toEqual([]);
    expect(withLabel('x'.repeat(200))).toEqual([]);
  });
  it('schema: label: none and 201 characters are refused, of a type and of a field', () => {
    expect(withLabel('')).toHaveLength(2);
    expect(withLabel('x'.repeat(201))).toHaveLength(2);
  });

  it('schema: newOption: 1 and 200 characters are taken', () => {
    expect(withNewOption('x')).toEqual([]);
    expect(withNewOption('x'.repeat(200))).toEqual([]);
  });
  it('schema: newOption: none and 201 characters are refused', () => {
    expect(withNewOption('')).not.toEqual([]);
    expect(withNewOption('x'.repeat(201))).not.toEqual([]);
  });

  it('schema: join: none and 20 characters are taken', () => {
    expect(withJoin('')).toEqual([]);
    expect(withJoin('-'.repeat(20))).toEqual([]);
  });
  it('schema: join: 21 characters are refused', () => {
    expect(withJoin('-'.repeat(21))).not.toEqual([]);
  });

  it('schema: separator: 1 and 10 characters are taken', () => {
    expect(withSeparator(';')).toEqual([]);
    expect(withSeparator(';'.repeat(10))).toEqual([]);
  });
  it('schema: separator: none and 11 characters are refused', () => {
    expect(withSeparator('')).toEqual(['objects.0.fields.5.transform.separator']);
    expect(withSeparator(';'.repeat(11))).toEqual(['objects.0.fields.5.transform.separator']);
  });

  it('schema: maxLength: 1 and 100,000 are taken', () => {
    expect(withMaxLength(1)).toEqual([]);
    expect(withMaxLength(100_000)).toEqual([]);
  });
  it('schema: maxLength: 0, 100,001 and no whole number are refused', () => {
    for (const value of [0, 100_001, 1.5, Number.NaN]) {
      expect(withMaxLength(value)).toEqual(['objects.0.fields.0.transform.maxLength']);
    }
  });

  it('schema: country: two capitals are taken', () => {
    expect(withCountry('GB')).toEqual([]);
  });
  it('schema: country: one, three or small letters are refused', () => {
    for (const country of ['', 'S', 'SWE', 'se', 'Se', 'S1']) {
      expect(withCountry(country)).toEqual(['objects.0.fields.3.transform.defaultCountry']);
    }
  });

  const names: [string, (plan: IntakePlan, name: string) => void][] = [
    ['source', (plan, name) => Object.assign(objectAt(plan, COMPANIES), { source: name })],
    ['sourceId', (plan, name) => Object.assign(objectAt(plan, COMPANIES), { sourceId: name })],
    ['typeKey', (plan, name) => Object.assign(objectAt(plan, 0), { target: { typeKey: name } })],
    [
      'match',
      (plan, name) => Object.assign(objectAt(plan, 0), { match: { by: 'field', fieldKey: name } }),
    ],
    ['fieldKey', (plan, name) => Object.assign(fieldAt(plan, 0, 0), { to: { fieldKey: name } })],
    ['column', (plan, name) => Object.assign(fieldAt(plan, 0, 0), { from: { column: name } })],
    [
      'columns',
      (plan, name) => Object.assign(fieldAt(plan, 0, 0), { from: { columns: [name], join: '' } }),
    ],
    [
      'currency column',
      (plan, name) => {
        const currency = { column: name };
        setTransform(plan, DEALS, 1, { kind: 'money', decimal: ',', currency });
      },
    ],
    [
      'referenced object',
      (plan, name) => {
        setTransform(plan, DEALS, 3, { kind: 'reference', object: name, by: 'sourceId' });
      },
    ],
    [
      'reference column',
      (plan, name) => {
        const by = { column: name };
        setTransform(plan, DEALS, 3, { kind: 'reference', object: 'people', by });
      },
    ],
  ];
  it.each(names)('schema: names: a %s of one character is taken', (_, set) => {
    expect(changed((plan) => set(plan, 'x'))).toEqual([]);
  });
  it.each(names)('schema: names: an empty %s is refused', (_, set) => {
    expect(changed((plan) => set(plan, ''))).not.toEqual([]);
  });

  it('schema: bytes: 524,288 bytes of UTF-8 are taken', () => {
    expect(refusedAt(ofBytes(524_288))).toEqual([]);
  });
  it('schema: bytes: 524,289 bytes are refused, though the characters are fewer', () => {
    const plan = ofBytes(524_289);
    expect(JSON.stringify(plan).length).toBeLessThan(300_000);
    expect(refusedAt(plan)).toEqual(['']);
  });

  it('schema: unknown member: of the plan', () => {
    expect(refusedAt({ ...goodPlan(), note: 'x' })).toEqual(['']);
  });
  it('schema: unknown member: of a transform, three levels down', () => {
    const issues = changed((plan) => {
      Object.assign(fieldAt(plan, COMPANIES, 1).transform, { extra: true });
    });
    expect(issues).toEqual(['objects.0.fields.1.transform']);
  });
  it('schema: unknown member: of an object, a target, a field, a from and an option', () => {
    const changes: ((plan: IntakePlan) => unknown)[] = [
      (plan) => Object.assign(objectAt(plan, 0), { note: 1 }),
      (plan) => Object.assign(objectAt(plan, 0).target, { newType: { key: 'a', label: 'A' } }),
      (plan) => Object.assign(fieldAt(plan, 0, 0), { note: 1 }),
      (plan) => Object.assign(fieldAt(plan, 0, 0).to, { system: 'ownerId' }),
      (plan) => Object.assign(fieldAt(plan, 0, 0).from, { constant: 'x' }),
      (plan) => {
        const map = { a: { optionId: 'partner', newOption: 'x' } };
        setTransform(plan, 0, 5, { kind: 'multiChoice', separator: ';', map, other: 'new' });
      },
    ];
    for (const change of changes) {
      expect(changed((plan) => void change(plan))).toHaveLength(1);
    }
  });

  it('schema: a map key __proto__ is kept like any other and pollutes nothing', () => {
    const plan = goodPlan();
    const map = JSON.parse(
      '{"__proto__":{"optionId":"x"},"constructor":{"optionId":"a"},"toString":{"newOption":"b"}}',
    );
    expect(Object.keys(map)).toEqual(['__proto__', 'constructor', 'toString']);
    setTransform(plan, COMPANIES, 5, { kind: 'multiChoice', separator: ';', map, other: 'new' });
    const transform = fieldAt(planSchema.parse(plan), COMPANIES, 5).transform;
    if (transform.kind !== 'multiChoice') throw new Error('not the transform');
    expect(Object.keys(transform.map)).toEqual(['__proto__', 'constructor', 'toString']);
    expect(Object.getOwnPropertyDescriptor(transform.map, '__proto__')?.value).toEqual({
      optionId: 'x',
    });
    expect(Object.getPrototypeOf(transform.map)).toBe(Object.prototype);
    expect(transform.map.constructor).toEqual({ optionId: 'a' });
    expect(transform.map.toString).toEqual({ newOption: 'b' });
    expect(({} as Record<string, unknown>).optionId).toBeUndefined();
  });

  it('schema: the value of a map key __proto__ is judged, and its path names it', () => {
    for (const value of ['5', 'null', '"x"', '[]', '{"optionId":1}', '{"newOption":""}']) {
      const plan = goodPlan();
      const map = JSON.parse(`{"__proto__":${value}}`);
      setTransform(plan, COMPANIES, 5, { kind: 'multiChoice', separator: ';', map, other: 'new' });
      const { error } = planSchema.safeParse(plan);
      expect(error?.issues[0]?.path.slice(5, 7), value).toEqual(['map', '__proto__']);
    }
    for (const map of [null, [], 'x', 5, new Map(), undefined]) {
      const plan = goodPlan();
      const transform = { kind: 'choice', map, other: 'new' } as unknown as Transform;
      setTransform(plan, COMPANIES, 5, transform);
      expect(planSchema.safeParse(plan).success).toBe(false);
    }
  });

  it('a choice for the text __proto__ comes from the saved plan to the row', () => {
    const map = JSON.parse('{"__proto__":{"optionId":"x"},"proto":{"optionId":"y"}}');
    const plan = planSchema.parse({
      version: 1,
      objects: [
        {
          source: 's',
          target: { typeKey: 't' },
          match: { by: 'link' },
          fields: [
            {
              to: { fieldKey: 'f' },
              from: { column: 'F' },
              transform: { kind: 'choice', map, other: 'empty' },
              onError: 'skip_value',
            },
          ],
        },
      ],
    });
    const back = planSchema.parse(JSON.parse(JSON.stringify(plan)));
    const values = (text: string) =>
      applyPlan(back.objects[0] as PlanObject, ['F'], [text]).values.f;
    expect(values('__proto__')).toEqual({ option: { optionId: 'x' } });
    expect(values('proto')).toEqual({ option: { optionId: 'y' } });
    expect(values('constructor')).toBeUndefined();
  });

  it('schema: a member __proto__ of a strict object is refused', () => {
    const json = JSON.stringify(goodPlan()).replace('{', '{"__proto__":{"a":1},');
    expect(refusedAt(JSON.parse(json))).toEqual(['']);
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });
});
