import { describe, expect, it } from 'vitest';
import {
  doubtUntil,
  mayRepeat,
  nextLook,
  RESULT_RULES,
  readyAt,
  tooOld,
  type WaitReason,
} from '../../../src/advertising/results/rules.ts';
import type { ResultPlatform } from '../../../src/advertising/results/wire-shape.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';
import { type DoubtFacts, oracleCombinations, oracleRow, oracleTable } from './oracle.ts';

/** What the case says the function returns. */
const expected = (attack: ResultAttack): unknown =>
  JSON.parse(
    / returns (\{.*\}|"[^"]*"|true|false|null)/.exec(attack.expect[0] ?? '')?.[1] ?? 'not said',
  );

const NOW = '2026-07-01T12:00:00.000Z';
const SECOND = 1000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();

const CLICK_ID = {
  google: 'gclid',
  meta: 'fbclid',
  microsoft: 'msclkid',
  tiktok: 'ttclid',
  linkedin: 'li_fat_id',
} as const;
const SINCE = { within_40h: 39 * HOUR, at_40h: 40 * HOUR, after_40h: 41 * HOUR } as const;

const repeats = (facts: DoubtFacts) =>
  mayRepeat(facts.platform, {
    maybeTakenAt: at(-SINCE[facts.since]),
    now: NOW,
    sentWith: {
      clickId: facts.held === 'click_id' ? CLICK_ID[facts.platform] : null,
      leadId: facts.held === 'lead_id',
      hashes: facts.held === 'hashes',
      consent: 'granted',
      rule: 'granted',
    },
    sameTarget: facts.changed !== 'other_target',
    sameAccount: facts.changed !== 'other_account',
  });

it('agrees with every row of the oracle that the rules decide', () => {
  const { rows } = oracleTable('doubt');
  const hit = new Set<string>();
  const wrong: string[] = [];
  for (const facts of oracleCombinations('doubt')) {
    const row = oracleRow('doubt', facts);
    if (row.decidedBy !== 'rules') continue;
    hit.add(row.id);
    if (repeats(facts) !== row.answer.again) wrong.push(`${row.id} ${JSON.stringify(facts)}`);
  }
  expect(wrong.slice(0, 5)).toEqual([]);
  // 16 rows are the rules' to decide; 18 are the claim's and left to TADCS12a.
  expect(hit.size).toBe(16);
  expect(rows.filter((row) => row.decidedBy === 'rules')).toHaveLength(16);
  expect(rows.filter((row) => row.decidedBy === 'claim')).toHaveLength(18);
});

it('never sends again elsewhere', () => {
  const sentWith = {
    clickId: 'msclkid',
    leadId: false,
    hashes: false,
    consent: 'granted',
    rule: 'granted',
  } as const;
  for (const platform of Object.keys(RESULT_RULES) as ResultPlatform[]) {
    const input = { maybeTakenAt: NOW, now: NOW, sentWith };
    expect(mayRepeat(platform, { ...input, sameTarget: false, sameAccount: true })).toBe(false);
    expect(mayRepeat(platform, { ...input, sameTarget: true, sameAccount: false })).toBe(false);
  }
});

it('holds the table of each platform', () => {
  const rows = Object.entries(RESULT_RULES).map(([platform, rule]) => [
    platform,
    rule.maxAgeDays,
    rule.maxDaysFromOrigin,
    rule.newTargetHours,
    rule.targets,
    rule.corrections,
  ]);
  expect(rows).toEqual([
    ['google', 90, 90, 6, 'each', true],
    ['meta', 6, null, 0, 'both', false],
    ['microsoft', 90, 90, 2, 'each', false],
    ['tiktok', 27, 28, 0, 'both', false],
    ['linkedin', 90, 90, 0, 'each', false],
  ]);
});

describe('tooOld', () => {
  it.each([
    ['google', 90],
    ['meta', 6],
    ['microsoft', 90],
    ['tiktok', 27],
    ['linkedin', 90],
  ] as const)('bounds the age at %s to %i days', (platform, days) => {
    const old = (ms: number) => tooOld(platform, { at: at(-ms), originAt: at(-ms), now: NOW });
    expect(old(days * DAY - SECOND)).toBe(false);
    expect(old(days * DAY)).toBe(false);
    expect(old(days * DAY + SECOND)).toBe(true);
  });

  it.each([
    ['google', 90],
    ['microsoft', 90],
    ['tiktok', 28],
    ['linkedin', 90],
  ] as const)('bounds the time from the origin at %s to %i days', (platform, days) => {
    const old = (ms: number) => tooOld(platform, { at: NOW, originAt: at(-ms), now: NOW });
    expect(old(days * DAY - SECOND)).toBe(false);
    expect(old(days * DAY + SECOND)).toBe(true);
  });

  it('has no bound from the origin at Meta, and takes no unreadable instant', () => {
    expect(tooOld('meta', { at: NOW, originAt: at(-1000 * DAY), now: NOW })).toBe(false);
    expect(tooOld('google', { at: 'x', originAt: NOW, now: NOW })).toBe(true);
    expect(tooOld('google', { at: NOW, originAt: 'x', now: NOW })).toBe(true);
  });
});

it('is due at the latest of the three instants', () => {
  const input = { at: NOW, originAt: at(-DAY), waitMinutesAfterClick: null, targetMadeAt: null };
  expect(readyAt('google', input)).toBe(at(2 * HOUR));
  expect(readyAt('google', { ...input, waitMinutesAfterClick: 2 * 24 * 60 })).toBe(at(DAY));
  expect(readyAt('google', { ...input, targetMadeAt: NOW })).toBe(at(6 * HOUR));
  expect(readyAt('microsoft', { ...input, targetMadeAt: at(HOUR) })).toBe(at(3 * HOUR));
  expect(readyAt('meta', { ...input, targetMadeAt: NOW })).toBe(at(2 * HOUR));
});

it.each<[WaitReason, number[]]>([
  ['billing', [24, 24, 24]],
  ['account', [1, 6, 24, 24]],
  ['target', [1, 1, 1]],
  ['order', [1, 1, 1]],
  ['transient', [1, 1, 6, 12, 24, 24]],
])('looks again for %s', (reason, hours) => {
  expect(hours.map((_, looks) => nextLook(reason, looks, NOW))).toEqual(
    hours.map((h) => at(h * HOUR)),
  );
});

it('leaves a row in doubt for longer each time', () => {
  expect([1, 2, 3, 4, 5, 8].map((attempt) => doubtUntil(attempt, NOW))).toEqual(
    [HOUR / 12, HOUR, 6 * HOUR, 12 * HOUR, 12 * HOUR, 12 * HOUR].map(at),
  );
});

const FUNCTIONS = { mayRepeat, tooOld, readyAt } as Record<
  string,
  (platform: ResultPlatform, input: never) => unknown
>;
const run = (attack: ResultAttack) => {
  const name = attack.attempt[0]?.split(' ')[0] ?? '';
  const { platform, ...input } = factsOf(attack, name);
  const got = FUNCTIONS[name]?.(platform as ResultPlatform, input as never);
  expect(got).toEqual(expected(attack));
};

describe('attack cases', () => {
  it('twice-34: A repeat at Meta after 41 hours', () => {
    run(resultAttack('twice-34'));
  });
  it('twice-35: A repeat at TikTok at exactly 40 hours', () => {
    run(resultAttack('twice-35'));
  });
  it('twice-36: A repeat at Meta one second before 40 hours', () => {
    run(resultAttack('twice-36'));
  });
  it('twice-37: A repeat at Google after 41 hours: the same key counts once', () => {
    run(resultAttack('twice-37'));
  });
  it('twice-38: A repeat at Google to another target', () => {
    run(resultAttack('twice-38'));
  });
  it('twice-39: A repeat at Meta into another account', () => {
    run(resultAttack('twice-39'));
  });
  it('twice-40: A repeat at Microsoft with hashes only', () => {
    run(resultAttack('twice-40'));
  });
  it('twice-41: A repeat at LinkedIn, one minute later', () => {
    run(resultAttack('twice-41'));
  });
  it('twice-42: A result for Meta of 6 days and one second', () => {
    run(resultAttack('twice-42'));
  });
  it('twice-43: A result for Google of exactly 90 days', () => {
    run(resultAttack('twice-43'));
  });
  it('twice-44: A result for TikTok 28 days and one second after the lead', () => {
    run(resultAttack('twice-44'));
  });
  it('twice-45: A result for a target that is one hour old', () => {
    run(resultAttack('twice-45'));
  });
});
