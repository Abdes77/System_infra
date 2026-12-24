// The segment of a trade and the stand-in chosen for it go by the same names. The documents
// themselves are proven by the reply prompt's tests in packages/server.
import { describe, expect, it } from 'vitest';

import {
  PLACEHOLDER_PLAYBOOK_SLUGS,
  placeholderPlaybook,
  tradeSegment,
} from '../../src/playbooks/index.ts';

describe('tradeSegment', () => {
  it.each([
    ['Roofing', 'roofing'],
    ['  roofers ', 'roofing'],
    ['heating and cooling', 'hvac'],
    ['Kitchen_and_Bath', 'remodeling'],
    // A trade without a stand-in still has a segment.
    ['Pest control', 'pest-control'],
    ['constructor', 'constructor'],
    ['a'.repeat(40), 'a'.repeat(40)],
  ])('reads %j as %s', (trade, segment) => {
    expect(tradeSegment(trade)).toBe(segment);
  });

  it.each(['', '   ', '24h locksmith', 'heating & cooling', 'Bäcker', '-roofing', 'a'.repeat(41)])(
    'has no segment for %j',
    (trade) => {
      expect(tradeSegment(trade)).toBeNull();
    },
  );

  it('agrees with the stand-in of the trade', () => {
    for (const trade of [...PLACEHOLDER_PLAYBOOK_SLUGS, 'Plumbers', 'electrician', 'remodel']) {
      expect(placeholderPlaybook(trade).slug).toBe(tradeSegment(trade));
    }
    for (const trade of ['', 'Pest control', 'constructor', '__proto__', 'general']) {
      expect(placeholderPlaybook(trade).slug).toBe('general');
    }
  });
});
