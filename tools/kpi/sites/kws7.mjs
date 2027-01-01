// KWS7: is the business app as fast as before while the websites are read, and its first load no larger?
//
//   node tools/kpi/sites.mjs --only KWS7 [--gate]       the measurement
//     [--sites <n>] [--seconds <n>]                     a trial of the timing alone, with short turns
//     [--part timing] [--part bundle]                   a trial of one half, as it is measured
//     [--keep]                                          keeps the database for the next run
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
// **The timing.** The database of KWS5 (./load-database.mjs), and in it the demo workspace `acme`
// with 1,000 deals. On the host the websites are a project of their own and share only the database
// with the client app, so here each process has a core of its own: the client API, the people whose
// calls are timed (./kws7-times.mjs), the visitors of the websites (./load-client.mjs), the website
// server; the database has none and takes from all. Every core is kept awake (./kws9-awake.mjs).
// - The people ask from the first second to the last for `records.list` and for the home page, that
//   is for every call its code makes (./kws7-home.mjs); the time runs from when a call was due.
// - Beside them, in turns whose order is drawn (./load-plan.mjs, `turnsOf`): nothing; the load of
//   KWS5; the control load, which comes from the same visitors at the same rate and sends the
//   database as many statements, all of them `select 1` (./load-control.mjs), on the core of the
//   website server. How many that is the way of the website server to its database counts
//   (./load-relay.mjs). So a client app that is as slow beside the control lacks a machine and does
//   not suffer from our code.
// - Before and after all turns lies a quiet stretch; `quietRatio` is the second over the first, of the
//   list or of the page, whichever is larger. Over 1.05 the reading does not count.
// - Two more are taken when the first does not count, and when it swings by more than the margin: the
//   95 % interval of one of its ratios is wider than 0.05. Then the middle one of those that count is
//   the reading, the worse of two. None counts: no reading.
//
// **The bundle.** The client app at the merge base with `origin/main`, now, and now without the
// feature keys this track registered, which the app loads first by a rule of the repository
// (./kws7-bundle.mjs). How much the first load grew with them is told, and how much the English text
// catalog did, which the app loads first too.
//
// Target: the 95th percentile with the load at most 1.05 times that without it, for both; without the
// keys the text of every file of the client but the text catalogs as it was, not a byte more or less,
// and no file of packages/site read for it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { psqlAsync } from '../../db/lib.mjs';
import { siteEnv, startSite, startVisitors } from './kws5.mjs';
import { buildAll } from './kws7-bundle.mjs';
import { HOST } from './kws7-people.mjs';
import { differencesOf } from './kws7-texts.mjs';
import { running } from './lib.mjs';
import { databaseOf, siteDatabase } from './load-database.mjs';
import {
  countedOf,
  isEnough,
  judgeBeside,
  MOST_RATIO,
  readingOf,
  readingWords,
} from './load-judge.mjs';
import {
  knownSites,
  NEW_IN,
  PAGES,
  PER_SECOND,
  parseArgs,
  RATE,
  timesOf,
  turnsOf,
  warmUpOf,
} from './load-plan.mjs';
import {
  busyOf,
  coreTimes,
  freePort,
  keepAwake,
  loadBefore,
  machineCores,
  runOn,
  runsOn,
  startOn,
  untilHealthy,
} from './load-processes.mjs';
import { envOf } from './server-base.mjs';

const DEALS = 1_000;
const DEALS_TRIAL = 120;

export const kpi = {
  id: 'KWS7',
  target: `p95 of records.list and of the home page's calls at most ${MOST_RATIO} times while the websites are read; without the track's own feature keys every file of the client app but the text catalogs as at the merge base, and nothing of packages/site in it`,
};

/** The client app beside its people: a workspace on `localhost`, mail in a folder, no foreign service. */
const clientEnv = (env, { port, inbox }) => ({
  ...env,
  APP_DOMAIN: port === undefined ? 'localhost' : `localhost:${port}`,
  APP_ENV: 'development',
  FAKE_INBOX_DIR: inbox,
  RESEND_API_KEY: '',
  STRIPE_SECRET_KEY: '',
  MIN_CLIENT_BUILD: '',
  ...(port !== undefined && { PORT: String(port) }),
});

/** The demo workspace with its deals; gives the list that is timed. */
async function makeWorkspace(defer, { root, env, name, deals }) {
  await runOn(defer, { root, env, args: ['tools/seed/index.mjs', '--urls-from-env'] });
  // One person asks for more in a minute than a person does: no limit counts here.
  await psqlAsync(
    `insert into platform.tenant_overrides (tenant_id, limits)
     select tenant_id, '{"rate.user": 1000000, "rate.tenant": 1000000}'
       from platform.tenant_domains where hostname = '${HOST}'
     on conflict (tenant_id) do update
       set limits = platform.tenant_overrides.limits || excluded.limits`,
    { db: name },
  );
  const args = ['tools/kpi/sites/kws7-records.mjs', JSON.stringify({ deals })];
  const output = await runOn(defer, { root, env, args });
  await psqlAsync('vacuum analyze', { db: name });
  return JSON.parse(output.at(-1));
}

/** Everything that runs while the times are taken; `parts` are its processes. */
async function startAll(defer, { root, args, cores, inbox, database }) {
  const { env, added: query } = database;
  const port = await freePort();
  const apiEnv = clientEnv(env, { port, inbox });
  const program = 'apps/client/server/index.ts';
  const api = startOn(defer, { root, env: apiEnv, args: [program], core: cores?.api });
  await untilHealthy(api, port, `localhost:${port}`);

  const said = JSON.stringify({ port, inbox });
  const home = await runOn(defer, {
    root,
    env: apiEnv,
    args: ['tools/kpi/sites/kws7-home.mjs', said],
  });
  const people = startOn(defer, {
    root,
    env: apiEnv,
    args: ['tools/kpi/sites/kws7-times.mjs', said],
    core: cores?.times,
    tsx: false,
  });
  const calls = {
    list: { path: '/api/rpc/records/list', body: { json: query } },
    home: JSON.parse(home.at(-1)),
  };
  await people.ask({ calls });

  const own = siteEnv(root, database);
  const straight = new URL(own.PLATFORM_DATABASE_URL);
  const to = { host: straight.hostname, port: Number(straight.port || 5432) };
  const relay = startOn(defer, {
    root,
    env: own,
    args: ['tools/kpi/sites/load-relay.mjs', JSON.stringify({ to })],
    core: cores?.load,
  });
  const way = await relay.ask({ open: 'site' });
  const through = (url) => {
    const address = new URL(url);
    address.hostname = '127.0.0.1';
    address.port = String(way);
    return address.href;
  };
  const sites = await startSite(defer, {
    root,
    env: {
      ...own,
      PLATFORM_DATABASE_URL: through(own.PLATFORM_DATABASE_URL),
      TENANT_DATABASE_URL: through(own.TENANT_DATABASE_URL),
    },
    core: cores?.site,
  });
  const control = startOn(defer, {
    root,
    env: own,
    args: ['tools/kpi/sites/load-control.mjs'],
    core: cores?.site,
  });
  const controlPort = await control.ask({ listen: true });
  const visitors = startVisitors(defer, { root, env: own, core: cores?.load, sites: args.sites });
  const awake = keepAwake(defer, { root, env: own });
  const placed = [
    [api, 'api'],
    [people, 'times'],
    [visitors, 'load'],
    [relay, 'load'],
    [sites, 'site'],
    [control, 'site'],
  ];
  if (cores && !placed.every(([{ pid }, name]) => runsOn(pid, cores[name]))) {
    throw new Error('a process is not on its core');
  }
  return { people, relay, sites, control, controlPort, visitors, awake, calls };
}

/** One load, `state` of ./load-plan.mjs; throws when the websites or the control did not hold it. */
async function sendLoad(all, state, seconds, seed) {
  const port = state === 'load' ? all.sites.port : all.controlPort;
  const load = { seconds, seed };
  const { planned, kinds } = await all.visitors.ask({ load, port, check: state === 'load' });
  const answered = Object.values(kinds).reduce((sum, { times }) => sum + times.length, 0);
  if (answered !== planned) {
    const wrong = Object.values(kinds).map((kind) => JSON.stringify(kind.wrong));
    const failed = `${planned - answered} of ${planned} requests`;
    throw new Error(`${failed} of the ${state} failed: ${wrong}`);
  }
  return planned;
}

/** The statements the website server sends for one request, from all that was counted so far. */
async function learnStatements(all, sent) {
  const statements = (await all.relay.ask({ count: 'site' })) - all.before;
  const perRequest = statements / sent.load;
  if (!(perRequest > 0)) {
    throw new Error(`the websites sent ${statements} statements for ${sent.load} requests`);
  }
  await all.control.ask({ perRequest });
  return perRequest;
}

/** One reading: all turns, with the people asking from the first to the last. */
async function readOnce(all, times, seed) {
  const turns = turnsOf(times, seed);
  const sent = { load: all.warm, control: 0 };
  const start = Date.now() + 1_000;
  const samples = all.people.ask({ turns, start });
  const busy = {};
  const before = await all.control.ask({ count: true });
  let perRequest = await learnStatements(all, sent);
  for (const [i, { kind, from, to }] of turns.entries()) {
    const at = start + from * 1000;
    if (Date.now() > at) {
      throw new Error(`the ${turns[i - 1]?.kind} of turn ${i - 1} was not answered in its time`);
    }
    await wait(at - Date.now());
    const cores = coreTimes();
    if (kind === 'load' || kind === 'control') {
      sent[kind] += await sendLoad(all, kind, to - from, seed * 1_000 + i);
    } else await Promise.race([wait((to - from) * 1000), samples]);
    const share = busyOf(cores, coreTimes());
    busy[kind] ??= share.map(() => []);
    for (const [core, percent] of share.entries()) busy[kind][core].push(percent);
    if (kind === 'load') perRequest = await learnStatements(all, sent);
  }
  const taken = await samples;
  const reading = readingOf(turns, taken);
  // Every time of the last readings, for whoever looks for what a number comes from.
  writeFileSync(join(all.folder, `reading-${seed}.json`), JSON.stringify({ turns, taken }));
  const statements = (await all.control.ask({ count: true })) - before;
  all.warm = sent.load;
  const mean = (list) => Math.round(list.reduce((sum, one) => sum + one, 0) / list.length);
  return {
    ...reading,
    perRequest,
    controlPerRequest: statements / sent.control,
    busy: Object.fromEntries(Object.entries(busy).map(([kind, of]) => [kind, of.map(mean)])),
  };
}

/** The first half: gives every reading and the one that counts. */
async function timeBoth(defer, { root, args, cores }) {
  const inbox = mkdtempSync(join(tmpdir(), 'kws7-inbox-'));
  defer(() => rmSync(inbox, { recursive: true, force: true }));
  const deals = args.small && args.part === null ? DEALS_TRIAL : DEALS;
  const more = (env) =>
    makeWorkspace(defer, { root, env: clientEnv(env, { inbox }), name: databaseOf(args), deals });
  const database = await siteDatabase(defer, { root, args, more });
  const all = await startAll(defer, { root, args, cores, inbox, database });

  all.folder = join(root, '.tmp', 'kws7-times');
  rmSync(all.folder, { recursive: true, force: true });
  mkdirSync(all.folder, { recursive: true });

  // Everything that is asked for is asked for before it counts, and in every state.
  const times = timesOf(args);
  await all.visitors.ask({ known: true, port: all.sites.port });
  all.before = await all.relay.ask({ count: 'site' });
  const warm = warmUpOf(args.seconds);
  all.warm = await sendLoad(all, 'load', warm, 1);
  await learnStatements(all, { load: all.warm });
  await sendLoad(all, 'control', warm, 2);
  const warmTurn = { kind: 'warm', from: 0, to: warm * 2, counts: 0 };
  const warmed = await all.people.ask({ turns: [warmTurn], start: Date.now() + 200 });
  if (warmed.some(({ ok }) => !ok)) throw new Error('a call of the client API failed');

  const readings = [];
  const once = args.small && args.part === null;
  do {
    readings.push(await readOnce(all, times, readings.length + 1));
  } while (!once && !isEnough(readings));
  const calls = all.calls.home.map((part) => part.map(({ path }) => path.split('/api/').at(-1)));
  return { database, readings, calls, awake: all.awake };
}

const listed = (busy) =>
  Object.entries(busy)
    .map(([kind, cores]) => `${kind} ${cores.join('/')}`)
    .join(', ');

/** The detail of the timing. */
function timingWords({ database, readings, calls, awake }, { cores, machine, args }) {
  const { rounds, turn, quiet } = timesOf(args);
  const counted = countedOf(readings);
  const last = counted ?? readings.at(-1);
  const said = readings.map((one, i) =>
    readings.length === 1
      ? readingWords(one)
      : `reading ${i + 1}${one === counted ? ', which counts' : ''}: ${readingWords(one)}`,
  );
  return [
    ...said,
    `${rounds} turns of ${turn} s for each state in an order that is drawn, ${quiet} s before and after; ${PER_SECOND.list} lists and ${PER_SECOND.home} pages a second, ${RATE} requests a second for websites`,
    `${last.perRequest.toFixed(2)} statements for one request of a website, ${last.controlPerRequest.toFixed(2)} for one of the control`,
    `the home page: ${calls.map((part) => part.join(' + ')).join(', then ')}`,
    `core ${cores ? `${cores.api} the client API, ${cores.times} its people, ${cores.load} the visitors and the way to the database, ${cores.site} the website server or the control, the database free` : 'of each process left to the machine'}; busy in percent: ${listed(last.busy)}; load of the machine before ${machine}${awake ? ', cores kept awake' : ''}`,
    `${database.made.tenants} companies, ${database.made.sites} websites, ${database.made.size}${database.kept ? ', kept from the last run' : ''}`,
  ];
}

const bundleWords = ({ commit, keys, base, now, without }) =>
  [
    `first load of the client app ${now.shellBytesGzip} bytes, ${base.shellBytesGzip} at ${commit.slice(0, 10)}`,
    `without the ${keys.length} feature keys registered since (${keys.join(', ') || 'none'}) ${without.shellBytesGzip}, and ${differencesOf(base.texts, without.texts).length} of its ${without.texts.length} files have another text than there`,
    `${now.siteInputs.length} of its ${now.inputs} inputs are of packages/site`,
    `not judged: the English text catalog, which it loads first too, ${now.catalogBytesGzip} bytes, ${base.catalogBytesGzip} there`,
  ].join('; ');

/** A trial with too few websites says so before it begins; see `newPages`. */
function requireNewPages(args) {
  const { rounds, turn } = timesOf(args);
  const needed = Math.ceil(((rounds * turn + warmUpOf(args.seconds)) * RATE) / NEW_IN);
  const there = (args.sites - knownSites(args.sites)) * PAGES;
  if (needed <= there) return;
  throw new Error(`${args.sites} websites have ${there} new pages, a reading needs ${needed}`);
}

export async function measure({ argv, root }) {
  const args = parseArgs(argv);
  requireNewPages(args);
  const short = args.small && args.part === null;
  const wants = { bundle: !short && args.part !== 'timing', timing: args.part !== 'bundle' };
  return running(async (defer) => {
    const machine = loadBefore();
    const cores = machineCores();
    if (cores === null && !args.small) throw new Error('the timing needs four cores');
    const env = envOf(root, databaseOf(args));
    // First, so that nothing is built while the times are taken.
    const bundle = wants.bundle ? await buildAll(defer, { root, env }) : null;
    const timing = wants.timing ? await timeBoth(defer, { root, args, cores }) : null;
    const detail = [
      ...(timing ? timingWords(timing, { cores, machine, args }) : []),
      ...(bundle ? [bundleWords(bundle)] : []),
    ];
    const reading = timing && countedOf(timing.readings);
    // A trial says what it saw; its turns are too short to be quiet.
    const shown = reading ?? (args.small ? (timing?.readings.at(-1) ?? null) : null);
    if (timing && shown === null) {
      throw new Error(`the machine was never quiet: ${detail.join('. ')}`);
    }
    const judged = judgeBeside({ reading: shown, bundle });
    if (timing && reading === null) {
      const quiet = shown.quietRatio.toFixed(3);
      judged.missed.push(`quietRatio ${quiet}, at most ${MOST_RATIO}: this does not count`);
      judged.pass = false;
    }
    if (judged.short) {
      detail.unshift('the control load, which does nothing of ours, misses the target too');
    }
    if (!judged.pass) detail.unshift(`missed: ${judged.missed.join('; ')}`);
    const { value } = judged;
    return {
      value,
      pass: judged.pass,
      detail: detail.join('. '),
      reading: args.small
        ? null
        : `records.list ${value.listRatio} times and the home page ${value.homeRatio} times with the websites beside them (control ${value.listControl} and ${value.homeControl}, quiet ${value.quietRatio}); ${value.moreBytes} bytes more in the first load (${bundle.now.shellBytesGzip} against ${bundle.base.shellBytesGzip}) with the track's ${bundle.keys.length} feature keys, without them ${value.differWithoutKeys} files of the client differ`,
    };
  });
}
