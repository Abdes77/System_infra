import { describe, expect, it } from 'vitest';
import { type ShowsInput, showsResults } from '../../../src/advertising/results/bidding-rules.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';

const same = (sent: number, all: number, n = 14) =>
  Array.from({ length: n }, () => ({ sent, all }));
const shows = (days: ShowsInput['days'], more: Partial<ShowsInput> = {}) =>
  showsResults({ platform: 'google', minSent: 30, minShare: 80, shown: false, days, ...more });
const run = (attack: ResultAttack) =>
  showsResults(factsOf(attack, 'showsResults') as unknown as ShowsInput);

describe('showsResults', () => {
  it('asks for both numbers on the newest day', () => {
    expect(shows(same(0, 0))).toBe('keep');
    expect(shows(same(29, 29))).toBe('keep');
    expect(shows(same(30, 30))).toBe('ready');
    expect(shows(same(30, 37))).toBe('ready');
    expect(shows(same(30, 38))).toBe('keep');
    expect(shows(same(30, 60))).toBe('keep');
    expect(shows([...same(30, 30, 1), ...same(0, 0, 13)])).toBe('ready');
    expect(shows([...same(29, 29, 1), ...same(30, 30, 13)])).toBe('keep');
  });

  it('never shows an account without a result, whatever the settings', () => {
    expect(shows(same(0, 0), { minSent: 0 })).toBe('keep');
  });

  it('removes only after 14 days missed', () => {
    const shown = { shown: true };
    expect(shows(same(29, 29), shown)).toBe('removed');
    expect(shows(same(30, 60), shown)).toBe('removed');
    expect(shows([...same(29, 29, 13), ...same(30, 30, 1)], shown)).toBe('keep');
    expect(shows(same(29, 29, 13), shown)).toBe('keep');
    expect(shows(same(29, 29), { shown: false })).toBe('keep');
  });

  it('never shows another platform, and takes a row of one away', () => {
    for (const platform of ['meta', 'microsoft', 'tiktok', 'linkedin'] as const) {
      expect(shows(same(500, 500), { platform })).toBe('keep');
      expect(shows(same(500, 500), { platform, shown: true })).toBe('removed');
    }
  });
});

describe('attack cases', () => {
  it('30 of 60 and 30 of 38 are not enough', () => {
    expect(run(resultAttack('same-person-87'))).toBe('keep');
    expect(run(resultAttack('same-person-88'))).toBe('keep');
  });
  it('13 days missed keep, 14 remove', () => {
    expect(run(resultAttack('same-person-89'))).toBe('keep');
    expect(run(resultAttack('same-person-90'))).toBe('removed');
  });
  it('another platform is never shown', () => {
    expect(run(resultAttack('same-person-91'))).toBe('keep');
  });
});
