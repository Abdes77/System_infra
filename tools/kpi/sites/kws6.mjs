// KWS6: how long is a page of a website still seen after it was switched off?
//
//   node tools/kpi/sites.mjs --only KWS6 [--gate]       the measurement: 200 sites, two runs
//     [--off <feature|pause|stop|shut|keep|all>]        a trial: one switch on 5 sites
//     [--sites <n>]                                     a trial with so many sites
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
// - Two instances of `apps/site`, as they are started for real, behind the stand-in of the hosting
//   network (./cache.mjs). Visitors go round without pause: at each site one asks for a page, one for
//   a picture of a version with a yes and one for the style sheet that page names.
// - First run: at one moment sites are switched off in every way there is for some of them, side by
//   side: the feature of a tenant; a site paused; a site stopped by staff; a tenant that is shut; one
//   that is shut whose sites staff keep online, which has to stay (./kws6-sites.ts).
// - Second run, at new sites: the switch of all websites, and right after it the database is gone for
//   30 s (./kws6-relay.mjs): the app then answers errors, and the network old pages.
// - Everything in real time. A page counts by the moment its answer was there, from the moment before
//   the switch was written. Value `{ late, lastSeconds }`, target 0 later than 90 s.
//
// The database `erp_kws6_kpi` is made for the run and dropped after it.
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { Agent } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { askOver, startCache } from './cache.mjs';
import { ALL, arrivals, judgeRun, KINDS, LIMIT_MS, parseArgs, verdict } from './kws6-judge.mjs';
import { startRelay } from './kws6-relay.mjs';
import { running } from './lib.mjs';
import { closeServer, envOf, ownDatabase, startNode } from './server-base.mjs';

export const DATABASE = 'erp_kws6_kpi';
const DOMAIN = 'sites.kws6.example.test';
const INSTANCES = 2;
/** How long an instance may take to start. */
const START_MS = 60_000;
/** A visitor asks again this long after the last question, or at once when the answer took longer. */
const EVERY_MS = 500;
/** How long the database is gone. */
const GONE_MS = 30_000;
/** How long the visitors look on after the limit, so that a page that comes later is seen. */
const BEYOND_MS = 15_000;
/** The visitors arrive over this time, so that what is kept runs out right before and after the switch. */
const ARRIVE_MS = 60_000;
const SETTLE_MS = 15_000;
/**
 * The same two in a trial, and before the database goes: what is kept has to run out while it is
 * gone, or the app is not asked and no error of it is answered with an old page.
 */
const TRIAL = { arriveMs: 2_000, settleMs: 6_000 };
const TRIAL_BEFORE_GONE = { arriveMs: 5_000, settleMs: 45_000 };

export const kpi = {
  id: 'KWS6',
  target:
    '0 pages, pictures or style sheets seen later than 90 s after one tenant, one site or all websites were switched off, behind a stand-in of the hosting network',
};

/** A port of this machine that is free now. */
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await closeServer(server);
  return port;
}

/**
 * `env` as the hosting project of the websites has it: the databases of the role `client` under
 * their plain names, and nothing the app calls foreign in its health. The plain names matter: with
 * `CLIENT_...` alone `commandEnv` of @erp/db finds no address and takes the database of development.
 */
export function appEnv(root, env) {
  const file = join(root, 'packages', 'server', 'src', 'sites', 'secrets.json');
  const { refused } = JSON.parse(readFileSync(file, 'utf8'));
  const foreign = new Set(Object.values(refused).flat());
  const kept = Object.entries(env).filter(
    ([name]) => !foreign.has(name) && !name.includes('DATABASE_URL'),
  );
  return {
    ...Object.fromEntries(kept),
    PLATFORM_DATABASE_URL: env.CLIENT_PLATFORM_DATABASE_URL,
    TENANT_DATABASE_URL: env.CLIENT_TENANT_DATABASE_URL,
  };
}

/** One instance of the app; gives its port once it is healthy. */
async function startApp(defer, root, env) {
  const port = await freePort();
  const { output, ended } = startNode(defer, {
    root,
    env: { ...env, PORT: String(port) },
    args: ['apps/site/server/index.ts'],
  });
  let over = null;
  void ended.then((how) => {
    over = `it ended with ${how}`;
  });
  const agent = new Agent();
  let said = 'no answer';
  for (const until = Date.now() + START_MS; over === null && Date.now() < until; ) {
    try {
      const asked = { host: `health.${DOMAIN}`, path: '/api/health' };
      const { status, body } = await askOver(agent, port, asked);
      if (status === 200) return port;
      said = body.toString('utf8');
    } catch {
      // It does not listen yet.
    }
    await wait(250);
  }
  throw new Error(`the app did not start: ${over ?? said}\n${output.slice(-30).join('\n')}`);
}

/** The process that makes the sites and switches them off; `ask` gives its answer to a line. */
function startHand(defer, root, env) {
  const waiting = new Map();
  const line = (text) => {
    const [, word, json] = /^(KWS6_[A-Z]+) (.*)$/.exec(text) ?? [];
    waiting.get(word)?.(JSON.parse(json));
  };
  const args = ['tools/kpi/sites/kws6-sites.ts'];
  const { child, output, ended } = startNode(defer, { root, env, args, line });
  const broke = ended.then((how) => {
    throw new Error(`the hand ended with ${how}\n${output.slice(-30).join('\n')}`);
  });
  broke.catch(() => {});
  return (asked, word) => {
    const answered = new Promise((done) => waiting.set(word, done));
    child.stdin.write(`${JSON.stringify(asked)}\n`);
    return Promise.race([answered, broke]);
  };
}

/**
 * Visitors at the addresses, `{ host, path }` each, until `leave()`. Every address has one, who comes
 * at its time of `arriveAt` and asks again and again. What is no answer is counted as `none`.
 */
function visit(addresses, { ask, arriveAt }) {
  const counts = { answers: {}, from: {} };
  let here = true;
  const add = (to, what) => {
    to[what] = (to[what] ?? 0) + 1;
  };
  const visitor = async (address, i) => {
    await wait(arriveAt[i]);
    address.answeredAt = Date.now();
    while (here) {
      const asked = Date.now();
      try {
        const { status, headers } = await ask(address);
        const at = Date.now();
        const from = headers['x-vercel-cache'];
        if (status === 200) address.times.push(at);
        if (status === 200 && from === 'HIT') address.kept += 1;
        add(counts.answers, status);
        add(counts.from, from);
        address.longestGapMs = Math.max(address.longestGapMs, at - address.answeredAt);
        address.answeredAt = at;
      } catch {
        add(counts.answers, 'none');
      }
      await wait(Math.max(0, asked + EVERY_MS - Date.now()));
    }
  };
  const all = Promise.all(addresses.map(visitor));
  return {
    counts,
    async leave() {
      here = false;
      await all;
    },
  };
}

/** The style sheet the page of a site names; throws when the page is not there. */
async function styleOf(ask, { host, path }) {
  const { status, body } = await ask({ host, path });
  const style = /\/_s\/style\/[0-9a-f-]+\.css/.exec(body.toString('utf8'))?.[0];
  if (status !== 200 || style === undefined) throw new Error(`${host}${path} answered ${status}`);
  return style;
}

async function run(defer, { ways, sites, hand, ports, relay, arriveMs, settleMs }) {
  const made = await hand({ make: { ways, sites } }, 'KWS6_MADE');
  const agent = new Agent({ keepAlive: true });
  defer(() => agent.destroy());
  // Straight from the app, so that nothing is kept before the visitors come.
  const addresses = [];
  for (const site of made) {
    const style = await styleOf((address) => askOver(agent, ports[0], address), site);
    const paths = { page: site.path, picture: site.picture, style };
    for (const kind of KINDS) {
      const { site: id, way, host } = site;
      const asked = { site: id, way, kind, host, path: paths[kind] };
      addresses.push({ ...asked, times: [], kept: 0, answeredAt: 0, longestGapMs: 0 });
    }
  }
  const network = await startCache(defer, { ports });
  // One kind after the other, so that in a trial too a site's three run out at different moments.
  const visited = KINDS.flatMap((kind) => addresses.filter((one) => one.kind === kind));
  const offMs = arriveMs + settleMs;
  const visits = visit(visited, {
    ask: (address) => askOver(agent, network, address),
    arriveAt: arrivals(visited, { arriveMs, offMs }),
  });
  defer(() => visits.leave());
  await wait(offMs);
  const offAt = await hand({ off: true }, 'KWS6_OFF');
  if (ways.includes(ALL)) {
    await relay.cut();
    await wait(GONE_MS);
    await relay.mend();
  }
  const last = Math.max(...Object.values(offAt));
  await wait(last + LIMIT_MS + BEYOND_MS - Date.now());
  const until = Date.now();
  await visits.leave();
  const seen = addresses.map((address) => ({ ...address, offAt: offAt[address.site] }));
  return { ways: judgeRun({ seen, until }), ...visits.counts };
}

export async function measure({ argv, root }) {
  const { runs, sites, small } = parseArgs(argv);
  const timesOf = (ways) => {
    if (!small) return { arriveMs: ARRIVE_MS, settleMs: SETTLE_MS };
    return ways.includes(ALL) ? TRIAL_BEFORE_GONE : TRIAL;
  };
  return running(async (defer) => {
    const start = performance.now();
    await ownDatabase(defer, root, DATABASE);
    const files = mkdtempSync(join(tmpdir(), 'erp-kws6-'));
    defer(() => rmSync(files, { recursive: true, force: true }));
    const more = { SITES_DOMAIN: DOMAIN, FILES_S3_BUCKET: '', FILES_DIR: files };
    const direct = envOf(root, DATABASE, more);
    const { hostname, port } = new URL(direct.CLIENT_TENANT_DATABASE_URL);
    const relay = await startRelay(defer, { host: hostname, port: Number(port) });
    const env = appEnv(root, envOf(root, DATABASE, more, relay));
    const ports = [];
    for (let i = 0; i < INSTANCES; i++) ports.push(await startApp(defer, root, env));
    const hand = startHand(defer, root, direct);
    const done = [];
    for (const ways of runs) {
      done.push(await run(defer, { ways, sites, hand, ports, relay, ...timesOf(ways) }));
    }
    const result = verdict(done, { sites, seconds: (performance.now() - start) / 1000 });
    return small ? { ...result, reading: null } : result;
  });
}
