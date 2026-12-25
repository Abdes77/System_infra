// The permission matrix of handing a record to another owner (docs/design/part-40-settings.md P13
// and 6 "K2"; autobuild/SPEC.md Q40.501, Q40.506; KPI K2 beside the frozen
// `../contract/matrix.test.ts`). Roles with every mix of read, change, "own records only", a
// hidden field and a read-only field; records by who made them and who owns them (the person,
// another, nobody); the new owner the person or another. Every case of
// `part-40-settings-oracle.ts` runs through `buildAccessPolicy` and `setRecordOwner` on both
// storage settings. The stored record is read through a `systemPolicy()` store: a refusal must
// leave it as it was, and a hand-over changes the owner, the version and the last change only.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { createRecordStore, type RecordRow, type RecordStoreDeps } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerOf, setRecordOwner } from '../../../records/test/owner/set-owner.ts';
import { buildAccessPolicy, OWN_RECORDS, type RoleDef } from '../../src/index.ts';
import {
  actorOf,
  fieldId,
  OTHER,
  STORAGES,
  sampleType,
  USER,
  valuesById,
} from '../contract/support.ts';
import {
  FIELD_RULES,
  hidesOne,
  locksOne,
  NEW_OWNERS,
  OWNER_ROLES,
  type OwnerCase,
  type OwnerRole,
  ownerCases,
  PEOPLE,
  type Person,
  REACHES,
  type Reach,
} from './part-40-settings-oracle.ts';

const ROLE_ID = '018f3c00-0000-7000-8000-0000000040a1';
const idOf: Record<Person, string | null> = { me: USER, another: OTHER, nobody: null };

const titleOf = ({ role, madeBy, ownedBy, to }: OwnerCase): string =>
  `reads ${role.read}, changes ${role.change}, fields ${role.fields}: ` +
  `a record made by ${madeBy} and owned by ${ownedBy}, handed to ${to}`;

it('the owner matrix has at least 200 cases per storage setting, with every mix and every outcome', () => {
  const cases = ownerCases();
  expect(cases.length).toBeGreaterThanOrEqual(200);
  expect(new Set(cases.map(titleOf)).size).toBe(cases.length);
  expect(OWNER_ROLES).toHaveLength(REACHES.length * REACHES.length * FIELD_RULES.length);
  expect(cases).toHaveLength(
    OWNER_ROLES.length * PEOPLE.length * PEOPLE.length * NEW_OWNERS.length,
  );
  const done = cases.filter((c) => c.expected === 'done');
  // Never on a record another person made or owns, or that is nobody's.
  expect(done.every((c) => c.madeBy === 'me' && c.ownedBy === 'me')).toBe(true);
  // A person who changes own records only gives none away.
  expect(done.filter((c) => c.role.change === 'own').every((c) => c.to === 'me')).toBe(true);
  expect(done.some((c) => c.role.change === 'all' && c.to === 'another')).toBe(true);
  for (const outcome of ['done', 'forbidden', 'not_found'] as const) {
    expect(cases.filter((c) => c.expected === outcome).length, outcome).toBeGreaterThanOrEqual(20);
  }
});

describe.each(STORAGES)('permission matrix of the owner of a record on %s storage', (storage) => {
  const schema = sampleSchema();
  const type = sampleType(storage);
  const hidden = fieldId(type, 'text');
  const locked = fieldId(type, 'number');
  const values = valuesById(type, { text: 'the hidden text', number: 7, choice: 'doing' });
  let tenant: TestTenant;
  let db: TenantDb;

  const reach = (r: Reach) => {
    if (r === 'none') return { allow: false };
    return r === 'all' ? { allow: true } : { allow: true, when: OWN_RECORDS };
  };
  const roleOf = (role: OwnerRole): RoleDef => ({
    id: ROLE_ID,
    grants: {},
    rules: {
      [type.id]: {
        read: reach(role.read),
        update: reach(role.change),
        fields: {
          ...(hidesOne(role) ? { [hidden]: 'hidden' as const } : {}),
          ...(locksOne(role) ? { [locked]: 'readonly' as const } : {}),
        },
      },
    },
  });
  const depsOf = (role: OwnerRole): RecordStoreDeps => ({
    db,
    schema,
    policy: buildAccessPolicy([roleOf(role)], { id: USER }),
    actor: actorOf(USER),
  });
  const stored = (id: string): Promise<RecordRow | null> =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(OTHER) }).get(
      type.id,
      id,
    );

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it.each(ownerCases().map((c) => [titleOf(c), c] as const))('%s', async (_title, c) => {
    const createdBy = idOf[c.madeBy];
    const ownerId = idOf[c.ownedBy];
    const row = await insertRawRecord(db, type.id, values, {
      ...(createdBy ? { createdBy } : {}),
      ...(ownerId ? { ownerId } : {}),
    });
    const before = await stored(row.id);
    expect(before).toMatchObject({ createdBy, ownerId, version: 1, values });

    const to = idOf[c.to] as string;
    const answer = await answerOf(() =>
      setRecordOwner(depsOf(c.role), type.id, row.id, { expectedVersion: 1, ownerId: to }),
    );
    expect(answer.outcome).toBe(c.expected);

    const after = await stored(row.id);
    if (answer.outcome !== 'done') {
      expect(after).toEqual(before);
      return;
    }
    expect(after).toEqual({
      ...before,
      ownerId: to,
      version: 2,
      updatedBy: USER,
      updatedAt: after?.updatedAt,
    });
    // The answer is the stored record as this role sees it.
    const shown = Object.entries(values).filter(([id]) => !(hidesOne(c.role) && id === hidden));
    expect(answer.value).toEqual({ ...after, values: Object.fromEntries(shown) });
  });
});
