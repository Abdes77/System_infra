// The vCard file of a phone or an address book program (docs/design/part-40-vendors/
// apple-icloud-contacts.md 2.4 to 2.6, google-contacts.md 2.8, outlook-contacts.md 2.5): one file of
// cards in the forms of version 2.1 (Outlook), 3.0 (Apple and Google) and 4.0. The cells are what
// the invented person has, not what a reader makes of the text. Which forms come from memory
// stands in the README of `templates/crm/intake`.

import type { IntakeValue } from '../../../../../packages/intake/src/index.ts';
import { cp1252, utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { VendorExport } from '../types.ts';
import { columnsOf, draft, joinedAddress, recordTable, unreadable } from './frame.ts';
import { another, contact, EXCHANGE, note, ONE_WORD, website } from './google-contacts.ts';
import { longNote, nth, phoneText, SHORT_NOTES } from './people.ts';

type Version = '2.1' | '3.0 Apple' | '3.0 Google' | '4.0';

interface Phone {
  /** As written in the file. */
  text: string;
  e164: string | null;
  /** In lower case, as the card says them, without `pref`. */
  types: string[];
}

interface Address {
  street: string;
  second: string | null;
  city: string;
  region: string | null;
  postalCode: string;
  country: string;
}

interface Card {
  version: Version;
  first: string | null;
  last: string | null;
  /** `FN`; `null`: the card has none (2.1 only). */
  full: string | null;
  organisation: string | null;
  /** The second part of `ORG`, of 3.0 only: Apple writes it empty too. */
  department: string | null;
  title: string | null;
  emails: string[];
  phones: Phone[];
  address: Address | null;
  url: string | null;
  /** As written. Without a year it is `--MMDD`, and with Apple a day of the year 1604. */
  birthday: string | null;
  note: string | null;
  uid: string | null;
}

const VERSIONS: Version[] = ['3.0 Apple', '2.1', '3.0 Google', '4.0'];
const TYPES = [['cell', 'voice'], ['work'], ['home']];

/** Apple's sign of a birthday without a year. */
const NO_YEAR = '1604';

/** A number as typed: without a country only for one of the workspace. 4.0 also has addresses. */
function typed(e164: string, i: number, version: Version): string {
  if (version === '4.0' && i % 5 === 0) return `tel:${e164}`;
  if (!e164.startsWith('+1') || i % 5 === 0) return phoneText(e164, 'international');
  return phoneText(e164, i % 3 ? 'brackets' : 'dashes');
}

function cardOf(i: number): Card {
  const version = nth(VERSIONS, i);
  const known = contact(i);
  const person = known.first !== null || known.last !== null;
  const { employer } = known;
  // Every fifth person has no employer in the card, beside those who have none.
  const organisation = person && i % 5 === 3 ? null : (employer?.name ?? null);
  const numbers = i % 11 === 6 ? [] : [known.mobile, known.phone, another(i, 1)];
  const phones = numbers.slice(0, 1 + (i % 3)).map(
    (e164, k): Phone => ({
      text: typed(e164, i, version),
      e164,
      // Now and then a number without a type, or with a label of the customer's own alone.
      types: (i + k) % 13 === 5 ? [] : nth(TYPES, k),
    }),
  );
  const local = known.email.split('@')[0];
  const emails =
    i % 17 === 8
      ? []
      : [
          i % 9 === 2 ? known.email.replace(/^./, (c) => c.toUpperCase()) : known.email,
          `${local}@example.org`,
          `${local}@example.net`,
        ].slice(0, i % 7 === 1 ? 3 : i % 3 === 1 ? 2 : 1);
  const year = 1960 + (i % 35);
  const month = String(1 + (i % 12)).padStart(2, '0');
  const day = String(1 + (i % 28)).padStart(2, '0');
  // Version 2.1 has no form for a day without a year.
  const withoutYear =
    version === '3.0 Apple'
      ? `${NO_YEAR}-${month}-${day}`
      : version === '2.1'
        ? null
        : `--${month}${day}`;
  const birthday =
    i % 3 === 0
      ? version === '4.0'
        ? `${year}${month}${day}`
        : `${year}-${month}-${day}`
      : i % 5 === 1
        ? withoutYear
        : null;
  const department =
    organisation === null
      ? null
      : version === '3.0 Apple'
        ? i % 3 === 0
          ? 'Service'
          : ''
        : version === '3.0 Google' && i % 3 === 2
          ? 'Purchasing'
          : null;
  const full = [known.first, known.last].filter(Boolean).join(' ') || (employer?.name ?? null);
  return {
    version,
    first: known.first,
    last: known.last,
    // A company card of version 2.1 may have no `FN`.
    full: !person && version === '2.1' ? null : full,
    organisation,
    department,
    title: person && i % 6 !== 4 ? known.title : null,
    emails: i === EXCHANGE ? ['/o=ExampleOrg/ou=First Group/cn=Recipients/cn=hdunmarrow'] : emails,
    phones,
    address:
      employer && i % 4 !== 2
        ? {
            street: employer.street,
            second: employer.suite,
            city: employer.city,
            region: employer.state,
            postalCode: employer.postalCode,
            country: employer.country,
          }
        : null,
    url: website(i),
    birthday,
    note:
      i === 3 ? longNote(i) : i === 9 ? longNote(2) : i % 8 === 5 ? nth(SHORT_NOTES, i) : note(i),
    uid:
      (version === '4.0' && i % 8 === 3) || (version === '3.0 Apple' && i % 12 === 4)
        ? `urn:uuid:northfold-card-${i}`
        : null,
  };
}

/** The cards of a company alone in the shared address book. */
const COMPANIES = [12, 33];
/** An empty `N`, no department, title or birthday: an organisation without a person. */
function companyCard(i: number): Card {
  const known = cardOf(i);
  const department = known.department === null ? null : '';
  return { ...known, first: null, last: null, department, title: null, birthday: null };
}

export const vcardCards = (): Card[] =>
  [...Array(46).keys()].map((i) => (COMPANIES.includes(i) ? companyCard(i) : cardOf(i)));

// ---------- the text of a card ----------

/** A value of a property: the signs that divide are written with a backslash. */
const escaped = (value: string): string =>
  value.replaceAll('\\', '\\\\').replace(/[;,]/g, '\\$&').replaceAll('\n', '\\n');

/** The same for 2.1, whose line breaks are bytes of quoted-printable. */
const escaped21 = (value: string): string =>
  value.replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll('\n', '\r\n');

/** Lines of at most 75 characters, the further ones begun with a space (3.0 and 4.0). */
function folded(line: string): string {
  const parts = [line.slice(0, 75)];
  for (let at = 75; at < line.length; at += 74) parts.push(` ${line.slice(at, at + 74)}`);
  return parts.join('\r\n');
}

/** Quoted-printable of the Windows-1252 bytes, broken by a `=` before column 76. */
function quoted(head: string, value: string): string {
  let out = head;
  let column = head.length;
  const bytes = cp1252(value);
  bytes.forEach((byte, i) => {
    const last = i === bytes.length - 1;
    const plain = byte >= 32 && byte < 127 && byte !== 61 && !(byte === 32 && last);
    const piece = plain
      ? String.fromCharCode(byte)
      : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    if (column + piece.length > 72) {
      out += '=\r\n';
      column = 0;
    }
    out += piece;
    column += piece.length;
  });
  return out;
}

const needsQuoting = (value: string) => /[^ -~]|=/.test(value);

/** One property; `value` is escaped already, in the form of the version. */
function property(version: Version, name: string, value: string): string {
  if (version !== '2.1') return folded(`${name}:${value}`);
  return needsQuoting(value)
    ? quoted(`${name};CHARSET=windows-1252;ENCODING=QUOTED-PRINTABLE:`, value)
    : `${name}:${value}`;
}

function telephone(version: Version, { text, types }: Phone, k: number): string[] {
  const uri = text.startsWith('tel:') ? ';VALUE=uri' : '';
  if (version === '2.1') return [`TEL${types.map((t) => `;${t.toUpperCase()}`).join('')}:${text}`];
  if (version === '4.0')
    return [`TEL${uri}${types.length ? `;TYPE="${types.join(',')}"` : ''}:${text}`];
  const said = types.map((t) => `;type=${t.toUpperCase()}`).join('');
  const pref = k === 0 ? ';type=pref' : '';
  if (version === '3.0 Apple' && k === 2)
    return [`item1.TEL${said}:${text}`, 'item1.X-ABLabel:Summer house'];
  return [`TEL${said}${pref}:${text}`];
}

function written(card: Card): string {
  const { version } = card;
  const value = version === '2.1' ? escaped21 : escaped;
  const line = (name: string, text: string) => property(version, name, text);
  const parts = (list: (string | null)[]) => list.map((part) => value(part ?? '')).join(';');
  const rows = ['BEGIN:VCARD', `VERSION:${version.slice(0, 3)}`];
  if (version === '3.0 Apple') rows.push('PRODID:-//Apple Inc.//iOS 18.1//EN');
  rows.push(line('N', parts([card.last, card.first, null, null, null])));
  if (card.full !== null) rows.push(line('FN', value(card.full)));
  if (card.organisation !== null) {
    const { organisation, department } = card;
    rows.push(
      line('ORG', parts(department === null ? [organisation] : [organisation, department])),
    );
  }
  if (card.title !== null) rows.push(line('TITLE', value(card.title)));
  for (const email of card.emails)
    rows.push(
      line(
        version === '2.1'
          ? 'EMAIL;PREF;INTERNET'
          : version === '4.0'
            ? 'EMAIL'
            : 'EMAIL;type=INTERNET',
        email,
      ),
    );
  card.phones.forEach((phone, k) => {
    rows.push(...telephone(version, phone, k));
  });
  if (card.address) {
    const { second, street, city, region, postalCode, country } = card.address;
    const name = version === '2.1' ? 'ADR;WORK' : 'ADR;TYPE=work';
    rows.push(line(name, parts([null, second, street, city, region, postalCode, country])));
  }
  if (card.url !== null) rows.push(line(version === '2.1' ? 'URL;WORK' : 'URL', card.url));
  if (card.birthday !== null) {
    const omitted = card.birthday.startsWith(NO_YEAR) ? `;X-APPLE-OMIT-YEAR=${NO_YEAR}` : '';
    rows.push(`BDAY${version === '3.0 Apple' ? `${omitted};value=date` : ''}:${card.birthday}`);
  }
  if (card.note !== null) rows.push(line('NOTE', value(card.note)));
  if (card.uid !== null) rows.push(`UID:${card.uid}`);
  // Lines of the programs that no column holds.
  if (version === '3.0 Apple' && card.first === null && card.last === null)
    rows.push('X-ABShowAs:COMPANY');
  if (version === '3.0 Google') rows.push('CATEGORIES:myContacts');
  if (version === '2.1')
    rows.push('X-MS-OL-DEFAULT-POSTAL-ADDRESS:2', 'X-MS-OL-DESIGN;CHARSET=utf-8:<card/>');
  if (version === '4.0') rows.push('KIND:individual');
  rows.push('END:VCARD');
  return rows.map((row) => `${row}\r\n`).join('');
}

// ---------- the table ----------

/** What the reader's columns hold of a card. */
function rowOf(card: Card) {
  const { version, address, phones, emails } = card;
  // Line breaks of 2.1 stay as the file has them.
  const noted = version === '2.1' ? (card.note?.replaceAll('\n', '\r\n') ?? null) : card.note;
  const street = address ? [address.second, address.street].filter(Boolean).join(', ') : null;
  const names = [card.first, card.last].filter(Boolean).join(' ') || null;
  // A birthday of eight digits is read as a day with dashes.
  const birthday = card.birthday?.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') ?? null;
  // The table has one column for `ORG`: its parts are joined (DECISIONS.md, TIMPRS02a).
  const organisation = [card.organisation, card.department].filter(Boolean).join(', ') || null;
  const types = phones.map(({ types: said }) => said.join(',') || null);
  const cells = {
    full_name: card.full ?? names,
    first_name: card.first,
    last_name: card.last,
    organisation,
    title: card.title,
    email_1: emails[0] ?? null,
    email_2: emails[1] ?? null,
    email_3: emails[2] ?? null,
    phone_1: phones[0]?.text ?? null,
    phone_2: phones[1]?.text ?? null,
    phone_3: phones[2]?.text ?? null,
    phone_1_type: types[0] ?? null,
    phone_2_type: types[1] ?? null,
    phone_3_type: types[2] ?? null,
    street,
    city: address?.city ?? null,
    region: address?.region ?? null,
    postal_code: address?.postalCode ?? null,
    country: address?.country ?? null,
    url: card.url,
    birthday,
    note: noted,
    uid: card.uid,
  };
  const text = (value: string | null): IntakeValue | undefined => value ?? undefined;
  const mail = (value: string | undefined) => value?.toLowerCase();
  const url = card.url === null || card.url.startsWith('http') ? card.url : `https://${card.url}`;
  return draft(null, cells, {
    first_name: text(card.first),
    last_name: text(card.last),
    company_name: text(organisation),
    job_title: text(card.title),
    email: mail(emails[0]),
    email_2: mail(emails[1]),
    email_3: mail(emails[2]),
    phone: phones[0]?.e164 ?? undefined,
    phone_2: phones[1]?.e164 ?? undefined,
    phone_3: phones[2]?.e164 ?? undefined,
    phone_labels: types.filter(Boolean).join(', ') || undefined,
    address: address
      ? joinedAddress(street, address.city, address.region, address.postalCode, address.country)
      : undefined,
    website: url ?? undefined,
    notes: text(noted),
  });
}

export function vcard(): VendorExport {
  const cards = vcardCards();
  // A number nobody can read, written where one was asked for.
  const asked = cards.findIndex(({ phones }, i) => i > 20 && phones.length > 0);
  const phone = cards[asked]?.phones[0];
  if (!phone) throw new Error('no card with a telephone number');
  const broken = 'ask at the front desk';
  cards[asked] = {
    ...nth(cards, asked),
    phones: [{ ...phone, text: broken, e164: null }, ...nth(cards, asked).phones.slice(1)],
  };
  const drafts = cards.map(rowOf);
  unreadable(drafts, asked, 'phone_1', broken, 'invalid_phone', 'phone');
  unreadable(
    drafts,
    EXCHANGE,
    'email_1',
    nth(cards, EXCHANGE).emails[0] ?? '',
    'invalid_email',
    'email',
  );
  if (nth(cards, ONE_WORD).last !== null) throw new Error('the card with one name has a last name');

  const columns = columnsOf({
    full_name: null,
    first_name: ['first_name'],
    last_name: ['last_name'],
    organisation: ['company_name'],
    title: ['job_title'],
    email_1: ['email'],
    email_2: ['email_2'],
    email_3: ['email_3'],
    phone_1: ['phone'],
    phone_2: ['phone_2'],
    phone_3: ['phone_3'],
    phone_1_type: ['phone_labels'],
    phone_2_type: ['phone_labels'],
    phone_3_type: ['phone_labels'],
    street: ['address'],
    city: ['address'],
    region: ['address'],
    postal_code: ['address'],
    country: ['address'],
    url: ['website'],
    birthday: null,
    note: ['notes'],
    uid: null,
  });
  const file = 'contacts.vcf';
  return {
    id: 'vcard',
    profile: 'vcard',
    language: 'en',
    files: [{ name: file, content: utf8(cards.map(written).join('')) }],
    tables: [
      recordTable({ file, name: 'cards', profileTable: 'cards', type: 'contact' }, columns, drafts),
    ],
  };
}
