// readOnlyPolicy (docs/contracts/permissions.md §2.9): every write refused for every type and for
// `all`; reading, hidden and read-only fields kept; the argument not changed.
import type { AccessPolicy, TypePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { buildAccessPolicy, type RoleDef, readOnlyPolicy } from '../src/index.ts';

const T1 = '0190e000-0000-7000-8000-000000000101';
const T2 = '0190e000-0000-7000-8000-000000000102';
const F1 = '0190e000-0000-7000-8000-000000000201';
const F2 = '0190e000-0000-7000-8000-000000000202';
const USER = '0190e000-0000-7000-8000-000000000301';
const WRITES = ['create', 'update', 'delete'] as const;
const DENY = { allow: false };
const own = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
} as const;

const roles: RoleDef[] = [
  {
    id: '0190e000-0000-7000-8000-000000000001',
    grants: {},
    rules: {
      [T1]: {
        read: { allow: true },
        create: { allow: true },
        update: { allow: true, when: own },
        delete: { allow: true },
        fields: { [F1]: 'hidden', [F2]: 'readonly' },
      },
      [T2]: { read: { allow: true, when: own }, update: { allow: true } },
    },
  },
];

/** A policy with `all`, as `systemPolicy()` of `@erp/records` makes it. */
const systemPolicy = (): AccessPolicy => ({
  types: {},
  all: {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
  },
});

const writable = (p: TypePolicy): boolean => WRITES.some((a) => p[a].allow);

describe('readOnlyPolicy', () => {
  it('refuses every write on every type and keeps reading, hidden and read-only fields', () => {
    const policy = buildAccessPolicy(roles, { id: USER });
    expect(Object.values(policy.types).some(writable)).toBe(true);
    const out = readOnlyPolicy(policy);
    expect(Object.keys(out.types)).toEqual(Object.keys(policy.types));
    for (const [typeId, p] of Object.entries(out.types)) {
      const before = policy.types[typeId] as TypePolicy;
      for (const action of WRITES) expect(p[action], `${typeId} ${action}`).toEqual(DENY);
      expect(p.read).toEqual(before.read);
      expect(p.hidden).toEqual(before.hidden);
      expect(p.readonly).toEqual(before.readonly);
    }
    expect(out.types[T1]?.hidden).toEqual([F1]);
    expect(out.types[T1]?.readonly).toEqual([F2]);
    expect(out.types[T2]?.read.when).toBeDefined();
    expect(out.all).toBeUndefined();
    expect('all' in out).toBe(false);
  });

  it('refuses every write under `all` and keeps its reading', () => {
    const system = systemPolicy();
    expect(system.all && writable(system.all)).toBe(true);
    const out = readOnlyPolicy(system);
    expect(out.all).toBeDefined();
    for (const action of WRITES) expect(out.all?.[action]).toEqual(DENY);
    expect(out.all?.read).toEqual(system.all?.read);
    expect(out.all?.hidden).toEqual(system.all?.hidden);
    expect(out.all?.readonly).toEqual(system.all?.readonly);

    const both: AccessPolicy = { ...buildAccessPolicy(roles, { id: USER }), all: system.all };
    const mixed = readOnlyPolicy(both);
    for (const p of [...Object.values(mixed.types), mixed.all as TypePolicy]) {
      expect(writable(p)).toBe(false);
    }
  });

  it('keeps an empty policy empty', () => {
    expect(readOnlyPolicy({ types: {} })).toEqual({ types: {} });
  });

  it('does not change its argument, and its result shares no list with it', () => {
    const policy: AccessPolicy = {
      ...buildAccessPolicy(roles, { id: USER }),
      all: systemPolicy().all as TypePolicy,
    };
    const before = structuredClone(policy);
    const out = readOnlyPolicy(policy);
    expect(policy).toEqual(before);
    out.types[T1]?.hidden.push(F2);
    out.types[T1]?.readonly.push(F1);
    expect(policy).toEqual(before);
  });
});

describe('readOnlyPolicy with link rules (design part 12, 2.10)', () => {
  it('keeps `read` with its branches, as new objects', () => {
    const viaRoles: RoleDef[] = [
      {
        id: '0190e000-0000-7000-8000-000000000002',
        grants: {},
        rules: {
          [T1]: {
            read: { allow: true, when: own, via: [{ field: F1 }, { field: F2 }] },
            update: { allow: true, via: [{ field: F1 }] },
          },
        },
      },
    ];
    const policy = buildAccessPolicy(viaRoles, { id: USER });
    const before = structuredClone(policy);
    const read = policy.types[T1]?.read;
    expect(read?.via).toHaveLength(2);
    const out = readOnlyPolicy(policy);
    expect(out.types[T1]?.read).toEqual(read);
    for (const action of WRITES) expect(out.types[T1]?.[action]).toEqual(DENY);
    expect(out.types[T1]?.read).not.toBe(read);
    expect(out.types[T1]?.read.via).not.toBe(read?.via);
    expect(out.types[T1]?.read.via?.[0]).not.toBe(read?.via?.[0]);
    out.types[T1]?.read.via?.push({ field: F2 });
    (out.types[T1]?.read.via?.[0] as { field: string }).field = F2;
    expect(policy).toEqual(before);
  });
});

describe('readOnlyPolicy with named actions (design part 12, 2.14)', () => {
  it('keeps `export`, refuses every other key, and adds no `actions` to a policy without them', () => {
    const named: RoleDef[] = [
      {
        id: '0190e000-0000-7000-8000-000000000003',
        grants: {},
        rules: {
          [T1]: {
            read: { allow: true },
            actions: { export: { allow: true, when: own }, approve: { allow: true } },
          },
          [T2]: { read: { allow: true, when: own } },
        },
      },
    ];
    const policy = buildAccessPolicy(named, { id: USER });
    const before = structuredClone(policy);
    const out = readOnlyPolicy(policy);
    expect(out.types[T1]?.actions).toEqual({
      approve: DENY,
      export: { allow: true, when: own },
    });
    expect(out.types[T1]?.actions?.export).not.toBe(policy.types[T1]?.actions?.export);
    expect('actions' in (out.types[T2] as TypePolicy)).toBe(false);
    expect(policy).toEqual(before);
    const all = readOnlyPolicy({
      types: {},
      all: { ...(systemPolicy().all as TypePolicy), actions: { post: { allow: true } } },
    });
    expect(all.all?.actions).toEqual({ post: DENY });
  });
});
