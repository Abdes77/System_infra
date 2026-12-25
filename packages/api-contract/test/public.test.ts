import type { AnyContractRouter } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import {
  contract,
  eachProcedure,
  PUBLIC_API_VERSION,
  procedurePaths,
  publicContract,
  publicPaths,
} from '../src/index.ts';

const TEN = [
  'publicApi.schema',
  'publicApi.self',
  'records.create',
  'records.get',
  'records.labels',
  'records.list',
  'records.remove',
  'records.search',
  'records.totals',
  'records.update',
];

// A leaf `isContractProcedure` accepts: an plain object with `~orpc` holding a meta, a route and an errorMap.
const leaf = (meta: Record<string, unknown>) =>
  ({
    '~orpc': { meta, errorMap: {}, route: {}, inputSchema: undefined, outputSchema: undefined },
  }) as never;

function leafAt(router: unknown, path: string): unknown {
  return path.split('.').reduce((n, k) => (n as Record<string, unknown>)[k], router);
}

describe('public contract', () => {
  it('names exactly the eight record procedures and the two of `publicApi`, sorted', () => {
    expect(publicPaths(contract)).toEqual(TEN);
  });

  it('reduces the contract to them, with the same leaf objects', () => {
    const reduced = publicContract(contract);
    expect(procedurePaths(reduced)).toEqual(TEN);
    expect(Object.keys(reduced).sort()).toEqual(['publicApi', 'records']);
    for (const path of TEN) expect(leafAt(reduced, path)).toBe(leafAt(contract, path));
  });

  it('applies the rule to every public procedure: tenant scope, no grant, not lock-exempt', () => {
    let seen = 0;
    const reduced = publicContract(contract);
    eachProcedure(reduced, (path, p) => {
      const meta = (p as never as { '~orpc': { meta: Record<string, unknown> } })['~orpc'].meta;
      seen++;
      expect(meta.publicApi, path.join('.')).toBe(true);
      expect(meta.scope, path.join('.')).toBe('tenant');
      expect(meta.grant, path.join('.')).toBeUndefined();
      expect(meta.lockExempt === true, path.join('.')).toBe(false);
    });
    expect(seen).toBe(TEN.length);
  });

  it('keeps `records.search` on its own feature', () => {
    const meta = (
      leafAt(contract, 'records.search') as { '~orpc': { meta: Record<string, unknown> } }
    )['~orpc'].meta;
    expect(meta.feature).toBe('records.search');
  });

  it('reduces a synthetic router: nested groups, a non-public procedure, a group with none', () => {
    const a = leaf({ feature: 'core', scope: 'tenant', publicApi: true });
    const b = leaf({ feature: 'core', scope: 'tenant', publicApi: true });
    const c = leaf({ feature: 'core', scope: 'tenant' });
    const d = leaf({ feature: 'core', scope: 'tenant', publicApi: true });
    const router = {
      top: a,
      secret: c,
      none: { x: c, y: leaf({ feature: 'core', scope: 'app' }) },
      deep: { one: { two: b, hidden: c }, three: d },
    } as unknown as AnyContractRouter;
    expect(publicPaths(router)).toEqual(['deep.one.two', 'deep.three', 'top']);
    const reduced = publicContract(router) as unknown as Record<string, unknown>;
    expect(procedurePaths(reduced as never)).toEqual(['deep.one.two', 'deep.three', 'top']);
    expect(Object.keys(reduced).sort()).toEqual(['deep', 'top']);
    expect(reduced.top).toBe(a);
    expect(leafAt(reduced, 'deep.one.two')).toBe(b);
    expect(leafAt(reduced, 'deep.three')).toBe(d);
    expect(Object.keys((reduced.deep as Record<string, unknown>).one as object)).toEqual(['two']);
  });

  it('gives an empty router when nothing is public', () => {
    const router = { g: { p: leaf({ feature: 'core', scope: 'tenant' }) } } as never;
    expect(publicPaths(router)).toEqual([]);
    expect(publicContract(router)).toEqual({});
  });

  it('does not take `publicApi` values other than true', () => {
    const router = { p: leaf({ publicApi: false }), q: leaf({ publicApi: 'true' }) } as never;
    expect(publicPaths(router)).toEqual([]);
  });

  it('is version v1', () => {
    expect(PUBLIC_API_VERSION).toBe('v1');
  });
});
