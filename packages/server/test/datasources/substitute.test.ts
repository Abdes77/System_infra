// `substituteParams` (docs/design/part-09.md 2.41): params are put in as text, once, and in the
// path as exactly one segment; proven on the URL the outside system receives.
import type { JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  ParamValueError,
  type ParamValues,
  substituteParams,
} from '../../src/datasources/index.ts';
import { type Outside, startOutside } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let out: Outside;
beforeAll(async () => {
  out = await startOutside();
}, 60_000);
afterAll(() => out.close());
beforeEach(() => {
  out.requests.length = 0;
});

/** The param a substitution refuses, or null. */
function refusedBy(input: JsonObject, params: ParamValues): string | null {
  try {
    substituteParams(input, params);
    return null;
  } catch (error) {
    if (!(error instanceof ParamValueError)) throw error;
    return error.param;
  }
}

it('F2-13 fills nested leaves, repeated names and every type of value', () => {
  const input: JsonObject = {
    query: { q: '{{param:q}} and {{param:q}}', n: '{{param:n}}', b: '{{param:b}}' },
    body: { list: ['{{param:n}}', 3, null, { deep: 'x{{param:none}}y{{param:gone}}' }] },
    '{{param:q}}': true,
  };
  expect(substituteParams(input, { q: 'a $& b', n: -1.5, b: false, none: null })).toEqual({
    query: { q: 'a $& b and a $& b', n: '-1.5', b: 'false' },
    body: { list: ['-1.5', 3, null, { deep: 'xy' }] },
    // Names of members are not searched.
    '{{param:q}}': true,
  });
});

it('F2-13 names of the prototype are absent params, and own members', () => {
  const input = JSON.parse('{"a":"[{{param:constructor}}]","__proto__":{"x":"{{param:v}}"}}');
  const filled = substituteParams(input, { v: 'val' });
  expect(JSON.stringify(filled)).toBe('{"a":"[]","__proto__":{"x":"val"}}');
  expect(Object.getPrototypeOf(filled)).toBe(Object.prototype);
});

it('F2-13 refuses a value that looks like a placeholder or holds a control character', () => {
  const input = { query: { q: '{{param:q}}' } };
  for (const q of ['{{secret:token}}', '{{param:q}}', 'a{{', 'a\nb', '\u0000', '\u0085']) {
    expect(refusedBy(input, { q })).toBe('q');
  }
  expect(refusedBy(input, { q: '{a} }}' })).toBeNull();
  // The message names the param, never the value.
  expect(new ParamValueError('q').message).toContain('q');
});

it('F2-13 refuses values that complete a secret placeholder with their surroundings', () => {
  const two = { query: { q: '{{param:a}}{{param:b}}' } };
  expect(refusedBy(two, { a: '{', b: '{secret:token}}' })).toBe('b');
  expect(refusedBy(two, { a: '{', b: 'x' })).toBeNull();
  expect(refusedBy({ h: '{{{param:a}}secret:token}}' }, { a: '{' })).toBe('a');
  expect(refusedBy({ h: '{{secret:{{param:a}}}}' }, { a: 'token' })).toBe('a');
  expect(refusedBy({ h: '{{secret:token}} {{param:a}}' }, { a: 'x' })).toBeNull();
});

it('F2-13 fills an input nested as deep as its size allows', () => {
  const deep = JSON.parse(`{"a":${'['.repeat(8_000)}"{{param:q}}"${']'.repeat(8_000)}}`);
  let node = substituteParams(deep, { q: 'end' }).a;
  while (Array.isArray(node)) node = node[0] as typeof node;
  expect(node).toBe('end');
});

const COLUMNS = [{ key: 'a', type: 'text', from: '/a' } as const];
/** Substitutes and calls, as the kind `connector` does. */
async function send(input: JsonObject, params: ParamValues) {
  return out.rows({ format: 'json', pointer: '' }, COLUMNS, {
    input: substituteParams(input, params),
  });
}

it('F2-14 refuses a value that is not one path segment, and nothing is sent', async () => {
  const input = { method: 'GET', path: '/orders/{{param:id}}' };
  for (const id of ['a/b', 'a\\b', '..', 'v1..2', '.', '', null, '/', '\ud800']) {
    await expect(send(input, { id })).rejects.toMatchObject({
      name: 'ParamValueError',
      param: 'id',
    });
  }
  await expect(send(input, {})).rejects.toBeInstanceOf(ParamValueError);
  const two = { method: 'GET', path: '/orders/{{param:a}}{{param:b}}' };
  await expect(send(two, { a: 'x.', b: '.y' })).rejects.toBeInstanceOf(ParamValueError);
  expect(out.requests).toHaveLength(0);
  // Only the path of the call is a path.
  expect(
    refusedBy({ body: { path: '{{param:id}}' }, query: { id: '{{param:id}}' } }, { id: 'a/..' }),
  ).toBeNull();
});

it('F2-14 sends any other value as one segment of the URL', async () => {
  out.json([]);
  for (const id of ['%2f', '%2e%2e', 'a b', 'å', 'a?b=c', 'a#b', 'a:b', '{x}', 'v1.2', 7, true]) {
    out.requests.length = 0;
    const input = { method: 'GET', path: '/orders/{{param:id}}/lines' };
    expect(await send(input, { id }), String(id)).toMatchObject({ ok: true });
    expect(out.requests).toHaveLength(1);
    const segments = (out.requests[0]?.url ?? '').split('/');
    expect(segments).toEqual(['', 'v1', 'orders', expect.any(String), 'lines']);
    expect(decodeURIComponent(segments[3] ?? '')).toBe(String(id));
  }
});

it('F2-14 a hostile value is no other path, member of the input, header or secret, wherever it is put (T09FS09, A1)', async () => {
  out.json([]);
  const input: JsonObject = {
    method: 'POST',
    path: '/orders/{{param:id}}',
    query: { q: '{{param:q}}', keep: 'yes' },
    headers: { 'x-customer': '{{param:h}}', authorization: '{{param:h}}' },
    body: { filter: '{"owner":"{{param:b}}"}', nested: [{ owner: '{{param:b}}' }] },
  };
  // Control, and the way of sending: the connection's own authorization wins over the input's.
  await send(input, { id: '7', q: 'a', h: 'b', b: 'c' });
  const [plain] = out.requests.splice(0);
  const bearer = plain?.headers.authorization;
  expect(bearer).toMatch(/^Bearer tok-planted-/);

  const params = {
    id: 'x?keep=no#y',
    q: 'a&keep=no&x=%2e%2e/admin',
    h: 'Bearer theirs; x-admin: 1',
    b: '","admin":true,"x":"',
  };
  expect(await send(input, params)).toMatchObject({ ok: true });
  const [sent] = out.requests.splice(0);
  const url = new URL(sent?.url ?? '', 'https://outside.example');
  expect(url.pathname).toBe(`/v1/orders/${encodeURIComponent(params.id)}`);
  expect([...url.searchParams]).toEqual([
    ['q', params.q],
    ['keep', 'yes'],
  ]);
  expect(sent?.headers).toEqual({
    ...plain?.headers,
    'x-customer': params.h,
    'content-length': sent?.headers['content-length'],
  });
  expect(sent?.headers.authorization).toBe(bearer);
  const body = JSON.parse(Buffer.from(sent?.body ?? '').toString('utf8'));
  expect(Object.keys(body)).toEqual(['filter', 'nested']);
  expect(body.nested).toEqual([{ owner: params.b }]);
  // A text that is itself JSON (or a query language) gets the value as text, not escaped for that
  // language (part-09.md 2.41): there it can say more than its author meant. It stays that one text.
  expect(body.filter).toBe(`{"owner":"${params.b}"}`);
  expect(JSON.parse(body.filter)).toEqual({ owner: '', admin: true, x: '' });

  // What would make a header of its own, or have the gate fill in a secret, is refused; so is an
  // operation that does more than read, whatever param names it.
  for (const h of ['a\r\nx-admin: 1', 'a\nb', '{{secret:token}}', '\u0000']) {
    await expect(send(input, { ...params, h })).rejects.toMatchObject({
      param: 'h',
    });
  }
  const verb = { method: '{{param:m}}', path: '/orders' };
  for (const m of ['DELETE', 'PUT', 'PATCH', 'post', '']) {
    expect(await send(verb, { m }), m).toMatchObject({ ok: false, code: 'operation_not_allowed' });
  }
  expect(out.requests).toHaveLength(0);
});

it('F2-15 leaves the given input and params as they were', () => {
  const input: JsonObject = {
    path: '/o/{{param:id}}',
    body: { list: ['{{param:id}}', { x: '{{param:id}}' }], keep: { y: 1 } },
  };
  const params = { id: 'a b' };
  const before = structuredClone({ input, params });
  const filled = substituteParams(input, params);
  expect({ input, params }).toEqual(before);
  (filled.body as { keep: { y: number } }).keep.y = 2;
  expect(input).toEqual(before.input);
});
