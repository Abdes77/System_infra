// @vitest-environment node
// `heldByFacts` against every row of `claim.json` that is a change, and against three faults planted in
// it, which the rows must find.
import { describe, expect, it } from 'vitest';
import type { ChangeAction } from '../../../../../ads/src/index.ts';
import { heldByFacts, type SpendWord } from '../../../../src/advertising/platforms/facts-rule.ts';
import { type ChangeCase, claimCases, LEFT_OUT } from './facts-cases.ts';

const changes = claimCases().filter((one): one is ChangeCase => one.what === 'change');

type Rule = typeof heldByFacts;
/** The rows the rule answers differently than they say. */
const missedBy = (rule: Rule): string[] =>
  changes
    .filter((one) => rule(one.action, one.effect) !== (one.answer !== 'passes'))
    .map((one) => one.id);

describe('the changes of claim.json', () => {
  it.each(changes.map((one) => [one.id, one] as const))('%s', (_, one) => {
    expect(heldByFacts(one.action, one.effect)).toBe(one.answer !== 'passes');
  });

  it('has a row for every kind of change, but the one that another step writes', () => {
    // By type: a kind the kernel gains, and that is not listed here, is an error of `tsc`.
    const kinds: Record<ChangeAction['kind'], 'rows' | 'TADRS02g'> = {
      create_campaign: 'rows',
      create_ad_group: 'rows',
      create_ad: 'rows',
      create_lead_form: 'rows',
      create_keywords: 'rows',
      add_negative_keywords: 'rows',
      set_status: 'rows',
      set_budget: 'rows',
      set_end_day: 'rows',
      set_bid: 'rows',
      set_account_cap: 'TADRS02g',
    };
    const withRows = new Set<string>(changes.map((one) => one.action.kind));
    const left = Object.entries(kinds).filter(([, by]) => by !== 'rows');
    expect(Object.fromEntries(left)).toEqual(LEFT_OUT);
    expect([...withRows].sort()).toEqual(
      Object.keys(kinds)
        .filter((kind) => !Object.hasOwn(LEFT_OUT, kind))
        .sort(),
    );
  });
});

describe('planted faults are found by the rows', () => {
  it.each<[string, Rule]>([
    ['null read as lowers', (action, effect) => heldByFacts(action, effect ?? 'lowers')],
    [
      'neither read as lowers',
      (action, effect) => heldByFacts(action, effect === 'neither' ? 'lowers' : effect),
    ],
    [
      'a pause held',
      (action, effect) =>
        (action.kind === 'set_status' && action.status === 'paused') || heldByFacts(action, effect),
    ],
  ])('%s', (_, rule) => {
    expect(missedBy(rule)).not.toEqual([]);
  });
});

describe('what nobody knows waits', () => {
  const words: SpendWord[] = ['lowers', 'raises', 'neither', null];

  it.each([
    { kind: 'set_something' },
    { kind: 'constructor' },
    { kind: 'set_status' },
    { kind: 'set_status', status: 'enabled' },
  ])('$kind $status, whatever the core says', (action) => {
    for (const effect of words) expect(heldByFacts(action, effect)).toBe(true);
  });

  it('reads a fifth word as none', () => {
    const fifth = 'unknown' as SpendWord;
    expect(heldByFacts({ kind: 'set_budget' }, fifth)).toBe(true);
    expect(heldByFacts({ kind: 'set_end_day' }, fifth)).toBe(true);
    expect(heldByFacts({ kind: 'create_ad' }, fifth)).toBe(false);
  });
});
