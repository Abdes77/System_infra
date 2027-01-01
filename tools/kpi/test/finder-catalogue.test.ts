// Tests of the pure parts of `node tools/kpi/finder-catalogue.mjs`: the arguments, the verdicts of
// both readings (each fails on one case past its target, and a measurement that is too small or
// cannot be right throws), where the kills fall, the comparison of files, and what is written. The
// measurement itself (the catalogues, the database, the kills) is not run here.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import places from '../../finder/measured/places.json';
import {
  compareFiles,
  fillRates,
  isTooEarly,
  KILLS,
  killReading,
  logLines,
  momentOf,
  readArgs,
  SEARCH_MAX_MS,
  SETTINGS,
  searchReading,
  seeded,
} from '../finder-catalogue.mjs';
import { readKpi, record } from '../lib.mjs';
import { brokenReading, exitCodeOf } from '../limits.mjs';

describe('the arguments', () => {
  it('are both parts by default, and --only takes some, in the order of the run', () => {
    expect(readArgs([])).toEqual({ gate: false, parts: ['search', 'kill'] });
    expect(readArgs(['--gate', '--only', 'kill,search'])).toEqual({
      gate: true,
      parts: ['search', 'kill'],
    });
    expect(readArgs(['--only=kill'])).toEqual({ gate: false, parts: ['kill'] });
  });

  it('are refused when they are unknown', () => {
    expect(() => readArgs(['--only', 'kill,k9'])).toThrow(/k9/);
    expect(() => readArgs(['--only', ''])).toThrow(/--only/);
    expect(() => readArgs(['--fast'])).toThrow();
  });
});

// ---------- search ----------

const TURNS = ['city', 'city', 'postal', 'city', 'city', 'radius'];
const searches = (amount: number, ms = 100) =>
  Array.from({ length: amount }, (_, n) => ({
    kind: TURNS[n % 6] as string,
    ms,
    files: 3,
    count: 40,
    places: 20,
  }));

const facts = { places: 400_000, squares: 240, cityParts: 1, indexBytes: 2 ** 20 };
const measuredSearch = (own = searches(300)) => ({
  main: { coldMs: 380, searches: own },
  large: { coldMs: 230, searches: searches(20, 5_000) },
  walks: [{ first: { ms: 900, files: 9 }, pages: [{ ms: 800, files: 8 }] }],
  middleFacts: facts,
  largeFacts: { ...facts, squares: 9_573, cityParts: 7 },
});
/** 300 searches of which `slow` take `ms`. */
const withSlow = (slow: number, ms: number) =>
  measuredSearch(searches(300).map((one, n) => (n < slow ? { ...one, ms } : one)));

describe('the reading of the searches', () => {
  it('is the p95 of all 300, against 2,000 ms', () => {
    expect(searchReading(withSlow(15, 9_000), places)).toMatchObject({ value: 100, pass: true });
    expect(searchReading(withSlow(16, SEARCH_MAX_MS), places)).toMatchObject({
      value: 2000,
      pass: true,
    });
    // Rounded it is the target, and still a miss.
    expect(searchReading(withSlow(16, 2000.4), places)).toMatchObject({ value: 2000, pass: false });
  });

  it('tells each kind, the files, the cold figure, and what is invented and assumed', () => {
    const { detail } = searchReading(withSlow(1, 3_000), places);
    expect(detail).toContain('slowest 3000 ms over 300 searches, 4 at once');
    expect(detail).toContain('city 100 ms (200), postal 100 ms (50), radius 100 ms (50)');
    expect(detail).toContain('files read per search: 3 on average, at most 3');
    expect(detail).toContain('nothing in memory 380 ms');
    expect(detail).toMatch(/INVENTED.*400,000 places.*40 ms.*ASSUMED/);
  });

  it('gives the large index, the later pages and the fill rates without a target', () => {
    const { pass, notes } = searchReading(measuredSearch(), places);
    expect(pass).toBe(true); // Although the large index took 5 s.
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatch(/^no target: .*9,573 squares, 7 city parts.*p95 5000 ms/);
    expect(notes[1]).toMatch(/^no target: .*7 cities.*p95 900 ms.*later page p95 800 ms/);
  });

  it('throws for a measurement that is too small or cannot be right', () => {
    const wrong = (own: ReturnType<typeof searches>) => () =>
      searchReading(measuredSearch(own), places);
    expect(wrong(searches(299))).toThrow(/299 searches/);
    expect(wrong(searches(300).map((one) => ({ ...one, kind: 'city' })))).toThrow(/300 .*city/);
    expect(wrong(searches(300).map((one) => ({ ...one, places: 41 })))).toThrow(/fewer places/);
    expect(wrong(searches(300).map((one) => ({ ...one, places: 0 })))).toThrow(/found a place/);
    expect(wrong(searches(300, Number.NaN))).toThrow(/no time/);
    const small = { ...measuredSearch(), largeFacts: facts };
    expect(() => searchReading(small, places)).toThrow(/1 city parts/);
    expect(() => searchReading({ ...measuredSearch(), walks: [] }, places)).toThrow(/second page/);
  });
});

describe('the fill rates', () => {
  const country = { kept: 200, keptWithWebsite: 50, keptWithPhone: 199 };
  const of = (source: string) => fillRates({ source, release: 'r', countries: { SE: country } });

  it('are shares of the kept places, with the word of their source', () => {
    expect(of('release')).toContain('(release r, no target): SE 25.0% / 99.5%');
    expect(of('sample')).toContain('(sample, not a measurement of the release r, no target)');
    expect(() => of('guess')).toThrow(/guess/);
  });

  it('are there for each country that was measured', () => {
    for (const name of Object.keys(places.countries))
      expect(fillRates(places)).toContain(`${name} `);
  });
});

// ---------- kills ----------

const measuredKills = (change: object = {}) => ({
  kills: Array.from({ length: KILLS }, () => ({ signal: 'SIGKILL', point: 'square-before' })),
  ended: 1,
  tooEarly: 0,
  differ: [] as string[],
  files: 130,
  leftOver: 2,
  rowSame: true,
  state: 'ready',
  runMs: 2_340,
  ...change,
});

describe('the reading of the kills', () => {
  it('passes only with no file that differs, never too early, and the same row at the end', () => {
    expect(killReading(measuredKills(), 7)).toMatchObject({ value: 0, pass: true });
    expect(killReading(measuredKills({ differ: ['a'] }), 7)).toMatchObject({
      value: 1,
      pass: false,
    });
    expect(killReading(measuredKills({ tooEarly: 1 }), 7)).toMatchObject({ value: 1, pass: false });
    expect(killReading(measuredKills({ state: 'importing' }), 7).pass).toBe(false);
    expect(killReading(measuredKills({ rowSame: false }), 7).pass).toBe(false);
  });

  it('tells the kills, where they fell and the seed', () => {
    const { detail } = killReading(measuredKills({ differ: ['x.json.gz'] }), 7);
    expect(detail).toContain('1 of 130 files differ after 20 kills with SIGKILL (x.json.gz)');
    expect(detail).toContain('square-before 20');
    expect(detail).toContain('seed 7');
  });

  it('throws when a child that ended by itself is among the 20', () => {
    const kills = measuredKills().kills.map((kill, n) =>
      n === 3 ? { ...kill, signal: '' } : kill,
    );
    expect(() => killReading(measuredKills({ kills }), 7)).toThrow(/19 kills/);
    expect(() => killReading(measuredKills({ files: 0 }), 7)).toThrow(/no file/);
  });
});

describe('the moments of the kills', () => {
  const line = { points: [0, 10, 900, 1000], end: 1000 };

  it('fall one in each equal piece of the run, always the same for a seed', () => {
    const draw = () => {
      const random = seeded(SETTINGS.seed);
      return Array.from({ length: KILLS }, (_, n) => momentOf(n, KILLS, line, random));
    };
    expect(draw()).toEqual(draw());
    for (const [n, { point, wait }] of draw().entries()) {
      const at = (line.points[point] as number) + wait;
      expect(at).toBeGreaterThanOrEqual(n * 50);
      expect(at).toBeLessThan((n + 1) * 50);
    }
  });

  it('are the last point before them and the time after it', () => {
    expect(momentOf(0, 2, line, () => 0.5)).toEqual({ point: 1, wait: 240 });
    expect(momentOf(0, 2, line, () => 0)).toEqual({ point: 0, wait: 0 });
    expect(momentOf(1, 2, line, () => 0.9)).toEqual({ point: 2, wait: 50 });
  });
});

describe('the files after a kill', () => {
  it('differ when one is missing, changed or too many; a .part is only counted', () => {
    const whole = { a: '1', b: '2', c: '3' };
    expect(compareFiles(whole, { ...whole })).toEqual({ differ: [], leftOver: 0 });
    expect(compareFiles(whole, { a: '1', b: 'x', d: '4', 'c.1.part': '3' })).toEqual({
      differ: ['b', 'c', 'd'],
      leftOver: 1,
    });
  });

  it('must be whole when the release is ready; in use it must never be', () => {
    expect(isTooEarly('ready', [])).toBe(false);
    expect(isTooEarly('ready', ['b'])).toBe(true);
    expect(isTooEarly('importing', ['b'])).toBe(false);
    expect(isTooEarly('', ['b'])).toBe(false); // No row yet.
    expect(isTooEarly('active', [])).toBe(true);
  });
});

// ---------- what is written ----------

describe('a reading that is written', () => {
  const root = mkdtempSync(join(tmpdir(), 'finder-kpi-test-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('is null and no pass when the measurement broke, and the command exits 1 without --gate', () => {
    const { entry } = record('KLF13', brokenReading(new Error('no | file')), [], root);
    expect(readKpi(root).KLF13).toMatchObject({ value: null, pass: false });
    expect(exitCodeOf([entry], false)).toBe(1);
    expect(logLines('2026-12-24', 'S', 'KLF13', entry)).toEqual([
      '| 2026-12-24 | S | KLF13 | no reading: measurement broke: no / file | measurement broke; node tools/kpi/finder-catalogue.mjs |',
    ]);
  });

  it('has a row of its own for each note, all of five cells', () => {
    const { detail, notes, ...reading } = searchReading(withSlow(300, 2_500), places);
    const { entry } = record('KLF13', { ...reading, detail }, [], root);
    expect([exitCodeOf([entry], false), exitCodeOf([entry], true)]).toEqual([0, 1]);
    const lines = logLines('2026-12-24', 'S', 'KLF13', entry, notes);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('| KLF13 | 2500: p95 2500 ms');
    expect(lines[0]).toContain('| target missed;');
    for (const line of lines) expect(line.split('|')).toHaveLength(7);
    for (const line of lines.slice(1)) expect(line).toContain('| no target;');
    expect(readFileSync(join(root, 'autobuild/kpi.json'), 'utf8')).toContain('"value": 2500');
  });
});
