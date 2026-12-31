// KN1: number patterns per legal entity and fiscal year (step T14NS01; docs/design/part-14.md 4.6;
// records.md §3.1, §3.2, §6.8). `{ENTITY}`, `{FY}` and `{FYY}` count and print the company of a
// `required` `legalEntity` field and its fiscal year, dated by the record's date or the company's
// own calendar day. A stored number never changes; a fill leaves out what it cannot number; the
// entity row is locked against a change of its fiscal year start, without a deadlock. On both
// storage settings where the storage matters. Each case has a tenant and entities of its own.
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CreateInput,
  createRecordStore,
  type FieldDef,
  type FillNumbersResult,
  fillNumbers,
  formatPattern,
  type NumberPattern,
  nextPatternNumber,
  parsePattern,
  patternNeedsEntity,
  patternPeriod,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { schemaIssues } from '../../src/model/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema, testRecordTable } from '../../src/testing.ts';
import { asOwner, errorOf, STORAGES, type Storage } from '../org-unit-field/fixture.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the mocks below read: the statements sent, a hook in an open create, a set clock. */
const probe = vi.hoisted(() => ({
  texts: [] as string[],
  /** Runs once inside the transaction of the next change, after its `apply`. */
  afterApply: null as null | ((tx: { query: unknown }) => Promise<void>),
  /** The transaction time a create sees; null for the real one. */
  now: null as string | null,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const noting = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) => {
      probe.texts.push(text);
      return tx.query(text, params as never);
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) => {
      const hook = probe.afterApply;
      probe.afterApply = null;
      return real.commitChange(db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(noting(tx)),
        validate: (tx: TenantWriteTx) => change.validate(noting(tx)),
        apply: async (tx: TenantWriteTx) => {
          const result = await change.apply(noting(tx));
          await hook?.(tx);
          return result;
        },
      });
    },
  };
});

vi.mock('../../src/store/computed.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/store/computed.ts')>();
  return {
    ...real,
    txTime: async (tx: Parameters<typeof real.txTime>[0]) => probe.now ?? (await real.txTime(tx)),
  };
});

type AutoNumber = NonNullable<FieldDef['autoNumber']>;
/** An `autoNumber` that names its fields by key. */
type Numbering = Omit<AutoNumber, 'dateFieldId' | 'perFieldId'> & { date?: string; per?: string };

interface Spec {
  inv?: Numbering;
  /** A second numbered field. */
  second?: Numbering;
  /** Members of the two `legalEntity` fields; `company` is required unless told otherwise. */
  company?: Partial<FieldDef>;
  payer?: Partial<FieldDef>;
  rules?: string[];
}

const newIds = () => ({ inv: newId(), second: newId(), company: newId(), payer: newId() });
const REQUIRED = { required: true } as const;

/** The sample schema whose type of `storage` has the four fields above. */
function schemaWith(storage: Storage, spec: Spec, ids = newIds()) {
  const types = sampleSchema().types.map((t): RecordTypeDef => {
    if (t.storage !== storage) return t;
    const added: FieldDef[] = [
      { id: ids.company, key: 'company', type: 'legalEntity', ...(spec.company ?? REQUIRED) },
      { id: ids.payer, key: 'payer', type: 'legalEntity', ...spec.payer },
    ];
    const idOf = (key: string) =>
      ([...t.fields, ...added].find((f) => f.key === key) as FieldDef).id;
    const numbered = (id: string, key: string, numbering?: Numbering): FieldDef => {
      if (!numbering) return { id, key, type: 'text' };
      const { date, per, ...rest } = numbering;
      const autoNumber: AutoNumber = {
        ...rest,
        ...(date ? { dateFieldId: idOf(date) } : {}),
        ...(per ? { perFieldId: idOf(per) } : {}),
      };
      return { id, key, type: 'text', autoNumber };
    };
    return {
      ...t,
      fields: [
        ...t.fields,
        ...added,
        numbered(ids.inv, 'inv', spec.inv),
        numbered(ids.second, 'second', spec.second),
      ],
      ...(spec.rules
        ? { rules: spec.rules.map((check) => ({ id: newId(), check, message: { en: 'No' } })) }
        : {}),
    };
  });
  const schema: SchemaView = { types };
  const type = types.find((t) => t.storage === storage) as RecordTypeDef;
  const idOf = (key: string) => (type.fields.find((f) => f.key === key) as FieldDef).id;
  return { schema, type, ids, DATE: idOf('date'), NUMBER: idOf('number'), CHOICE: idOf('choice') };
}

interface EntityInit {
  month?: number;
  zone?: string;
  isDefault?: boolean;
}
async function entityIn(tenant: TestTenant, code: string, init: EntityInit = {}): Promise<string> {
  const id = newId();
  await asOwner(
    tenant,
    `insert into tenant.legal_entities
       (tenant_id, id, code, name, base_currency, fiscal_year_start_month, time_zone, is_default)
     values ($1::uuid, $2::uuid, $3, $3, 'EUR', $4::int, $5, $6::boolean)`,
    [tenant.tenantId, id, code, init.month ?? 1, init.zone ?? 'UTC', init.isDefault === true],
  );
  return id;
}

const actor = { userId: newId(), staffId: null, requestId: 'test.numbers-entity' };

const tenants: TestTenant[] = [];
afterEach(async () => {
  probe.now = null;
  probe.afterApply = null;
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

async function world() {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  const db = getTenantDb(tenant.tenantId);
  // The first write of a tenant adds its row in `hosting.tenants`, and until it commits every other
  // write of the tenant waits for it. It is made here, so a case that holds a write open is about
  // the locks it names.
  await change(db, async () => {});
  return {
    tenant,
    db,
    entity: (code: string, init?: EntityInit) => entityIn(tenant, code, init),
    /** Creates and reads through the store on `made`, the result of `schemaWith`. */
    on: (made: ReturnType<typeof schemaWith>) => {
      const store = createRecordStore({ db, schema: made.schema, policy: systemPolicy(), actor });
      const { type, ids } = made;
      const create = (values: Record<string, unknown>) =>
        store.create(type.id, { values } as CreateInput);
      return {
        store,
        create,
        /** The number a new record gets. */
        make: async (values: Record<string, unknown>) => (await create(values)).values[ids.inv],
        stored: async (id: string) => (await store.get(type.id, id))?.values[ids.inv] ?? null,
      };
    },
    /** The scope counters of a field: scope to next value. */
    scopes: async (fieldId: string) =>
      Object.fromEntries(
        (
          await asOwner<{ scope: string; next_value: string }>(
            tenant,
            `select scope, next_value::text as next_value from tenant.record_counter_scopes
              where field_id = $1::uuid`,
            [fieldId],
          )
        ).map((r) => [r.scope, Number(r.next_value)]),
      ),
  };
}

/** A promise with its `resolve`. */
function gate<T = void>() {
  let open: (value: T) => void = () => {};
  const opened = new Promise<T>((r) => {
    open = r;
  });
  return { open, opened };
}

const pidOf = async (tx: Pick<TenantWriteTx, 'query'>): Promise<number> =>
  Number((await tx.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid);

/** Returns once a backend is seen waiting for a lock that backend `pid` holds; fails after 10 s. */
async function waitUntilBlocked(tenant: TestTenant, pid: number): Promise<void> {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const [row] = await asOwner<{ n: number }>(
      tenant,
      'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
      [pid],
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`nothing ever waited for backend ${pid}`);
}

/** A change whose `apply` is `work`, through the app's own role. */
const change = <T>(db: TenantDb, work: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor,
    action: 'test.numbers-entity',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: work,
    audit: () => ({}),
    events: () => [{ topic: 'test.numbers-entity', payload: {} }],
  });

/** The row lock every change of `packages/server/src/money/entities.ts` takes first. */
const lockEntity = (tx: TenantWriteTx, id: string) =>
  tx.query(
    `select id::text as id from tenant.legal_entities
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
const setMonth = (tx: TenantWriteTx, id: string, month: number) =>
  tx.query(
    `update tenant.legal_entities
        set fiscal_year_start_month = $3::int, version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id, month],
  );

const issuesOf = (e: unknown) =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;
const OUT_OF_RANGE = [{ path: '', code: 'out_of_range' }];

describe('the tokens of a number pattern', () => {
  const kinds = (text: string) => parsePattern(text)?.parts.map((p) => p.kind);

  it('parses {ENTITY}, {FY} and {FYY}, and says that they need an entity', () => {
    expect(kinds('INV-{ENTITY}-{FY}-{seq:6}')).toEqual([
      'text',
      'ENTITY',
      'text',
      'FY',
      'text',
      'seq',
    ]);
    const periodOf = (text: string) => parsePattern(text)?.period;
    expect(periodOf('{FY}-{seq}')).toBe('fiscal');
    expect(periodOf('{FYY}{seq}')).toBe('fiscal');
    expect(periodOf('{ENTITY}-{seq}')).toBe('none');
    expect(periodOf('{ENTITY}-{YY}{MM}-{seq}')).toBe('month');
    for (const text of ['{ENTITY}{seq}', '{FY}{seq}', '{FYY}{seq}']) {
      expect(patternNeedsEntity(parsePattern(text) as NumberPattern)).toBe(true);
    }
    for (const text of ['{seq}', 'FY-{YYYY}{MM}-{seq}']) {
      expect(patternNeedsEntity(parsePattern(text) as NumberPattern)).toBe(false);
    }
    for (const text of ['{entity}{seq}', '{FYYY}{seq}', '{Fy}{seq}', '{ENTITY}', '{FY:2}{seq}']) {
      expect(parsePattern(text)).toBeNull();
    }
  });

  it('prints the label as four digits, and never prints a token without its entity', () => {
    const pattern = parsePattern('{ENTITY}/{FY}/{FYY}/{seq:2}') as NumberPattern;
    const early = { code: 'ACME', fiscalLabel: 7 };
    expect(patternPeriod(pattern, '0006-08-01', early)).toBe('FY0007');
    expect(formatPattern(pattern, '0006-08-01', 3, early)).toBe('ACME/0007/07/03');
    expect(() => patternPeriod(pattern, '2026-08-01')).toThrow('fiscal year');
    const code = parsePattern('{ENTITY}-{seq}') as NumberPattern;
    expect(patternPeriod(code, '2026-08-01', { code: 'ACME' })).toBe('');
    expect(() => formatPattern(code, '2026-08-01', 1)).toThrow('legal entity');
  });
});

describe('the schema rule', () => {
  const issues = (spec: Spec) => {
    const { schema, type, ids } = schemaWith('json', spec);
    return schemaIssues(schema).map((i) => ({
      ...i,
      path: i.path.replace(`types.${type.id}.fields.${ids.inv}`, 'inv'),
    }));
  };

  it.each<[string, Spec]>([
    ['{ENTITY} without a perFieldId', { inv: { pattern: '{ENTITY}-{seq}' } }],
    ['{FY} without a perFieldId', { inv: { pattern: '{FY}-{seq}', date: 'date' } }],
    ['{ENTITY} counted per reference', { inv: { pattern: '{ENTITY}-{seq}', per: 'reference' } }],
    ['{FYY} counted per choice', { inv: { pattern: '{FYY}-{seq}', per: 'choice' } }],
    [
      '{ENTITY} with a legalEntity field that is not required',
      { inv: { pattern: '{ENTITY}-{seq}', per: 'company' }, company: {} },
    ],
    [
      '{FY} with a legalEntity field that says required: false',
      { inv: { pattern: '{FY}-{seq}', per: 'company' }, company: { required: false } },
    ],
    ['{FY} with {YYYY}', { inv: { pattern: '{FY}-{YYYY}-{seq}', per: 'company' } }],
    ['{FYY} with {YY}', { inv: { pattern: '{FYY}{YY}-{seq}', per: 'company' } }],
    ['{FY} with {MM}', { inv: { pattern: '{FY}{MM}-{seq}', per: 'company' } }],
    ['a perFieldId of a user field', { inv: { pattern: '{seq}', per: 'user' } }],
  ])('KN1 schema refuses %s at the autoNumber path', (_, spec) => {
    expect(issues(spec)).toEqual([{ path: 'inv.autoNumber', code: 'invalid_setting' }]);
  });

  it('KN1 schema takes the tokens with a required legalEntity field, a legalEntity field without them', () => {
    for (const pattern of ['{ENTITY}-{seq}', '{FY}-{seq}', '{FYY}{seq}', '{ENTITY}{YY}{MM}{seq}']) {
      expect(issues({ inv: { pattern, per: 'company', date: 'date' } }), pattern).toEqual([]);
    }
    for (const company of [{}, REQUIRED]) {
      expect(issues({ inv: { pattern: '{YYYY}-{seq}', per: 'company' }, company })).toEqual([]);
    }
  });

  it.each([
    ['INV-{ENTITY}-{FY}-{seq:6}', 'fiscal'],
    ['{ENTITY}-{FY}-{seq:6}', 'fiscal'],
    ['XA-{YYYY}-{seq:5}', 'year'],
  ])('KN1 packs the pattern %s parses and is sound with its fields', (pattern, period) => {
    expect(parsePattern(pattern)?.period).toBe(period);
    expect(issues({ inv: { pattern, per: 'company', date: 'date' } })).toEqual([]);
  });

  it('KN1 packs {FY}-{YYYY}-{seq} is refused', () => {
    expect(parsePattern('{FY}-{YYYY}-{seq}')).toBeNull();
    expect(issues({ inv: { pattern: '{FY}-{YYYY}-{seq}', per: 'company', date: 'date' } })).toEqual(
      [{ path: 'inv.autoNumber', code: 'invalid_setting' }],
    );
  });
});

describe.each(STORAGES)('numbers per entity on %s storage', (storage) => {
  const INVOICE = { pattern: 'INV-{ENTITY}-{FY}-{seq:6}', per: 'company', date: 'date' };

  it('KN1 per entity: two entities count in a series of their own', async () => {
    const w = await world();
    const acme = await w.entity('ACME', { isDefault: true });
    const beta = await w.entity('BETA');
    const made = schemaWith(storage, { inv: INVOICE });
    const { make } = w.on(made);
    const on = (company: string | null) => ({
      [made.ids.company]: company,
      [made.DATE]: '2026-03-01',
    });
    expect(await make(on(acme))).toBe('INV-ACME-2026-000001');
    expect(await make(on(beta))).toBe('INV-BETA-2026-000001');
    expect(await make(on(acme))).toBe('INV-ACME-2026-000002');
    // A required field left empty is the default entity's.
    expect(await make(on(null))).toBe('INV-ACME-2026-000003');
    expect(await w.scopes(made.ids.inv)).toEqual({
      [`FY2026|${acme}`]: 4,
      [`FY2026|${beta}`]: 2,
    });
  });

  it('KN1 per entity: a legalEntity per field counts without the new tokens, also when it is empty', async () => {
    const w = await world();
    const acme = await w.entity('ACME');
    const made = schemaWith(storage, {
      inv: { pattern: 'N{YYYY}-{seq:2}', per: 'company', date: 'date' },
      company: {},
    });
    const { make } = w.on(made);
    const day = { [made.DATE]: '2026-03-01' };
    expect(await make({ ...day, [made.ids.company]: acme })).toBe('N2026-01');
    expect(await make(day)).toBe('N2026-01');
    expect(await make({ ...day, [made.ids.company]: acme })).toBe('N2026-02');
    expect(await w.scopes(made.ids.inv)).toEqual({ [`2026|${acme}`]: 3, '2026|': 2 });
  });

  it('KN1 fiscal: a year from July changes its series on 1 July', async () => {
    const w = await world();
    const july = await w.entity('JULY', { month: 7 });
    const made = schemaWith(storage, { inv: INVOICE });
    const { make } = w.on(made);
    const on = (day: string) => make({ [made.ids.company]: july, [made.DATE]: day });
    expect(await on('2026-06-30')).toBe('INV-JULY-2026-000001');
    expect(await on('2026-07-01')).toBe('INV-JULY-2027-000001');
    expect(await on('2027-06-30')).toBe('INV-JULY-2027-000002');
    expect(await on('2025-07-01')).toBe('INV-JULY-2026-000002');
    expect(await w.scopes(made.ids.inv)).toEqual({
      [`FY2026|${july}`]: 3,
      [`FY2027|${july}`]: 3,
    });
  });

  it('KN1 fiscal: {FYY} prints two digits and counts by the full label', async () => {
    const w = await world();
    const july = await w.entity('JULY', { month: 7 });
    const made = schemaWith(storage, { inv: { ...INVOICE, pattern: '{FYY}/{seq:3}' } });
    const { make } = w.on(made);
    const on = (day: string) => make({ [made.ids.company]: july, [made.DATE]: day });
    expect(await on('2026-06-30')).toBe('26/001');
    expect(await on('2026-07-01')).toBe('27/001');
    expect(await on('1926-06-30')).toBe('26/001');
    expect(Object.keys(await w.scopes(made.ids.inv)).sort()).toEqual([
      `FY1926|${july}`,
      `FY2026|${july}`,
      `FY2027|${july}`,
    ]);
  });

  it('KN1 fiscal: a year from January is the calendar year', async () => {
    const w = await world();
    const jan = await w.entity('JAN');
    const made = schemaWith(storage, { inv: INVOICE });
    const { make } = w.on(made);
    const on = (day: string) => make({ [made.ids.company]: jan, [made.DATE]: day });
    expect(await on('2026-01-01')).toBe('INV-JAN-2026-000001');
    expect(await on('2026-12-31')).toBe('INV-JAN-2026-000002');
    expect(await on('2027-01-01')).toBe('INV-JAN-2027-000001');
  });

  it('KN1 local day: an entity at UTC+14 is in the new year before UTC is', async () => {
    const w = await world();
    const east = await w.entity('EAST', { zone: 'Pacific/Kiritimati' });
    const eastJuly = await w.entity('EASTJ', { zone: 'Pacific/Kiritimati', month: 7 });
    const fiscal = schemaWith(storage, { inv: { pattern: INVOICE.pattern, per: 'company' } });
    const year = schemaWith(storage, { inv: { pattern: '{YYYY}-{MM}-{seq:1}', per: 'company' } });
    probe.now = '2026-12-31T09:59:59.000Z'; // 23:59:59 on 31 December there
    expect(await w.on(fiscal).make({ [fiscal.ids.company]: east })).toBe('INV-EAST-2026-000001');
    expect(await w.on(year).make({ [year.ids.company]: east })).toBe('2026-12-1');
    probe.now = '2026-12-31T10:00:00.000Z'; // 00:00 on 1 January there
    expect(await w.on(fiscal).make({ [fiscal.ids.company]: east })).toBe('INV-EAST-2027-000001');
    expect(await w.on(year).make({ [year.ids.company]: east })).toBe('2027-01-1');
    probe.now = '2026-06-30T10:00:00.000Z'; // 1 July there
    expect(await w.on(fiscal).make({ [fiscal.ids.company]: eastJuly })).toBe(
      'INV-EASTJ-2027-000001',
    );
  });

  it('KN1 local day: an entity at UTC-11 is in the old year when UTC is in the new one', async () => {
    const w = await world();
    const west = await w.entity('WEST', { zone: 'Pacific/Pago_Pago' });
    const fiscal = schemaWith(storage, { inv: { pattern: INVOICE.pattern, per: 'company' } });
    const year = schemaWith(storage, {
      inv: { pattern: '{ENTITY}{YYYY}-{seq:1}', per: 'company' },
    });
    probe.now = '2027-01-01T10:59:59.000Z'; // 23:59:59 on 31 December there
    expect(await w.on(fiscal).make({ [fiscal.ids.company]: west })).toBe('INV-WEST-2026-000001');
    expect(await w.on(year).make({ [year.ids.company]: west })).toBe('WEST2026-1');
    probe.now = '2027-01-01T11:00:00.000Z';
    expect(await w.on(fiscal).make({ [fiscal.ids.company]: west })).toBe('INV-WEST-2027-000001');
    expect(await w.on(year).make({ [year.ids.company]: west })).toBe('WEST2027-1');
  });

  it('KN1 local day: a date is taken as it is, and no entity or another per field keeps the UTC day', async () => {
    const w = await world();
    const east = await w.entity('EAST', { zone: 'Pacific/Kiritimati' });
    probe.now = '2026-12-31T12:00:00.000Z'; // 2 o'clock on 1 January there
    const dated = schemaWith(storage, { inv: INVOICE });
    expect(await w.on(dated).make({ [dated.ids.company]: east, [dated.DATE]: '2026-12-31' })).toBe(
      'INV-EAST-2026-000001',
    );
    // The date field is there but empty: the local day.
    expect(await w.on(dated).make({ [dated.ids.company]: east })).toBe('INV-EAST-2027-000001');
    const optional = schemaWith(storage, {
      inv: { pattern: '{YYYY}-{seq:1}', per: 'company' },
      company: {},
    });
    expect(await w.on(optional).make({})).toBe('2026-1');
    const choice = schemaWith(storage, { inv: { pattern: '{YYYY}-{seq:1}', per: 'choice' } });
    expect(await w.on(choice).make({ [choice.ids.company]: east, [choice.CHOICE]: 'todo' })).toBe(
      '2026-1',
    );
    // A caller who names no `perType` gets T07D's UTC day; with it, the entity's.
    const field = optional.type.fields.find((f) => f.id === optional.ids.inv) as FieldDef;
    const row = { typeId: optional.type.id, values: { [optional.ids.company]: east } };
    expect(await change(w.db, (tx) => nextPatternNumber(tx, field, row))).toBe('2026-1');
    expect(
      await change(w.db, (tx) =>
        nextPatternNumber(tx, field, {
          ...row,
          createdAt: '2027-12-31T12:00:00.000Z',
          perType: 'legalEntity',
        }),
      ),
    ).toBe('2028-1');
  });

  it('KN1 parallel: 50 creates at once in one scope get 50 consecutive numbers', async () => {
    const w = await world();
    const acme = await w.entity('ACME', { month: 7 });
    const made = schemaWith(storage, { inv: INVOICE });
    const { make } = w.on(made);
    const values = { [made.ids.company]: acme, [made.DATE]: '2026-07-01' };
    const numbers = await Promise.all(Array.from({ length: 50 }, () => make(values)));
    expect([...numbers].sort()).toEqual(
      Array.from({ length: 50 }, (_, i) => `INV-ACME-2027-${String(i + 1).padStart(6, '0')}`),
    );
    expect(await w.scopes(made.ids.inv)).toEqual({ [`FY2027|${acme}`]: 51 });
  }, 60_000);

  it('KN1 refused save: its number goes to the next record', async () => {
    const w = await world();
    const acme = await w.entity('ACME');
    const made = schemaWith(storage, { inv: INVOICE, rules: ['number <= 10'] });
    const { create, make } = w.on(made);
    const values = (n: number) => ({
      [made.ids.company]: acme,
      [made.DATE]: '2026-03-01',
      [made.NUMBER]: n,
    });
    expect(await make(values(1))).toBe('INV-ACME-2026-000001');
    // The rule is checked after the number was taken.
    const refused = await errorOf(() => create(values(11)));
    expect((refused as ValidationError).issues.map((i) => i.code)).toEqual(['rule_failed']);
    expect(await w.scopes(made.ids.inv)).toEqual({ [`FY2026|${acme}`]: 2 });
    expect(await make(values(2))).toBe('INV-ACME-2026-000002');
  });

  it('KN1 code: a new code is printed by later numbers only, in the same series', async () => {
    const w = await world();
    const acme = await w.entity('ACME');
    const made = schemaWith(storage, { inv: INVOICE });
    const { create, make, stored } = w.on(made);
    const values = { [made.ids.company]: acme, [made.DATE]: '2026-03-01' };
    const first = await create(values);
    await asOwner(w.tenant, `update tenant.legal_entities set code = 'NEW' where id = $1::uuid`, [
      acme,
    ]);
    expect(await make(values)).toBe('INV-NEW-2026-000002');
    expect(await stored(first.id)).toBe('INV-ACME-2026-000001');
  });

  it.each(['entity', 'date', 'time zone', 'pattern'] as const)(
    'KN1 stays: a changed %s leaves the stored number',
    async (what) => {
      const w = await world();
      const acme = await w.entity('ACME');
      const beta = await w.entity('BETA');
      const made = schemaWith(storage, { inv: INVOICE });
      const { store, create, stored } = w.on(made);
      const row = await create({
        [made.ids.company]: acme,
        ...(what === 'time zone' ? {} : { [made.DATE]: '2026-03-01' }),
      });
      const before = row.values[made.ids.inv] as string;
      expect(before).toMatch(/^INV-ACME-\d{4}-000001$/);
      const patch: Record<string, unknown> = { [made.NUMBER]: 5 };
      if (what === 'entity') patch[made.ids.company] = beta;
      if (what === 'date') patch[made.DATE] = '2031-08-01';
      if (what === 'time zone') {
        await asOwner(
          w.tenant,
          `update tenant.legal_entities set time_zone = 'Pacific/Kiritimati' where id = $1::uuid`,
          [acme],
        );
      }
      const next = schemaWith(
        storage,
        { inv: what === 'pattern' ? { ...INVOICE, pattern: 'X-{FYY}-{seq}' } : INVOICE },
        made.ids,
      );
      const later = what === 'pattern' ? w.on(next).store : store;
      const updated = await later.update(made.type.id, row.id, {
        expectedVersion: row.version,
        values: patch as never,
      });
      expect(updated.values[made.ids.inv]).toBe(before);
      expect(
        await fillNumbers({ db: w.db, schema: next.schema }, { fieldId: made.ids.inv, limit: 10 }),
      ).toEqual({ handled: 0, more: false, unnumbered: 0 });
      expect(await stored(row.id)).toBe(before);
    },
  );

  it('KN1 edge: a day outside 0002-01-01 to 9998-12-31 refuses the create, with an empty path', async () => {
    const w = await world();
    const jan = await w.entity('JAN');
    const july = await w.entity('JULY', { month: 7 });
    const made = schemaWith(storage, { inv: INVOICE });
    const { create, make } = w.on(made);
    const on = (company: string, day: string) => ({
      [made.ids.company]: company,
      [made.DATE]: day,
    });
    for (const company of [jan, july]) {
      for (const day of ['0001-01-01', '0001-12-31', '9999-01-01', '9999-12-31']) {
        expect(issuesOf(await errorOf(() => create(on(company, day)))), day).toEqual(OUT_OF_RANGE);
      }
    }
    expect(await w.scopes(made.ids.inv)).toEqual({});
    expect(await make(on(jan, '0002-01-01'))).toBe('INV-JAN-0002-000001');
    expect(await make(on(jan, '9998-12-31'))).toBe('INV-JAN-9998-000001');
    expect(await make(on(july, '0002-01-01'))).toBe('INV-JULY-0002-000001');
    expect(await make(on(july, '9998-12-31'))).toBe('INV-JULY-9999-000001');
    // A calendar pattern takes such a day as before.
    const year = schemaWith(storage, {
      inv: { pattern: '{ENTITY}{YYYY}-{seq:1}', per: 'company', date: 'date' },
    });
    expect(await w.on(year).make({ [year.ids.company]: jan, [year.DATE]: '9999-12-31' })).toBe(
      'JAN9999-1',
    );
  });

  describe('the fill', () => {
    /** Records of a type whose number field had no pattern yet, and the pattern published then. */
    const filling = async (numbering: Numbering = INVOICE) => {
      const w = await world();
      const acme = await w.entity('ACME', { month: 7 });
      const plain = schemaWith(storage, { company: {} });
      const made = schemaWith(storage, { inv: numbering }, plain.ids);
      const old = w.on(plain);
      return {
        ...w,
        acme,
        made,
        old,
        stored: old.stored,
        seed: async (values: Record<string, unknown>) => (await old.create(values)).id,
        fill: (limit: number) =>
          fillNumbers({ db: w.db, schema: made.schema }, { fieldId: made.ids.inv, limit }),
        /** Pages of `limit` until the fill says it is done; at most 10. */
        fillAll: async (limit: number) => {
          const pages: FillNumbersResult[] = [];
          for (let n = 0; n < 10; n++) {
            const page = await fillNumbers(
              { db: w.db, schema: made.schema },
              { fieldId: made.ids.inv, limit },
            );
            pages.push(page);
            if (!page.more) return pages;
          }
          throw new Error('the fill never ended');
        },
      };
    };

    it('KN1 fill: records without a company stay without a number, are counted, and the fill ends', async () => {
      const f = await filling();
      const { company } = f.made.ids;
      const day = { [f.made.DATE]: '2026-07-01' };
      const alone = await f.seed(day);
      const first = await f.seed({ ...day, [company]: f.acme });
      const last = await f.seed({ ...day, [company]: f.acme });
      expect(await f.fillAll(10)).toEqual([{ handled: 2, more: false, unnumbered: 1 }]);
      expect(await f.stored(alone)).toBeNull();
      expect(await f.stored(first)).toBe('INV-ACME-2027-000001');
      expect(await f.stored(last)).toBe('INV-ACME-2027-000002');
      expect(await f.fillAll(10)).toEqual([{ handled: 0, more: false, unnumbered: 1 }]);
    });

    it('KN1 fill: a full page of them before the others does not stop the fill', async () => {
      const f = await filling({ pattern: '{ENTITY}-{seq:2}', per: 'company' });
      for (let n = 0; n < 4; n++) await f.seed({});
      const ids: string[] = [];
      for (let n = 0; n < 3; n++) ids.push(await f.seed({ [f.made.ids.company]: f.acme }));
      expect(await f.fillAll(2)).toEqual([
        { handled: 2, more: true },
        { handled: 1, more: false, unnumbered: 4 },
      ]);
      expect(await Promise.all(ids.map(f.stored))).toEqual(['ACME-01', 'ACME-02', 'ACME-03']);
    });

    it('KN1 fill: a record that got a company is numbered by the next fill', async () => {
      const f = await filling();
      const id = await f.seed({ [f.made.DATE]: '2026-06-30' });
      expect(await f.fillAll(5)).toEqual([{ handled: 0, more: false, unnumbered: 1 }]);
      await f.old.store.update(f.made.type.id, id, {
        expectedVersion: 1,
        values: { [f.made.ids.company]: f.acme },
      });
      expect(await f.fillAll(5)).toEqual([{ handled: 1, more: false, unnumbered: 0 }]);
      expect(await f.stored(id)).toBe('INV-ACME-2026-000001');
    });

    it('KN1 fill: a record that loses its company after the page was read is left alone', async () => {
      const f = await filling();
      const values = { [f.made.ids.company]: f.acme, [f.made.DATE]: '2026-06-30' };
      const id = await f.seed(values);
      let cleared = false;
      const result = await fillNumbers(
        {
          db: f.db,
          schema: f.made.schema,
          commit: async (c) => {
            if (!cleared) {
              cleared = true;
              await f.old.store.update(f.made.type.id, id, {
                expectedVersion: 1,
                values: { [f.made.ids.company]: null },
              });
            }
            return commitChange(f.db, c);
          },
        },
        { fieldId: f.made.ids.inv, limit: 5 },
      );
      expect(result).toEqual({ handled: 0, more: false, unnumbered: 1 });
      expect(await f.stored(id)).toBeNull();
      expect(await f.scopes(f.made.ids.inv)).toEqual({});
    });

    it('KN1 fill: an optional legalEntity per field without the tokens keeps the empty scope', async () => {
      const w = await world();
      const east = await w.entity('EAST', { zone: 'Pacific/Kiritimati' });
      const plain = schemaWith(storage, { company: {} });
      const spec = { inv: { pattern: '{YYYY}-{seq:1}', per: 'company' }, company: {} };
      const made = schemaWith(storage, spec, plain.ids);
      const old = w.on(plain);
      const none = await old.create({});
      const eastern = await old.create({ [made.ids.company]: east });
      const table = storage === 'json' ? testRecordTable() : `tenant."${made.type.table}"`;
      await asOwner(
        w.tenant,
        `update ${table} set created_at = '2026-12-31T12:00:00Z' where type_id = $1::uuid`,
        [made.type.id],
      );
      expect(
        await fillNumbers({ db: w.db, schema: made.schema }, { fieldId: made.ids.inv, limit: 5 }),
      ).toEqual({ handled: 2, more: false });
      expect(await old.stored(none.id)).toBe('2026-1');
      // Dated by the day of its creation where the company is.
      expect(await old.stored(eastern.id)).toBe('2027-1');
    });

    it('KN1 edge: the fill leaves out a record with a refused day, by its date or its creation', async () => {
      const f = await filling();
      const on = (day?: string) => ({
        [f.made.ids.company]: f.acme,
        ...(day === undefined ? {} : { [f.made.DATE]: day }),
      });
      const left: string[] = [];
      for (const day of ['0001-12-31', '9999-01-01']) left.push(await f.seed(on(day)));
      const ancient = await f.seed(on());
      left.push(ancient);
      const table = storage === 'json' ? testRecordTable() : `tenant."${f.made.type.table}"`;
      await asOwner(f.tenant, `update ${table} set created_at = '0001-06-01' where id = $1::uuid`, [
        ancient,
      ]);
      const kept = [await f.seed(on('0002-01-01')), await f.seed(on('9998-12-31'))];
      expect(await f.fillAll(1)).toEqual([
        { handled: 1, more: true },
        { handled: 1, more: false, unnumbered: left.length },
      ]);
      expect(await Promise.all(left.map(f.stored))).toEqual(left.map(() => null));
      expect(await Promise.all(kept.map(f.stored))).toEqual([
        'INV-ACME-0002-000001',
        'INV-ACME-9999-000001',
      ]);
    });
  });

  it('KN1 unchanged: a pattern without the tokens and per choice reads no entity', async () => {
    const w = await world();
    const acme = await w.entity('ACME');
    const spec = { inv: { pattern: 'P{YYYY}-{seq:3}', per: 'choice', date: 'date' }, company: {} };
    const made = schemaWith(storage, spec);
    const { make } = w.on(made);
    probe.texts = [];
    expect(await make({ [made.CHOICE]: 'todo', [made.DATE]: '2026-05-05' })).toBe('P2026-001');
    expect(probe.texts.filter((t) => t.includes('legal_entities'))).toEqual([]);
    // Taking a dated number is the one upsert T07D sent; an undated one also reads the time.
    const field = made.type.fields.find((f) => f.id === made.ids.inv) as FieldDef;
    const values = { [made.CHOICE]: 'todo' };
    probe.texts = [];
    await change(w.db, (tx) =>
      nextPatternNumber(tx, field, {
        typeId: made.type.id,
        values,
        createdAt: '2026-05-05T00:00:00.000Z',
        perType: 'choice',
      }),
    );
    expect(probe.texts).toHaveLength(1);
    expect(probe.texts[0]).toContain('insert into tenant.record_counter_scopes');
    // The same with the entity as per field: the check of the value, then the one read of the row,
    // without a lock.
    const per = schemaWith(storage, { inv: { pattern: 'P{YYYY}-{seq:3}', per: 'company' } });
    probe.texts = [];
    await w.on(per).make({ [per.ids.company]: acme });
    const reads = probe.texts.filter((t) => t.includes('legal_entities'));
    expect(reads).toHaveLength(2);
    expect(reads.join('\n')).not.toMatch(/for (key share|share|update)/);
  });
});

describe('the lock on the fiscal year start', () => {
  const FISCAL = { pattern: '{ENTITY}-{FY}-{seq:2}', per: 'company', date: 'date' };

  /** A create of `made` whose transaction stays open after its number and row were written. */
  const heldCreate = async <T>(create: () => Promise<T>) => {
    const release = gate();
    const written = gate<number>();
    probe.afterApply = async (tx) => {
      written.open(await pidOf(tx as TenantWriteTx));
      await release.opened;
    };
    const done = create();
    return { done, release: release.open, pid: await written.opened };
  };

  it('KN1 lock: an entity update waits for an open create and then sees its scope', async () => {
    const w = await world();
    const acme = await w.entity('ACME');
    const made = schemaWith('json', { inv: FISCAL });
    const values = { [made.ids.company]: acme, [made.DATE]: '2026-08-01' };
    const open = await heldCreate(() => w.on(made).make(values));
    let locked = false;
    const update = change(w.db, async (tx) => {
      await lockEntity(tx, acme);
      locked = true;
      const scopes = await tx.query<{ scope: string }>(
        'select scope from tenant.record_counter_scopes where field_id = $1::uuid',
        [made.ids.inv],
      );
      return scopes.map((s) => s.scope);
    });
    await waitUntilBlocked(w.tenant, open.pid);
    expect(locked).toBe(false);
    open.release();
    expect(await open.done).toBe('ACME-2026-01');
    expect(await update).toEqual([`FY2026|${acme}`]);
  });

  it.each([
    ['that only locked the row', false],
    ['whose update already ran', true],
  ])(
    'KN1 lock: a create waits for an open entity update %s and uses the new month',
    async (_, ran) => {
      const w = await world();
      const acme = await w.entity('ACME');
      const made = schemaWith('json', { inv: FISCAL });
      const release = gate();
      const holding = gate<number>();
      const update = change(w.db, async (tx) => {
        await lockEntity(tx, acme);
        if (ran) await setMonth(tx, acme, 7);
        holding.open(await pidOf(tx));
        await release.opened;
        if (!ran) await setMonth(tx, acme, 7);
      });
      const pid = await holding.opened;
      let settled = false;
      const create = w
        .on(made)
        .make({ [made.ids.company]: acme, [made.DATE]: '2026-08-01' })
        .finally(() => {
          settled = true;
        });
      await waitUntilBlocked(w.tenant, pid);
      expect(settled).toBe(false);
      release.open();
      await update;
      // The year from January would be 2026.
      expect(await create).toBe('ACME-2027-01');
    },
  );

  it('KN1 lock: a create with two entity fields and a change of the default entity both end', async () => {
    const w = await world();
    const old = await w.entity('OLD', { isDefault: true });
    const next = await w.entity('NEXT');
    const made = schemaWith('json', {
      inv: FISCAL,
      second: { ...FISCAL, per: 'payer' },
      payer: REQUIRED,
    });
    const fieldOf = (id: string) => made.type.fields.find((f) => f.id === id) as FieldDef;
    const row = {
      typeId: made.type.id,
      values: { [made.ids.company]: old, [made.ids.payer]: next, [made.DATE]: '2026-08-01' },
    };
    const tookOld = gate();
    const nextLocked = gate<number>();
    // The create: the row of the old default first, then that of the new one.
    const create = change(w.db, async (tx) => {
      const first = await nextPatternNumber(tx, fieldOf(made.ids.inv), row);
      tookOld.open();
      await nextLocked.opened;
      return [first, await nextPatternNumber(tx, fieldOf(made.ids.second), row)];
    });
    await tookOld.opened;
    // The statements of `setDefaultEntity`, in its order: lock the new default, then update the old
    // one, whose row the waiting create holds.
    const setDefault = change(w.db, async (tx) => {
      await lockEntity(tx, next);
      const pid = await pidOf(tx);
      nextLocked.open(pid);
      await waitUntilBlocked(w.tenant, pid);
      await tx.query(
        `update tenant.legal_entities
            set is_default = false, version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and is_default`,
        [tx.tenantId],
      );
      await tx.query(
        `update tenant.legal_entities
            set is_default = true, version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, next],
      );
    });
    await setDefault;
    expect(await create).toEqual(['OLD-2026-01', 'NEXT-2026-01']);
    const [fallback] = await asOwner<{ code: string }>(
      w.tenant,
      'select code from tenant.legal_entities where is_default',
    );
    expect(fallback?.code).toBe('NEXT');
  });

  it('KN1 lock: a pattern without a fiscal token takes no lock', async () => {
    const w = await world();
    const acme = await w.entity('ACME');
    const made = schemaWith('json', { inv: { pattern: '{ENTITY}-{seq:2}', per: 'company' } });
    const open = await heldCreate(() => w.on(made).make({ [made.ids.company]: acme }));
    // The update takes the row and commits while the create is open.
    await change(w.db, async (tx) => {
      await tx.query(
        `select 1 from tenant.legal_entities
          where tenant_id = $1::uuid and id = $2::uuid for update nowait`,
        [tx.tenantId, acme],
      );
      await setMonth(tx, acme, 7);
    });
    open.release();
    expect(await open.done).toBe('ACME-01');
  });
});
