// The numbers of the websites (step TWS12S07b, packages/server/src/sites/measures.ts; autobuild/SPEC.md
// Q45.1206): what counts as what, that no answer is changed, delayed or lost by counting, and how often,
// how much and for how long a process writes and keeps. The last cases are against the real app and the
// real table; the overhead of a request is printed.

import type { SiteMeasure } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../src/sites/app.ts';
import { processSiteHosts } from '../../src/sites/host.ts';
import {
  addSiteMeasures,
  MEASURES_EVERY_MS,
  MEASURES_SITES,
  MEASURES_WRITE_MS,
  type MeasuresDeps,
  measured,
  SLOW_MS,
  siteMeasures,
} from '../../src/sites/measures.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import { ask, example, freeName, madeAssets, onlineSite, SITES } from './serve-support.ts';
import { removeSiteNames } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const NOON = Date.UTC(2027, 0, 5, 12, 30);
const SITE = { tenantId: newId(), siteId: newId(), host: 'shop.example.test' };
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));

/** Counts on a clock the test moves, and what was sent. */
function stand(over: MeasuresDeps = {}) {
  const clock = { at: NOON };
  const sent: SiteMeasure[][] = [];
  const lost: number[] = [];
  const measures = siteMeasures({
    now: () => clock.at,
    send: async (rows) => void sent.push(rows.map((row) => ({ ...row }))),
    lost: (count) => void lost.push(count),
    ...over,
  });
  return { clock, sent, lost, measures };
}
const sums = (rows: readonly SiteMeasure[]): Record<string, number> => {
  const by: Record<string, number> = {};
  for (const { kind, count } of rows) by[kind] = (by[kind] ?? 0) + count;
  return by;
};
/** An app that gives this answer after `ms` of the clock `time`. */
const appOf = (answer: () => Response, time?: { at: number }, ms = 0) => ({
  async fetch() {
    if (time) time.at += ms;
    return answer();
  },
});
const GET = (path = '/') =>
  new Request(`https://${SITE.host}${path}`, { headers: { host: SITE.host } });

describe('one answer', () => {
  const kindsOf = async (answer: () => Response, ms = 0, path = '/') => {
    const { measures, sent, clock } = stand();
    const time = { at: 0 };
    const app = measured(appOf(answer, time, ms), {
      measures,
      siteOf: () => SITE,
      clock: () => time.at,
    });
    await app.fetch(GET(path));
    clock.at += MEASURES_EVERY_MS;
    await measures.write();
    return sums(sent.flat());
  };

  it('counts as a request, and as what it was besides', async () => {
    const door = (code: string, status = 429) =>
      new Response(null, { status, headers: { 'x-door': code } });
    expect(await kindsOf(() => new Response('ok'))).toEqual({ requests: 1 });
    expect(await kindsOf(() => new Response(null, { status: 404 }))).toEqual({ requests: 1 });
    for (const status of [500, 503]) {
      expect(await kindsOf(() => new Response(null, { status }))).toEqual({
        requests: 1,
        errors: 1,
      });
    }
    expect(await kindsOf(() => new Response('ok'), SLOW_MS)).toEqual({ requests: 1 });
    expect(await kindsOf(() => new Response('ok'), SLOW_MS + 1)).toEqual({ requests: 1, slow: 1 });
    for (const code of ['refused', 'too_many', 'proof_needed']) {
      expect(await kindsOf(() => door(code)), code).toEqual({ requests: 1, refused: 1 });
    }
    // A question to a person, and a door of ours that is closed, speak of no robot.
    for (const code of ['confirm', 'door_closed', 'bad_request']) {
      expect(await kindsOf(() => door(code)), code).toEqual({ requests: 1 });
    }
  });

  // TWS3S17: with the page views beside them, 3 failing pages of 100 are 1.5 % of the requests, and staff
  // are told at 2 %.
  it('of what the script sends beside a page is no request of the share that fails', async () => {
    for (const path of ['/_s/v', '/_s/where', '/_s/where?x=1']) {
      for (const status of [200, 204, 503]) {
        expect(await kindsOf(() => new Response(null, { status }), 0, path), path).toEqual({});
      }
    }
    for (const path of ['/', '/_s/c', '/_s/vx', '/en/_s/v', '/?a=/_s/v']) {
      expect(await kindsOf(() => new Response('ok'), 0, path), path).toEqual({ requests: 1 });
    }
  });

  // TWS3S17: the door asks for a sum at each answer above 5,000 an hour of a website, and staff are told of
  // 1,000 robots an hour: 6,000 visitors of one website were an alarm.
  it('the sum people are asked for with an answer on visits is no robot; a refusal there is', async () => {
    const door = (code: string) => () =>
      new Response(null, { status: 429, headers: { 'x-door': code } });
    for (const path of ['/_s/c', '/_s/c?for=unasked']) {
      expect(await kindsOf(door('proof_needed'), 0, path), path).toEqual({ requests: 1 });
      for (const code of ['refused', 'too_many']) {
        expect(await kindsOf(door(code), 0, path), code).toEqual({ requests: 1, refused: 1 });
      }
    }
    for (const path of ['/_s/report', '/_s/form']) {
      const counted = await kindsOf(door('proof_needed'), 0, path);
      expect(counted, path).toEqual({ requests: 1, refused: 1 });
    }
  });

  // Review: the time of a sending is its sender's (the door waits for a body for seconds), so a visitor
  // who sends bodies slowly must not raise the share of slow answers of all websites.
  it('of a sending is never slow, however long its body took; that of a page is', async () => {
    const slowOf = async (method: string) => {
      const { measures, sent, clock } = stand();
      const time = { at: 0 };
      const app = measured(
        appOf(() => new Response('ok'), time, 10 * SLOW_MS),
        { measures, siteOf: () => SITE, clock: () => time.at },
      );
      const body = method === 'GET' || method === 'HEAD' ? {} : { body: 'a=1' };
      await app.fetch(
        new Request(`https://${SITE.host}/`, { method, headers: { host: SITE.host }, ...body }),
      );
      clock.at += MEASURES_EVERY_MS;
      await measures.write();
      return sums(sent.flat());
    };
    for (const method of ['POST', 'PUT', 'DELETE']) {
      expect(await slowOf(method), method).toEqual({ requests: 1 });
    }
    for (const method of ['GET', 'HEAD']) {
      expect(await slowOf(method), method).toEqual({ requests: 1, slow: 1 });
    }
  });

  it('is the very object the app gave, and so is an error it throws', async () => {
    const answer = new Response('ok');
    const { measures, sent, clock } = stand();
    const deps = { measures, siteOf: () => SITE };
    expect(await measured({ fetch: () => answer }, deps).fetch(GET())).toBe(answer);
    const broken = new Error('broken');
    const failing = measured({ fetch: () => Promise.reject(broken) }, deps);
    await expect(failing.fetch(GET())).rejects.toBe(broken);
    clock.at += MEASURES_EVERY_MS;
    await measures.write();
    expect(sums(sent.flat())).toMatchObject({ requests: 2, errors: 1 });
  });

  it('is never lost or changed by counting, whatever breaks there', async () => {
    const answer = new Response('ok');
    const broken = () => {
      throw new Error('broken');
    };
    for (const deps of [
      { siteOf: broken, measures: stand().measures },
      { siteOf: () => SITE, measures: { add: broken, write: broken, sites: broken } },
      { siteOf: () => SITE, measures: stand({ send: broken, lost: broken }).measures },
    ]) {
      const app = measured({ fetch: () => answer }, deps);
      for (let i = 0; i < 3; i++) expect(await app.fetch(GET())).toBe(answer);
    }
  });

  it('does not wait for the write', async () => {
    const { measures, sent } = stand({ send: () => new Promise(() => {}) });
    const app = measured(
      appOf(() => new Response('ok')),
      { measures, siteOf: () => SITE },
    );
    const started = performance.now();
    for (let i = 0; i < 100; i++) await app.fetch(GET());
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(sent).toEqual([]);
  });

  it('of a host that is no website is not counted', async () => {
    const { measures } = stand({ send: () => Promise.reject(new Error('away')) });
    const app = measured(
      appOf(() => new Response(null, { status: 404 })),
      {
        measures,
        siteOf: () => null,
      },
    );
    for (let i = 0; i < 50; i++) await app.fetch(GET());
    expect(measures.sites()).toBe(0);
  });
});

describe('the writes', () => {
  const one = (siteId = SITE.siteId, count = 1) => [
    { tenantId: SITE.tenantId, siteId, kind: 'requests' as const, count },
  ];

  it('are one in 30 seconds, whatever comes in, and lose nothing', async () => {
    const { measures, sent, clock, lost } = stand();
    for (let i = 0; i < 1_000; i++) measures.add(one());
    await measures.write();
    expect(sent).toHaveLength(1);
    clock.at += MEASURES_EVERY_MS - 1;
    measures.add(one());
    await measures.write();
    expect(sent).toHaveLength(1);
    clock.at += 1;
    measures.add(one());
    await measures.write();
    expect(sent).toHaveLength(2);
    expect(sums(sent.flat())).toEqual({ requests: 1_002 });
    expect([lost, measures.sites()]).toEqual([[], 0]);
  });

  it('name the hour something happened in, not that of the write', async () => {
    const { measures, sent, clock } = stand();
    measures.add(one());
    await measures.write();
    clock.at = NOON + HOUR / 2 - 1;
    measures.add(one());
    await measures.write();
    clock.at += 1;
    measures.add(one());
    clock.at += MEASURES_EVERY_MS;
    await measures.write();
    expect(sent.flat().map(({ hour }) => hour)).toEqual([
      '2027-01-05T12:00:00.000Z',
      '2027-01-05T12:00:00.000Z',
      '2027-01-05T13:00:00.000Z',
    ]);
  });

  it('that fail are tried once more with the next one, and then said to be lost', async () => {
    const answers = ['away', 'ok', 'away', 'away', 'ok'];
    const { measures, sent, clock, lost } = stand({
      send: async (rows) => {
        sent.push(rows.map((row) => ({ ...row })));
        if (answers.shift() === 'away') throw new Error('away');
      },
    });
    const next = async (count: number) => {
      clock.at += MEASURES_EVERY_MS;
      measures.add(one(newId(), count));
      await measures.write();
    };
    await next(1);
    await next(2);
    expect(sent.map(sums)).toEqual([{ requests: 1 }, { requests: 3 }]);
    expect(lost).toEqual([]);
    await next(10);
    await next(20);
    expect(lost).toEqual([10]);
    await next(40);
    expect(sums(sent.at(-1) ?? [])).toEqual({ requests: 60 });
    expect(lost).toEqual([10]);
  });

  it('take at most 500 rows and 1.5 seconds; the rest goes with the next ones', async () => {
    const limits: number[] = [];
    const { measures, sent, clock } = stand({
      send: async (rows, limitMs) => {
        sent.push([...rows]);
        limits.push(limitMs);
      },
    });
    for (let i = 0; i < 1_200; i++) measures.add(one(newId()));
    for (let i = 0; i < 4; i++) {
      await measures.write();
      clock.at += MEASURES_EVERY_MS;
      await measures.write();
    }
    expect(sent.map((rows) => rows.length)).toEqual([1, 500, 500, 199]);
    expect(new Set(limits)).toEqual(new Set([MEASURES_WRITE_MS]));
  });

  it('hold at most 2,000 websites; the rest is counted as lost, and what is a day old too', async () => {
    const { measures, clock, lost, sent } = stand({ send: () => Promise.reject(new Error('x')) });
    measures.add(one());
    await measures.write();
    for (let i = 0; i < MEASURES_SITES + 5; i++) measures.add(one(newId()));
    expect(measures.sites()).toBe(MEASURES_SITES);
    clock.at += 25 * HOUR;
    await measures.write();
    // The first was tried twice, five had no room, and the 2,000 waited for too long.
    expect(lost).toEqual([MEASURES_SITES + 6]);
    expect([measures.sites(), sent.length]).toEqual([0, 0]);
  });

  // Review: the function refuses a whole list for one wrong row, so a caller of `addSiteMeasures` with
  // a wrong kind or id would take the numbers of every website of the process with it, write after write.
  it('keep no row the function would refuse, so the others are written', async () => {
    const { measures, sent, lost } = stand();
    const wrong = [
      { ...one()[0], kind: 'visitors' },
      { ...one()[0], kind: undefined },
      { ...one()[0], tenantId: SITE.tenantId.toUpperCase() },
      { ...one()[0], tenantId: 'x' },
      { ...one()[0], siteId: `${SITE.siteId}'` },
      { ...one()[0], siteId: undefined },
    ] as unknown as Parameters<typeof measures.add>[0];
    measures.add(wrong);
    expect(measures.sites()).toBe(0);
    measures.add([...wrong, ...one()]);
    await measures.write();
    expect(sent).toEqual([[{ ...one()[0], hour: '2027-01-05T12:00:00.000Z' }]]);
    expect(lost).toEqual([]);
  });

  it('count nothing for a number that is none', () => {
    const { measures } = stand();
    measures.add(
      [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY].flatMap((n) => one(newId(), n)),
    );
    expect(measures.sites()).toBe(0);
  });
});

describe('around the real app', () => {
  it('every answer is byte for byte the same, and the numbers reach the table of its website alone', async () => {
    vi.stubEnv('SITES_DOMAIN', SITES);
    const site = await onlineSite(example('consultancy'));
    const { tenantId } = site.t;
    try {
      const assets = madeAssets();
      const app = createSiteApp({ routes: siteRoutes({ assets: () => assets }), assets });
      const counted = measured(app);
      const said = async (one: typeof app | typeof counted, url: string) => {
        const answer = await ask(one, url, { headers: { host: new URL(url).host } });
        return [answer.status, await answer.text(), Object.fromEntries(answer.headers)];
      };
      const paths = ['/', '/services', '/sv', '/nothing', '/robots.txt', '/_s/style/fonts/x.woff2'];
      for (const path of paths) {
        const url = `https://${site.host}${path}`;
        expect(await said(counted, url), path).toEqual(await said(app, url));
      }
      // A made-up host: the same plain 404, asked of the database once by the gate and not by counting.
      const nobody = `https://${freeName()}/`;
      expect(await said(counted, nobody)).toEqual(await said(app, nobody));
      expect(processSiteHosts().kept?.(new URL(nobody).host)).toBeNull();

      addSiteMeasures([{ tenantId, siteId: site.siteId, kind: 'failed_entries', count: 2 }]);
      const rows = () =>
        withConn('migrator', 'platform', (c) =>
          c.query<{ site: string; kind: string; n: number }>(
            `select site_id::text as site, kind, count::int as n from platform.site_measures
              where tenant_id = $1::uuid order by kind`,
            [tenantId],
          ),
        );
      // The first answer began the write; the rest of this process waits for its half minute.
      await expect
        .poll(rows, { timeout: 4_000 })
        .toEqual([{ site: site.siteId, kind: 'requests', n: 1 }]);
    } finally {
      await wait(0);
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.site_measures where tenant_id = $1::uuid', [tenantId]),
      );
      await removeSiteNames();
      await purgeTenant(tenantId);
    }
  });

  it('costs a request next to nothing', async () => {
    const { measures } = stand();
    const answer = new Response('ok');
    const bare = { fetch: () => Promise.resolve(answer) };
    const counted = measured(bare, { measures, siteOf: () => SITE });
    const request = GET();
    const median = async (app: { fetch(r: Request): Response | Promise<Response> }) => {
      const times: number[] = [];
      for (let i = 0; i < 10_000; i++) {
        const from = performance.now();
        await app.fetch(request);
        times.push(performance.now() - from);
      }
      return (times.sort((x, y) => x - y)[5_000] ?? 0) * 1_000;
    };
    await median(counted);
    const [without, with_] = [await median(bare), await median(counted)];
    console.log(`measured(): ${(with_ - without).toFixed(1)} microseconds a request (median)`);
    expect(with_ - without).toBeLessThan(50);
  });
});
