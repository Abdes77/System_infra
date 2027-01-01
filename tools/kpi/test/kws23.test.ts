// Tests of the pure parts of KWS23 (tools/kpi/sites/kws23.mjs): what the stand-in of the network
// keeps and for how long, what is written down of the visitors' answers, the sums and the verdict,
// each target missed alone, the plan of the list, and the arguments. The measurement itself (the
// site app, the staff app, the database) is not run here.
import { describe, expect, it } from 'vitest';
import { KEPT_HEADERS, KEPT_MINUTE_HEADERS } from '../../../packages/server/src/sites/headers.ts';
import { assertOwnDatabases, DATABASES, kpi, parseArgs } from '../sites/kws23.mjs';
import { keptFor, networkMemory } from '../sites/kws23-cache.mjs';
import { judge, LIST_CALLS, notebook, sumList, sumStops } from '../sites/kws23-judge.mjs';
import { FILTERS, listTurns, misfits, PLAN_SQL } from '../sites/kws23-list-plan.mjs';

const lower = (headers: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
const KEPT = lower(KEPT_HEADERS);
const MINUTE = lower(KEPT_MINUTE_HEADERS);

describe('the stand-in of the network', () => {
  /** An app whose answer the test sets, behind the memory, on a clock the test moves. */
  function stand() {
    const clock = { now: 0 };
    const app = {
      answer: { status: 200, headers: KEPT, body: 'page' } as object | Error,
      asked: 0,
    };
    const ask = async () => {
      app.asked += 1;
      if (app.answer instanceof Error) throw app.answer;
      return app.answer;
    };
    const memory = networkMemory({ ask, now: () => clock.now } as never);
    const get = async (path = '/', host = 'a.example.test') => {
      const { status, from } = await memory({ host, path });
      return `${status} ${from}`;
    };
    return { clock, app, get };
  }

  it('reads how long from the header the site app sends', () => {
    expect(keptFor(KEPT['vercel-cdn-cache-control'])).toEqual({
      freshMs: 60_000,
      onErrorMs: 600_000,
    });
    expect(keptFor(MINUTE['vercel-cdn-cache-control'])).toEqual({ freshMs: 60_000, onErrorMs: 0 });
    for (const none of [undefined, '', 'no-store', 'max-age=60, no-store', 'private, max-age=9']) {
      expect(keptFor(none), none).toEqual({ freshMs: 0, onErrorMs: 0 });
    }
  });

  it('keeps an answer for its time by host and path, and then asks again', async () => {
    const { clock, app, get } = stand();
    expect(await get()).toBe('200 MISS');
    app.answer = { status: 404, headers: MINUTE, body: '404' };
    clock.now = 59_999;
    expect(await get()).toBe('200 HIT');
    expect(await get('/', 'A.example.test')).toBe('200 HIT');
    expect(await get('/?gclid=1')).toBe('404 MISS');
    expect(await get('/', 'b.example.test')).toBe('404 MISS');
    clock.now = 60_000;
    expect(await get()).toBe('404 MISS');
    // The 404 is kept as well.
    app.answer = { status: 200, headers: KEPT, body: 'page' };
    clock.now = 119_999;
    expect(await get()).toBe('404 HIT');
  });

  it('counts the time from the end of the answer', async () => {
    const clock = { now: 0 };
    const memory = networkMemory({
      now: () => clock.now,
      ask: async () => {
        clock.now += 5_000;
        return { status: 200, headers: KEPT, body: '' };
      },
    } as never);
    await memory({ host: 'a', path: '/' });
    clock.now = 64_999;
    expect((await memory({ host: 'a', path: '/' })).from).toBe('HIT');
    clock.now = 65_000;
    expect((await memory({ host: 'a', path: '/' })).from).toBe('MISS');
  });

  it('shows the kept page while the app fails, ten minutes long and no longer', async () => {
    const { clock, app, get } = stand();
    await get();
    for (const failure of [{ status: 503, headers: {}, body: '' }, new Error('gone')]) {
      app.answer = failure;
      clock.now = 659_999;
      expect(await get()).toBe('200 STALE');
    }
    clock.now = 660_000;
    expect(await get()).toBe('502 MISS');
    // An "off" is no error: it takes the page away at once, and nothing brings it back.
    app.answer = { status: 200, headers: KEPT, body: '' };
    await get('/off');
    clock.now += 60_000;
    app.answer = { status: 404, headers: MINUTE, body: '' };
    expect(await get('/off')).toBe('404 MISS');
    clock.now += 60_000;
    app.answer = new Error('gone');
    expect(await get('/off')).toBe('502 MISS');
  });

  it('keeps the old page for errors when an answer that may not be kept came between', async () => {
    const { clock, app, get } = stand();
    await get();
    clock.now = 60_000;
    app.answer = { status: 429, headers: {}, body: '' };
    expect(await get()).toBe('429 MISS');
    app.answer = new Error('gone');
    expect(await get()).toBe('200 STALE');
  });

  it.each([
    ['without the header', 200, {}],
    ['with no-store', 200, { 'vercel-cdn-cache-control': 'no-store' }],
    ['with a cookie', 200, { ...KEPT, 'set-cookie': ['a=b'] }],
    ['with a status it does not keep', 403, KEPT],
  ])('keeps nothing %s', async (_what, status, headers) => {
    const { app, get } = stand();
    app.answer = { status, headers, body: '' };
    await get();
    await get();
    expect(app.asked).toBe(2);
  });
});

describe('the sums of a stop', () => {
  const S = 1_000;
  /**
   * Two websites that are asked every second from -600 s to 95 s. Staff stop `gone` at 0; its page
   * is seen for `seen` seconds more. `change` alters one answer: by its website and second.
   */
  function visits(
    seen: number,
    change: (site: string, second: number) => object | null = () => null,
    { until = 95, hit = true } = {},
  ) {
    const book = notebook();
    for (let second = -600; second <= until; second += 1) {
      if (second === 0) book.begin();
      for (const site of ['gone', 'stays']) {
        for (const kind of ['page', 'style']) {
          const status = site === 'gone' && second > seen ? 404 : 200;
          const answer = { at: second * S, status, from: hit ? 'HIT' : 'MISS' };
          const other = kind === 'page' ? change(site, second) : null;
          book.note({ key: `${site} ${kind}`, site, kind }, { ...answer, ...other });
        }
      }
    }
    return { notes: book.notes(), stops: [{ site: 'gone', at: 0 }], until: until * S };
  }

  it('is the time from the answer of the procedure to the last page of that website', () => {
    const sums = sumStops(visits(69));
    expect(sums).toMatchObject({
      worstS: 69,
      middleS: 69,
      websites: 1,
      addresses: 2,
      pagesBefore: 2_400,
      memoryBefore: 2_400,
      back: 0,
      goingWebsites: 1,
      problems: [],
    });
    expect(sums.goingPages).toBe(2 * 696);
    // A page that was there before the procedure answered counts for nothing after it.
    expect(sumStops({ ...visits(3), stops: [{ site: 'gone', at: 4 * S }] }).worstS).toBe(0);
  });

  it('rounds up, so that nothing past the target is the target', () => {
    const late = (site: string, second: number) =>
      site === 'gone' && second === 90 ? { at: 90_010 } : null;
    const sums = sumStops(visits(90, late));
    expect(sums.worstS).toBe(90.1);
    expect(judge({ one: sums }, { seconds: 1, loadBefore: '0' }).pass).toBe(false);
    expect(sumStops(visits(90)).worstS).toBe(90);
  });

  it('takes each website from its own answer, and the worst of them', () => {
    const stops = [
      { site: 'gone', at: 20 * S },
      { site: 'stays', at: 1 * S },
    ];
    const sums = sumStops({ ...visits(60, undefined, { until: 115 }), stops });
    expect(sums).toMatchObject({ worstS: 114, websites: 2, goingWebsites: 0 });
    expect(
      sumStops({ ...visits(60, undefined, { until: 115 }), stops: stops.slice(0, 1) }).worstS,
    ).toBe(40);
  });

  it('notices a page that comes back after a 404', () => {
    const back = (site: string, second: number) =>
      site === 'gone' && second === 91 ? { status: 200 } : null;
    const sums = sumStops(visits(20, back));
    expect(sums).toMatchObject({ worstS: 91, back: 1 });
    expect(judge({ one: sums }, { seconds: 1, loadBefore: '0' }).pass).toBe(false);
  });

  it('a page that is there at the end is a miss, and so is an error in its place', () => {
    expect(sumStops(visits(95)).problems).toEqual(['2 addresses were still a page at the end']);
    const fails = (site: string, second: number) =>
      site === 'gone' && second === 95 ? { status: 503 } : null;
    expect(sumStops(visits(20, fails)).problems).toEqual([
      '1 stopped addresses ended with an error',
      '1 answers were errors',
    ]);
  });

  it.each([
    ['a 404 of a website that goes on', 50, { status: 404 }, /go on were a 404/],
    ['an error of a website that goes on', 50, { status: 0 }, /1 answers were errors/],
    ['no page before the stop', -50, { status: 404 }, /before the stop were no page/],
    ["another website's page", 50, { own: false }, /another website's/],
    ['a page shown because the app failed', 50, { from: 'STALE' }, /because the app failed/],
  ])('%s is a miss', (_what, when, answer, says) => {
    const change = (site: string, second: number) =>
      site === 'stays' && second === when ? answer : null;
    const sums = sumStops(visits(20, change));
    expect(sums.problems.join()).toMatch(says);
    expect(judge({ all: sums }, { seconds: 1, loadBefore: '0' }).pass).toBe(false);
  });

  it('says nothing when too little was seen', () => {
    expect(() => sumStops(visits(20, undefined, { hit: false }))).toThrow(/0 pages came out/);
    expect(() => sumStops(visits(20, undefined, { until: 89 }))).toThrow(/before the target/);
    expect(() => sumStops({ ...visits(20), stops: [] })).toThrow(/nothing was stopped/);
    expect(() => sumStops({ ...visits(20), stops: [{ site: 'x', at: 0 }] })).toThrow(/website x/);
    const late = visits(20);
    expect(() => sumStops({ ...late, until: late.until + 6 * S })).toThrow(/more than 5 s/);
    const gap = visits(20);
    for (const note of gap.notes) note.gapMs = 5_001;
    expect(() => sumStops(gap)).toThrow(/more than 5 s/);
  });
});

describe('the sums of the list', () => {
  const calls = (change: (n: number) => object = () => ({})) =>
    Array.from({ length: LIST_CALLS }, (_, n) => ({
      filter: n % 2 ? 'odd' : 'even',
      ms: 100 + (n % 20 === 0 ? 500 : 0),
      status: 200,
      rows: 50,
      wrong: 0,
      cold: n < 2,
      ...change(n),
    }));

  it('is the 95th percentile of all calls, the first ones too', () => {
    // One in twenty is slow: the 95th of a hundred is still a fast one, and one more is not.
    expect(sumList(calls())).toMatchObject({
      p95Ms: 100,
      mostMs: 600,
      coldMs: 600,
      filters: 2,
      slowest: { filter: 'even', ms: 600 },
      problems: [],
    });
    expect(sumList(calls((n) => (n === 1 ? { ms: 600 } : {}))).p95Ms).toBe(600);
  });

  it.each([
    ['a call that failed', { status: 500, rows: 0 }, /1 calls of the list failed/],
    ['a row that does not fit', { wrong: 1 }, /do not fit/],
    ['a page without a row', { rows: 0 }, /were empty/],
  ])('%s is a miss', (_what, change, says) => {
    const sums = sumList(calls((n) => (n === 7 ? change : {})));
    expect(sums.problems.join()).toMatch(says);
    expect(judge({ list: sums }, { seconds: 1, loadBefore: '0' }).pass).toBe(false);
  });

  it('needs all its calls', () => {
    expect(() => sumList(calls().slice(1))).toThrow(/399 calls/);
  });
});

describe('the verdict', () => {
  const stop = (worstS: number, problems: string[] = []) => ({
    ...{ worstS, middleS: 40, websites: 20, addresses: 80, pagesBefore: 9_000, answers: 20_000 },
    ...{ memoryBefore: 8_000, back: 0, goingWebsites: 80, goingPages: 10_000, problems },
  });
  const list = (p95Ms: number) => ({
    ...{ p95Ms, mostMs: 400, coldMs: 50, filters: 16, problems: [] },
    slowest: { filter: 'live', ms: 60 },
  });
  const told = { seconds: 200, loadBefore: '0.10' };
  const of = (one: number, all: number, p95Ms: number) =>
    judge({ one: stop(one), all: stop(all), list: list(p95Ms) }, told);

  it('meets the target at its edge, and misses each part alone', () => {
    expect(of(90, 90, 300)).toMatchObject({
      pass: true,
      value: { oneS: 90, allS: 90, listP95Ms: 300 },
      reading:
        'one website stopped: last page after 90 s; all switched off: 90 s; list of 10,000 p95 300 ms',
    });
    expect(of(90.1, 70, 30).pass).toBe(false);
    expect(of(70, 90.1, 30).pass).toBe(false);
    expect(of(70, 70, 300.1).pass).toBe(false);
  });

  it('says what is needed to judge the run', () => {
    const { detail } = of(70, 71, 30);
    for (const words of ['8000 of them out of', '400 calls', 'load before the start 0.10, 200 s']) {
      expect(detail).toContain(words);
    }
    const bad = judge({ one: stop(70, ['2 things']), all: stop(70), list: list(30) }, told);
    expect(bad.pass).toBe(false);
    expect(bad.detail).toContain('PROBLEMS: one: 2 things');
    expect(() => judge({}, told)).toThrow(/nothing/);
  });
});

describe('what is asked of the list', () => {
  const PLACES = [1, 2, 3, 4].map((n) => [`2026-01-0${n}T00:00:00.000000Z`, `site-${n}`, 'agency']);
  const lines = PLAN_SQL.map((sql: string) =>
    JSON.stringify(
      sql.includes('places')
        ? { company: 'agency', places: PLACES }
        : Array.from({ length: 25 }, (_, n) => ({
            ...{ tenantId: `tenant-${n}`, siteId: `s-${n}`, address: `a${n}.example.test` },
          })),
    ),
  );

  it('is 400 calls, every filter 25 times, and each from five places', () => {
    const turns = listTurns(lines);
    const all = turns.flatMap(({ filter, calls }) => calls.map((call) => ({ filter, ...call })));
    expect(all).toHaveLength(LIST_CALLS);
    for (const filter of FILTERS) {
      expect(
        all.filter((call) => call.filter === filter),
        filter,
      ).toHaveLength(25);
    }
    // The first round is every filter once, from its first page.
    expect(turns.slice(0, FILTERS.length).map(({ filter }) => filter)).toEqual(FILTERS);
    expect(turns.slice(0, FILTERS.length).every(({ calls }) => calls[0].place === null)).toBe(true);
    const places = turns.filter(({ filter }) => filter === 'stopped').map((t) => t.calls[0].place);
    expect(places).toEqual([null, ...PLACES]);
    // Somebody who looks for an address looks for another one each time.
    const addresses = all.filter(({ filter }) => filter === 'own address');
    expect(new Set(addresses.map(({ input }) => input.address)).size).toBe(25);
    expect(all.find(({ filter }) => filter === 'company, live')?.input).toEqual({
      status: 'live',
      tenantId: 'agency',
    });
  });

  it('finds rows that do not fit the filter', () => {
    const row = { tenantId: 't', siteId: 's', status: 'live', flagged: false, freeAddress: 'a' };
    const of = (input: object, rows: object[], siteId: string | null = null) =>
      misfits({ input, siteId }, rows);
    expect(of({ tenantId: 't', status: 'live', flagged: false }, [row, row], 's')).toBe(0);
    expect(of({ tenantId: 'u' }, [row])).toBe(1);
    expect(of({ status: 'new' }, [row, { ...row, status: 'new' }])).toBe(1);
    expect(of({ flagged: true }, [row])).toBe(1);
    expect(of({}, [{ ...row, freeAddress: null }])).toBe(1);
    expect(of({ address: 'a' }, [], 's')).toBe(1);
    expect(of({ address: 'a' }, [row], 'other')).toBe(1);
    expect(of({}, Array(51).fill(row))).toBe(51);
  });
});

describe('the arguments', () => {
  it('measure everything, and a part or a missing index is a trial', () => {
    expect(kpi.id).toBe('KWS23');
    const whole = { parts: ['one', 'all', 'list'], indexes: [], small: false };
    expect(parseArgs(['--only', 'KWS23', '--gate'])).toEqual(whole);
    expect(parseArgs(['--part', 'stop'])).toEqual({ ...whole, parts: ['one', 'all'], small: true });
    expect(parseArgs(['--part', 'list', '--without-index', 'site_states_changed_idx'])).toEqual({
      parts: ['list'],
      indexes: ['site_states_changed_idx'],
      small: true,
    });
  });

  it.each([
    [['--part'], /--part takes one of/],
    [['--part', 'toString'], /--part takes one of/],
    [['--without-index', 'x; drop table y'], /takes names/],
    [['--without-index'], /takes names/],
    [['--part', 'all', '--without-index', 'site_states_changed_idx'], /of the list only/],
  ])('refuses %j', (argv, says) => {
    expect(() => parseArgs(argv)).toThrow(says);
  });

  it('touches databases of its own name only', () => {
    expect(DATABASES.every((name: string) => /^kws23_[a-z_]+$/.test(name))).toBe(true);
  });

  it('starts nothing that would ask another database', () => {
    const at = (name: string) => `postgres://erp_client:x@localhost:5432/${name}`;
    const own = { PLATFORM_DATABASE_URL: at('kws23_one'), TENANT_DATABASE_URL: at('kws23_one') };
    expect(() => assertOwnDatabases({ ...own, CLIENT_TENANT_DATABASE_URL: '' })).not.toThrow();
    expect(() => assertOwnDatabases({ ...own, TENANT_DATABASE_URL_B: at('erp_test') })).toThrow(
      /TENANT_DATABASE_URL_B leads to erp_test/,
    );
    // Each of these would fall back to erp_dev.
    for (const none of [
      {},
      { PLATFORM_DATABASE_URL: undefined, TENANT_DATABASE_URL: undefined },
      { PLATFORM_DATABASE_URL: '', CLIENT_PLATFORM_DATABASE_URL: at('kws23_one') },
    ]) {
      expect(() => assertOwnDatabases(none)).toThrow(/the one of development/);
    }
  });
});
