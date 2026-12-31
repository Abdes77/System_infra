// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { WidgetClientError } from '../src/index.ts';
import {
  checkProfile,
  checkText,
  isWidgetKey,
  parseBaseUrl,
  type WidgetProfile,
} from '../src/input.ts';

function faultOf(run: () => unknown): WidgetClientError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(WidgetClientError);
    return error as WidgetClientError;
  }
  throw new Error('no fault');
}

describe('checkText', () => {
  it('input-text: trims and keeps 1 to 2,000 characters', () => {
    expect(checkText('  hi \n there  ')).toBe('hi \n there');
    expect(checkText('a')).toBe('a');
    expect(checkText(` ${'a'.repeat(2000)} `)).toHaveLength(2000);
    expect(checkText('😀'.repeat(2000))).toBe('😀'.repeat(2000));
  });

  it.each([
    ['empty', ''],
    ['blank', ' \t\n '],
    ['too long', 'a'.repeat(2001)],
    ['too long in code points', '😀'.repeat(2001)],
    ['a U+0000', 'a\u0000b'],
    ['a lone high surrogate', 'a\ud800'],
    ['a lone low surrogate', '\udc00a'],
    ['no text', 5 as unknown as string],
  ])('input-text: refuses %s', (_name, text) => {
    const error = faultOf(() => checkText(text));
    expect(error).toMatchObject({ code: 'invalid_input', field: 'text', message: 'invalid_input' });
  });
});

describe('checkProfile', () => {
  it('input-profile: trims, lowers the e-mail, joins spaces and leaves out what is absent', () => {
    expect(
      checkProfile({
        name: '  Ada \t\n  Lovelace ',
        email: ' Ada@Example.ORG ',
        phone: ' +32 (0)470.12-34 ',
      }),
    ).toEqual({ name: 'Ada Lovelace', email: 'ada@example.org', phone: '+32 (0)470.12-34' });
    expect(checkProfile(undefined)).toEqual({});
    expect(Object.keys(checkProfile({ name: 'A', email: undefined }))).toEqual(['name']);
    expect(checkProfile({ name: 'A', extra: 1 } as WidgetProfile)).toEqual({ name: 'A' });
  });

  it('input-profile: takes the longest and shortest values', () => {
    const email = `${'a'.repeat(242)}@example.com`;
    expect(email).toHaveLength(254);
    expect(checkProfile({ name: 'n'.repeat(80), email, phone: '12345' }).email).toBe(email);
    expect(checkProfile({ phone: '1'.repeat(25) }).phone).toHaveLength(25);
    expect(checkProfile({ name: '😀'.repeat(80) }).name).toBe('😀'.repeat(80));
  });

  it.each<[keyof WidgetProfile, string]>([
    ['name', '   '],
    ['name', 'n'.repeat(81)],
    ['name', '😀'.repeat(81)],
    ['name', 'a\u0000'],
    ['name', 'a\u0007b'],
    ['name', 'a\u0085b'],
    ['name', 'a\ud800'],
    ['email', ''],
    ['email', 'ada'],
    ['email', 'ada@localhost'],
    ['email', '.ada@example.org'],
    ['email', 'a..b@example.org'],
    ['email', 'ada.@example.org'],
    ['email', `${'a'.repeat(243)}@example.com`],
    ['phone', '1234'],
    ['phone', '1'.repeat(26)],
    ['phone', '12345a'],
    ['phone', '12+345'],
  ])('input-profile: refuses a %s of %j', (field, value) => {
    const error = faultOf(() => checkProfile({ [field]: value }));
    expect(error).toMatchObject({ code: 'invalid_input', field });
    // Nothing beside these: no copy of what the visitor typed.
    expect({ ...error, message: error.message }).toEqual({
      name: 'WidgetClientError',
      code: 'invalid_input',
      field,
      message: 'invalid_input',
    });
  });
});

describe('parseBaseUrl and isWidgetKey', () => {
  it.each([
    ['https://app.example.com', 'https://app.example.com'],
    ['https://APP.example.com/', 'https://app.example.com'],
    ['https://app.example.com:443', 'https://app.example.com'],
    ['https://app.example.com:8443', 'https://app.example.com:8443'],
    ['http://localhost:3000', 'http://localhost:3000'],
    ['http://acme.localhost:3000/', 'http://acme.localhost:3000'],
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
  ])('input-base-url: takes %s', (url, origin) => {
    expect(parseBaseUrl(url)).toBe(origin);
  });

  it.each([
    'http://app.example.com',
    'http://localhost.example.com',
    'http://[::1]',
    'ftp://app.example.com',
    'app.example.com',
    '//app.example.com',
    'https:app.example.com',
    'https://user@app.example.com',
    'https://user:pw@app.example.com',
    'https://@app.example.com',
    'https://app.example.com/api',
    'https://app.example.com?',
    'https://app.example.com?a=1',
    'https://app.example.com#x',
    'https://app.example.com\\x',
    'https://app.example.com\n',
    'https://app\t.example.com',
    'https://app example.com',
    'https://',
    '',
  ])('input-base-url: refuses %j with a TypeError', (url) => {
    expect(() => parseBaseUrl(url)).toThrow(TypeError);
  });

  it('input-base-url: a widget key is wpk_ and 24 letters or digits', () => {
    expect(isWidgetKey(`wpk_${'aB3'.repeat(8)}`)).toBe(true);
    for (const bad of [`wpk_${'a'.repeat(23)}`, `wpk_${'a'.repeat(25)}`, `wpk_${'-'.repeat(24)}`]) {
      expect(isWidgetKey(bad)).toBe(false);
    }
    expect(isWidgetKey(undefined)).toBe(false);
    expect(isWidgetKey([`wpk_${'a'.repeat(24)}`])).toBe(false);
  });
});
