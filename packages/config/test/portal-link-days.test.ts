// T20DS03a (design part 20, 2.20): the longest life of a public link in days, a limit of the plan or
// of a staff override that `portalLinks.create` asks; and that the feature is a key of its own.
import { describe, expect, it } from 'vitest';
import {
  FEATURES,
  PORTAL_LINK_MAX_DAYS_DEFAULT,
  PORTAL_LINK_MAX_DAYS_KEY,
  portalLinkMaxDays,
} from '../src/index.ts';

describe('portalLinkMaxDays', () => {
  it('is 90 by default, takes a whole number of 0 or more and ignores anything else', () => {
    expect(PORTAL_LINK_MAX_DAYS_KEY).toBe('portal.linkMaxDays');
    expect(PORTAL_LINK_MAX_DAYS_DEFAULT).toBe(90);
    expect(portalLinkMaxDays(undefined)).toBe(90);
    expect(portalLinkMaxDays({ 'portal.links': 7 })).toBe(90);
    for (const good of [0, 1, 7, 365]) {
      expect(portalLinkMaxDays({ 'portal.linkMaxDays': good })).toBe(good);
    }
    for (const bad of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '5' as never]) {
      expect(portalLinkMaxDays({ 'portal.linkMaxDays': bad })).toBe(90);
    }
  });
});

describe('the feature portal.links', () => {
  it('stands once in the list and says that it is off unless granted', () => {
    const found = FEATURES.filter((f) => f.key === 'portal.links');
    expect(found).toHaveLength(1);
    expect(found[0]?.description).toContain('off unless granted');
  });
});
