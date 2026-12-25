// The permission matrix of an import: what it may write (docs/design/part-40-core.md section 6;
// autobuild/SPEC.md Q40.112; KPI K2 beside the frozen `../contract/matrix.test.ts`). For roles with
// every mix of the rights to read, create and update a type, on every record or on their own, with
// a hidden and a read-only field, `targetsFor` of the server gives exactly the types and fields
// that `create` and `update` of the record store take for that role, on both storage settings.
// Three things are held against each other: `part-40-oracle.ts`, the function, and the store
// itself, to which every field of the type is given a value, in a new record and in one the role
// owns; what it kept is read through a `systemPolicy()` store. Roles go through
// `buildAccessPolicy`, as for a member.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  type AccessRule,
  createRecordStore,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type Values,
} from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { targetsFor } from '../../../server/src/intake/targets.ts';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import {
  ALLOW,
  actorOf,
  errorOf,
  fieldId,
  OTHER,
  OWN,
  STORAGES,
  sampleType,
  USER,
  valuesById,
} from '../contract/support.ts';
import {
  COMPUTED,
  canUpdate,
  type ExpectedTarget,
  expectedTarget,
  HIDDEN,
  NUMBERED,
  READONLY,
  type TargetCase,
  targetCases,
} from './part-40-oracle.ts';

/** A value of every field, none of them what a formula or the store's numbering would give. */
const GIVEN = {
  text: 'a text',
  long_text: 'a long text',
  number: 12.5,
  money: { amount: 1050, currency: 'EUR' },
  date: '2026-03-04',
  date_time: '2026-03-04T05:06:07.000Z',
  boolean: true,
  choice: 'doing',
  multi_choice: ['red'],
  reference: newId(),
  user: OTHER,
  email: 'given@example.com',
  phone: '+46701234567',
  url: 'https://example.com/given',
  [COMPUTED]: 'given',
  [NUMBERED]: 'given',
};
const KEYS = Object.keys(GIVEN);

/** Two roles together (permissions.md 2.3, 2.4): only what both hide or lock stays so. */
const PAIRS: [name: string, rules: RoleDef['rules'][string][], expected: string[]][] = [
  [
    'one hides what the other only locks',
    [
      { read: ALLOW, create: ALLOW, fields: { email: 'hidden', phone: 'hidden' } },
      { read: ALLOW, update: ALLOW, fields: { email: 'readonly' } },
    ],
    [HIDDEN],
  ],
  [
    'one may write what the other only shows',
    [
      { read: ALLOW, fields: { email: 'hidden' } },
      { read: ALLOW, update: OWN, fields: { phone: 'readonly' } },
    ],
    [READONLY],
  ],
  [
    'one may read what the other may only update',
    [
      { read: ALLOW, fields: { email: 'readonly', phone: 'readonly' } },
      { update: ALLOW, fields: { email: 'hidden' } },
    ],
    [HIDDEN],
  ],
];

it('the matrix of part 40 has at least 100 cases', () => {
  expect(STORAGES.length * (targetCases.length + PAIRS.length)).toBeGreaterThanOrEqual(100);
});

describe.each(STORAGES)('targets of an import on %s storage', (storage) => {
  const sample = sampleType(storage);
  const type: RecordTypeDef = {
    ...sample,
    fields: [
      ...sample.fields,
      { id: newId(), key: COMPUTED, type: 'text', computed: { formula: '"made"' } } as FieldDef,
      { id: newId(), key: NUMBERED, type: 'text', autoNumber: { prefix: 'N-' } } as FieldDef,
    ],
  };
  /** A type the role says nothing of: it may never be named. */
  const other = sampleType(storage === 'json' ? 'table' : 'json');
  const schema = { types: [type, other] };
  let tenant: TestTenant;
  let db: TenantDb;
  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const system = (): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(USER) });
  const given = () => valuesById(type, GIVEN) as Values;

  /** The keys of the fields of which the record keeps the value it was given. */
  async function kept(id: string): Promise<string[]> {
    const record = await system().get(type.id, id);
    const values = given();
    return KEYS.filter((key) => {
      const field = fieldId(type, key);
      return JSON.stringify(record.values[field]) === JSON.stringify(values[field]);
    });
  }

  /** What the store does with a value for every field: the fields it takes, null for a refusal. */
  async function accepted(rules: RoleDef['rules'][string][]) {
    const roles = rules.map(
      (rule): RoleDef => ({
        id: newId(),
        grants: {},
        rules: { [type.id]: rule },
      }),
    );
    const built = buildAccessPolicy(roles, { id: USER });
    const store = createRecordStore({ db, schema, policy: built, actor: actorOf(USER) });
    const id = newId();
    const created = await errorOf(() => store.create(type.id, { id, values: given() }));
    const own = await system().create(type.id, { values: {} });
    const updated = await errorOf(() =>
      store.update(type.id, own.id, { expectedVersion: own.version, values: given() }),
    );
    const refused = (outcome: unknown) => outcome instanceof ForbiddenError;
    const taken = 'no error was thrown';
    for (const outcome of [created, updated]) {
      if (outcome !== taken && !refused(outcome)) {
        // The one other refusal: a record the role may not read is as unknown as none.
        expect(outcome).toMatchObject({ name: 'NotFoundError' });
        expect(rules.some((rule) => rule.read?.allow === true)).toBe(false);
      }
    }
    return {
      create: created === taken ? await kept(id) : null,
      update: updated === taken ? await kept(own.id) : null,
      policy: effectivePolicy(built, schema),
    };
  }

  /** `targetsFor` as the oracle writes it. */
  function told(policy: Parameters<typeof targetsFor>[0]['policy']): ExpectedTarget | null {
    const targets = targetsFor({ schema, policy, config: { recordTypes: [] } });
    expect(targets.map(({ key }) => key)).toEqual(targets.length === 0 ? [] : [type.key]);
    const [target] = targets;
    if (!target) return null;
    return { fields: Object.fromEntries(target.fields.map((f) => [f.key, f.writable])) };
  }
  const writable = (target: ExpectedTarget | null): string[] =>
    KEYS.filter((key) => target?.fields[key] === true);

  const ruleOf = (c: TargetCase): RoleDef['rules'][string] => {
    const rights: Record<TargetCase['update'], AccessRule | undefined> = {
      'every record': ALLOW,
      'own records': OWN,
      none: undefined,
    };
    const [read, update] = [rights[c.read], rights[c.update]];
    const fields = {
      ...(c.marks === 'a hidden field' || c.marks === 'both' ? { [HIDDEN]: 'hidden' } : {}),
      ...(c.marks === 'a read-only field' || c.marks === 'both' ? { [READONLY]: 'readonly' } : {}),
    } as Record<string, 'hidden' | 'readonly'>;
    return byId({
      ...(read && { read }),
      ...(c.create && { create: ALLOW }),
      ...(update && { update }),
      fields,
    });
  };
  /** A rule with its fields under their ids. */
  const byId = (rule: RoleDef['rules'][string]): RoleDef['rules'][string] => ({
    ...rule,
    fields: Object.fromEntries(
      Object.entries(rule.fields ?? {}).map(([key, mark]) => [fieldId(type, key), mark]),
    ),
  });

  it.each(targetCases)(
    'reads $read, creates $create, updates $update, with $marks marked',
    async (c) => {
      const expected = expectedTarget(c, KEYS);
      const { create, update, policy } = await accepted([ruleOf(c)]);
      expect(told(policy)).toEqual(expected);
      expect(create, 'what a create keeps').toEqual(c.create ? writable(expected) : null);
      expect(update, 'what an update keeps').toEqual(canUpdate(c) ? writable(expected) : null);
    },
  );

  it.each(PAIRS)('two roles: %s', async (_name, rules, locked) => {
    const { create, update, policy } = await accepted(rules.map(byId));
    const target = told(policy);
    const open = KEYS.filter((key) => ![...locked, COMPUTED, NUMBERED].includes(key));
    expect(Object.keys(target?.fields ?? {}).sort()).toEqual([...KEYS].sort());
    expect(writable(target)).toEqual(open);
    for (const taken of [create, update]) if (taken) expect(taken).toEqual(open);
    expect([create, update].some((taken) => taken !== null)).toBe(true);
  });
});
