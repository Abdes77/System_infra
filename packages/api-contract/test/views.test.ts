// `viewProcedure` (design part 60, 4.2; autobuild/SPEC.md Q60.20): the input and output of both
// kinds, every refusal by its place and code, the meta a view may have, and the three sets: the
// names of `MODULE_PARTS`, the contract's group `views` and the server's handlers are one.
import { defineModuleParts, defineView, MODULE_PARTS } from '@erp/module-registry';
import { type AnyContractRouter, isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { allMembers, seats } from '../../module-registry/test/fixtures.ts';
import { viewRouter } from '../../server/src/module-views/input.ts';
import { views as servedViews } from '../../server/src/procedures/views/index.ts';
import { f } from '../../settings-registry/src/index.ts';
import {
  contract,
  contractToJson,
  eachProcedure,
  type ProcedureMeta,
  procedure,
  VIEW_LIMIT_DEFAULT,
  VIEW_PARAMS_MAX_BYTES,
  type ViewCall,
  type ViewInput,
  type ViewOutput,
  viewProcedure,
  viewSchemas,
} from '../src/index.ts';

const columns = { name: { type: 'text', labelKey: 'plans:columns.name' } } as const;
const base = { module: 'plans', labelKey: 'plans:views.any', columns, title: 'name' } as const;
/** Kind `rows`, every param optional. */
const search = defineView({
  ...base,
  name: 'search',
  kind: 'rows',
  params: {
    query: {
      field: f.nullable(f.text({ maxLength: 80 }), 'plans:params.any'),
      labelKey: 'plans:params.query',
    },
    ids: {
      field: f.nullable(f.list(f.text(), { maxItems: 3, unique: true }), 'plans:params.any'),
      labelKey: 'plans:params.ids',
    },
  },
});
/** Kind `one` with a required param, large enough for the limit of all params. */
const quote = defineView({
  ...base,
  name: 'quote',
  kind: 'one',
  params: {
    lines: {
      field: f.list(f.text({ multiline: true }), { maxItems: 200 }),
      labelKey: 'plans:params.lines',
    },
  },
});

type Json = Record<string, unknown>;
/** `path code` of each issue; `custom` with its token. */
function refusals(schema: z.ZodType, input: unknown): string[] {
  const parsed = schema.safeParse(input);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) =>
    [issue.path.join('.'), issue.code, ...(issue.code === 'custom' ? [issue.message] : [])].join(
      ' ',
    ),
  );
}
const inputOf = (p: ReturnType<typeof viewProcedure>) => p['~orpc'].inputSchema as z.ZodType;
const outputOf = (p: ReturnType<typeof viewProcedure>) => p['~orpc'].outputSchema as z.ZodType;

describe('the meta of a view', () => {
  it('is of scope tenant and reads, with the feature, the grant and the access of its twin', () => {
    expect(viewProcedure({ feature: 'core' }, seats)['~orpc'].meta).toEqual({
      feature: 'core',
      scope: 'tenant',
      effect: 'read',
    });
    const full = viewProcedure(
      { feature: 'audit.log', grant: ['manageMembers', 'customize'], access: 'lazy' },
      seats,
    );
    expect(full['~orpc'].meta).toEqual({
      feature: 'audit.log',
      grant: ['manageMembers', 'customize'],
      access: 'lazy',
      scope: 'tenant',
      effect: 'read',
    });
    expect(full['~orpc'].errorMap).toEqual(
      procedure({ feature: 'core', scope: 'tenant' })['~orpc'].errorMap,
    );
  });

  it('takes nothing that is no read or opens it elsewhere, by type and when it runs', () => {
    const feature = 'core';
    // @ts-expect-error a view reads
    expect(() => viewProcedure({ feature, effect: 'change' }, seats)).toThrow(/"effect"/);
    // @ts-expect-error a view answers a member of a tenant
    expect(() => viewProcedure({ feature, scope: 'public' }, seats)).toThrow(/"scope"/);
    // @ts-expect-error a view follows the stage of the workspace
    expect(() => viewProcedure({ feature, lockExempt: true }, seats)).toThrow(/"lockExempt"/);
    // @ts-expect-error a view grows no quota
    expect(() => viewProcedure({ feature, quota: 'records.count' }, seats)).toThrow(/"quota"/);
    // @ts-expect-error a view is not in the public API
    expect(() => viewProcedure({ feature, publicApi: true }, seats)).toThrow(/"publicApi"/);
  });

  it('cannot be changed afterwards: it is a procedure and no builder', () => {
    const view = viewProcedure({ feature: 'core' }, seats);
    expect(isContractProcedure(view)).toBe(true);
    for (const method of ['meta', '$meta', 'input', 'output', 'errors', 'route']) {
      expect(method in view, method).toBe(false);
    }
  });

  it.each([
    ['another group', { ...seats, procedure: 'members.list' }],
    ['another view', { ...seats, procedure: 'views.members.all' }],
    ['a longer path', { ...seats, module: 'members.x', procedure: 'views.members.x.seats' }],
    ['no name', { ...seats, name: '', procedure: 'views.members.' }],
    ['a step up', { ...seats, name: '__proto__', procedure: 'views.members.__proto__' }],
  ])('throws for a spec that is not of views.<module>.<name>: %s', (_, spec) => {
    expect(() => viewProcedure({ feature: 'core' }, spec)).toThrow(/views\.<module>\.<name>/);
  });
});

describe('the input of a view', () => {
  const rows = inputOf(viewProcedure({ feature: 'core' }, search));
  const one = inputOf(viewProcedure({ feature: 'core' }, quote));
  const none = inputOf(viewProcedure({ feature: 'core' }, seats));
  const filter = { v: 1, root: { op: 'eq', left: { field: 'name' }, right: { value: 'Ann' } } };

  it('of kind rows takes params, filter, sort, limit and cursor', () => {
    const input = {
      params: { query: 'an', ids: ['a', 'b'] },
      filter,
      sort: [
        { column: 'name', dir: 'asc' },
        { column: 'at', dir: 'desc' },
      ],
      limit: 100,
      cursor: 'c',
    };
    expect(rows.parse(input)).toEqual(input);
  });

  it('gives a param that was left out as null, and says nothing of a limit nobody named', () => {
    const empty = { params: { query: null, ids: null } };
    for (const input of [undefined, {}, { params: undefined }, { params: {} }]) {
      expect(rows.parse(input)).toEqual(empty);
    }
    expect(rows.parse({ params: { query: ' an ' } })).toEqual({
      params: { query: 'an', ids: null },
    });
    expect(VIEW_LIMIT_DEFAULT).toBe(25);
  });

  it('of kind one takes params alone; a view without params takes a call without input', () => {
    expect(one.parse({ params: { lines: ['a'] } })).toEqual({ params: { lines: ['a'] } });
    for (const input of [undefined, {}, { params: {} }]) {
      expect(none.parse(input)).toEqual({ params: {} });
    }
  });

  it.each<[string, z.ZodType, unknown, string[]]>([
    ['an unknown member of the input', rows, { page: 2 }, [' unrecognized_keys']],
    ['a tenant in the input', rows, { tenantId: 'b' }, [' unrecognized_keys']],
    ['no object', rows, 'x', [' invalid_type']],
    ['null', rows, null, [' invalid_type']],
    ['a list', rows, [], [' invalid_type']],
    ['a map', rows, new Map<string, unknown>([['tenantId', 'b']]), [' invalid_type']],
    ['a set', none, new Set(['b']), [' invalid_type']],
    ['a date', none, new Date(0), [' invalid_type']],
    ['a file', none, new Blob(['b']), [' invalid_type']],
    ['a filter of kind one', none, { filter }, [' unrecognized_keys']],
    ['a sort of kind one', none, { sort: [] }, [' unrecognized_keys']],
    ['a limit of kind one', none, { limit: 1 }, [' unrecognized_keys']],
    ['a cursor of kind one', none, { cursor: 'c' }, [' unrecognized_keys']],
    ['an unknown param', rows, { params: { tenantId: 'b' } }, ['params unrecognized_keys']],
    ['a param of a view without any', none, { params: { a: 1 } }, ['params unrecognized_keys']],
    [
      'a param named __proto__',
      rows,
      { params: JSON.parse('{"__proto__": {"query": "x"}}') },
      ['params unrecognized_keys'],
    ],
    ['a param of a wrong type', rows, { params: { query: 7 } }, ['params.query invalid_type']],
    ['a param too long', rows, { params: { query: 'a'.repeat(81) } }, ['params.query too_big']],
    ['a wrong entry of a list', rows, { params: { ids: ['a', 7] } }, ['params.ids.1 invalid_type']],
    [
      'an entry given twice',
      rows,
      { params: { ids: ['a', 'A'] } },
      ['params.ids.1 custom duplicate'],
    ],
    ['params that are a list', rows, { params: [] }, ['params invalid_type']],
    ['params that are null', rows, { params: null }, ['params invalid_type']],
    ['params that are a map', rows, { params: new Map([['a', 1]]) }, ['params invalid_type']],
    ['params that are a date', rows, { params: new Date(0) }, ['params invalid_type']],
    ['params that are no JSON', rows, { params: { query: 1n } }, ['params invalid_type']],
    ['a missing required param', one, { params: {} }, ['params.lines invalid_type']],
    [
      'a required param that is null',
      one,
      { params: { lines: null } },
      ['params.lines invalid_type'],
    ],
    ['no params where one is required', one, {}, ['params invalid_type']],
    ['no input where a param is required', one, undefined, [' invalid_type']],
    [
      'a filter that is none',
      rows,
      { filter: { v: 2 } },
      ['filter.v invalid_value', 'filter.root invalid_union'],
    ],
    ['a filter that is null', rows, { filter: null }, ['filter invalid_type']],
    [
      'a sort by three',
      rows,
      { sort: ['a', 'b', 'c'].map((column) => ({ column, dir: 'asc' })) },
      ['sort too_big'],
    ],
    ['a sort without direction', rows, { sort: [{ column: 'a' }] }, ['sort.0.dir invalid_value']],
    [
      'an unknown member of a sort',
      rows,
      { sort: [{ column: 'a', dir: 'asc', nulls: 'first' }] },
      ['sort.0 unrecognized_keys'],
    ],
    ['a limit of 0', rows, { limit: 0 }, ['limit too_small']],
    ['a limit of 101', rows, { limit: 101 }, ['limit too_big']],
    ['half a row', rows, { limit: 1.5 }, ['limit invalid_type']],
    ['a cursor that is no text', rows, { cursor: 7 }, ['cursor invalid_type']],
  ])('refuses %s', (_, schema, input, expected) => {
    expect(refusals(schema, input)).toEqual(expected);
  });

  it.each(['not', 'and', 'or'])(
    'refuses a filter of 20,000 levels of "%s" and reads one of 90',
    (op) => {
      const nested = (levels: number) => {
        let root: unknown = { op: 'empty', arg: { field: 'name' } };
        for (let i = 0; i < levels; i++)
          root = op === 'not' ? { op, arg: root } : { op, args: [root] };
        return { filter: { v: 1, root } };
      };
      expect(refusals(rows, nested(20_000))).toEqual(['filter custom filter_too_complex']);
      expect(rows.parse(nested(90))).toMatchObject(nested(90));
    },
  );

  /** Params whose JSON has exactly `bytes` bytes in UTF-8. */
  function paramsOf(bytes: number, letter: string): Json {
    const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
    const line = letter.repeat(1000);
    const lines: string[] = [];
    while (size({ lines: [...lines, line, ''] }) <= bytes) lines.push(line);
    lines.push('');
    lines[lines.length - 1] = 'a'.repeat(bytes - size({ lines }));
    expect(size({ lines })).toBe(bytes);
    return { lines };
  }

  it.each(['a', 'å', '界'])('takes params of 128 kB of "%s" and not one byte more', (letter) => {
    expect(VIEW_PARAMS_MAX_BYTES).toBe(128 * 1024);
    expect(refusals(one, { params: paramsOf(VIEW_PARAMS_MAX_BYTES, letter) })).toEqual([]);
    expect(refusals(one, { params: paramsOf(VIEW_PARAMS_MAX_BYTES + 1, letter) })).toEqual([
      'params custom too_large',
    ]);
  });

  it('looks at the size first, so what is too large is refused as that alone', () => {
    const params = { lines: 7, other: 'a'.repeat(VIEW_PARAMS_MAX_BYTES) };
    expect(refusals(one, { params })).toEqual(['params custom too_large']);
  });

  it('is described as JSON Schema, with the params of the spec', () => {
    const described = contractToJson({
      search: viewProcedure({ feature: 'core' }, search),
      quote: viewProcedure({ feature: 'core' }, quote),
    }).procedures;
    const [byQuote, bySearch] = described.map((p) => p.input);
    expect(bySearch).toMatchObject({
      additionalProperties: false,
      properties: {
        params: { additionalProperties: false, properties: { query: {}, ids: {} } },
        filter: { required: ['root', 'v'] },
      },
    });
    expect(bySearch).not.toHaveProperty('required');
    expect(byQuote).toMatchObject({
      required: ['params'],
      properties: { params: { required: ['lines'] } },
    });
  });
});

describe('the output of a view', () => {
  const row = {
    id: 'r1',
    version: 3,
    values: { name: 'Ann', sum: { amount: 5, currency: 'EUR' } },
    can: ['remove'],
  };
  const bare = { id: 'r2', values: {} };

  it('of kind rows holds rows, the next cursor, the hidden columns and the word truncated', () => {
    const output = outputOf(viewProcedure({ feature: 'core' }, search));
    const page = { rows: [row, bare], nextCursor: 'c', hidden: ['sum'] };
    expect(output.parse(page)).toEqual(page);
    const last = { rows: [], nextCursor: null, hidden: [], truncated: true };
    expect(output.parse(last)).toEqual(last);
    expect(refusals(output, { ...page, truncated: false })).toEqual(['truncated invalid_value']);
    expect(refusals(output, { rows: [{ values: {} }], hidden: [] })).toEqual([
      'rows.0.id invalid_type',
      'nextCursor invalid_type',
    ]);
  });

  it('of kind one holds a row or null, and the hidden columns', () => {
    const output = outputOf(viewProcedure({ feature: 'core' }, quote));
    expect(output.parse({ row, hidden: [] })).toEqual({ row, hidden: [] });
    expect(output.parse({ row: null, hidden: ['sum'] })).toEqual({ row: null, hidden: ['sum'] });
    expect(refusals(output, { hidden: [] })).toEqual(['row invalid_type']);
  });

  it('lets nothing out that is no part of a row', () => {
    const output = outputOf(viewProcedure({ feature: 'core' }, quote));
    expect(output.parse({ row: { ...bare, secret: 'x' }, hidden: [], total: 9 })).toEqual({
      row: bare,
      hidden: [],
    });
  });
});

/** The types a caller, a handler and a page see are those of the schemas. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Search = typeof search;
type Quote = typeof quote;
const typed: [
  Same<undefined extends ViewInput<Search> ? true : false, true>,
  Same<undefined extends ViewInput<Quote> ? true : false, false>,
  Same<ViewInput<Quote>, { params: { lines: string[] } }>,
  Same<ViewCall<Search>['params'], { query: string | null; ids: string[] | null }>,
  Same<ViewCall<Search>['limit'], number | undefined>,
  Same<keyof ViewCall<Quote>, 'params'>,
  Same<keyof ViewOutput<Quote>, 'row' | 'hidden'>,
  Same<keyof ViewOutput<Search>, 'rows' | 'nextCursor' | 'hidden' | 'truncated'>,
] = [true, true, true, true, true, true, true, true];

it('types what is left out', () => {
  expect(typed).not.toContain(false);
  const input = viewSchemas(search).input;
  const call: ViewInput<Search> = { params: { query: 'a' }, sort: [{ column: 'a', dir: 'asc' }] };
  expect(input.parse(call).params.ids).toBeNull();
});

// ---------- the three sets ----------

interface Sides {
  parts: readonly { views: readonly Parameters<typeof viewSchemas>[0][] }[];
  contract: AnyContractRouter;
  server: AnyContractRouter;
}

/** What the names, the contract's group and the server's group do not have in common. */
function differences({ parts, contract, server }: Sides): string[] {
  const at = (router: AnyContractRouter) => {
    const found = new Map<string, AnyContractRouter>();
    eachProcedure(router, (path, p) => found.set(path.join('.'), p));
    return found;
  };
  const specs = new Map(parts.flatMap(({ views }) => views).map((view) => [view.fullName, view]));
  const [declared, served] = [at(contract), at(server)];
  const problems: string[] = [];
  for (const name of [...new Set([...specs.keys(), ...declared.keys(), ...served.keys()])].sort()) {
    const spec = specs.get(name);
    const p = declared.get(name);
    const handler = served.get(name);
    if (!spec) problems.push(`${name}: not in MODULE_PARTS`);
    if (!p) problems.push(`${name}: not in the contract`);
    if (!handler) problems.push(`${name}: no handler`);
    if (p && isContractProcedure(p)) {
      const meta = p['~orpc'].meta as ProcedureMeta;
      const { effect, publicApi, scope } = meta;
      if (scope !== 'tenant') problems.push(`${name}: its scope is ${scope}`);
      if (effect !== 'read') problems.push(`${name}: its effect is ${effect}`);
      if (publicApi !== undefined) problems.push(`${name}: in the public API`);
      for (const member of ['lockExempt', 'quota'] as const) {
        if (meta[member] !== undefined) problems.push(`${name}: its meta names ${member}`);
      }
      if (spec) {
        const shape = (procedure: AnyContractRouter) => {
          const [json] = contractToJson({ procedure }).procedures;
          return JSON.stringify([json?.input, json?.output]);
        };
        if (shape(p) !== shape(viewProcedure({ feature: 'core' }, spec))) {
          problems.push(`${name}: not of the shape of its spec`);
        }
      }
      if (handler && isContractProcedure(handler)) {
        if (!('handler' in handler['~orpc'])) problems.push(`${name}: no handler`);
        if (handler['~orpc'].inputSchema !== p['~orpc'].inputSchema) {
          problems.push(`${name}: the handler is of another procedure`);
        }
      }
    }
  }
  return problems;
}

describe('the three sets', () => {
  const all = viewProcedure({ feature: 'core', grant: 'manageMembers' }, allMembers);
  const seatsOf = viewProcedure({ feature: 'core' }, seats);
  const good = { members: { all, seats: seatsOf } };
  const parts = [defineModuleParts('members', { views: [allMembers, seats], operations: [] })];
  /** The server's group for a contract, as `impl` makes it. */
  const serve = (views: AnyContractRouter): AnyContractRouter => {
    if (!isContractProcedure(views)) {
      return Object.fromEntries(Object.entries(views).map(([key, v]) => [key, serve(v)]));
    }
    const handled = { ...views['~orpc'], middlewares: [], handler: () => null };
    return { '~orpc': { ...handled, inputValidationIndex: 0, outputValidationIndex: 0 } } as never;
  };
  const served = (views: AnyContractRouter) =>
    viewRouter(serve(views) as never) as AnyContractRouter;

  it('are one: every name of MODULE_PARTS has its procedure and its handler, and none has more', () => {
    expect(
      differences({ parts: MODULE_PARTS, contract: contract.views, server: servedViews }),
    ).toEqual([]);
  });

  it('are one in a fixture of two views, a retired one among them', () => {
    expect(allMembers.retired).toBe(true);
    expect(differences({ parts, contract: good, server: served(good) })).toEqual([]);
  });

  it.each<[string, Partial<Sides>, string[]]>([
    ['the names', { parts: [{ views: [allMembers] }] }, ['members.seats: not in MODULE_PARTS']],
    [
      'all names',
      { parts: [] },
      ['members.all: not in MODULE_PARTS', 'members.seats: not in MODULE_PARTS'],
    ],
    ['the contract', { contract: { members: { all } } }, ['members.seats: not in the contract']],
    ['the server', { server: served({ members: { all } }) }, ['members.seats: no handler']],
    [
      'the server, the contract in its place',
      { server: good },
      ['members.all: no handler', 'members.seats: no handler'],
    ],
  ])('fail when one is missing in %s', (_, side, expected) => {
    expect(differences({ parts, contract: good, server: served(good), ...side })).toEqual(expected);
  });

  it.each<[string, Json, string[]]>([
    ['that changes', { effect: 'change' }, ['members.seats: its effect is change']],
    ['of the public API', { publicApi: true }, ['members.seats: in the public API']],
    ['without a session', { scope: 'public' }, ['members.seats: its scope is public']],
    ['that a lock lets by', { lockExempt: true }, ['members.seats: its meta names lockExempt']],
    ['with a quota', { quota: 'records.count' }, ['members.seats: its meta names quota']],
  ])('fail for a procedure %s', (_, more, expected) => {
    const { input, output } = viewSchemas(seats);
    const meta = { feature: 'core', scope: 'tenant', effect: 'read', ...more } as ProcedureMeta;
    const views = { members: { all, seats: procedure(meta).input(input).output(output) } };
    expect(differences({ parts, contract: views, server: served(views) })).toEqual(expected);
  });

  it('fail for a procedure of another spec and for a handler of another procedure', () => {
    const swapped = { members: { all: seatsOf, seats: seatsOf } };
    expect(differences({ parts, contract: swapped, server: served(swapped) })).toEqual([
      'members.all: not of the shape of its spec',
    ]);
    expect(differences({ parts, contract: good, server: served(swapped) })).toEqual([
      'members.all: the handler is of another procedure',
    ]);
  });
});
