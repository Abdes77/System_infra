// KWS5 (./kws5.mjs) and KWS7 (./kws7.mjs), the pure part: which websites there are, which page is
// asked for at which moment, the turns of a comparison, the core of each process and the arguments.
// Nothing here reads a clock, a database or a port.
//
// The websites are numbered. Two neighbours belong to one company; a few companies at the front are
// `known`: their pages are asked for all the time. The pages of all others are the new ones, each
// asked for once in the life of the app.
import { randomOf, SEED } from './kws9-plan.mjs';
import { numberOf } from './server-base.mjs';

export const DOMAIN = 'sites.load.example.test';
export const SITES = 10_000;
/** The websites of one company, and the pages of one website. */
export const EACH = 2;
export const PAGES = 10;
/** Requests a second, whatever the answers do, and how many of them are for one new page. */
export const RATE = 500;
export const NEW_IN = 20;
/** The unbroken load of KWS5. */
export const SECONDS = 300;

/**
 * Of a known website so many pages are asked for. With 300 websites the memory of the app (64 MB)
 * holds all of them, and each is asked for more often than the new ones push it out.
 */
const KNOWN_PAGES = 3;
const MOST_KNOWN = 300;

/** The same load for a while before it counts: an app that just started is slow for some seconds. */
export const warmUpOf = (seconds) => Math.min(10, seconds / 5);

/** Databases of the trial with one that does not answer: more than the three connections. */
export const DATABASES = ['main', 'd1', 'd2', 'd3', 'd4'];
export const SILENT = 'd4';
const SITES_OF_DATABASE = 20;

const numbered = (n) => String(n).padStart(5, '0');
/** The company of the website `n`. */
export const tenantOf = (n) => Math.floor(n / EACH);
export const subdomainOf = (tenant) => `load${numbered(tenant)}`;
export const hostOf = (n) => `s${numbered(n)}.${DOMAIN}`;
/** Stands on each page of the website `n` and on no other's. */
export const nameOf = (n) => `Load ${numbered(n)}`;
export const pathOf = (page) => (page === 0 ? '/' : `/page-${page}`);

export const knownSites = (sites) => Math.min(MOST_KNOWN, EACH * Math.ceil(sites / 10));

/** The website beside the counted ones whose pages wait for the company's data. */
export const contactSite = (sites) => sites;

/** The websites of the trial, beside the counted ones: `{ n, database }`. */
export const databaseSites = (sites) =>
  DATABASES.flatMap((database, d) =>
    Array.from({ length: SITES_OF_DATABASE }, (_, i) => ({
      n: sites + EACH + d * SITES_OF_DATABASE + i,
      database,
    })),
  );

/** All that are made. */
export const madeSites = (sites) => sites + EACH + DATABASES.length * SITES_OF_DATABASE;

/** `list` in an order that is drawn. */
export function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const other = Math.floor(random() * (i + 1));
    [out[i], out[other]] = [out[other], out[i]];
  }
  return out;
}

const addressOf = (site, page) => ({ site, page, host: hostOf(site), path: pathOf(page) });

/** Every page that is asked for again and again; each is asked for once before anything counts. */
export const knownPages = (sites) =>
  Array.from({ length: knownSites(sites) }, (_, n) =>
    Array.from({ length: KNOWN_PAGES }, (_, page) => addressOf(n, page)),
  ).flat();

/**
 * Gives a new page at each call. First one page of every website that is not known, one website of
 * each company and then, in the same order of companies, the other: so host, website, version and page
 * are all new as long as the websites last, and the company was last asked for as many calls ago as
 * there are companies: over three minutes in the measurement, and the app forgets it after 20 s.
 * Then their next pages. Throws when there is none left.
 */
export function newPages(sites) {
  const known = knownSites(sites);
  const companies = shuffled(
    Array.from({ length: (sites - known) / EACH }, (_, i) => known + i * EACH),
    randomOf(SEED),
  );
  const order = Array.from({ length: EACH }, (_, i) => companies.map((first) => first + i)).flat();
  let given = 0;
  return () => {
    const site = order[given % order.length];
    const round = Math.floor(given / order.length);
    if (site === undefined || round >= PAGES) throw new Error('there is no new page left');
    given += 1;
    return addressOf(site, (site + round) % PAGES);
  };
}

/**
 * The requests of `seconds`, one after the other: `due` in ms from the first, evenly, `kind`
 * (`new`: a page nobody asked for before, exactly one in `NEW_IN`; else `known`) and the address.
 */
export function* loadOf({ sites, seconds, rate = RATE, seed = SEED, nextNew }) {
  const random = randomOf(seed);
  const known = knownPages(sites);
  let place = 0;
  for (let i = 0; i < Math.round(seconds * rate); i += 1) {
    if (i % NEW_IN === 0) place = i + Math.floor(random() * NEW_IN);
    const due = (i * 1000) / rate;
    if (i === place) yield { due, kind: 'new', ...nextNew() };
    else yield { due, kind: 'known', ...known[Math.floor(random() * known.length)] };
  }
}

/** `addresses` at an even rate, `kind` for all of them or by the address. */
export const evenly = (addresses, perSecond, kind) =>
  addresses.map((address, i) => ({ due: (i / perSecond) * 1000, kind, ...address }));

/**
 * The trial with several databases, one of which stops to answer: the websites of all in turn, a
 * page of theirs at a time. `kind`: `silent` for those of the one that does not answer.
 */
export function mixedLoad({ sites, seconds, rate }) {
  const all = databaseSites(sites);
  // One website of each database after the other, as their visitors would come.
  const inTurn = Array.from({ length: all.length }, (_, i) => {
    const d = i % DATABASES.length;
    return all[d * SITES_OF_DATABASE + Math.floor(i / DATABASES.length)];
  });
  return Array.from({ length: Math.round(seconds * rate) }, (_, i) => {
    const { n, database } = inTurn[i % inTurn.length];
    const page = Math.floor(i / inTurn.length) % PAGES;
    const kind = database === SILENT ? 'silent' : 'other';
    return { due: (i / rate) * 1000, kind, ...addressOf(n, page) };
  });
}

// ---------- the turns of KWS7 ----------

/**
 * What the people of KWS7 ask for in a second, in every state: a list and the home page. So few that
 * the client app is far from full: then a call waits for no other of theirs, and its time says what
 * the websites beside it cost.
 */
export const PER_SECOND = { list: 12, home: 3 };

export const STATES = ['quiet', 'load', 'control'];
/** Every order of three, so that no state comes after another more often than the reverse. */
const ORDERS = STATES.flatMap((a) =>
  STATES.filter((b) => b !== a).map((b) => [a, b, STATES.find((c) => c !== a && c !== b)]),
);
/**
 * One reading of KWS7, in seconds. A turn is long, for what the app keeps of a website runs out
 * after 10 s: the first tenth of each turn, in which all of it is read again, does not count.
 */
export const TIMES = { rounds: 12, turn: 10, quiet: 90 };
const SETTLE = 0.1;
/** Between two turns nothing is sent, so that each begins with nothing open. */
const GAP = 1.5;

/**
 * The stretches of one reading, `{ kind, round, from, to, counts }` in seconds from its start:
 * `before` and `after` are quiet and say how much the machine wanders by itself; between them each
 * round has one turn of each state, in an order that is drawn. What is due from `counts` on counts.
 */
export function turnsOf({ rounds, turn, quiet }, seed = SEED) {
  if (rounds % ORDERS.length !== 0) throw new Error(`rounds come in ${ORDERS.length}`);
  const random = randomOf(seed);
  const orders = shuffled(
    Array.from({ length: rounds }, (_, i) => ORDERS[i % ORDERS.length]),
    random,
  );
  const turns = [];
  let at = 0;
  const add = (kind, round, seconds) => {
    turns.push({ kind, round, from: at, to: at + seconds, counts: at + seconds * SETTLE });
    at += seconds + GAP;
  };
  add('before', null, quiet);
  for (const [round, order] of orders.entries()) for (const kind of order) add(kind, round, turn);
  add('after', null, quiet);
  return turns;
}

// ---------- the cores ----------

/**
 * The core of each process on a machine with `count` of them, as `taskset -c` takes it: on the host
 * the websites are a project of their own and share only the database with the client app. The
 * database has none of its own. Null where there are too few to keep them apart.
 */
export const coresOf = (count) =>
  count < 4 ? null : { api: '0', times: '1', load: '2', site: '3' };

// ---------- the arguments ----------

/**
 * `{ sites, seconds, keep, small, part }`. `--sites` and `--seconds` make a trial of the timing;
 * `--part timing` and `--part bundle` one half of KWS7 alone, a trial too. `--keep` keeps the
 * database for the next run and is no trial.
 */
export function parseArgs(argv) {
  const at = argv.indexOf('--part');
  const part = at === -1 ? null : (argv[at + 1] ?? '');
  if (part !== null && !['timing', 'bundle'].includes(part)) {
    throw new Error('--part takes timing or bundle');
  }
  const small = part !== null || ['--sites', '--seconds'].some((name) => argv.includes(name));
  const sites = numberOf(argv, '--sites', SITES, 20, SITES);
  if (sites % EACH !== 0) throw new Error(`--sites takes a multiple of ${EACH}`);
  const seconds = numberOf(argv, '--seconds', SECONDS, 1, SECONDS);
  // KWS5 may use up every new page there is: with fewer websites it says so before it begins.
  const needed = Math.ceil(((seconds + warmUpOf(seconds)) * RATE) / NEW_IN);
  const there = (sites - knownSites(sites)) * PAGES;
  if (needed > there) {
    throw new Error(`${sites} websites have ${there} new pages, ${seconds} s need ${needed}`);
  }
  return { sites, seconds, keep: argv.includes('--keep'), small, part };
}

/** The turns of KWS7: those of the measurement, or shorter ones for a trial of `seconds`. */
export const timesOf = ({ seconds }) =>
  seconds === SECONDS ? TIMES : { rounds: 6, turn: Math.max(0.5, seconds / 10), quiet: seconds };
