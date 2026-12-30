// TS10BS03: which fields of a type get which column (docs/design/part-33.md 2.4, 2.5).
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RecordTypeDef,
} from '../../src/contract.ts';
import { plansOf } from '../../src/formula/plans.ts';
import { columnsOf } from '../../src/move/columns.ts';

const field = (type: FieldTypeKey, more: Partial<FieldDef> = {}): FieldDef => ({
  id: newId(),
  key: type.toLowerCase(),
  type,
  ...more,
});
const typeOf = (fields: FieldDef[]): RecordTypeDef => ({
  id: newId(),
  key: 'moved_sample',
  storage: 'json',
  fields,
});

/** The columns of a type that is alone in its schema. */
const alone = (type: RecordTypeDef) => columnsOf(type, { types: [type] });

describe('columnsOf', () => {
  it('every field type gets the kind of its values', () => {
    // [type, kind, index on the whole value, index when flagged]
    const expected: [FieldTypeKey, string, boolean, boolean][] = [
      ['text', 'text', true, true],
      ['longText', 'text', false, false],
      ['number', 'numeric', false, true],
      ['money', 'money', false, true],
      ['date', 'date', false, true],
      ['dateTime', 'timestamptz', false, true],
      ['boolean', 'boolean', false, false],
      ['choice', 'text', true, true],
      ['multiChoice', 'jsonb', false, false],
      ['reference', 'uuid', false, true],
      ['user', 'uuid', false, true],
      ['email', 'text', true, true],
      ['phone', 'text', true, true],
      ['url', 'text', true, true],
      ['multiReference', 'jsonb', false, false],
      ['attachment', 'jsonb', false, false],
      ['orgUnit', 'uuid', false, true],
      ['legalEntity', 'uuid', false, true],
    ];
    expect(expected.map(([type]) => type).sort()).toEqual(Object.keys(FIELD_TYPES).sort());
    const fields = expected.map(([type]) => field(type, { indexed: true }));
    expect(alone(typeOf(fields))).toEqual(
      expected.map(([, kind, text, indexed], i) => ({
        fieldId: fields[i]?.id,
        kind,
        text,
        indexed,
      })),
    );
    expect(alone(typeOf([field('number')]))[0]?.indexed).toBe(false);
  });

  it('every flagged text gets both indexes, a long text none', () => {
    const texts = [
      ...(['text', 'email', 'phone', 'url', 'choice'] as const).map((type) =>
        field(type, { indexed: true }),
      ),
      field('text', { key: 'shout', indexed: true, computed: { formula: '"a"' } }),
    ];
    const long = [field('longText', { indexed: true })];
    expect(alone(typeOf([...texts, ...long]))).toEqual([
      ...texts.map((f) => ({ fieldId: f.id, kind: 'text', text: true, indexed: true })),
      ...long.map((f) => ({ fieldId: f.id, kind: 'text', text: false, indexed: false })),
    ]);
  });

  it('the 401st field stays in extra', () => {
    const unstored = field('date', { computed: { formula: 'TODAY()' } });
    const fields = Array.from({ length: 401 }, () => field('number'));
    const columns = alone(typeOf([unstored, ...fields]));
    expect(columns).toHaveLength(400);
    expect(columns.map((c) => c.fieldId)).toEqual(fields.slice(0, 400).map((f) => f.id));
  });

  it('a computed field gets a column when its value is stored: on a save or by the job', () => {
    const LINE = newId();
    const parent: FieldDef[] = [
      field('number', { key: 'amount' }),
      field('number', { key: 'saved', indexed: true, computed: { formula: 'amount * 2' } }),
      field('money', { key: 'price' }),
      field('money', { key: 'price_too', computed: { formula: 'price' } }),
      field('number', {
        key: 'total',
        computed: { formula: 'SUM(line.amount)', stored: true },
      }),
      field('number', { key: 'total_read', computed: { formula: 'SUM(line.amount)' } }),
      field('date', { key: 'today', computed: { formula: 'TODAY()' } }),
      // `stored` says nothing on a formula over its own record: it is refused, and has no mode.
      field('number', { key: 'refused', computed: { formula: 'amount * 3', stored: true } }),
      field('number', { key: 'broken', computed: { formula: 'no_such_field * 2' } }),
    ];
    const type = typeOf(parent);
    const line: RecordTypeDef = {
      ...typeOf([
        field('reference', { key: 'parent', targetTypeId: type.id, indexed: true }),
        field('number', { key: 'amount' }),
      ]),
      id: LINE,
      key: 'line',
    };
    const schema = { types: [type, line] };
    const id = (key: string) => parent.find((f) => f.key === key)?.id as string;
    const modes = plansOf(schema).types.get(type.id)?.computed;
    expect(
      ['saved', 'price_too', 'total', 'total_read', 'today'].map((k) => modes?.get(id(k))?.mode),
    ).toEqual(['save', 'save', 'job', 'read', 'read']);
    const of = (columns: ReturnType<typeof columnsOf>) =>
      columns.map((c) => [parent.find((f) => f.id === c.fieldId)?.key, c.kind, c.indexed]);
    expect(of(columnsOf(type, schema))).toEqual([
      ['amount', 'numeric', false],
      ['saved', 'numeric', true],
      ['price', 'money', false],
      ['price_too', 'money', false],
      ['total', 'numeric', false],
    ]);
    // Of a schema without the lines the rollup does not plan: the whole schema is needed.
    expect(of(alone(type)).map(([key]) => key)).not.toContain('total');
  });

  it('a computed value of a kind that writeComputed refuses gets no column', () => {
    // The formula plans, so only the kind leaves it out.
    const formula = { computed: { formula: 'name' } };
    const type = typeOf([
      field('text', { key: 'name' }),
      field('multiChoice', { key: 'choices', ...formula }),
      field('user', { key: 'who', ...formula }),
    ]);
    expect(alone(type).map((c) => c.fieldId)).toEqual([type.fields[0]?.id]);
  });
});
