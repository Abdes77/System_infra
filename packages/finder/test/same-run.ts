// Registers the tests of `src/same.ts` and `src/internal/keys.ts`.
// `same.test.ts` (happy-dom) and `same.node.test.ts` (node) both call it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import rules1 from '../src/data/key-rules-1.json' with { type: 'json' };
import { canonicalJson } from '../src/internal/canonical.ts';
import { fnv1a128Hex } from '../src/internal/hash.ts';
import { keysOfVersions, keysV1 } from '../src/internal/keys.ts';
import { allKeysOf, KEY_RULES, keysOf } from '../src/same.ts';
import type { BusinessFacts, KeyRules } from '../src/types.ts';
import file1 from './key-vectors-1.json' with { type: 'json' };

const FROZEN =
  'an old key changed: stops would be forgotten; add a version, never change this file';
const UPDATED =
  'a library of an old version of the keys changed: follow the procedure over KEY_RULES in src/same.ts';

const NOTHING: BusinessFacts = {
  site: null,
  phone: null,
  name: null,
  postalCode: null,
  country: null,
  email: null,
};
const facts = (some: Partial<BusinessFacts>): BusinessFacts => ({ ...NOTHING, ...some });
const vectors1 = file1.vectors as [Partial<BusinessFacts>, string[]][];
const FULL = facts({
  site: 'https://exempel-ett.se',
  phone: '08-465 004 12',
  name: 'Exempel AB',
  postalCode: '111 22',
  country: 'SE',
  email: 'info@exempel-tva.se',
});
const FULL_KEYS = [
  '1:d:exempel-ett.se',
  '1:d:exempel-tva.se',
  '1:e:info@exempel-tva.se',
  '1:p:+46846500412',
  '1:n:11122|exempel',
];

const installed = (name: string): string => {
  const path = join(import.meta.dirname, '..', 'node_modules', name, 'package.json');
  return JSON.parse(readFileSync(path, 'utf8')).version;
};

export function registerSameTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  const v1 = KEY_RULES.find((rules) => rules.version === 1) as KeyRules;

  describe('version 1 of the keys', () => {
    it('has at least 60 vectors, no facts twice', () => {
      expect(vectors1.length).toBeGreaterThanOrEqual(60);
      const all = vectors1.map(([some]) => canonicalJson(facts(some)));
      expect(new Set(all).size).toBe(all.length);
    });

    it.each(vectors1)('gives %j its keys', (some, keys) => {
      expect(keysOf(facts(some), v1), FROZEN).toEqual(keys);
      expect(
        allKeysOf(facts(some)).filter((key) => key.startsWith('1:')),
        FROZEN,
      ).toEqual(keys);
    });

    it('has the lists it was made with', () => {
      expect(fnv1a128Hex(canonicalJson(rules1)), FROZEN).toBe(file1.lists);
    });

    it('is bound to the installed libraries', () => {
      expect(v1.tldts, UPDATED).toBe(installed('tldts'));
      expect(v1.phoneLib, UPDATED).toBe(installed('libphonenumber-js'));
    });

    /** The cases whose keys are not the expected ones: one `expect` for thousands of cases. */
    const wrong = (cases: [Partial<BusinessFacts>, string[], KeyRules?][]) =>
      cases.filter(([some, keys, rules = v1]) => keysOf(facts(some), rules).join() !== keys.join());

    it('gives no domain key for any shared domain, with or without a subdomain', () => {
      expect(new Set(v1.sharedDomains).size).toBe(v1.sharedDomains.length);
      const none = { ...v1, sharedDomains: [] };
      const cases = v1.sharedDomains.flatMap((domain): Parameters<typeof wrong>[0] => [
        // Listed under any other name than its registered domain, an entry would do nothing.
        [{ site: domain }, [`1:d:${domain}`], none],
        [{ site: domain }, []],
        [{ site: `https://firm.${domain}/a` }, []],
        [{ email: `a@${domain}` }, [`1:e:a@${domain}`]],
      ]);
      expect(wrong(cases)).toEqual([]);
    });

    it('removes every ending at the end, at the start and at both, for every country', () => {
      expect(new Set(v1.endings).size).toBe(v1.endings.length);
      const cases = v1.endings.flatMap((ending) => {
        const named = (name: string, left: string, country: string | null = null) =>
          [{ name, postalCode: '1', country }, [`1:n:1|${left}`]] as [typeof NOTHING, string[]];
        return [
          named(`Exempel ${ending}`, 'exempel'),
          named(`Exempel ${ending}`, 'exempel', 'SE'),
          named(`Exempel ${ending}`, 'exempel', 'US'),
          named(`${ending} exempel`, 'exempel'),
          named(`${ending} Exempel ${ending}`, 'exempel'),
          named(`EXEMPEL, ${ending.toUpperCase()}.`, 'exempel'),
          named(`Ett ${ending} exempel`, `ett ${ending} exempel`),
          named(
            `Exempel x${ending.replaceAll(' ', '')}y`,
            `exempel x${ending.replaceAll(' ', '')}y`,
          ),
          // Alone it stays, and as it is listed: so each stands in the list in its folded form.
          named(ending, ending),
        ];
      });
      expect(wrong(cases)).toEqual([]);
    });
  });

  describe('keysOf', () => {
    it('gives all kinds in their order, and leaves out what is missing', () => {
      expect(keysOf(FULL)).toEqual(FULL_KEYS);
      const without = (member: keyof BusinessFacts) => keysOf({ ...FULL, [member]: null });
      const but = (...left: number[]) => FULL_KEYS.filter((_, at) => !left.includes(at));
      expect(without('site')).toEqual(but(0));
      expect(without('email')).toEqual(but(1, 2));
      expect(without('phone')).toEqual(but(3));
      expect(without('country')).toEqual(but(3));
      expect(without('name')).toEqual(but(4));
      expect(without('postalCode')).toEqual(but(4));
      expect(keysOf(NOTHING)).toEqual([]);
    });

    it('uses the newest rules by default', () => {
      const newest = Math.max(...KEY_RULES.map((rules) => rules.version));
      expect(keysOf(FULL).every((key) => key.startsWith(`${newest}:`))).toBe(true);
    });

    it('joins two addresses of one firm that has no site', () => {
      const [first] = keysOf(facts({ email: 'anna@exempel-ett.se' }));
      expect(keysOf(facts({ email: 'info@exempel-ett.se' }))[0]).toBe(first);
      expect(keysOf(facts({ site: 'exempel-ett.se' }))).toEqual([first]);
    });

    it('never throws, and each key is well formed and there once', async () => {
      const odd = fc.oneof(
        fc.constantFrom(
          null,
          undefined,
          7,
          {},
          '\ud800',
          '@',
          'a@%',
          'http://',
          '+',
          '00',
          'xn--a.se',
        ),
        fc.string({ unit: 'binary' }),
        fc.webUrl(),
        fc.emailAddress(),
        fc.stringMatching(/^[+0]{0,2}[\d ()/-]{0,20}$/),
        // Long enough for a telephone key, which the line above almost never is.
        fc.stringMatching(/^(?:\+46|0046|0)8[1-9]\d{6}$/),
      );
      const any = fc.record({
        site: odd,
        phone: odd,
        name: odd,
        postalCode: odd,
        country: fc.oneof(odd, fc.constantFrom('SE', 'US', 'constructor', '__proto__')),
        email: odd,
      });
      // It gives a promise: without `await` a broken property would pass.
      await fc.assert(
        fc.property(any, (some) => {
          const keys = allKeysOf(some as BusinessFacts);
          expect(new Set(keys).size).toBe(keys.length);
          for (const key of keys) expect(key).toMatch(/^1:[depn]:./su);
          expect(keysOf(some as BusinessFacts)).toEqual(keys);
        }),
        { seed: 39, numRuns: 500 },
      );
      expect(allKeysOf({} as BusinessFacts)).toEqual([]);
    });

    it('reads a very long name in time', () => {
      const name = `Exempel${' AB'.repeat(50_000)}`;
      expect(keysOf(facts({ name, postalCode: '1' }))).toEqual(['1:n:1|exempel']);
    });
  });

  describe('two versions at once', () => {
    // A made-up version 2: `exempel-ett.se` is now shared, and `ab` is no ending any more.
    const rules2: KeyRules = {
      ...v1,
      version: 2,
      sharedDomains: ['exempel-ett.se'],
      endings: ['oy'],
    };
    const one = { rules: v1, make: keysV1 };
    const two = { rules: rules2, make: keysV1 };
    const keys2 = [
      '2:d:exempel-tva.se',
      '2:e:info@exempel-tva.se',
      '2:p:+46846500412',
      '2:n:11122|exempel ab',
    ];

    it('asks the keys of both, the newest first, whatever the order of the list', () => {
      expect(keysOfVersions(FULL, [one, two])).toEqual([...keys2, ...FULL_KEYS]);
      expect(keysOfVersions(FULL, [two, one])).toEqual([...keys2, ...FULL_KEYS]);
    });

    it('gives each key once', () => {
      expect(keysOfVersions(FULL, [one, one])).toEqual(FULL_KEYS);
      expect(keysOfVersions(FULL, [])).toEqual([]);
    });

    it('takes the rules it is given', () => {
      expect(keysOf(FULL, rules2)).toEqual(keys2);
      expect(keysOf(FULL, v1)).toEqual(FULL_KEYS);
    });
  });
}
