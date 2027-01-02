// What KWS12 (./kws12.mjs) runs beside the worker: `node --import tsx tools/kpi/sites/kws12-child.ts
// <mode> <json>`, its environment pointed at the measurement's own database. Each ends with a line
// `KWS12 <json>`.
//
//   probes  { tenants, perSecond }          until its input ends: one event after another, each of which an
//                                           automation job takes
//   ask     {}                              which companies have page views, asked as the schedule does
//   route   { tenantId, siteId, versionId, pages, line, block, strangers, ms }
//                                           the flood at `POST /_s/v` of one site
//   clean   { tenants, days }               `sites.visits-clean` for these companies, so many days on
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '../../../packages/db/src/id.ts';
import { commitChange, getTenantDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import type { JobContext } from '../../../packages/jobs/src/index.ts';
import { createSiteApp } from '../../../packages/server/src/sites/app.ts';
import { tenantsWithRows } from '../../../packages/server/src/sites/visits/among.ts';
import { cleanVisits } from '../../../packages/server/src/sites/visits/keep.ts';
import { visitRoutes } from '../../../packages/server/src/sites/visits/route.ts';
import { BEACON, VISITOR_COOKIE } from '../../../packages/site/src/index.ts';
import { sleep } from '../../rehearse/lib.mjs';
import { timesOf } from './kws12-plan.ts';
import { ROUTE_HOST } from './kws12-rows.ts';

const PROBE_TOPIC = 'kws12.probe';
const answer = (value: unknown): void => console.log(`KWS12 ${JSON.stringify(value)}`);

async function probes({ tenants, perSecond }: { tenants: string[]; perSecond: number }) {
  let over = false;
  process.stdin.on('end', () => {
    over = true;
  });
  process.stdin.resume();
  const started = Date.now();
  let sent = 0;
  while (!over) {
    const tenantId = tenants[(sent * 7_919) % tenants.length] as string;
    await commitChange(getTenantDb(tenantId), {
      actor: { userId: null, staffId: null, requestId: `kws12:${newId()}` },
      action: 'kws12.probe',
      object: { kind: 'tenant', id: tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [{ topic: PROBE_TOPIC, payload: {} }],
    });
    sent += 1;
    const due = started + (sent * 1_000) / perSecond;
    if (due > Date.now()) await sleep(due - Date.now());
  }
  answer({ sent });
}

async function ask({ tenants }: { tenants: string[] }) {
  const among = tenantsWithRows('beacons');
  // The first time each company's place and limits are looked up; a worker asks every minute.
  const took: number[] = [];
  let named = 0;
  for (let i = 0; i < 3; i += 1) {
    const from = performance.now();
    named = (await among('main', tenants)).length;
    took.push(Math.round(performance.now() - from));
  }
  answer({ tenants: tenants.length, named, took });
}

interface RouteFlood {
  tenantId: string;
  siteId: string;
  versionId: string;
  pages: string[];
  line: number;
  block: number;
  strangers: number;
  ms: number;
}
/** What one of the three sent, and how many answers were none of ours. */
interface Sent {
  who: string;
  visitors: { id: string; sent: number }[];
  other: number;
}

async function route(given: RouteFlood) {
  const { tenantId, siteId, versionId, pages, ms } = given;
  const people = { line: 60, block: 60, strangers: 150 };
  const made = Object.fromEntries(
    Object.entries(people).map(([who, n]) => [
      who,
      Array.from({ length: n }, () => ({
        id: newId(),
        token: randomBytes(32).toString('base64url'),
      })),
    ]),
  );
  const all = Object.values(made).flat();
  await withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.site_visitors (tenant_id, id, site_id, token_hash, basis, scripted, marketing)
       select $1::uuid, v.id, $2::uuid, v.hash, 'yes', true, true
         from unnest($3::uuid[], $4::text[]) v (id, hash)`,
      [
        tenantId,
        siteId,
        all.map(({ id }) => id),
        all.map(({ token }) => createHash('sha256').update(token).digest('hex')),
      ],
    );
    await c.query('commit');
  });
  let errors = 0;
  const app = createSiteApp({
    routes: visitRoutes(),
    reportError: () => {
      errors += 1;
    },
  });
  const hex = (n: number) => n.toString(16);
  /** Addresses of a /56 in turns over its lines, of a /48 over all its /56, and people from everywhere. */
  const address = {
    line: (i: number, n: number) =>
      `2001:db8:1:1${hex((i + n) % 256).padStart(2, '0')}::${hex(i + 1)}`,
    block: (i: number, n: number) =>
      `2001:db8:2:${hex(((i * 131 + n) * 257) % 65_536)}::${hex(i + 1)}`,
    strangers: (i: number) => (i % 3 === 0 ? `2001:db8:${hex(0x100 + i)}:1::5` : `203.0.113.${i}`),
  };
  const send = async (who: keyof typeof people): Promise<Sent> => {
    const group = made[who] as (typeof made)[string];
    // Each visitor sends one message after another, so the order of the rows is that of their times.
    const pause = (group.length * 60_000) / given[who];
    // A number and not an end, so that a slow machine sends as much.
    const each = Math.ceil(ms / pause);
    const sent = group.map(({ id }) => ({ id, sent: 0 }));
    let other = 0;
    await Promise.all(
      group.map(async ({ token }, i) => {
        await sleep((pause * i) / group.length);
        for (let n = 0; n < each; n += 1) {
          const begun = Date.now();
          const body = new URLSearchParams({
            v: versionId,
            p: who === 'strangers' ? (pages[n % pages.length] as string) : 'home',
          });
          for (const e of ['view', 'seen:hero', `click:hero.${1 + (n % BEACON.link)}.page`]) {
            body.append('e', e);
          }
          const response = await app.request(`https://${ROUTE_HOST}/_s/v`, {
            method: 'POST',
            headers: {
              host: ROUTE_HOST,
              'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
              origin: `https://${ROUTE_HOST}`,
              'x-forwarded-for': address[who](i, n),
              'x-vercel-ip-country': 'US',
              cookie: `${VISITOR_COOKIE}=${token}`,
            },
            body: String(body),
          });
          if (response.status !== 204) other += 1;
          (sent[i] as (typeof sent)[number]).sent += 1;
          const left = pause - (Date.now() - begun);
          if (left > 0) await sleep(left);
        }
      }),
    );
    return { who, visitors: sent, other };
  };
  const done = await Promise.all([send('line'), send('block'), send('strangers')]);
  answer({ errors, done });
}

async function clean({ tenants, days }: { tenants: string[]; days: number }) {
  const now = new Date(Date.now() + days * 86_400_000);
  const took: number[] = [];
  const changes: number[] = [];
  let runs = 0;
  const waiting = tenants.values();
  // Two at once, as one worker does the jobs of its queue `bulk`.
  const lane = async () => {
    for (const tenantId of waiting) {
      const from = performance.now();
      const db = getTenantDb(tenantId);
      const ctx: JobContext = {
        job: 'sites.visits-clean',
        tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db,
        actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
        idempotencyKey: `sites.visits-clean:${tenantId}:kws12`,
        commit: async (change) => {
          const begun = performance.now();
          try {
            return await commitChange(db, change);
          } finally {
            changes.push(performance.now() - begun);
          }
        },
      };
      for (let more = true; more; ) {
        runs += 1;
        more = (await cleanVisits(ctx, { now })) !== undefined;
      }
      took.push(performance.now() - from);
    }
  };
  await Promise.all([lane(), lane()]);
  answer({ runs, took: timesOf(took), changes: timesOf(changes) });
}

const [mode = '', json = '{}'] = process.argv.slice(2);
const given = JSON.parse(json);
// The list of companies is too long for an argument.
if (given.tenants === 'all') {
  given.tenants = (
    await withConn('migrator', 'platform', (c) =>
      c.query<{ id: string }>(
        `select id::text as id from platform.tenants where plan_key = 'kpi-visits' order by id`,
      ),
    )
  ).map(({ id }) => id);
}
const modes: Record<string, (given: never) => Promise<void>> = { probes, ask, route, clean };
const run = modes[mode];
if (!run) throw new Error(`unknown mode "${mode}"`);
await run(given as never);
process.exit(0);
