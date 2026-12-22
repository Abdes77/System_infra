// @vitest-environment node
// Q41.1140: the version and the text of the terms, and when they may be accepted.
import { describe, expect, it } from 'vitest';
import {
  TERMS_NUMBER,
  termsReady,
  termsText,
  termsVersion,
} from '../../src/advertising/core/terms.ts';
import en from '../../src/advertising/locales/en.json' with { type: 'json' };
import { advertisingText } from '../../src/advertising/text.ts';

describe('the version', () => {
  it('is the number of the text and the fee in basis points', () => {
    expect(termsVersion(1_500)).toBe(`${TERMS_NUMBER}.1500`);
    expect(termsVersion(0)).toBe(`${TERMS_NUMBER}.0`);
    expect(termsVersion(1_500)).not.toBe(termsVersion(1_600));
    for (const bad of [-1, 12.5, Number.NaN]) {
      expect(() => termsVersion(bad)).toThrow(RangeError);
      expect(() => termsText(bad)).toThrow(RangeError);
    }
  });
});

describe('ready', () => {
  it.each([{}, { APP_ENV: 'test' }, { APP_ENV: 'development' }, { APP_ENV: 'staging' }])(
    'outside production: %o',
    (env) => {
      expect(termsReady(env)).toBe(true);
    },
  );

  it.each([{ APP_ENV: 'production' }, { APP_ENV: ' Production ' }, { VERCEL_ENV: 'production' }])(
    'in production only with ADVERTISING_TERMS_READY=1: %o',
    (env) => {
      expect(termsReady(env)).toBe(false);
      for (const value of ['', '0', 'true', 'yes', ' 1']) {
        expect(termsReady({ ...env, ADVERTISING_TERMS_READY: value })).toBe(false);
      }
      expect(termsReady({ ...env, ADVERTISING_TERMS_READY: '1' })).toBe(true);
    },
  );

  it('reads the environment of the process by default', () => {
    expect(termsReady()).toBe(true);
  });
});

describe('the text', () => {
  const keys = Object.keys(en.terms);

  it('has a value for every placeholder of every key', () => {
    for (const key of keys) {
      const text = advertisingText(`terms.${key}`, { fee: '15' });
      expect(text).not.toBe('');
      expect(text).not.toMatch(/[{}]/);
    }
  });

  it('holds the fee given, in per cent', () => {
    expect(termsText(1_500).join('\n')).toContain('our fee of 15 % of the advertising amount');
    expect(termsText(1_250).join('\n')).toContain('fee of 12.5 %');
    expect(termsText(1_505).join('\n')).toContain('fee of 15.05 %');
    expect(termsText(10_000).join('\n')).toContain('fee of 100 %');
    expect(termsText(0).join('\n')).toContain('fee of 0 %');
  });

  it('says first that no lawyer has checked it, and keeps the required sentences', () => {
    const text = termsText(1_500);
    expect(text).toHaveLength(keys.length);
    expect(keys[0]).toBe('unchecked');
    expect(text[0]).toMatch(/lawyer has not yet checked/);
    const all = text.join('\n');
    expect(all).toContain('You never pay more than your budget and the fee.');
    expect(all).toContain('not political advertising');
    expect(all).toContain('discriminate by gender, age, race or ethnicity');
  });

  it('throws for a missing key or value', () => {
    expect(() => advertisingText('terms.nothing')).toThrow('no text for');
    expect(() => advertisingText('terms')).toThrow('no text for');
    expect(() => advertisingText('terms.constructor')).toThrow('no text for');
    expect(() => advertisingText('terms.price')).toThrow('needs the value "fee"');
    expect(() => advertisingText('terms.price', {})).toThrow('needs the value "fee"');
  });
});
