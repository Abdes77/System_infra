// The portal's permission matrix (design part 20, 2.11 and 5.3; spec Q20.29; KPI K2 beside the
// frozen `../contract/matrix.test.ts`). Every case of `portal-oracle.ts` runs through
// `buildAccessPolicy`, with the linked record of a portal user as `portalRecord`, and through the
// record store on both storage settings. Records are made and the stored state is read through a
// `systemPolicy()` store, and what is observed must be what the suite's own model expects. The
// policy of a public link is narrowed as a link's is (2.19): `restrictRecord`, `readOnlyPolicy`.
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
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  buildAccessPolicy,
  readOnlyPolicy,
  restrictRecord,
} from '../../src/index.ts';
import { roleSets } from '../contract/matrix-oracle.ts';
import { actorOf } from '../contract/support.ts';
import {
  ACTIONS,
  type AccountKey,
  byId,
  CHANGES,
  type ChangeKey,
  CREATES,
  type CreateKey,
  type FieldStates,
  type FilterKey,
  fieldKeys,
  idOf,
  isLink,
  type KeyValues,
  LINK,
  linkedOf,
  type Outcome,
  type PortalCase,
  portalCases,
  portalTypes,
  RECORD_KEYS,
  type RecordKey,
  STORAGES,
  SUBJECT_KEYS,
  type SubjectKey,
  schemaOf,
  seedOf,
  seedValues,
  type TypeKey,
} from './portal-oracle.ts';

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
/** A field after a save: the submitted value, the one stored before, or no value. */
function stateOf(value: unknown, before: unknown, sent: unknown): string {
  if (value === undefined) return 'none';
  if (isDeepStrictEqual(value, sent)) return 'new';
  return isDeepStrictEqual(value, before) ? 'old' : 'another value';
}
/** A case that reads the shared records. */
const reads = (c: PortalCase) => c.action === 'get' || c.action === 'list';
/**
 * A case that is to change or delete a stored record: it has its own. A refused one takes the
 * shared record, which it must leave as it is; one that changes it fails, as do cases after it.
 */
const ownsRecord = (c: PortalCase) =>
  c.action === 'remove'
    ? c.expected === 'deleted'
    : c.action === 'update' && typeof c.expected === 'object';
/** The cases with their names as titles: `%s` gives a name in full, `$name` cuts it. */
const titled = (cases: PortalCase[]) => cases.map((c): [string, PortalCase] => [c.name, c]);

it('the portal matrix has at least 300 cases (design part 20, 5.3)', () => {
  const count = STORAGES.reduce((n, s) => n + portalCases(portalTypes(s), roleSets).length, 0);
  expect(count).toBeGreaterThanOrEqual(300);
});

/** Allowed: the record is shown, listed, saved or deleted; anything else is a refusal. */
const allowed = (o: Outcome) =>
  o === 'deleted' || (typeof o === 'object' && !('listed' in o && o.listed.length === 0));

it('at least 150 cases are of a public link, on both storage settings (design part 20, 5.3)', () => {
  const named = STORAGES.map((s) =>
    portalCases(portalTypes(s), roleSets).filter((c) => /\blink\b/.test(c.name)),
  );
  expect(named.flat().every((c) => isLink(c.subject))).toBe(true);
  expect(named.flat().length).toBeGreaterThanOrEqual(150);
  for (const cases of named) expect(cases.length).toBeGreaterThanOrEqual(75);
});

it('a link reads its record and what is tied to it, and writes nothing (design part 20, 2.19)', () => {
  const cases = portalCases(portalTypes('json'), roleSets).filter((c) => c.subject === 'link to A');
  const writes = cases.filter((c) => c.action !== 'get' && c.action !== 'list');
  expect(new Set(writes.map((c) => c.action))).toEqual(new Set(['create', 'update', 'remove']));
  expect(writes.filter((c) => c.expected !== 'forbidden' && c.expected !== 'not_found')).toEqual(
    [],
  );
  /** The records some role set shows a link to account A, by `get` and by `list`. */
  const gets = cases.filter((c) => c.action === 'get' && allowed(c.expected));
  const lists = cases.flatMap((c) =>
    typeof c.expected === 'object' && 'listed' in c.expected ? c.expected.listed : [],
  );
  const tied = [
    'account A',
    'invoice of A',
    'project of A',
    'project of A and B',
    'ticket of A',
    "ticket of A, the member's",
  ];
  expect([...new Set(gets.map((c) => c.record))].sort()).toEqual(tied);
  expect([...new Set(lists)].sort()).toEqual(tied);
});

it('every action has cases it allows and cases it refuses (design part 20, 5.3)', () => {
  const cases = portalCases(portalTypes('json'), roleSets);
  for (const action of ACTIONS) {
    const seen = new Set(cases.filter((c) => c.action === action).map((c) => allowed(c.expected)));
    expect([action, seen]).toEqual([action, new Set([true, false])]);
  }
});

describe.each(STORAGES)('portal matrix on %s storage', (storage) => {
  const types = portalTypes(storage);
  const schema = schemaOf(types);
  const cases = portalCases(types, roleSets);
  let tenant: TestTenant;
  let db: TenantDb;
  const userIds = Object.fromEntries(SUBJECT_KEYS.map((s) => [s, newId()])) as Record<
    SubjectKey,
    string
  >;
  /** The records the cases share; one that changes a record has its own. */
  const shared = {} as Record<RecordKey, RecordRow>;
  const own = new Map<string, RecordRow>();

  const store = (policy: AccessPolicy, actor: SubjectKey): RecordStore =>
    createRecordStore({ db, schema, policy, actor: actorOf(userIds[actor]) });
  const sys = (actor: SubjectKey = 'member') => store(systemPolicy(), actor);

  /** The id behind an account key: the shared account, or the case's own one of that key. */
  const accountId = (key: AccountKey, c?: PortalCase): string =>
    (c?.record === key ? own.get(c.name) : undefined)?.id ?? shared[key].id;
  /**
   * The store of a case: its roles' policy for its subject with the subject's linked record, for a
   * link narrowed to that record and read-only.
   */
  const as = (c: PortalCase): RecordStore => {
    const id = userIds[c.subject];
    const linked = linkedOf(c.subject);
    // A member has no `portalRecord` at all; a portal user without a record has it null.
    const user =
      linked === undefined
        ? { id }
        : { id, portalRecord: linked === null ? null : accountId(linked, c) };
    const policy = buildAccessPolicy(c.roles, user);
    if (!isLink(c.subject)) return store(policy, c.subject);
    const recordId = accountId(linked as AccountKey, c);
    return store(readOnlyPolicy(restrictRecord(policy, types.account.id, recordId)), c.subject);
  };

  /** Values by field key as the store takes them: by field id, an account by its id. */
  function real(type: TypeKey, values: KeyValues): Values {
    const link = LINK[type];
    const named = link && (values[link] as AccountKey | AccountKey[] | null | undefined);
    if (!link || !named) return byId(types[type], values) as Values;
    const ids = Array.isArray(named) ? named.map((key) => accountId(key)) : accountId(named);
    return byId(types[type], { ...values, [link]: ids }) as Values;
  }
  const seed = (record: RecordKey): Promise<RecordRow> => {
    const s = seedOf(record);
    return sys(s.owner).create(types[s.type].id, { values: real(s.type, seedValues(s)) });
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
    const make = async (record: RecordKey) => {
      shared[record] = await seed(record);
    };
    // The accounts first: the lines and tickets point at them. Then one of them is deleted.
    const isAccount = (record: RecordKey) => seedOf(record).type === 'account';
    await inRounds(RECORD_KEYS.filter(isAccount), make);
    await inRounds(
      RECORD_KEYS.filter((r) => !isAccount(r)),
      make,
    );
    const { id } = shared['deleted account'];
    await sys().remove(types.account.id, id, { expectedVersion: 1 });
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** Every field of a row, in the words of the oracle. */
  const statesOf = (type: TypeKey, row: RecordRow | null, before: Values, sent: Values) =>
    Object.fromEntries(
      fieldKeys(type).map((key) => {
        const id = idOf(types[type], key);
        return [key, stateOf(row?.values[id], before[id], sent[id])];
      }),
    ) as FieldStates;

  async function observe(c: PortalCase): Promise<Outcome | string> {
    const typeId = types[c.type].id;
    if (c.action === 'get') {
      const get = () => as(c).get(typeId, shared[c.record as RecordKey].id);
      return settle(get, (row) =>
        row === null
          ? 'absent'
          : { shown: fieldKeys(c.type).filter((k) => idOf(types[c.type], k) in row.values) },
      );
    }
    if (c.action === 'list') {
      const field = idOf(types[c.type], c.filter as FilterKey);
      const root =
        c.filter === 'number'
          ? { op: 'eq', left: { field }, right: { value: 5 } }
          : { op: 'not', arg: { op: 'empty', arg: { field } } };
      const list = () => as(c).list({ typeId, filter: { v: 1, root } as Expr });
      const keyOf = (row: RecordRow) =>
        RECORD_KEYS.find((k) => shared[k].id === row.id) ?? 'another record';
      return settle(list, (page) => ({ listed: page.rows.map(keyOf).sort() }));
    }
    const stored = (id: string) => sys().get(typeId, id);
    if (c.action === 'create') {
      const values = real(c.type, CREATES[c.create as CreateKey].values);
      const id = newId();
      const outcome = await settle(
        () => as(c).create(typeId, { id, values }),
        (row) => ({ stored: {}, returned: statesOf(c.type, row, {}, values) }),
      );
      const row = await stored(id);
      if (typeof outcome === 'string') return row === null ? outcome : `${outcome}, yet stored`;
      return { ...outcome, stored: statesOf(c.type, row, {}, values) };
    }
    const before = own.get(c.name) ?? shared[c.record as RecordKey];
    if (c.action === 'remove') {
      const remove = () => as(c).remove(typeId, before.id, { expectedVersion: 1 });
      const outcome = await settle(remove, () => 'deleted');
      const row = await stored(before.id);
      if (outcome === 'deleted') return row === null ? outcome : 'deleted, yet still stored';
      return isDeepStrictEqual(row, before) ? outcome : `${String(outcome)}, yet changed`;
    }
    const values = real(c.type, CHANGES[c.change as ChangeKey]);
    const outcome = await settle(
      () => as(c).update(typeId, before.id, { expectedVersion: 1, values }),
      (row) => ({ stored: {}, returned: statesOf(c.type, row, before.values, values) }),
    );
    const row = await stored(before.id);
    if (typeof outcome === 'string') {
      return isDeepStrictEqual(row, before) ? outcome : `${outcome}, yet changed`;
    }
    return { ...outcome, stored: statesOf(c.type, row, before.values, values) };
  }

  // The reading cases run first, while the tenant holds the shared records only: a `list` case
  // names every record of the page. They change nothing, so they run side by side.
  describe.concurrent('reading', () => {
    it.each(titled(cases.filter(reads)))('%s (part 20, 5.3)', async (_, c) => {
      expect(await observe(c)).toEqual(c.expected);
    });
  });

  describe('writing', () => {
    // The cases run side by side too (the suite itself does not, or it would start beside the
    // reading one): each changes its own record, and a refused one leaves the shared record.
    // An own `account A` is then the linked record of its case (`accountId`).
    beforeAll(async () => {
      await inRounds(cases.filter(ownsRecord), async (c) => {
        own.set(c.name, await seed(c.record as RecordKey));
      });
    }, 60_000);
    it.concurrent.each(titled(cases.filter((c) => !reads(c))))(
      '%s (part 20, 5.3)',
      async (_, c) => {
        expect(await observe(c)).toEqual(c.expected);
      },
    );
  });
});
