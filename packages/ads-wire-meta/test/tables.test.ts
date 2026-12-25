import { describe, expect, it } from 'vitest';
import { CURRENCY_CODES, currencyDigits, DIGITS_NOT_TWO } from '../../money/src/currencies.ts';
import { currencyUnit, digitsOf, localesOf, zoneOf } from '../src/tables.ts';
import currencies from '../src/vendor/currencies.json' with { type: 'json' };
import locales from '../src/vendor/locales.json' with { type: 'json' };
import timezones from '../src/vendor/timezones.json' with { type: 'json' };

const zones: Record<string, { id: string; country: string }> = timezones.entries;

/** Two names of one place, and Meta has a number for one of them only. */
const SAME_PLACE = [
  ['Africa/Asmara', 'Africa/Asmera'],
  ['America/Argentina/Catamarca', 'America/Catamarca'],
  ['America/Argentina/Cordoba', 'America/Cordoba'],
  ['America/Argentina/Jujuy', 'America/Jujuy'],
  ['America/Argentina/Mendoza', 'America/Mendoza'],
  ['America/Atikokan', 'America/Coral_Harbour'],
  ['America/Indiana/Knox', 'America/Knox_IN'],
  ['America/Kentucky/Louisville', 'America/Louisville'],
  ['America/Porto_Acre', 'America/Rio_Branco'],
  ['Asia/Ashgabat', 'Asia/Ashkhabad'],
  ['Asia/Dacca', 'Asia/Dhaka'],
  ['Asia/Ho_Chi_Minh', 'Asia/Saigon'],
  ['Asia/Macao', 'Asia/Macau'],
  ['Asia/Makassar', 'Asia/Ujung_Pandang'],
  ['Asia/Rangoon', 'Asia/Yangon'],
  ['Asia/Thimbu', 'Asia/Thimphu'],
  ['Asia/Ulaanbaatar', 'Asia/Ulan_Bator'],
  ['Atlantic/Faeroe', 'Atlantic/Faroe'],
  ['Europe/Kiev', 'Europe/Kyiv'],
  ['Pacific/Chuuk', 'Pacific/Truk'],
  ['Pacific/Enderbury', 'Pacific/Kanton'],
  ['Pacific/Pohnpei', 'Pacific/Ponape'],
];

describe('the tables of Meta', () => {
  it.each([
    ['timezones', timezones],
    ['currencies', currencies],
    ['locales', locales],
  ])('%s names its page, its day and what it leaves out', (_name, table) => {
    expect(table.page).toMatch(/^https:\/\/developers\.facebook\.com\//);
    expect(table.read).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(table.note).toMatch(/left out/i);
  });
});

describe('zoneOf', () => {
  it.each([
    ['America/New_York', '7', 'US'],
    ['America/Chicago', '6', 'US'],
    ['America/Los_Angeles', '1', 'US'],
    ['Europe/London', '58', 'GB'],
  ])('tables-zones: %s is %s', (name, id, country) => {
    expect(zoneOf(name)).toEqual({ id, country });
  });

  it('tables-zones: at least 400 entries, each with a number and a country', () => {
    expect(Object.keys(zones).length).toBeGreaterThanOrEqual(400);
    for (const zone of Object.values(zones)) {
      expect(zone.id).toMatch(/^[1-9]\d{0,2}$/);
      expect(Number(zone.id)).toBeLessThan(480);
      expect(zone.country).toMatch(/^[A-Z]{2}$/);
    }
  });

  it('tables-zones: every name is valid for Intl.DateTimeFormat', () => {
    const bad = Object.keys(zones).filter((timeZone) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone });
        return false;
      } catch {
        return true;
      }
    });
    expect(bad).toEqual([]);
  });

  it('tables-zones: no number twice, except for the old and the new name of one place', () => {
    const names = Map.groupBy(Object.keys(zones), (name) => zones[name]?.id);
    const twice = [...names.values()].filter((group) => group.length > 1).map((g) => g.sort());
    expect(twice.sort()).toEqual(SAME_PLACE);
    for (const [a, b] of SAME_PLACE) expect(zoneOf(a as string)).toEqual(zoneOf(b as string));
  });

  it('tables-zones: an old and a new name with a number each keep their own', () => {
    expect(zoneOf('Asia/Calcutta')?.id).toBe('476');
    expect(zoneOf('Asia/Kolkata')?.id).toBe('71');
    expect(zoneOf('Asia/Katmandu')?.id).toBe('477');
    expect(zoneOf('Asia/Kathmandu')?.id).toBe('145');
    expect(zoneOf('America/Buenos_Aires')?.id).toBe('479');
    expect(zoneOf('America/Argentina/Buenos_Aires')?.id).toBe('10');
    expect(zoneOf('America/Godthab')?.id).toBe('226');
    expect(zoneOf('America/Nuuk')?.id).toBe('478');
    expect(zoneOf('America/Indianapolis')?.id).toBe('241');
    expect(zoneOf('America/Indiana/Indianapolis')?.id).toBe('233');
  });

  it.each([
    'America/Ciudad_Juarez',
    'America/Coyhaique',
    'UTC',
    'Etc/GMT+5',
    'EST5EDT',
    'TZ_UNKNOWN',
    'Mars/Olympus',
    'constructor',
    '',
  ])('tables-zones: "%s" gives null', (name) => {
    expect(zoneOf(name)).toBeNull();
  });
});

describe('currencyUnit', () => {
  it('tables-currencies: the eleven currencies of the spec are whole, and no other', () => {
    const whole = 'CLP COP CRC HUF IDR ISK JPY KRW PYG TWD VND'.split(' ');
    for (const code of whole) expect(currencyUnit(code)).toBe('whole');
    expect(currencies.whole).toEqual(whole);
  });

  it.each(['USD', 'EUR', 'GBP', 'JOD'])('tables-currencies: %s is hundredths', (code) => {
    expect(currencyUnit(code)).toBe('hundredths');
  });

  it('tables-currencies: 65 codes, none in both lists', () => {
    const codes = [...currencies.whole, ...currencies.hundredths];
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toHaveLength(65);
  });

  it.each(['FBZ', 'KWD', 'XXX', 'usd', 'constructor', ''])(
    'tables-currencies: "%s" gives null',
    (code) => {
      expect(currencyUnit(code)).toBeNull();
    },
  );
});

describe('digitsOf', () => {
  it('tables-digits: every code of packages/money and no other, with its digits', () => {
    expect(Object.keys(currencies.digits)).toEqual(CURRENCY_CODES);
    for (const code of CURRENCY_CODES) expect(digitsOf(code), code).toBe(currencyDigits(code));
    expect(Object.keys(DIGITS_NOT_TWO).filter((code) => digitsOf(code) === null)).toEqual(['SLL']);
  });

  it('tables-digits: a currency we do not know gives null, also one that Meta lists', () => {
    expect(digitsOf('USD')).toBe(2);
    expect(digitsOf('TWD')).toBe(2);
    expect(digitsOf('JPY')).toBe(0);
    expect(digitsOf('JOD')).toBe(3);
    for (const code of ['BGN', 'HRK', 'LTL', 'LVL', 'SKK', 'VEF']) {
      expect(currencyUnit(code), code).toBe('hundredths');
      expect(digitsOf(code), code).toBeNull();
    }
    for (const code of ['SLL', 'FBZ', 'XXX', 'usd', 'constructor', '']) {
      expect(digitsOf(code), code).toBeNull();
    }
  });
});

describe('localesOf', () => {
  it.each([
    ['en-US', [6]],
    ['en-GB', [24]],
    ['en', [6, 24]],
    ['en-AU', [6, 24]],
    ['EN-us', [6]],
    ['de', [5]],
    ['de-AT', [5]],
    ['fr', [9, 44]],
    ['fr-CA', [9, 44]],
  ])('tables-locales: %s is %j', (tag, numbers) => {
    expect(localesOf(tag)).toEqual(numbers);
  });

  it('tables-locales: Spanish and every other language give null', () => {
    expect(Object.keys(locales.entries).sort()).toEqual(['de', 'en', 'en-gb', 'en-us', 'fr']);
    for (const tag of ['es', 'es-MX', 'it', 'pt-BR', 'sv', 'nl', 'den', 'constructor', '']) {
      expect(localesOf(tag)).toBeNull();
    }
  });

  it('tables-locales: a caller cannot change the table', () => {
    localesOf('en')?.push(51);
    expect(localesOf('en')).toEqual([6, 24]);
  });
});
