// The guard of `apps/client/test/reserved-client-names.test.ts` for the admin contract, which the
// client app may not import: a procedure whose last name oRPC's client hands to JavaScript's own
// function (`.bind`, `.then`, …) is never called, and the "call" still succeeds.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { RECURSIVE_CLIENT_UNWRAP_KEYS } from '@orpc/client';
import { isContractProcedure, oc } from '@orpc/contract';
import { describe, expect, it } from 'vitest';

/** Every procedure of a contract by its dotted path. */
function procedures(node: unknown, path: string[] = []): string[][] {
  if (isContractProcedure(node)) return [path];
  if (typeof node !== 'object' || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => procedures(value, [...path, key]));
}
const reserved = (node: unknown): string[] =>
  procedures(node)
    .filter((path) => RECURSIVE_CLIENT_UNWRAP_KEYS.has(path.at(-1) as string))
    .map((path) => path.join('.'));

describe('the names of the admin contract’s procedures', () => {
  it('finds every procedure of the contract', () => {
    const found = procedures(adminContract).map((path) => path.join('.'));
    expect(found.sort()).toEqual(
      contractToJson(adminContract)
        .procedures.map((p) => p.path)
        .sort(),
    );
    expect(found).toContain('staff.me');
  });

  it('has none that the client cannot call', () => {
    expect(
      reserved(adminContract),
      'oRPC’s client never calls such a name: choose another',
    ).toEqual([]);
  });

  it('catches a made-up contract with such a name, at any depth', () => {
    expect(reserved({ a: { b: { bind: oc, list: oc } }, toJSON: oc })).toEqual([
      'a.b.bind',
      'toJSON',
    ]);
  });
});
