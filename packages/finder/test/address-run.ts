// Registers the tests of `addressKindOf`. `address.test.ts` (happy-dom) and `address.node.test.ts`
// (node) both call it. Every name and host is made up, the shared hosts excepted.
import { beforeEach, describe, expect, it } from 'vitest';
import { addressKindOf } from '../src/address.ts';
import lists from '../src/data/general-addresses.json' with { type: 'json' };
import { LANGUAGES } from '../src/internal/languages.ts';

const SITE = 'https://www.exempel.se/om-oss';
const WORDS = Object.values(lists).flatMap((list) => list.split('|'));

export function registerAddressTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('the list', () => {
    it('has 15 to 30 or so for each language, lower case, each once', () => {
      expect(Object.keys(lists).sort()).toEqual([...LANGUAGES].sort());
      for (const list of Object.values(lists)) {
        const words = list.split('|');
        expect(words.length).toBeGreaterThanOrEqual(15);
        expect(words.length).toBeLessThanOrEqual(32);
        expect(new Set(words).size).toBe(words.length);
        for (const word of words) expect(word).toMatch(/^[a-zåäöæøé]+(?:-[a-zåäöæøé]+)*$/);
      }
    });

    it('makes each of its words general on the domain of the site, and nowhere else', () => {
      for (const word of WORDS) {
        expect(addressKindOf(`${word}@exempel.se`, SITE), word).toBe('general');
        expect(addressKindOf(`${word}@annat.se`, SITE), word).toBe('personal');
        expect(addressKindOf(`${word}@exempel.se`, null), word).toBe('personal');
      }
    });

    it.each(
      'ceo|vd|owner|hr|jobs|privacy|abuse|postmaster|noreply|no-reply|admin|webmaster|direction|kim|anna|erik|marie|john|moi|firma'.split(
        '|',
      ),
    )('does not name %s', (word) => {
      expect(WORDS).not.toContain(word);
      expect(addressKindOf(`${word}@exempel.se`, SITE)).toBe('personal');
    });
  });

  it.each([
    ['contact@exempel.se', 'exempel.se'],
    ['kontakt@exempel.se', 'exempel.se'],
    ['kontakta@exempel.se', 'exempel.se'],
    ['post@exempel.no', 'exempel.no'],
    ['info@exempel.se', 'www.exempel.se'],
    ['INFO@Exempel.SE', 'https://exempel.se/kontakt?a=b'],
    // The registered domain counts: a mail host or a shop beside the site is the same owner's.
    ['info@mail.exempel.se', SITE],
    ['info@exempel.se', 'https://shop.exempel.se'],
    ['info@example.co.uk', 'www.example.co.uk'],
    ['info@räksmörgås.se', 'https://xn--rksmrgs-5wao1o.se'],
    ['info@firm.wordpress.com', 'https://firm.wordpress.com'],
  ])('%s is general for the site %s', (email, site) => {
    expect(addressKindOf(email, site)).toBe('general');
  });

  it.each([
    // A person, or a word that is on the list only in part.
    ['kim.exempel@exempel.se', SITE],
    ['kim@exempel.se', SITE],
    ['info.kim@exempel.se', SITE],
    ['i.n.f.o@exempel.se', SITE],
    ['infos1@exempel.se', SITE],
    ['info+x@exempel.se', SITE],
    // Another owner.
    ['info@annat.se', SITE],
    ['info@exempel.fi', SITE],
    ['info@exempel.se.annat.se', SITE],
    ['info@other.co.uk', 'www.example.co.uk'],
    ['info@gmail.com', SITE],
    ['info@gmail.com', 'https://gmail.com'],
    ['info@wordpress.com', 'https://firm.wordpress.com'],
    ['info@other.wordpress.com', 'https://firm.wordpress.com'],
    ['info@facebook.com', 'https://www.facebook.com/exempel'],
    ['info@facebook.com', 'facebook.com'],
    // No site to compare with.
    ['info@exempel.se', null],
    ['info@exempel.se', ''],
    ['info@exempel.se', 'not a site'],
    ['info@localhost', 'localhost'],
    ['info@127.0.0.1', '127.0.0.1'],
    // Broken.
    ['', SITE],
    ['info', SITE],
    ['info@', SITE],
    ['@exempel.se', SITE],
    ['exempel.se', SITE],
    ['info@exempel', SITE],
    ['info@@exempel.se', SITE],
    ['info@kim@exempel.se', SITE],
    ['info @exempel.se', SITE],
    [' info@exempel.se', SITE],
    ['info@exempel.se ', SITE],
    ['info@exempel.se.', SITE],
    ['info@.exempel.se', SITE],
    ['info@exempel..se', SITE],
    ['info@exempel.se/kontakt', SITE],
    ['info@https://exempel.se', SITE],
    ['info@exempel.se:25', SITE],
    ['info@exempel.se,kim@exempel.se', SITE],
    ['mailto:info@exempel.se', SITE],
    ['<info@exempel.se>', SITE],
    ['"info"@exempel.se', SITE],
  ])('%j is personal for the site %j', (email, site) => {
    expect(addressKindOf(email, site)).toBe('personal');
  });
}
