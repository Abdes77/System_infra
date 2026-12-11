// The flag of `loadAccess` that decides whether a user's attributes are read (step T12CS07; design
// part 12, 2.8): `roleVarsUsed` is true only when a role allows an action with a condition
// that names a role variable, and is computed once per stack object; `holderAttributes` asks the
// attribute cache only then, with the database and user it is given.
import type { TenantDb } from '@erp/db';
import type { UserAttributes } from '@erp/permissions';
import type { AttributeCache } from '@erp/permissions/server';
import { describe, expect, it } from 'vitest';
import type { ConfigStack } from '../../src/index.ts';
import { holderAttributes, roleVarsUsed } from '../../src/server/index.ts';

const id = (n: number): string => `0190f700-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const FIELD = id(2);
const USER = id(3);

const recordType = {
  id: TYPE,
  kind: 'record_type',
  key: 'ticket',
  rev: 1,
  body: { name: { en: 'Ticket' }, pluralName: { en: 'Tickets' }, storage: 'json' },
};
const role = (n: number, rules: Record<string, unknown>) => ({
  id: id(100 + n),
  kind: 'role',
  key: `r${n}`,
  rev: 1,
  body: { name: { en: `Role ${n}` }, grants: {}, rules },
});
const stackOf = (...objects: unknown[]): ConfigStack =>
  ({ layers: [], doc: { schemaVersion: 1, objects: [recordType, ...objects] } }) as never;
const byVar = (name: string) => ({
  v: 1,
  root: { op: 'in', left: { field: FIELD }, right: [{ var: name }] },
});
const byValue = { v: 1, root: { op: 'eq', left: { field: FIELD }, right: { value: 'x' } } };
const own = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };

describe('roleVarsUsed', () => {
  it('false without roles, with unconditional rules, plain conditions and `user.id`', () => {
    expect(roleVarsUsed(stackOf())).toBe(false);
    expect(
      roleVarsUsed(
        stackOf(
          role(1, { [TYPE]: { read: { allow: true }, update: { allow: true, when: byValue } } }),
          role(2, { [TYPE]: { read: { allow: true, when: own } } }),
        ),
      ),
    ).toBe(false);
  });

  it('true for an allowing action of a live role with any of the five variables', () => {
    for (const name of ['user.orgUnits', 'user.orgUnitsBelow', 'user.groups', 'user.colleagues']) {
      const stack = stackOf(role(1, { [TYPE]: { delete: { allow: true, when: byVar(name) } } }));
      expect(roleVarsUsed(stack), name).toBe(true);
    }
    const primary = {
      v: 1,
      root: { op: 'eq', left: { field: FIELD }, right: { var: 'user.primaryOrgUnit' } },
    };
    expect(
      roleVarsUsed(stackOf(role(1, { [TYPE]: { read: { allow: true, when: primary } } }))),
    ).toBe(true);
  });

  it('false when the only such condition is on a refusing action', () => {
    const refusing = role(1, { [TYPE]: { read: { allow: false, when: byVar('user.groups') } } });
    expect(roleVarsUsed(stackOf(refusing))).toBe(false);
  });

  it('is computed once per stack object', () => {
    const stack = stackOf(
      role(1, { [TYPE]: { read: { allow: true, when: byVar('user.groups') } } }),
    );
    expect(roleVarsUsed(stack)).toBe(true);
    // A later change of the object is not seen: the published stack never changes.
    (stack.doc.objects as unknown[]).splice(1, 1);
    expect(roleVarsUsed(stack)).toBe(true);
    expect(roleVarsUsed({ ...stack })).toBe(false);
  });
});

describe('holderAttributes', () => {
  const attributes: UserAttributes = {
    orgUnits: [id(9)],
    orgUnitsBelow: [id(9)],
    groups: [],
    colleagues: [USER],
    primaryOrgUnit: id(9),
  };
  const db = { tenantId: id(50), read: async () => undefined } as unknown as TenantDb;
  const counting = () => {
    const calls: [TenantDb, string][] = [];
    const cache: AttributeCache = {
      get: async (d, userId) => {
        calls.push([d, userId]);
        return structuredClone(attributes);
      },
      clear: () => undefined,
    };
    return { cache, calls };
  };

  it('reads nothing for a stack without a variable role', async () => {
    const { cache, calls } = counting();
    expect(await holderAttributes(stackOf(), db, USER, cache)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('asks the cache with the given database and user for a stack with one', async () => {
    const { cache, calls } = counting();
    const stack = stackOf(
      role(1, { [TYPE]: { read: { allow: true, when: byVar('user.groups') } } }),
    );
    expect(await holderAttributes(stack, db, USER, cache)).toEqual(attributes);
    expect(calls).toEqual([[db, USER]]);
  });
});
