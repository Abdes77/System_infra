// T12DS03c (design part 12, 2.14; Q12.37; configuration.md §5.8): a kept type's `access` gains
// `export` only when the policy has a named `export` rule for the type, computed like the four
// actions; absent means "as read", so a stack without named actions resolves as it did. Pure.
import { buildAccessPolicy, namedRule, type RoleDef } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigObject,
  type ConfigStack,
  type ResolvedAccess,
  resolveConfig,
} from '../src/index.ts';

const id = (n: number): string => `0190f12c-0008-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const DEAL = id(10);
const NAME = id(20);
const AMOUNT = id(21);
const SECRET = id(22);
const ROLE_A = id(30);
const ROLE_B = id(31);
const USER = id(90);

type Obj = Record<string, unknown>;
const object = (kind: string, objectId: string, key: string, body: Obj): ConfigObject =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
const field = (objectId: string, key: string, more: Obj): ConfigObject =>
  object('field', objectId, key, { typeId: DEAL, name: { en: key }, order: 1, ...more });
const role = (objectId: string, key: string, rules: Obj): ConfigObject =>
  object('role', objectId, key, { name: { en: key }, grants: {}, rules });
const SCHEMA: ConfigObject[] = [
  object('record_type', DEAL, 'deal', {
    name: { en: 'deal' },
    pluralName: { en: 'deals' },
    storage: 'json',
  }),
  field(NAME, 'name', { type: 'text' }),
  field(AMOUNT, 'amount', { type: 'number' }),
  field(SECRET, 'secret', { type: 'number' }),
];

const expr = (root: Obj) => ({ v: 1, root });
const amountOver = expr({ op: 'gt', left: { field: AMOUNT }, right: { value: 100 } });
const secretOver = expr({ op: 'gt', left: { field: SECRET }, right: { value: 5 } });
const roleVar = expr({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] });

const doc = (objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const stack = (...roles: ConfigObject[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: doc([...SCHEMA, ...roles]) }],
  doc: doc([]),
});
const accessOf = (s: ConfigStack, held: string[]) =>
  resolveConfig({ ...s, features: [] }, held, { id: USER }).recordTypes.find((t) => t.id === DEAL)
    ?.access;
const exportOf = (rules: Obj, held = [ROLE_A]): ResolvedAccess | undefined =>
  accessOf(stack(role(ROLE_A, 'a', { [DEAL]: { read: { allow: true }, ...rules } })), held)?.export;
const named = (rule: Obj): Obj => ({ actions: { export: rule } });

describe('access.export (§5.8)', () => {
  it('is absent without a named action, so every resolved type is as before', () => {
    const access = accessOf(stack(role(ROLE_A, 'a', { [DEAL]: { read: { allow: true } } })), [
      ROLE_A,
    ]);
    expect(access).toEqual({
      read: { allow: true },
      create: { allow: false },
      update: { allow: false },
      delete: { allow: false },
    });
    expect(access && 'export' in access).toBe(false);
  });

  it('is computed like the four actions: refused, allowed, conditional', () => {
    expect(exportOf(named({ allow: false }))).toEqual({ allow: false });
    expect(exportOf(named({ allow: true }))).toEqual({ allow: true });
    expect(exportOf(named({ allow: true, when: amountOver }))).toEqual({
      allow: true,
      when: amountOver,
    });
  });

  it('is opaque for a condition on a hidden field, and for a role variable', () => {
    const hidden = { fields: { [SECRET]: 'hidden' } };
    const OPAQUE = { allow: true, opaque: true };
    expect(exportOf({ ...hidden, ...named({ allow: true, when: secretOver }) })).toEqual(OPAQUE);
    expect(exportOf(named({ allow: true, when: roleVar }))).toEqual(OPAQUE);
    // The tenant's attribute never reaches the result.
    expect(JSON.stringify(exportOf(named({ allow: true, when: roleVar })))).not.toContain(
      'colleagues',
    );
  });

  it('is opaque when `export` is the read rule that has a role variable, and plain when read is plain', () => {
    const personal = stack(
      role(ROLE_A, 'a', {
        [DEAL]: { read: { allow: true, when: roleVar }, actions: { approve: { allow: true } } },
      }),
    );
    expect(accessOf(personal, [ROLE_A])?.export).toEqual({ allow: true, opaque: true });
    const plain = stack(
      role(ROLE_A, 'a', {
        [DEAL]: { read: { allow: true, when: amountOver }, actions: { approve: { allow: true } } },
      }),
    );
    // Another named action only: `export` is what `read` is.
    expect(accessOf(plain, [ROLE_A])?.export).toEqual(accessOf(plain, [ROLE_A])?.read);
  });

  it('is the union of the held roles, like the policy, and never more than namedRule says', () => {
    const s = stack(
      role(ROLE_A, 'a', { [DEAL]: { read: { allow: true }, ...named({ allow: false }) } }),
      role(ROLE_B, 'b', {
        [DEAL]: { read: { allow: true }, ...named({ allow: true, when: amountOver }) },
      }),
    );
    expect(accessOf(s, [ROLE_A])?.export).toEqual({ allow: false });
    expect(accessOf(s, [ROLE_B])?.export).toEqual({ allow: true, when: amountOver });
    expect(accessOf(s, [ROLE_A, ROLE_B])?.export).toEqual({ allow: true, when: amountOver });
  });

  it('leaves the four actions and the dropping of a type as they were', () => {
    const withExport = accessOf(
      stack(role(ROLE_A, 'a', { [DEAL]: { read: { allow: true }, ...named({ allow: true }) } })),
      [ROLE_A],
    );
    expect(withExport?.read).toEqual({ allow: true });
    expect(withExport?.update).toEqual({ allow: false });
    // A role that may export but not read gives no kept type: export always needs read.
    expect(
      accessOf(
        stack(role(ROLE_A, 'a', { [DEAL]: { read: { allow: false }, ...named({ allow: true }) } })),
        [ROLE_A],
      ),
    ).toBeUndefined();
  });
  it('is opaque for an export rule with link-rule branches (`via`)', () => {
    // Which records a `via` branch admits depends on another type's rule: the server decides.
    expect(exportOf(named({ allow: true, via: [{ field: NAME }] }))).toEqual({
      allow: true,
      opaque: true,
    });
    expect(exportOf(named({ allow: true, when: amountOver, via: [{ field: NAME }] }))).toEqual({
      allow: true,
      opaque: true,
    });
  });

  it('never says more than the server namedRule of the same roles (review T12DS03c)', () => {
    const cases: Obj[][] = [
      [named({ allow: false })],
      [named({ allow: true })],
      [named({ allow: true, when: amountOver })],
      [named({ allow: true, when: roleVar })],
      [{ actions: { approve: { allow: true } } }],
      [named({ allow: false }), named({ allow: true, when: amountOver })],
      [named({ allow: true, when: amountOver }), {}],
    ];
    for (const rules of cases) {
      const roles = rules.map((r, i) =>
        role(i === 0 ? ROLE_A : ROLE_B, i === 0 ? 'a' : 'b', {
          [DEAL]: { read: { allow: true }, ...r },
        }),
      );
      const held = roles.map((r) => r.id);
      const got = accessOf(stack(...roles), held)?.export;
      const defs = roles.map((r) => ({ id: r.id, ...(r.body as Obj) }) as unknown as RoleDef);
      const typePolicy = buildAccessPolicy(defs, { id: USER }).types[DEAL];
      if (typePolicy === undefined) throw new Error('no policy');
      const server = namedRule(typePolicy, 'export');
      if (!server.allow) expect(got).toEqual({ allow: false });
      if (got?.allow && !got.opaque) {
        expect(server.allow).toBe(true);
        expect(got.when).toEqual(server.when);
      }
    }
  });
});
