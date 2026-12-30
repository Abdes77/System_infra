// The step `recheck` of the platform's tick (TAB3S05): the cases of both homes for the platform's own
// tests, which tests a run may look at, how many statements 1,000 tests cost, its budget, its audit
// rows, and `recheck` of the two homes of the guard's stories.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { reportTouch, type TestRow } from '@erp/server/experiments';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dying } from '../../../server/test/experiments/faulty-db.ts';
import {
  deletePlatformTests,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import {
  forgetPricedKinds,
  priced,
  pricedKind,
  saveList,
} from '../../../server/test/experiments/priced-kinds.ts';
import {
  type RecheckTeller,
  tellRecheck,
  touchOfC,
} from '../../../server/test/experiments/recheck-cases.ts';
import { readPlatformTest, stopPlatformTest } from '../../src/experiments/index.ts';
import { LATE_MS, leftOf, TICK_MS } from '../../src/experiments/pace.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { experimentsPart } from '../../src/experiments/tick.ts';
import { FLEET_STOP_MARGIN_MS, runFleetTick } from '../../src/fleet/tick.ts';
import { A, B, C, makeKind, saveList as saveWhole, VALUES, version } from './guard/kit.ts';
import { PlatformGuardHome } from './platform-guard-home.ts';
import { TenantGuardHome } from './tenant-guard-home.ts';

const seam = vi.hoisted(() => ({ killing: false, statements: [] as string[], transactions: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...db,
        query: (text: string, params?: unknown[]) => {
          seam.statements.push(text);
          return db.query(text, params);
        },
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) => {
          seam.transactions += 1;
          return db.transaction((tx) => fn(seam.killing ? dying(tx) : tx));
        },
      };
    },
  };
});

const PLENTY = 60_000;
const CHEAP = { price: 700 };
const PREFIX = `tab3s05_${newId().replaceAll('-', '').slice(-10)}`;
const db = authDb('admin');
const plant = async (over: Partial<TestRow>): Promise<string> => {
  const id = newId();
  // It answers open tests only, so the id is given.
  await storedPlatformTest({ id, ...over });
  return id;
};
const read = async (id: string) => (await readPlatformTest(db, id)) as TestRow;
const run = (kinds: readonly string[], over: { now?: Date; left?: () => number } = {}) =>
  recheckStep.run({ now: new Date(), left: () => PLENTY, cursorPrefix: PREFIX, kinds, ...over });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(async () => {
  vi.restoreAllMocks();
  await forgetPricedKinds();
  await deletePlatformTests();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}%`]),
  );
});

describe('the step of the platform', () => {
  const home: RecheckTeller = {
    scope: 'platform',
    plant,
    read,
    events: (id) =>
      db.query(
        `select event, origin, detail from platform.experiment_events
          where test_id = $1::uuid order by (detail ->> 'rev')::int`,
        [id],
      ),
    run: async (kinds, now = new Date()) => {
      vi.mocked(console.error).mockClear();
      await run(kinds, { now });
      return { failed: vi.mocked(console.error).mock.calls.length > 0 };
    },
    stop: (id) =>
      db.transaction((tx) =>
        stopPlatformTest(
          tx,
          id,
          { outcome: 'stopped', code: 'by_hand' },
          { origin: 'staff', staffId: newId() },
        ),
      ),
    touch: (test) => reportTouch({ scope: 'platform' }, touchOfC(test, 'platform'), new Date()),
    killed: async (fn) => {
      seam.killing = true;
      try {
        await fn();
      } finally {
        seam.killing = false;
      }
    },
  };
  tellRecheck(() => home);

  it('leaves one audit row for each move, of no staff member and with codes only', async () => {
    const kind = pricedKind('platform');
    const limitsRev = await saveList(kind, { price_floor: 500 });
    const id = await plant({ kind, limitsRev, versions: priced({}, CHEAP) });
    await saveList(kind, { price_floor: 800 });
    await run([kind]);
    const audits = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select staff_id, action, detail from platform.staff_audit where target = $1 order by id`,
        [`experiment:${id}`],
      ),
    );
    const by = { source: 'auto', origin: 'watch' };
    expect(audits).toMatchObject([
      {
        staff_id: null,
        action: 'experiments.drop',
        detail: { ...by, rev: 3, stage: 2, version: 'b', code: 'price_floor' },
      },
      {
        staff_id: null,
        action: 'experiments.recheck',
        detail: { ...by, rev: 4, limitsRev: limitsRev + 1, dropped: ['b'] },
      },
    ]);
    // The price as a number of its own: the ids of the requests may hold these digits by chance.
    expect(JSON.stringify(audits)).not.toMatch(/ref-1|\b700\b|A test of the platform/);
  });
});

describe('which tests a run looks at', () => {
  async function old(): Promise<{ kind: string; id: string }> {
    const kind = pricedKind('platform');
    const limitsRev = await saveList(kind, { price_floor: 500 });
    const id = await plant({ kind, limitsRev, versions: priced({}, CHEAP) });
    await saveList(kind, { price_floor: 800 });
    return { kind, id };
  }
  const tick = (over: Partial<Parameters<typeof runFleetTick>[0]>) =>
    runFleetTick({
      budgetMs: 20_000,
      cursorPrefix: `${PREFIX}_${newId().slice(-6)}`,
      parts: [experimentsPart({ steps: [recheckStep] })],
      ...over,
    });

  it('with tenants and without kinds: none of the platform, and it asks nothing', async () => {
    const { id } = await old();
    seam.statements.length = 0;
    const { parts } = await tick({ tenantIds: [newId()] });
    expect(parts.experiments).toEqual({ ran: true, units: 0, detail: { recheck: 0 } });
    expect(seam.statements.filter((text) => text.includes('platform.experiments'))).toEqual([]);
    expect(await read(id)).toMatchObject({ rev: 2, limitsRev: 1 });
  });

  it('with kinds: theirs and no others, with tenants or without', async () => {
    const [one, two, other] = [await old(), await old(), await old()];
    const first = await tick({ kinds: [one.kind], tenantIds: [newId()] });
    expect(first.parts.experiments?.detail).toEqual({ recheck: 1 });
    const second = await tick({ kinds: [two.kind] });
    expect(second.parts.experiments?.detail).toEqual({ recheck: 1 });
    expect([(await read(one.id)).rev, (await read(two.id)).rev]).toEqual([4, 4]);
    expect((await read(other.id)).rev).toBe(2);
  });
});

describe('its cost', () => {
  it('one statement when no test has an old revision, three more for 3 old ones of 1,000', async () => {
    const kind = pricedKind('platform');
    await saveList(kind, { price_floor: 500 });
    const limitsRev = await saveList(kind, { price_floor: 800 });
    const versions = priced({}, CHEAP);
    const copy = (id: string, n: number) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.experiments
           select r.* from platform.experiments e
            cross join generate_series(1, $2::int) i
            cross join lateral jsonb_populate_record(null::platform.experiments,
              to_jsonb(e) || jsonb_build_object('id', gen_random_uuid(), 'subject',
                e.subject || ':' || i)) r
            where e.id = $1::uuid`,
          [id, n],
        ),
      );
    await copy(await plant({ kind, versions, limitsRev }), 996);
    seam.statements.length = 0;
    seam.transactions = 0;
    expect(await run([kind])).toEqual({ units: 0 });
    expect([seam.statements.length, seam.transactions]).toEqual([1, 0]);

    await copy(await plant({ kind, versions, limitsRev: limitsRev - 1 }), 2);
    seam.statements.length = 0;
    expect(await run([kind])).toEqual({ units: 3 });
    expect([seam.statements.length, seam.transactions]).toEqual([4, 3]);
    expect(await run([kind])).toEqual({ units: 0 });
  });

  it('begins no test under the margin of the budget, and the next tick goes on', async () => {
    const kind = pricedKind('platform');
    const limitsRev = await saveList(kind, { price_floor: 500 });
    for (let i = 0; i < 3; i += 1) await plant({ kind, limitsRev, versions: priced({}, CHEAP) });
    await saveList(kind, { price_floor: 800 });
    // Asked for once for the kind, then for each test.
    let times = 2;
    const left = () => (times-- > 0 ? PLENTY : FLEET_STOP_MARGIN_MS - 1);
    expect(await run([kind], { left })).toEqual({ units: 1, stopped: 'budget' });
    expect(await run([kind])).toEqual({ units: 2 });
  });

  it('has its share in a full tick, and tests that fail keep neither others nor other kinds from it', async () => {
    let ms = 0;
    const seen: string[] = [];
    /** A test takes 10 ms; the first `broken` of a kind fail in every tick. */
    const planted = async (broken: number) => {
      const kind: string = pricedKind('platform', {
        facts: async (_read, { ref, content }) => {
          if (ref !== 'ref-0') return content as Record<string, number>;
          ms += 10;
          const { no } = content as { no: number };
          seen.push(`${kind}:${no}`);
          if (no < broken) throw new Error('nobody knows');
          return content as Record<string, number>;
        },
      });
      const limitsRev = await saveList(kind, { price_floor: 500 });
      const ids = Array.from({ length: 10 }, () => newId()).sort();
      for (const [no, id] of ids.entries()) {
        const [a, b] = priced({}, {});
        if (!a || !b) throw new Error('two versions');
        const content = { price: 1_000, discount: 0, no };
        await storedPlatformTest({ id, kind, limitsRev, versions: [{ ...a, content }, b] });
      }
      await saveList(kind, { price_floor: 800 });
      return { kind, ids };
    };
    const both = [await planted(8), await planted(8)];
    const cursorPrefix = `${PREFIX}_${newId().slice(-6)}`;
    const fullTick = () => {
      const from = ms;
      const ctx = {
        ...{ now: new Date(), cursorPrefix, kinds: both.map(({ kind }) => kind) },
        left: () => 20_000 - (ms - from),
      };
      leftOf(ctx);
      ms += TICK_MS;
      return recheckStep.run(ctx);
    };
    // The first test and then five more: 50 ms.
    expect(await fullTick()).toEqual({ units: 0, stopped: 'budget' });
    expect(new Set(seen.map((name) => name.split(':')[0])).size).toBe(1);
    expect(seen).toHaveLength(6);
    // The other kind has its turn, though the first is not done.
    expect(await fullTick()).toEqual({ units: 0, stopped: 'budget' });
    expect(new Set(seen.map((name) => name.split(':')[0])).size).toBe(2);
    expect(seen).toHaveLength(12);
    expect(await fullTick()).toMatchObject({ units: 2 });
    expect(await fullTick()).toMatchObject({ units: 2 });
    for (const { ids } of both) {
      const revs = await Promise.all(ids.map(async (id) => (await read(id)).limitsRev));
      expect(revs).toEqual([...Array(8).fill(1), 2, 2]);
    }
  });
});

it('gives way in a tick that something made late, and still checks', async () => {
  let ms = 0;
  let checked = 0;
  const kind = pricedKind('platform', {
    facts: async (_read, { ref, content }) => {
      if (ref === 'ref-0') {
        ms += 10;
        checked += 1;
      }
      return content as Record<string, number>;
    },
  });
  const limitsRev = await saveList(kind, { price_floor: 500 });
  for (let i = 0; i < 8; i += 1) await plant({ kind, limitsRev, versions: priced({}, CHEAP) });
  await saveList(kind, { price_floor: 600 });
  const cursorPrefix = `${PREFIX}_${newId().slice(-6)}`;
  const tickThatTook = async (spent: number) => {
    const from = ms;
    const before = checked;
    const ctx = {
      ...{ now: new Date(), cursorPrefix, kinds: [kind] },
      left: () => 20_000 - (ms - from),
    };
    leftOf(ctx);
    ms += spent;
    const { stopped } = await recheckStep.run(ctx);
    return { checked: checked - before, stopped };
  };
  // The first test asks the budget alone; then 15 ms instead of 50.
  expect(await tickThatTook(LATE_MS + 1_000)).toEqual({ checked: 3, stopped: 'budget' });
  expect(await tickThatTook(LATE_MS)).toEqual({ checked: 3, stopped: 'budget' });
  expect(await tickThatTook(TICK_MS)).toEqual({ checked: 2, stopped: undefined });
});

describe('`recheck` of the homes of the stories', () => {
  it.each(['platform', 'tenant'] as const)('of the %s: b is out and c goes on', async (name) => {
    const tenant = name === 'tenant' ? await createTestTenant() : null;
    const home = tenant ? new TenantGuardHome(tenant) : new PlatformGuardHome();
    try {
      const kind = await makeKind(home, ['s']);
      const id = await home.place(
        kind,
        's',
        { a: A, b: version('cheap', { price: 700 }), c: C },
        { state: 'running', shares: { a: 6_000, b: 2_000, c: 2_000 } },
      );
      const other = await home.place(kind, 't', { a: A, b: B }, { state: 'running' });
      const before = await home.read(id);
      await saveWhole(home, kind, { ...VALUES, price_floor: 800 });
      await home.recheck();
      const after = await home.read(id);
      expect(after.versions).toMatchObject({
        a: { dropped: null },
        b: { dropped: 'price_floor' },
        c: { dropped: null },
      });
      expect(after.stages.at(-1)).toEqual({ a: 8_000, b: 0, c: 2_000 });
      expect(after.limitsRev).toBe(before.limitsRev + 1);
      expect(await home.read(other)).toMatchObject({ limitsRev: after.limitsRev });
      expect((await home.events(id)).filter(({ what }) => what === 'dropped')).toEqual([
        { what: 'dropped', version: 'b' },
      ]);
    } finally {
      await home.close();
    }
  });
});
