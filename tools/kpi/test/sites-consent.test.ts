// KWS11, what the websites keep of a visitor who never said yes or took it back: the small run, 100
// visits and three planted faults through the same children as the measurement, in the database of the
// tests; and what it rests on, its seed, its verdict, its words, and that every fault still fits the
// code it is planted in. Every child takes away the companies it made.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../lib.mjs';
import { judge, kpi, measure, parseArgs, tasksOf, VISITS, WORDS } from '../sites/kws11.mjs';
import { FAULTS } from '../sites/kws11-faults.ts';
import * as law from '../sites/kws11-law.ts';
import { HOSTS, historyOf } from '../sites/kws11-plan.ts';
import { edited } from '../sites/kws11-plant.ts';
import { COUNTS, FACTS } from '../sites/kws11-tally.ts';

it('100 visits without a miss, and three planted faults that are found', async () => {
  const planted = ['yes-before-signal', 'claim-without-words', 'outcomes-locked-first'];
  const { pass, value, detail, reading } = await measure({
    argv: ['--visits', '100', '--races', '1', '--faults', planted.join(',')],
    database: 'erp_test',
  });
  const zeros = Object.fromEntries(Object.keys(COUNTS).map((key) => [key, 0]));
  expect(value, detail).toEqual({ ...zeros, unseenFaults: 0 });
  expect([pass, reading]).toEqual([true, null]);
  for (const key of planted) expect(detail).toContain(`${key} (`);
}, 180_000);

describe('the verdict', () => {
  const counts = (over: object = {}) => ({
    ...Object.fromEntries(Object.keys(COUNTS).map((key) => [key, 0])),
    ...over,
  });
  const facts = Object.fromEntries(FACTS.map((key) => [key, 1]));
  const child = (part: string, over: object = {}, more: object = {}) => ({
    part,
    counts: counts(over),
    facts: { ...facts, visits: part === 'races' ? 0 : 50, ...more },
    told: Object.keys(over).map((key) => `${key}: told`),
  });
  const verdict = (over: object = {}) =>
    judge({
      clean: [child('visits'), child('orders'), child('races')],
      planted: [{ key: 'one', found: ['left'], counts: counts({ left: 2 }) }],
      deadlocks: 0,
      parts: ['consent'],
      seed: 7,
      seconds: 9,
      asked: 100,
      ...over,
    });

  it('passes with every count at 0 and every fault found, and says part, seed and faults', () => {
    const { pass, value, reading, detail } = verdict();
    expect([pass, value]).toEqual([true, { ...counts(), unseenFaults: 0 }]);
    expect(reading).toBe(
      'part consent: 0 misses in 100 visits and 3 races, 1 of 1 planted faults found',
    );
    expect(detail).toMatch(/^seed 7; .*planted: one \(left 2\)/);
    expect(kpi.target).toMatch(/^part consent/);
  });

  it.each(Object.keys(COUNTS))('misses for one of %s, and tells it', (key) => {
    const { pass, value, detail } = verdict({
      clean: [child('visits', { [key]: 1 }), child('orders')],
    });
    expect(pass).toBe(false);
    expect(value).toMatchObject({ [key]: 1 });
    expect(detail).toContain(`missed: ${key}: told`);
  });

  it('misses for a deadlock only PostgreSQL knows of', () => {
    expect(verdict({ deadlocks: 1 })).toMatchObject({ pass: false, value: { deadlocks: 1 } });
  });

  it('misses for a fault nobody saw, also when another count is above 0', () => {
    const planted = [{ key: 'one', found: ['left'], counts: counts({ lost: 9 }) }];
    const { pass, value, detail } = verdict({ planted });
    expect([pass, value.unseenFaults]).toEqual([false, 1]);
    expect(detail).toContain('one NOT FOUND');
  });

  it('is none when there was nothing to count, or other visits than were asked for', () => {
    const quiet = [child('visits', {}, { stored: 0 }), child('orders')];
    expect(() => verdict({ clean: quiet })).toThrow('nothing to count in visits: stored');
    expect(() => verdict({ clean: [child('races', {}, { held: 0 })] })).toThrow(/races: held/);
    expect(() => verdict({ asked: 101 })).toThrow('100 visits were made, not 101');
  });
});

describe('the arguments', () => {
  it('without one: all visits, races and faults, recorded', () => {
    expect(parseArgs(['--only', 'KWS11', '--gate'])).toMatchObject({
      parts: ['consent'],
      visits: VISITS,
      races: null,
      faults: null,
      small: false,
    });
    expect(parseArgs(['--part', 'consent', '--seed', '5'])).toMatchObject({
      seed: 5,
      small: false,
    });
  });
  it.each([
    ['--visits', '100'],
    ['--races', '0'],
    ['--faults', 'none'],
  ])('%s %s is a trial', (...argv) => {
    expect(parseArgs(argv).small).toBe(true);
  });
  it.each([
    ['--part', 'origins'],
    ['--part'],
    ['--visits', '5001'],
    ['--faults', ''],
    ['--seed', 'x'],
  ])('refuses %s %s', (...argv) => {
    expect(() => parseArgs(argv)).toThrow(/takes/);
  });
  it('shares every visit, pair and fault among the children, each once', () => {
    const pairs = ['a / b', 'b / a', 'a / a'];
    const { clean, planted } = tasksOf(parseArgs([]), { pairs, faults: FAULTS });
    const visits = clean.filter(({ part }) => part !== 'races').sort((a, b) => a.from - b.from);
    expect(visits.map(({ from }) => from)).toEqual([0, ...visits.slice(0, -1).map(({ to }) => to)]);
    expect(visits.at(-1)).toMatchObject({ part: 'orders', to: VISITS });
    expect(clean.flatMap(({ part, only }) => (part === 'races' ? only : [])).sort()).toEqual(
      [...pairs].sort(),
    );
    expect(planted.map(({ fault }) => fault)).toEqual(FAULTS.map(({ key }) => key));
  });
});

describe('the planted faults', () => {
  it('are at least fifteen, each with a name of its own and a count that has to find it', () => {
    expect(FAULTS.length).toBeGreaterThanOrEqual(15);
    expect(new Set(FAULTS.map(({ key }) => key)).size).toBe(FAULTS.length);
    for (const { found } of FAULTS)
      expect(Object.keys(COUNTS)).toEqual(expect.arrayContaining([...found]));
  });
  // Who writes one of these places anew writes the fault anew too: the measurement would not start.
  it.each(FAULTS)('$key fits the code', ({ edits }) => {
    for (const edit of edits) {
      const text = readFileSync(join(repoRoot, edit.file), 'utf8');
      expect(edited(text, [edit])).not.toBe(text);
    }
  });
  it('one that fits nowhere, or twice, is an error', () => {
    const edit = { file: 'a.ts', from: 'x', to: 'y' };
    expect(() => edited('a', [edit])).toThrow('a.ts has 0 times, not once: x');
    expect(() => edited('xx', [edit])).toThrow('a.ts has 2 times');
  });
});

describe('the visits', () => {
  const countries = { asks: ['SE', 'DE'], free: ['US'] };
  const some = Array.from({ length: 600 }, (_, n) => historyOf(3, n, countries));

  it('are the same for the same seed, and others for another', () => {
    expect(historyOf(3, 41, countries)).toEqual(some[41]);
    expect(historyOf(4, 41, countries)).not.toEqual(some[41]);
  });
  it('are of every kind', () => {
    const steps = new Set(some.flatMap((one) => one.steps.map((step) => step.do)));
    expect([...steps].sort()).toEqual([
      'answer',
      'back',
      'cross',
      'fold',
      'forge',
      'lead',
      'move',
      'open',
      'read',
      'signal',
      'signup',
      'wait',
    ]);
    expect(new Set(some.map(({ host }) => host))).toEqual(new Set(HOSTS));
    expect(new Set(some.map(({ signal }) => signal)).size).toBe(4);
    expect(new Set(some.map(({ kind }) => kind)).size).toBe(2);
    expect(some.some(({ skew }) => skew !== 0)).toBe(true);
    expect(some.some(({ place }) => place.country === null)).toBe(true);
    expect(some.some(({ place }) => place.proxy !== null)).toBe(true);
  });
});

it('the words of the command are those of the counts', () => {
  expect(Object.keys(WORDS)).toEqual(Object.keys(COUNTS));
});

describe('what ought to be', () => {
  const US = { country: 'US', proxy: null, forged: {} };
  const SE = { ...US, country: 'SE' };
  const DAY = 86_400_000;
  const now = Date.UTC(2027, 0, 1, 12);
  const yes = { what: 'all', by: 'hand', over: false, at: now } as const;
  const here = { said: null, host: 'a1', place: SE, signal: 'no', now, skew: 0 } as const;

  it('everybody is asked but from the United States, straight and not on an own domain', () => {
    expect(law.asks('a1', US)).toBe(false);
    expect(law.asks('b-direct', US)).toBe(false);
    expect(law.asks('a-own', US)).toBe(true);
    expect(law.asks('a1', { ...US, proxy: 'cf-ray' })).toBe(true);
    for (const country of [null, 'SE', 'BR', 'us', 'US, US']) {
      expect(law.asks('a1', { ...US, country })).toBe(true);
    }
  });
  it('a yes holds 365 days, a refusal 183, and a signal ends all but a yes over it', () => {
    const after = (days: number, said: object = yes) =>
      law.question({ ...here, said: { ...yes, ...said }, now: now + days * DAY });
    expect([after(364), after(365)]).toEqual([false, true]);
    expect([after(182, { what: 'none' }), after(183, { what: 'none' })]).toEqual([false, true]);
    expect(law.mayLeave({ ...here, said: yes })).toBe(true);
    expect(law.mayLeave({ ...here, said: yes, signal: 'script' })).toBe(false);
    expect(law.mayLeave({ ...here, said: { ...yes, over: true }, signal: 'both' })).toBe(true);
    expect(law.mayLeave(here)).toBe(false);
  });
  it('the server stores nothing under a signal it hears, but for a yes by hand over it', () => {
    const store = (signal: 'no' | 'header' | 'both', said: object | null) =>
      law.mayStore({ ...here, signal, said: said && { ...yes, ...said } });
    expect([store('no', {}), store('header', {}), store('both', {})]).toEqual([true, false, false]);
    expect([store('header', { over: true }), store('no', null)]).toEqual([true, false]);
    expect(store('no', { what: 'none' })).toBe(false);
    expect(store('no', { by: 'unasked' })).toBe(false);
  });
  it('who was not asked is told of where nobody has to be asked, and nowhere else', () => {
    const said = { ...yes, by: 'unasked' } as const;
    expect(law.mayLeave({ ...here, said, place: US })).toBe(true);
    expect(law.mayLeave({ ...here, said })).toBe(false);
    expect(law.question({ ...here, said })).toBe(true);
  });
});
