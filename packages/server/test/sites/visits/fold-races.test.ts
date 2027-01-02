// Folding (step TWS3S09, packages/server/src/sites/visits/fold.ts) killed after each of its
// statements, run twice at once, and against everything that can happen to a visitor at the same
// moment: real transactions, each before, during and after the other, held open at a known place.
// Nothing is run again here, so a deadlock PostgreSQL reports (40P01) fails its case.
import { getTenantDb } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { giveAnswer } from '../../../src/sites/consent/answers.ts';
import { onTakenBack } from '../../../src/sites/consent/back.ts';
import { recordSiteOutcome, registerSites } from '../../../src/sites/index.ts';
import { foldBeacons } from '../../../src/sites/visits/fold.ts';
import { sourceOf } from '../../../src/sites/visits/source.ts';
import { KEY, keepingSite } from '../consent/answers-support.ts';
import {
  busyVisitor,
  gate,
  LANDING,
  leftOf,
  NOTHING,
  newTicket,
  outcomeFor,
  placesOf,
  sendBeacon,
} from '../consent/back-support.ts';
import { addVisitor } from '../consent/support.ts';
import { inChange, outcomesOf } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { removeSiteNames } from '../support.ts';
import { auditOf, beaconsLeft, context, sumsIn, tell, visitsIn } from './fold-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const stop = gate();
let site: Online;
const sites: Online[] = [];
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  registerSites();
  // A withdrawal stops here with the visitor locked and its own rows still there.
  onTakenBack('test', () => stop.pass());
});
beforeEach(async () => {
  site = await keepingSite();
  sites.push(site);
});
afterAll(async () => {
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 120));
/** One run, which calls `after` behind each of its statements with its number, from 1. */
const foldWith = (after: (n: number) => unknown, most?: number) => {
  let n = 0;
  return foldBeacons(
    context(site.t, async (run) => {
      const rows = await run();
      n += 1;
      await after(n);
      return rows;
    }),
    most === undefined ? {} : { most },
  );
};
const fold = () => foldBeacons(context(site.t));
/** A run that stays open behind its statement `at` while the gate is armed. */
const foldStopped = (at: number, most?: number) =>
  foldWith((n) => (n === at ? stop.pass() : undefined), most);
/** How many statements a run of these tests has. */
const STATEMENTS = 10;

/** Runs `second` while `first` is open; whether it was done before `first` was let go. */
async function overlap(first: () => Promise<unknown>, second: () => Promise<unknown>) {
  const { entered, release } = stop.arm();
  const one = first();
  await Promise.race([entered, one]);
  let [early, released] = [false, false];
  const two = second().then(() => {
    early = !released;
  });
  await settle();
  released = true;
  release();
  await Promise.all([one, two]);
  return early;
}

const views = async () =>
  Object.entries(await sumsIn(site))
    .filter(([key]) => key.endsWith(' view'))
    .reduce((n, [, more]) => n + more, 0);

it('killed after each statement and at the end: nothing is lost and nothing counted twice', async () => {
  const { id } = await addVisitor(site.t, site.siteId);
  const at = Date.now() - 1_000;
  const events = ['view', 'click:-.1.page', 'depth:25'];
  await tell(site, [
    { visitorId: id, at, events, from: '/', ref: null },
    { visitorId: id, at: at + 1, events },
  ]);
  let statements = 0;
  for (let die = 1; ; die += 1) {
    statements = 0;
    const run = foldWith((n) => {
      statements = n;
      if (n === die) throw new Error('killed');
    });
    const ended = await run.then(
      () => 'done',
      (error: Error) => error.message,
    );
    if (ended === 'done') break;
    expect(ended).toBe('killed');
    expect([await beaconsLeft(site.t), await visitsIn(site), await sumsIn(site)]).toEqual([
      2,
      [],
      {},
    ]);
  }
  // One more than without a link: the links of the day are read.
  expect(statements).toBe(STATEMENTS + 1);
  const sums = await sumsIn(site);
  expect(Object.values(sums).sort()).toEqual([1, 1, 1, 2, 2]);
  expect(await visitsIn(site)).toHaveLength(1);
  // Killed between the commit and the word that the run is done: the next one finds nothing.
  await fold();
  expect(await sumsIn(site)).toEqual(sums);
  expect(await auditOf(site.t)).toHaveLength(1);
});

it('killed behind the last statement of the change, by what comes after it', async () => {
  const who = await busyVisitor(site);
  const ctx = context(site.t);
  const commit: typeof ctx.commit = (change) =>
    ctx.commit({
      ...change,
      events: () => {
        throw new Error('killed');
      },
    });
  await expect(foldBeacons({ ...ctx, commit })).rejects.toThrow('killed');
  expect(await beaconsLeft(site.t)).toBe(1);
  await fold();
  expect(await visitsIn(site)).toHaveLength(3);
  expect(await views()).toBe(1);
  expect(who.id).toBe((await visitsIn(site)).at(-1)?.visitor_id);
});

describe('two at once', () => {
  it('the second ends at once and writes nothing, wherever the first is', async () => {
    for (let at = 1; at <= STATEMENTS; at += 1) {
      const { id } = await addVisitor(site.t, site.siteId);
      await sendBeacon(site, id);
      const before = (await auditOf(site.t)).length;
      expect(await overlap(() => foldStopped(at), fold), `statement ${at}`).toBe(true);
      expect(await auditOf(site.t)).toHaveLength(before + 1);
      expect((await visitsIn(site)).filter((v) => v.visitor_id === id)).toHaveLength(1);
    }
    expect(await views()).toBe(STATEMENTS);
  });

  it('the second opens no visit beside the one the first has not finished', async () => {
    for (let at = 1; at <= STATEMENTS; at += 1) {
      const { id } = await addVisitor(site.t, site.siteId);
      await sendBeacon(site, id);
      await sendBeacon(site, id);
      // The first takes one of the two; the other is free for whoever comes.
      await overlap(() => foldStopped(at, 1), fold);
      await fold();
      const mine = (await visitsIn(site)).filter((v) => v.visitor_id === id);
      expect(mine, `statement ${at}`).toMatchObject([{ counted: { views: 2 } }]);
    }
  });

  it('five of them with many changes: one visit, every view once', async () => {
    const { id } = await addVisitor(site.t, site.siteId);
    const at = Date.now() - 60_000;
    await tell(
      site,
      Array.from({ length: 40 }, (_, i) => ({ visitorId: id, at: at + i, events: ['view'] })),
    );
    const run = () => foldBeacons(context(site.t), { most: 3 });
    await Promise.all(Array.from({ length: 5 }, run));
    await run();
    expect(await visitsIn(site)).toHaveLength(1);
    expect(await views()).toBe(40);
    expect((await auditOf(site.t)).reduce((n, { beacons }) => n + beacons, 0)).toBe(40);
  });
});

it('passes over a page view somebody else holds, and takes it the next time', async () => {
  const { id } = await addVisitor(site.t, site.siteId);
  await sendBeacon(site, id);
  const holding = () =>
    inChange(site.t, async (tx) => {
      await tx.query('select 1 from tenant.site_beacons where tenant_id = $1::uuid for update', [
        tx.tenantId,
      ]);
      await sendBeacon(site, id);
      await stop.pass();
    });
  expect(await overlap(holding, fold)).toBe(true);
  expect([await beaconsLeft(site.t), await views()]).toEqual([1, 1]);
  await fold();
  expect([await beaconsLeft(site.t), await views()]).toEqual([0, 2]);
});

type Busy = Awaited<ReturnType<typeof busyVisitor>>;
const give = ({ id }: Busy, what: 'none' | 'stats') =>
  giveAnswer(
    getTenantDb(site.t.tenantId),
    {
      site: { tenantId: site.t.tenantId, siteId: site.siteId, host: site.host },
      ticket: newTicket(site),
      visitor: { id },
      what,
      basis: what === 'none' ? 'no' : 'yes',
      scripted: true,
      mayAdd: true,
      language: 'en',
      fresh: false,
      from: null,
      ref: null,
      country: 'SE',
      now: new Date(),
    },
    1,
  );

interface Other {
  name: string;
  /** Passes the gate while its change is open. */
  run: (who: Busy) => Promise<unknown>;
  /** What must hold after both, and one more run. */
  check: (who: Busy) => Promise<void>;
  /** Whether it waits for the lock on the visitor that a run holds from its fourth statement on. */
  waits: boolean;
}
const visitsOf = async ({ id }: Busy) =>
  (await visitsIn(site)).filter((v) => v.visitor_id === id && v.channel !== null);
const OTHERS: readonly Other[] = [
  {
    name: 'a withdrawal',
    run: (who) => give(who, 'none'),
    waits: true,
    async check({ id }) {
      expect(await leftOf(site, id)).toEqual(NOTHING);
      expect(await views()).toBeLessThanOrEqual(1);
    },
  },
  {
    name: 'an answer changed to only statistics',
    run: (who) => give(who, 'stats'),
    waits: true,
    async check(who) {
      expect(await visitsOf(who)).toMatchObject([
        { landing: null, landing_page: '/offer', utm: { source: 'paper' } },
      ]);
      expect(await placesOf(site, 'Click987')).toEqual([]);
      expect(await placesOf(site, sourceOf(LANDING, null).click)).toEqual([]);
      expect(await views()).toBe(1);
    },
  },
  {
    name: 'an outcome being written',
    run: ({ id }) =>
      inChange(site.t, async (tx) => {
        await recordSiteOutcome(tx, outcomeFor(site, id));
        await stop.pass();
      }),
    waits: false,
    async check(who) {
      expect(await visitsOf(who)).toHaveLength(1);
      expect(await outcomesOf(site.t)).toHaveLength(3);
      expect(await views()).toBe(1);
    },
  },
  {
    name: 'a page view arriving',
    run: async ({ id }) => {
      await sendBeacon(site, id);
      await stop.pass();
    },
    waits: false,
    async check(who) {
      expect(await visitsOf(who)).toMatchObject([{ counted: { views: 2 } }]);
      expect(await views()).toBe(2);
    },
  },
];

describe.each(OTHERS)('$name and a run', ({ run, check, waits }) => {
  const clean = async (who: Busy) => {
    await fold();
    expect(await beaconsLeft(site.t)).toBe(0);
    await check(who);
  };

  it('before it', async () => {
    const who = await busyVisitor(site);
    await run(who);
    await fold();
    await clean(who);
  });

  it('while it is open', async () => {
    const who = await busyVisitor(site);
    await overlap(() => run(who), fold);
    await clean(who);
  });

  it.each(Array.from({ length: STATEMENTS }, (_, i) => i + 1))(
    'begun while the run is open behind statement %i',
    async (at) => {
      const who = await busyVisitor(site);
      const early = await overlap(
        () => foldStopped(at),
        () => run(who),
      );
      expect(early).toBe(!waits || at < 4);
      await clean(who);
    },
  );

  it('after it', async () => {
    const who = await busyVisitor(site);
    await fold();
    await run(who);
    await clean(who);
  });
});

it('all of them at once with many visitors, twelve times', async () => {
  for (let round = 0; round < 12; round += 1) {
    const people: Busy[] = [];
    for (let i = 0; i < 4; i += 1) people.push(await busyVisitor(site));
    await Promise.all([
      foldBeacons(context(site.t), { most: 2 }),
      ...OTHERS.flatMap(({ run }, i) => [
        run(people[i] as Busy),
        sendBeacon(site, people[i]?.id ?? ''),
      ]),
      foldBeacons(context(site.t), { most: 3 }),
    ]);
    await fold();
    expect(await beaconsLeft(site.t)).toBe(0);
    expect((await leftOf(site, people[0]?.id ?? '')).places).toEqual([]);
    for (const who of people.slice(1)) expect(await visitsOf(who)).toHaveLength(1);
  }
}, 60_000);
