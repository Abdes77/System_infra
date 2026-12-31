// The hidden-field rule of a workflow's service role and what a link rule asks (review R8 of chain F
// repairs 8, S2; design part 8, 2.26; part 12, 2.10). The holder's own rule stands in for the
// role's only when its `when` and its branches equal the role's; what a branch asks of its target
// is part of the branch. So a role whose branch asks for `update` is not the holder's rule that
// asks for `read` (it admits other records), and a condition of it on a field hidden from the
// holder is reported; `read` and no action are one and the same; an action nobody knows equals
// nothing. Pure: the policies are built by hand.
import type { RoleDef } from '@erp/permissions';
import type { AccessPolicy, AccessRule, TypePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { conditionIssues, type PublishHolder } from '../../src/workflows/publish-check.ts';

const id = (n: number): string => `0190f800-0001-7000-8000-${String(n).padStart(12, '0')}`;
const TICKET = id(10);
const LINK = id(20);
const SECRET = id(21);
const ROLE = id(30);
const FALSE = { v: 1, root: { op: 'or', args: [] } } as never;
/** A condition on the field hidden from the holder. */
const onSecret = {
  v: 1,
  root: { op: 'eq', left: { field: SECRET }, right: { value: 'x' } },
} as never;
const DENY: AccessRule = { allow: false };
const noGrants = {} as PublishHolder['grants'];

/** A holder who reads tickets without `SECRET` and updates them through `branch`. */
const holderWith = (branch: unknown): PublishHolder => {
  const ticket: TypePolicy = {
    read: { allow: true },
    create: DENY,
    update: { allow: true, when: FALSE, via: [branch] } as AccessRule,
    delete: DENY,
    hidden: [SECRET],
    readonly: [],
  };
  const policy: AccessPolicy = { types: { [TICKET]: ticket } };
  return { policy, grants: noGrants };
};
/** A service role that updates tickets through `entry`, on its condition on the hidden field. */
const roleWith = (entry: unknown): RoleDef =>
  ({
    id: ROLE,
    grants: {},
    rules: {
      [TICKET]: { read: { allow: true }, update: { allow: true, when: onSecret, via: [entry] } },
    },
  }) as unknown as RoleDef;
const HIDDEN = [{ kind: 'hidden', typeId: TICKET, action: 'update', fieldId: SECRET }];
const issues = (holderBranch: unknown, roleEntry: unknown) =>
  conditionIssues(holderWith(holderBranch), roleWith(roleEntry));

describe('conditionIssues: what a branch asks is part of the rule compared', () => {
  it('the same branch on both sides: the holder’s rule stands in, nothing is reported', () => {
    expect(issues({ field: LINK, when: onSecret }, { field: LINK })).toEqual([]);
    expect(
      issues({ field: LINK, when: onSecret, action: 'update' }, { field: LINK, action: 'update' }),
    ).toEqual([]);
  });

  it('`read` and no action are the same branch', () => {
    expect(issues({ field: LINK, when: onSecret, action: 'read' }, { field: LINK })).toEqual([]);
    expect(issues({ field: LINK, when: onSecret }, { field: LINK, action: 'read' })).toEqual([]);
  });

  it('`update` against `read`: two rules, so the hidden field of the condition is reported', () => {
    expect(issues({ field: LINK, when: onSecret }, { field: LINK, action: 'update' })).toEqual(
      HIDDEN,
    );
    expect(issues({ field: LINK, when: onSecret, action: 'update' }, { field: LINK })).toEqual(
      HIDDEN,
    );
    expect(
      issues({ field: LINK, when: onSecret, action: 'read' }, { field: LINK, action: 'update' }),
    ).toEqual(HIDDEN);
  });

  it('a holder branch with an action nobody knows equals nothing', () => {
    for (const action of ['delete', '', null, 1]) {
      expect(issues({ field: LINK, when: onSecret, action }, { field: LINK })).toEqual(HIDDEN);
    }
    expect(issues({ field: LINK, when: onSecret, more: 1 }, { field: LINK })).toEqual(HIDDEN);
  });
});
