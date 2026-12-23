// The option ids of a choice field (docs/contracts/records.md §3.2, T18LS04a): 1 to 64 characters
// of letters, digits, `_`, `-` and `.`, no dot first or last and no two dots in a row.
import { describe, expect, it } from 'vitest';
import type { SchemaView } from '../../src/contract.ts';
import { normalizeValue, schemaIssues } from '../../src/model/index.ts';

const TYPE = '0190a5e0-0000-7000-8000-000000000100';
const FIELD = '0190a5e0-0000-7000-8000-00000000f001';
const REFUSED = [{ path: `types.${TYPE}.fields.${FIELD}`, code: 'invalid_options' }];

const issuesOf = (type: 'choice' | 'multiChoice', ...ids: string[]) => {
  const field = { id: FIELD, key: 'line', type, options: ids.map((id) => ({ id })) };
  const schema: SchemaView = {
    types: [{ id: TYPE, key: 'account', storage: 'json', fields: [field] }],
  };
  return schemaIssues(schema);
};

describe.each(['choice', 'multiChoice'] as const)('option ids of a %s field', (type) => {
  it.each([
    'a.b',
    'bs.assets.cash',
    'bs.assets.other_current',
    'a.b-c.D_1',
    '1.2',
    '-.-',
    `a.${'b'.repeat(62)}`,
    `${'a.'.repeat(31)}ab`,
  ])('takes %j', (id) => {
    expect(issuesOf(type, id)).toEqual([]);
  });

  it('takes every form that was allowed before the dot', () => {
    const chars = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'];
    expect(issuesOf(type, ...chars)).toEqual([]);
    expect(issuesOf(type, chars.join(''), 'x'.repeat(64), '--', '__', '-a', 'a_')).toEqual([]);
  });

  it.each([
    '',
    '.',
    '..',
    '.a',
    'a.',
    'a..b',
    'a b',
    ' a',
    'a.b ',
    'a/b',
    'a|b',
    'å.b',
    'a.b\n',
    'a'.repeat(65),
    `a.${'b'.repeat(63)}`,
  ])('refuses %j', (id) => {
    expect(issuesOf(type, id)).toEqual(REFUSED);
    // One bad id among good ones is enough.
    expect(issuesOf(type, 'ok', id)).toEqual(REFUSED);
  });

  it('refuses a dotted id used twice, and tells ids apart that differ after the dot', () => {
    expect(issuesOf(type, 'a.b', 'a.b')).toEqual(REFUSED);
    expect(issuesOf(type, 'a', 'a.b', 'a.c', 'a.b.c')).toEqual([]);
  });
});

it('a value is a whole option id, never a part of one', () => {
  const options = [{ id: 'a.b' }, { id: 'a.c' }];
  const one = (input: unknown) =>
    normalizeValue({ id: FIELD, key: 'line', type: 'choice', options }, input);
  const many = (input: unknown) =>
    normalizeValue({ id: FIELD, key: 'line', type: 'multiChoice', options }, input);
  expect(one('a.b')).toEqual({ ok: true, value: 'a.b' });
  expect(many(['a.c', 'a.b'])).toEqual({ ok: true, value: ['a.b', 'a.c'] });
  for (const id of ['a', 'b', 'a.', 'a.b.c', 'a.d']) {
    expect(one(id)).toEqual({ ok: false, code: 'unknown_option' });
    expect(many(['a.b', id])).toEqual({ ok: false, code: 'unknown_option' });
  }
});
