// The number a business has in a register: its form, its check digit and that it is no person's.
// VAT numbers of the EU and the United Kingdom are proved by `jsvat`; register numbers of Sweden,
// Denmark, Finland, Belgium and Norway are the digits of the VAT number and are proved the same way.
// The United States (EIN) has no check digit, so a caller takes it only next to its label; Canada's
// business number has the Luhn digit. No other register number can be proved, so none is given.
// Bounds: a text longer than 60 characters is nothing; every pattern is anchored and bounded.
import {
  austria,
  belgium,
  bulgaria,
  type Country,
  checkVAT,
  croatia,
  cyprus,
  czechRepublic,
  denmark,
  estonia,
  finland,
  france,
  germany,
  greece,
  hungary,
  ireland,
  italy,
  latvia,
  lithuania,
  luxembourg,
  malta,
  netherlands,
  norway,
  poland,
  portugal,
  romania,
  slovakiaRepublic,
  slovenia,
  spain,
  sweden,
  unitedKingdom,
} from 'jsvat';

import { personalNumber, personalVatNumber } from './personal-number.ts';

const MAX_CHARS = 60;

/** The prefix a VAT number starts with, and the one country that proves it. */
const VAT_COUNTRIES: Readonly<Record<string, Country>> = {
  AT: austria,
  BE: belgium,
  BG: bulgaria,
  CY: cyprus,
  CZ: czechRepublic,
  DE: germany,
  DK: denmark,
  EE: estonia,
  EL: greece,
  ES: spain,
  FI: finland,
  FR: france,
  GB: unitedKingdom,
  HR: croatia,
  HU: hungary,
  IE: ireland,
  IT: italy,
  LT: lithuania,
  LU: luxembourg,
  LV: latvia,
  MT: malta,
  NL: netherlands,
  PL: poland,
  PT: portugal,
  RO: romania,
  SE: sweden,
  SI: slovenia,
  SK: slovakiaRepublic,
};

type Number_ = { kind: 'register' | 'vat'; value: string };

const proves = (vat: string, country: Country): boolean => checkVAT(vat, [country]).isValid;
const digitsOf = (text: string): string => text.replace(/\D/g, '');

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const n = Number(digits[digits.length - 1 - i]) * (i % 2 === 1 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}

function vatNumber(compact: string): Number_ | null {
  const country = VAT_COUNTRIES[compact.slice(0, 2)];
  if (country === undefined || !proves(compact, country)) return null;
  // A Swedish number whose third digit is 0 or 1 has the form of a person's.
  if (compact.startsWith('SE') && Number(compact[4]) < 2) return null;
  return personalVatNumber(compact) ? null : { kind: 'vat', value: compact };
}

const register = (value: string): Number_ => ({ kind: 'register', value });

function registerNumber(text: string, country: string): Number_ | null {
  const d = digitsOf(text);
  switch (country) {
    case 'SE':
      if (!/^\d{6}[- ]?\d{4}$/.test(text) || Number(d[2]) < 2) return null;
      if (personalNumber(d, 'SE') || !proves(`SE${d}01`, sweden)) return null;
      return register(`${d.slice(0, 6)}-${d.slice(6)}`);
    case 'DK':
      if (!/^(?:\d{8}|\d\d \d\d \d\d \d\d)$/.test(text)) return null;
      return proves(`DK${d}`, denmark) && !personalNumber(d, 'DK') ? register(d) : null;
    case 'FI':
      if (!/^\d{7}-?\d$/.test(text)) return null;
      if (!proves(`FI${d}`, finland) || personalNumber(d, 'FI')) return null;
      return register(`${d.slice(0, 7)}-${d.slice(7)}`);
    case 'BE':
      if (!/^0\d{3}[. ]?\d{3}[. ]?\d{3}$/.test(text) || !proves(`BE${d}`, belgium)) return null;
      return register(`${d.slice(0, 4)}.${d.slice(4, 7)}.${d.slice(7)}`);
    case 'NO':
      // Organisation numbers of Norway start with 8 or 9; "MVA" after one marks the VAT register.
      if (!/^(?:NO ?)?[89]\d{2} ?\d{3} ?\d{3}(?: ?MVA)?$/.test(text)) return null;
      if (!proves(`NO${d}`, norway) || personalNumber(d, 'NO')) return null;
      return register(`${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`);
    case 'US':
      return /^\d{2}-\d{7}$/.test(text) && !text.startsWith('00') ? register(text) : null;
    case 'CA': {
      // Nine digits in three groups is how a person's social insurance number is written.
      const found = /^(\d{9})(?: ?RT ?(\d{4}))?$/.exec(text);
      const [, nine = '', account] = found ?? [];
      if (found === null || nine === '000000000' || !luhn(nine)) return null;
      return account === undefined ? register(nine) : { kind: 'vat', value: `${nine}RT${account}` };
    }
    default:
      return null;
  }
}

/** The number in its compact form when form and check digit are right and it is no person's number, else null. */
export function companyNumber(text: string, country: string): Number_ | null {
  if (text.length > MAX_CHARS) return null;
  const clean = text
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .trim()
    .toUpperCase();
  if (!/^[A-Z0-9 .+*/-]+$/.test(clean)) return null;
  const compact = clean.replace(/[ ./-]/g, '');
  // "NO 923 609 016 MVA" is a Norwegian organisation number, not a VAT number of the EU.
  if (/^NO ?\d/.test(clean)) return registerNumber(clean, 'NO');
  if (/^[A-Z]{2}/.test(compact)) return vatNumber(compact);
  return registerNumber(clean, country.toUpperCase());
}
