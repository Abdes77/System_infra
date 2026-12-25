// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { toVendorLanguages } from '../src/languages.ts';
import languages from '../src/vendor/languages.json' with { type: 'json' };
import { refusalProblems } from './fixtures.ts';

const one = (tag: string) => toVendorLanguages([tag], 'languages');
const refuses = (...tags: string[]) => {
  const expected = { code: 'unknown_language', field: 'targeting.languages' };
  const run = () => toVendorLanguages(tags, 'targeting.languages');
  expect(refusalProblems(expected, run), tags.join()).toEqual([]);
};

describe('languages', () => {
  it('has the 27 languages Microsoft names for search campaigns', () => {
    const search = {
      sq: 'Albanian',
      bg: 'Bulgarian',
      hr: 'Croatian',
      cs: 'Czech',
      da: 'Danish',
      nl: 'Dutch',
      en: 'English',
      et: 'Estonian',
      fi: 'Finnish',
      fr: 'French',
      de: 'German',
      el: 'Greek',
      hu: 'Hungarian',
      it: 'Italian',
      ja: 'Japanese',
      lv: 'Latvian',
      lt: 'Lithuanian',
      mt: 'Maltese',
      nb: 'Norwegian',
      pl: 'Polish',
      pt: 'Portuguese',
      ro: 'Romanian',
      sk: 'Slovak',
      sl: 'Slovenian',
      es: 'Spanish',
      sv: 'Swedish',
      'zh-Hant': 'TraditionalChinese',
    };
    for (const [tag, name] of Object.entries(search)) expect(one(tag)).toEqual([name]);
    const offered = languages.filter((language) => language.search).map(({ name }) => name);
    expect(offered.sort()).toEqual(Object.values(search).sort());
    expect(languages).toHaveLength(35);
  });

  it('refuses a language that search campaigns do not take', () => {
    for (const tag of ['ar', 'bs', 'he', 'is', 'mk', 'ru', 'sr', 'tr', 'ar-EG', 'sr-Latn']) {
      refuses(tag);
    }
  });

  it('goes from a region to its language, in any case', () => {
    for (const tag of ['es', 'es-US', 'ES-us', 'es-419', 'es-Latn-MX']) {
      expect(one(tag)).toEqual(['Spanish']);
    }
    for (const tag of ['no', 'nn', 'nb-NO', 'nn-NO']) expect(one(tag)).toEqual(['Norwegian']);
    expect(one('pt-BR')).toEqual(['Portuguese']);
  });

  it('takes the most exact tag for Chinese and refuses the simplified one', () => {
    for (const tag of ['zh-Hant', 'zh-hant-HK', 'zh-TW', 'zh-HK']) {
      expect(one(tag)).toEqual(['TraditionalChinese']);
    }
    for (const tag of ['zh', 'zh-CN', 'zh-Hans', 'zh-Hans-TW', 'zh-SG']) refuses(tag);
  });

  it('refuses an unknown tag, also beside a known one', () => {
    for (const tag of ['xx', 'eng', 'Spanish', 'All', '', 'es_US', 'es-', ' es', 'constructor']) {
      refuses(tag);
      refuses('en', tag);
    }
  });

  it('sends All for an empty list and no name twice', () => {
    expect(toVendorLanguages([], 'languages')).toEqual(['All']);
    expect(toVendorLanguages(['es-US', 'en', 'es-MX', 'es'], 'languages')).toEqual([
      'Spanish',
      'English',
    ]);
  });
});
