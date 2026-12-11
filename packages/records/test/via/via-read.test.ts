// Link rules on every read of the store (step T12CS05; docs/contracts/permissions.md §3.1, §3.2;
// design part 12, 2.9, 2.10). A contact is readable through a branch when the account its
// `account` (`reference`) or `accounts` (`multiReference`) field points at is readable under the
// same policy: accounts with `boolean` true, not deleted. The suite runs on both storage settings.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  NotFoundError,
  type RecordRow,
  type TypePolicy,
} from '../../src/index.ts';
import { ACCESS_PARAMS_MAX, compileRule } from '../../src/store/condition.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord } from '../../src/testing.ts';
import {
  byId,
  eq,
  errorOf,
  FALSE,
  f,
  manyParams,
  NONE,
  other,
  rule,
  STORAGES,
  storeOf,
  typeIn,
  USER,
  viaSchema,
} from './support.ts';

describe.each(STORAGES)('link rules on reads, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  let tenant: TestTenant;
  let db: TenantDb;
  /** Record ids by their `text`. */
  const ids: Record<string, string> = {};
  const contactTexts = [
    'C1',
    'C2',
    'C3',
    'C4',
    'C5',
    'C6',
    'C7',
    'C8',
    'C9',
    'C10',
    'C11',
  ] as const;

  /** Accounts with `boolean` true are readable. */
  const openAccounts: AccessRule = { allow: true, when: eq(f(account, 'boolean'), true) };
  const policy = (
    read: AccessRule,
    contactOver: Partial<TypePolicy> = {},
    accountRead: AccessRule | null = openAccounts,
  ): AccessPolicy => ({
    types: {
      [contact.id]: rule({ read, ...contactOver }),
      ...(accountRead ? { [account.id]: rule({ read: accountRead }) } : {}),
    },
  });
  const through = (key: string, when: AccessRule['when'] = FALSE): AccessRule => ({
    allow: true,
    when,
    via: [{ field: f(contact, key) }],
  });
  const store = (p: AccessPolicy) => storeOf(db, schema, p);
  const textOf = (row: RecordRow) => row.values[f(contact, 'text')] as string;
  const allIds = () => contactTexts.map((t) => ids[t] as string);
  /** The texts of every contact `list` gives, in pages of `limit`. */
  const listed = async (p: AccessPolicy, filter?: AccessRule['when']): Promise<string[]> => {
    const out: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await store(p).list({
        typeId: contact.id,
        ...(filter ? { filter } : {}),
        sort: [{ field: f(contact, 'text'), dir: 'asc' }],
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      out.push(...page.rows.map(textOf));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return out;
  };
  const counted = async (p: AccessPolicy): Promise<unknown> =>
    (
      await store(p).totals({
        typeId: contact.id,
        measures: [{ fn: 'count' }, { fn: 'sum', field: f(contact, 'number') }],
      })
    ).groups.map((g) => g.values);
  const labelled = async (p: AccessPolicy): Promise<string[]> =>
    Object.values(await store(p).labels(contact.id, allIds())).sort();
  const many = async (p: AccessPolicy): Promise<string[]> =>
    (await store(p).getMany(contact.id, allIds())).map(textOf);
  /** Every read of `p` admits exactly the contacts `texts` (sorted by text). */
  const admitsExactly = async (p: AccessPolicy, texts: string[]) => {
    const sorted = [...texts].sort();
    expect(await listed(p)).toEqual(sorted);
    expect(await many(p)).toEqual(contactTexts.filter((t) => texts.includes(t)));
    expect(await labelled(p)).toEqual(sorted);
    const sum = texts.reduce((s, t) => s + Number(t.slice(1)), 0);
    expect(await counted(p)).toEqual([[texts.length, sum]]);
    for (const t of contactTexts) {
      const got = await store(p).get(contact.id, ids[t] as string);
      expect(got === null ? null : textOf(got)).toBe(texts.includes(t) ? t : null);
    }
  };
  /** A rule that does not compile: `list`, `get`, `totals` refuse, `getMany` and `labels` are empty. */
  const refused = async (p: AccessPolicy) => {
    expect(await errorOf(() => store(p).list({ typeId: contact.id }))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await errorOf(() => store(p).get(contact.id, ids.C1 as string))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(
      await errorOf(() => store(p).totals({ typeId: contact.id, measures: [{ fn: 'count' }] })),
    ).toBeInstanceOf(ForbiddenError);
    expect(await store(p).getMany(contact.id, allIds())).toEqual([]);
    expect(await store(p).labels(contact.id, allIds())).toEqual({});
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const sys = storeOf(db, schema, systemPolicy());
    const newAccount = async (text: string, open: boolean) => {
      ids[text] = (
        await sys.create(account.id, { values: byId(account, { text, boolean: open }) })
      ).id;
    };
    await newAccount('A1', true);
    await newAccount('A2', false);
    // A3 is readable by its values but deleted.
    ids.A3 = (
      await insertRawRecord(db, account.id, byId(account, { text: 'A3', boolean: true }), {
        schema,
        deletedAt: new Date().toISOString(),
      })
    ).id;
    const links: Record<(typeof contactTexts)[number], Record<string, unknown>> = {
      C1: { account: ids.A1 },
      C2: { account: ids.A2 },
      C3: { account: ids.A3 },
      C4: { accounts: [ids.A2, ids.A1] },
      C5: { accounts: [ids.A2] },
      C6: {},
      C7: { accounts: [ids.A3] },
      C8: { account: ids.A1 },
      C9: { account: ids.A1 },
      C10: { accounts: [ids.A1] },
      C11: { accounts: [ids.A1, ids.A3] },
    };
    for (const text of contactTexts) {
      const values = byId(contact, { text, number: Number(text.slice(1)), ...links[text] });
      ids[text] = (await sys.create(contact.id, { values })).id;
    }
    // A2 points back at C6: a branch of the account type's own read rule goes through it.
    await sys.update(account.id, ids.A2 as string, {
      expectedVersion: 1,
      values: byId(account, { account: ids.C6 }),
    });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a reference branch admits the contacts of readable accounts on every read', async () => {
    await admitsExactly(policy(through('account')), ['C1', 'C8', 'C9']);
    // With a filter and paging: the filter narrows what the branch admits.
    const filter = {
      v: 1,
      root: {
        op: 'in',
        left: { field: f(contact, 'text') },
        right: [{ value: 'C1' }, { value: 'C2' }, { value: 'C9' }],
      },
    } as AccessRule['when'];
    expect(await listed(policy(through('account')), filter)).toEqual(['C1', 'C9']);
    // History follows the read rule (§3.9).
    const p = policy(through('account'));
    expect((await store(p).history(contact.id, ids.C1 as string)).entries.length).toBe(1);
    expect(await errorOf(() => store(p).history(contact.id, ids.C2 as string))).toBeInstanceOf(
      NotFoundError,
    );
  });

  it('a multiReference branch admits the contacts with at least one readable account', async () => {
    await admitsExactly(policy(through('accounts')), ['C10', 'C11', 'C4']);
    const filter = eq(f(contact, 'number'), 11);
    expect(await listed(policy(through('accounts')), filter)).toEqual(['C11']);
  });

  it('several branches and a plain condition are joined by or', async () => {
    const both: AccessRule = {
      allow: true,
      when: eq(f(contact, 'text'), 'C6'),
      via: [{ field: f(contact, 'account') }, { field: f(contact, 'accounts') }],
    };
    await admitsExactly(policy(both), ['C1', 'C10', 'C11', 'C4', 'C6', 'C8', 'C9']);
  });

  it("a branch's own when must hold on the row too", async () => {
    const read: AccessRule = {
      allow: true,
      when: FALSE,
      via: [{ field: f(contact, 'account'), when: eq(f(contact, 'text'), 'C8') }],
    };
    await admitsExactly(policy(read), ['C8']);
  });

  it("the target's read condition decides: an unconditional target admits every live target", async () => {
    // A2 is now readable; A3 stays out because it is deleted.
    await admitsExactly(policy(through('account'), {}, { allow: true }), ['C1', 'C2', 'C8', 'C9']);
    await admitsExactly(policy(through('accounts'), {}, { allow: true }), [
      'C10',
      'C11',
      'C4',
      'C5',
    ]);
  });

  it('an unreadable target makes the branch false, never an error', async () => {
    await admitsExactly(policy(through('account'), {}, NONE), []);
    await admitsExactly(policy(through('account'), {}, null), []);
    // A target condition that does not compile admits nothing.
    const broken: AccessRule = { allow: true, when: eq('0190a5e0-0000-7000-8000-00000000ffff', 1) };
    await admitsExactly(policy(through('accounts'), {}, broken), []);
    // The plain condition still holds where the branch does not.
    await admitsExactly(policy(through('account', eq(f(contact, 'text'), 'C2')), {}, NONE), ['C2']);
  });

  it("a branch of the target's own read rule is not followed (one step)", async () => {
    // Accounts are readable only through their own branch (A2 points at C6); contacts through
    // `account` or by being C6. Followed two steps, C2 (account A2) would be readable.
    const accountRead: AccessRule = {
      allow: true,
      when: FALSE,
      via: [{ field: f(account, 'account') }],
    };
    const p = policy(through('account', eq(f(contact, 'text'), 'C6')), {}, accountRead);
    await admitsExactly(p, ['C6']);
    // The account type itself, read under the same policy, admits A2 through its one step.
    const accounts = await store(p).list({ typeId: account.id });
    expect(accounts.rows.map((r) => r.id)).toEqual([ids.A2]);
    // A target rule with branches and no `when` admits nothing through the next step either.
    const viaOnly = { allow: true, via: [{ field: f(account, 'account') }] } as AccessRule;
    await admitsExactly(policy(through('account', eq(f(contact, 'text'), 'C6')), {}, viaOnly), [
      'C6',
    ]);
  });

  it('a deleted target is not readable', async () => {
    // C3 points only at the deleted A3, C7 only at it through `accounts`.
    const p = policy(through('account'), {}, { allow: true });
    expect(await store(p).get(contact.id, ids.C3 as string)).toBeNull();
    const q = policy(through('accounts'), {}, { allow: true });
    expect(await store(q).get(contact.id, ids.C7 as string)).toBeNull();
    expect(await store(q).get(contact.id, ids.C11 as string)).not.toBeNull();
  });

  it('a hidden reference field still carries its branch', async () => {
    const p = policy(through('account'), { hidden: [f(contact, 'account')] });
    await admitsExactly(p, ['C1', 'C8', 'C9']);
    const row = await store(p).get(contact.id, ids.C1 as string);
    expect(row?.values).not.toHaveProperty(f(contact, 'account'));
  });

  it('a branch through no link field, an unknown field or an unknown target is false', async () => {
    // `text` is no link field, `ghost` points at a type the schema does not have, and the sample
    // `reference` points at the json sample type, which has no read rule of its own here (on json
    // storage it is the contact type, whose rule has only branches and the false `when`).
    for (const key of ['text', 'ghost', 'reference']) {
      const read: AccessRule = { allow: true, when: FALSE, via: [{ field: f(contact, key) }] };
      await admitsExactly({ types: { [contact.id]: rule({ read }) } }, []);
    }
    const unknown: AccessRule = {
      allow: true,
      when: FALSE,
      via: [{ field: '0190a5e0-0000-7000-8000-00000000fffe' }],
    };
    await admitsExactly(policy(unknown), []);
  });

  it('20 branches apply; 21 branches or a malformed via refuse the rule', async () => {
    const branches = (n: number) =>
      Array.from({ length: n }, () => ({ field: f(contact, 'account') }));
    await admitsExactly(policy({ allow: true, when: FALSE, via: branches(20) }), [
      'C1',
      'C8',
      'C9',
    ]);
    await refused(policy({ allow: true, when: FALSE, via: branches(21) }));
    const malformed: unknown[] = [
      { field: f(contact, 'account') },
      'x',
      null,
      [{}],
      [{ field: 5 }],
      [null],
      [{ field: f(contact, 'account'), when: { op: 'eq' } }],
      [{ field: f(contact, 'account'), when: 'text' }],
    ];
    for (const via of malformed) {
      // A plain condition that would admit rows does not save a malformed `via`.
      await refused(policy({ allow: true, when: eq(f(contact, 'text'), 'C1'), via } as AccessRule));
    }
  });

  it(`a rule binding more than ${ACCESS_PARAMS_MAX} parameters is refused; one at the bound applies`, async () => {
    const text = f(contact, 'text');
    const at = manyParams(text, ACCESS_PARAMS_MAX, ['C1', 'C5']);
    const over = manyParams(text, ACCESS_PARAMS_MAX + 1, ['C1', 'C5']);
    const count = (p: AccessPolicy) => {
      const compiled = compileRule(
        {
          db,
          schema,
          policy: p,
          actor: { userId: USER, staffId: null, requestId: 't' },
          now: () => new Date(),
        },
        contact,
        p.types[contact.id]?.read,
      );
      const params: unknown[] = [];
      compiled?.condition?.(params);
      return compiled === null ? null : params.length;
    };
    const atPolicy = policy({ allow: true, when: at });
    expect(count(atPolicy)).toBe(ACCESS_PARAMS_MAX);
    expect(
      (await store(atPolicy).list({ typeId: contact.id, limit: 200 })).rows.map(textOf).sort(),
    ).toEqual(['C1', 'C5']);
    expect(await many(atPolicy)).toEqual(['C1', 'C5']);
    const overPolicy = policy({ allow: true, when: over });
    expect(count(overPolicy)).toBeNull();
    await refused(overPolicy);
    // The bound counts the whole rule: a branch's own parameters push a rule at the bound over.
    const withBranch = policy({ allow: true, when: at, via: [{ field: f(contact, 'account') }] });
    expect(count(withBranch)).toBeNull();
    await refused(withBranch);
    // Since the merge of main (T02B), a json type is read from `tenant.records_v2` (32 hash parts):
    // a read with 20,000 parameters took about 3.5 s there, against 0.25 s on a typed table, until
    // `in` compiled to one array test per node (via-bound-plan.test.ts, docs/DECISIONS.md).
  }, 30_000);
});
