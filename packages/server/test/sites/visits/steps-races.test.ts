// The steps after the site (step TWS3S10) against everything that can happen to the visitor at the same
// moment (autobuild/SPEC.md Q45.315, "Locks"): a withdrawal before, during and after a signup and a
// payment, with a fold, an outcome and its job beside them. Real transactions, each held open behind
// each of its statements. Nothing is run again here, so a deadlock PostgreSQL reports (40P01) fails its
// case; and whatever the order, nothing is left of the visitor and no step is lost.
import { getTenantDb, type TenantWriteTx } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { giveAnswer } from '../../../src/sites/consent/answers.ts';
import { onTakenBack } from '../../../src/sites/consent/back.ts';
import {
  recordSiteOutcome,
  recordSiteStep,
  registerSites,
  type SiteStep,
} from '../../../src/sites/index.ts';
import { foldBeacons } from '../../../src/sites/visits/fold.ts';
import { countOutcome } from '../../../src/sites/visits/outcome.ts';
import { KEY, keepingSite } from '../consent/answers-support.ts';
import {
  busyVisitor,
  gate,
  leftOf,
  NOTHING,
  newTicket,
  outcomeFor,
  sendBeacon,
} from '../consent/back-support.ts';
import { inChange } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { removeSiteNames } from '../support.ts';
import { context, visitsIn } from './fold-support.ts';
import { paymentOf, record, stepOf, stepsIn } from './steps-support.ts';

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
  // A withdrawal stops here with the steps cleared and the visitor, still there, locked.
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

type Query = TenantWriteTx['query'];
type Busy = Awaited<ReturnType<typeof busyVisitor>>;
const settle = () => new Promise((resolve) => setTimeout(resolve, 120));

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

/** Records a step and passes the gate behind its statement `at`; 0: behind the last. */
const recordAt = (step: SiteStep, at: number) =>
  inChange(site.t, async (tx) => {
    let n = 0;
    const result = await recordSiteStep(
      {
        ...tx,
        query: (async (text, params) => {
          const rows = await tx.query(text, params);
          n += 1;
          if (n === at) await stop.pass();
          return rows;
        }) as Query,
      },
      step,
    );
    if (at === 0) await stop.pass();
    return { ...result, statements: n };
  });

const withdraw = ({ id }: Busy) =>
  giveAnswer(
    getTenantDb(site.t.tenantId),
    {
      site: { tenantId: site.t.tenantId, siteId: site.siteId, host: site.host },
      ticket: newTicket(site),
      visitor: { id },
      what: 'none',
      basis: 'no',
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
const fold = () => foldBeacons(context(site.t));
const signupOf = ({ id }: Busy, over: Partial<SiteStep> = {}) =>
  stepOf({ siteId: site.siteId, visitorId: id, at: new Date().toISOString(), ...over });

/** What a step is that has lost its visitor: where it came from and what it was worth stay. */
const checkSteps = async (subjectId: string, kinds: readonly string[]) => {
  const rows = await stepsIn(site.t, subjectId);
  expect(rows.map(({ kind }) => kind)).toEqual(kinds);
  for (const row of rows) {
    expect(row).toMatchObject({ site_id: site.siteId, visitor_id: null, visit_id: null });
  }
};

interface Written {
  name: string;
  /** What is there before the two meet, and the step that meets the withdrawal. */
  prepare: (who: Busy) => Promise<SiteStep>;
  kinds: readonly string[];
  /** The statement from which the step holds the visitor, and how many it has with one. */
  holds: number;
  statements: number;
}
const WRITTEN: readonly Written[] = [
  {
    name: 'a signup',
    prepare: async (who) => signupOf(who),
    kinds: ['signup'],
    holds: 2,
    statements: 9,
  },
  {
    name: 'a payment',
    prepare: async (who) => {
      const signup = signupOf(who);
      await record(site.t, signup);
      return paymentOf(signup.subjectId);
    },
    kinds: ['signup', 'payment'],
    holds: 2,
    statements: 7,
  },
];

describe.each(WRITTEN)('a withdrawal and $name', ({ prepare, kinds, holds, statements }) => {
  const clean = async (who: Busy, step: SiteStep) => {
    await fold();
    expect(await leftOf(site, who.id)).toEqual(NOTHING);
    await checkSteps(step.subjectId, kinds);
  };

  it('before it, a fold in between', async () => {
    const who = await busyVisitor(site);
    const step = await prepare(who);
    await withdraw(who);
    await fold();
    await record(site.t, step);
    await clean(who, step);
  });

  it('after it, a fold in between', async () => {
    const who = await busyVisitor(site);
    const step = await prepare(who);
    expect(await recordAt(step, 0)).toMatchObject({ state: 'recorded', statements });
    await fold();
    await withdraw(who);
    await clean(who, step);
  });

  it('begun while the withdrawal is open: the step waits, and finds nobody', async () => {
    const who = await busyVisitor(site);
    const step = await prepare(who);
    const early = await overlap(
      () => withdraw(who),
      () => Promise.all([record(site.t, step), fold()]),
    );
    expect(early).toBe(false);
    await clean(who, step);
  });

  it.each(Array.from({ length: statements }, (_, i) => i + 1))(
    'begun while the step is open behind statement %i',
    async (at) => {
      const who = await busyVisitor(site);
      const step = await prepare(who);
      const early = await overlap(
        () => recordAt(step, at),
        () => withdraw(who),
      );
      expect(early).toBe(at < holds);
      await clean(who, step);
    },
  );

  it.each(Array.from({ length: 10 }, (_, i) => i + 1))(
    'both begun while a fold is open behind statement %i',
    async (at) => {
      const who = await busyVisitor(site);
      const step = await prepare(who);
      let n = 0;
      const open = context(site.t, async (run) => {
        const rows = await run();
        n += 1;
        if (n === at) await stop.pass();
        return rows;
      });
      const both = [() => record(site.t, step), () => withdraw(who)];
      if (at % 2 === 0) both.reverse();
      await overlap(
        () => foldBeacons(open),
        () => Promise.all(both.map((start) => start())),
      );
      await clean(who, step);
    },
  );
});

it('without a withdrawal: a fold beside both loses no step and no mark', async () => {
  const who = await busyVisitor(site);
  const signup = signupOf(who);
  await Promise.all([fold(), record(site.t, signup)]);
  await sendBeacon(site, who.id);
  await Promise.all([fold(), record(site.t, paymentOf(signup.subjectId))]);
  const [first, second] = await stepsIn(site.t);
  expect(first).toMatchObject({ visitor_id: who.id, visit_id: expect.any(String) });
  expect(second).toMatchObject({ visitor_id: who.id, visit_id: first?.visit_id });
  const visit = (await visitsIn(site)).find(({ id }) => id === first?.visit_id);
  expect(visit?.outcome).toBe('signup');
});

it('a signup and its payment at once: the payment is recorded, or says that it has to come again', async () => {
  for (let round = 0; round < 10; round += 1) {
    const who = await busyVisitor(site);
    const signup = signupOf(who);
    const payment = paymentOf(signup.subjectId);
    const [, paid] = await Promise.all([record(site.t, signup), record(site.t, payment)]);
    expect(await stepsIn(site.t, signup.subjectId)).toHaveLength(paid.id === null ? 1 : 2);
    if (paid.id === null) await record(site.t, payment);
    expect(await stepsIn(site.t, signup.subjectId)).toHaveLength(2);
  }
});

it('all of them at once with two visitors, twelve times', async () => {
  for (let round = 0; round < 12; round += 1) {
    const [who, other] = [await busyVisitor(site), await busyVisitor(site)];
    const signups = [signupOf(who), signupOf(other)] as const;
    for (const signup of signups) await record(site.t, signup);
    const countsOutcome = async ({ id }: Busy) => {
      const made = await inChange(site.t, (tx) => recordSiteOutcome(tx, outcomeFor(site, id)));
      const payload = { id: made.id };
      await countOutcome({
        ...context(site.t),
        event: { id: made.id, topic: 'site.outcome.recorded', payload, createdAt: new Date() },
      });
    };
    const starts: (() => Promise<unknown>)[] = [
      () => foldBeacons(context(site.t), { most: 2 }),
      fold,
      () => countsOutcome(who),
      () => countsOutcome(other),
      () => sendBeacon(site, who.id),
      () => record(site.t, signupOf(who)),
      ...signups.map((signup) => () => record(site.t, paymentOf(signup.subjectId))),
      ...signups.map(
        (signup) => () => record(site.t, { ...paymentOf(signup.subjectId), kind: 'renewal' }),
      ),
    ];
    starts.splice(round % (starts.length + 1), 0, () => withdraw(who));
    await Promise.all(starts.map((start) => start()));
    await fold();
    expect((await leftOf(site, who.id)).places).toEqual([]);
    for (const [i, signup] of signups.entries()) {
      const rows = await stepsIn(site.t, signup.subjectId);
      expect(rows.map(({ kind }) => kind).sort()).toEqual(['payment', 'renewal', 'signup']);
      for (const row of rows) expect(row.visitor_id).toBe(i === 0 ? null : other.id);
    }
  }
}, 60_000);
