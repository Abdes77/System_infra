// Why a request waits (Q41.1220): the order of the spec, each reason alone, none, and a fact that
// nobody looked at.
import { describe, expect, it } from 'vitest';
import {
  firstReason,
  HAND_REASONS,
  isRequestReason,
  REQUEST_REASONS,
  type ReasonFacts,
  type RequestReason,
} from '../../../src/advertising/managed/reasons.ts';

/** The first column of the spec's table, from top to bottom. */
const SPEC = [
  ['not_started'],
  ['stopped'],
  ['shut'],
  ['details', 'trade_check', 'trade_value'],
  ['identity'],
  ['funds'],
  ['manager'],
  ['old_account'],
  ['billing', 'mistake', 'unclear'],
  ['by_hand'],
  ['quota'],
  ['slot'],
].flat() as RequestReason[];

const facts = (...hold: RequestReason[]): ReasonFacts =>
  Object.fromEntries(SPEC.map((r) => [r, hold.includes(r)])) as unknown as ReasonFacts;

describe('the reasons', () => {
  it('stand in the order of the spec, and four of them end by a person only', () => {
    expect(REQUEST_REASONS).toEqual(SPEC);
    expect(HAND_REASONS).toEqual(['manager', 'billing', 'mistake', 'unclear']);
    expect(isRequestReason('slot')).toBe(true);
    expect(isRequestReason('unsupported')).toBe(false);
  });

  it.each(SPEC)('%s alone is the reason', (reason) => {
    expect(firstReason(facts(reason))).toBe(reason);
  });

  it('is the first that holds, whatever holds after it', () => {
    SPEC.forEach((reason, i) => {
      expect(firstReason(facts(...SPEC.slice(i)))).toBe(reason);
      expect(firstReason(facts(reason, 'slot'))).toBe(reason);
    });
  });

  it('is null when none holds', () => {
    expect(firstReason(facts())).toBeNull();
  });

  it('refuses facts in which one is missing, also behind one that holds', () => {
    const { slot: _, ...rest } = facts('not_started');
    expect(() => firstReason(rest as ReasonFacts)).toThrow('no fact for slot');
  });
});
