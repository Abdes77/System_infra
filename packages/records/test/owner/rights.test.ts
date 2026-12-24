// Who may hand a record to another owner (docs/design/part-40-settings.md P13; autobuild/SPEC.md
// Q40.501; docs/contracts/permissions.md §4.3): `setRecordOwner` succeeds exactly when the actor's
// user made the record and owns it, may read it, and the `update` rule holds on the row as stored
// and on the row with the new owner. 1,200 roles and records are generated from a fixed seed and
// run on both storage settings; what each must answer comes from the model in this file, which
// evaluates the rules itself. The generator fills a fixed number of cases per class (what is wrong
// with the case), so a function that is wider in one point only fails a test named after it.
//
// The policies are built by hand (`@erp/records` cannot import `@erp/permissions`): conditions on
// `ownerId`, `createdBy` and a text field with `eq` and `ne` under `and`, `or` and `not`, and
// link-rule branches through a reference to a record of the other sample type (§3.2). An `update`
// rule on `ownerId` can fail on the stored row and hold on the new one, and the reverse.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AccessPolicy,
  AccessRule,
  ConflictError,
  ExprNode,
  RecordRow,
  ValidationError,
  Values,
} from '../../src/index.ts';
import { createRecordStore } from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, testRecordTable } from '../../src/testing.ts';
import {
  asOwner,
  f,
  other,
  rule,
  STORAGES,
  type Storage,
  typeIn,
  viaSchema,
} from '../via/support.ts';
import { answerOf, type Refusal, setRecordOwner } from './set-owner.ts';

const ME = '0190a5e0-0000-7000-8000-0000000a0001';
const ANN = '0190a5e0-0000-7000-8000-0000000a0002';
const BOB = '0190a5e0-0000-7000-8000-0000000a0003';

// ---------- the model: rows, rules and what they mean ----------

/** What a rule can see of a row. `null`: no value. */
interface Row {
  ownerId: string | null;
  createdBy: string | null;
  text: string | null;
}
interface Contact extends Row {
  /** The index of the account it points to; null for none. */
  account: number | null;
}
/** A condition: `is` and `isnt` compare one value of the row with `to` (`eq` and `ne`). */
type Cond =
  | { k: 'and' | 'or'; of: Cond[] }
  | { k: 'not'; of: Cond }
  | { k: 'is' | 'isnt'; what: keyof Row; to: string };
interface Rule {
  allow: boolean;
  when?: Cond;
  /** Link rules through the contact's account; an entry may have a condition of its own. */
  via?: { when?: Cond }[];
}
interface Role {
  read: Rule;
  update: Rule;
  /** The `read` rule of the account type, which the link rules ask. */
  accounts: Rule;
  hidesText: boolean;
  locksText: boolean;
}
interface Case {
  n: number;
  role: Role;
  record: Contact;
  newOwner: string;
}

/** The accounts a contact can point to. A deleted one admits nothing (§3.2). */
const ACCOUNTS: (Row & { deleted: boolean })[] = [
  { ownerId: ME, createdBy: ME, text: 'red', deleted: false },
  { ownerId: ANN, createdBy: ME, text: 'blue', deleted: false },
  { ownerId: ANN, createdBy: BOB, text: 'red', deleted: false },
  { ownerId: null, createdBy: null, text: null, deleted: false },
  { ownerId: ME, createdBy: ME, text: 'red', deleted: true },
];

/** The null rule of records.md §4.5: nothing equals a missing value, so `ne` is true for it. */
function holds(cond: Cond, row: Row): boolean {
  switch (cond.k) {
    case 'and':
      return cond.of.every((c) => holds(c, row));
    case 'or':
      return cond.of.some((c) => holds(c, row));
    case 'not':
      return !holds(cond.of, row);
    case 'is':
      return row[cond.what] !== null && row[cond.what] === cond.to;
    case 'isnt':
      return row[cond.what] === null || row[cond.what] !== cond.to;
  }
}
function allows(r: Rule, row: Contact, accounts: Rule): boolean {
  if (!r.allow) return false;
  if (!r.via) return r.when === undefined || holds(r.when, row);
  if (r.when !== undefined && holds(r.when, row)) return true;
  const account = row.account === null ? undefined : ACCOUNTS[row.account];
  if (!account || account.deleted || !accounts.allow) return false;
  if (accounts.when !== undefined && !holds(accounts.when, account)) return false;
  return r.via.some((branch) => branch.when === undefined || holds(branch.when, row));
}

/** What is wrong with a case. `several`: more than one of the four reasons at once. */
const CLASSES = {
  success: 'hands the record over when its maker and owner may change it before and after',
  creator: 'refuses when only the creator is wrong: an own record somebody else made',
  owner: 'refuses when only the owner is wrong: a record the actor made and no longer owns',
  stored: 'refuses when only the stored row fails the update rule',
  next: 'refuses when only the row with the new owner fails the update rule',
  several: 'refuses when several things are wrong at once',
  unreadable: 'does not find a record the actor may not read, whoever made and owns it',
} as const;
type Class = keyof typeof CLASSES;

function classOf(c: Case): Class {
  const { role, record } = c;
  if (!allows(role.read, record, role.accounts)) return 'unreadable';
  const wrong: Class[] = [];
  if (record.createdBy !== ME) wrong.push('creator');
  if (record.ownerId !== ME) wrong.push('owner');
  if (!allows(role.update, record, role.accounts)) wrong.push('stored');
  if (!allows(role.update, { ...record, ownerId: c.newOwner }, role.accounts)) wrong.push('next');
  if (wrong.length === 0) return 'success';
  return wrong.length === 1 ? (wrong[0] as Class) : 'several';
}
const expectedOf = (k: Class): 'done' | Refusal => {
  if (k === 'success') return 'done';
  return k === 'unreadable' ? 'not_found' : 'forbidden';
};

// ---------- the generator ----------

/** How many cases of each class are run, on each storage setting: 1,200 in all. */
const WANTED: Record<Class, number> = {
  success: 250,
  creator: 200,
  owner: 200,
  stored: 125,
  next: 125,
  several: 175,
  unreadable: 125,
};
const PER_TEST = 25;

/** A small seeded generator (mulberry32): the same numbers in every run. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generate(): Record<Class, Case[]> {
  const next = random(40_500);
  const chance = (p: number) => next() < p;
  const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)] as T;
  const compare = (): Cond => {
    const what = pick(['ownerId', 'ownerId', 'createdBy', 'text'] as const);
    const to = what === 'text' ? pick(['red', 'blue']) : pick([ME, ME, ANN, BOB]);
    return { k: chance(0.5) ? 'is' : 'isnt', what, to };
  };
  const cond = (depth: number): Cond => {
    if (depth === 0 || chance(0.5)) return compare();
    if (chance(0.2)) return { k: 'not', of: cond(depth - 1) };
    return { k: chance(0.5) ? 'and' : 'or', of: [cond(depth - 1), cond(depth - 1)] };
  };
  const linked = (never: number, always: number): Rule => {
    if (chance(never)) return { allow: false };
    if (chance(always)) return { allow: true };
    if (chance(0.6)) return { allow: true, when: cond(2) };
    const via = Array.from({ length: chance(0.3) ? 2 : 1 }, () =>
      chance(0.4) ? {} : { when: cond(1) },
    );
    return { allow: true, via, ...(chance(0.4) ? { when: cond(1) } : {}) };
  };
  const out = Object.fromEntries(Object.keys(CLASSES).map((k) => [k, []])) as unknown as Record<
    Class,
    Case[]
  >;
  const left = { ...WANTED };
  const seen = new Set<string>();
  let missing = Object.values(WANTED).reduce((a, b) => a + b, 0);
  // Drawn until every class has its number; a case of a class that is full, or one drawn before,
  // is thrown away.
  for (let draws = 0; missing > 0; draws++) {
    if (draws > 200_000) throw new Error(`the generator does not fill ${JSON.stringify(left)}`);
    const person = () => (chance(0.6) ? ME : pick([ANN, BOB, null]));
    const c: Case = {
      n: draws,
      role: {
        read: linked(0.05, 0.5),
        update: linked(0.05, 0.25),
        accounts: chance(0.1)
          ? { allow: false }
          : { allow: true, ...(chance(0.6) ? { when: cond(1) } : {}) },
        hidesText: chance(0.2),
        locksText: chance(0.2),
      },
      record: {
        createdBy: person(),
        ownerId: person(),
        text: pick(['red', 'blue', null]),
        account: chance(0.75) ? Math.floor(next() * ACCOUNTS.length) : null,
      },
      newOwner: pick([ANN, ANN, BOB, ME]),
    };
    const k = classOf(c);
    const drawn = JSON.stringify([c.role, c.record, c.newOwner]);
    if (left[k] === 0 || seen.has(drawn)) continue;
    seen.add(drawn);
    left[k] -= 1;
    missing -= 1;
    out[k].push(c);
  }
  return out;
}
const CASES = generate();
const ALL = Object.values(CASES).flat();

it('has at least 1,000 generated roles and records, and enough of each class', () => {
  expect(ALL.length).toBeGreaterThanOrEqual(1_000);
  // Each case is another role with another record.
  expect(new Set(ALL.map((c) => JSON.stringify([c.role, c.record, c.newOwner]))).size).toBe(
    ALL.length,
  );
  // Counted again by the model, not by the lists the generator filled.
  const counts = Object.fromEntries(Object.keys(CLASSES).map((k) => [k, 0]));
  for (const c of ALL) counts[classOf(c)] = (counts[classOf(c)] ?? 0) + 1;
  expect(counts.success).toBeGreaterThanOrEqual(100);
  expect(counts.creator).toBeGreaterThanOrEqual(100);
  expect(counts.owner).toBeGreaterThanOrEqual(100);
  expect(counts.stored).toBeGreaterThanOrEqual(50);
  expect(counts.next).toBeGreaterThanOrEqual(50);
  // The link rules decide too: without them these cases would have another answer.
  const unlinked = (r: Rule): Rule => {
    const { via, ...rest } = r;
    return via && rest.when === undefined ? { allow: false } : rest;
  };
  const byLink = ALL.filter((c) => {
    const role = { ...c.role, read: unlinked(c.role.read), update: unlinked(c.role.update) };
    return classOf({ ...c, role }) !== classOf(c);
  });
  expect(byLink.length).toBeGreaterThanOrEqual(100);
  expect(byLink.filter((c) => classOf(c) === 'success').length).toBeGreaterThanOrEqual(20);
});

// ---------- the rules as a policy, the records as rows ----------

const nodeOf = (cond: Cond, textId: string): ExprNode => {
  switch (cond.k) {
    case 'and':
    case 'or':
      return { op: cond.k, args: cond.of.map((c) => nodeOf(c, textId)) };
    case 'not':
      return { op: 'not', arg: nodeOf(cond.of, textId) };
    default:
      return {
        op: cond.k === 'is' ? 'eq' : 'ne',
        left: { field: cond.what === 'text' ? textId : cond.what },
        right: cond.to === ME ? { var: 'user.id' } : { value: cond.to },
      };
  }
};

describe.each(STORAGES)('the rights of setRecordOwner on %s storage', (storage: Storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  const text = f(contact, 'text');
  const link = f(contact, 'account');
  let tenant: TestTenant;
  let db: TenantDb;
  /** The generated records as they were inserted, by case number. */
  const rows = new Map<number, RecordRow>();

  const when = (cond: Cond, textId: string) => ({ v: 1 as const, root: nodeOf(cond, textId) });
  const ruleOf = (r: Rule, textId: string): AccessRule => {
    if (!r.allow) return { allow: false };
    if (!r.via) return r.when ? { allow: true, when: when(r.when, textId) } : { allow: true };
    return {
      allow: true,
      // A policy rule with branches always has a `when` (permissions.md §2.2).
      when: r.when ? when(r.when, textId) : { v: 1, root: { op: 'or', args: [] } },
      via: r.via.map((b) => ({ field: link, ...(b.when ? { when: when(b.when, textId) } : {}) })),
    };
  };
  const policyOf = (role: Role): AccessPolicy => ({
    types: {
      [contact.id]: rule({
        read: ruleOf(role.read, text),
        update: ruleOf(role.update, text),
        hidden: role.hidesText ? [text] : [],
        readonly: role.locksText ? [text] : [],
      }),
      [account.id]: rule({ read: ruleOf(role.accounts, f(account, 'text')) }),
    },
  });
  const depsOf = (
    policy: AccessPolicy,
    userId: string | null = ME,
    staffId: string | null = null,
  ) => ({
    db,
    schema,
    policy,
    actor: { userId, staffId, requestId: 'test.owner-rights' },
  });
  /** May read and change everything; only `over` is different. */
  const wide = (over: { read?: Rule; update?: Rule } = {}): AccessPolicy =>
    policyOf({
      read: { allow: true },
      update: { allow: true },
      accounts: { allow: true },
      hidesText: false,
      locksText: false,
      ...over,
    });
  const insert = (createdBy: string | null, ownerId: string | null, values: Values = {}) =>
    insertRawRecord(db, contact.id, values, {
      schema,
      ...(createdBy ? { createdBy } : {}),
      ...(ownerId ? { ownerId } : {}),
    });

  /** What is stored of the records: the row's own columns and what writes left behind. */
  interface Stored {
    id: string;
    owner_id: string | null;
    created_by: string | null;
    updated_by: string | null;
    version: number;
    updated: boolean;
    versions: number;
    audits: number;
    events: number;
  }
  const storedOf = async (list: RecordRow[]): Promise<Map<string, Stored>> => {
    const table = storage === 'json' ? testRecordTable() : `tenant.${contact.table}`;
    const found = await asOwner<Stored>(
      tenant,
      `select r.id::text as id, r.owner_id::text as owner_id, r.created_by::text as created_by,
              r.updated_by::text as updated_by, r.version, r.updated_at <> r.created_at as updated,
              (select count(*) from tenant.record_versions v
                where v.type_id = r.type_id and v.record_id = r.id)::int as versions,
              (select count(*) from tenant.audit_log a
                where a.object_id = r.id::text and a.action <> 'record.raw_insert')::int as audits,
              (select count(*) from tenant.outbox o
                where o.payload ->> 'id' = r.id::text
                  and o.topic <> 'record.raw_inserted')::int as events
         from ${table} r where r.type_id = $1::uuid and r.id = any($2::uuid[])`,
      [contact.id, list.map((r) => r.id)],
    );
    return new Map(found.map((r) => [r.id, r]));
  };
  /** The stored state of a record nothing has written since it was inserted. */
  const untouched = (row: RecordRow): Stored => ({
    id: row.id,
    owner_id: row.ownerId,
    created_by: row.createdBy,
    updated_by: null,
    version: 1,
    updated: false,
    versions: 0,
    audits: 0,
    events: 0,
  });
  /** The stored state after one hand-over to `ownerId` by the actor. */
  const handedOver = (row: RecordRow, ownerId: string): Stored => ({
    ...untouched(row),
    owner_id: ownerId,
    updated_by: ME,
    version: 2,
    updated: true,
    versions: 1,
    audits: 1,
    events: 1,
  });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const accounts: string[] = [];
    for (const a of ACCOUNTS) {
      const values: Values = a.text === null ? {} : { [f(account, 'text')]: a.text };
      const made = await insertRawRecord(db, account.id, values, {
        schema,
        ...(a.createdBy ? { createdBy: a.createdBy } : {}),
        ...(a.ownerId ? { ownerId: a.ownerId } : {}),
        ...(a.deleted ? { deletedAt: new Date().toISOString() } : {}),
      });
      accounts.push(made.id);
    }
    for (let i = 0; i < ALL.length; i += 100) {
      await Promise.all(
        ALL.slice(i, i + 100).map(async ({ n, record }) => {
          const values: Values = {};
          if (record.text !== null) values[text] = record.text;
          if (record.account !== null) values[link] = accounts[record.account] as string;
          rows.set(n, await insert(record.createdBy, record.ownerId, values));
        }),
      );
    }
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const parts = (Object.keys(CLASSES) as Class[]).flatMap((k) =>
    Array.from({ length: Math.ceil(CASES[k].length / PER_TEST) }, (_, i) => ({
      k,
      from: i * PER_TEST + 1,
      cases: CASES[k].slice(i * PER_TEST, (i + 1) * PER_TEST),
    })),
  );
  it.each(parts.map((p) => [`${CLASSES[p.k]} (from case ${p.from})`, p] as const))(
    '%s',
    async (_title, { k, cases }) => {
      const answers = await Promise.all(
        cases.map((c) =>
          answerOf(() =>
            setRecordOwner(depsOf(policyOf(c.role)), contact.id, (rows.get(c.n) as RecordRow).id, {
              expectedVersion: 1,
              ownerId: c.newOwner,
            }),
          ),
        ),
      );
      const stored = await storedOf(cases.map((c) => rows.get(c.n) as RecordRow));
      const wanted = expectedOf(k);
      cases.forEach((c, i) => {
        const row = rows.get(c.n) as RecordRow;
        const answer = answers[i];
        const label = `case ${c.n}: ${JSON.stringify({ ...c.role, ...c.record, to: c.newOwner })}`;
        expect(answer?.outcome, label).toBe(wanted);
        expect(stored.get(row.id), label).toEqual(
          wanted === 'done' ? handedOver(row, c.newOwner) : untouched(row),
        );
        if (answer?.outcome !== 'done') return;
        const { [text]: _hidden, ...shown } = row.values;
        expect(answer.value, label).toMatchObject({
          id: row.id,
          typeId: contact.id,
          ownerId: c.newOwner,
          createdBy: ME,
          updatedBy: ME,
          version: 2,
        });
        expect(answer.value.values, label).toEqual(c.role.hidesText ? shown : row.values);
      });
    },
  );

  it('refuses a system and a staff actor on a record nobody made and nobody owns: no user is not a user', async () => {
    const row = await insert(null, null);
    for (const policy of [systemPolicy(), wide()]) {
      for (const staffId of [null, newId()]) {
        const answer = await answerOf(() =>
          setRecordOwner(depsOf(policy, null, staffId), contact.id, row.id, {
            expectedVersion: 1,
            ownerId: ANN,
          }),
        );
        expect(answer.outcome).toBe('forbidden');
      }
    }
    // Nor does a person become the owner of it.
    const taken = await answerOf(() =>
      setRecordOwner(depsOf(wide()), contact.id, row.id, { expectedVersion: 1, ownerId: ME }),
    );
    expect(taken.outcome).toBe('forbidden');
    expect((await storedOf([row])).get(row.id)).toEqual(untouched(row));
    // Control: the system may change this very record, so the refusals are the owner rule's.
    const saved = await createRecordStore(depsOf(systemPolicy(), null)).update(contact.id, row.id, {
      expectedVersion: 1,
      values: {},
    });
    expect(saved.version).toBe(2);
  });

  it('refuses a person under the system policy what is not theirs in both ways: no policy opens the owner rule', async () => {
    const hand = (row: RecordRow, ownerId: string) =>
      answerOf(() =>
        setRecordOwner(depsOf(systemPolicy()), contact.id, row.id, { expectedVersion: 1, ownerId }),
      );
    // A colleague's, one the actor made that a colleague owns, one the actor owns but did not
    // make, and one of nobody.
    const theirs = [
      await insert(ANN, ANN),
      await insert(ME, ANN),
      await insert(ANN, ME),
      await insert(null, null),
    ];
    for (const row of theirs) {
      for (const to of [ME, BOB]) expect((await hand(row, to)).outcome).toBe('forbidden');
    }
    const stored = await storedOf(theirs);
    for (const row of theirs) expect(stored.get(row.id)).toEqual(untouched(row));
    // Control: under the same policy they hand over what they made and own.
    const mine = await insert(ME, ME);
    expect((await hand(mine, ANN)).outcome).toBe('done');
    expect((await storedOf([mine])).get(mine.id)).toEqual(handedOver(mine, ANN));
  });

  it("refuses a colleague's record before it looks at the owner id and the version sent", async () => {
    const bad = [
      { expectedVersion: 1, ownerId: 'nobody' },
      { expectedVersion: 0, ownerId: ANN },
      { expectedVersion: 7, ownerId: ANN },
      { expectedVersion: 'one' as unknown as number, ownerId: null as unknown as string },
    ];
    // A colleague's, one the actor made that a colleague owns, one the actor owns but did not make.
    const theirs = [await insert(ANN, ANN), await insert(ME, ANN), await insert(ANN, ME)];
    for (const row of theirs) {
      for (const input of bad) {
        const answer = await answerOf(() =>
          setRecordOwner(depsOf(wide()), contact.id, row.id, input),
        );
        expect(answer.outcome, JSON.stringify(input)).toBe('forbidden');
      }
    }
    // The update rule on the stored row comes first too, and so does the read rule.
    const mine = await insert(ME, ME);
    const others: Rule = { allow: true, when: { k: 'isnt', what: 'ownerId', to: ME } };
    const refusals = [
      [wide({ update: others }), 'forbidden'],
      [wide({ update: { allow: false } }), 'forbidden'],
      [wide({ read: others }), 'not_found'],
    ] as const;
    for (const [policy, wanted] of refusals) {
      for (const input of bad) {
        const answer = await answerOf(() =>
          setRecordOwner(depsOf(policy), contact.id, mine.id, input),
        );
        expect(answer.outcome, JSON.stringify(input)).toBe(wanted);
      }
    }
    const stored = await storedOf([...theirs, mine]);
    for (const row of [...theirs, mine]) expect(stored.get(row.id)).toEqual(untouched(row));
  });

  it('then checks what was sent, then the version, then the row with the new owner', async () => {
    const row = await insert(ME, ME);
    // This role may not change the record once somebody else owns it.
    const own = wide({ update: { allow: true, when: { k: 'is', what: 'ownerId', to: ME } } });
    const call = (policy: AccessPolicy, expectedVersion: number, ownerId: string) =>
      answerOf(() =>
        setRecordOwner(depsOf(policy), contact.id, row.id, { expectedVersion, ownerId }),
      );
    for (const policy of [wide(), own]) {
      const badOwner = await call(policy, 9, 'nobody');
      expect(badOwner.outcome).toBe('validation');
      const upper = await call(policy, 1, ANN.toUpperCase());
      expect(upper.outcome).toBe('validation');
      if (upper.outcome === 'done') throw new Error('not reached');
      expect((upper.error as ValidationError).issues).toEqual([
        { path: 'ownerId', code: 'invalid_id' },
      ]);
      const badVersion = await call(policy, 0, ANN);
      expect(badVersion.outcome).toBe('validation');
      if (badVersion.outcome === 'done') throw new Error('not reached');
      expect((badVersion.error as ValidationError).issues).toEqual([
        { path: 'expectedVersion', code: 'out_of_range' },
      ]);
      const stale = await call(policy, 2, ANN);
      expect(stale.outcome).toBe('conflict');
      if (stale.outcome === 'done') throw new Error('not reached');
      expect((stale.error as ConflictError).current).toEqual(row);
    }
    expect((await call(own, 1, ANN)).outcome).toBe('forbidden');
    expect((await storedOf([row])).get(row.id)).toEqual(untouched(row));
    // Control: the same record, version and owner are taken from a role that may change all.
    expect((await call(wide(), 1, ANN)).outcome).toBe('done');
    expect((await storedOf([row])).get(row.id)).toEqual(handedOver(row, ANN));
  });
});
