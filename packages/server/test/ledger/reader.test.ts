// Who is a full ledger reader (step T18LS12a, docs/design/part-18.md D9): policies made by the real
// compiler of `@erp/permissions` from roles, and by hand where the compiler never makes the shape.
// The last test asks a record store, not the rule: whoever the rule lets through must be shown
// every line and every account with each needed field.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  buildAccessPolicy,
  buildServicePolicy,
  expandTagRules,
  intersectPolicies,
  OWN_RECORDS,
  type PolicyUser,
  type RoleDef,
  readOnlyPolicy,
  type TypeRule,
} from '@erp/permissions';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type ExprNode,
  type FieldDef,
  ForbiddenError,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requireLedgerTypes } from '../../src/ledger/context.ts';
import { ACCOUNT_SUM_FIELDS, fullLedgerReader, LINE_SUM_FIELDS } from '../../src/ledger/reader.ts';
import { ledgerSchema } from './support.ts';

const USER = newId();
const OTHER = newId();
const UNIT = newId();
const OTHER_UNIT = newId();
const GROUP = newId();
const OTHER_GROUP = newId();

// The ledger's types with what a tenant may add: a unit field and a group field on both types,
// the tag `financial` on the amounts and `personal` on fields the sums do not use.
const schema: SchemaView = ledgerSchema();
const typeOf = (key: string) => {
  const type = schema.types.find((t) => t.key === key);
  if (!type) throw new Error(`no type ${key}`);
  return type;
};
const lineType = typeOf('ledger_line');
const accountType = typeOf('ledger_account');
const SHAPES: Record<string, Partial<FieldDef>> = {
  account: { type: 'reference', targetTypeId: accountType.id },
  debit: { type: 'money', tags: ['financial'] },
  credit: { type: 'money', tags: ['financial'] },
  balance: { type: 'money', tags: ['financial'] },
  entry_date: { type: 'date' },
  posted: { type: 'boolean' },
  description: { tags: ['personal'] },
  note: { tags: ['personal'] },
};
for (const type of [lineType, accountType]) {
  type.fields = [
    ...type.fields.map((f) => ({ ...f, ...SHAPES[f.key] })),
    { id: newId(), key: 'unit', type: 'orgUnit' },
    { id: newId(), key: 'team', type: 'orgUnit' },
  ];
}
const types = requireLedgerTypes(schema);
const LINE = lineType.id;
const ACCOUNT = accountType.id;
const idOf = (typeId: string, key: string): string => {
  const field = schema.types.find((t) => t.id === typeId)?.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const NEEDED: [typeId: string, keys: readonly string[]][] = [
  [LINE, LINE_SUM_FIELDS],
  [ACCOUNT, ACCOUNT_SUM_FIELDS],
];
const neededFields = NEEDED.flatMap(([typeId, keys]) =>
  keys.map((key) => [typeId === LINE ? 'line' : 'account', key, typeId] as const),
);
const BOTH = [
  ['line', LINE],
  ['account', ACCOUNT],
] as const;

const ALLOW: AccessRule = { allow: true };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const ALWAYS = when({ op: 'and', args: [] });
const inVar = (typeId: string, key: string, name: 'user.orgUnits' | 'user.groups'): AccessRule =>
  when({
    op: 'in',
    left: { field: idOf(typeId, key) },
    right: [{ var: name }],
  } as unknown as ExprNode);

const me: PolicyUser = { id: USER, orgUnits: [UNIT], groups: [GROUP] };
const role = (rules: Record<string, TypeRule>, more: Partial<RoleDef> = {}): RoleDef => ({
  id: newId(),
  grants: {},
  rules,
  ...more,
});
/** A role that reads both types, with `over` on one of them. */
const reading = (typeId?: string, over: TypeRule = {}, more: Partial<RoleDef> = {}): RoleDef =>
  role(
    {
      [LINE]: { read: ALLOW, ...(typeId === LINE ? over : {}) },
      [ACCOUNT]: { read: ALLOW, ...(typeId === ACCOUNT ? over : {}) },
    },
    more,
  );
/** The policy of a request: tag rules expanded, compiled, made effective (`context.ts`). */
const compile = (roles: RoleDef[], user: PolicyUser = me): AccessPolicy =>
  effectivePolicy(buildAccessPolicy(expandTagRules(roles, schema), user), schema);
const full = (policy: unknown): boolean => fullLedgerReader(policy as AccessPolicy, types);

const OPEN: TypePolicy = {
  read: ALLOW,
  create: { allow: false },
  update: { allow: false },
  delete: { allow: false },
  hidden: [],
  readonly: [],
};
/** A policy by hand: both types open, with `over` on one of them. */
const byHand = (typeId: string, over: object): AccessPolicy => ({
  types: { [LINE]: OPEN, [ACCOUNT]: OPEN, [typeId]: { ...OPEN, ...over } as TypePolicy },
});

describe('policies of the compiler', () => {
  it('says yes to an open role, whatever its writes, named actions and read-only fields', () => {
    expect(full(compile([reading()]))).toBe(true);
    const rich: TypeRule = {
      create: when(OWN_RECORDS.root),
      update: { allow: false },
      actions: { export: { allow: false }, post: when(OWN_RECORDS.root) },
      fields: { [idOf(LINE, 'debit')]: 'readonly' },
    };
    const policy = compile([reading(LINE, rich)]);
    expect(policy.types[LINE]?.actions).toBeDefined();
    expect(policy.types[LINE]?.readonly).toContain(idOf(LINE, 'debit'));
    expect(full(policy)).toBe(true);
  });

  it('needs a rule for both types, and no other', () => {
    for (const [, typeId] of BOTH) {
      expect(full(compile([role({ [typeId]: { read: ALLOW } })]))).toBe(false);
      expect(full(compile([reading(typeId, { read: { allow: false } })]))).toBe(false);
      expect(full(compile([reading(typeId, { read: undefined })]))).toBe(false);
    }
  });

  describe.each(BOTH)('a restriction on the %s type', (_name, typeId) => {
    it.each([
      ['own records', when(OWN_RECORDS.root)],
      ['a condition that is always true', ALWAYS],
      ['a unit rule', inVar(typeId, 'unit', 'user.orgUnits')],
      ['a group rule', inVar(typeId, 'team', 'user.groups')],
      ['a link rule', { allow: true, via: [{ field: idOf(typeId, 'unit') }] }],
    ])('%s: no', (_what, read) => {
      const policy = compile([reading(typeId, { read })]);
      // The compiler kept it as a condition: the answer is not that of a refused rule.
      expect(policy.types[typeId]?.read).toMatchObject({ allow: true, when: { v: 1 } });
      expect(full(policy)).toBe(false);
    });

    it('two roles that join to open: yes; two conditions: no', () => {
      const own = reading(typeId, { read: when(OWN_RECORDS.root) });
      const unit = reading(typeId, { read: inVar(typeId, 'unit', 'user.orgUnits') });
      expect(full(compile([own, reading()]))).toBe(true);
      expect(full(compile([own, unit]))).toBe(false);
    });

    it('a preview as a role with a condition: no', () => {
      const viewed = compile([reading(typeId, { read: when(OWN_RECORDS.root) })]);
      expect(full(readOnlyPolicy(intersectPolicies(compile([reading()]), viewed)))).toBe(false);
    });
  });

  it('a tag rule: no when it hides an amount, yes when it hides an unrelated field', () => {
    const financial = compile([reading(undefined, {}, { tagRules: { financial: 'hidden' } })]);
    expect(financial.types[LINE]?.hidden).toContain(idOf(LINE, 'balance'));
    expect(full(financial)).toBe(false);
    expect(full(compile([reading(LINE, { tags: { financial: 'hidden' } })]))).toBe(false);
    const personal = compile([reading(undefined, {}, { tagRules: { personal: 'hidden' } })]);
    expect(personal.types[LINE]?.hidden).toEqual([idOf(LINE, 'description')]);
    expect(personal.types[ACCOUNT]?.hidden).toEqual([idOf(ACCOUNT, 'note')]);
    expect(full(personal)).toBe(true);
    // An unexpanded tag rule gives no rule at all.
    const unexpanded = [reading(undefined, {}, { tagRules: { personal: 'hidden' } })];
    expect(full(buildAccessPolicy(unexpanded, me))).toBe(false);
  });

  it('names the fields of design D9', () => {
    expect(neededFields.map(([type, key]) => `${type}.${key}`)).toEqual([
      'line.account',
      'line.legal_entity',
      'line.entry_date',
      'line.posted',
      'line.debit',
      'line.credit',
      'line.balance',
      'account.number',
      'account.name',
      'account.kind',
      'account.report_line',
      'account.pack',
    ]);
  });

  it.each(neededFields)('a hidden field of the %s, %s: no', (_type, key, typeId) => {
    const hides = reading(typeId, { fields: { [idOf(typeId, key)]: 'hidden' } });
    expect(full(compile([hides]))).toBe(false);
    // Hidden from both roles it stays hidden; a role that shows it opens it.
    expect(full(compile([hides, { ...hides, id: newId() }]))).toBe(false);
    expect(full(compile([hides, reading()]))).toBe(true);
    expect(full(intersectPolicies(compile([hides]), compile([reading()])))).toBe(false);
  });

  it('the system, nobody, no role, a preview and a run without a user', () => {
    expect(full(systemPolicy())).toBe(true);
    expect(full(effectivePolicy(systemPolicy(), schema))).toBe(true);
    expect(full({ types: {} })).toBe(false);
    expect(full(compile([]))).toBe(false);
    expect(full(compile([reading()], { id: null }))).toBe(false);
    expect(full(readOnlyPolicy(compile([reading()])))).toBe(true);
    expect(
      full(readOnlyPolicy(intersectPolicies(compile([reading()]), compile([reading()])))),
    ).toBe(true);
    expect(full(buildServicePolicy([reading()]))).toBe(true);
  });
});

describe('`all` beside the entries, as the store resolves them', () => {
  const open = compile([reading()]);
  const closed: TypePolicy = { ...OPEN, read: { allow: false } };

  it('`all` covers a type without an entry, and an entry wins over `all`', () => {
    expect(full({ types: {}, all: OPEN })).toBe(true);
    expect(full({ types: {}, all: closed })).toBe(false);
    expect(full({ ...open, all: closed })).toBe(true);
    for (const [, typeId] of BOTH) {
      expect(full({ types: { [typeId]: closed }, all: OPEN })).toBe(false);
      expect(full({ types: { [typeId]: OPEN }, all: closed })).toBe(false);
      expect(full({ types: { [typeId]: OPEN }, all: OPEN })).toBe(true);
    }
  });

  it.each(neededFields)('`all` that hides the field of the %s, %s: no', (_type, key, typeId) => {
    expect(full({ types: {}, all: { ...OPEN, hidden: [idOf(typeId, key)] } })).toBe(false);
  });
});

describe('closed for what it does not know', () => {
  it.each(BOTH)('a member of the %s rules it does not know: no', (_name, typeId) => {
    expect(full(byHand(typeId, {}))).toBe(true);
    for (const read of [
      { allow: true, via: [] },
      { allow: true, when: undefined },
      { allow: true, until: '2026-01-01' },
      { allow: true, until: undefined },
      { allow: true, [Symbol('until')]: 1 },
      Object.assign(Object.create({ when: ALWAYS.when }), { allow: true }),
      { allow: 1 },
      { allow: 'true' },
      {},
      null,
      undefined,
      true,
      [],
    ]) {
      expect(full(byHand(typeId, { read }))).toBe(false);
    }
    expect(full(byHand(typeId, { masked: [] }))).toBe(false);
    for (const hidden of [undefined, null, 'debit', {}, [null], [7]]) {
      expect(full(byHand(typeId, { hidden }))).toBe(false);
    }
  });

  it('a policy of another shape: no', () => {
    const open = compile([reading()]);
    expect(full({ ...open, except: {} })).toBe(false);
    for (const policy of [null, undefined, true, [], {}, { types: null }, { types: 'x' }]) {
      expect(full(policy)).toBe(false);
    }
  });

  it.each(neededFields)('a computed or numbered field of the %s, %s: no', (type, key, typeId) => {
    for (const more of [
      { computed: { formula: '1' } },
      { autoNumber: { pattern: '{seq:6}', perFieldId: newId() } },
    ]) {
      const changed = structuredClone(types);
      const field = changed[type].type.fields.find((f) => f.id === idOf(typeId, key));
      Object.assign(field as FieldDef, more);
      expect(fullLedgerReader(compile([reading()]), changed)).toBe(false);
    }
  });

  it('a needed field that the type does not have: no', () => {
    const changed = structuredClone(types);
    changed.line.type.fields = changed.line.type.fields.filter((f) => f.key !== 'credit');
    expect(fullLedgerReader(compile([reading()]), changed)).toBe(false);
  });

  it('changes nothing of the policy', () => {
    const policy = compile([reading()]);
    const before = structuredClone(policy);
    full(policy);
    expect(policy).toEqual(before);
  });
});

// ---------- against a store ----------

/** The two types on `json` storage: the rule reads the policy, so the ids are what counts. */
const stored: SchemaView = {
  types: [lineType, accountType].map(({ table: _table, ...type }) => ({
    ...type,
    storage: 'json',
  })),
};

/** A generator with a fixed start (LCG of Numerical Recipes), so every run has the same policies. */
function numbers(start: number) {
  let state = start;
  const next = (): number => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
  return {
    chance: (p: number): boolean => next() < p,
    pick: <X>(xs: readonly X[]): X => xs[Math.floor(next() * xs.length)] as X,
  };
}

describe('against a store with the same policy', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  const ids: Record<string, string[]> = { [LINE]: [], [ACCOUNT]: [] };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const add = async (typeId: string, i: number, values: Record<string, Values[string]>) => {
      const byId = Object.entries({
        ...values,
        unit: i % 2 === 0 ? UNIT : OTHER_UNIT,
        team: i % 3 === 0 ? OTHER_GROUP : GROUP,
      }).map(([key, value]) => [idOf(typeId, key), value]);
      const { id } = await insertRawRecord(db, typeId, Object.fromEntries(byId), {
        schema: stored,
        ownerId: i % 4 === 0 ? OTHER : USER,
      });
      ids[typeId]?.push(id);
      return id;
    };
    const accounts: string[] = [];
    for (let i = 0; i < 6; i++) {
      accounts.push(
        await add(ACCOUNT, i, {
          number: `${1000 + i}`,
          name: `Account ${i}`,
          kind: 'asset',
          report_line: 'bs.cash',
          pack: 'xa',
          note: 'a note',
        }),
      );
    }
    for (let i = 0; i < 24; i++) {
      const money = (amount: number) => ({ amount, currency: 'EUR' });
      await add(LINE, i, {
        account: accounts[i % accounts.length] as string,
        legal_entity: 'e1',
        entry_date: `2026-0${(i % 9) + 1}-15`,
        posted: true,
        debit: money(i % 2 === 0 ? 100 : 0),
        credit: money(i % 2 === 0 ? 0 : 100),
        balance: money(i % 2 === 0 ? 100 : -100),
        description: 'a line',
      });
    }
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** What a store under `policy` keeps from the caller; empty: every row with every needed field. */
  async function keptBack(policy: AccessPolicy): Promise<string[]> {
    const actor = { userId: USER, staffId: null, requestId: 'test.ledger.reader' };
    const store = createRecordStore({ db, schema: stored, policy, actor });
    const out: string[] = [];
    for (const [typeId, keys] of NEEDED) {
      let rows: Awaited<ReturnType<typeof store.list>>['rows'] = [];
      try {
        rows = (await store.list({ typeId, limit: 100 })).rows;
      } catch (error) {
        if (!(error instanceof ForbiddenError)) throw error;
      }
      const seen = new Map(rows.map((r) => [r.id, r.values]));
      for (const id of ids[typeId] ?? []) {
        const values = seen.get(id);
        if (!values) out.push(`${typeId} ${id}`);
        else {
          for (const key of keys) {
            if (!Object.hasOwn(values, idOf(typeId, key))) out.push(`${typeId} ${id} ${key}`);
          }
        }
      }
    }
    return out;
  }

  it('lists every line and account with every needed field for each of 300 policies it lets through', async () => {
    const { chance, pick } = numbers(18);
    const readRule = (typeId: string): AccessRule => {
      if (chance(0.7)) return ALLOW;
      return pick<AccessRule>([
        { allow: false },
        ALWAYS,
        when(OWN_RECORDS.root),
        when({ op: 'not', arg: OWN_RECORDS.root }),
        inVar(typeId, 'unit', 'user.orgUnits'),
        inVar(typeId, 'team', 'user.groups'),
        { allow: true, via: [{ field: idOf(LINE, 'account') }] },
        // Refused by the compiler: such a rule never allows.
        { allow: true, when: { v: 1, root: { op: 'nothing' } } as never },
      ]);
    };
    const typeRule = (typeId: string): TypeRule => {
      const rule: TypeRule = { read: readRule(typeId) };
      if (chance(0.3)) {
        const { fields } = typeOf(typeId === LINE ? 'ledger_line' : 'ledger_account');
        rule.fields = Object.fromEntries(
          [1, 2].map(() => [pick(fields).id, pick(['hidden', 'readonly'] as const)]),
        );
      }
      if (chance(0.1)) rule.tags = { [pick(['financial', 'personal'])]: 'hidden' };
      if (chance(0.3)) rule.actions = { export: readRule(typeId), post: ALLOW };
      if (chance(0.3)) rule.update = readRule(typeId);
      return rule;
    };
    const someRole = (): RoleDef => {
      const rules: Record<string, TypeRule> = {};
      if (chance(0.95)) rules[LINE] = typeRule(LINE);
      if (chance(0.95)) rules[ACCOUNT] = typeRule(ACCOUNT);
      const tag = pick(['financial', 'personal'] as const);
      return role(rules, chance(0.15) ? { tagRules: { [tag]: 'hidden' } } : {});
    };
    const compiled = (): AccessPolicy => {
      const roles = pick([[0], [0, 1], [0, 1, 2]]).map(someRole);
      if (chance(0.1)) return buildServicePolicy(expandTagRules(roles, schema));
      return compile(roles, pick([me, { id: USER }, { ...me, orgUnits: [UNIT, OTHER_UNIT] }]));
    };
    const somePolicy = (): AccessPolicy => {
      const policy = compiled();
      const entry = policy.types[pick([LINE, ACCOUNT])];
      switch (pick(['as it is', 'as it is', 'read only', 'preview', 'all', 'system'])) {
        case 'read only':
          return readOnlyPolicy(policy);
        case 'preview':
          return readOnlyPolicy(intersectPolicies(policy, compiled()));
        case 'all':
          return entry ? { types: chance(0.5) ? policy.types : {}, all: entry } : policy;
        case 'system':
          return { ...policy, ...systemPolicy(), types: chance(0.5) ? policy.types : {} };
        default:
          return policy;
      }
    };

    let yes = 0;
    let restricted = 0;
    for (let i = 0; i < 300; i++) {
      const policy = somePolicy();
      const kept = await keptBack(policy);
      if (kept.length > 0) restricted += 1;
      if (!full(policy)) continue;
      yes += 1;
      expect(kept, `policy ${i}: ${JSON.stringify(policy)}`).toEqual([]);
    }
    // Both kinds came by often enough for the comparison to mean something.
    expect(yes).toBeGreaterThanOrEqual(60);
    expect(restricted).toBeGreaterThanOrEqual(60);
  }, 120_000);
});
