// Peppol participant ids (design part 15, 4.2): read an id, derive the usual one of a company.
// Check digits follow PEPPOL-COMMON-R040 (GLN), R041 (Norway), R042 (Denmark), R043 (Belgium)
// and R049 (Sweden).

import { luhnOk } from './luhn.ts';

export interface ParticipantId {
  scheme: string;
  id: string;
}

/** Four-digit codes of the Peppol EAS code list (written from the list; see DECISIONS). */
export const EAS_CODES: readonly string[] = Object.freeze([
  '0002',
  '0007',
  '0009',
  '0060',
  '0088',
  '0096',
  '0097',
  '0106',
  '0130',
  '0135',
  '0142',
  '0151',
  '0158',
  '0183',
  '0184',
  '0188',
  '0190',
  '0191',
  '0192',
  '0195',
  '0196',
  '0198',
  '0199',
  '0200',
  '0201',
  '0204',
  '0208',
  '0209',
  '0210',
  '0211',
  '0216',
  '0218',
  '0221',
  '0225',
  '0230',
  '0235',
  '0240',
  '0242',
  '0244',
  '0245',
  '0246',
  '0248',
  '9910',
  '9913',
  '9914',
  '9915',
  '9918',
  '9919',
  '9920',
  '9922',
  '9923',
  '9924',
  '9925',
  '9926',
  '9927',
  '9928',
  '9929',
  '9930',
  '9931',
  '9932',
  '9933',
  '9934',
  '9935',
  '9936',
  '9937',
  '9938',
  '9939',
  '9940',
  '9941',
  '9942',
  '9943',
  '9944',
  '9945',
  '9946',
  '9947',
  '9948',
  '9949',
  '9950',
  '9951',
  '9952',
  '9953',
  '9955',
  '9957',
  '9959',
]);

const PREFIX = 'iso6523-actorid-upis::';

function gs1Ok(id: string): boolean {
  if (!/^[0-9]{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (id.charCodeAt(i) - 48) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === id.charCodeAt(12) - 48;
}

function norwayOk(id: string): boolean {
  if (!/^[0-9]{9}$/.test(id)) return false;
  const weights = [3, 2, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += (id.charCodeAt(i) - 48) * (weights[i] as number);
  let check = 11 - (sum % 11);
  if (check === 11) check = 0;
  return check !== 10 && check === id.charCodeAt(8) - 48;
}

function belgiumOk(id: string): boolean {
  if (!/^[0-9]{10}$/.test(id)) return false;
  return 97 - (Number(id.slice(0, 8)) % 97) === Number(id.slice(8));
}

function swedenOk(id: string): boolean {
  return /^[0-9]{10}$/.test(id) && luhnOk(id);
}

function idOk(scheme: string, id: string): boolean {
  switch (scheme) {
    case '0007':
      return swedenOk(id);
    case '0088':
      return gs1Ok(id);
    case '0192':
      return norwayOk(id);
    case '0184':
      return /^(DK)?[0-9]{8}$/.test(id);
    case '0208':
      return belgiumOk(id);
    case '9955':
      return /^SE[0-9]{10}01$/.test(id) && swedenOk(id.slice(2, 12));
    default:
      return true;
  }
}

/** Reads `[iso6523-actorid-upis::]scheme:id`; null when anything is wrong. */
export function parseParticipantId(text: string): ParticipantId | null {
  if (typeof text !== 'string') return null;
  let t = text.trim();
  if (t.slice(0, PREFIX.length).toLowerCase() === PREFIX) t = t.slice(PREFIX.length);
  const colon = t.indexOf(':');
  if (colon < 0) return null;
  const scheme = t.slice(0, colon);
  const id = t.slice(colon + 1);
  if (!/^[0-9]{4}$/.test(scheme) || !EAS_CODES.includes(scheme)) return null;
  if (id.length < 1 || id.length > 50) return null;
  if (/[\s\p{Cc}]/u.test(id)) return null;
  if (!idOk(scheme, id)) return null;
  return { scheme, id };
}

function fromRegistration(country: string, raw: string): ParticipantId | null {
  const n = raw.replace(/\s/g, '').replace(/\./g, '').replace('-', '');
  switch (country) {
    case 'SE':
      return swedenOk(n) ? { scheme: '0007', id: n } : null;
    case 'NO':
      return norwayOk(n) ? { scheme: '0192', id: n } : null;
    case 'DK':
      return /^[0-9]{8}$/.test(n) ? { scheme: '0184', id: n } : null;
    case 'BE':
      return belgiumOk(n) ? { scheme: '0208', id: n } : null;
    default:
      return null;
  }
}

function fromVat(country: string, raw: string): ParticipantId | null {
  // The number alone, or the country prefix (any case) and the number with its suffix.
  const v = raw.replace(/\s/g, '').toUpperCase();
  const prefixed = v.startsWith(country);
  const rest = prefixed ? v.slice(2) : v;
  let m: RegExpMatchArray | null;
  switch (country) {
    case 'SE':
      m = (prefixed ? /^([0-9]{10})01$/ : /^([0-9]{10})$/).exec(rest);
      return m && swedenOk(m[1] as string) ? { scheme: '0007', id: m[1] as string } : null;
    case 'NO':
      m = (prefixed ? /^([0-9]{9})(MVA)?$/ : /^([0-9]{9})$/).exec(rest);
      return m && norwayOk(m[1] as string) ? { scheme: '0192', id: m[1] as string } : null;
    case 'DK':
      m = /^([0-9]{8})$/.exec(rest);
      return m ? { scheme: '0184', id: m[1] as string } : null;
    case 'BE':
      m = /^([0-9]{10})$/.exec(rest);
      return m && belgiumOk(m[1] as string) ? { scheme: '0208', id: m[1] as string } : null;
    default:
      return null;
  }
}

/** The usual participant id of a company in Sweden, Norway, Denmark or Belgium; else null. */
export function participantOf(
  country: string,
  registrationNumber: string | null,
  vatNumber: string | null,
): ParticipantId | null {
  if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) return null;
  if (!['SE', 'NO', 'DK', 'BE'].includes(country)) return null;
  const reg =
    typeof registrationNumber === 'string' ? fromRegistration(country, registrationNumber) : null;
  if (reg) return reg;
  return typeof vatNumber === 'string' ? fromVat(country, vatNumber) : null;
}
