// KWS5: how fast are the pages of 10,000 websites served from one process?
//
//   node tools/kpi/sites.mjs --only KWS5 [--gate]       the measurement: five minutes
//     [--sites <n>] [--seconds <n>]                     a trial with so many sites, for so long
//     [--keep]                                          keeps the database for the next run
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
// - A database of its own (./load-database.mjs): 5,000 companies with two live websites of ten pages
//   each, each with a version, the one before it, and a person's yes to both (./load-seed.ts).
// - `apps/site` as it is started, with the limits it sets, in a process and on a core of its own; on
//   another core the visitors (./load-client.mjs): 500 requests a second whatever the answers do, a
//   time runs from the moment a request was due. One in twenty is for a page nobody asked for
//   before, of a website nobody asked for before: its name, version and document are new to every
//   memory of the app, and what it kept of the company from its other website ran out minutes ago
//   (./load-plan.mjs, `newPages`). PostgreSQL and the disk have theirs, which nobody can empty here.
// - The others are for pages that are asked for again and again. What the app keeps of a website runs
//   out after 10 to 30 s, so some of them wait for a statement too, as they do in life.
// - Target: the 95th percentile at most 50 ms for a page asked for again and 250 ms for a new one, no
//   error, and at most five connections to the database, counted by the database four times a second.
// - Said besides: the memory of the app; a page that waits for the company's data and is therefore
//   never kept, a picture and a style sheet; and two trials without a target, each with an app of its
//   own: a tenant database that stops to answer among five (./load-relay.mjs), and the door waiting
//   at its rows with every connection of the platform it can get, asking for both, while pages are
//   read (./kws5-door.ts). `@erp/db` leaves one of the two to the pages.
import { randomBytes } from 'node:crypto';
import { Agent } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import postgres from 'postgres';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import { askOver } from './cache.mjs';
import { appEnv } from './kws6.mjs';
import { running } from './lib.mjs';
import { addressOf, siteDatabase } from './load-database.mjs';
import { judgePages, MOST_KNOWN_MS, MOST_NEW_MS, sumOf, wordsOf } from './load-judge.mjs';
import {
  contactSite,
  DATABASES,
  DOMAIN,
  evenly,
  hostOf,
  knownPages,
  mixedLoad,
  NEW_IN,
  newPages,
  parseArgs,
  RATE,
  SILENT,
  warmUpOf,
} from './load-plan.mjs';
import {
  busyOf,
  coreTimes,
  freePort,
  keepAwake,
  loadBefore,
  machineCores,
  memoryOf,
  runsOn,
  startOn,
  untilHealthy,
} from './load-processes.mjs';

/** How often the connections are counted. */
const COUNT_EVERY_MS = 250;
/** The requests a second of all that is only said. */
const BESIDE_RATE = 50;

export const kpi = {
  id: 'KWS5',
  target: `p95 at most ${MOST_KNOWN_MS} ms for a page from memory and ${MOST_NEW_MS} ms for a new one, 0 errors, at 500 requests a second over 10,000 websites of 5,000 companies`,
};

/** The environment of a website server on `database`, as its hosting project has it. */
export const siteEnv = (root, database) => ({
  ...appEnv(root, database.env),
  SITES_DOMAIN: DOMAIN,
  SITES_SIGNING_KEY: randomBytes(32).toString('hex'),
});

/** Starts `program`, a website server, and waits until it is healthy; gives it with its `port`. */
export async function startSite(defer, { root, env, core, program = 'apps/site/server/index.ts' }) {
  const port = await freePort();
  const app = startOn(defer, { root, env: { ...env, PORT: String(port) }, args: [program], core });
  await untilHealthy(app, port, `health.${DOMAIN}`);
  return { ...app, port };
}

/** The visitors, on their core. */
export const startVisitors = (defer, { root, env, core, sites }) =>
  startOn(defer, {
    root,
    env,
    args: ['tools/kpi/sites/load-client.mjs', JSON.stringify({ sites })],
    core,
  });

/** Counts the connections of the app to `database` until `stop()`, which gives the most there were. */
function watchConnections(sql, database) {
  let most = 0;
  let here = true;
  const count = async () => {
    const [{ open }] = await sql.unsafe(
      `select count(*)::int as open from pg_stat_activity
        where datname = $1 and usename = 'erp_client'`,
      [database],
    );
    most = Math.max(most, open);
  };
  const watching = (async () => {
    while (here) {
      await count();
      await wait(COUNT_EVERY_MS);
    }
  })();
  // Heard of when it is stopped; the load goes on until then.
  watching.catch(() => {});
  return {
    async stop() {
      here = false;
      await watching;
      return most;
    },
  };
}

/** The addresses of what is no page that is kept: one that waits for data, a picture, a style sheet. */
async function otherAddresses(port, { sites, pictures }) {
  const agent = new Agent();
  const waiting = hostOf(contactSite(sites));
  const { status, headers } = await askOver(agent, port, { host: waiting, path: '/' });
  const keep = String(headers['cache-control']);
  if (status !== 200 || !keep.includes('no-store')) {
    throw new Error(`the page that waits for data answers ${status}, ${keep}`);
  }
  const [[host, picture]] = Object.entries(pictures);
  const { body } = await askOver(agent, port, { host, path: '/' });
  const style = /\/_s\/style\/[0-9a-f-]+\.css/.exec(body.toString('utf8'))?.[0];
  if (style === undefined) throw new Error(`the page of ${host} names no style sheet`);
  return [
    { kind: 'waiting', host: waiting, path: '/' },
    { kind: 'picture', host, path: picture },
    { kind: 'style', host, path: style },
  ];
}

/** The kinds of an answer of the visitors; throws when one was wrong where nothing disturbs the app. */
function wholeOf({ kinds }) {
  for (const [kind, one] of Object.entries(kinds)) {
    if (sumOf(one.wrong) > 0) throw new Error(`${kind}, asked in peace: ${wordsOf(one)}`);
  }
  return kinds;
}

async function askOthers(app, visitors, { args, pictures }) {
  const seconds = Math.min(5, args.seconds);
  const said = {};
  for (const one of await otherAddresses(app.port, { sites: args.sites, pictures })) {
    const list = evenly(Array(seconds * BESIDE_RATE).fill(one), BESIDE_RATE, one.kind);
    Object.assign(said, wholeOf(await visitors.ask({ list, port: app.port, check: false })));
  }
  return `a page that waits for the company's data ${wordsOf(said.waiting)}; a picture ${wordsOf(said.picture)}; a style sheet ${wordsOf(said.style)}`;
}

/** One of five tenant databases stops to answer, while the websites of all five are read. */
async function silentDatabase(defer, { root, env, cores, visitors, args, others }) {
  const straight = new URL(env.TENANT_DATABASE_URL);
  const to = { host: straight.hostname, port: Number(straight.port || 5432) };
  const relay = startOn(defer, {
    root,
    env,
    args: ['tools/kpi/sites/load-relay.mjs', JSON.stringify({ to })],
    core: cores?.load,
  });
  const through = new URL(straight);
  through.hostname = '127.0.0.1';
  through.port = String(await relay.ask({ open: SILENT }));
  const ways = Object.fromEntries(
    others.map(({ id, name }) => [
      `TENANT_DATABASE_URL_${id.toUpperCase()}`,
      addressOf(id === SILENT ? through : straight, name),
    ]),
  );
  const app = await startSite(defer, { root, env: { ...env, ...ways }, core: cores?.site });
  const seconds = Math.min(15, args.seconds);
  const load = () => mixedLoad({ sites: args.sites, seconds, rate: BESIDE_RATE });
  // All pages once and more, so that both states have the same in memory.
  await visitors.ask({ list: load(), port: app.port });
  const before = wholeOf(await visitors.ask({ list: load(), port: app.port }));
  if (!((await relay.ask({ count: SILENT })) > 0)) throw new Error('nothing went over the relay');
  await relay.ask({ silence: SILENT });
  const during = (await visitors.ask({ list: load(), port: app.port })).kinds;
  return `one tenant database of ${DATABASES.length} does not answer, ${BESIDE_RATE} requests a second for ${seconds} s: websites of the other four ${wordsOf(during.other)}, before ${wordsOf(before.other)}; websites on it ${wordsOf(during.silent)}, before ${wordsOf(before.silent)}`;
}

/** The door asks for both connections of the platform again and again, while pages are read. */
async function heldDoor(defer, { root, env, cores, visitors, args, sql }) {
  const program = 'tools/kpi/sites/kws5-door.ts';
  const app = await startSite(defer, { root, env, core: cores?.site, program });
  const keys = await app.ask({ keys: true });
  await visitors.ask({ known: true, port: app.port });
  const seconds = Math.min(10, args.seconds);
  const known = knownPages(args.sites);
  // This app was asked for the known ones only, so all of these are new to it.
  const nextNew = newPages(args.sites);
  const list = Array.from({ length: seconds * BESIDE_RATE }, (_, i) => ({
    due: (i / BESIDE_RATE) * 1000,
    ...(i % NEW_IN === 0
      ? { kind: 'new', ...nextNew() }
      : { kind: 'known', ...known[i % known.length] }),
  }));
  const [asked, ends] = await sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      'select 1 from platform.door_marks where key = any($1::text[]) for update',
      [keys],
    );
    if (rows.length !== keys.length) throw new Error('the marks of the door are not there');
    const holding = app.ask({ hold: seconds * 1000 });
    return [await visitors.ask({ list, port: app.port }), await holding];
  });
  const counted = ends.filter(({ how }) => how === 'counted').length;
  if (counted > 0) throw new Error(`the door counted ${counted} times although its rows were held`);
  return `the door waits for ${seconds} s at rows somebody holds and asks for both platform connections (${ends.length} tries, each given up after ${Math.min(...ends.map(({ ms }) => ms))} to ${Math.max(...ends.map(({ ms }) => ms))} ms): known pages ${wordsOf(asked.kinds.known)}; new ones ${wordsOf(asked.kinds.new)}`;
}

export async function measure({ argv, root }) {
  const args = parseArgs(argv);
  if (args.part !== null) throw new Error('--part belongs to KWS7');
  return running(async (defer) => {
    const machine = loadBefore();
    const cores = machineCores();
    if (cores === null && !args.small) throw new Error('the app and its load need cores apart');
    const database = await siteDatabase(defer, { root, args });
    const env = siteEnv(root, database);
    const { MIGRATOR_PLATFORM_DATABASE_URL: url } = database.env;
    const sql = postgres(url, { max: 1, onnotice: () => {}, types: JSON_TYPES });
    defer(() => sql.end({ timeout: 1 }));

    const awake = keepAwake(defer, { root, env });
    const app = await startSite(defer, { root, env, core: cores?.site });
    const visitors = startVisitors(defer, { root, env, core: cores?.load, sites: args.sites });
    const watch = watchConnections(sql, database.name);
    await visitors.ask({ known: true, port: app.port });
    const warmUp = { seconds: warmUpOf(args.seconds), seed: 1 };
    await visitors.ask({ load: warmUp, port: app.port });
    if (cores && !(runsOn(app.pid, cores.site) && runsOn(visitors.pid, cores.load))) {
      throw new Error('the app and its visitors are not on their cores');
    }

    const times = coreTimes();
    const load = await visitors.ask({ load: { seconds: args.seconds }, port: app.port });
    const busy = busyOf(times, coreTimes());
    const memory = memoryOf(app.pid);
    const connections = await watch.stop();
    const judged = judgePages({ load, connections });

    const asked = { root, env, cores, visitors, args, sql, others: database.others };
    const said = [];
    try {
      said.push(await askOthers(app, visitors, { args, pictures: database.pictures }));
      said.push(await silentDatabase(defer, asked));
      said.push(await heldDoor(defer, asked));
    } catch (error) {
      // An app that misses its target may well fail here too; that must not hide the miss.
      if (judged.pass) throw error;
      said.push(`broken off, ${error.message}`);
    }
    const detail = [
      ...(judged.pass ? [] : [`missed: ${judged.missed.join('; ')}`]),
      `known pages ${wordsOf(load.kinds.known)}; new ones ${wordsOf(load.kinds.new)}`,
      `${load.sent} requests in ${args.seconds} s, each timed from when it was due, sent at most ${Math.round(load.latestMs)} ms late`,
      `at most ${connections} connections; memory of the app ${memory.now} MB at the end, ${memory.most} MB at most`,
      `${database.made.tenants} companies, ${database.made.sites} websites, ${database.made.pages} pages, ${database.made.size}${database.kept ? ', kept from the last run' : ''}`,
      `core ${cores ? `${cores.site} the app, ${cores.load} the visitors, the database free` : 'of each process left to the machine'}; busy ${busy.join('/')} %, load of the machine before ${machine}${awake ? ', cores kept awake' : ''}`,
      ...said.map((text) => `no target: ${text}`),
    ].join('. ');
    const { value, pass } = judged;
    const reading = args.small
      ? null
      : `p95 ${value.knownP95Ms} ms from memory and ${value.newP95Ms} ms for a new page, ${value.errors} errors, at ${RATE} requests a second for ${args.seconds} s`;
    return { value, pass, detail, reading };
  });
}
