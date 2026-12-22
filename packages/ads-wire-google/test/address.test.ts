import { describe, expect, it } from 'vitest';
import { joinAddress } from '../src/create/address.ts';

describe('joinAddress', () => {
  it.each([
    ['https://example.com/offer', 'a=1&b=2', 'https://example.com/offer?a=1&b=2'],
    ['https://example.com', 'a=1', 'https://example.com?a=1'],
    ['https://example.com/offer?size=2', 'a=1', 'https://example.com/offer?size=2&a=1'],
    ['https://example.com/offer?', 'a=1', 'https://example.com/offer?a=1'],
    ['https://example.com/offer?size=2&', 'a=1', 'https://example.com/offer?size=2&a=1'],
    ['https://example.com/offer#top', 'a=1', 'https://example.com/offer?a=1#top'],
    ['https://example.com/offer?size=2#top', 'a=1', 'https://example.com/offer?size=2&a=1#top'],
    // Only the first `?` begins the parameters, and `&` parts them only behind it.
    ['https://example.com/offer?q=what?', 'a=1', 'https://example.com/offer?q=what?&a=1'],
    ['https://example.com/this&', 'a=1', 'https://example.com/this&?a=1'],
    // A `?` behind the `#` belongs to the fragment.
    ['https://example.com/#/page?tab=1', 'a=1', 'https://example.com/?a=1#/page?tab=1'],
    ['https://example.com/a#b#c', 'a=1', 'https://example.com/a?a=1#b#c'],
  ])('%s with %s', (finalUrl, suffix, whole) => {
    expect(joinAddress(finalUrl, suffix)).toBe(whole);
  });

  it('leaves the address as it is without a suffix', () => {
    for (const address of ['https://example.com/offer?size=2#top', 'https://example.com/?']) {
      expect(joinAddress(address, null)).toBe(address);
      expect(joinAddress(address, '')).toBe(address);
    }
  });

  it('changes nothing in either part', () => {
    const suffix = 'utm_source=google&name=%C3%A9t%C3%A9&text=a+b&id={creative}';
    expect(joinAddress('https://example.com/%C3%A9t%C3%A9', suffix)).toBe(
      `https://example.com/%C3%A9t%C3%A9?${suffix}`,
    );
  });
});
