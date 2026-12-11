// The scope matrix (design part 12, 5.3; KPI K2 beside the frozen `../contract/matrix.test.ts`).
// Every case of `scopes-oracle.ts` runs through `buildAccessPolicy`, with the actor's attributes
// as `getUserAttributes` reads them from the tenant's org units, memberships and groups, and
// through the record store on both storage settings. Other users' records are made through a
// `systemPolicy()` store, the stored state is read through one, and what is observed must be
// what the suite's own reference model expects.
import { isDeepStrictEqual } from 'node:util';
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  createRecordStore,
  type Expr,
  fillRecordIndex,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AccessPolicy, buildAccessPolicy, type UserAttributes } from '../../src/index.ts';
import {
  getUserAttributes,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
} from '../../src/server/index.ts';
import { roleSets } from '../contract/matrix-oracle.ts';
import { actorOf, USER } from '../contract/support.ts';
import {
  ACCOUNTS,
  type AccountKey,
  attributesOf,
  CHANGES,
  type ChangeKey,
  CONTACT_KEYS,
  CREATES,
  type CreateKey,
  contactRow,
  type FieldState,
  GROUPS,
  idOf,
  keyValues,
  MEMBERSHIPS,
  type ModelRow,
  type Outcome,
  RECORDS,
  type RecordKey,
  type ScopeCase,
  STORAGES,
  scopeCases,
  scopesSchema,
  typesOf,
  UNITS,
  type UnitKey,
  USERS,
  type UserKey,
} from './scopes-oracle.ts';

/** Who writes the org units, memberships and groups. */
const ADMIN = '018f3c00-0000-7000-8000-0000000000ad';
/** Records written per round while seeding. */
const SEED_ROUND = 8;

/** What a refusal is in the words of the oracle; any other error is thrown on. */
function refusal(e: unknown): 'forbidden' | 'not_found' | 'refused' {
  if (e instanceof ForbiddenError) return 'forbidden';
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ValidationError && e.issues.every((i) => i.code === 'unknown_field')) {
    return 'refused';
  }
  throw e;
}
const settle = <T>(run: () => Promise<T>, seen: (result: T) => Outcome): Promise<Outcome> =>
  run().then(seen, refusal);
/** The field after a save: the submitted value, the one stored before, or no value. */
function stateOf(value: unknown, before: unknown, sent: unknown): FieldState | 'another value' {
  if (value === undefined) return 'none';
  if (isDeepStrictEqual(value, sent)) return 'new';
  return isDeepStrictEqual(value, before) ? 'old' : 'another value';
}
/** A case that reads the shared records. */
const reads = (c: ScopeCase) => c.action === 'get' || c.action === 'list';
/** A case that changes a stored record: it has its own. */
const ownsRecord = (c: ScopeCase) => c.action === 'update' || c.action === 'remove';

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

describe.each(STORAGES)('scope matrix on %s storage', (storage) => {
  const schema = scopesSchema(storage);
  const types = typesOf(schema);
  const { account, contact } = types;
  const cases = scopeCases(types, roleSets(contact));
  let tenant: TestTenant;
  let db: TenantDb;
  const unitIds = {} as Record<UnitKey, string>;
  const userIds = {} as Record<UserKey, string>;
  const accountIds = {} as Record<AccountKey, string>;
  const groupIds: Record<string, string> = {};
  const attributes = {} as Partial<Record<UserKey, UserAttributes>>;
  const policies = new Map<string, AccessPolicy>();
  /** The records the reading cases share; a writing case has its own. */
  const shared = {} as Record<RecordKey, RecordRow>;
  const own = new Map<string, RecordRow>();

  const store = (policy: AccessPolicy, actor: string): RecordStore =>
    createRecordStore({ db, schema, policy, actor: actorOf(actor) });
  const sys = (actor = ADMIN) => store(systemPolicy(), actor);
  const stored = (id: string) => sys().get(contact.id, id);
  /** The store of a case: its roles' policy for its actor, with the actor's attributes. */
  const as = (c: ScopeCase): RecordStore => {
    let policy = policies.get(c.set);
    if (!policy) {
      policy = buildAccessPolicy(c.roles, { id: userIds[c.actor], ...attributes[c.actor] });
      policies.set(c.set, policy);
    }
    return store(policy, userIds[c.actor]);
  };

  /** Values of the model, in keys, as the store takes them: units and accounts by id. */
  function real(values: ModelRow['values']): Values {
    const out: Record<string, unknown> = {};
    for (const [id, value] of Object.entries(values)) {
      if (id === idOf(contact, 'unit')) out[id] = unitIds[value as UnitKey];
      else if (id === idOf(contact, 'account')) out[id] = accountIds[value as AccountKey];
      else if (id === idOf(contact, 'accounts')) {
        out[id] = (value as AccountKey[]).map((k) => accountIds[k]);
      } else out[id] = value;
    }
    return out as Values;
  }
  const seed = (record: RecordKey): Promise<RecordRow> => {
    const row = contactRow(contact, RECORDS[record]);
    return sys(userIds[row.ownerId as UserKey]).create(contact.id, { values: real(row.values) });
  };
  /** Runs `make` for each item, `SEED_ROUND` at a time. */
  async function inRounds<T>(items: T[], make: (item: T) => Promise<void>): Promise<void> {
    for (let i = 0; i < items.length; i += SEED_ROUND) {
      await Promise.all(items.slice(i, i + SEED_ROUND).map(make));
    }
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const admin = actorOf(ADMIN);
    // The tree, parents first (`UNITS` lists them so).
    for (const [key, parent] of Object.entries(UNITS) as [UnitKey, UnitKey | null][]) {
      const parentId = parent === null ? null : unitIds[parent];
      const unit = await saveOrgUnit(db, admin, { parentId, kind: 'team', name: { en: key } });
      unitIds[key] = unit.id;
    }
    for (const user of USERS) userIds[user] = user === 'u' ? USER : newId();
    for (const user of USERS) {
      const units = MEMBERSHIPS[user].map((m) => ({
        orgUnitId: unitIds[m.unit],
        isPrimary: m.primary,
        includeBelow: m.includeBelow,
      }));
      if (units.length > 0) await setMembership(db, admin, userIds[user], units);
    }
    for (const [key, members] of Object.entries(GROUPS)) {
      const group = await saveGroup(db, admin, { key, name: { en: key } });
      groupIds[key] = group.id;
      await setGroupMembers(
        db,
        admin,
        group.id,
        members.map((m) => userIds[m]),
      );
    }
    for (const user of ['u', 'w'] as const) {
      attributes[user] = await getUserAttributes(db, userIds[user]);
    }
    for (const key of Object.keys(ACCOUNTS) as AccountKey[]) {
      const values = {
        [idOf(account, 'name')]: `account ${key}`,
        [idOf(account, 'choice')]: ACCOUNTS[key].choice,
      };
      accountIds[key] = (await sys().create(account.id, { values })).id;
    }
    await inRounds(Object.keys(RECORDS) as RecordKey[], async (record) => {
      shared[record] = await seed(record);
    });
    if (contact.fields.some((f) => f.indexed)) {
      // The fill marks the indexed `unit` field ready, with a clock past its 60-second rule.
      const budget = { remainingMs: () => 60_000, expired: () => false };
      const later = () => new Date(Date.now() + 5 * 60_000);
      let done = false;
      for (let i = 0; i < 20 && !done; i++) {
        done = (await fillRecordIndex(db, schema, budget, { now: later })).done;
      }
      if (!done) throw new Error('scopes: the record index did not get ready');
    }
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('reads the attributes the model computes from the tree and the memberships (design 2.7)', () => {
    const ids = (keys: string[], map: Record<string, string>) => keys.map((k) => map[k]).sort();
    for (const user of ['u', 'w'] as const) {
      const model = attributesOf(user);
      expect(attributes[user]).toEqual({
        orgUnits: ids(model.orgUnits, unitIds),
        orgUnitsBelow: ids(model.orgUnitsBelow, unitIds),
        groups: ids(model.groups, groupIds),
        colleagues: ids(model.colleagues, userIds),
        primaryOrgUnit:
          model.primaryOrgUnit === null ? null : unitIds[model.primaryOrgUnit as UnitKey],
      });
    }
  });

  async function observe(c: ScopeCase): Promise<Outcome | string> {
    const typeId = contact.id;
    if (c.action === 'create') {
      const unit = idOf(contact, 'unit');
      const values = real(keyValues(contact, CREATES[c.create as CreateKey]));
      const id = newId();
      const outcome = await settle(
        () => as(c).create(typeId, { id, values }),
        (made) => ({
          stored: 'none',
          returned: stateOf(made.values[unit], null, values[unit]) as FieldState,
        }),
      );
      const row = await stored(id);
      if (typeof outcome === 'string') return row === null ? outcome : `${outcome}, yet stored`;
      return { ...outcome, stored: stateOf(row?.values[unit], null, values[unit]) as FieldState };
    }
    const record = c.record as RecordKey;
    if (c.action === 'get') {
      const get = () => as(c).get(typeId, shared[record].id);
      return settle(get, (row) =>
        row === null
          ? 'absent'
          : { shown: CONTACT_KEYS.filter((k) => row.values[idOf(contact, k)] !== undefined) },
      );
    }
    if (c.action === 'list') {
      const { id, values } = shared[record];
      const unit = idOf(contact, 'unit');
      const value = values[unit];
      const byUnit =
        value === undefined
          ? { op: 'empty', arg: { field: unit } }
          : { op: 'eq', left: { field: unit }, right: { value } };
      const byId = { op: 'eq', left: { field: 'id' }, right: { value: id } };
      const filter = { v: 1, root: { op: 'and', args: [byId, byUnit] } } as Expr;
      const list = () => as(c).list({ typeId, filter });
      return settle(list, (page) => ({ listed: page.rows.some((row) => row.id === id) }));
    }
    const before = own.get(c.name) as RecordRow;
    if (c.action === 'remove') {
      const remove = () => as(c).remove(typeId, before.id, { expectedVersion: 1 });
      const outcome = await settle(remove, () => 'deleted');
      const row = await stored(before.id);
      if (outcome === 'deleted') return row === null ? outcome : 'deleted, yet still stored';
      return isDeepStrictEqual(row, before) ? outcome : `${String(outcome)}, yet changed`;
    }
    const change = CHANGES[c.change as ChangeKey];
    const field = idOf(contact, change.field);
    const values = real(keyValues(contact, change.values));
    const old = before.values[field];
    const outcome = await settle(
      () => as(c).update(typeId, before.id, { expectedVersion: 1, values }),
      (saved) => ({
        stored: 'old',
        returned: stateOf(saved.values[field], old, values[field]) as FieldState,
      }),
    );
    const row = await stored(before.id);
    if (typeof outcome === 'string') {
      return isDeepStrictEqual(row, before) ? outcome : `${outcome}, yet changed`;
    }
    return { ...outcome, stored: stateOf(row?.values[field], old, values[field]) as FieldState };
  }

  // The reading cases run first, while the tenant holds the shared records only: a `list`
  // scans the tenant's contacts, and the writing cases' records would make every one slower.
  describe('reading', () => {
    it.each(cases.filter(reads))('$name (part 12, 5.3)', async (c) => {
      expect(await observe(c)).toEqual(c.expected);
    });
  });

  describe('writing', () => {
    // Each writing case gets its own record, seeded here once for all of them.
    beforeAll(async () => {
      await inRounds(cases.filter(ownsRecord), async (c) => {
        own.set(c.name, await seed(c.record as RecordKey));
      });
    }, 60_000);
    it.each(cases.filter((c) => !reads(c)))('$name (part 12, 5.3)', async (c) => {
      expect(await observe(c)).toEqual(c.expected);
    });
  });
});
