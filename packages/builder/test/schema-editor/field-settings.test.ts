// TPERFS01 (QPERF.1): the field editor rebuilds the body of an existing field from the one it read
// (`fieldBody(…, previous)`), so a field that is opened and saved without a change is sent back
// exactly as it was: every field type, with every setting the type accepts (records.md §3.2,
// configuration.md §2.3), `unique`, `onDelete` and `autoNumber` included.
import type { FieldBody } from '@erp/config';
import { FIELD_TYPE_KEYS, type FieldTypeKey } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { draftOf, fieldBody, updateFieldOps } from '../../src/schema-editor/model.ts';

const id = (n: number): string => `0190f12c-7e5f-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const TARGET = id(2);

const UNIQUE_TYPES = new Set<FieldTypeKey>([
  'text',
  'number',
  'date',
  'email',
  'phone',
  'url',
  'reference',
]);

/**
 * The bodies of a field of `type` with every setting the type accepts; where two settings
 * exclude each other (`unique` and `autoNumber` on `text`), one body for each.
 */
function bodiesOf(type: FieldTypeKey): FieldBody[] {
  const base: FieldBody = {
    typeId: TYPE,
    type,
    name: { en: `A ${type}`, fr: `Un ${type}` },
    order: 70,
    required: true,
    indexed: true,
    column: `c_${type.toLowerCase()}`,
  };
  if (type === 'choice' || type === 'multiChoice') {
    base.options = [
      { id: 'open', label: { en: 'Open', fr: 'Ouvert' } },
      { id: 'won', label: { en: 'Won' } },
    ];
  }
  if (type === 'reference' || type === 'multiReference') {
    base.targetTypeId = TARGET;
    base.onDelete = 'cascade';
  }
  if (type === 'orgUnit') base.orgUnitDefault = 'creator';
  const out: FieldBody[] = [];
  if (UNIQUE_TYPES.has(type)) out.push({ ...base, unique: true });
  if (type === 'text') out.push({ ...base, autoNumber: { prefix: 'INV-', digits: 6 } });
  if (out.length === 0) out.push(base);
  return out;
}

const CASES = FIELD_TYPE_KEYS.flatMap((type) =>
  bodiesOf(type).map((body, i) => [`${type}${i === 0 ? '' : ` #${i + 1}`}`, body] as const),
);

describe('a field read and saved unchanged by the editor', () => {
  it('covers every field type', () => {
    expect(new Set(CASES.map(([, b]) => b.type))).toEqual(new Set(FIELD_TYPE_KEYS));
  });

  it.each(CASES)('%s keeps every setting', (_label, body) => {
    expect(fieldBody(TYPE, draftOf('x_field', body), 10, body)).toEqual(body);
    const type = { id: TYPE, key: 'x_type', body: {} as never, own: true, fields: [] };
    expect(updateFieldOps(type, { id: id(9), body }, draftOf('x_field', body))).toEqual([
      { op: 'update', id: id(9), body },
    ]);
  });

  it.each([
    [
      'required false',
      { typeId: TYPE, type: 'text', name: { en: 'A' }, order: 1, required: false },
    ],
    [
      'a reference without target',
      { typeId: TYPE, type: 'reference', name: { en: 'A' }, order: 1 },
    ],
    ['unique false', { typeId: TYPE, type: 'number', name: { en: 'A' }, order: 1, unique: false }],
    [
      'an empty autoNumber',
      { typeId: TYPE, type: 'text', name: { en: 'A' }, order: 1, autoNumber: {} },
    ],
  ] as [string, FieldBody][])('%s is kept as it is', (_label, body) => {
    expect(fieldBody(TYPE, draftOf('x_field', body), 10, body)).toEqual(body);
  });

  it('still writes what the editor changed', () => {
    const [body] = bodiesOf('reference') as [FieldBody];
    const draft = { ...draftOf('x_field', body), required: false, targetTypeId: id(3) };
    const { required: _r, ...rest } = body;
    expect(fieldBody(TYPE, draft, 10, body)).toEqual({ ...rest, targetTypeId: id(3) });
  });
});
