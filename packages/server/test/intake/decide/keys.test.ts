// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isMatchType, keyHash, matchKey } from '../../../src/intake/decide/keys.ts';
import { KEY_CASES } from './cases/keys.ts';
import { keysSuite } from './suites/keys.ts';

keysSuite({ matchKey, isMatchType, keyHash });

describe('Q40.605 keys of odd values', () => {
  it('never throws on a web address that cannot be read', () => {
    for (const value of [
      'http://',
      'https://[',
      'http://a b',
      'https://example.com:99999',
      '//x',
    ]) {
      expect(matchKey('url', value), value).toBeNull();
    }
  });
  it('a value written as its own key has that key', () => {
    let seen = 0;
    for (const { type, key } of KEY_CASES) {
      // A number is no text, and the key of a web address has no scheme.
      if (key === null || type === 'number' || type === 'url') continue;
      expect(matchKey(type, key), key).toBe(key);
      seen++;
    }
    expect(seen).toBeGreaterThan(10);
  });
  it('no name every object has is a match type', () => {
    for (const name of ['constructor', 'toString', '__proto__']) {
      expect(isMatchType(name as 'text'), name).toBe(false);
      expect(matchKey(name as 'text', 'anna'), name).toBeNull();
    }
  });
});
