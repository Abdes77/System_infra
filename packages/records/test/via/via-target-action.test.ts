// What a branch asks of its target, judged where the target's conditions are gathered (review R8 of
// chain F repairs 8, L1; docs/contracts/records.md §3.4, permissions.md §3.2). `targetConditions`
// answers the target type's read condition for `read`, its read and update conditions for `update`,
// and nothing for any other action: it refuses an action nobody knows itself and does not rely on
// `branchesOf` having refused the rule before. No database: only the conditions are built.
import type { TenantDb } from '@erp/db';
import { describe, expect, it } from 'vitest';
import type { AccessPolicy, BranchAction } from '../../src/contract.ts';
import { type RuleContext, targetConditions } from '../../src/store/condition.ts';
import { eq, f, rule, typeIn, USER, viaSchema } from './support.ts';

const schema = viaSchema();
const account = typeIn(schema, 'json');
const readable = eq(f(account, 'boolean'), true);
const mine = eq(f(account, 'text'), 'mine');
const ctxOf = (policy: AccessPolicy): RuleContext => ({
  db: {} as TenantDb,
  schema,
  policy,
  actor: { userId: USER, staffId: null, requestId: 'test.via' },
  now: () => new Date('2026-12-25T00:00:00.000Z'),
});
const both = ctxOf({
  types: {
    [account.id]: rule({
      read: { allow: true, when: readable },
      update: { allow: true, when: mine },
    }),
  },
});
const count = (ctx: RuleContext, action: unknown): number | null =>
  targetConditions(ctx, account, action as BranchAction)?.length ?? null;

describe('targetConditions', () => {
  it('read asks the read condition, update the read and the update condition', () => {
    expect(count(both, 'read')).toBe(1);
    expect(count(both, 'update')).toBe(2);
    // The update condition follows the read condition, each with its own parameters.
    const params: unknown[] = [];
    const sql = targetConditions(both, account, 'update')?.map((condition) => condition(params));
    expect(sql).toHaveLength(2);
    expect(params).toEqual([true, 'mine']);
  });

  it('an action nobody knows is refused here, never read as `read`', () => {
    for (const action of ['delete', 'create', 'export', 'Update', '', null, undefined, 1, {}]) {
      expect(count(both, action), String(action)).toBeNull();
    }
    // Also when every row of the target would pass both rules.
    const open = ctxOf({
      types: { [account.id]: rule({ read: { allow: true }, update: { allow: true } }) },
    });
    expect(count(open, 'read')).toBe(0);
    expect(count(open, 'update')).toBe(0);
    expect(count(open, 'delete')).toBeNull();
  });

  it('a target the caller may not read, or not update, gives nothing for update', () => {
    const noUpdate = ctxOf({
      types: { [account.id]: rule({ read: { allow: true, when: readable } }) },
    });
    expect(count(noUpdate, 'read')).toBe(1);
    expect(count(noUpdate, 'update')).toBeNull();
    const noRead = ctxOf({ types: { [account.id]: rule({ update: { allow: true } }) } });
    expect(count(noRead, 'read')).toBeNull();
    expect(count(noRead, 'update')).toBeNull();
  });
});
