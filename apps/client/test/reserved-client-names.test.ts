// oRPC's client hands some names of a path to JavaScript's own function (`.bind`, `.then`, …): a
// procedure whose last name is one of them is never called and the "call" still succeeds. This walks
// the whole contract of the tenant API. The admin contract is staff code and is not covered here.
import { contract } from '@erp/api-contract';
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
    .map((path) => path.join('.'))
    .sort();

/** The two that exist: each is reached by its path, as `bindInbox` (`parts/bind-inbox.ts`) does. */
const KNOWN = ['inbox.settings.bind', 'schedule.settings.bind'];

const ADVICE =
  'oRPC’s client never calls a procedure with such a last name, and the call still "succeeds". ' +
  'Do not name a procedure so; reach an existing one by its path as `bindInbox` ' +
  '(apps/client/src/views/settings/inbox-setup/parts/bind-inbox.ts) does.';

describe('the names of the contract’s procedures', () => {
  it('finds the procedures of the contract', () => {
    const found = procedures(contract).map((path) => path.join('.'));
    expect(found.length).toBeGreaterThan(100);
    expect(found).toContain('inbox.channels.verify');
    expect(found).toContain('me.get');
  });

  it('has only the two known names that the client cannot call', () => {
    expect(reserved(contract), ADVICE).toEqual(KNOWN);
  });

  it('catches a made-up contract with such a name, at any depth', () => {
    const made = { a: { b: { bind: oc, list: oc } }, toJSON: oc, apply: { get: oc } };
    expect(reserved(made)).toEqual(['a.b.bind', 'toJSON']);
  });
});
