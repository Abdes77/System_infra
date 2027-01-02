// What a visit led to first (step TWS3S10, packages/server/src/sites/visits/outcome.ts;
// autobuild/SPEC.md Q45.308 "Before TADI"): an outcome before, after and during the fold that makes its
// visit, with and without a visitor; every outcome counted once, delivered twice, twice at once and
// after a run that was killed. The job runs as the queue runs it. Nothing is run again for a deadlock.
import { type Change, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, scratchQueue } from '@erp/db/testing';
import { jobByName, runJob, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import {
  changeSiteOutcome,
  recordSiteOutcome,
  registerSites,
  type SiteOutcome,
} from '../../../src/sites/index.ts';
import { foldBeacons } from '../../../src/sites/visits/fold.ts';
import { SITES_VISIT_OUTCOME_JOB } from '../../../src/sites/visits/jobs.ts';
import { countOutcome, markVisitOutcome } from '../../../src/sites/visits/outcome.ts';
import { keepingSite } from '../consent/answers-support.ts';
import { gate } from '../consent/back-support.ts';
import { addVisitor } from '../consent/support.ts';
import { inChange, outcome, tracesOf } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { removeSiteNames, setFeatures } from '../support.ts';
import { context, foldAll, MINUTE, sumsIn, tell, visitsIn } from './fold-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const T0 = Date.parse('2026-12-14T10:00:00Z');
const NOW = { now: new Date(T0 + 120 * MINUTE) };
const COUNTED = '2026-12-14 home outcome form';
let site: Online;
const sites: Online[] = [];
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  registerSites();
  registerServerJobs();
});
beforeEach(async () => {
  site = await keepingSite();
  sites.push(site);
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

const visitor = async () => (await addVisitor(site.t, site.siteId)).id;
/** An outcome `after` milliseconds from T0. */
const led = (visitorId: string | null, after = 0, over: Partial<SiteOutcome> = {}) =>
  inChange(site.t, (tx) =>
    recordSiteOutcome(
      tx,
      outcome(site, {
        visitorId,
        consent: visitorId === null ? 'unknown' : 'granted',
        at: new Date(T0 + after).toISOString(),
        ...over,
      }),
    ),
  );
const view = (visitorId: string, after = 0) =>
  tell(site, [{ visitorId, at: T0 + after, events: ['view'] }]);
const fold = () => foldAll(site.t, NOW);
const runs = async () =>
  (await runJobsUntilIdle({ tenantIds: [site.t.tenantId] }))
    .filter((ran) => ran.job === SITES_VISIT_OUTCOME_JOB)
    .map((ran) => ran.outcome);
const marks = async (of?: string) =>
  (await visitsIn(site)).filter((v) => !of || v.visitor_id === of).map((v) => v.outcome);
const counted = async () =>
  Object.fromEntries(
    Object.entries(await sumsIn(site)).filter(([key]) => key.includes(' outcome ')),
  );

it('is defined once, in the queue behind the workflows, on site.outcome.recorded', () => {
  registerServerJobs();
  expect(jobByName(SITES_VISIT_OUTCOME_JOB)).toMatchObject({
    queue: 'bulk',
    feature: 'sites.tracking',
    account: 'records',
  });
  const names = subscribersOf('site.outcome.recorded').map((job) => job.name);
  expect(names.filter((name) => name === SITES_VISIT_OUTCOME_JOB)).toHaveLength(1);
});

describe('an outcome and its visit', () => {
  it('after the fold: the job finds the visit', async () => {
    const id = await visitor();
    await view(id);
    await fold();
    await led(id, MINUTE);
    expect(await marks()).toEqual([null]);
    expect(await runs()).toEqual(['done']);
    expect(await marks()).toEqual(['lead']);
    expect(await counted()).toEqual({ [COUNTED]: 1 });
  });

  it('before the fold: the fold finds the outcome, and does not count it again', async () => {
    const id = await visitor();
    await led(id, MINUTE, { kind: 'booking', via: 'booking' });
    expect(await runs()).toEqual(['done']);
    const sums = { '2026-12-14 home outcome booking': 1 };
    expect([await marks(), await counted()]).toEqual([[], sums]);
    await view(id);
    await fold();
    expect([await marks(), await counted()]).toEqual([['booking'], sums]);
    // A later page view of that visit changes neither.
    await view(id, 2 * MINUTE);
    await fold();
    expect([await marks(), await counted()]).toEqual([['booking'], sums]);
  });

  it('between two folds: a visit that goes on, or begins earlier, then holds it', async () => {
    const [on, early] = [await visitor(), await visitor()];
    await view(on);
    await view(early, 5 * MINUTE);
    await fold();
    await led(on, 31 * MINUTE);
    await led(early, MINUTE);
    await runs();
    expect(await marks()).toEqual([null, null]);
    await view(on, 2 * MINUTE);
    await view(early);
    await fold();
    expect([await marks(on), await marks(early)]).toEqual([['lead'], ['lead']]);
    expect(await counted()).toEqual({ [COUNTED]: 2 });
  });

  it('from its beginning to 30 minutes after its end, and not a millisecond more', async () => {
    for (const [after, mark] of [
      [-1, null],
      [0, 'lead'],
      [MINUTE + 30 * MINUTE, 'lead'],
      [MINUTE + 30 * MINUTE + 1, null],
    ] as const) {
      for (const foldFirst of [true, false]) {
        const id = await visitor();
        await view(id);
        await view(id, MINUTE);
        if (foldFirst) await fold();
        await led(id, after);
        await runs();
        await fold();
        expect(await marks(id), `${after} ${foldFirst}`).toEqual([mark]);
      }
    }
  });

  it('the first stays: by its time, whichever is told of first', async () => {
    const [folded, waiting, late] = [await visitor(), await visitor(), await visitor()];
    await view(folded);
    await view(late);
    await fold();
    await view(waiting);
    for (const id of [folded, waiting]) {
      // The later one is recorded, and told of, before the earlier one.
      await led(id, 3 * MINUTE, { kind: 'booking', via: 'booking' });
      await led(id, 2 * MINUTE);
    }
    await led(late, 3 * MINUTE, { kind: 'booking', via: 'booking' });
    await runs();
    await fold();
    expect([await marks(folded), await marks(waiting)]).toEqual([['lead'], ['lead']]);
    // One that is recorded when the visit has its outcome already changes nothing.
    await led(late, 2 * MINUTE);
    await runs();
    await fold();
    expect(await marks(late)).toEqual(['booking']);
    expect(await counted()).toEqual({
      [COUNTED]: 3,
      '2026-12-14 home outcome booking': 3,
    });
  });

  it('whoever marks a visit that has its outcome changes nothing', async () => {
    const id = await visitor();
    await view(id);
    await fold();
    const at = new Date(T0).toISOString();
    for (const kind of ['sale', 'lead']) {
      const of = { siteId: site.siteId, visitorId: id, at, kind };
      await inChange(site.t, (tx) => markVisitOutcome(tx, of));
      expect(await marks()).toEqual(['sale']);
    }
  });

  it('of two visits near each other the newer one, and nobody else has any of it', async () => {
    const [id, other] = [await visitor(), await visitor()];
    await view(id);
    await view(id, 40 * MINUTE);
    await view(other, 40 * MINUTE);
    await fold();
    // A late message between the two goes to the earlier: now both hold the minute 41.
    await view(id, 20 * MINUTE);
    await fold();
    await led(id, 41 * MINUTE);
    await runs();
    expect([await marks(id), await marks(other)]).toEqual([[null, 'lead'], [null]]);
  });
});

describe('the sum of the day', () => {
  it('counts one without a visitor too, on its own day, version, page and way', async () => {
    const versionId = newId();
    await led(null);
    await led(null, 14 * 60 * MINUTE, { via: 'chat', pageKey: 'about' });
    await led(null, 0, { via: 'shop', kind: 'sale', typeId: null, versionId });
    // Consent was refused, or taken back before: no visitor, and counted all the same.
    await led(newId(), MINUTE);
    expect(await runs()).toEqual(['done', 'done', 'done', 'done']);
    expect(await sumsIn(site)).toEqual({
      [COUNTED]: 2,
      '2026-12-15 about outcome chat': 1,
      [`2026-12-14 ${versionId} home outcome shop`]: 1,
    });
    expect(await visitsIn(site)).toEqual([]);
  });

  it('keeps an outcome that is taken back later', async () => {
    const { id } = await led(null);
    await runs();
    await inChange(site.t, (tx) => changeSiteOutcome(tx, id, { takenBack: true }));
    expect(await runs()).toEqual([]);
    expect(await counted()).toEqual({ [COUNTED]: 1 });
  });

  it('counts nothing while the company keeps no visits, nor for an id that is none', async () => {
    const ctx = context(site.t);
    for (const payload of [{}, { id: 'x' }, { id: newId() }, null]) {
      const event = { id: newId(), topic: 'site.outcome.recorded', payload, createdAt: new Date() };
      await countOutcome({ ...ctx, event });
    }
    await setFeatures(site.t.tenantId, { 'sites.tracking': false });
    await led(null);
    await runs();
    expect(await counted()).toEqual({});
  });
});

describe('once an event', () => {
  const eventOf = async (id: string) => {
    const [row] = await rowsOf<{ id: string }>(
      site.t,
      `select o.id::text as id from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = 'site.outcome.recorded'
          and o.payload ->> 'id' = $2`,
      [site.t.tenantId, id],
    );
    if (!row) throw new Error('no event');
    return row.id;
  };

  it('delivered twice, one after the other and at once', async () => {
    const scratch = await scratchQueue({ retryDelay: 0 });
    try {
      const { queue } = scratch;
      const deliver = async (ref: string) => {
        await queue.send('bulk', {
          v: 1,
          job: SITES_VISIT_OUTCOME_JOB,
          tenantId: site.t.tenantId,
          ref,
          n: 0,
        });
        const [job] = await queue.fetch('bulk', { batchSize: 1, tenantIds: [site.t.tenantId] });
        if (!job) throw new Error('nothing was queued');
        return job;
      };
      const id = await visitor();
      await view(id);
      await fold();
      const first = await eventOf((await led(id, MINUTE)).id);
      for (const wanted of ['done', 'skipped']) {
        expect(await runJob(await deliver(first), { queue })).toBe(wanted);
        expect(await counted()).toEqual({ [COUNTED]: 1 });
      }
      for (let n = 2; n <= 6; n += 1) {
        const ref = await eventOf((await led(id, MINUTE)).id);
        // As when a run is taken for dead and begun again while it still goes on.
        const job = await deliver(ref);
        const ended = await Promise.all([runJob(job, { queue }), runJob(job, { queue })]);
        expect(ended.sort()).toEqual(['done', 'skipped']);
        expect(await counted()).toEqual({ [COUNTED]: n });
      }
      expect(await marks()).toEqual(['lead']);
    } finally {
      await scratch.drop();
    }
  });

  it('killed after each of its statements and at the end: all of it or nothing', async () => {
    const id = await visitor();
    await view(id);
    await fold();
    const made = await led(id, MINUTE);
    const event = {
      id: newId(),
      topic: 'site.outcome.recorded',
      payload: { id: made.id },
      createdAt: new Date(),
    };
    let statements = 0;
    for (let die = 1; die <= 5; die += 1) {
      let n = 0;
      const ctx = context(site.t, async (run) => {
        const rows = await run();
        n += 1;
        statements = Math.max(statements, n);
        if (n === die) throw new Error('killed');
        return rows;
      });
      await expect(countOutcome({ ...ctx, event }), `statement ${die}`).rejects.toThrow('killed');
      expect([await marks(), await counted()]).toEqual([[null], {}]);
    }
    expect(statements).toBe(5);
    const ctx = context(site.t);
    const commit = (change: Change<unknown>) =>
      ctx.commit({
        ...change,
        events: () => {
          throw new Error('killed');
        },
      });
    await expect(
      countOutcome({ ...ctx, event, commit: commit as typeof ctx.commit }),
    ).rejects.toThrow('killed');
    expect([await marks(), await counted()]).toEqual([[null], {}]);
    // The event is still there for the next run.
    expect(await runs()).toEqual(['done']);
    expect([await marks(), await counted()]).toEqual([['lead'], { [COUNTED]: 1 }]);
  });
});

describe('during the fold', () => {
  const stop = gate();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 120));
  /** Runs `second` while `first` stands at the gate. */
  const overlap = async (first: () => Promise<unknown>, second: () => Promise<unknown>) => {
    const { entered, release } = stop.arm();
    const one = first();
    await Promise.race([entered, one]);
    const two = second();
    await settle();
    release();
    await Promise.all([one, two]);
  };
  const stopped = (at: number) => {
    let n = 0;
    return context(site.t, async (run) => {
      const rows = await run();
      n += 1;
      if (n === at) await stop.pass();
      return rows;
    });
  };

  it('recorded and told of while a fold is open behind each of its statements', async () => {
    for (let at = 1; at <= 10; at += 1) {
      const id = await visitor();
      await view(id);
      await overlap(
        () => foldBeacons(stopped(at), NOW),
        async () => {
          await led(id, MINUTE);
          await runs();
        },
      );
      expect(await marks(id), `statement ${at}`).toEqual(['lead']);
      expect(await counted()).toEqual({ [COUNTED]: at });
    }
  });

  it('a fold that begins while the job is open behind each of its statements', async () => {
    for (let at = 1; at <= 5; at += 1) {
      const id = await visitor();
      await view(id);
      const made = await led(id, MINUTE);
      const payload = { id: made.id };
      const event = { id: newId(), topic: 'site.outcome.recorded', payload, createdAt: new Date() };
      await overlap(() => countOutcome({ ...stopped(at), event }), fold);
      // The run above was nobody's delivery; what the queue delivers afterwards is not looked at.
      expect(await marks(id), `statement ${at}`).toEqual(['lead']);
      expect(await counted()).toEqual({ [COUNTED]: at });
    }
  });

  it('many outcomes and folds at once: each counted, every visit marked', async () => {
    const people: string[] = [];
    for (let i = 0; i < 12; i += 1) people.push(await visitor());
    for (const id of people) await view(id);
    await Promise.all([
      (async () => {
        for (const id of people) await led(id, MINUTE);
        await runs();
      })(),
      ...[1, 2, 3].map(() => foldBeacons(context(site.t), { ...NOW, most: 3 })),
    ]);
    await runs();
    await fold();
    expect(await marks()).toEqual(people.map(() => 'lead'));
    expect(await counted()).toEqual({ [COUNTED]: 12 });
  });
});

it('the log and the events hold the id of the outcome, and no visitor', async () => {
  const id = await visitor();
  await view(id);
  await fold();
  await led(id, MINUTE);
  await runs();
  const traces = await tracesOf(site.t);
  expect(traces).toContain('site.visits.outcome');
  expect(traces).not.toContain(id);
});
