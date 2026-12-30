// Every number is made here, with a right check digit, and looked up nowhere.
import { describe, expect, it } from 'vitest';

import { companyNumber } from '../../src/profile/numbers.ts';

const register = (value: string) => ({ kind: 'register' as const, value });
const vat = (value: string) => ({ kind: 'vat' as const, value });

const CASES: readonly (readonly [string, string, string, ReturnType<typeof companyNumber>])[] = [
  ['a Swedish organisation number', '556123-4567', 'SE', register('556123-4567')],
  ['one written without its hyphen', '5598765435', 'SE', register('559876-5435')],
  ['a Swedish VAT number with blanks', 'SE 556123 4567 01', 'SE', vat('SE556123456701')],
  ['a Danish CVR number', '31 41 59 26', 'DK', register('31415926')],
  ['a Danish VAT number on a Swedish page', 'DK31415926', 'SE', vat('DK31415926')],
  ['a Finnish Y-tunnus', '2345678-0', 'FI', register('2345678-0')],
  ['a Belgian enterprise number', '0412 345 614', 'BE', register('0412.345.614')],
  ['a Norwegian number with MVA', '912 345 688 MVA', 'NO', register('912 345 688')],
  ['the same behind NO', 'NO912345688MVA', 'SE', register('912 345 688')],
  ['a German VAT number', 'DE 123456788', 'DE', vat('DE123456788')],
  ['a British VAT number', 'GB 123 4567 27', 'GB', vat('GB123456727')],
  ['an EIN', '12-3456789', 'US', register('12-3456789')],
  ['a Canadian business number', '123456782', 'CA', register('123456782')],
  ['one with its GST account', '123456782 RT0001', 'CA', vat('123456782RT0001')],
  ['a wrong check digit', '556123-4568', 'SE', null],
  ['a VAT number with a wrong check digit', 'SE556123456801', 'SE', null],
  ['a Swedish personal number as register number', '800101-2387', 'SE', null],
  ['a personal number inside a VAT number', 'SE811218987601', 'SE', null],
  ['a third digit under 2', '801010-1015', 'SE', null],
  ['a German register number, which nothing proves', 'HRB 12345', 'DE', null],
  ['a British register number', '12345678', 'GB', null],
  ['a VAT number without its prefix', '123456727', 'GB', null],
  ['an EIN without its hyphen', '123456789', 'US', null],
  ['a social security number', '123-45-6789', 'US', null],
  ['a number written as a social insurance number', '123 456 782', 'CA', null],
  ['a Norwegian number that starts wrong', '112 345 678', 'NO', null],
  ['words', 'call us today', 'SE', null],
  ['a text that is too long', `556123-4567${' '.repeat(60)}`, 'SE', null],
  ['a number of no country', '556123-4567', '', null],
  ['a phone number', '+46 8 465 004 12', 'SE', null],
];

describe('companyNumber', () => {
  it.each(CASES)('%s', (_name, text, country, expected) => {
    expect(companyNumber(text, country)).toEqual(expected);
  });
});
