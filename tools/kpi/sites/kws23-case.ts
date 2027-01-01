// One case of KWS23 (./kws23.mjs): `node --import tsx tools/kpi/sites/kws23-case.ts <json>` with
// `{ part, domain }` and an IPC channel, its environment pointed at the database of this case.
//
//  1. 100 websites, each of a company of its own, online at a free address, with a picture; a staff
//     member signed in with both steps. Then it says `ready` and waits for the ports of the two
//     instances of the site app.
//  2. The stand-in of the network (./kws23-cache.mjs) before the instances, and the visitors: every
//     address of every website again and again, at most four times a second. An address has its first
//     visitor at a moment of its own within the first minute, so that the network's memory is of
//     every age when staff act, as it is on any day. Beside them somebody comes to every website each
//     three seconds over the link of an advertisement: the network has no such address yet, so the
//     instances are asked all the time and keep a row of the website at every moment.
//  3. Staff act through the staff app: part `one` stops 50 of the 100 with one call each, part `all`
//     switches every website off with one call. The clock starts when the procedure has answered.
//  4. The visitors go on for `WATCH_S`, and what they saw is sent to the parent.
import { once } from 'node:events';
import { Agent } from 'node:http';
import { createTestTenant } from '../../../packages/db/src/testing.ts';
import {
  addPicture,
  putVersion,
  withPicture,
} from '../../../packages/server/test/sites/serve-support.ts';
import { emptySite } from '../../../packages/server/test/sites/store-support.ts';
import { nameSite, setFeatures } from '../../../packages/server/test/sites/support.ts';
import { signInStaff, staffApp } from '../../../packages/server-admin/src/testing.ts';
import { getFrom, startNetwork } from './kws23-cache.mjs';
import { notebook, WATCH_S } from './kws23-judge.mjs';
import { running } from './lib.mjs';

const WEBSITES = 100;
/** Every second website is stopped in the part `one`: the more, the nearer to the worst moment. */
const STOP_EVERY = 2;
/** The network keeps an answer for a minute: after this long its memory has every age. */
const MINUTE_MS = 60_000;
const VISITORS = 6;
/** An address is asked again after this long at the earliest. */
const ROUND_MS = 250;
const LINK_MS = 3_000;
/** A page of the example that shows pictures and has neither `contact` nor `hours`. */
const PAGE = '/om-oss';

interface Website {
  n: number;
  tenantId: string;
  siteId: string;
  host: string;
  /** A name that stands on its pages and on no other website's. */
  name: string;
}
interface Address {
  key: string;
  site: string;
  kind: 'page' | 'style' | 'picture' | 'link';
  host: string;
  /** Another path each time for a link. */
  path(): string;
  name: string | null;
  /** Nobody asks before. */
  from: number;
  /** The least time between two visits. */
  everyMs: number;
}

const { part, domain } = JSON.parse(process.argv[2] ?? '{}') as {
  part: 'one' | 'all';
  domain: string;
};
const sleep = (ms: number) => new Promise((done) => setTimeout(done, Math.max(0, ms)));
const started = performance.now();
const say = (line: string) =>
  console.log(`kws23 ${part}: ${line} (${((performance.now() - started) / 1000).toFixed(1)} s)`);

async function makeWebsite(n: number): Promise<Website> {
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { 'sites.core': true });
  const siteId = await emptySite(t);
  const picture = await addPicture(t, siteId, `kws23 ${n}`, [480, 960]);
  const name = `Example Joinery No ${1000 + n}`;
  await putVersion(t, siteId, { ...withPicture(picture), name });
  const host = await nameSite(t.tenantId, siteId, `joinery-${1000 + n}.${domain}`);
  return { n, tenantId: t.tenantId, siteId, host, name };
}

/** The addresses of a website, taken from its own page as a browser does. */
async function addressesOf(one: Website, port: number, agent: Agent): Promise<Address[]> {
  const page = await getFrom({ port, agent, host: one.host, path: PAGE });
  const html = page.body.toString('utf8');
  const style = /\/_s\/style\/[^"/]+\.css/.exec(html)?.[0];
  const picture = /\/_s\/i\/[^"\s]+\.webp/.exec(html)?.[0];
  if (page.status !== 200 || !html.includes(one.name) || !style || !picture) {
    throw new Error(`${one.host} gave no page with a style and a picture (${page.status})`);
  }
  let visits = 0;
  const own = { site: one.siteId, host: one.host };
  const of = (kind: Address['kind'], path: () => string): Address => ({
    ...own,
    kind,
    path,
    key: `${one.host} ${kind}`,
    name: kind === 'page' || kind === 'link' ? one.name : null,
    from: 0,
    everyMs: kind === 'link' ? LINK_MS : 0,
  });
  return [
    of('page', () => PAGE),
    of('style', () => style),
    of('picture', () => picture),
    of('link', () => {
      visits += 1;
      return `${PAGE}?gclid=${one.n}-${visits}`;
    }),
  ];
}

await running(async (defer: (end: () => unknown) => void) => {
  process.once('disconnect', () => process.exit(1));
  const websites: Website[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (next < WEBSITES) {
        const n = next;
        next += 1;
        websites[n] = await makeWebsite(n);
      }
    }),
  );
  const staff = staffApp();
  const { cookie } = await signInStaff('owner');
  say(`${WEBSITES} websites are made`);

  process.send?.({ ready: true });
  const [{ ports }] = (await once(process, 'message')) as [{ ports: number[] }];
  const agent = new Agent({ keepAlive: true });
  defer(() => agent.destroy());
  const addresses: Address[] = [];
  for (const one of websites) {
    addresses.push(...(await addressesOf(one, ports[one.n % ports.length] as number, agent)));
  }
  const port = await startNetwork(defer, ports);

  const notes = notebook();
  const begun = performance.now();
  // Spread evenly, and those of one website far apart: 247 and the 400 addresses share no divisor.
  for (const [i, address] of addresses.entries()) {
    const turn = (i * 247) % addresses.length;
    address.from = begun + (turn / addresses.length) * MINUTE_MS;
  }
  let over = false;
  const visit = async (address: Address) => {
    const { host, name } = address;
    const answer = await getFrom({ port, agent, host, path: address.path() }).catch(() => null);
    notes.note(address, {
      at: performance.now(),
      status: answer?.status ?? 0,
      from: `${answer?.headers['x-vercel-cache']}`,
      own: name === null || answer === null || answer.body.includes(name),
    });
  };
  const visitors = Promise.all(
    Array.from({ length: VISITORS }, async (_, visitor) => {
      while (!over) {
        const round = performance.now();
        for (let i = visitor; i < addresses.length && !over; i += VISITORS) {
          const address = addresses[i] as Address;
          const now = performance.now();
          if (now < address.from) continue;
          address.from = now + address.everyMs;
          await visit(address);
        }
        await sleep(round + ROUND_MS - performance.now());
      }
    }),
  );
  defer(async () => {
    over = true;
    await visitors;
  });

  await sleep(begun + MINUTE_MS + 2_000 - performance.now());
  say('staff act');
  const act = async (procedure: string, input: object): Promise<number> => {
    const { status, data } = await staff.call(procedure, input, cookie);
    const at = performance.now();
    if (status !== 200) throw new Error(`${procedure}: ${status} ${JSON.stringify(data)}`);
    return at;
  };
  notes.begin();
  const stops: { site: string; at: number }[] = [];
  if (part === 'all') {
    const input = { on: false, expected: true, reason: 'Measured by KWS23' };
    const at = await act('staff.sites.switch', input);
    for (const { siteId } of websites) stops.push({ site: siteId, at });
  } else {
    for (const { n, tenantId, siteId } of websites) {
      if (n % STOP_EVERY !== 0) continue;
      const input = { tenantId, siteId, code: 'fraud', reason: 'Measured by KWS23' };
      stops.push({ site: siteId, at: await act('staff.sites.stop', input) });
    }
  }
  await sleep((stops.at(-1)?.at ?? 0) + WATCH_S * 1000 - performance.now());
  over = true;
  await visitors;
  const until = performance.now();
  say('the visitors are done');
  await new Promise((done) => {
    process.send?.({ result: { notes: notes.notes(), stops, until } }, done);
  });
});
process.exit(0);
