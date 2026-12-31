// `effectivePolicy` (docs/design/part-07.md 2.25; docs/contracts/permissions.md §3.10;
// autobuild/archive/T07D Q7.57, Q7.75): each way a computed field inherits a hidden input (directly,
// two computed fields deep, through a `via` path to a hidden field or to a type the policy may not
// read, a rollup over a hidden measure, a `job` field over an unreadable source type, a computed
// field over a computed field over a relation), a visible input hides nothing, row conditions are
// not inherited, a formula that does not plan, every computed field read-only, idempotence, the
// input unchanged; and through `createRecordStore` on both storage settings: a hidden computed
// field is absent from `get` and `list` rows, a filter or a sort on it is `unknown_field`, and a
// value sent for a computed field is dropped, also under `systemPolicy()`.
// T07D close: a field whose number pattern is dated by, or counted per, a hidden field is hidden.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import * as dbTesting from '@erp/db/testing';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  AccessPolicy,
  AccessRule,
  FieldDef,
  RecordTypeDef,
  SchemaView,
  TypePolicy,
} from '../../src/contract.ts';
import { effectivePolicy as fromClassify } from '../../src/formula/classify.ts';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import { createRecordStore, type RecordStore } from '../../src/index.ts';
import { changedFormulas, effectivePolicy, formulaReadsHidden } from '../../src/model/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The calls of `plansOf` (the real one, counted): number patterns alone are no formula work. */
const planCalls = vi.hoisted(() => ({ n: 0 }));
vi.mock('../../src/formula/plans.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/formula/plans.ts')>();
  return {
    ...real,
    plansOf: (schema: SchemaView) => {
      planCalls.n += 1;
      return real.plansOf(schema);
    },
  };
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const f = (n: number, key: string, type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id: id(n), key, type, ...more }) as FieldDef;
const computed = (n: number, key: string, type: string, formula: string, stored?: boolean) =>
  f(n, key, type, { computed: stored === undefined ? { formula } : { formula, stored } });

const COUNTRY = id(1);
const COMPANY = id(2);
const INVOICE = id(3);
const LINE = id(4);
const T = INVOICE;

const F = {
  code: id(10),
  name: id(20),
  land: id(21),
  note: id(22),
  companyShout: id(23),
  customer: id(30),
  quantity: id(31),
  title: id(32),
  secret: id(33),
  invoice: id(40),
  amount: id(41),
  cost: id(42),
};
/** The computed fields of the invoice. */
const C = {
  direct: id(50),
  one: id(51),
  two: id(52),
  via: id(53),
  land: id(54),
  rollup: id(55),
  job: id(56),
  visible: id(57),
  overVia: id(58),
  cross: id(59),
};

const SCHEMA: SchemaView = {
  types: [
    { id: COUNTRY, key: 'country', storage: 'json', fields: [f(10, 'code', 'text')] },
    {
      id: COMPANY,
      key: 'company',
      storage: 'json',
      fields: [
        f(20, 'name', 'text'),
        f(21, 'land', 'reference', { targetTypeId: COUNTRY, indexed: true }),
        f(22, 'note', 'text'),
        computed(23, 'company_shout', 'text', 'note & "!"'),
      ],
    },
    {
      id: INVOICE,
      key: 'invoice',
      storage: 'json',
      fields: [
        f(30, 'customer', 'reference', { targetTypeId: COMPANY, indexed: true }),
        f(31, 'quantity', 'number'),
        f(32, 'title', 'text'),
        f(33, 'secret', 'text'),
        computed(50, 'c_direct', 'text', 'secret & "!"'),
        computed(51, 'c_one', 'text', 'c_direct & title'),
        computed(52, 'c_two', 'text', 'c_one & ""'),
        computed(53, 'c_via', 'text', 'customer.note'),
        computed(54, 'c_land', 'text', 'customer.land.code'),
        computed(55, 'c_rollup', 'money', 'SUM(invoice_line.cost)'),
        computed(56, 'c_job', 'money', 'SUM(invoice_line.amount)', true),
        computed(57, 'c_visible', 'number', 'quantity * 2'),
        computed(58, 'c_over_via', 'text', 'c_via & title'),
        computed(59, 'c_cross', 'text', 'customer.company_shout'),
      ],
    },
    {
      id: LINE,
      key: 'invoice_line',
      storage: 'json',
      fields: [
        f(40, 'invoice', 'reference', { targetTypeId: INVOICE, indexed: true }),
        f(41, 'amount', 'money'),
        f(42, 'cost', 'money'),
      ],
    },
  ],
};
const INVOICE_COMPUTED = Object.values(C);

const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
  ...over,
});
/** Every type readable and nothing hidden, but for `over` per type. */
const policyOf = (over: Record<string, Partial<TypePolicy>> = {}): AccessPolicy => ({
  types: Object.fromEntries(
    [COUNTRY, COMPANY, INVOICE, LINE].map((typeId) => [typeId, rule(over[typeId] ?? {})]),
  ),
});
/** The computed fields of the invoice `effectivePolicy` adds to `hidden`. */
const addedOnInvoice = (policy: AccessPolicy, schema: SchemaView = SCHEMA): string[] => {
  const before = new Set(policy.types[T]?.hidden ?? []);
  const after = effectivePolicy(policy, schema).types[T]?.hidden ?? [];
  return after.filter((x) => !before.has(x)).sort();
};
const sorted = (...ids: string[]) => [...ids].sort();

describe('effectivePolicy: hidden is inherited (§3.10)', () => {
  it('is the function of classify.ts, exported from @erp/records/model', () => {
    expect(effectivePolicy).toBe(fromClassify);
  });

  it('a visible input hides nothing', () => {
    expect(addedOnInvoice(policyOf())).toEqual([]);
    // Hiding a field no formula reads hides no computed field; hiding an input hides only its readers.
    expect(addedOnInvoice(policyOf({ [COMPANY]: { hidden: [F.name] } }))).toEqual([]);
    expect(addedOnInvoice(policyOf({ [INVOICE]: { hidden: [F.quantity] } }))).toEqual([C.visible]);
  });

  it('directly, and two computed fields deep', () => {
    expect(addedOnInvoice(policyOf({ [INVOICE]: { hidden: [F.secret] } }))).toEqual(
      sorted(C.direct, C.one, C.two),
    );
  });

  it('through a `via` path to a hidden target field, and over it a computed field', () => {
    expect(addedOnInvoice(policyOf({ [COMPANY]: { hidden: [F.note] } }))).toEqual(
      sorted(C.via, C.overVia, C.cross),
    );
    // The company's own computed field is hidden on its own entry.
    const out = effectivePolicy(policyOf({ [COMPANY]: { hidden: [F.note] } }), SCHEMA);
    expect(out.types[COMPANY]?.hidden).toEqual([F.note, F.companyShout]);
  });

  it('through a hidden reference field walked by a path', () => {
    expect(addedOnInvoice(policyOf({ [INVOICE]: { hidden: [F.customer] } }))).toEqual(
      sorted(C.via, C.land, C.overVia, C.cross),
    );
  });

  it('through a `via` path to a type the policy may not read', () => {
    expect(addedOnInvoice(policyOf({ [COUNTRY]: { read: DENY } }))).toEqual([C.land]);
    // A type without an entry is not readable either.
    const policy = policyOf();
    delete policy.types[COUNTRY];
    expect(addedOnInvoice(policy)).toEqual([C.land]);
  });

  it('a rollup over a hidden measure', () => {
    expect(addedOnInvoice(policyOf({ [LINE]: { hidden: [F.cost] } }))).toEqual([C.rollup]);
  });

  it('a `job` field whose source type the policy may not read; row conditions are not inherited', () => {
    expect(addedOnInvoice(policyOf({ [LINE]: { read: DENY } }))).toEqual(sorted(C.rollup, C.job));
    const onlySome: AccessRule = {
      allow: true,
      when: { v: 1, root: { op: 'empty', arg: { field: F.cost } } },
    };
    expect(addedOnInvoice(policyOf({ [LINE]: { read: onlySome } }))).toEqual([]);
    // The reference a rollup walks back is read too.
    expect(addedOnInvoice(policyOf({ [LINE]: { hidden: [F.invoice] } }))).toEqual(
      sorted(C.rollup, C.job),
    );
  });

  it('reads hidden-ness of a target from `all` when the target type has no entry', () => {
    const policy: AccessPolicy = {
      types: { [INVOICE]: rule() },
      all: rule({ hidden: [F.note] }),
    };
    expect(addedOnInvoice(policy)).toEqual(sorted(C.via, C.overVia, C.cross));
    // `all` gains the computed fields of the types it answers for.
    expect(effectivePolicy(policy, SCHEMA).all?.hidden).toEqual([F.note, F.companyShout]);
  });

  it('`all` alone: the computed fields of every type join its lists', () => {
    const out = effectivePolicy({ types: {}, all: rule({ hidden: [F.secret] }) }, SCHEMA);
    expect([...(out.all?.hidden ?? [])].sort()).toEqual(sorted(F.secret, C.direct, C.one, C.two));
    expect([...(out.all?.readonly ?? [])].sort()).toEqual(
      sorted(F.companyShout, ...INVOICE_COMPUTED),
    );
  });

  it('every computed field is read-only; other read-only fields stay', () => {
    const out = effectivePolicy(policyOf({ [INVOICE]: { readonly: [F.title] } }), SCHEMA);
    expect(out.types[INVOICE]?.readonly).toEqual([F.title, ...INVOICE_COMPUTED]);
    expect(out.types[COMPANY]?.readonly).toEqual([F.companyShout]);
    expect(out.types[LINE]?.readonly).toEqual([]);
    expect(out.types[INVOICE]?.hidden).toEqual([]);
  });

  it('systemPolicy() keeps allowing every read and gains only the read-only computed fields', () => {
    const system = systemPolicy();
    const out = effectivePolicy(system, SCHEMA);
    expect(out.types).toEqual({});
    expect(out.all).toEqual({
      ...system.all,
      hidden: [],
      readonly: [F.companyShout, ...INVOICE_COMPUTED],
    });
  });

  it('applying it twice gives the same result; the input is not changed; the result is new', () => {
    const policies = [
      policyOf({ [INVOICE]: { hidden: [F.secret], readonly: [F.title] } }),
      policyOf({ [COMPANY]: { hidden: [F.note] }, [LINE]: { read: DENY } }),
      { types: {}, all: rule({ hidden: [F.cost] }) },
      systemPolicy(),
    ];
    for (const policy of policies) {
      const copy = structuredClone(policy);
      const once = effectivePolicy(policy, SCHEMA);
      expect(policy).toEqual(copy);
      expect(once).not.toBe(policy);
      expect(effectivePolicy(once, SCHEMA)).toEqual(once);
    }
  });

  it('never widens: read, create, update, delete and every built entry stay as they were', () => {
    const policy = policyOf({ [INVOICE]: { hidden: [F.secret], update: DENY } });
    const out = effectivePolicy(policy, SCHEMA);
    for (const [typeId, entry] of Object.entries(policy.types)) {
      const got = out.types[typeId] as TypePolicy;
      for (const action of ['read', 'create', 'update', 'delete'] as const) {
        expect(got[action]).toEqual(entry[action]);
      }
      for (const x of entry.hidden) expect(got.hidden).toContain(x);
      for (const x of entry.readonly) expect(got.readonly).toContain(x);
    }
  });

  it('a schema without computed fields leaves every list as it is', () => {
    const plain: SchemaView = {
      types: SCHEMA.types.map((t) => ({ ...t, fields: t.fields.filter((x) => !x.computed) })),
    };
    const policy = policyOf({ [INVOICE]: { hidden: [F.secret] } });
    const out = effectivePolicy(policy, plain);
    expect(out).toEqual(policy);
    expect(out).not.toBe(policy);
  });

  it('T07D close: a number pattern dated by or counted per a hidden field hides its number field', () => {
    const issued = id(70);
    const kind = id(71);
    const byIssued = id(72);
    const byKind = id(73);
    const plain = id(74);
    const overNumber = id(75);
    const numbered = (withComputed: boolean): SchemaView => ({
      types: SCHEMA.types.map((t) =>
        t.id !== INVOICE
          ? { ...t, fields: t.fields.filter((x) => !x.computed) }
          : {
              ...t,
              fields: [
                ...t.fields.filter((x) => !x.computed),
                f(70, 'issued', 'date'),
                f(71, 'kind', 'choice', { options: [{ id: 'a' }, { id: 'b' }] }),
                f(72, 'by_issued', 'text', {
                  autoNumber: { pattern: 'I-{YYYY}-{seq}', dateFieldId: issued },
                }),
                f(73, 'by_kind', 'text', { autoNumber: { pattern: 'K-{seq}', perFieldId: kind } }),
                f(74, 'plain', 'text', { autoNumber: { pattern: 'P-{YYYY}-{seq}' } }),
                ...(withComputed ? [computed(75, 'c_num', 'number', 'LEN(by_issued)')] : []),
              ],
            },
      ),
    });
    // Without a computed field in the schema too.
    const schema = numbered(false);
    expect(addedOnInvoice(policyOf(), schema)).toEqual([]);
    expect(addedOnInvoice(policyOf({ [INVOICE]: { hidden: [issued] } }), schema)).toEqual([
      byIssued,
    ]);
    expect(addedOnInvoice(policyOf({ [INVOICE]: { hidden: [kind] } }), schema)).toEqual([byKind]);
    expect(addedOnInvoice(policyOf({ [INVOICE]: { read: DENY } }), schema)).toEqual(
      sorted(byIssued, byKind),
    );
    // A computed field over such a number is hidden in turn; the number is not read-only.
    const withComputed = numbered(true);
    const out = effectivePolicy(policyOf({ [INVOICE]: { hidden: [issued] } }), withComputed);
    expect(out.types[INVOICE]?.hidden).toEqual([issued, byIssued, overNumber]);
    expect(out.types[INVOICE]?.readonly).toEqual([overNumber]);
    expect(out.types[INVOICE]?.hidden).not.toContain(plain);
    // `systemPolicy()` hides nothing.
    expect(effectivePolicy(systemPolicy(), withComputed).all?.hidden).toEqual([]);
  });

  it("T07D close: number patterns alone are no formula work, and only a field of the number's own type counts", () => {
    const issued = id(80);
    const lineDate = id(81);
    const byIssued = id(82);
    const byLine = id(83);
    const schema: SchemaView = {
      types: SCHEMA.types.map((t) => {
        const plain = t.fields.filter((x) => !x.computed);
        if (t.id === LINE) return { ...t, fields: [...plain, f(81, 'line_date', 'date')] };
        if (t.id !== INVOICE) return { ...t, fields: plain };
        return {
          ...t,
          fields: [
            ...plain,
            f(80, 'issued', 'date'),
            f(82, 'by_issued', 'text', {
              autoNumber: { pattern: 'I-{YYYY}-{seq}', dateFieldId: issued },
            }),
            // Names a field of another type: the store dates it by creation (`patternDay` reads
            // the record's own values), so that field's value never reaches this number.
            f(83, 'by_line', 'text', {
              autoNumber: { pattern: 'L-{YYYY}-{seq}', dateFieldId: lineDate },
            }),
          ],
        };
      }),
    };
    const hidesBoth = policyOf({ [INVOICE]: { hidden: [issued] }, [LINE]: { hidden: [lineDate] } });
    const before = planCalls.n;
    expect(addedOnInvoice(hidesBoth, schema)).toEqual([byIssued]);
    expect(effectivePolicy(hidesBoth, schema).types[INVOICE]?.hidden).not.toContain(byLine);
    expect(addedOnInvoice(policyOf({ [LINE]: { read: DENY } }), schema)).toEqual([]);
    // `resolveConfig` builds this for such a stack and asks it nothing: no plan is made.
    const ask = formulaReadsHidden(effectivePolicy(hidesBoth, schema), schema);
    expect(planCalls.n - before, 'plansOf calls').toBe(0);
    // The counter sees formula work: the first question plans.
    expect(ask(INVOICE, 'default', issued)).toBe(true);
    expect(planCalls.n - before).toBeGreaterThan(0);

    // A number dated by a computed date over the hidden date is hidden in the fixpoint, also when
    // it comes before that computed field in the list.
    const byComputed = id(84);
    const dueC = id(85);
    const withComputedDate: SchemaView = {
      types: schema.types.map((t) =>
        t.id !== INVOICE
          ? t
          : {
              ...t,
              fields: [
                f(84, 'by_due_c', 'text', {
                  autoNumber: { pattern: 'C-{YYYY}-{MM}-{seq}', dateFieldId: dueC },
                }),
                ...t.fields,
                computed(85, 'due_c', 'date', 'issued'),
              ],
            },
      ),
    };
    expect(plansOf(withComputedDate).types.get(INVOICE)?.computed.get(dueC)).toBeDefined();
    expect(addedOnInvoice(hidesBoth, withComputedDate)).toEqual(sorted(byIssued, byComputed, dueC));
    expect(addedOnInvoice(policyOf(), withComputedDate)).toEqual([]);
  });

  it('a formula that does not plan hides its field from every policy that hides something', () => {
    const broken = id(60);
    const schema: SchemaView = {
      types: SCHEMA.types.map((t) =>
        t.id === INVOICE
          ? { ...t, fields: [...t.fields, computed(60, 'c_broken', 'number', 'quantity +')] }
          : t,
      ),
    };
    expect(addedOnInvoice(policyOf(), schema)).toEqual([]);
    expect(addedOnInvoice(policyOf({ [LINE]: { hidden: [F.amount] } }), schema)).toEqual(
      sorted(C.job, broken),
    );
    expect(addedOnInvoice(policyOf({ [COUNTRY]: { read: DENY } }), schema)).toEqual(
      sorted(C.land, broken),
    );
    expect(effectivePolicy(policyOf(), schema).types[INVOICE]?.readonly).toContain(broken);
    // systemPolicy() hides nothing, so it does not hide that field either.
    expect(effectivePolicy(systemPolicy(), schema).all?.hidden).toEqual([]);
  });

  it('a system field (own or through a path) is no hidden input; its type still counts', () => {
    const own = id(61);
    const viaPath = id(62);
    const schema: SchemaView = {
      types: SCHEMA.types.map((t) =>
        t.id === INVOICE
          ? {
              ...t,
              fields: [
                ...t.fields,
                computed(61, 'c_created', 'dateTime', 'created_at'),
                computed(62, 'c_customer_owner', 'boolean', 'ISBLANK(customer.created_at)'),
              ],
            }
          : t,
      ),
    };
    expect(effectivePolicy(systemPolicy(), schema).all?.hidden).toEqual([]);
    expect(addedOnInvoice(policyOf(), schema)).toEqual([]);
    expect(addedOnInvoice(policyOf({ [INVOICE]: { hidden: [F.secret] } }), schema)).toEqual(
      sorted(C.direct, C.one, C.two),
    );
    // The path's target type unreadable, or its reference hidden: hidden as any path field.
    expect(addedOnInvoice(policyOf({ [COMPANY]: { read: DENY } }), schema)).toEqual(
      sorted(C.via, C.land, C.overVia, C.cross, viaPath),
    );
    expect(addedOnInvoice(policyOf({ [INVOICE]: { hidden: [F.customer] } }), schema)).toEqual(
      sorted(C.via, C.land, C.overVia, C.cross, viaPath),
    );
    expect(effectivePolicy(policyOf(), schema).types[INVOICE]?.readonly).toEqual(
      expect.arrayContaining([own, viaPath]),
    );
  });
});

// ---------- through the record store ----------

const STORAGES = ['json', 'table'] as const;
const USER = newId();

const issuesIn = (e: unknown): unknown =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;
const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

/** The sample schema with its `number` field computed from its `phone` field. */
function computedSample(): SchemaView {
  const base = sampleSchema();
  return {
    types: base.types.map(
      (t): RecordTypeDef => ({
        ...t,
        fields: t.fields.map((x) =>
          x.key === 'number' ? { ...x, computed: { formula: 'LEN(phone)' } } : x,
        ),
      }),
    ),
  };
}

describe.each(STORAGES)('effectivePolicy in createRecordStore on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;
  let recordId: string;
  const schema = computedSample();
  const fieldOf = (key: string): string => {
    const found = type.fields.find((x) => x.key === key);
    if (!found) throw new Error(`no field ${key}`);
    return found.id;
  };
  const as = (policy: AccessPolicy): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.classify' },
    });
  const typed = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: { [type.id]: rule(over) },
  });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const found = schema.types.find((t) => t.storage === storage);
    if (!found) throw new Error(`no ${storage} sample type`);
    type = found;
    const row = await insertRawRecord(
      db,
      type.id,
      { [fieldOf('text')]: 'Shown', [fieldOf('phone')]: '+4612345', [fieldOf('number')]: 8 },
      { ownerId: USER },
    );
    recordId = row.id;
    // `number` is a stored computed field: list filters need its row of `tenant.computed_fields`
    // with the current formula hash and state `ready` (records.md §2.4, T07DS04), written here as
    // the system the way packages/records/test/store/not-ready.test.ts does.
    await dbTesting.withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(
        `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'ready')`,
        [
          tenant.tenantId,
          fieldOf('number'),
          type.id,
          formulaHash(plansOf(schema), fieldOf('number')),
        ],
      );
      await c.query('commit');
    });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a computed field over a visible input is read like any field', async () => {
    const store = as(typed());
    const row = await store.get(type.id, recordId);
    expect(row?.values[fieldOf('number')]).toBe(8);
    const filter = {
      v: 1 as const,
      root: { op: 'eq' as const, left: { field: fieldOf('number') }, right: { value: 8 } },
    };
    expect((await store.list({ typeId: type.id, filter })).rows.map((r) => r.id)).toEqual([
      recordId,
    ]);
  });

  it('with its input hidden it is absent from get and list rows; a filter or a sort on it is unknown_field', async () => {
    const store = as(typed({ hidden: [fieldOf('phone')] }));
    const number = fieldOf('number');
    const row = await store.get(type.id, recordId);
    expect(row?.values[fieldOf('text')]).toBe('Shown');
    expect(Object.keys(row?.values ?? {})).not.toContain(number);
    const { rows } = await store.list({ typeId: type.id });
    expect(rows.map((r) => r.id)).toEqual([recordId]);
    expect(Object.keys(rows[0]?.values ?? {})).not.toContain(number);
    const filter = {
      v: 1 as const,
      root: { op: 'eq' as const, left: { field: number }, right: { value: 8 } },
    };
    expect(issuesIn(await errorOf(() => store.list({ typeId: type.id, filter })))).toEqual([
      { path: 'filter', code: 'unknown_field' },
    ]);
    expect(
      issuesIn(
        await errorOf(() => store.list({ typeId: type.id, sort: [{ field: number, dir: 'asc' }] })),
      ),
    ).toEqual([{ path: 'sort', code: 'unknown_field' }]);
  });

  it('a value sent for a computed field is dropped, under systemPolicy() too', async () => {
    const number = fieldOf('number');
    for (const store of [as(typed()), as(systemPolicy())]) {
      const created = await store.create(type.id, {
        values: { [fieldOf('text')]: 'Sent', [number]: 99 },
      });
      expect(created.values[fieldOf('text')]).toBe('Sent');
      expect(created.values[number]).toBe(0);
      const updated = await store.update(type.id, created.id, {
        expectedVersion: created.version,
        values: { [fieldOf('text')]: 'Again', [number]: 77 },
      });
      expect(updated.values[number]).toBe(0);
    }
  });
});

// Review finding F2a: a new record starts with a copy of what the default reads.
describe('a default that reads a hidden field', () => {
  const D = { copy: id(70), after: id(71), day: id(72), note: id(73) };
  const starts = (n: number, key: string, type: string, formula: string) =>
    f(n, key, type, { defaultValue: { formula } });
  const schema = (more: FieldDef[] = []): SchemaView => ({
    types: [
      {
        id: T,
        key: 'invoice',
        storage: 'json',
        fields: [
          f(32, 'title', 'text'),
          f(33, 'secret', 'text'),
          starts(70, 'copy', 'text', 'secret & "!"'),
          starts(71, 'after', 'text', 'copy'),
          starts(72, 'day', 'date', 'TODAY()'),
          starts(73, 'note', 'text', 'title'),
          computed(74, 'loud', 'text', 'copy & "?"'),
          ...more,
        ],
      },
    ],
  });
  const policy = (hidden: string[]): AccessPolicy => ({
    types: {
      [T]: {
        read: { allow: true },
        create: { allow: true },
        update: { allow: true },
        delete: { allow: false },
        hidden,
        readonly: [],
      },
    },
  });
  const hiddenWith = (hidden: string[], s = schema()) =>
    effectivePolicy(policy(hidden), s).types[T]?.hidden;

  it('hides the field, and what reads it in turn; a default over visible fields hides nothing', () => {
    expect(hiddenWith([F.secret])).toEqual([F.secret, D.copy, D.after, id(74)]);
    expect(hiddenWith([])).toEqual([]);
    expect(hiddenWith([F.title])).toEqual([F.title, D.note]);
    const once = effectivePolicy(policy([F.secret]), schema());
    expect(effectivePolicy(once, schema())).toEqual(once);
    // It stays writable for who sees it: only a calculated field is read-only.
    expect(effectivePolicy(policy([]), schema()).types[T]?.readonly).toEqual([id(74)]);
  });

  it('changedFormulas: the formula as checked, and what the fields it reads mean', () => {
    const with_ = (edit: (field: FieldDef) => FieldDef | null, more: FieldDef[] = []) => {
      const base = schema(more);
      return {
        types: base.types.map((t) => ({ ...t, fields: t.fields.flatMap((x) => edit(x) ?? []) })),
      };
    };
    const asked = (after: SchemaView, fieldId: string, before = schema()) =>
      changedFormulas(before, after)(T, 'default', fieldId);
    expect(asked(schema(), D.copy)).toBe(false);
    const written = (formula: string) =>
      with_((x) => (x.id === D.copy ? { ...x, defaultValue: { formula } } : x));
    expect(asked(written('secret & "?"'), D.copy)).toBe(true);
    expect(asked(schema([starts(75, 'more', 'text', 'title')]), id(75))).toBe(true);
    expect(asked(schema([starts(75, 'more', 'text', 'title')]), D.copy)).toBe(false);
    // Another field under the key it names.
    expect(
      asked(
        with_((x) => (x.id === F.secret ? { ...x, id: id(76) } : x)),
        D.copy,
      ),
    ).toBe(true);
    // A calculated field it reads, with another formula.
    const over = [starts(77, 'over', 'text', 'loud')];
    const louder = with_(
      (x) => (x.id === id(74) ? { ...x, computed: { formula: 'copy & "??"' } } : x),
      over,
    );
    expect(asked(louder, id(77), schema(over))).toBe(true);
    expect(asked(louder, D.copy, schema(over))).toBe(false);
  });
});
