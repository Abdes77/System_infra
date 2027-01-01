// The scope matrix (design part 12, 5.3; KPI K2) on `json` storage, and the cases about the whole
// matrix. `scopes-table.test.ts` runs it on `table` storage; the shared body is `scopes-cases.ts`.
import { expect, it } from 'vitest';
import { roleSets } from '../contract/matrix-oracle.ts';
import { scopeMatrix } from './scopes-cases.ts';
import { type Outcome, STORAGES, scopeCases, scopesSchema, typesOf } from './scopes-oracle.ts';

it('the scope matrix has at least 400 cases (design part 12, 5.3)', () => {
  const count = STORAGES.reduce((n, storage) => {
    const types = typesOf(scopesSchema(storage));
    return n + scopeCases(types, roleSets(types.contact)).length;
  }, 0);
  expect(count).toBeGreaterThanOrEqual(400);
});

it('every action has cases it allows and cases it refuses (design part 12, 5.3)', () => {
  const types = typesOf(scopesSchema('json'));
  /** Allowed: the record is shown, listed, saved or deleted; anything else is a refusal. */
  const allowed = (o: Outcome) =>
    o === 'deleted' || (typeof o === 'object' && !('listed' in o && !o.listed));
  const kinds = new Map<string, Set<boolean>>();
  for (const c of scopeCases(types, roleSets(types.contact))) {
    const seen = kinds.get(c.action) ?? new Set<boolean>();
    seen.add(allowed(c.expected));
    kinds.set(c.action, seen);
  }
  expect(
    Object.fromEntries([...kinds].map(([action, seen]) => [action, [...seen].sort()])),
  ).toEqual(
    Object.fromEntries(
      ['get', 'list', 'update', 'remove', 'create'].map((action) => [action, [false, true]]),
    ),
  );
});

scopeMatrix('json');
