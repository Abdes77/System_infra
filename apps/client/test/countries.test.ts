// The country, currency and time zone options of the settings pages (TUI06S01a).
import { describe, expect, it } from 'vitest';
import {
  COUNTRY_CODES,
  countryName,
  countryOptions,
  currencyName,
  currencyOptions,
  timeZoneOptions,
} from '../src/views/settings/parts/countries';

const isSorted = (options: { label: string }[], lang: string) => {
  const { compare } = new Intl.Collator(lang);
  return options.every((o, i) => i === 0 || compare(options[i - 1]?.label ?? '', o.label) <= 0);
};
const labelOf = (options: { value: string; label: string }[], value: string) =>
  options.find((o) => o.value === value)?.label;

describe('countries', () => {
  it('has the 249 codes of ISO 3166-1, each once', () => {
    expect(COUNTRY_CODES).toHaveLength(249);
    expect(new Set(COUNTRY_CODES).size).toBe(249);
    for (const code of COUNTRY_CODES) expect(code).toMatch(/^[A-Z]{2}$/);
  });

  it.each(['en', 'ar'])('names every country in %s, in the order of that language', (lang) => {
    const options = countryOptions(lang);
    expect(options.map((o) => o.value).sort()).toEqual([...COUNTRY_CODES].sort());
    expect(options.filter((o) => o.label === o.value || o.label.trim() === '')).toEqual([]);
    expect(isSorted(options, lang)).toBe(true);
  });

  it('names in the language of the reader', () => {
    expect(labelOf(countryOptions('en'), 'SE')).toBe('Sweden');
    expect(labelOf(countryOptions('ar'), 'SE')).toBe('السويد');
  });

  it('sorts by collation, not by code point', () => {
    const names = countryOptions('en').map((o) => o.value);
    // "Åland Islands" stands among the A's, not after "Zimbabwe".
    expect(names.indexOf('AX')).toBeLessThan(names.indexOf('BE'));
  });
});

describe('currencies', () => {
  it('names the given codes only', () => {
    const options = currencyOptions(['USD', 'EUR'], 'en');
    expect(options).toEqual([
      { value: 'EUR', label: 'Euro' },
      { value: 'USD', label: 'US Dollar' },
    ]);
  });

  it('shows a code that has no name, or is none, as itself', () => {
    expect(currencyOptions(['QQQ'], 'en')).toEqual([{ value: 'QQQ', label: 'QQQ' }]);
    expect(currencyOptions(['no code'], 'en')).toEqual([{ value: 'no code', label: 'no code' }]);
  });
});

describe('one name', () => {
  it('is the name the options have, in the language of the reader', () => {
    expect(countryName('SE', 'en')).toBe('Sweden');
    expect(countryName('SE', 'ar')).toBe('السويد');
    expect(currencyName('SEK', 'en')).toBe('Swedish Krona');
  });

  it('is the code itself without a name, or when it is no code', () => {
    expect(countryName('', 'en')).toBe('');
    expect(countryName('no code', 'en')).toBe('no code');
    expect(currencyName('QQQ', 'en')).toBe('QQQ');
  });
});

describe('time zones', () => {
  it('has every zone of the browser and UTC, each once', () => {
    const values = timeZoneOptions('en').map((o) => o.value);
    expect([...values].sort()).toEqual(
      [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])].sort(),
    );
    expect(isSorted(timeZoneOptions('en'), 'en')).toBe(true);
  });

  it('names a zone by its place and, in the language of the reader, its time', () => {
    expect(labelOf(timeZoneOptions('en'), 'Europe/Stockholm')).toBe(
      'Europe/Stockholm (Central European Time)',
    );
    expect(labelOf(timeZoneOptions('en'), 'America/New_York')).toBe(
      'America/New York (Eastern Time)',
    );
    expect(labelOf(timeZoneOptions('en'), 'UTC')).toBe('UTC (Coordinated Universal Time)');
    expect(labelOf(timeZoneOptions('ar'), 'Europe/Stockholm')).toMatch(
      /^Europe\/Stockholm \(\p{Script=Arabic}/u,
    );
  });

  it('adds a stored zone the browser lists under another name, and only for that call', () => {
    const listed = new Set(Intl.supportedValuesOf('timeZone'));
    const stored = ['Asia/Kolkata', 'Asia/Calcutta'].find((zone) => !listed.has(zone)) ?? '';
    const before = timeZoneOptions('en').length;
    const options = timeZoneOptions('en', stored);
    expect(labelOf(options, stored)).toContain('India Standard Time');
    expect(options).toHaveLength(before + 1);
    expect(isSorted(options, 'en')).toBe(true);
    expect(timeZoneOptions('en', 'Europe/Stockholm')).toHaveLength(before);
    expect(timeZoneOptions('en')).toHaveLength(before);
  });
});
