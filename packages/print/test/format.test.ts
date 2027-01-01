// `@erp/print/format` gives the same text as the screen's formatter (`printValue`, `format`).
import { describe, expect, it } from 'vitest';
import type { PrintContext } from '../../blocks/src/contract.ts';
import {
  formatDate as sDate,
  formatDateTime as sDateTime,
  formatMoney as sMoney,
  formatNumber as sNumber,
} from '../../blocks/src/fields/format.ts';
import { printValue } from '../../blocks/src/fields/printValue.ts';
import { withOtherDigits } from '../../money/test/other-digits.ts';
import { FIELD_TYPE_KEYS } from '../../records/src/model/index.ts';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatValue,
  minorDigits,
} from '../src/format.ts';
import { FIELD_FIXTURES } from './fixtures/fields.ts';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const texts: Record<string, string> = {
  'field.empty': '—',
  'field.yes': 'Yes',
  'field.no': 'No',
  'field.files_one': '{{count}} file',
  'field.files_other': '{{count}} files',
};
const labelOf = (typeId: string, id: string) =>
  typeId === 'type-customer' && id === 'rec-known' ? 'Acme GmbH' : undefined;

describe('formatValue equals printValue', () => {
  it('has a fixture for every field type', () => {
    expect(FIELD_FIXTURES.map((f) => f.key).sort()).toEqual([...FIELD_TYPE_KEYS].sort());
  });

  for (const lang of ['en', 'ar-XB']) {
    for (const fx of FIELD_FIXTURES) {
      it(`${fx.key} in ${lang}`, () => {
        const ctx = {
          lang,
          t: (k: string) => texts[k] ?? k,
          label: labelOf,
        } as unknown as PrintContext;
        for (const v of fx.values) {
          const expected = printValue(fx.field as never, v as never, ctx);
          const got = formatValue(fx.field, v, {
            lang,
            timeZone: zone,
            empty: '—',
            yes: 'Yes',
            no: 'No',
            filesOne: '{{count}} file',
            filesOther: '{{count}} files',
            label: labelOf,
          });
          expect(got).toBe(expected);
        }
      });
    }
  }
});

describe('helpers', () => {
  it('equal the screen functions', () => {
    for (const lang of ['en', 'de', 'ar-XB']) {
      expect(formatNumber(-1234.5, lang)).toBe(sNumber(-1234.5, lang));
      for (const m of [
        { amount: 1234, currency: 'EUR' },
        { amount: 5000, currency: 'JPY' },
        { amount: 12345, currency: 'KWD' },
        { amount: 1234, currency: 'XXBAD' },
      ]) {
        expect(formatMoney(m, lang)).toBe(sMoney(m, lang));
      }
      expect(formatDate('2030-03-09', lang)).toBe(sDate('2030-03-09', lang));
      expect(formatDateTime('2030-01-01T00:00:00.000Z', lang, zone)).toBe(
        sDateTime('2030-01-01T00:00:00.000Z', lang),
      );
    }
    expect([minorDigits('EUR'), minorDigits('JPY'), minorDigits('KWD')]).toEqual([2, 0, 3]);
  });

  it('uses the time zone', () => {
    const iso = '2030-01-01T05:00:00.000Z';
    const nz = formatDateTime(iso, 'en', 'Pacific/Auckland');
    const la = formatDateTime(iso, 'en', 'America/Los_Angeles');
    expect(nz).toContain('Jan 1');
    expect(la).toContain('Dec 31');
  });

  it('names a company as the screen does: a known id, an unknown id and no lookup', () => {
    const opts = { lang: 'en', timeZone: zone, empty: '—', yes: 'Yes', no: 'No' };
    const field = { id: 'f', key: 'company', type: 'legalEntity' };
    const entity = (id: string) => (id === 'e1' ? 'Acme GmbH' : undefined);
    const ctx = (lookup?: typeof entity) =>
      ({
        lang: 'en',
        t: (k: string) => (k === 'money:unknownEntity' ? 'Unknown company' : k),
        ...(lookup ? { entity: lookup } : {}),
      }) as unknown as PrintContext;
    for (const [id, lookup, want] of [
      ['e1', entity, 'Acme GmbH'],
      ['e2', entity, 'Unknown company'],
      ['e1', undefined, 'e1'],
    ] as const) {
      expect(printValue(field as never, id, ctx(lookup))).toBe(want);
      expect(
        formatValue(field, id, {
          ...opts,
          unknownEntity: 'Unknown company',
          ...(lookup ? { entity: lookup } : {}),
        }),
      ).toBe(want);
    }
  });

  it('uses person for a user and falls back without throwing', () => {
    const opts = { lang: 'en', timeZone: zone, empty: '—', yes: 'Yes', no: 'No' };
    const person = (id: string) => (id === 'u1' ? 'Ada Lovelace' : undefined);
    expect(formatValue({ type: 'user' }, 'u1', { ...opts, person })).toBe('Ada Lovelace');
    // Somebody without a name is never printed by the id.
    expect(formatValue({ type: 'user' }, 'u2', { ...opts, person })).toBe('—');
    expect(formatValue({ type: 'user' }, 'u2', opts)).toBe('—');
    expect(
      formatValue({ type: 'user' }, 'u2', { ...opts, person, unknownPerson: 'Not available' }),
    ).toBe('Not available');
    // An org unit prints its id: no name lookup, not even through `person` (T12CS03).
    expect(formatValue({ type: 'orgUnit' }, 'u1', { ...opts, person })).toBe('u1');
    expect(formatValue({ type: 'money' }, { amount: 1234, currency: 'nope' }, opts)).toBe(
      '12.34 nope',
    );
    expect(formatValue({ type: 'date' }, 'not-a-date', opts)).toBe('not-a-date');
  });
});

describe('money where the own currency digits of Intl differ (RSD in Chromium 159)', () => {
  it('is read and shown with the digits it was written with, on paper as on the screen', () => {
    for (const [currency, want] of [
      ['RSD', 'RSD 1,234.56'],
      ['KWD', 'KWD 123.456'],
      ['JPY', '¥123,456'],
    ] as const) {
      const m = { amount: 123_456, currency };
      const [paper, screen] = withOtherDigits(() => [formatMoney(m, 'en'), sMoney(m, 'en')]);
      expect(paper?.replace(/\s/g, ' '), currency).toBe(want);
      expect(screen, currency).toBe(paper);
    }
    expect(withOtherDigits(() => ['RSD', 'KWD', 'JPY'].map(minorDigits))).toEqual([2, 3, 0]);
  });
});
