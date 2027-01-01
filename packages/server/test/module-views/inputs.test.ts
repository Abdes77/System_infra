// The isolation input of a view made from its spec (./inputs.ts), and what a refused input answers:
// `VALIDATION` with place and code, without the handler (../../src/module-views/input.ts), on a
// router of its own and not on one of the product.
import { VIEW_PARAMS_MAX_BYTES, viewProcedure } from '@erp/api-contract';
import { defineView } from '@erp/module-registry';
import { f } from '@erp/settings-registry';
import { call, implement, ORPCError, os, type RouterClient } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { viewRouter } from '../../src/module-views/input.ts';
import { views } from '../../src/procedures/views/index.ts';
import type { ProcedureEntry, TenantIds } from '../isolation-inputs/types.ts';
import { viewInput } from './inputs.ts';

const columns = { name: { type: 'text', labelKey: 'plans:columns.name' } } as const;
const base = { module: 'plans', labelKey: 'plans:views.any', columns, title: 'name' } as const;
const all = defineView({ ...base, name: 'all', kind: 'rows' });
const ofMember = defineView({
  ...base,
  name: 'ofMember',
  kind: 'rows',
  params: {
    memberId: { field: f.text({ minLength: 1 }), labelKey: 'plans:params.member' },
    day: {
      field: f.nullable(f.text(), 'plans:params.any'),
      labelKey: 'plans:params.day',
    },
  },
});

describe('viewInput', () => {
  const ids = { memberId: 'member-a' } as TenantIds;

  it('gives a view without params the empty input and nothing to swap', () => {
    const entry: ProcedureEntry = viewInput(all);
    expect(entry.input(ids)).toEqual({});
    expect(entry.swap).toEqual({});
    expect('valid' in entry).toBe(false);
  });

  it('gives a view with an id among its params that id, swapped as the suite swaps it', () => {
    const entry: ProcedureEntry = viewInput(ofMember, {
      params: (t) => ({ memberId: t.memberId, day: null }),
      swap: { memberId: 'spareId' },
      valid: [200, 404],
    });
    expect(entry.input(ids)).toEqual({ params: { memberId: 'member-a', day: null } });
    expect(entry.input({ ...ids, memberId: 'member-b' })).toEqual({
      params: { memberId: 'member-b', day: null },
    });
    expect(entry.swap).toEqual({ memberId: 'spareId' });
    expect(entry.valid).toEqual([200, 404]);
  });

  it('gives a view the filter that names an id, with and without params', () => {
    const filter = (t: TenantIds) =>
      ({
        v: 1,
        root: { op: 'eq', left: { field: 'name' }, right: { value: t.memberId } },
      }) as const;
    const swap = { memberId: 'memberId' } as const;
    const plain: ProcedureEntry = viewInput(all, { filter, swap });
    expect(plain.input(ids)).toEqual({ filter: filter(ids) });
    expect(JSON.stringify(plain.input({ ...ids, memberId: 'member-b' }))).toContain('member-b');
    expect(plain.swap).toEqual(swap);
    const params = () => ({ memberId: 'x', day: null });
    expect(viewInput(ofMember, { params, filter }).input(ids)).toEqual({
      params: params(),
      filter: filter(ids),
    });
  });

  it('refuses a view whose params nobody named, and params or a swap where there are none', () => {
    expect(() => viewInput(ofMember)).toThrow(/takes params/);
    const partly = viewInput(ofMember, { params: (t) => ({ memberId: t.memberId }) as never });
    expect(() => partly.input(ids)).toThrow(/name the params day/);
    expect(() => viewInput(all, { params: () => ({}) })).toThrow(/takes no params/);
    expect(() => viewInput(all, { swap: { memberId: 'memberId' } })).toThrow(/takes no params/);
  });
});

describe('a refused input of a view', () => {
  const contract = {
    views: {
      plans: {
        all: viewProcedure({ feature: 'core' }, all),
        ofMember: viewProcedure({ feature: 'core' }, ofMember),
      },
    },
  };
  const impl = implement(contract);
  let called: unknown[] = [];
  beforeEach(() => {
    called = [];
  });
  const page = { rows: [], nextCursor: null, hidden: [] };
  const other = os.input(z.string()).handler(() => null);
  const group = viewRouter({
    plans: {
      all: impl.views.plans.all.handler(({ input }) => {
        called.push(input);
        return page;
      }),
      ofMember: impl.views.plans.ofMember.handler(async ({ input }) => {
        called.push(input);
        // Another procedure refuses what the handler gives it.
        if (input.params.day === 'inner') await call(other, 7 as never);
        if (input.params.day === 'broken') throw new Error('a fault of the code');
        return page;
      }),
    },
  });
  // The client's types come out of the router as `impl` gives them.
  type Client = RouterClient<typeof group>;
  type Input = Parameters<Client['plans']['ofMember']>[0];

  /** The answer of the router to a request, as the request path gives it one. */
  async function ask(path: string, json?: unknown, meta?: unknown) {
    const handler = new RPCHandler({ views: group });
    const { response } = await handler.handle(
      new Request(`http://t.test/api/rpc/views/plans/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        ...(json !== undefined && { body: JSON.stringify({ json, meta }) }),
      }),
      { prefix: '/api/rpc', context: {} },
    );
    const body = (await response?.json()) as { json: unknown };
    return { status: response?.status, body: body.json };
  }
  const invalid = (...issues: [string, string][]) => ({
    status: 422,
    body: {
      defined: true,
      code: 'VALIDATION',
      status: 422,
      message: 'Invalid input',
      data: { issues: issues.map(([path, code]) => ({ path, code })) },
    },
  });

  it('answers a good call, and one without input', async () => {
    const input: Input = { params: { memberId: 'm' }, limit: 5 };
    expect(await ask('ofMember', input)).toEqual({ status: 200, body: page });
    expect(await ask('all')).toEqual({ status: 200, body: page });
    expect(called).toEqual([{ params: { memberId: 'm', day: null }, limit: 5 }, { params: {} }]);
  });

  it.each<[string, unknown, [string, string][]]>([
    [
      'an unknown member',
      { tenantId: 'b' },
      [
        ['params', 'invalid_type'],
        ['', 'unrecognized_keys'],
      ],
    ],
    ['an unknown param', { params: { memberId: 'm', x: 1 } }, [['params', 'unrecognized_keys']]],
    ['a missing param', { params: {} }, [['params.memberId', 'invalid_type']]],
    ['a wrong type', { params: { memberId: 7 } }, [['params.memberId', 'invalid_type']]],
    [
      'params over 128 kB',
      { params: { memberId: 'a'.repeat(VIEW_PARAMS_MAX_BYTES) } },
      [['params', 'too_large']],
    ],
    [
      'a sort without direction',
      { params: { memberId: 'm' }, sort: [{ column: 'name' }] },
      [['sort.0.dir', 'invalid_value']],
    ],
    ['no input', undefined, [['', 'invalid_type']]],
  ])('is VALIDATION and calls no handler: %s', async (_, input, issues) => {
    expect(await ask('ofMember', input)).toEqual(invalid(...issues));
    expect(called).toEqual([]);
  });

  it.each<[string, unknown, number]>([
    ['a map', [['tenantId', 'b']], 7],
    ['a set', ['b'], 6],
    ['a date', '2026-01-01T00:00:00.000Z', 1],
  ])('is VALIDATION for a whole input that the protocol sends as %s', async (_, json, type) => {
    // `all` takes a call without input, so what is read as an object without members would pass.
    expect(await ask('all', json, [[type]])).toEqual(invalid(['', 'invalid_type']));
    expect(called).toEqual([]);
  });

  it('is the same through a direct call, as the assistant makes it', async () => {
    const refused = await call(group.plans.ofMember, { params: { memberId: 7 } } as never).catch(
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(ORPCError);
    expect(refused).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'params.memberId', code: 'invalid_type' }] },
    });
    expect(called).toEqual([]);
  });

  it('never repeats what was sent', async () => {
    const { body } = await ask('ofMember', {
      params: { memberId: 'm', [`secret-${'x'}`]: 'mine' },
    });
    expect(JSON.stringify(body)).not.toMatch(/secret|mine/);
  });

  it('leaves every other error as it is', async () => {
    const params = { memberId: 'm' };
    expect(await ask('ofMember', { params: { ...params, day: 'broken' } })).toMatchObject({
      status: 500,
    });
    // `VALIDATION` would tell the caller of a fault in an input that is not the caller's.
    expect(await ask('ofMember', { params: { ...params, day: 'inner' } })).toMatchObject({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    });
  });

  it('stands on every handler of the product', () => {
    const first = (p: unknown) =>
      (p as { '~orpc': { middlewares: unknown[] } })['~orpc'].middlewares[0];
    const refusal = first(group.plans.all);
    expect(refusal).toBeTypeOf('function');
    for (const [module, handlers] of Object.entries(views)) {
      for (const [name, handler] of Object.entries(handlers as object)) {
        expect(first(handler), `${module}.${name}`).toBe(refusal);
      }
    }
  });
});
