// contractToJson: a stable description of a contract for the compatibility check.
import { oc } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  contract,
  contractToJson,
  portalContract,
  procedure,
  procedureMetas,
  procedurePaths,
  publicContract,
} from '../src/index.ts';

const reversed = (router: object): object =>
  'meta' in ((router as { '~orpc'?: object })['~orpc'] ?? {})
    ? router
    : Object.fromEntries(
        Object.entries(router)
          .reverse()
          .map(([k, v]) => [k, reversed(v as object)]),
      );

describe('contractToJson', () => {
  it('gives the same text on every call', () => {
    const a = JSON.stringify(contractToJson(contract));
    const b = JSON.stringify(contractToJson(contract));
    expect(a).toBe(b);
  });

  it('does not depend on the order the contract was written in', () => {
    const shuffled = reversed(contract) as typeof contract;
    expect(Object.keys(shuffled)[0]).toBe('billing');
    expect(JSON.stringify(contractToJson(shuffled))).toBe(JSON.stringify(contractToJson(contract)));
  });

  it('sorts object keys whatever the order of the schema members', () => {
    const one = {
      x: procedure({ feature: 'core', scope: 'tenant' }).input(
        z.object({ a: z.string(), b: z.number() }),
      ),
    };
    const two = {
      x: procedure({ scope: 'tenant', feature: 'core' }).input(
        z.object({ b: z.number(), a: z.string() }),
      ),
    };
    expect(JSON.stringify(contractToJson(one))).toBe(JSON.stringify(contractToJson(two)));
  });

  it('describes every procedure with path, meta, input, output and errors as plain JSON', () => {
    const json = contractToJson(contract);
    expect(json.format).toBe(1);
    expect(json.procedures.map((p) => p.path)).toEqual(procedurePaths(contract));
    expect(JSON.parse(JSON.stringify(json))).toEqual(json);
    const list = json.procedures.find((p) => p.path === 'records.list');
    expect(list?.meta).toEqual({
      feature: 'core',
      scope: 'tenant',
      effect: 'read',
      publicApi: true,
    });
    expect(list?.input).toMatchObject({ type: 'object', required: ['typeId'] });
    expect(list?.output).toMatchObject({ type: 'object', required: ['nextCursor', 'rows'] });
    expect(list?.errors.CONFLICT?.status).toBe(409);
    const me = json.procedures.find((p) => p.path === 'me.get');
    expect(me?.input).toBeNull();
    expect(me?.meta).toEqual({
      feature: 'core',
      lockExempt: true,
      scope: 'tenant',
      effect: 'read',
    });
  });

  it('refuses a schema it cannot describe', () => {
    const odd = {
      x: oc.input({
        '~standard': { version: 1, vendor: 'x', validate: (v: unknown) => ({ value: v }) },
      }),
    };
    expect(() => contractToJson(odd)).toThrow(/x input: only Zod schemas/);
  });
});

describe('procedureMetas', () => {
  it.each([
    ['the whole contract', contract],
    ['its public part', publicContract(contract)],
    ['the contract of the portal', portalContract],
  ])('gives the paths and metas of contractToJson: %s', (_what, router) => {
    const metas = procedureMetas(router);
    expect(metas.size).toBeGreaterThan(0);
    expect(JSON.stringify([...metas])).toBe(
      JSON.stringify(
        contractToJson(router).procedures.map((p) => [p.path.replaceAll('.', '/'), p.meta]),
      ),
    );
  });
});
