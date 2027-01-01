// The measures of speed of the websites (KWS5, KWS7), as far as they need no app and no database: the
// sums and verdicts on made-up times, what is asked for and when, the turns, the count of statements
// on made-up bytes, and the arguments. The visitors run once, for a second, against a server of this
// test that stands still for a while. That the two can fail on the real thing is proven by hand
// (autobuild/reports/TWS1S11b.md).
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../lib.mjs';
import * as kws5 from '../sites/kws5.mjs';
import * as kws7 from '../sites/kws7.mjs';
import {
  addedKeys,
  comparedFiles,
  differencesOf,
  textsOf,
  withoutKeys,
} from '../sites/kws7-texts.mjs';
import { running } from '../sites/lib.mjs';
import {
  countedOf,
  isEnough,
  isQuiet,
  isSteady,
  judgeBeside,
  judgeBundle,
  judgePages,
  readingOf,
  wordsOf,
} from '../sites/load-judge.mjs';
import {
  coresOf,
  databaseSites,
  evenly,
  hostOf,
  knownPages,
  knownSites,
  loadOf,
  madeSites,
  mixedLoad,
  nameOf,
  newPages,
  PAGES,
  parseArgs,
  STATES,
  TIMES,
  tenantOf,
  timesOf,
  turnsOf,
  warmUpOf,
} from '../sites/load-plan.mjs';
import { startOn } from '../sites/load-processes.mjs';
import { statementCounter } from '../sites/load-relay.mjs';

/** `count` times: `slow` of them `ms` long, the others 1. */
const times = (count: number, slow: number, ms: number): number[] =>
  Array.from({ length: count }, (_, i) => (i < slow ? ms : 1));

// ---------- KWS5: the verdict ----------

const load = (over: object = {}) => ({
  planned: 200,
  sent: 200,
  latestMs: 1,
  kinds: {
    known: { times: times(100, 6, 50), wrong: {} },
    new: { times: times(100, 6, 250), wrong: {} },
  },
  ...over,
});
type Load = ReturnType<typeof load>;
const pages = (one: Load = load(), connections = 5) => judgePages({ load: one, connections });
/** The verdict when the known or the new pages went another way. */
const went = (kind: 'known' | 'new', of: number[], wrong: object = {}) =>
  pages(load({ kinds: { ...load().kinds, [kind]: { times: of, wrong } } }));

describe('KWS5: the verdict', () => {
  it('passes with every number at its target', () => {
    expect(pages()).toEqual({
      value: { knownP95Ms: 50, newP95Ms: 250, errors: 0, connections: 5 },
      missed: [],
      pass: true,
    });
  });

  it.each([
    ['a page from memory', () => went('known', times(100, 6, 50.1))],
    ['a new page', () => went('new', times(100, 6, 250.1))],
    ['one error', () => went('known', times(99, 0, 1), { 500: 1 })],
    ['one error at a new page', () => went('new', times(99, 0, 1), { 503: 1 })],
    ['a sixth connection', () => pages(load(), 6)],
    ['a request that was not sent', () => pages(load({ sent: 199 }))],
    ['an answer nobody has', () => went('known', times(99, 0, 1))],
    ['connections nobody counted', () => pages(load(), Number.NaN)],
    ['connections nobody found', () => pages(load(), 0)],
  ])('misses by %s alone', (_, judged) => {
    expect(judged()).toMatchObject({ pass: false, missed: [expect.any(String)] });
  });

  it('misses without any new page', () => {
    const { new: _, ...known } = load().kinds;
    expect(pages(load({ planned: 100, sent: 100, kinds: known })).pass).toBe(false);
  });

  it('takes the nearest rank: 5 slow ones of 100 are not the 95th percentile, 6 are', () => {
    const of = (slow: number) => went('known', times(100, slow, 900)).value.knownP95Ms;
    expect([of(5), of(6)]).toEqual([1, 900]);
  });

  it('says what came instead of a page', () => {
    expect(wordsOf({ times: [], wrong: { 503: 2, 'no answer': 1 } })).toBe(
      'none answered, errors: 2 x 503, 1 x no answer',
    );
  });
});

// ---------- what is asked for ----------

describe('the load', () => {
  const seconds = 20;
  const all = [...loadOf({ sites: 1_000, seconds, nextNew: newPages(1_000) })];

  it('is due evenly at 500 a second, whatever was answered', () => {
    expect(all).toHaveLength(500 * seconds);
    expect(all.map(({ due }) => due)).toEqual(all.map((_, i) => i * 2));
  });

  it('has exactly one new page in twenty, at places that are drawn', () => {
    const places = [];
    for (let i = 0; i < all.length; i += 20) {
      const block = all.slice(i, i + 20).map(({ kind }) => kind);
      expect(block.filter((kind) => kind === 'new')).toHaveLength(1);
      places.push(block.indexOf('new'));
    }
    expect(new Set(places).size).toBe(20);
  });

  it('asks for a new page once, and never on a website whose pages are known', () => {
    const fresh = all.filter(({ kind }) => kind === 'new');
    expect(new Set(fresh.map(({ host, path }) => host + path)).size).toBe(fresh.length);
    const known = new Set(all.filter(({ kind }) => kind === 'known').map(({ host }) => host));
    expect(fresh.filter(({ host }) => known.has(host))).toEqual([]);
    expect(known).toEqual(new Set(knownPages(1_000).map(({ host }) => host)));
  });

  it('takes new pages of new websites of new companies, as many as five minutes need', () => {
    const next = newPages(10_000);
    const cold = (10_000 - knownSites(10_000)) / 2;
    const first = Array.from({ length: cold }, () => next().site);
    expect(new Set(first.map(tenantOf)).size).toBe(cold);
    const second = Array.from({ length: cold }, () => next().site);
    expect(new Set([...first, ...second]).size).toBe(2 * cold);
    // Each company was last asked for as long ago as can be: over three minutes at 25 a second.
    expect(second.map(tenantOf)).toEqual(first.map(tenantOf));
    expect(cold).toBeGreaterThan(25 * 180);
    // 5 % of 500 a second for 300 s and what goes before.
    expect(2 * cold).toBeGreaterThan(25 * (300 + warmUpOf(300)));
  });

  it('says when no new page is left', () => {
    const next = newPages(20);
    const given = Array.from({ length: (20 - knownSites(20)) * PAGES }, next);
    expect(new Set(given.map(({ host, path }) => host + path)).size).toBe(given.length);
    expect(next).toThrow('no new page left');
  });

  it('asks all five databases in turn, and only websites that are made', () => {
    const mixed = mixedLoad({ sites: 20, seconds: 10, rate: 50 });
    expect(mixed.filter(({ kind }) => kind === 'silent')).toHaveLength(100);
    const hosts = new Map(databaseSites(20).map(({ n, database }) => [hostOf(n), database]));
    expect(new Set(mixed.slice(0, 5).map(({ host }) => hosts.get(host))).size).toBe(5);
    expect(mixed.filter(({ host }) => !hosts.has(host))).toEqual([]);
    expect(Math.max(...databaseSites(20).map(({ n }) => n))).toBeLessThan(madeSites(20));
  });

  it('gives websites names of which none stands in another', () => {
    expect(nameOf(1).length).toBe(nameOf(10_099).length);
  });
});

describe('the visitors', () => {
  /** Answers every page with the name of its website; stands still for 300 ms at the first request. */
  async function slowServer(): Promise<Server> {
    let first = true;
    const server = createServer(({ headers }, response) => {
      if (first) {
        first = false;
        const until = performance.now() + 300;
        while (performance.now() < until);
      }
      const n = Number(/^s(\d+)\./.exec(headers.host ?? '')?.[1]);
      if (n === 7) response.writeHead(500);
      response.end(`<title>${n === 8 ? nameOf(9) : nameOf(n)}</title>`);
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
  }

  it('time from when a request was due, wait for no answer, and know a wrong page', async () => {
    const server = await slowServer();
    const { port } = server.address() as AddressInfo;
    const addressOf = (n: number) => ({ site: n, host: hostOf(n), path: '/' });
    const addresses = Array.from({ length: 10 }, (_, n) => addressOf(n));
    try {
      const { planned, sent, kinds } = await running(async (defer: () => void) => {
        const url = 'postgres://nobody:nothing@127.0.0.1:1/erp_kws5_trial';
        const visitors = startOn(defer, {
          root: repoRoot,
          env: { PATH: process.env.PATH, PLATFORM_DATABASE_URL: url },
          args: ['tools/kpi/sites/load-client.mjs', JSON.stringify({ sites: 20 })],
          tsx: true,
        });
        return visitors.ask({ list: evenly(addresses, 100, 'known'), port });
      });
      expect([planned, sent]).toEqual([10, 10]);
      const { times: told, wrong } = kinds.known;
      expect(wrong).toEqual({ 500: 1, 'another page': 1 });
      // The last was due 90 ms after the first, while the server stood still for 300: had it been sent
      // after an answer, its time would be next to nothing.
      expect(told).toHaveLength(8);
      expect(Math.min(...told)).toBeGreaterThan(150);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });

  it.each([
    ['no address', {}],
    ['another database', { PLATFORM_DATABASE_URL: 'postgres://a:b@127.0.0.1/erp_dev' }],
    [
      'one address of another',
      {
        PLATFORM_DATABASE_URL: 'postgres://a:b@127.0.0.1/erp_kws5_kpi',
        TENANT_DATABASE_URL: 'postgres://a:b@127.0.0.1/erp_test',
      },
    ],
  ])('no program starts with %s', (_, env) => {
    const start = () => startOn(() => {}, { root: repoRoot, env, args: ['none.mjs'] });
    expect(start).toThrow(/^none\.mjs: .*database/);
  });
});

describe('the count of statements', () => {
  const message = (letter: string, body: string): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length + 4);
    return Buffer.concat([Buffer.from(letter), length, Buffer.from(body)]);
  };
  // The first message has no letter; an `E` or a `Q` inside another one is none.
  const said = Buffer.concat([
    message('', 'user QE'),
    message('Q', 'select 1'),
    message('P', 'QEQE'),
    message('B', ''),
    message('E', 'QQ'),
    message('S', ''),
  ]);

  it.each([1, 2, 3, 7, said.length])('counts two of them in pieces of %i bytes', (size) => {
    const counter = statementCounter();
    for (let i = 0; i < said.length; i += size) counter.add(said.subarray(i, i + size));
    expect(counter.count()).toBe(2);
  });
});

// ---------- KWS7 ----------

describe('KWS7: the turns', () => {
  const turns = turnsOf(TIMES);

  it('are at least six of each state between two quiet stretches', () => {
    expect(turns[0]?.kind).toBe('before');
    expect(turns.at(-1)?.kind).toBe('after');
    for (const state of STATES) {
      expect(turns.filter(({ kind }) => kind === state)).toHaveLength(TIMES.rounds);
    }
    for (let round = 0; round < TIMES.rounds; round += 1) {
      const own = turns.filter((one) => one.round === round).map(({ kind }) => kind);
      expect(own.sort()).toEqual([...STATES].sort());
    }
  });

  it('give no state the first place, and none the same one behind it, more often', () => {
    for (const [i, state] of STATES.entries()) {
      const first = turns.filter((one, at) => one.kind === state && (at - 1) % 3 === 0);
      expect(first).toHaveLength(TIMES.rounds / 3);
      const after = turns.filter(
        (one, at) =>
          one.kind === state &&
          turns[at - 1]?.round === one.round &&
          turns[at - 1]?.kind === STATES[(i + 1) % 3],
      );
      expect(after).toHaveLength(TIMES.rounds / 3);
    }
  });

  it('never overlap, and count after a tenth', () => {
    for (const [i, { from, to, counts }] of turns.entries()) {
      expect(counts - from).toBeCloseTo((to - from) / 10);
      expect(from).toBeGreaterThan(turns[i - 1]?.to ?? -1);
    }
  });
});

/** Turns of one round, and in each of them 20 calls of both; `ms` of a call by the kind of turn. */
const oneRound = turnsOf({ rounds: 6, turn: 1, quiet: 1 });
const samplesOf = (ms: Record<string, number>, over: object = {}) =>
  oneRound.flatMap(({ kind }, turn) =>
    ['list', 'home'].flatMap((what) =>
      Array.from({ length: 20 }, () => ({ turn, what, ms: ms[kind] ?? 100, ok: true, ...over })),
    ),
  );
const reading = (ms: Record<string, number>, over = {}) => readingOf(oneRound, samplesOf(ms, over));

describe('KWS7: a reading', () => {
  it('holds each state against the quiet turns, and the last stretch against the first', () => {
    const one = reading({ load: 104, control: 102, before: 100, after: 103 });
    expect(one.list).toMatchObject({ ratio: 1.04, control: 1.02, calls: 120 });
    expect(one.list.interval).toEqual([1.04, 1.04]);
    expect(one.quietRatio).toBeCloseTo(1.03);
    expect(isQuiet(one)).toBe(true);
  });

  it('does not count over 1.05, or without a call in a quiet stretch', () => {
    expect(isQuiet(reading({ after: 105 }))).toBe(true);
    expect(isQuiet(reading({ after: 105.1 }))).toBe(false);
    const { length } = oneRound;
    const half = samplesOf({}).filter(({ turn }) => turn !== length - 1);
    expect(isQuiet(readingOf(oneRound, half))).toBe(false);
  });

  it('is taken three times when it is loud, or swings by more than the margin', () => {
    const still = reading({ load: 103 });
    const swings = (what: string, interval: number[]) => ({
      ...still,
      [what]: { ...still[what], interval },
    });
    expect(isSteady(still)).toBe(true);
    expect(isSteady(swings('list', [1.05, 1.1]))).toBe(true);
    expect(isEnough([still])).toBe(true);
    const loud = reading({ load: 103, after: 120 });
    // Also one that swings only below the target: it is not known well enough either.
    for (const one of [
      loud,
      swings('list', [1.0, 1.06]),
      swings('home', [0.9, 0.96]),
      swings('home', [Number.NaN, 1]),
    ]) {
      expect(isEnough([one])).toBe(false);
      expect(isEnough([one, still])).toBe(false);
      expect(isEnough([one, still, still])).toBe(true);
    }
  });

  it('of three is the middle one of those that count', () => {
    const [low, middle, high] = [100, 103, 110].map((ms) => reading({ load: ms }));
    const loud = reading({ load: 100, after: 120 });
    expect(countedOf([high, low, middle])).toBe(middle);
    expect(countedOf([loud, low, high])).toBe(high);
    expect(countedOf([loud, middle, loud])).toBe(middle);
    expect(countedOf([loud, loud, loud])).toBeNull();
  });
});

describe('KWS7: the verdict', () => {
  const base = {
    shellBytesGzip: 300_000,
    inputs: 900,
    siteInputs: [],
    texts: [{ name: 'index-*.js', bytes: 9, sha256: 'a' }],
  };
  const built = (over: object = {}, without: object = {}) => ({
    base,
    now: { ...base, ...over },
    without: { ...base, ...without },
  });
  const bundle = built();
  const other = { texts: [{ name: 'index-*.js', bytes: 8, sha256: 'b' }] };
  const good = reading({ load: 105 });
  const foreign = ['packages/site/src/index.ts'];

  it('passes with every number at its target', () => {
    expect(judgeBeside({ reading: good, bundle })).toMatchObject({
      value: {
        listRatio: 1.05,
        homeRatio: 1.05,
        quietRatio: 1,
        moreBytes: 0,
        differWithoutKeys: 0,
      },
      missed: [],
      short: false,
      pass: true,
    });
  });

  const slow = (what: string, ms: number, kind = 'load') =>
    readingOf(
      oneRound,
      samplesOf({}).map((one) =>
        one.what === what && oneRound[one.turn]?.kind === kind ? { ...one, ms } : one,
      ),
    );
  it.each([
    ['records.list', { reading: slow('list', 105.1), bundle }],
    ['the home page', { reading: slow('home', 105.1), bundle }],
    ['a call that failed', { reading: { ...good, failed: 1 }, bundle }],
    ['a file that differs without the keys', { reading: good, bundle: built({}, other) }],
    ['a file of the websites', { reading: good, bundle: built({ siteInputs: foreign }) }],
    ['files nobody read', { reading: good, bundle: built({ inputs: 0 }) }],
  ])('misses by %s alone', (_, both) => {
    expect(judgeBeside(both)).toMatchObject({ pass: false, missed: [expect.any(String)] });
  });

  it('says that the machine is short only when the control misses the same', () => {
    expect(judgeBeside({ reading: slow('list', 120), bundle }).short).toBe(false);
    expect(judgeBeside({ reading: slow('list', 120, 'control'), bundle })).toMatchObject({
      short: false,
      pass: true,
    });
    const both = reading({ load: 120, control: 120 });
    expect(judgeBeside({ reading: both, bundle })).toMatchObject({ short: true, pass: false });
  });

  it('tells how much the first load grew with the keys, and judges what stands there without', () => {
    const grown = judgeBundle(built({ shellBytesGzip: 300_017 }));
    expect(grown).toEqual({ more: 17, differ: 0, missed: [] });
    // Smaller is another text too, and the same size does not excuse one.
    const smaller = judgeBundle(built({ shellBytesGzip: 299_000 }, other));
    expect(smaller).toMatchObject({ more: -1_000, differ: 1, missed: [expect.any(String)] });
  });

  it('does not take files nobody read for files that are alike', () => {
    const empty = { ...base, texts: [] };
    const { missed } = judgeBundle({ base: empty, now: empty, without: empty });
    expect(missed).toEqual(['the files of the client app were not read']);
  });
});

// ---------- KWS7: what the track registered, and what the files say without it ----------

describe('KWS7: the keys the track registered', () => {
  const diff = (...lines: string[]) =>
    [
      '--- a/packages/config/src/feature-keys.ts',
      '+++ b/packages/config/src/feature-keys.ts',
      '@@ -126,6 +126,9 @@ const KEYS = [',
      "   'inbox.ai.leads',",
      ...lines,
      ' ] as const;',
    ].join('\n');

  it('are the lines the diff adds, and no other line of it', () => {
    expect(addedKeys(diff("+  'sites.core',", "+  'sites.edit',", '+  // why', '+'))).toEqual([
      'sites.core',
      'sites.edit',
    ]);
    expect(addedKeys(diff("-  'old.key',"))).toEqual([]);
    expect(addedKeys('')).toEqual([]);
  });

  it('are not one that only changed its place: then the client differs, and that is told', () => {
    expect(addedKeys(diff("-  'old.key',", "+  'sites.core',", "+  'old.key',"))).toEqual([
      'sites.core',
    ]);
  });

  const source = "const KEYS = [\n  'a.b',\n  'sites.core',\n  'a.b.c',\n] as const;\n";
  it('are taken out of the list, and nothing else is', () => {
    expect(withoutKeys(source, ['sites.core'])).toBe(
      "const KEYS = [\n  'a.b',\n  'a.b.c',\n] as const;\n",
    );
    expect(withoutKeys(source, [])).toBe(source);
  });

  it('must each stand there once', () => {
    expect(() => withoutKeys(source, ['sites'])).toThrow('sites 0 times');
    expect(() => withoutKeys(source + source, ['a.b'])).toThrow('a.b 2 times');
  });
});

describe('KWS7: what the files of the client say', () => {
  const texts = (files: Record<string, string>) =>
    textsOf(Object.entries(files).map(([file, text]) => ({ file, bytes: Buffer.from(text) })));
  const before = {
    'index-aaaaaaaa.js': 'import "./ui-bbbbbbbb.js";start("é")',
    'ui-bbbbbbbb.js': 'button(1);table(2)',
    'later-cccccccc.js': 'chart(3)',
  };
  const differ = (now: Record<string, string>) => differencesOf(texts(before), texts(now));

  it('is the same when only names changed, and who mentions them', () => {
    expect(
      differ({
        'index-dddddddd.js': 'import "./ui-eeeeeeee.js";start("é")',
        'ui-eeeeeeee.js': 'button(1);table(2)',
        'later-cccccccc.js': 'chart(3)',
      }),
    ).toEqual([]);
  });

  it.each([
    [
      'one letter of the same length',
      { 'ui-bbbbbbbb.js': 'button(1);table(3)' },
      ['ui', 'another'],
    ],
    ['a byte less', { 'ui-bbbbbbbb.js': 'button();table(2)' }, ['ui', 'another']],
    ['one that is loaded later', { 'later-cccccccc.js': 'chart(33)' }, ['later', 'another']],
    ['an added file', { 'new-ffffffff.js': '1' }, ['new', 'is new']],
    [
      'what looks like a name and is none',
      { 'later-cccccccc.js': 'chart("ui-gggggggg.js")' },
      ['later', 'another'],
    ],
  ])('tells %s', (_, change, [name, how]) => {
    const said = differ({ ...before, ...change });
    expect(said).toEqual([expect.stringMatching(new RegExp(`^${name}-\\*\\.js .*${how}`))]);
  });

  it('are all a browser may ask for: the page, the worker and the chat too, not the catalogs', () => {
    const paths = [
      '.vite/manifest.json',
      'assets/index-aaaaaaaa.js',
      'bundle-report.json',
      'icon-192.png',
      'index.html',
      'locales/en.json',
      'sw.js',
      'widget/v1/chat.js',
    ];
    expect(comparedFiles(paths)).toEqual([
      { path: 'assets/index-aaaaaaaa.js', file: 'index-aaaaaaaa.js' },
      ...['icon-192.png', 'index.html', 'sw.js', 'widget/v1/chat.js'].map((path) => ({
        path,
        file: path,
      })),
    ]);
  });

  it('tells a line more in the page, and not that the page names a file anew', () => {
    const page = (name: string, more = '') => ({
      [`index-${name}.js`]: 'one',
      'index.html': `<script src="/assets/index-${name}.js"></script>${more}`,
    });
    const [was, named] = [texts(page('aaaaaaaa')), texts(page('dddddddd'))];
    expect(differencesOf(was, named)).toEqual([]);
    expect(differencesOf(was, texts(page('aaaaaaaa', '<script>1</script>')))).toEqual([
      'index.html has another text (67 bytes, 49 before)',
    ]);
  });

  it('tells a file that is gone', () => {
    const { 'later-cccccccc.js': _, ...now } = before;
    expect(differ(now)).toEqual(['later-*.js is gone (8 bytes)']);
  });

  it('tells text that moved from one file to another, although the sum is the same', () => {
    const moved = {
      ...before,
      'ui-bbbbbbbb.js': 'button(1);',
      'later-cccccccc.js': 'table(2)chart(3)',
    };
    expect(differ(moved)).toEqual([
      'later-*.js has another text (16 bytes, 8 before)',
      'ui-*.js has another text (10 bytes, 18 before)',
    ]);
  });

  it('tells two files of one plain name apart, also where they are mentioned', () => {
    const two = (used: string) =>
      texts({
        'index-aaaaaaaa.js': 'one',
        'index-bbbbbbbb.js': 'two',
        'main-cccccccc.js': `import "./${used}"`,
      });
    expect(differencesOf(two('index-aaaaaaaa.js'), two('index-aaaaaaaa.js'))).toEqual([]);
    expect(differencesOf(two('index-aaaaaaaa.js'), two('index-bbbbbbbb.js'))).toEqual([
      'main-*.js has another text (28 bytes, 28 before)',
    ]);
  });
});

// ---------- the arguments ----------

describe('the arguments', () => {
  it('without any are the measurement', () => {
    expect(parseArgs(['--only', 'KWS5,KWS7', '--gate'])).toEqual({
      sites: 10_000,
      seconds: 300,
      keep: false,
      small: false,
      part: null,
    });
    expect(timesOf(parseArgs([]))).toBe(TIMES);
  });

  it('make a trial of fewer websites, a shorter time or one half; `--keep` makes none', () => {
    const trial = parseArgs(['--sites', '20', '--seconds', '5']);
    expect(trial).toMatchObject({ small: true, sites: 20, seconds: 5 });
    expect(parseArgs(['--seconds', '5'])).toMatchObject({ small: true, sites: 10_000 });
    expect(parseArgs(['--part', 'bundle'])).toMatchObject({ small: true, part: 'bundle' });
    expect(parseArgs(['--keep'])).toMatchObject({ small: false, keep: true });
  });

  it.each([
    [['--sites', '21'], 'multiple of 2'],
    [['--sites', '10002'], 'whole number'],
    [['--seconds', 'x'], 'whole number'],
    [['--part', 'both'], 'timing or bundle'],
    [['--sites', '20'], 'new pages'],
  ])('refuse %j', (argv, why) => {
    expect(() => parseArgs(argv)).toThrow(why);
  });

  it('are known to both files, which say who they are', async () => {
    expect([kws5.kpi.id, kws7.kpi.id]).toEqual(['KWS5', 'KWS7']);
    const half = kws5.measure({ argv: ['--part', 'timing'], root: repoRoot });
    await expect(half).rejects.toThrow('belongs to KWS7');
    const few = kws7.measure({ argv: ['--sites', '20', '--part', 'timing'], root: repoRoot });
    await expect(few).rejects.toThrow('new pages');
  });

  it('nothing is timed where the processes cannot be kept apart', () => {
    expect(coresOf(3)).toBeNull();
    expect(new Set(Object.values(coresOf(4) ?? {})).size).toBe(4);
  });
});
