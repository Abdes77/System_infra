// Same business: the keys and their numbered rules. One equal key means one business.
import rules1 from './data/key-rules-1.json' with { type: 'json' };
import { type KeyVersion, keysOfVersions, keysV1 } from './internal/keys.ts';
import type { BusinessFacts, KeyRules } from './types.ts';

const listOf = (groups: Record<string, string>): string[] =>
  Object.values(groups).flatMap((group) => group.split('|'));

const VERSION_1: KeyVersion = {
  rules: {
    ...rules1,
    sharedDomains: listOf(rules1.sharedDomains),
    endings: listOf(rules1.endings),
  },
  make: keysV1,
};
const NEWEST = VERSION_1;
const VERSIONS: readonly KeyVersion[] = [VERSION_1];

/**
 * Every version of the rules ever used. A "no" is kept for ever as a hash of these keys, so a
 * version never changes: neither its lists, nor its code, nor the libraries it calls.
 *
 * To change a list or a rule: add a version (step 2). To update `tldts` or `libphonenumber-js`,
 * whose own lists may move old keys:
 * 1. Keep the old library beside the new one under an alias in the catalog and in `package.json`
 *    (`"tldts-v1": "npm:tldts@7.6.10"`, the same for `libphonenumber-js`). `test/purity.test.ts`
 *    allows `-v<number>`; `tools/checks/pins.mjs` must learn to read an alias. Bind `keysV1` and
 *    its label test (`test/same-run.ts`) to the alias.
 * 2. Add `keysV2` with the new library, `key-rules-2.json` and `key-vectors-2.json`, and its entry
 *    to `VERSIONS` and `NEWEST` above: `allKeysOf` then asks both.
 * 3. Change nothing in what `keysV1` does, in `key-rules-1.json` or in `key-vectors-1.json`.
 */
export const KEY_RULES: readonly KeyRules[] = VERSIONS.map(({ rules }) => rules);

/**
 * The keys of a business by one version of the rules, the newest unless `rules` says another:
 * `<version>:<kind>:<value>`, in the order domain, address, telephone, name with postal code. The
 * first key identifies a prospect. What is missing or unreadable gives no key; never throws.
 */
export function keysOf(facts: BusinessFacts, rules: KeyRules = NEWEST.rules): string[] {
  const { make } = VERSIONS.find((one) => one.rules.version === rules.version) ?? NEWEST;
  return make(facts, rules);
}

/** The keys of all versions, the newest first: what stops and claims ask. Never throws. */
export function allKeysOf(facts: BusinessFacts): string[] {
  return keysOfVersions(facts, VERSIONS);
}
