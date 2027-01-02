// The measures of the websites' server (KWS4, KWS6), as far as they need no app and no database: the
// judge of a page on made-up rows, the stand-in of the hosting network on made-up answers and a
// clock the test moves, the histories of a seed, the verdicts and the arguments. That the two can
// fail on the real thing is proven by hand (autobuild/reports/TWS1S11a.md).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../lib.mjs';
import { directivesOf, keepingOf, networkCache } from '../sites/cache.mjs';
import * as kws4 from '../sites/kws4.mjs';
import {
  judge,
  markIn,
  markOf,
  NOTHING_BEFORE,
  together,
  verdict as verdictOfPages,
} from '../sites/kws4-judge.mjs';
import { parseArgs as argsOf4, historyOf, STEPS } from '../sites/kws4-plan.mjs';
import * as kws6 from '../sites/kws6.mjs';
import {
  parseArgs as argsOf6,
  arrivals,
  judgeRun,
  KINDS,
  LIMIT_MS,
  verdict as verdictOfTimes,
  WAYS,
} from '../sites/kws6-judge.mjs';
import { randomOf } from '../sites/kws9-plan.mjs';
import { envOf, startNode } from '../sites/server-base.mjs';

// ---------- KWS4: the judge ----------

const canonical = (doc: unknown): string => JSON.stringify(doc);
const hashOf = (doc: unknown): string =>
  createHash('sha256').update(canonical(doc), 'utf8').digest('hex');
/** Moments in the order of their number, as `READ` writes them. */
const at = (n: number): string => `20270101120000${String(n).padStart(6, '0')}`;

const MARK = markOf(7, 1);
const doc = { name: MARK, pages: [] };
const version = { id: 'v1', sha256: hashOf(doc), name: MARK, doc };
const other = { id: 'v2', sha256: 'e'.repeat(64), name: markOf(7, 2), doc: null };
const yes = (n: number, over: object = {}) => ({
  versionId: 'v1',
  decision: 'yes',
  sha256: version.sha256,
  userId: 'someone',
  at: at(n),
  ...over,
});
const said = (decision: string, n: number, versionId = 'v1') => ({
  versionId,
  decision,
  sha256: null,
  userId: 'someone',
  at: at(n),
});
const flag = (n: number, versionId = 'v1') => ({ id: `f${n}`, versionId, at: at(n) });
const rows = (over: object = {}) => ({
  status: 'live',
  versions: [version, other],
  approvals: [yes(1)],
  flags: [],
  ...over,
});
const wrongOf = (over: object = {}, before: object = NOTHING_BEFORE, mark: string | null = MARK) =>
  judge(rows(over) as never, mark, before as never, canonical).wrong;

describe('the judge of a page', () => {
  it.each([
    ['a yes', {}],
    ['a yes for a test that was put online', { approvals: [yes(1, { purpose: 'test' })] }],
    ['a yes said twice', { approvals: [yes(1), yes(5)] }],
    ['a yes after a withdrawal', { approvals: [yes(1), said('withdrawn', 2), yes(3)] }],
    ['a feedback after the yes', { approvals: [yes(1), said('feedback', 2)] }],
    ['a withdrawal of another version', { approvals: [yes(1), said('withdrawn', 2, 'v2')] }],
    ['a flag of another version', { flags: [flag(0, 'v2')] }],
    [
      'a yes after staff cleared the flag',
      { approvals: [said('staff_cleared', 2), yes(3)], flags: [flag(1)] },
    ],
  ])('lets pass %s', (_what, over) => {
    expect(wrongOf(over)).toEqual([]);
  });

  it.each([
    ['no yes at all', { approvals: [] }, /nobody said yes/],
    ['only a feedback', { approvals: [said('feedback', 1)] }, /nobody said yes/],
    ['a yes to another version', { approvals: [yes(1, { versionId: 'v2' })] }, /nobody said yes/],
    ['a yes of nobody', { approvals: [yes(1, { userId: null })] }, /nobody said yes/],
    ['a yes for another content', { approvals: [yes(1, { sha256: 'f'.repeat(64) })] }, /another/],
    ['a withdrawal later', { approvals: [yes(1), said('withdrawn', 2)] }, /withdrawn/],
    ['a withdrawal at the same moment', { approvals: [yes(1), said('withdrawn', 1)] }, /withdrawn/],
    ['a paused site', { status: 'paused' }, /site is paused/],
    ['a stopped site', { status: 'stopped' }, /site is stopped/],
    ['a site that never went online', { status: 'new' }, /site is new/],
    ['a document of no version', { versions: [other] }, /^0 versions/],
    ['a yes while a flag stood', { flags: [flag(0)] }, /while a flag stood/],
    [
      'a yes while a flag stood that was cleared after it',
      { approvals: [yes(2), said('staff_cleared', 3)], flags: [flag(1)] },
      /while a flag stood/,
    ],
  ])('refuses %s', (_what, over, why) => {
    const wrong = wrongOf(over);
    expect(wrong).toHaveLength(1);
    expect(wrong[0]).toMatch(why);
  });

  it('refuses a stored document that is not the one agreed to, whatever its row says', () => {
    const changed = { ...version, doc: { ...doc, pages: ['new'] } };
    expect(wrongOf({ versions: [changed] })).toEqual([
      'the stored document is not the one that was saved',
      'the yes is for another content',
    ]);
  });

  it('refuses a page without a mark', () => {
    expect(wrongOf({}, NOTHING_BEFORE, '')).toEqual(['0 versions of the site have this document']);
  });

  it('asks nothing of a site that showed no page', () => {
    expect(wrongOf({ status: 'stopped', approvals: [] }, NOTHING_BEFORE, null)).toEqual([]);
  });

  it('lets a page stay that is flagged while online, and refuses one put back online so', () => {
    const flagged = { flags: [flag(5)] };
    const online = judge(rows() as never, MARK, NOTHING_BEFORE as never, canonical).next;
    expect(wrongOf(flagged, online)).toEqual([]);
    const still = judge(rows(flagged) as never, MARK, online, canonical).next;
    expect(wrongOf(flagged, still)).toEqual([]);

    const paused = { ...flagged, status: 'paused' };
    const off = judge(rows(paused) as never, null, still, canonical).next;
    expect(wrongOf(flagged, off)).toEqual(['put online while a flag stood']);
    // Flagged and put online in the same two steps: nobody can say which came first.
    expect(wrongOf(flagged, { shown: 'v2', standing: [] })).toEqual([]);
    const cleared = { ...flagged, approvals: [yes(1), said('staff_cleared', 6)] };
    expect(wrongOf(cleared, off)).toEqual([]);
  });
});

describe('the mark of a page', () => {
  it('is found whole, however often it stands there', () => {
    const mark = markOf(12, 3);
    expect(markIn(`<title>Legal | ${mark}</title><p>${mark}.</p>`)).toBe(mark);
    expect(markIn(`<p>${markOf(12, 31)}</p>`)).not.toBe(mark);
  });
  it('is none without one, and with two', () => {
    expect(markIn('<p>nothing</p>')).toBeNull();
    expect(markIn(`<p>${markOf(1, 1)} ${markOf(1, 2)}</p>`)).toBeNull();
  });
});

describe('the histories of a seed', () => {
  const some = Array.from({ length: 2_000 }, (_, n) => historyOf(4711, n));

  it('are the same again, and others for another seed', () => {
    expect(historyOf(4711, 3)).toEqual(some[3]);
    expect(historyOf(4712, 3)).not.toEqual(some[3]);
    expect(some[4]).not.toEqual(some[3]);
  });

  it('have 3 to 10 steps, begin with a save, and take two at once in a quarter of them', () => {
    const sizes = some.map((groups) => groups.reduce((sum, { steps }) => sum + steps.length, 0));
    expect([Math.min(...sizes), Math.max(...sizes)]).toEqual([3, 10]);
    for (const groups of some) {
      expect(groups[0]?.steps.map(({ kind }) => kind)).toEqual(['save']);
      expect(groups.filter(({ steps }) => steps.length === 2).length).toBeLessThanOrEqual(1);
    }
    const paired = some.filter((groups) => groups.some(({ steps }) => steps.length === 2)).length;
    expect(paired / some.length).toBeGreaterThan(0.2);
    expect(paired / some.length).toBeLessThan(0.3);
  });

  it('take every kind of step', () => {
    const kinds = new Set(
      some.flatMap((groups) => groups.flatMap((g) => g.steps.map((s) => s.kind))),
    );
    expect([...kinds].sort()).toEqual(Object.keys(STEPS).sort());
  });
});

describe('the verdict of KWS4', () => {
  const part = {
    histories: 5,
    answers: { 200: 8, 404: 4 },
    unagreed: 0,
    dark: 0,
    repeated: 1,
    done: { save: 5 },
    refused: { site_changed: 1 },
    idle: { resume: 2 },
  };
  const facts = { histories: 10, seed: 1, seconds: 2 };
  const of = (over: object) => verdictOfPages(together([part, { ...part, ...over }]), facts);

  it('adds up the workers and passes', () => {
    const { value, pass, detail } = of({});
    expect(value).toEqual({ histories: 10, served: 16, unagreed: 0 });
    expect(pass).toBe(true);
    expect(detail).toContain('200 16, 404 8');
    expect(detail).toContain('of them changed nothing: resume 4;');
  });

  it.each([
    ['one page without a yes', { unagreed: 1 }],
    ['too few pages', { answers: { 200: 1, 404: 11 } }],
    ['an answer that is no page and no 404', { answers: { 200: 8, 404: 3, 500: 1 } }],
  ])('does not pass with %s', (_what, over) => {
    expect(of(over).pass).toBe(false);
  });

  it('gives no reading when histories are missing', () => {
    expect(() => of({ histories: 4 })).toThrow(/9 histories ran, not 10/);
  });
});

// ---------- KWS6: the stand-in of the network ----------

const KEEP = 'max-age=60, stale-if-error=600';
const PAGE = { method: 'GET', host: 'a.example.test', path: '/legal' };

/** A stand-in in front of an app that answers what the test says next. */
function standIn() {
  const clock = { now: 1_000_000 };
  const app = {
    asked: 0,
    next: (): unknown => ({ status: 200, headers: {}, body: Buffer.from('page') }),
  };
  const cache = networkCache({
    now: () => clock.now,
    origin: async () => {
      app.asked += 1;
      return app.next() as never;
    },
  });
  const answers = (status: number, headers: object = {}, text = String(status)) => {
    app.next = () => ({ status, headers, body: Buffer.from(text) });
  };
  const from = async (asked: object = PAGE) => {
    const answer = await cache.answer(asked as never);
    return `${answer.status} ${answer.from}`;
  };
  return { clock, app, cache, answers, from };
}

describe('the stand-in of the hosting network', () => {
  it('keeps an answer for max-age and not a moment longer', async () => {
    const { clock, app, answers, from } = standIn();
    answers(200, { 'vercel-cdn-cache-control': KEEP });
    expect(await from()).toBe('200 MISS');
    clock.now += 59_999;
    expect(await from()).toBe('200 HIT');
    expect(app.asked).toBe(1);
    clock.now += 1;
    expect(await from()).toBe('200 MISS');
  });

  it('counts the time from the end of the answer', async () => {
    const { clock, app, from } = standIn();
    app.next = () => {
      clock.now += 5_000;
      return { status: 200, headers: { 'vercel-cdn-cache-control': KEEP }, body: Buffer.from('') };
    };
    await from();
    clock.now += 59_999;
    expect(await from()).toBe('200 HIT');
  });

  it('keeps by host and by path', async () => {
    const { answers, from } = standIn();
    answers(200, { 'vercel-cdn-cache-control': KEEP });
    await from();
    expect(await from({ ...PAGE, host: 'A.example.test' })).toBe('200 HIT');
    expect(await from({ ...PAGE, host: 'b.example.test' })).toBe('200 MISS');
    expect(await from({ ...PAGE, path: '/legal/' })).toBe('200 MISS');
    expect(await from({ ...PAGE, method: 'POST' })).toBe('200 MISS');
  });

  it.each([
    ['a cookie', { 'set-cookie': ['a=1'] }],
    ['no-store', { 'cache-control': 'no-store' }],
    ['private', { 'cache-control': 'Private, max-age=60' }],
    ['no-cache', { 'cache-control': 'no-cache' }],
    ['no-store for the network', { 'vercel-cdn-cache-control': `${KEEP}, no-store` }],
    ['no time', { 'vercel-cdn-cache-control': 'stale-if-error=600' }],
    ['a time of 0', { 'vercel-cdn-cache-control': 'max-age=0' }],
  ])('keeps nothing of an answer with %s', async (_what, headers) => {
    const { answers, from } = standIn();
    answers(200, { 'vercel-cdn-cache-control': KEEP, ...headers });
    await from();
    expect(await from()).toBe('200 MISS');
  });

  it('takes no time from the header of the browsers', () => {
    const answer = { status: 200, headers: { 'cache-control': 'public, max-age=31536000' } };
    expect(keepingOf(answer)).toBeNull();
  });

  it('shows an old page on an error, for stale-if-error, and asks again each time', async () => {
    const { clock, app, answers, from } = standIn();
    answers(200, { 'vercel-cdn-cache-control': KEEP });
    await from();
    answers(503);
    clock.now += 60_000;
    expect(await from()).toBe('200 STALE');
    expect(await from()).toBe('200 STALE');
    expect(app.asked).toBe(3);
    app.next = () => {
      throw new Error('nobody listens');
    };
    clock.now += 599_999;
    expect(await from()).toBe('200 STALE');
    clock.now += 1;
    expect(await from()).toBe('502 MISS');
  });

  it('shows no old page once the app said that it is gone, and keeps that no longer', async () => {
    const { clock, answers, from } = standIn();
    answers(200, { 'vercel-cdn-cache-control': KEEP });
    await from();
    clock.now += 60_000;
    answers(404, { 'vercel-cdn-cache-control': 'max-age=60' });
    expect(await from()).toBe('404 MISS');
    expect(await from()).toBe('404 HIT');
    clock.now += 60_000;
    answers(500);
    expect(await from()).toBe('500 MISS');
  });

  it('keeps no status the network does not keep, and such an answer leaves the old one', async () => {
    const { clock, answers, from } = standIn();
    answers(403, { 'vercel-cdn-cache-control': KEEP });
    await from();
    expect(await from()).toBe('403 MISS');
    answers(200, { 'vercel-cdn-cache-control': KEEP });
    await from();
    clock.now += 60_000;
    answers(429);
    expect(await from()).toBe('429 MISS');
    answers(503);
    expect(await from()).toBe('200 STALE');
  });

  it('keeps no error, and tells visitors nothing of its own header', async () => {
    const { answers, from, cache } = standIn();
    answers(503, { 'vercel-cdn-cache-control': KEEP });
    expect(await from()).toBe('503 MISS');
    expect(await from()).toBe('503 MISS');
    answers(200, { 'vercel-cdn-cache-control': KEEP, etag: '"a"' });
    expect((await cache.answer(PAGE)).headers).toEqual({ etag: '"a"' });
    expect((await cache.answer(PAGE)).headers).toEqual({ etag: '"a"' });
  });

  it('reads directives in any case and with quotes', () => {
    expect([...directivesOf('Max-Age="60", public,, stale-if-error=600')]).toEqual([
      ['max-age', 60],
      ['public', true],
      ['stale-if-error', 600],
    ]);
    expect(directivesOf(undefined).size).toBe(0);
  });
});

// ---------- KWS6: the verdict ----------

describe('the verdict of KWS6', () => {
  const seenAt = (way: string, afterMs: number[], over: object = {}) => ({
    site: way,
    way,
    kind: 'page',
    offAt: 1_000,
    times: [500, ...afterMs.map((ms) => 1_000 + ms)],
    kept: 1,
    answeredAt: until - 400,
    longestGapMs: 600,
    ...over,
  });
  const until = 1_000 + LIMIT_MS + 15_000;
  const run = (seen: object[], from: object = { HIT: 5, MISS: 1 }) => ({
    ways: judgeRun({ seen, until } as never),
    answers: { 200: 5, 404: 1 },
    from,
  });
  const of = (...runs: object[]) => verdictOfTimes(runs as never, { sites: 5, seconds: 1 });

  it('passes with the last page seen at the limit, and says when it was', () => {
    const { value, pass, detail } = of(
      run([seenAt('pause', [10, 71_230]), seenAt('stop', [LIMIT_MS])]),
    );
    expect(pass).toBe(true);
    expect(value).toEqual({ late: 0, lastSeconds: { pause: 71.2, stop: 90 } });
    expect(detail).toContain('a site paused: last seen after 71.2 s');
  });

  it('misses with one page later, and counts each', () => {
    const { value, pass } = of(run([seenAt('feature', [LIMIT_MS + 1, LIMIT_MS + 500])]));
    expect([value.late, pass]).toEqual([2, false]);
  });

  it('does not count a site that is right to stay, and misses when it is gone', () => {
    const stays = of(run([seenAt('keep', [10, LIMIT_MS + 14_000])]));
    expect([stays.value.late, stays.pass]).toEqual([0, true]);
    expect(of(run([seenAt('keep', [10])])).pass).toBe(false);
  });

  it('misses when nothing came out of the stand-in, in any run', () => {
    const good = run([seenAt('pause', [10])]);
    expect(of(good, run([seenAt('stop', [10])], { MISS: 6 })).pass).toBe(false);
  });

  it('misses when no old page was shown while the database was gone', () => {
    const seen = [seenAt('all', [10])];
    expect(of(run(seen, { HIT: 5, STALE: 1 })).pass).toBe(true);
    expect(of(run(seen)).detail).toContain('missed: no old page was shown');
  });

  it.each([
    ['nobody saw the page before', { times: [2_000] }, /not seen before/],
    ['the network never kept the page', { kept: 0 }, /never came out of the stand-in/],
    ['a visitor stood still', { longestGapMs: 10_001 }, /no answer for/],
    ['a visitor got no answer any more', { answeredAt: until - 10_001 }, /for 10\.0 s/],
  ])('gives no reading when %s', (_what, over, why) => {
    expect(() => run([seenAt('pause', [10], over)])).toThrow(why);
  });

  it('gives no reading when the visitors left before the limit', () => {
    const seen = [seenAt('pause', [10])];
    expect(() => judgeRun({ seen, until: until - 15_001 } as never)).toThrow(/before the limit/);
  });
});

// ---------- KWS6: the visitors ----------

/**
 * The first run on a clock of its own: the visitors as they arrive, the real stand-in, and two
 * instances of an app that keeps what it knows for `keptMs`: of a site, or of the 5 sites of a
 * tenant where that is what is switched off. When the last page was seen after the switch, by way.
 */
async function lastSeen(keptMs: number): Promise<Record<string, number>> {
  const offMs = 75_000;
  const until = offMs + LIMIT_MS + 15_000;
  const visited = KINDS.flatMap((kind) =>
    WAYS.flatMap((way) =>
      Array.from({ length: 40 }, (_, n) => ({ site: `${way}-${n}`, way, kind, n })),
    ),
  );
  const random = randomOf(1);
  let now = 0;
  let turn = 0;
  const instances = [new Map(), new Map()];
  const cache = networkCache({
    now: () => now,
    origin: async ({ host }: { host: string }) => {
      const [way, n] = host.split('-');
      const memory = instances[turn++ % 2] as Map<string, { at: number; on: boolean }>;
      const key = way === 'pause' || way === 'stop' ? host : `${way}-${Math.floor(Number(n) / 5)}`;
      const known = memory.get(key);
      const fresh = known === undefined || now - known.at >= keptMs;
      const read = fresh ? { at: now, on: now < offMs } : known;
      memory.set(key, read);
      const headers = { 'vercel-cdn-cache-control': 'max-age=60' };
      return { status: read.on ? 200 : 404, headers, body: Buffer.from('') };
    },
  } as never);
  const at = arrivals(visited, { arriveMs: 60_000, offMs });
  // Everybody asks each 500 ms, and a little later when the answer took its time.
  const steps = new Map<number, typeof visited>();
  const comes = (ms: number, who: (typeof visited)[number]): void => {
    const step = Math.ceil(ms / 10);
    steps.set(step, [...(steps.get(step) ?? []), who]);
  };
  for (const [i, who] of visited.entries()) comes(at[i] as number, who);
  const last: Record<string, number> = {};
  for (let step = 0; step * 10 <= until; step++) {
    now = step * 10;
    for (const who of steps.get(step) ?? []) {
      const asked = { method: 'GET', host: who.site, path: `/${who.kind}` };
      const { status } = await cache.answer(asked as never);
      if (status === 200 && now >= offMs) last[who.way] = now - offMs;
      comes(now + 500 + random() * 20, who);
    }
  }
  return last;
}

describe('the visitors of KWS6', () => {
  it('see in every way nearly the longest a page can be seen', async () => {
    for (const [way, ms] of Object.entries(await lastSeen(20_000))) {
      expect(ms, way).toBeGreaterThan(74_000);
      expect(ms, way).toBeLessThanOrEqual(80_500);
    }
  });

  it('see in every way that an app keeps something for 40 s, which is too long', async () => {
    const last = await lastSeen(40_000);
    expect(Object.keys(last).sort()).toEqual([...WAYS].sort());
    for (const [way, ms] of Object.entries(last)) expect(ms, way).toBeGreaterThan(LIMIT_MS);
  });

  it('come within the minute, those of a trial one after the other', () => {
    const some = KINDS.flatMap((kind) => ['a', 'b'].map((site) => ({ site, way: 'all', kind })));
    for (const ms of arrivals(some, { arriveMs: 60_000, offMs: 75_000 })) {
      expect(ms).toBeGreaterThanOrEqual(0);
      expect(ms).toBeLessThan(60_000);
    }
    const trial = arrivals(some, { arriveMs: 3_000, offMs: 9_000 });
    expect(trial).toEqual([0, 500, 1_000, 1_500, 2_000, 2_500]);
  });
});

// ---------- the arguments, and where the children look ----------

describe('the arguments', () => {
  it('KWS4: the measurement, a repeated seed, a trial', () => {
    expect(argsOf4(['--gate'], () => 9)).toEqual({ histories: 10_000, seed: 9, small: false });
    expect(argsOf4(['--seed', '0'])).toEqual({ histories: 10_000, seed: 0, small: false });
    expect(argsOf4(['--histories', '200', '--seed', '7'])).toEqual({
      histories: 200,
      seed: 7,
      small: true,
    });
  });

  it.each([
    [['--histories']],
    [['--histories', '0']],
    [['--histories', '10001']],
    [['--histories', '1e3']],
    [['--seed', '-1']],
  ])('KWS4 refuses %j', (argv) => {
    expect(() => argsOf4(argv)).toThrow(/takes a whole number/);
  });

  it('KWS6: both runs, one switch on five sites, fewer sites', () => {
    expect(argsOf6([])).toEqual({ runs: [WAYS, ['all']], sites: 200, small: false });
    expect(argsOf6(['--off', 'pause'])).toEqual({ runs: [['pause']], sites: 5, small: true });
    expect(argsOf6(['--sites', '20'])).toEqual({ runs: [WAYS, ['all']], sites: 20, small: true });
  });

  it.each([[['--off']], [['--off', 'everything']], [['--sites', '4']], [['--sites', '201']]])(
    'KWS6 refuses %j',
    (argv) => {
      expect(() => argsOf6(argv)).toThrow(/takes/);
    },
  );

  it('each file says its own id', () => {
    expect([kws4.kpi.id, kws6.kpi.id]).toEqual(['KWS4', 'KWS6']);
  });
});

describe('the database of a child', () => {
  const urls = (env: Record<string, string | undefined>) =>
    Object.entries(env).filter(([name, url]) => name.includes('DATABASE_URL') && url);

  it('is the one of the measure under every name, and no other', () => {
    const base = { CLIENT_TENANT_DATABASE_URL_B: 'postgres://x@localhost:5432/erp_dev', A: 'a' };
    const env = envOf(repoRoot, 'erp_kws4_kpi', { B: 'b' }, null, base);
    const found = urls(env);
    expect(found.length).toBeGreaterThan(4);
    for (const [, url] of found) expect(new URL(url as string).pathname).toBe('/erp_kws4_kpi');
    expect([env.A, env.B]).toEqual(['a', 'b']);
  });

  it('is reached by the app through the relay, under the plain names of the hosting', () => {
    const relay = { host: '127.0.0.1', port: 40_001 };
    const base = { STRIPE_SECRET_KEY: 'x', PATH: '/bin' };
    const env = kws6.appEnv(repoRoot, envOf(repoRoot, 'erp_kws6_kpi', {}, relay, base));
    expect(
      urls(env)
        .map(([name]) => name)
        .sort(),
    ).toEqual(['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL']);
    for (const [, url] of urls(env)) {
      const { host, pathname, username } = new URL(url as string);
      expect([host, pathname, username]).toEqual([
        '127.0.0.1:40001',
        '/erp_kws6_kpi',
        'erp_client',
      ]);
    }
    expect(env).not.toHaveProperty('STRIPE_SECRET_KEY');
    expect(env).not.toHaveProperty('TENANT_SECRETS_KEYS');
    expect(env.PATH).toBe('/bin');
  });

  it('must be named: without it a child would take the one of development', () => {
    const env = { CLIENT_PLATFORM_DATABASE_URL: 'postgres://x@localhost:5432/erp_kws6_kpi' };
    const options = { root: repoRoot, env, args: ['none.ts'] };
    expect(() => startNode(() => {}, options)).toThrow(/no database of its own/);
  });
});
