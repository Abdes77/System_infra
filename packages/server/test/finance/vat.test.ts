// VAT number checks (autobuild/archive/T15K/steps/T15KS05.md, docs/design/part-15.md D13 and 4.5, Q15.33):
// `checkVatNumber` answers from the tenant's own stored evidence or from VIES, counts each call
// before it is made, holds a day's cap under concurrent calls, and never shows an answer it did not
// store; `storedVatCheck` and `vatHistory` only read. The adapters are injected and record their
// calls. An entity's pack is applied by `applyPack` with the real applier list, from the
// shipped packs.
import { type CountryPack, createRegistry, PACKS } from '@erp/country-packs';
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { LIMIT_KEY } from '../../../server-admin/src/procedures/limit-key.ts';
import {
  type ViesAdapter,
  type ViesAnswer,
  type ViesQuery,
  viesAdapter,
} from '../../src/adapters/vies.ts';
import {
  checkVatNumber,
  storedVatCheck,
  VAT_CHECKS_LIMIT_DEFAULT,
  VAT_CHECKS_LIMIT_KEY,
  VAT_HISTORY_MAX,
  type VatCheck,
  vatHistory,
} from '../../src/finance/vat.ts';
import {
  createEntity,
  type EntityInput,
  type MoneyCallContext,
  MoneyEntityNotFound,
  setEntityArchived,
} from '../../src/money/entities.ts';
import { applyPack, usePackRegistryForTests } from '../../src/packs/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const VALID = 'DE123456788';
const INVALID = 'DE123456789';
const DOWN = 'DE000123456';
const SE_ONE = 'SE556677889901';
const SE_TWO = 'SE556016068001';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OUTBOXES = ['tenant.outbox', 'tenant.outbox_v2'] as const;

const tenants: TestTenant[] = [];
interface Fixture {
  t: TestTenant;
  db: TenantDb;
  ctx: MoneyCallContext;
}

async function fresh(limits: Record<string, number> = {}): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const actor = { userId: newId(), staffId: null, requestId: 'test.vat' };
  return { t, db, ctx: { db, actor, tenant: { id: t.tenantId, name: 'Workspace Co' }, limits } };
}

const run = <T = Record<string, unknown>>(
  role: 'admin' | 'migrator',
  { t }: Fixture,
  text: string,
  params: unknown[] = [],
) => inTenant(role, t.target, t.tenantId, (c) => c.query(text, params), true) as Promise<T[]>;

/** The rows and the events of the checks of one tenant. */
async function trace(f: Fixture) {
  const [row] = await run<{ rows: number; asked: number; checked: number }>(
    'admin',
    f,
    `select (select count(*) from tenant.tax_vat_checks)::int as rows,
            count(*) filter (where o.topic = 'finance.vat.asked')::int as asked,
            count(*) filter (where o.topic = 'finance.vat.checked')::int as checked
       from (select topic from tenant.outbox union all select topic from tenant.outbox_v2) o`,
  );
  return row;
}

/** An adapter that records its calls; `answer` decides, else the fixture's rules. */
function adapter(
  over: {
    source?: 'vies' | 'fixture';
    answer?: (q: ViesQuery) => Partial<ViesAnswer> | Promise<Partial<ViesAnswer>>;
  } = {},
): ViesAdapter & { calls: ViesQuery[] } {
  const fixture = viesAdapter({ VIES_SOURCE: 'fixture' }) as ViesAdapter;
  const calls: ViesQuery[] = [];
  return {
    source: over.source ?? 'fixture',
    calls,
    check: async (q) => {
      calls.push(q);
      return { ...(await fixture.check(q)), ...(await over.answer?.(q)) };
    },
  };
}

/** Evidence written directly, `age` milliseconds old. */
async function evidence(
  f: Fixture,
  vatNumber: string,
  age: number,
  over: { status?: string; source?: string; requester?: string; name?: string } = {},
): Promise<void> {
  await run(
    'migrator',
    f,
    `insert into tenant.tax_vat_checks
       (tenant_id, id, country, number, status, name, requester, source, checked_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::timestamptz)`,
    [
      f.t.tenantId,
      newId(),
      vatNumber.slice(0, 2),
      vatNumber.slice(2),
      over.status ?? 'valid',
      over.name ?? 'Stored',
      over.requester ?? '',
      over.source ?? 'fixture',
      new Date(Date.now() - age).toISOString(),
    ],
  );
}

/** An id as `newId()` would have made it at `ms`. */
const idMadeAt = (ms: number): string => {
  const hex = ms.toString(16).padStart(12, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8)}${newId().slice(13)}`;
};
const dayStart = (): number => new Date().setUTCHours(0, 0, 0, 0);

/** One `finance.vat.asked` event with its own two times, in each outbox table. */
async function askedEvent(f: Fixture, times: { created: number; id: number }): Promise<void> {
  for (const table of OUTBOXES) {
    await run(
      'migrator',
      f,
      `insert into ${table} (tenant_id, id, topic, payload, created_at, processed_at)
       values ($1::uuid, $2::uuid, 'finance.vat.asked', '{}'::jsonb, $3::timestamptz, now())`,
      [f.t.tenantId, idMadeAt(times.id), new Date(times.created).toISOString()],
    );
  }
}

let codes = 0;
async function entity(f: Fixture, over: Partial<EntityInput> = {}, apply = true): Promise<string> {
  codes += 1;
  const { id } = await createEntity(f.ctx, {
    code: `V${codes}`,
    name: `Entity ${codes}`,
    baseCurrency: 'SEK',
    country: 'SE',
    vatNumber: SE_ONE,
    ...over,
  });
  if (apply) await applyPack(f.ctx, { legalEntityId: id });
  return id;
}

const refusalOf = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError
        ? e.issues.map(({ path, code }) => `${path} ${code}`).join(', ')
        : e instanceof MoneyEntityNotFound
          ? 'NOT_FOUND'
          : e,
  );

beforeEach(() => {
  vi.stubEnv('VIES_SOURCE', 'fixture');
  vi.stubEnv('VIES_URL', undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  usePackRegistryForTests(null);
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('the answer', () => {
  it('stores a valid answer and answers it, asked of the adapter of the environment', async () => {
    const f = await fresh();
    const check = await checkVatNumber(f.ctx, { vatNumber: 'de 123.456-788' });
    expect(check).toEqual({
      status: 'valid',
      country: 'DE',
      number: '123456788',
      name: 'Fixture DE 123456788',
      address: '',
      requestIdentifier: 'FIX-123456788',
      checkedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:]{8}\.\d{3}Z$/),
      source: 'fixture',
    });
    expect(await trace(f)).toEqual({ rows: 1, asked: 1, checked: 1 });
    const [row] = await run('admin', f, 'select * from tenant.tax_vat_checks');
    expect(row).toMatchObject({
      status: 'valid',
      country: 'DE',
      number: '123456788',
      requester: '',
      source: 'fixture',
      checked_by: f.ctx.actor.userId,
    });
    // What is stored is what was answered.
    expect(await checkVatNumber(f.ctx, { vatNumber: VALID })).toEqual(check);
  });

  it('stores an invalid answer', async () => {
    const f = await fresh();
    const check = await checkVatNumber(f.ctx, { vatNumber: INVALID }, { adapter: adapter() });
    expect(check).toMatchObject({ status: 'invalid', number: '123456789', source: 'fixture' });
    expect(await trace(f)).toEqual({ rows: 1, asked: 1, checked: 1 });
  });

  it('answers unavailable, counted and never stored', async () => {
    const f = await fresh();
    const vies = adapter();
    for (const asked of [1, 2]) {
      const check = await checkVatNumber(f.ctx, { vatNumber: DOWN }, { adapter: vies });
      expect(check).toMatchObject({ status: 'unavailable', name: '', source: 'fixture' });
      expect(await trace(f)).toEqual({ rows: 0, asked, checked: 0 });
    }
    expect(vies.calls).toHaveLength(2);
  });

  it('refuses a malformed number and a bad age before anything else', async () => {
    const f = await fresh();
    const vies = adapter();
    const ask = (vatNumber: string, maxAgeDays?: number) =>
      refusalOf(
        checkVatNumber(
          f.ctx,
          { vatNumber, ...(maxAgeDays === undefined ? {} : { maxAgeDays }) },
          { adapter: vies },
        ),
      );
    expect(await ask('DE12')).toBe('vatNumber invalid_format');
    expect(await ask('US123456789')).toBe('vatNumber unknown_country');
    for (const age of [-1, 1.5, 3651, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await ask(VALID, age), String(age)).toBe('maxAgeDays invalid_value');
    }
    expect(vies.calls).toEqual([]);
    expect(await trace(f)).toEqual({ rows: 0, asked: 0, checked: 0 });
    expect(await ask(VALID, 3650)).toBe('no error was thrown');
  });

  it('sends a French number that itself begins with FR whole', async () => {
    const f = await fresh();
    const bodies: unknown[] = [];
    const live = viesAdapter(
      { VIES_SOURCE: 'vies' },
      {
        fetch: (async (_url: unknown, init: { body: string }) => {
          bodies.push(JSON.parse(init.body));
          return new Response(JSON.stringify({ countryCode: 'FR', valid: true }));
        }) as unknown as typeof fetch,
      },
    );
    const check = await checkVatNumber(f.ctx, { vatNumber: 'FRFR123456789' }, { adapter: live });
    expect(check).toMatchObject({ status: 'valid', number: 'FR123456789', source: 'vies' });
    expect(bodies).toEqual([{ countryCode: 'FR', vatNumber: 'FR123456789' }]);
  });
});

describe('stored evidence', () => {
  it('answers a second call within the day without a call, and asks again at maxAgeDays 0', async () => {
    const f = await fresh();
    const vies = adapter();
    const first = await checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: vies });
    expect(await checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: vies })).toEqual(first);
    expect(vies.calls).toHaveLength(1);
    expect(await trace(f)).toEqual({ rows: 1, asked: 1, checked: 1 });
    await checkVatNumber(f.ctx, { vatNumber: VALID, maxAgeDays: 0 }, { adapter: vies });
    expect(vies.calls).toHaveLength(2);
    expect(await trace(f)).toEqual({ rows: 2, asked: 2, checked: 2 });
    const later = { adapter: vies, now: () => new Date(Date.now() + DAY + HOUR) };
    await checkVatNumber(f.ctx, { vatNumber: VALID }, later);
    expect(vies.calls).toHaveLength(3);
  });

  it('never reuses at maxAgeDays 0 a check of a server whose clock runs ahead', async () => {
    const f = await fresh();
    await evidence(f, VALID, -HOUR);
    const vies = adapter();
    await checkVatNumber(f.ctx, { vatNumber: VALID, maxAgeDays: 0 }, { adapter: vies });
    expect(vies.calls).toHaveLength(1);
    expect(await storedVatCheck(f.db, { vatNumber: VALID, maxAgeDays: 0 })).toBeNull();
  });

  it('does not take the answer of another source', async () => {
    const f = await fresh();
    await evidence(f, VALID, HOUR, { source: 'fixture' });
    const vies = adapter({ source: 'vies' });
    const check = await checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: vies });
    expect(check.source).toBe('vies');
    expect(vies.calls).toHaveLength(1);
  });

  it('reuses a valid check of 20 days within 30, asks again for an invalid one unless it is young', async () => {
    const f = await fresh();
    const vies = adapter();
    const ask = (vatNumber: string) =>
      checkVatNumber(f.ctx, { vatNumber, maxAgeDays: 30 }, { adapter: vies });
    await evidence(f, VALID, 20 * DAY);
    expect(await ask(VALID)).toMatchObject({ status: 'valid', name: 'Stored' });
    await evidence(f, INVALID, HOUR, { status: 'invalid' });
    expect(await ask(INVALID)).toMatchObject({ status: 'invalid', name: 'Stored' });
    expect(vies.calls).toEqual([]);
    // Registered since: the stale `invalid` answer does not stand for a month.
    await evidence(f, 'DE123456780', 20 * DAY, { status: 'invalid' });
    expect(await ask('DE123456780')).toMatchObject({ status: 'valid' });
    expect(vies.calls).toHaveLength(1);
  });

  it('storedVatCheck finds an old valid check when VIES is down or the cap is reached, and writes nothing', async () => {
    const f = await fresh({ [VAT_CHECKS_LIMIT_KEY]: 1 });
    const vies = adapter();
    await evidence(f, DOWN, 60 * DAY);
    const input = { vatNumber: DOWN, maxAgeDays: 30 };
    const old = { vatNumber: DOWN, maxAgeDays: 365 };
    expect((await checkVatNumber(f.ctx, input, { adapter: vies })).status).toBe('unavailable');
    const before = await trace(f);
    expect(await storedVatCheck(f.db, old, { adapter: vies })).toMatchObject({ status: 'valid' });
    expect(await refusalOf(checkVatNumber(f.ctx, input, { adapter: vies }))).toBe(
      'vatNumber too_many',
    );
    expect(await storedVatCheck(f.db, old, { adapter: vies })).toMatchObject({ status: 'valid' });
    expect(await storedVatCheck(f.db, input, { adapter: vies })).toBeNull();
    expect(vies.calls).toHaveLength(1);
    expect(await trace(f)).toEqual(before);
  });

  it('storedVatCheck answers a newer invalid check, however old, and keeps to source and requester', async () => {
    const f = await fresh();
    const id = await entity(f);
    const stored = (over: { legalEntityId?: string } = {}, source?: 'vies') =>
      storedVatCheck(
        f.db,
        {
          vatNumber: VALID,
          maxAgeDays: 365,
          ...(over.legalEntityId ? { requester: { legalEntityId: over.legalEntityId } } : {}),
        },
        source ? { adapter: adapter({ source }) } : {},
      );
    expect(await stored()).toBeNull();
    await evidence(f, VALID, 60 * DAY);
    await evidence(f, VALID, 20 * DAY, { status: 'invalid' });
    expect(await stored()).toMatchObject({ status: 'invalid' });
    expect(await stored({}, 'vies')).toBeNull();
    // An entity with a number of its own takes no one else's valid check, but anyone's invalid one.
    expect(await stored({ legalEntityId: id })).toMatchObject({ status: 'invalid' });
    await evidence(f, VALID, 90 * DAY, { requester: SE_ONE });
    expect(await stored({ legalEntityId: id })).toMatchObject({ status: 'invalid' });
    await evidence(f, VALID, 10 * DAY, { requester: SE_TWO });
    expect(await stored({ legalEntityId: id })).toMatchObject({ status: 'invalid' });
    await evidence(f, VALID, 5 * DAY, { requester: SE_ONE });
    expect(await stored({ legalEntityId: id })).toMatchObject({ status: 'valid' });
  });

  it.each([
    ['nobody', ''],
    ['another entity', SE_TWO],
  ])(
    'a newer invalid check asked by %s is not passed over by an entity with its own number',
    async (_, by) => {
      const f = await fresh();
      const requester = { legalEntityId: await entity(f) };
      const vies = adapter();
      const input = { vatNumber: VALID, requester, maxAgeDays: 30 };
      await evidence(f, VALID, 20 * DAY, { requester: SE_ONE });
      expect(await checkVatNumber(f.ctx, input, { adapter: vies })).toMatchObject({
        status: 'valid',
      });
      // Older than a day: it hides the valid check, and VIES is asked again.
      await evidence(f, VALID, 2 * DAY, { requester: by, status: 'invalid' });
      expect(vies.calls).toHaveLength(0);
      const again = adapter({ answer: () => ({ status: 'invalid' }) });
      expect(await checkVatNumber(f.ctx, input, { adapter: again })).toMatchObject({
        status: 'invalid',
      });
      expect(again.calls).toHaveLength(1);
      // Within the day another entity's is answered as it is stored, without a call.
      const g = await fresh();
      const mine = { ...input, requester: { legalEntityId: await entity(g) } };
      await evidence(g, VALID, 2 * HOUR, { requester: SE_ONE });
      await evidence(g, VALID, HOUR, { requester: by, status: 'invalid' });
      expect(await checkVatNumber(g.ctx, mine, { adapter: vies })).toMatchObject({
        status: 'invalid',
      });
      expect(vies.calls).toHaveLength(0);
    },
  );

  it('every read of the checks names its tenant itself, beside row level security', async () => {
    const f = await fresh();
    const texts: { text: string; params: readonly unknown[] }[] = [];
    const watched = {
      ...f.db,
      read: (fn: (tx: unknown) => unknown) =>
        f.db.read(
          (tx) =>
            fn({
              tenantId: tx.tenantId,
              query: (text: string, params: readonly unknown[] = []) => {
                texts.push({ text, params });
                return tx.query(text, params as unknown[]);
              },
            }) as Promise<unknown>,
        ),
    } as unknown as TenantDb;
    await storedVatCheck(watched, { vatNumber: VALID, maxAgeDays: 1 }, { adapter: adapter() });
    await vatHistory(watched, VALID);
    const reads = texts.filter(({ text }) => text.includes('tenant.tax_vat_checks'));
    expect(reads).toHaveLength(2);
    for (const { text, params } of reads) {
      expect(text).toMatch(/where tenant_id = \$1::uuid and /);
      expect(params[0]).toBe(f.t.tenantId);
    }
  });

  it('vatHistory answers the newest 50 of the number, newest first', async () => {
    const f = await fresh();
    await evidence(f, INVALID, HOUR, { status: 'invalid' });
    for (let i = 0; i < VAT_HISTORY_MAX + 1; i += 1) {
      await evidence(f, VALID, (i + 1) * HOUR, {
        name: `n${i}`,
        source: i % 2 ? 'vies' : 'fixture',
      });
    }
    const history = await vatHistory(f.db, ' de123456788 ');
    expect(VAT_HISTORY_MAX).toBe(50);
    expect(history.map((c) => c.name)).toEqual(Array.from({ length: 50 }, (_, i) => `n${i}`));
    expect(Object.keys(history[0] as VatCheck).sort()).toEqual(
      Object.keys(await checkVatNumber(f.ctx, { vatNumber: VALID })).sort(),
    );
    expect(await refusalOf(vatHistory(f.db, 'nonsense'))).toMatch(/^vatNumber /);
  });
});

describe('the requester', () => {
  it('asks as a Swedish entity, and reuses only what the same number asked', async () => {
    const f = await fresh();
    const one = await entity(f);
    const two = await entity(f, { vatNumber: SE_TWO });
    const vies = adapter();
    const ask = (legalEntityId?: string) =>
      checkVatNumber(
        f.ctx,
        { vatNumber: VALID, ...(legalEntityId ? { requester: { legalEntityId } } : {}) },
        { adapter: vies },
      );
    await ask();
    await ask(one);
    expect(vies.calls[0]).not.toHaveProperty('requester');
    expect(vies.calls[1]?.requester).toEqual({ country: 'SE', number: SE_ONE });
    await ask(one);
    expect(vies.calls).toHaveLength(2);
    await ask(two);
    expect(vies.calls[2]?.requester).toEqual({ country: 'SE', number: SE_TWO });
    const rows = await run('admin', f, 'select requester from tenant.tax_vat_checks order by id');
    expect(rows.map((r) => r.requester)).toEqual(['', SE_ONE, SE_TWO]);
  });

  it('asks without a requester for an entity with no VAT number of its country', async () => {
    const f = await fresh();
    const vies = adapter();
    for (const vatNumber of ['', 'DE123456788']) {
      const legalEntityId = await entity(f, { vatNumber });
      const check = await checkVatNumber(
        f.ctx,
        { vatNumber: VALID, requester: { legalEntityId }, maxAgeDays: 0 },
        { adapter: vies },
      );
      expect(check.status).toBe('valid');
    }
    expect(vies.calls).toHaveLength(2);
    for (const call of vies.calls) expect(call).not.toHaveProperty('requester');
  });

  it('refuses an entity that may not invoice, an archived one and an unknown one', async () => {
    const f = await fresh();
    const other = await fresh();
    const vies = adapter();
    const bare = { vatNumber: '' };
    const cases: [string, string][] = [
      [await entity(f, { ...bare, country: null }, false), 'legalEntityId entity_country_missing'],
      [await entity(f, { ...bare, country: 'JP' }, false), 'legalEntityId no_country_pack'],
      [await entity(f, bare, false), 'legalEntityId pack_not_applied'],
      [await entity(other), 'NOT_FOUND'],
      [newId(), 'NOT_FOUND'],
      ['nonsense', 'NOT_FOUND'],
    ];
    const archived = await entity(f);
    await setEntityArchived(f.ctx, { id: archived, archived: true });
    cases.push([archived, 'legalEntityId archived']);
    for (const [legalEntityId, refusal] of cases) {
      const input = { vatNumber: VALID, requester: { legalEntityId } };
      expect(await refusalOf(checkVatNumber(f.ctx, input, { adapter: vies }))).toBe(refusal);
      expect(await refusalOf(storedVatCheck(f.db, { ...input, maxAgeDays: 1 }))).toBe(refusal);
    }
    expect(vies.calls).toEqual([]);
    expect(await trace(f)).toEqual({ rows: 0, asked: 0, checked: 0 });
  });

  it('refuses an entity whose pack has no invoice section with not_in_pack', async () => {
    const f = await fresh();
    const input = { vatNumber: VALID, requester: { legalEntityId: await entity(f) } };
    const vies = adapter();
    const without = PACKS.map((pack) => {
      const { invoice: _invoice, ...rest } = structuredClone(pack) as CountryPack;
      return rest;
    });
    usePackRegistryForTests(createRegistry(without));
    const refusal = 'legalEntityId not_in_pack';
    expect(await refusalOf(checkVatNumber(f.ctx, input, { adapter: vies }))).toBe(refusal);
    expect(await refusalOf(storedVatCheck(f.db, { ...input, maxAgeDays: 1 }))).toBe(refusal);
    expect(vies.calls).toEqual([]);
    expect(await trace(f)).toEqual({ rows: 0, asked: 0, checked: 0 });
    // The section is the only reason: with the shipped packs the same entity asks.
    usePackRegistryForTests(null);
    const check = await checkVatNumber(f.ctx, input, { adapter: vies });
    expect(check.status).toBe('valid');
  });
});

describe('the cap of a day', () => {
  const numberOf = (i: number) => `DE1234567${String(i).padStart(2, '0')}`;
  const fill = (f: Fixture, n: number, created: number, id: number) =>
    run(
      'migrator',
      f,
      `insert into tenant.outbox (tenant_id, id, topic, payload, created_at, processed_at)
       select $1::uuid, x::uuid, 'finance.vat.asked', '{}'::jsonb, $3::timestamptz, now()
         from jsonb_array_elements_text($2::jsonb) x`,
      [
        f.t.tenantId,
        JSON.stringify(Array.from({ length: n }, () => idMadeAt(id))),
        new Date(created).toISOString(),
      ],
    );

  it('lets three of ten calls at once through at cap 3 and refuses seven', async () => {
    const f = await fresh({ [VAT_CHECKS_LIMIT_KEY]: 3.9 });
    const vies = adapter();
    // Ten open connections first: calls that wait for one to open would run one after another.
    await Promise.all(
      Array.from({ length: 10 }, () => f.db.read((tx) => tx.query('select pg_sleep(0.2)'))),
    );
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        refusalOf(checkVatNumber(f.ctx, { vatNumber: numberOf(i) }, { adapter: vies })),
      ),
    );
    expect(answers.filter((a) => a === 'no error was thrown')).toHaveLength(3);
    expect(answers.filter((a) => a === 'vatNumber too_many')).toHaveLength(7);
    expect(vies.calls).toHaveLength(3);
    expect(await trace(f)).toEqual({ rows: 3, asked: 3, checked: 3 });
  });

  it('makes no call at cap 0 and still answers stored evidence', async () => {
    const f = await fresh({ [VAT_CHECKS_LIMIT_KEY]: 0 });
    const vies = adapter();
    const ask = () => refusalOf(checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: vies }));
    expect(await ask()).toBe('vatNumber too_many');
    expect(await trace(f)).toEqual({ rows: 0, asked: 0, checked: 0 });
    await evidence(f, VALID, HOUR);
    expect(await ask()).toBe('no error was thrown');
    expect(vies.calls).toEqual([]);
  });

  it('is 200 when it is unset, negative or no number', async () => {
    expect(VAT_CHECKS_LIMIT_DEFAULT).toBe(200);
    const f = await fresh();
    await fill(f, 199, Date.now(), Date.now());
    const vies = adapter();
    const ask = (limits: Record<string, number>) =>
      refusalOf(checkVatNumber({ ...f.ctx, limits }, { vatNumber: DOWN }, { adapter: vies }));
    expect(await ask({})).toBe('no error was thrown');
    const unusable = [{}, ...[-1, Number.NaN].map((n) => ({ [VAT_CHECKS_LIMIT_KEY]: n }))];
    for (const limits of unusable) {
      expect(await ask(limits)).toBe('vatNumber too_many');
    }
    expect(await ask({ [VAT_CHECKS_LIMIT_KEY]: 201 })).toBe('no error was thrown');
    expect(vies.calls).toHaveLength(2);
  });

  it("counts neither yesterday's events nor one whose id was made ten days ago", async () => {
    const f = await fresh({ [VAT_CHECKS_LIMIT_KEY]: 1 });
    await askedEvent(f, { created: dayStart() - 1, id: Date.now() });
    await askedEvent(f, { created: Date.now(), id: Date.now() - 10 * DAY });
    const vies = adapter();
    const ask = () => refusalOf(checkVatNumber(f.ctx, { vatNumber: DOWN }, { adapter: vies }));
    expect(await ask()).toBe('no error was thrown');
    expect(await ask()).toBe('vatNumber too_many');
    expect(vies.calls).toHaveLength(1);
  });

  it("counts today's event of either outbox whose id was made 30 minutes before the day began", async () => {
    const f = await fresh({ [VAT_CHECKS_LIMIT_KEY]: 2 });
    await askedEvent(f, { created: dayStart(), id: dayStart() - HOUR / 2 });
    const vies = adapter();
    const ask = (limits: Record<string, number>) =>
      refusalOf(checkVatNumber({ ...f.ctx, limits }, { vatNumber: DOWN }, { adapter: vies }));
    expect(await ask({ [VAT_CHECKS_LIMIT_KEY]: 2 })).toBe('vatNumber too_many');
    expect(await ask({ [VAT_CHECKS_LIMIT_KEY]: 3 })).toBe('no error was thrown');
  });

  it('is a limit staff can set: its key has the form of a limit key', () => {
    expect(VAT_CHECKS_LIMIT_KEY).toBe('finance.vatChecksPerDay');
    expect(LIMIT_KEY.test(VAT_CHECKS_LIMIT_KEY)).toBe(true);
  });
});

describe('when something refuses', () => {
  it('holds no transaction and no lock while VIES is asked', async () => {
    const f = await fresh();
    let entered = () => {};
    let release = () => {};
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = adapter({
      answer: async () => {
        entered();
        await gate;
        return {};
      },
    });
    const pending = checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: slow });
    try {
      await inside;
      // The call is counted, and committed: another connection sees it.
      expect(await trace(f)).toEqual({ rows: 0, asked: 1, checked: 0 });
      await entity(f, {}, false);
      const other = await checkVatNumber(f.ctx, { vatNumber: INVALID }, { adapter: adapter() });
      expect(other.status).toBe('invalid');
    } finally {
      release();
    }
    expect((await pending).status).toBe('valid');
    expect(await trace(f)).toEqual({ rows: 2, asked: 2, checked: 2 });
  });

  it('rejects when the answer could not be stored, and never says valid', async () => {
    const f = await fresh();
    const broken = adapter({ answer: () => ({ checkedAt: 'no time' }) });
    const refusal = await refusalOf(
      checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: broken }),
    );
    expect(refusal).toBeInstanceOf(Error);
    expect(await trace(f)).toEqual({ rows: 0, asked: 1, checked: 0 });
    expect(await storedVatCheck(f.db, { vatNumber: VALID, maxAgeDays: 365 })).toBeNull();
  });

  it('answers unavailable without a call when VIES is off, unless VIES answered before', async () => {
    vi.stubEnv('VIES_SOURCE', 'off');
    const f = await fresh({ [VAT_CHECKS_LIMIT_KEY]: 0 });
    await evidence(f, VALID, HOUR, { source: 'fixture' });
    expect(await checkVatNumber(f.ctx, { vatNumber: VALID })).toEqual({
      status: 'unavailable',
      country: 'DE',
      number: '123456788',
      name: '',
      address: '',
      requestIdentifier: '',
      checkedAt: expect.stringMatching(/Z$/),
      source: null,
    });
    expect(await trace(f)).toEqual({ rows: 1, asked: 0, checked: 0 });
    await evidence(f, VALID, HOUR, { source: 'vies' });
    const known = await checkVatNumber(f.ctx, { vatNumber: VALID });
    expect(known).toMatchObject({ status: 'valid', source: 'vies' });
    expect(await storedVatCheck(f.db, { vatNumber: VALID, maxAgeDays: 1 })).toEqual(known);
  });

  it('fails only the call when VIES_SOURCE or VIES_URL is bad', async () => {
    const f = await fresh();
    vi.stubEnv('VIES_SOURCE', 'nonsense');
    await expect(checkVatNumber(f.ctx, { vatNumber: VALID })).rejects.toThrow(/VIES_SOURCE/);
    vi.stubEnv('VIES_SOURCE', 'vies');
    vi.stubEnv('VIES_URL', 'ftp://example.test');
    await expect(checkVatNumber(f.ctx, { vatNumber: VALID })).rejects.toThrow(/VIES_URL/);
    expect(await trace(f)).toEqual({ rows: 0, asked: 0, checked: 0 });
    vi.stubEnv('VIES_SOURCE', 'fixture');
    expect((await checkVatNumber(f.ctx, { vatNumber: VALID })).status).toBe('valid');
  });

  it('stores hostile text as plain text: no NUL, no half pair, cut to length', async () => {
    const f = await fresh();
    const hostile = adapter({
      answer: () => ({
        name: `a\u0000b\uD800c\uDC00'); drop table x; --${'\u{1F600}'.repeat(600)}`,
        address: `<script>\u0000${'z'.repeat(2000)}`,
        requestIdentifier: 'R\u00001',
      }),
    });
    const check = await checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: hostile });
    expect(check.name.startsWith("abc'); drop table x; --\u{1F600}")).toBe(true);
    expect([...check.name]).toHaveLength(500);
    expect(check.address).toBe(`<script>${'z'.repeat(992)}`);
    expect(check.requestIdentifier).toBe('R1');
    expect(await vatHistory(f.db, VALID)).toEqual([check]);
  });

  it('puts no number, name or address in an audit row, an event or a log line', async () => {
    const f = await fresh();
    const legalEntityId = await entity(f);
    const written: string[] = [];
    const capture = (...args: unknown[]) => {
      written.push(args.map(String).join(' '));
    };
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation(capture);
    }
    const answer = () => ({ name: 'Anna Persson', address: 'Storgatan 1' });
    const requester = { legalEntityId };
    for (const vatNumber of ['SE811228987401', DOWN]) {
      await checkVatNumber(f.ctx, { vatNumber, requester }, { adapter: adapter({ answer }) });
    }
    const failing = adapter({ answer: () => ({ ...answer(), checkedAt: 'no time' }) });
    await refusalOf(checkVatNumber(f.ctx, { vatNumber: VALID, requester }, { adapter: failing }));

    const audit = await run<{ action: string; object_kind: string; detail: object }>(
      'admin',
      f,
      `select a.action, a.object_kind, a.object_id::text as object_id, a.detail
         from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where a.action like 'finance.vat.%' order by a.id`,
    );
    const events = await run<{ topic: string; payload: object }>(
      'admin',
      f,
      `select o.topic, o.payload
         from (select * from tenant.outbox union all select * from tenant.outbox_v2) o
        where o.topic like 'finance.vat.%' order by o.id`,
    );
    const [check] = await run('admin', f, 'select id::text as id from tenant.tax_vat_checks');
    const detail = { id: check?.id, country: 'SE', legalEntityId };
    expect(audit.map((a) => a.action)).toEqual([
      'finance.vat.asked',
      'finance.vat.checked',
      'finance.vat.asked',
      'finance.vat.asked',
    ]);
    expect(audit[0]).toMatchObject({ object_kind: 'vat_check', object_id: check?.id, detail });
    expect(audit[1]?.detail).toEqual({ ...detail, status: 'invalid' });
    expect(events.map((e) => e.payload)).toEqual(audit.map((a) => a.detail));
    const all = JSON.stringify([audit, events, written]);
    for (const secret of [
      '811228987401',
      '000123456',
      '123456788',
      '556677889901',
      'Persson',
      'Storgatan',
    ]) {
      expect(all, secret).not.toContain(secret);
    }
  });
});

describe('two tenants', () => {
  it("never answers with the other's check and never counts the other's calls", async () => {
    const limits = { [VAT_CHECKS_LIMIT_KEY]: 1 };
    const [a, b] = [await fresh(limits), await fresh(limits)];
    const vies = adapter();
    const ask = (f: Fixture) => checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter: vies });
    await ask(b);
    expect(await storedVatCheck(a.db, { vatNumber: VALID, maxAgeDays: 365 })).toBeNull();
    expect(await vatHistory(a.db, VALID)).toEqual([]);
    await ask(a);
    expect(vies.calls).toHaveLength(2);
    expect(await trace(a)).toEqual({ rows: 1, asked: 1, checked: 1 });
    expect(await trace(b)).toEqual({ rows: 1, asked: 1, checked: 1 });
  });
});
