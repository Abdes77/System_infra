// A data source as a form and back (`model.ts`), and every mistake at its place (`mistakes.ts`).
import type { DataSourceBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { mistakesOf, ruleOf } from '../../src/datasource-editor/mistakes.ts';
import {
  bodyOf,
  type ConnectorType,
  drawnInput,
  formOf,
  readInput,
  rowOperations,
  type SourceForm,
  sameBody,
  withConnection,
  withFields,
  withOperation,
} from '../../src/datasource-editor/model.ts';
import { ordersBody, types } from './helpers.tsx';

const http = types[0] as unknown as ConnectorType;
const slack = types[1] as unknown as ConnectorType;
const fields = http.operations[0]?.input;

/** Members a later format may add: the documents of today refuse them, the editor keeps them. */
const strange = {
  ...ordersBody,
  later: { kept: [1, 2] },
  rows: Object.assign({}, ordersBody.rows, { more: 1 }),
  params: ordersBody.params.map((p) => ({ ...p, hint: 'x' })),
  columns: ordersBody.columns.map((c) => ({ ...c, width: 3 })),
} as DataSourceBody;
const written = (form: SourceForm, stored: DataSourceBody, known = fields) =>
  bodyOf(form, stored, readInput(form, known).input);

describe('a body as a form and back', () => {
  it('is the same, byte for byte, with members the editor does not know', () => {
    const form = formOf('x_orders', strange, 'x_');
    for (const known of [fields, undefined]) {
      expect(sameBody(written(form, strange, known), strange)).toBe(true);
    }
    expect(mistakesOf(strange)).toEqual([]);
  });

  it('keeps those members when others change', () => {
    const form = formOf('x_orders', strange, 'x_');
    const values = { ...readForm(form), path: '/all' };
    const next = withFields({ ...form, pointer: '/list', cacheSeconds: 0 }, fields ?? [], values);
    expect(written(next, strange)).toEqual({
      ...strange,
      rows: { ...strange.rows, pointer: '/list' },
      cacheSeconds: 0,
      input: { ...strange.input, path: '/all' },
    });
  });
  const readForm = (form: SourceForm) => {
    const drawn = drawnInput(form, fields);
    if (drawn.as !== 'fields') throw new Error('no fields');
    return drawn.values;
  };

  it('takes a typed JSON text into the fields once they are known, and out of them again', () => {
    const typed: SourceForm = {
      ...formOf('x_orders', ordersBody, 'x_'),
      typed: { as: 'json', text: '{"method":"POST","trace":1}' },
    };
    expect(readForm(typed)).toMatchObject({ method: 'POST', path: '' });
    const edited = withFields(typed, fields ?? [], { ...readForm(typed), path: '/x' });
    expect(readInput(edited, fields).input).toEqual({ method: 'POST', trace: 1, path: '/x' });
    expect(drawnInput(edited, undefined)).toEqual({
      as: 'json',
      text: JSON.stringify({ method: 'POST', trace: 1, path: '/x' }, null, 2),
    });
    // A text that is no JSON stays on the screen.
    const broken: SourceForm = { ...typed, typed: { as: 'json', text: '{' } };
    expect(drawnInput(broken, fields)).toEqual({ as: 'json', text: '{' });
  });

  it('starts anew for another connector, and is the stored one again back at the connection', () => {
    const form = formOf('x_orders', ordersBody, 'x_');
    expect(withConnection(form, 'bank', http, http, ordersBody)).toEqual({
      ...form,
      connectionKey: 'bank',
    });
    const away = withConnection(form, 'chat', http, slack, ordersBody);
    expect([away.operation, away.input]).toEqual(['', {}]);
    const back = withConnection(away, 'shop', slack, http, ordersBody);
    expect(sameBody(written(back, ordersBody), ordersBody)).toBe(true);
    const other = withOperation(form, 'other', ordersBody);
    expect(other.input).toEqual({});
    expect(withOperation(other, 'request', ordersBody).input).toEqual(ordersBody.input);
  });

  it('keeps the stored inputs another operation had no field for, there and back', () => {
    const only = (name: string) => fields?.filter((f) => f.name === name) ?? [];
    const form = formOf('x_orders', ordersBody, 'x_');
    const other = withFields(withOperation(form, 'other', ordersBody), only('query'), {
      query: '{"a":1}',
    });
    expect(readInput(other, only('query')).input).toEqual({ query: { a: 1 } });
    const back = withOperation(other, 'request', ordersBody);
    expect(readForm(back)).toMatchObject({ method: 'GET', path: ordersBody.input.path });
    expect(readInput(back, fields).input).toEqual({ ...ordersBody.input, query: { a: 1 } });
  });

  it('offers only operations whose output is declared', () => {
    expect(rowOperations(http).map((o) => o.key)).toEqual(['request']);
  });
});

describe('mistakesOf', () => {
  it('finds each mistake at its place, all at once', () => {
    const body: DataSourceBody = {
      ...ordersBody,
      name: { en: '' },
      connectionKey: 'Shop!',
      operation: '',
      input: { path: '/{{param:a}}/{{param:customer}}', body: [{ x: '{{param:b}}{{param:c}}' }] },
      params: [
        { name: 'customer', type: 'text' },
        { name: 'customer', type: 'text' },
        { name: '', type: 'text' },
      ],
      rows: { format: 'json', pointer: 'items' },
      columns: [
        { key: 'a', name: { en: 'A' }, type: 'text', from: '/a' },
        { key: 'a', name: { en: '' }, type: 'text', from: 'a' },
        { key: '9', name: { en: 'B' }, type: 'text', from: `/${'a'.repeat(200)}` },
      ],
    };
    const found = mistakesOf(body);
    const expected = [
      { place: 'name', code: 'text' },
      { place: 'connectionKey', code: 'key' },
      { place: 'operation', code: 'required' },
      { place: 'params.2.name', code: 'required' },
      { place: 'columns.1.name', code: 'text' },
      { place: 'columns.2.key', code: 'key' },
      { place: 'columns.2.from', code: 'too_long' },
      { place: 'input.path', code: 'param_unknown', names: ['a'] },
      { place: 'input.body', code: 'param_unknown', names: ['b', 'c'] },
      { place: 'params.0.name', code: 'duplicate_param' },
      { place: 'params.1.name', code: 'duplicate_param' },
      { place: 'rows.pointer', code: 'pointer_invalid' },
      { place: 'columns.1.from', code: 'pointer_invalid' },
      { place: 'columns.0.key', code: 'duplicate_column' },
      { place: 'columns.1.key', code: 'duplicate_column' },
    ];
    expect(found).toHaveLength(expected.length);
    expect(found).toEqual(expect.arrayContaining(expected));
  });

  it('holds the limits of the inputs, the columns and what has no field', () => {
    expect(mistakesOf({ ...ordersBody, input: { path: 'a'.repeat(17_000) } })).toEqual([
      { place: 'input', code: 'input' },
    ]);
    expect(mistakesOf({ ...ordersBody, columns: [] })).toEqual([
      { place: 'columns', code: 'columns_count' },
    ]);
    expect(mistakesOf({ ...ordersBody, kind: 'script' as 'connector' })).toEqual([
      { place: '', code: 'other' },
    ]);
  });
});

describe('ruleOf', () => {
  it('reads the message only of invalid_data_source, and only as a code', () => {
    const issue = { path: 'objects.x', code: 'invalid_data_source', message: 'pointer_invalid' };
    expect(ruleOf(issue)).toBe('pointer_invalid');
    expect(ruleOf({ ...issue, message: 'A sentence.' })).toBeUndefined();
    expect(ruleOf({ ...issue, code: 'missing_ref' })).toBeUndefined();
  });
});
