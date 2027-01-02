// KWS11: what the websites keep of a visitor who never said yes, or who took it back
// (docs/design/part-45.md sections 7 and 13; autobuild/SPEC.md "KPIs of this track").
//
//   node tools/kpi/sites.mjs --only KWS11 [--gate]        the measurement, about eight minutes
//     [--part consent]                                    the parts to run; `consent` is the only one
//     [--seed <n>]                                        other visits; recorded with its seed
//     [--visits <n>] [--races <n>] [--faults none|<key>,<key>]      a trial, any of these
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
//  1. Database `erp_kws11_kpi` is dropped, created and migrated.
//  2. Children (./kws11-child.ts) make the visits against the real app of the websites, with the built
//     script in the pages of a DOM or without script (./kws11-browser.ts, ./kws11-plain.ts). One seed
//     fixes who comes from where and does what (./kws11-plan.ts); every eighth visit is an order of
//     answers that cross each other (./kws11-orders.ts). After each step the jar, the list of requests
//     and the tables are held against what ought to be, which ./kws11-law.ts says in its own words.
//  3. A child lets a withdrawal meet everything that can be written at the same moment, held behind
//     each statement (./kws11-races.ts). A deadlock is not run again anywhere, and PostgreSQL's own
//     counter of them is read too.
//  4. For each planted fault (./kws11-faults.ts) a child loads a copy of the product with it, and has to
//     miss the target in the count that is named there. One that goes unseen is a miss.
//  5. The database is dropped, with everything in it.
//
// Nothing that is counted is asked of the product: the tables are read with names from the catalog,
// the audit log and the events as `erp_admin`, the cookies from `Set-Cookie` and the requests where
// they leave the browser. The last two counts, `lost` and `missing`, keep a product honest that
// keeps nothing and asks nobody.
//
// Told and not counted: `orphans`, visitors of a yes whose reply nobody heard, which the hourly pass
// takes an hour later (it is run, and then they count); `strays`, the same without script, which stay
// until they are 400 days old, without a landing address or a visit; and `lateRefusals`, refusals an
// hour on their way that take back a newer yes, for nobody can tell that they are older. Not measured:
// a browser from before there were locks (2022), a weak point that is known (autobuild/SPEC.md).
//
// `measure({ database })` runs in a migrated database that is there, as the small test does, and drops
// nothing: every child takes away the companies it made.

import { psqlAsync } from '../../db/lib.mjs';
import { repoRoot } from '../lib.mjs';
import { running } from './lib.mjs';
import { envOf, numberOf, ownDatabase, startNode } from './server-base.mjs';

export const DATABASE = 'erp_kws11_kpi';
export const VISITS = 5_000;
const SEED = 20_270_101;
/** Of eight visits one is an order. */
const ORDER_SHARE = 8;
/** Children at once, and the lanes of each. */
const AT_ONCE = 4;
const LANES = 3;
/** The visits that look for a planted fault. */
const FAULT_VISITS = 90;
const FAULT_ORDERS = 14;
/** All of it together has 20 minutes; what has not ended by then is no reading. */
const RUN_MAX_MS = 19 * 60_000;

export const kpi = {
  id: 'KWS11',
  target:
    'part consent, 5,000 visits: 0 cookies beyond those named; 0 rows or messages without a yes where the law asks; 0 visitors "not asked" from a country that asks; 0 rows left after a withdrawal, site_consents apart; 0 outcomes or steps that still say granted or hold the visitor or landing; 0 visitors, addresses or answers in the audit log and the events; 0 questions too early; 0 ends other than the last answer; 0 deadlocks; every planted fault found',
};

/** The words of each count; the same keys as `COUNTS` of ./kws11-tally.ts (the test compares them). */
export const WORDS = {
  cookies: 'cookies beyond those named',
  unallowed: 'rows or messages without a yes',
  notAsked: '"not asked" where the law asks',
  left: 'rows left after a withdrawal',
  traces: 'outcomes or steps left after it',
  logs: 'of a visitor in the logs',
  early: 'questions too early',
  before: 'requests before the question was touched',
  last: 'ends other than the last answer',
  other: 'rows at another site or company',
  deadlocks: 'deadlocks',
  lost: 'of a yes not kept',
  missing: 'questions missing',
  broken: 'errors',
};

/** What has to have happened for a zero to say something. */
const NEEDED = {
  visits: ['messages', 'stored', 'unasked', 'questions', 'withdrawals', 'outcomes', 'steps'],
  orders: ['orders', 'questions', 'withdrawals'],
  races: ['races', 'held'],
};

const TRIAL = ['--visits', '--races', '--faults'];

/** `small`: a run with fewer visits, races or faults than the measurement's, a trial. */
export function parseArgs(argv) {
  const at = argv.findIndex((arg) => arg === '--part' || arg.startsWith('--part='));
  const part = at < 0 ? 'consent' : argv[at].includes('=') ? argv[at].split('=')[1] : argv[at + 1];
  if (part !== 'consent') throw new Error('--part takes "consent"; "origins" comes with S21');
  const said = argv.indexOf('--faults');
  const faults = said < 0 ? null : (argv[said + 1] ?? '').split(',').filter((key) => key !== '');
  if (faults?.length === 0) throw new Error('--faults takes "none" or keys with commas');
  return {
    parts: [part],
    visits: numberOf(argv, '--visits', VISITS, 8, VISITS),
    seed: numberOf(argv, '--seed', SEED, 1, 2_147_483_647),
    /** How many pairs of races; null: all of them. */
    races: argv.includes('--races') ? numberOf(argv, '--races', 0, 0, 1_000) : null,
    faults: faults?.length === 1 && faults[0] === 'none' ? [] : faults,
    small: TRIAL.some((one) => argv.includes(one)),
  };
}

const sum = (list) => {
  const out = { counts: {}, facts: {} };
  for (const kind of ['counts', 'facts']) {
    for (const one of list) {
      for (const [key, n] of Object.entries(one[kind])) out[kind][key] = (out[kind][key] ?? 0) + n;
    }
  }
  return out;
};

/**
 * The verdict: `clean` are the results of the children without a fault, each with its `part`;
 * `planted` those with one, `{ key, found, counts }`. Throws when a part had nothing to count.
 */
export function judge({ clean, planted, deadlocks, parts, seed, seconds, asked }) {
  for (const { part } of clean) {
    const all = sum(clean.filter((one) => one.part === part));
    const none = (NEEDED[part] ?? []).filter((fact) => !(all.facts[fact] > 0));
    if (none.length > 0) throw new Error(`nothing to count in ${part}: ${none.join(', ')}`);
  }
  const { counts, facts } = sum(clean);
  if (facts.visits !== asked) throw new Error(`${facts.visits} visits were made, not ${asked}`);
  const keys = Object.keys(WORDS);
  const strange = Object.keys(counts).filter((key) => !keys.includes(key));
  if (strange.length > 0 || keys.some((key) => !Number.isInteger(counts[key]))) {
    throw new Error(`the counts are not those of the target: ${strange.join(', ')}`);
  }
  counts.deadlocks = Math.max(counts.deadlocks, deadlocks);
  const unseen = planted
    .filter(({ found, counts: seen }) => !found.some((count) => seen[count] > 0))
    .map(({ key }) => key);
  const misses = keys.reduce((n, key) => n + counts[key], 0);
  const pass = misses === 0 && unseen.length === 0;
  const named = keys.map((key) => `${counts[key]} ${WORDS[key]}`).join(', ');
  const told = clean.flatMap((one) => one.told).slice(0, 6);
  const seenAs = planted.map(({ key, found, counts: seen }) => {
    const by = found.find((count) => seen[count] > 0);
    return by ? `${key} (${by} ${seen[by]})` : `${key} NOT FOUND`;
  });
  return {
    value: { ...counts, unseenFaults: unseen.length },
    pass,
    reading: `part ${parts.join(', ')}: ${misses} misses in ${facts.visits} visits and ${facts.races} races, ${planted.length - unseen.length} of ${planted.length} planted faults found`,
    detail: [
      `seed ${seed}`,
      named,
      `${facts.orders} orders of answers, ${facts.pages} pages, ${facts.answers} answers by hand (${facts.pressedAgain} that were not saved and the page said so), ${facts.questions} questions, ${facts.visitors} visitors, ${facts.messages} messages sent and ${facts.stored} stored, ${facts.withdrawals} withdrawals, ${facts.searches} searches through every table, ${facts.outcomes} outcomes, ${facts.steps} steps, ${facts.forgeries} forgeries, ${facts.logRows} rows of the logs, ${facts.held} races in which one waited`,
      `told, not counted: ${facts.orphans} visitors of a lost or late yes taken by the hourly pass, ${facts.strays} of a lost yes without script that stay 400 days, ${facts.lateRefusals} refusals an hour late that took back a newer yes`,
      ...(planted.length > 0 ? [`planted: ${seenAs.join(', ')}`] : []),
      ...told.map((text) => `missed: ${text.replace(/\s+/g, ' ').slice(0, 260)}`),
      `${seconds} s`,
    ].join('; '),
  };
}

/** The work of the measurement, a child each. */
export function tasksOf({ visits, seed, races }, { pairs, faults }) {
  const orders = Math.max(1, Math.round(visits / ORDER_SHARE));
  const histories = visits - orders;
  const base = { seed, lanes: LANES, fault: null, only: null };
  const shares = Math.min(3, Math.max(1, Math.ceil(histories / 50)));
  const clean = Array.from({ length: shares }, (_, i) => ({
    ...base,
    part: 'visits',
    from: Math.floor((histories * i) / shares),
    to: Math.floor((histories * (i + 1)) / shares),
  }));
  clean.push({ ...base, part: 'orders', from: histories, to: visits });
  const chosen = races === null ? pairs : pairs.slice(0, races);
  // The longest first, so that it does not stand alone at the end.
  for (const only of races === null
    ? [0, 1].map((n) => chosen.filter((_, i) => i % 2 === n))
    : [chosen]) {
    if (only.length > 0) clean.unshift({ ...base, part: 'races', from: 0, to: 0, only });
  }
  const planted = faults.map(({ key, part, only = null }) => ({
    ...base,
    part,
    from: 0,
    to: { visits: FAULT_VISITS, orders: FAULT_ORDERS, races: 0 }[part],
    fault: key,
    only,
  }));
  return { clean, planted };
}

/** What every child knows besides the databases. The key is the measurement's own, and no secret. */
const SETTINGS = {
  SITES_DOMAIN: 'sites.example.test',
  SITES_SIGNING_KEY: 'measurement-only-signing-key-0123456789abcdef',
  // The hosting network that writes the country into a header of its own.
  VERCEL: '1',
  CLIENT_COUNTRY_HEADER: '',
};

export async function measure({ argv, root = repoRoot, database = null }) {
  const args = parseArgs(argv);
  const started = Date.now();
  return running(async (defer) => {
    const name = database ?? DATABASE;
    if (database === null) await ownDatabase(defer, root, name);
    const env = envOf(root, name, SETTINGS);
    const child = async (task) => {
      let answer = null;
      const { ended, output } = startNode(defer, {
        root,
        env,
        args: ['tools/kpi/sites/kws11-child.ts', JSON.stringify(task)],
        line: (text) => {
          if (text.startsWith('KWS11 ')) answer = JSON.parse(text.slice('KWS11 '.length));
        },
      });
      const late = new Promise((_done, fail) => {
        const left = started + RUN_MAX_MS - Date.now();
        setTimeout(() => fail(new Error('the measurement took too long')), left).unref();
      });
      const how = await Promise.race([ended, late]);
      const what = task.fault ?? task.part;
      if (how !== 0 || answer === null) {
        throw new Error(`the child for ${what} ended with ${how}\n${output.slice(-30).join('\n')}`);
      }
      return answer;
    };
    /** A few at a time; the first that fails ends the measurement. */
    const all = async (tasks) => {
      const results = [];
      const waiting = tasks.entries();
      const lane = async () => {
        for (const [i, task] of waiting) results[i] = { ...(await child(task)), part: task.part };
      };
      await Promise.all(Array.from({ length: AT_ONCE }, lane));
      return results;
    };

    const lists = await child({ part: 'list' });
    const wanted = args.faults;
    const strange = (wanted ?? []).filter((key) => !lists.faults.some((one) => one.key === key));
    if (strange.length > 0) throw new Error(`there is no fault ${strange.join(', ')}`);
    const faults = lists.faults.filter(({ key }) => wanted === null || wanted.includes(key));
    const tasks = tasksOf(args, { pairs: lists.pairs, faults });
    const clean = await all(tasks.clean);
    let deadlocks = 0;
    if (database === null) {
      // PostgreSQL's own number of this database, before a fault may cause one.
      const said = await psqlAsync(
        `select deadlocks from pg_stat_database where datname = '${DATABASE}'`,
      );
      if (!/^\d+\s*$/.test(said)) throw new Error('PostgreSQL gave no number of deadlocks');
      deadlocks = Number(said);
    }
    const planted = (await all(tasks.planted)).map((one, i) => ({
      ...one,
      ...faults[i],
      counts: one.counts,
    }));
    const seconds = Math.round((Date.now() - started) / 1000);
    const result = judge({ ...args, clean, planted, deadlocks, seconds, asked: args.visits });
    return args.small ? { ...result, reading: null } : result;
  });
}
