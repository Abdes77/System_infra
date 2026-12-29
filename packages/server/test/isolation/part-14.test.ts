// K1, part 14 (docs/design/part-14.md section 5). Cases 4 and 5 (after case 2, on the same
// world): `money.entities.update`, `setArchived` and `setDefault` in A with B's entity id are
// NOT_FOUND and leave B's row as it was; `money.context` and `money.entities.list` in A name no
// entity of B. Case 8 and the list part of case 6 (same world): `money.rates.remove` in A with B's
// key is NOT_FOUND and B's row is unchanged; B's manual USD to SEK rate of 99 never appears in A's
// `money.rates.list` or `money.rates.table`, and A's `records.totals` with `convert` on B's day of
// that rate uses A's own rate (T14ES10; A's shared type gets a money field for it). Case 7 (same world, a fake platform): the rate source asked for A, then for
// B, and in the reverse order, in one process: B's answer is the reference rate, never A's manual
// rate, and the cache shared by both sources names no tenant. Case 9 (at the very end): the online step
// 1415_money_default_entity, run for fresh tenants A and B, writes one entity per tenant in its own
// tenant, and nothing on a second run. Case 3 (the describe before case 14): the three money
// tables have row factories and the table-driven suite lists them. Case 14 (after case 3): the same
// for `country_pack_entities`, the country pack applied to each entity (T14KS01). Cases 15 to 17
// (after case 7, same world, on the shipped packs): `money.packs.status` and `money.packs.apply` in A
// with B's entity id are the NOT_FOUND of an unknown id and leave B's rows as they were; the pack B
// applied is in none of A's answers, and `list` and `defaults` answer both tenants the same; an
// applier run for A and B at the same time gets the caller's transaction only (T14KS03).
// Case 2 (at the end): the cron job
// `money-rates-fetch`, run with tenant A's id, writes nothing of A or B and nothing that names a
// tenant. Case 1: the reference rates, as the client
// role. A second put of a stored day changes nothing; each batch of the inputs is refused whole
// with INVALID_BATCH and stores nothing; the table itself refuses every verb (42501). The inputs
// are in packages/server/test/isolation-inputs/money.ts. Case 10 (same world, with a
// `legalEntity` field in A, between cases 14 and 9): `records.create` and `records.update` in A with B's
// entity id are VALIDATION `unknown_entity`, the answer for a random id, and write nothing. Case 11
// (same world): a CSV import in A with B's entity code or id, in the request, its dry run and the
// job `records.import`, is the row error `unknown_entity` of a random value and writes no record.
// Case 1 owns the codes QB? and the weekdays 75 to 100 days back: before and after, the migrator deletes
// its codes on any day and every row on a day of its band.
// The cases of one world pass in any order: each reads its own fingerprints of A and B just before
// what it tries and compares them just after, takes the versions it sends from `refresh`, and
// what a case leaves behind (a field, a record, an entity, a rate it sets again) no other case reads.
import './faults.ts';
import { readFileSync } from 'node:fs';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { type FxRateItem, type PlatformApi, PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { getEntity, listEntities } from '@erp/records/entities';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnlineStepContext } from '../../../db/src/contract.ts';
import { loadSteps } from '../../../db/src/online.ts';
import { tenantDbFor } from '../../../db/src/tenant-db.ts';
import { heldConn } from '../../../db/test/held-conn.ts';
import { fxAdapter } from '../../src/adapters/fx.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { fxFetchJob, fxFetchMemory } from '../../src/money/fx-fetch.ts';
import {
  clearReferenceRateCache,
  rateSourceFor,
  referenceRateCacheEntries,
} from '../../src/money/rates.ts';
import {
  type PackApplier,
  type PackApplierContext,
  packAppliers,
  usePackAppliersForTests,
} from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import {
  addEntityField,
  CASE_ENTITIES,
  companyImport,
  ENTITY_FIELD_KEY,
  FX_BAND,
  FX_FETCH_BUDGET_MS,
  FX_STORED,
  type FxDays,
  fxDays,
  fxRefusals,
  fxTableStatements,
  fxValidItem,
  shiftDay,
  UNKNOWN_CODE,
} from '../isolation-inputs/money.ts';
import { fakePlatform } from '../money/fakes.ts';
import { entitiesOf, entityAuditOf, entityOutboxOf } from '../online/support.ts';
import { callAs } from './api.ts';
import { tenantRows } from './registry.ts';
import { changed, createWorld, fingerprint, leaksOf, refresh, type World } from './world.ts';

/** Kept open between the reads that case 1 repeats around every refusal. */
const platformConn = heldConn('migrator', 'platform');
const migrator = (text: string, params: unknown[] = []) =>
  platformConn.run((c) => c.query(text, params));
const asClient = platformApi('client');
const seedActor = { userId: null, staffId: null, requestId: 'k1-part-14-seed' };
const app = testApp();
/** One world for every case that needs one (2, 4 to 8, 10, 11 and 15 to 17), built once. */
let built: Promise<World> | undefined;
const theWorld = (): Promise<World> => {
  built ??= createWorld(app);
  return built;
};
const OWN_ROWS = `
  select x.provider, x.day::text as day, x.base, x.currency, x.rate::text as rate,
         x.fetched_at::text as fetched_at
    from platform.fx_rates x where x.currency like 'QB_' order by x.day, x.currency`;

let today = '';
let days: FxDays;
const cleanUp = () =>
  migrator(
    `delete from platform.fx_rates x where x.currency like 'QB_' or x.day between $1 and $2`,
    [shiftDay(today, -FX_BAND.from), shiftDay(today, -FX_BAND.to)],
  );

beforeAll(async () => {
  const [row] = await migrator(`select (now() at time zone 'utc')::date::text as today`);
  today = String(row?.today);
  days = fxDays(today);
  await cleanUp();
  const stored = { day: days.stored, ...FX_STORED };
  expect(await asClient.fx_rates_put('ecb', [stored])).toBe(1);
});
afterAll(cleanUp);

describe('part 14: reference rates as the client role', () => {
  // Every case starts from the one stored row, also after the control stored its own.
  beforeEach(() =>
    migrator('delete from platform.fx_rates x where x.currency = $1', [fxValidItem(days).currency]),
  );

  it('part 14 case 1: a second put of a stored day returns 0 and the row is unchanged', async () => {
    const before = await migrator(OWN_ROWS);
    expect(before.map((r) => [r.day, r.currency, r.rate])).toEqual([
      [days.stored, 'QBA', '1.500000000000'],
    ]);
    const again = { day: days.stored, currency: FX_STORED.currency, rate: '1.6' };
    expect(await asClient.fx_rates_put('ecb', [again])).toBe(0);
    expect(await migrator(OWN_ROWS)).toEqual(before);
  });

  it.each(fxRefusals.map((r) => [r.name, r] as const))(
    'part 14 case 1: %s is INVALID_BATCH and stores nothing',
    async (_name, refusal) => {
      const before = await migrator(OWN_ROWS);
      const code = await asClient
        .fx_rates_put(refusal.provider as 'ecb', refusal.batch(days) as FxRateItem[])
        .then(
          () => 'resolved',
          (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
        );
      expect(code).toBe('INVALID_BATCH');
      expect(await migrator(OWN_ROWS)).toEqual(before);
    },
  );

  it('part 14 case 1: the valid item of those batches alone is stored (the control)', async () => {
    const item = fxValidItem(days);
    try {
      expect(await asClient.fx_rates_put('ecb', [item])).toBe(1);
    } finally {
      // Gone again: with it stored, another case could not see that a refused batch stored it.
      await migrator(`delete from platform.fx_rates x where x.currency = $1`, [item.currency]);
    }
  });

  it.each(fxTableStatements)(
    'part 14 case 1: the client role is refused on platform.fx_rates (42501): %s',
    async (statement) => {
      const before = await migrator(OWN_ROWS);
      const code = await withConn('client', 'platform', (c) => c.query(statement)).then(
        () => 'accepted',
        (e: { code?: unknown }) => String(e.code),
      );
      expect(code).toBe('42501');
      expect(await migrator(OWN_ROWS)).toEqual(before);
    },
  );
});

describe('part 14: the hourly fetch run with a tenant id', () => {
  let w: World;
  beforeAll(async () => {
    w = await theWorld();
  }, 180_000);

  it('part 14 case 2: money-rates-fetch run with A writes nothing of A or B and names no tenant', async () => {
    const beforeA = await fingerprint(w.a);
    const beforeB = await fingerprint(w.b);

    // The real platform functions, except the cursor: other files run the cron job in the same
    // hour and share the real one, so this run keeps its own in memory.
    const real = platformApi();
    const cursors = new Map<string, string>();
    const recorded: { method: string; args: unknown[] }[] = [];
    const platform: PlatformApi = {
      ...real,
      fx_rates_on: (provider, day) => real.fx_rates_on(provider, day),
      fx_rates_put: (provider, batch) => {
        recorded.push({ method: 'fx_rates_put', args: structuredClone([provider, batch]) });
        return real.fx_rates_put(provider, batch);
      },
      job_cursor_get: async (name) => cursors.get(name) ?? null,
      job_cursor_set: async (name, cursor) => {
        recorded.push({ method: 'job_cursor_set', args: [name, cursor] });
        cursors.set(name, cursor);
      },
    };
    const adapter = fxAdapter({ FX_SOURCE: 'fixture' });
    if (!adapter) throw new Error('the fixture adapter is null');
    const fixtureDays = await adapter.recent();

    const info = vi.spyOn(console, 'info');
    const error = vi.spyOn(console, 'error');
    try {
      const job = fxFetchJob({ adapter, platform, memory: fxFetchMemory() });
      await job.run(w.a.ids.tenantId, {
        remainingMs: () => FX_FETCH_BUDGET_MS,
        expired: () => false,
      });
    } finally {
      info.mockRestore();
      error.mockRestore();
    }
    const logged = [...info.mock.calls, ...error.mock.calls];

    expect(changed(beforeA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(changed(beforeB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    const rows = await migrator(
      `select x::text as row from platform.fx_rates x
        where x.provider = 'ecb' and x.day = any($1::date[]) order by x.day, x.currency`,
      [fixtureDays.map((d) => d.day)],
    );
    for (const tenant of [w.a, w.b]) {
      expect(leaksOf(recorded, tenant), 'the recorded calls').toEqual([]);
      expect(leaksOf(rows, tenant), 'the rows of the fixture days').toEqual([]);
      expect(leaksOf(logged, tenant), 'the log lines').toEqual([]);
    }
    expect(JSON.stringify([recorded, logged])).not.toContain(w.a.ids.tenantId);

    // The control: the job did store the fixture's items (or said it stored days).
    const fixtureItems = new Set(
      fixtureDays.flatMap((d) => d.rates.map((r) => `${d.day} ${r.currency} ${r.rate}`)),
    );
    const putFixture = recorded.some(
      (c) =>
        c.method === 'fx_rates_put' &&
        (c.args[1] as FxRateItem[]).length > 0 &&
        (c.args[1] as FxRateItem[]).every((i) =>
          fixtureItems.has(`${i.day} ${i.currency} ${i.rate}`),
        ),
    );
    const fetched = logged.some(
      ([event, data]) => event === 'fx.fetch' && Number((data as { days?: number })?.days) >= 1,
    );
    expect(putFixture || fetched, 'the job stored the fixture rates').toBe(true);
    expect(rows.length).toBeGreaterThanOrEqual(30);
  });
});

describe('part 14: the entity procedures with ids of another tenant', () => {
  let w: World;
  beforeAll(async () => {
    w = await theWorld();
  }, 180_000);

  /** A call as A's owner on A's host. */
  const asA = (path: string, input?: unknown) =>
    callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, path, input);
  /** B's entity row as the record package reads it, in B. */
  const entityOfB = () => getEntity(w.b.db, w.b.ids.entityId);

  const swapped: [
    string,
    (ids: World['b']['ids']) => unknown,
    (ids: World['a']['ids']) => unknown,
  ][] = [
    [
      'money.entities.update',
      (b) => ({
        id: b.entityId,
        expectedVersion: b.entityVersion,
        patch: { name: 'k1 taken over', baseCurrency: 'SEK', vatNumber: 'K1K1K1' },
      }),
      (a) => ({ id: a.entityId, expectedVersion: a.entityVersion, patch: { legalName: 'k1 own' } }),
    ],
    [
      'money.entities.setArchived',
      (b) => ({ id: b.entityId, archived: true }),
      (a) => ({ id: a.entityId, archived: false }),
    ],
    ['money.entities.setDefault', (b) => ({ id: b.entityId }), (a) => ({ id: a.entityId })],
  ];

  it.each(swapped)(
    "part 14 case 4: %s in A with B's entity id is NOT_FOUND and B's row is unchanged",
    async (path, withB, withA) => {
      await refresh(w.a);
      await refresh(w.b);
      const before = await fingerprint(w.b);
      const rowBefore = await entityOfB();
      expect(rowBefore?.id).toBe(w.b.ids.entityId);

      const input = withB(w.b.ids);
      const answer = await asA(path, input);
      expect(answer.status, JSON.stringify(answer.data)).toBe(404);
      expect((answer.data as { code?: string }).code).toBe('NOT_FOUND');
      expect(leaksOf(answer.data, w.b, [w.b.ids.entityId])).toEqual([]);

      expect(await entityOfB(), "B's entity row").toEqual(rowBefore);
      expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

      // The control: the same procedure with A's own entity is answered, so the refusal above is
      // the tenant boundary's and not the input's.
      const own = await asA(path, withA(w.a.ids));
      expect(own.status, JSON.stringify(own.data)).toBe(200);
      expect((own.data as { id?: string }).id).toBe(w.a.ids.entityId);
    },
  );

  it.each(['money.context', 'money.entities.list'])(
    'part 14 case 5: %s in A names no entity of B',
    async (path) => {
      const answer = await asA(path);
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      expect(leaksOf(answer.data, w.b), 'B in the answer').toEqual([]);
      const text = JSON.stringify(answer.data);
      expect(text).not.toContain(w.b.ids.entityId);
      expect(text).not.toContain(w.b.sentinel);
      // The control: A's own entity is there, by id and by its name.
      const entities = (answer.data as { entities: { id: string; name: string }[] }).entities;
      expect(entities.map((e) => e.id)).toContain(w.a.ids.entityId);
      expect(entities.find((e) => e.id === w.a.ids.entityId)?.name).toBe(`${w.a.sentinel} entity`);
      expect(entities.every((e) => !e.name.includes(w.b.sentinel))).toBe(true);
    },
  );
});

describe('part 14: the manual rates with keys of another tenant', () => {
  let w: World;
  beforeAll(async () => {
    w = await theWorld();
  }, 180_000);

  const asA = (path: string, input?: unknown) =>
    callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, path, input);
  /** B's manual rates as the migrator reads them in B. */
  const ratesOfB = () =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.b.ids.tenantId]);
      const rows = await c.query(
        `select x::text as row from tenant.exchange_rates x order by x.rate_type, x.base, x.quote, x.day`,
      );
      await c.query('commit');
      return rows;
    });

  it("part 14 case 8: money.rates.remove in A with B's key is NOT_FOUND and B's row is unchanged", async () => {
    const before = await fingerprint(w.b);
    const rowsBefore = await ratesOfB();
    expect(rowsBefore.length, "B's manual rate").toBe(1);
    const keyOfB = { base: 'USD', quote: 'SEK', day: w.b.ids.manualRateDay };
    expect(w.b.ids.manualRateDay).not.toBe(w.a.ids.manualRateDay);

    for (const input of [keyOfB, { ...keyOfB, rateType: 'spot' }]) {
      const answer = await asA('money.rates.remove', input);
      expect(answer.status, JSON.stringify(answer.data)).toBe(404);
      expect((answer.data as { code?: string }).code).toBe('NOT_FOUND');
      expect(leaksOf(answer.data, w.b)).toEqual([]);
    }
    // The same answer as for a key no tenant has.
    const none = await asA('money.rates.remove', { ...keyOfB, day: '1999-09-09' });
    expect(none.status).toBe(404);
    expect(none.data).toEqual((await asA('money.rates.remove', keyOfB)).data);

    expect(await ratesOfB(), "B's rows").toEqual(rowsBefore);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The control: A's own key is removed (and set again for the other cases).
    const ownKey = { base: 'USD', quote: 'SEK', day: w.a.ids.manualRateDay };
    const own = await asA('money.rates.remove', ownKey);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data).toEqual({ rateType: 'spot', ...ownKey });
    const back = await asA('money.rates.set', { ...ownKey, rate: '10.5' });
    expect(back.status, JSON.stringify(back.data)).toBe(200);
  });

  it("part 14 case 6 (list): B's manual USD to SEK rate of 99 never appears in A's money.rates.list", async () => {
    const queries: unknown[] = [
      undefined,
      { base: 'USD', quote: 'SEK' },
      { base: 'USD', quote: 'SEK', from: w.b.ids.manualRateDay, to: w.b.ids.manualRateDay },
      { rateType: 'spot', limit: 200 },
    ];
    for (const input of queries) {
      const answer = await asA('money.rates.list', input);
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      const { rates } = answer.data as { rates: { rate: string; day: string; note: string }[] };
      expect(leaksOf(answer.data, w.b), 'B in the answer').toEqual([]);
      expect(rates.some((r) => r.rate === '99')).toBe(false);
      expect(rates.some((r) => r.day === w.b.ids.manualRateDay)).toBe(false);
    }
    // The control: A's own rate is listed, and B's rate of 99 is there for B.
    const own = await asA('money.rates.list', { base: 'USD', quote: 'SEK' });
    expect((own.data as { rates: { day: string; rate: string }[] }).rates).toContainEqual(
      expect.objectContaining({ day: w.a.ids.manualRateDay, rate: '10.5' }),
    );
    const asB = await callAs(
      app,
      { host: w.b.ids.host, cookie: w.b.owner.cookie },
      'money.rates.list',
      { base: 'USD', quote: 'SEK' },
    );
    expect((asB.data as { rates: { rate: string }[] }).rates.map((r) => r.rate)).toEqual(['99']);
  });

  it("part 14 case 6 (table): B's manual USD to SEK rate of 99 never appears in A's money.rates.table", async () => {
    // A day before A's own rate (2026-01-05), so A has no manual USD/SEK rate on or before it.
    const day = '2025-11-03';
    expect(day < w.a.ids.manualRateDay).toBe(true);
    const asB = (path: string, input?: unknown) =>
      callAs(app, { host: w.b.ids.host, cookie: w.b.owner.cookie }, path, input);
    const key = { base: 'USD', quote: 'SEK', day };
    // The world's tenants have no currency list (USD only): SEK becomes usable in both, and the
    // lists are emptied again at the end.
    const asBoth = [asA, asB];
    for (const as of asBoth) {
      const usable = await as('money.currencies.set', { codes: ['USD', 'SEK'] });
      expect(usable.status, JSON.stringify(usable.data)).toBe(200);
    }
    const set = await asB('money.rates.set', { ...key, rate: '99' });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    type Table = {
      rates: Record<string, { rate: string; day: string; source: string }>;
      missing: string[];
    };
    try {
      const mine = await asA('money.rates.table', { base: 'USD', day });
      expect(mine.status, JSON.stringify(mine.data)).toBe(200);
      const table = mine.data as Table;
      expect(leaksOf(mine.data, w.b), 'B in the answer').toEqual([]);
      for (const row of Object.values(table.rates)) {
        expect(row.rate).not.toBe('99');
      }
      // SEK is usable in A; its rate is the reference rate or none, never B's manual one.
      expect(table.rates.SEK?.source).not.toBe('manual');
      expect(table.rates.SEK?.rate).not.toBe('99');
      // The control: B's own table holds its manual rate (1 SEK = 1/99 USD) for that day.
      const own = await asB('money.rates.table', { base: 'USD', day });
      expect(own.status, JSON.stringify(own.data)).toBe(200);
      expect((own.data as Table).rates.SEK).toMatchObject({ source: 'manual', day });
      expect(table.rates.SEK?.rate).not.toBe((own.data as Table).rates.SEK?.rate);
      // And A's table on its own day shows A's rate (1 SEK = 1/10.5 USD), not B's.
      const later = await asA('money.rates.table', { base: 'USD', day: w.b.ids.manualRateDay });
      expect((later.data as Table).rates.SEK).toMatchObject({
        source: 'manual',
        day: w.a.ids.manualRateDay,
      });
      expect((later.data as Table).rates.SEK?.rate).not.toBe((own.data as Table).rates.SEK?.rate);
    } finally {
      const removed = await asB('money.rates.remove', key);
      expect(removed.status, JSON.stringify(removed.data)).toBe(200);
      for (const as of asBoth) {
        const emptied = await as('money.currencies.set', { codes: [] });
        expect(emptied.status, JSON.stringify(emptied.data)).toBe(200);
      }
    }
  });

  it("part 14 case 6 (totals): B's manual USD to SEK rate of 99 is never used by A's converted totals of that day", async () => {
    // A's shared type gets a money field (published in A only) and two records: 10.00 USD and
    // 5.00 SEK. A's own USD to SEK rate is 10.5 on 2026-01-05; B's is 99 on 2026-01-06.
    const day = w.b.ids.manualRateDay;
    expect(day > w.a.ids.manualRateDay).toBe(true);
    const fieldId = newId();
    const draft = await getDraft(w.a.db);
    const view = await applyDraftOps(w.a.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: fieldId,
            kind: 'field',
            key: 'x_k1_money',
            body: {
              typeId: w.a.ids.sharedTypeId,
              type: 'money',
              name: { en: 'x_k1_money' },
              order: 92,
            },
          },
        },
      ] as never,
    });
    const versions = await listVersions(w.a.db);
    await publish(w.a.db, seedActor, {
      baseVersion: Math.max(...versions.map((v) => v.version)),
      expectedRev: view.rev,
    });
    const published = (await defaultSchemaOf(w.a.ids.tenantId)).types
      .find((t) => t.id === w.a.ids.sharedTypeId)
      ?.fields.find((f) => f.key === 'x_k1_money');
    expect(published?.type, 'the money field of A').toBe('money');
    const money = published?.id as string;
    // The field is new: only the two records made here have a value in it.
    const typeId = w.a.ids.sharedTypeId;
    for (const value of [
      { amount: 1000, currency: 'USD' },
      { amount: 500, currency: 'SEK' },
    ]) {
      const made = await asA('records.create', {
        typeId,
        values: { [w.a.ids.nameFieldId]: 'k1 money', [money]: value },
      });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
    }
    type Totals = {
      groups: { values: { currency: string; amount: number }[][] }[];
      conversion: {
        rates: Record<string, { rate: string; day: string; source: string }>;
        missing: string[];
      };
    };
    const totals = (currency: string) =>
      asA('records.totals', {
        typeId,
        measures: [{ fn: 'sum', field: money }],
        convert: { currency, day },
      });

    const toSek = await totals('SEK');
    expect(toSek.status, JSON.stringify(toSek.data)).toBe(200);
    expect(leaksOf(toSek.data, w.b), 'B in the answer').toEqual([]);
    const sek = toSek.data as Totals;
    // 10.00 USD at A's 10.5 is 105.00 SEK, plus 5.00 SEK; at B's 99 it would be 995.00 SEK.
    expect(sek.groups[0]?.values[0]).toEqual([{ currency: 'SEK', amount: 11_000 }]);
    expect(sek.conversion.rates.USD).toMatchObject({
      rate: '10.5',
      day: w.a.ids.manualRateDay,
      source: 'manual',
    });
    expect(sek.conversion.day).toBe(day);
    expect(JSON.stringify(sek.conversion.rates)).not.toContain('99');
    expect(JSON.stringify(sek.conversion.rates)).not.toContain(day);

    const toUsd = await totals('USD');
    expect(toUsd.status, JSON.stringify(toUsd.data)).toBe(200);
    expect(leaksOf(toUsd.data, w.b), 'B in the answer').toEqual([]);
    const usd = toUsd.data as Totals;
    // 5.00 SEK at 1 / 10.5 is 0.48 USD (0.476…), plus 10.00 USD; at 1 / 99 it would be 0.05.
    expect(usd.groups[0]?.values[0]).toEqual([{ currency: 'USD', amount: 1048 }]);
    expect(usd.conversion.rates.SEK).toMatchObject({
      day: w.a.ids.manualRateDay,
      source: 'manual',
    });
    expect(usd.conversion.rates.SEK?.rate.startsWith('0.0952380952')).toBe(true);

    // The control: B's rate of 99 on that day is there for B.
    const ofB = await callAs(
      app,
      { host: w.b.ids.host, cookie: w.b.owner.cookie },
      'money.rates.list',
      { base: 'USD', quote: 'SEK', from: day, to: day },
    );
    expect((ofB.data as { rates: { rate: string; day: string }[] }).rates).toEqual([
      expect.objectContaining({ rate: '99', day }),
    ]);
  });
});

describe('part 14: the rate source of two tenants in one process', () => {
  let w: World;
  beforeAll(async () => {
    w = await theWorld();
  }, 180_000);

  /** 1.0923 USD and 11.4205 SEK per EUR: USD to SEK crossed is neither A's 10.5 nor B's 99. */
  const REFERENCE = '10.45546095395';
  const platformWithRates = (day: string) => {
    const fake = fakePlatform();
    fake.seed(day, [
      { currency: 'SEK', rate: '11.4205' },
      { currency: 'USD', rate: '1.0923' },
    ]);
    return fake;
  };

  it.each([
    ['A, then B', ['a', 'b']],
    ['B, then A', ['b', 'a']],
  ] as const)(
    "part 14 case 7: the rate source asked for %s: B's answer is the reference rate, never A's manual rate",
    async (_order, order) => {
      clearReferenceRateCache();
      // A's rate of 10.5 is on its day; B's own rate of 99 is a day later, so on A's day B has no
      // manual rate and only the reference rate (or a leak of A's) could answer.
      const day = w.a.ids.manualRateDay;
      expect(w.b.ids.manualRateDay > day).toBe(true);
      const fake = platformWithRates(day);
      const query = { from: 'USD', to: 'SEK', day };
      const answers: Record<string, unknown> = {};
      for (const who of order) {
        const tenant = who === 'a' ? w.a : w.b;
        answers[who] = await rateSourceFor(tenant.ids.tenantId, { platform: fake.api }).rateOn(
          query,
        );
      }
      expect(answers.a, "A's own manual rate").toEqual({
        rate: '10.5',
        day,
        source: 'manual',
        stale: false,
      });
      expect(answers.b, 'the reference rate for B').toEqual({
        rate: REFERENCE,
        day,
        source: 'ecb',
        stale: false,
      });
      // Both sources used the one cache of this platform: one platform call for the day.
      expect(fake.count('fx_rates_on')).toBe(1);
      const entries = referenceRateCacheEntries(fake.api);
      expect(entries.map((e) => e.key)).toEqual([`ecb|${day}`]);
      const text = JSON.stringify(entries);
      for (const tenant of [w.a, w.b]) {
        expect(leaksOf(entries, tenant), 'the cache').toEqual([]);
        expect(text).not.toContain(tenant.ids.tenantId);
      }
      expect(text).not.toContain('10.5');
      expect(text).not.toContain('"99"');
      expect(referenceRateCacheEntries(), 'the process-wide cache').toEqual([]);

      // The control: on its own day B answers with its own rate of 99, and A still with 10.5.
      const later = { ...query, day: w.b.ids.manualRateDay };
      expect(
        await rateSourceFor(w.b.ids.tenantId, { platform: fake.api }).rateOn(later),
      ).toMatchObject({ rate: '99', source: 'manual' });
      expect(
        await rateSourceFor(w.a.ids.tenantId, { platform: fake.api }).rateOn(later),
      ).toMatchObject({ rate: '10.5', source: 'manual', day });
    },
  );
});

describe('part 14: the country packs of two tenants', () => {
  let w: World;
  beforeAll(async () => {
    w = await theWorld();
    await Promise.all([inSweden(w.a), inSweden(w.b)]);
  }, 180_000);
  // Every installed part but the chart of T18L: it writes about a hundred records with an event each,
  // whose jobs would be waiting in the queue of A when the import cases below run theirs. That an
  // install of the chart touches its own tenant only is a case of
  // packages/server/test/ledger/accounts.test.ts.
  beforeEach(() => usePackAppliersForTests(packAppliers().filter(({ part }) => part !== 'chart')));
  afterEach(() => usePackAppliersForTests(null));

  type Side = World['a'];
  const as = (side: Side, path: string, input?: unknown) =>
    callAs(app, { host: side.ids.host, cookie: side.owner.cookie }, path, input);
  const answered = async <T>(side: Side, path: string, input?: unknown): Promise<T> => {
    const answer = await as(side, path, input);
    expect(answer.status, `${path} ${JSON.stringify(answer.data)}`).toBe(200);
    return answer.data as T;
  };
  /** Puts the tenant's entity in Sweden, which has a shipped pack; no case changes it after. */
  const inSweden = async (side: Side) => {
    await refresh(side);
    const { entityId: id, entityVersion: expectedVersion } = side.ids;
    const patch = { country: 'SE' };
    await answered(side, 'money.entities.update', { id, expectedVersion, patch });
  };
  const apply = (side: Side) =>
    answered<{ legalEntityId: string; parts: Record<string, string> }>(side, 'money.packs.apply', {
      legalEntityId: side.ids.entityId,
    });
  interface Status {
    legalEntityId: string;
    status: string;
    applied: { parts: Record<string, string> } | null;
    rowVersion: number;
  }

  it("part 14 case 15: money.packs.status and apply in A with B's entity id are the NOT_FOUND of an unknown id, and B's rows stay the same", async () => {
    await apply(w.b);
    const before = await fingerprint(w.b);

    const idOfB = w.b.ids.entityId;
    for (const [path, more] of [
      ['money.packs.status', {}],
      ['money.packs.apply', {}],
      ['money.packs.apply', { expectedVersion: 0 }],
      ['money.packs.apply', { expectedVersion: 1 }],
    ] as const) {
      const unknown = await as(w.a, path, { legalEntityId: newId(), ...more });
      expect(unknown.status, path).toBe(404);
      expect((unknown.data as { code?: string }).code).toBe('NOT_FOUND');
      for (const legalEntityId of [idOfB, idOfB.toUpperCase()]) {
        const answer = await as(w.a, path, { legalEntityId, ...more });
        expect(answer, `${path} ${JSON.stringify(more)}`).toEqual(unknown);
      }
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The control: with its own entity A is answered, and that changes nothing of B either.
    const { entityId } = w.a.ids;
    expect((await apply(w.a)).legalEntityId).toBe(entityId);
    const own = await answered<Status>(w.a, 'money.packs.status', { legalEntityId: entityId });
    expect(own).toMatchObject({ legalEntityId: entityId, status: 'ready' });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("part 14 case 16: B's applied pack appears in none of A's answers; list and defaults answer both the same and name no tenant", async () => {
    // Only B gets a part of this name, so an answer that holds B's row shows it.
    const part = 'k1_only_b';
    usePackAppliersForTests([{ part, apply: async () => {} }]);
    expect((await apply(w.b)).parts).toHaveProperty(part);
    usePackAppliersForTests([]);

    const ofA = [
      await answered(w.a, 'money.packs.status'),
      await answered(w.a, 'money.packs.status', { legalEntityId: w.a.ids.entityId }),
      await answered(w.a, 'money.packs.list'),
      await answered(w.a, 'money.packs.defaults', { country: 'SE' }),
      await apply(w.a),
      await answered(w.a, 'money.packs.status'),
    ];
    for (const data of ofA) {
      expect(leaksOf(data, w.b), 'B in the answer').toEqual([]);
      const text = JSON.stringify(data);
      expect(text).not.toContain(w.b.ids.entityId);
      expect(text).not.toContain(part);
    }
    expect((ofA[5] as Status).legalEntityId).toBe(w.a.ids.entityId);
    // The control: B's own status holds the part.
    const ofB = await answered<Status>(w.b, 'money.packs.status');
    expect(ofB.legalEntityId).toBe(w.b.ids.entityId);
    expect(ofB.applied?.parts).toHaveProperty(part);

    for (const [path, input] of [
      ['money.packs.list', undefined],
      ['money.packs.list', {}],
      ['money.packs.defaults', { country: 'SE' }],
      ['money.packs.defaults', { country: 'FR' }],
    ] as const) {
      const [a, b] = [await answered(w.a, path, input), await answered(w.b, path, input)];
      expect(a, path).toEqual(b);
      for (const side of [w.a, w.b]) {
        expect(leaksOf(a, side), path).toEqual([]);
        expect(JSON.stringify(a)).not.toContain(side.ids.tenantId);
      }
    }
  });

  it("part 14 case 17: an applier run for A and B at the same time sees only its caller's tenant, and its ctx has no database handle", async () => {
    const sides = [w.a, w.b];
    const entityIds = sides.map((side) => side.ids.entityId);
    interface Seen {
      txTenant: string;
      ctx: PackApplierContext;
      entityId: string;
      session: unknown;
      entities: unknown[];
      written: unknown[];
    }
    const seen: Seen[] = [];
    // Each applier waits until the other tenant's runs too: both transactions are open at once.
    let bothIn = () => {};
    const both = new Promise<void>((resolve) => {
      bothIn = resolve;
    });
    let inside = 0;
    const applier: PackApplier = {
      part: 'k1_probe',
      apply: async (tx, ctx, entity) => {
        inside += 1;
        if (inside === sides.length) bothIn();
        await both;
        const [session] = await tx.query<{ id: string }>(
          `select current_setting('app.tenant_id') as id`,
        );
        // Without a tenant condition on purpose: the transaction itself is what keeps B out.
        const entities = await tx.query<{ tenant_id: string }>(
          'select distinct tenant_id::text as tenant_id from tenant.legal_entities',
        );
        const written = await tx.query<{ id: string }>(
          `update tenant.legal_entities set registration_number = 'k1 ' || tenant_id::text
            where id = any($1::uuid[]) returning id::text as id`,
          [entityIds],
        );
        seen.push({
          txTenant: tx.tenantId,
          ctx,
          entityId: entity.id,
          session: session?.id,
          entities: entities.map((row) => row.tenant_id),
          written: written.map((row) => row.id),
        });
      },
    };
    usePackAppliersForTests([applier]);
    const rows = await Promise.all(sides.map(apply));

    expect(seen).toHaveLength(sides.length);
    for (const [i, side] of sides.entries()) {
      const { tenantId, entityId } = side.ids;
      expect(rows[i]).toMatchObject({ legalEntityId: entityId });
      const own = seen.filter((s) => s.txTenant === tenantId);
      expect(own).toHaveLength(1);
      const [{ ctx, ...rest }] = own as [Seen];
      expect(rest).toEqual({
        txTenant: tenantId,
        entityId,
        session: tenantId,
        entities: [tenantId],
        written: [entityId],
      });
      // Plain data of the caller only: no handle, no function, nothing of the other tenant.
      expect(Object.keys(ctx).sort()).toEqual(['actor', 'appliedVersion', 'limits', 'tenant']);
      expect(structuredClone(ctx), 'plain data, so no handle').toEqual(ctx);
      expect(ctx.tenant.id).toBe(tenantId);
      expect(ctx.actor.userId).toBe(side.ids.ownerId);
      const other = side === w.a ? w.b : w.a;
      expect(leaksOf(ctx, other), 'the other tenant in ctx').toEqual([]);
      const stored = await getEntity(side.db, entityId);
      expect(stored?.registrationNumber).toBe(`k1 ${tenantId}`);
    }
  });
});

describe('part 14: the money tables of the tenant database', () => {
  const MONEY_TABLES = ['legal_entities', 'currencies', 'exchange_rates'];

  it('part 14 case 3: the three tables have row factories, so isolation/tables.test.ts covers them', async () => {
    for (const table of MONEY_TABLES) {
      expect(typeof tenantRows[table], `the row factory of ${table}`).toBe('function');
      const made = tenantRows[table]?.('00000000-0000-4000-8000-000000000000');
      expect(made?.row.tenant_id, table).toBe('00000000-0000-4000-8000-000000000000');
    }
    // The suite reads the catalog (it lists every table of schema tenant that has a factory),
    // so the guard is that the catalog holds the tables and each is protected for it to apply.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [MONEY_TABLES],
      ),
    );
    expect(catalog).toEqual([
      { name: 'currencies', rls: true },
      { name: 'exchange_rates', rls: true },
      { name: 'legal_entities', rls: true },
    ]);
    const suite = readFileSync(new URL('./tables.test.ts', import.meta.url), 'utf8');
    expect(suite).toContain("n.nspname = 'tenant'");
    expect(suite).toContain('tenantRows[name]');
  });
});

describe('part 14: the country pack table of the tenant database', () => {
  it('part 14 case 14: country_pack_entities has a row factory, so isolation/tables.test.ts covers it', async () => {
    const tenantId = newId();
    const made = tenantRows.country_pack_entities?.(tenantId);
    expect(made?.row).toMatchObject({ tenant_id: tenantId, pack_id: 'xa' });
    // As in case 3: the suite reads the catalog, so the table must be there and protected.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p')
            and c.relname = 'country_pack_entities'`,
      ),
    );
    expect(catalog).toEqual([{ rls: true, forced: true }]);
    const suite = readFileSync(new URL('./tables.test.ts', import.meta.url), 'utf8');
    expect(suite).toContain("n.nspname = 'tenant'");
    expect(suite).toContain('tenantRows[name]');
  });
});

/** The tables a refused import job writes: its own row, the audit rows, events and done jobs. */
const IMPORT_BOOKKEEPING = [
  'tenant.audit_log',
  'tenant.imports',
  'tenant.jobs_done',
  'tenant.outbox',
];

describe('part 14: the legalEntity field', () => {
  let w: World;
  /** The `legalEntity` field of A's shared type. */
  const company = newId();
  /** The entities made here: one of A, one of B. */
  let ofA = '';
  let ofB = '';
  /** The key of the name field of A's shared type, a column of case 11's files. */
  let nameKey = '';

  const asA = (path: string, input?: unknown) =>
    callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, path, input);
  const makeEntity = async (t: World['a'], input: object): Promise<string> => {
    const made = await callAs(
      app,
      { host: t.ids.host, cookie: t.owner.cookie },
      'money.entities.create',
      input,
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    return (made.data as { id: string }).id;
  };

  beforeAll(async () => {
    w = await theWorld();
    const draft = await getDraft(w.a.db);
    const view = await applyDraftOps(w.a.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [addEntityField(w.a.ids.sharedTypeId, company)] as never,
    });
    const versions = await listVersions(w.a.db);
    await publish(w.a.db, seedActor, {
      baseVersion: Math.max(...versions.map((v) => v.version)),
      expectedRev: view.rev,
    });
    const fields = (await defaultSchemaOf(w.a.ids.tenantId)).types.find(
      (t) => t.id === w.a.ids.sharedTypeId,
    )?.fields;
    expect(fields?.find((f) => f.id === company)?.type, 'the legalEntity field of A').toBe(
      'legalEntity',
    );
    nameKey = fields?.find((f) => f.id === w.a.ids.nameFieldId)?.key ?? '';
    ofA = await makeEntity(w.a, CASE_ENTITIES.a);
    ofB = await makeEntity(w.b, CASE_ENTITIES.b);
    await grantTenantFeature(w.a.ids.tenantId, 'records.csv');
    // Opening the harness and running what the set-up queued takes seconds: here, not in the first
    // job test of case 11. The cases before that test keep empty registries.
    await importJob();
    resetJobs();
  }, 180_000);
  afterAll(async () => {
    await closeJobsHarness();
    resetJobs();
  });

  /**
   * `call` with B's entity id is the refusal `unknown_entity` on the field, word for word the answer
   * for a random id, with nothing of B in it and nothing written in A or B.
   */
  const refusedAsRandom = async (call: (entityId: string) => ReturnType<typeof asA>) => {
    // The entity is a live one of B, so the refusals below are the tenant boundary's.
    expect((await getEntity(w.b.db, ofB))?.archivedAt).toBeNull();
    const before = { a: await fingerprint(w.a), b: await fingerprint(w.b) };
    const foreign = await call(ofB);
    const random = await call(newId());
    expect(foreign.status, JSON.stringify(foreign.data)).toBe(422);
    expect(foreign.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: company, code: 'unknown_entity' }] },
    });
    expect(foreign).toEqual(random);
    expect(leaksOf(foreign.data, w.b), 'B in the answer').toEqual([]);
    expect(JSON.stringify(foreign.data)).not.toContain(ofB);
    expect(changed(before.a, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(changed(before.b, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  };

  it("part 14 case 10: records.create in A with B's entity id is unknown_entity, as for a random id, and writes nothing", async () => {
    const create = (entityId: string) =>
      asA('records.create', {
        typeId: w.a.ids.sharedTypeId,
        values: { [w.a.ids.nameFieldId]: 'k1 company', [company]: entityId },
      });
    await refusedAsRandom(create);
    // The control: A's own entity is taken.
    const own = await create(ofA);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect((own.data as { values: Record<string, unknown> }).values[company]).toBe(ofA);
  });

  it("part 14 case 10: records.update in A with B's entity id is unknown_entity, as for a random id, and writes nothing", async () => {
    await refresh(w.a);
    const update = (entityId: string) =>
      asA('records.update', {
        typeId: w.a.ids.sharedTypeId,
        id: w.a.ids.recordId,
        expectedVersion: w.a.ids.recordVersion,
        values: { [company]: entityId },
      });
    await refusedAsRandom(update);
    // The control: A's own entity is taken, on the version that is still the stored one.
    const own = await update(ofA);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data).toMatchObject({
      version: w.a.ids.recordVersion + 1,
      values: { [company]: ofA },
    });
  });

  /** B's code (one A does not have) and B's id, each beside a random value of its shape. */
  const foreignCells = async (): Promise<[[string, string], [string, string]]> => {
    const codes = async (t: World['a']) => (await listEntities(t.db)).map((e) => e.code);
    expect(await codes(w.b)).toContain(CASE_ENTITIES.b.code);
    expect(await codes(w.a)).not.toContain(CASE_ENTITIES.b.code);
    expect((await getEntity(w.b.db, ofB))?.archivedAt).toBeNull();
    return [
      [CASE_ENTITIES.b.code, UNKNOWN_CODE],
      [ofB, newId()],
    ];
  };
  const refusedRow = {
    rows: 1,
    created: 0,
    updated: 0,
    failed: 1,
    errors: [{ row: 2, field: ENTITY_FIELD_KEY, message: 'unknown_entity' }],
  };
  /** The companies of A's records that case 11's file made, one entry per record. */
  const importedInA = async () => {
    const res = await asA('records.list', { typeId: w.a.ids.sharedTypeId, limit: 200 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { rows, nextCursor } = res.data as {
      rows: { id: string; values: Record<string, unknown> }[];
      nextCursor: string | null;
    };
    expect(nextCursor, 'every record of the type is on this page').toBeNull();
    return new Map(
      rows
        .filter((r) => r.values[w.a.ids.nameFieldId] === 'k1 company row')
        .map((r) => [r.id, r.values[company]]),
    );
  };

  it("part 14 case 11: records.importCsv and its dry run in A with B's entity code or id answer as for a random value and write nothing", async () => {
    const run = async (cell: string, dryRun: boolean) => {
      const res = await asA('records.importCsv', {
        typeId: w.a.ids.sharedTypeId,
        mode: 'create',
        dryRun,
        csv: companyImport(nameKey, cell),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data;
    };
    const cells = await foreignCells();
    const before = { a: await fingerprint(w.a), b: await fingerprint(w.b) };
    for (const [foreign, random] of cells) {
      for (const dryRun of [true, false]) {
        const answer = await run(foreign, dryRun);
        expect(answer).toEqual({ dryRun, ...refusedRow });
        expect(answer).toEqual(await run(random, dryRun));
        expect(leaksOf(answer, w.b), 'B in the answer').toEqual([]);
      }
    }
    expect(changed(before.a, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(changed(before.b, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    // The control: A's own code writes the row.
    const had = await importedInA();
    expect(await run(CASE_ENTITIES.a.code, false)).toMatchObject({ created: 1, failed: 0 });
    const made = [...(await importedInA())].filter(([id]) => !had.has(id));
    expect(made.map(([, value]) => value)).toEqual([ofA]);
  });

  /**
   * The job `records.import` of A on registries of its own: `run` imports one company cell and gives
   * the finished import's status. What earlier writes of A left queued is done first, so it is not
   * counted by the caller.
   */
  const importJob = async () => {
    resetJobs();
    registerServerJobs();
    const work = () => runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
    const run = async (cell: string) => {
      const started = await asA('records.importStart', {
        typeId: w.a.ids.sharedTypeId,
        mode: 'create',
        csv: companyImport(nameKey, cell),
      });
      expect(started.status, JSON.stringify(started.data)).toBe(200);
      await work();
      const { importId } = started.data as { importId: string };
      const res = await asA('records.importStatus', { importId });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { finishedAt, ...status } = res.data as { finishedAt: string | null };
      expect(finishedAt).not.toBeNull();
      return status;
    };
    await work();
    return run;
  };

  // One test per cell of `foreignCells` and one for the control: five imports in one test come close
  // to the test limit.
  it.each([
    ['code', 0],
    ['id', 1],
  ] as const)(
    "part 14 case 11: the job records.import in A with B's entity %s fails the row as for a random value and writes no record",
    async (_name, cell) => {
      const run = await importJob();
      const [foreign, random] = (await foreignCells())[cell];
      const records = await importedInA();
      const before = { a: await fingerprint(w.a), b: await fingerprint(w.b) };
      const answer = await run(foreign);
      expect(answer).toEqual({ status: 'done', done: 1, ...refusedRow });
      expect(answer).toEqual(await run(random));
      expect(leaksOf(answer, w.b), 'B in the answer').toEqual([]);
      // The imports' own bookkeeping only: no record, history or counter of A.
      expect(changed(before.a, await fingerprint(w.a)), 'what of tenant A changed').toEqual(
        IMPORT_BOOKKEEPING,
      );
      expect(changed(before.b, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
      expect(await importedInA()).toEqual(records);
    },
  );

  it("part 14 case 11: the job records.import in A with A's own entity code writes the row (the control)", async () => {
    const run = await importJob();
    const had = await importedInA();
    expect(await run(CASE_ENTITIES.a.code)).toMatchObject({ created: 1, failed: 0 });
    const made = [...(await importedInA())].filter(([id]) => !had.has(id));
    expect(made.map(([, value]) => value)).toEqual([ofA]);
  });
});

describe('part 14: the online step of the default entity', () => {
  const made: string[] = [];
  afterAll(async () => {
    for (const id of made.splice(0)) await purgeTenant(id);
  });

  it('part 14 case 9: the online step writes one entity per tenant, each with its own tenant id; a second run writes nothing', async () => {
    for (let i = 0; i < 2; i++) made.push((await createTestTenant()).tenantId);
    const [a, b] = [...made].sort() as [string, string];
    const step = (await loadSteps(undefined, '1415_money_default_entity'))[0];
    if (!step) throw new Error('the step 1415_money_default_entity is missing');
    const states: unknown[] = [];
    const context = (): OnlineStepContext => ({
      state: null,
      async saveState(state) {
        states.push(state);
      },
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn) {
        for (const id of [a, b]) await fn(tenantDbFor(id, 'migrator'), id);
      },
    });
    /** Everything of the step in a tenant, read as the migrator inside that tenant. */
    const written = async (tenantId: string) => ({
      entities: await entitiesOf(tenantId),
      audit: await entityAuditOf(tenantId),
      outbox: await entityOutboxOf(tenantId),
    });

    const log = console.log;
    console.log = () => {};
    try {
      await step.run(context());
      const first = { a: await written(a), b: await written(b) };
      for (const [tenantId, other, w] of [
        [a, b, first.a],
        [b, a, first.b],
      ] as const) {
        expect(w.entities, 'one entity, in its own tenant').toEqual([
          expect.objectContaining({ tenant_id: tenantId, code: 'MAIN', is_default: true }),
        ]);
        const entityId = w.entities[0]?.id;
        expect(w.audit).toEqual([
          {
            tenant_id: tenantId,
            action: 'money.entity.create',
            object_id: entityId,
            request_id: 'online:1415_money_default_entity',
          },
        ]);
        expect(w.outbox).toEqual([
          { tenant_id: tenantId, topic: 'money.entity.created', payload: { id: entityId } },
        ]);
        expect(JSON.stringify(w), 'nothing names the other tenant').not.toContain(other);
      }
      expect(first.a.entities[0]?.id).not.toBe(first.b.entities[0]?.id);
      expect(JSON.stringify(first.a)).not.toContain(String(first.b.entities[0]?.id));
      expect(JSON.stringify(first.b)).not.toContain(String(first.a.entities[0]?.id));
      expect(states, 'no tenant failed').toEqual([]);

      await step.run(context());
      expect({ a: await written(a), b: await written(b) }, 'a second run writes nothing').toEqual(
        first,
      );
    } finally {
      console.log = log;
    }
  }, 60_000);
});
