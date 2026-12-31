// The named-action matrix (design part 12, 2.14 and 5.3; docs/contracts/permissions.md §1.3, §2.2,
// §2.13, §3.11; KPI K2 beside the frozen `../contract/matrix.test.ts`). Every role set of
// `actions-oracle.ts` goes through `buildAccessPolicy`. First the rules of the policy are
// evaluated on the fixture's rows in plain JavaScript, without a database; then the record store
// answers, on both storage settings: `allows` for each record and for the type, and `list` with
// an `action`. What is seen must be what the suite's own model says, record by record.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { type AccessRule, createRecordStore, type RecordStore, type Values } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  actionPolicy,
  buildAccessPolicy,
  namedRule,
  type TypePolicy,
} from '../../src/index.ts';
import { roleSets } from '../contract/matrix-oracle.ts';
import { actorOf, OTHER, USER } from '../contract/support.ts';
import {
  ACCOUNTS,
  type AccountKey,
  type ActionKey,
  accountRow,
  actionRoleSets,
  actionsSchema,
  type ContactSeed,
  contactRow,
  expectedOf,
  fileRecords,
  holds,
  idOf,
  KEYS,
  type ModelRow,
  RECORD_KEYS,
  RECORDS,
  type RecordKey,
  type RoleSet,
  STORAGES,
  typesOf,
} from './actions-oracle.ts';

describe.each(STORAGES)('named-action matrix on %s storage', (storage) => {
  const schema = actionsSchema(storage);
  const types = typesOf(schema);
  const { account, contact } = types;
  const sets = actionRoleSets(types, roleSets(contact));
  const policyOf = (set: RoleSet): AccessPolicy => buildAccessPolicy(set.roles, { id: USER });

  describe('the policy', () => {
    /** A rule of a policy on a row: its condition or one of its links (records.md §3.4). */
    const admits = (policy: AccessPolicy, rule: AccessRule, row: ModelRow): boolean => {
      if (!rule.allow) return false;
      const target = row.account === null ? null : accountRow(types, row.account);
      const read = policy.types[account.id]?.read;
      const linked = target !== null && read?.allow === true && holds(read.when, target);
      return (
        holds(rule.when, row) ||
        (rule.via ?? []).some(
          (b) => b.field === idOf(contact, 'account') && linked && holds(b.when, row),
        )
      );
    };
    const live = RECORD_KEYS.filter((k) => !(RECORDS[k] as ContactSeed).deleted);
    /** The live records every one of `rules` holds on. */
    const heldBy = (policy: AccessPolicy, ...rules: AccessRule[]): RecordKey[] =>
      live.filter((k) => rules.every((rule) => admits(policy, rule, contactRow(types, k))));

    it.each(sets)('$name: the rule of each key (part 12, 2.14)', (set) => {
      const policy = policyOf(set);
      const type = policy.types[contact.id] as TypePolicy;
      for (const key of KEYS) {
        const rule = namedRule(type, key);
        const seen = {
          onType: type.read.allow && rule.allow,
          records: heldBy(policy, type.read, rule),
        };
        expect({ key, ...seen }).toEqual({ key, ...expectedOf(types, set.roles, key) });
      }
    });

    it.each(sets)('$name: the policy a file is built under (part 12, 2.14)', (set) => {
      const built = actionPolicy(policyOf(set), 'export');
      const { read } = built.types[contact.id] as TypePolicy;
      expect(heldBy(built, read)).toEqual(fileRecords(types, set.roles));
    });
  });

  describe('through the store', () => {
    const cases = sets
      .filter((set) => set.store)
      .flatMap((set) => KEYS.map((key) => ({ name: set.name, set, key })));
    let tenant: TestTenant;
    let db: TenantDb;
    const ids = {} as Record<RecordKey, string>;

    const store = (policy: AccessPolicy, actor = USER): RecordStore =>
      createRecordStore({ db, schema, policy, actor: actorOf(actor) });

    beforeAll(async () => {
      tenant = await createTestTenant();
      db = getTenantDb(tenant.tenantId);
      const accountIds = {} as Record<AccountKey, string>;
      for (const key of Object.keys(ACCOUNTS) as AccountKey[]) {
        const values = {
          [idOf(account, 'name')]: key,
          [idOf(account, 'choice')]: ACCOUNTS[key].choice,
        };
        accountIds[key] = (await store(systemPolicy()).create(account.id, { values })).id;
      }
      for (const key of RECORD_KEYS) {
        const seed: ContactSeed = RECORDS[key];
        const values: Values = {
          [idOf(contact, 'number')]: 1,
          [idOf(contact, 'choice')]: seed.choice,
          ...(seed.account ? { [idOf(contact, 'account')]: accountIds[seed.account] } : {}),
        };
        const sys = store(systemPolicy(), seed.mine ? USER : OTHER);
        const { id, version } = await sys.create(contact.id, { values });
        if (seed.deleted) await sys.remove(contact.id, id, { expectedVersion: version });
        ids[key] = id;
      }
    }, 60_000);
    afterAll(async () => {
      if (tenant) await purgeTenant(tenant.tenantId);
    });

    const keysOf = (found: string[]) => {
      const known = RECORD_KEYS.filter((k) => found.includes(ids[k]));
      expect(known.length).toBe(found.length);
      return known;
    };
    const listed = (set: RoleSet, action: ActionKey): Promise<RecordKey[] | 'forbidden'> =>
      store(policyOf(set))
        .list({ typeId: contact.id, action })
        .then(
          ({ rows }) => keysOf(rows.map((r) => r.id)),
          (e: unknown) => {
            if (e instanceof ForbiddenError) return 'forbidden' as const;
            throw e;
          },
        );

    it.each(cases)('$name: allows $key on each record (part 12, 5.3)', async ({ set, key }) => {
      const s = store(policyOf(set));
      const answers = await Promise.all(RECORD_KEYS.map((k) => s.allows(contact.id, key, ids[k])));
      expect(RECORD_KEYS.filter((_, i) => answers[i])).toEqual(
        expectedOf(types, set.roles, key).records,
      );
    });

    it.each(cases)('$name: allows $key on the type (part 12, 5.3)', async ({ set, key }) => {
      const answer = await store(policyOf(set)).allows(contact.id, key);
      expect(answer).toBe(expectedOf(types, set.roles, key).onType);
    });

    it.each(cases)('$name: list for $key (part 12, 5.3)', async ({ set, key }) => {
      const { onType, records } = expectedOf(types, set.roles, key);
      expect(await listed(set, key)).toEqual(onType ? records : 'forbidden');
    });
  });
});
