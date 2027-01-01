// Google Contacts as CSV (docs/design/part-40-vendors/google-contacts.md 2.3 to 2.6): the newer
// header set, the older one, and Google's Outlook form, which the Outlook profile reads. The
// address book is one invented set of contacts; the makers of Outlook use it too. Which names and
// words come from memory stands in the README of `templates/crm/intake`.

import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { ExportColumn, VendorExport } from '../types.ts';
import { csv, type Draft, newOption, recordTable } from './frame.ts';
import {
  longNote,
  nth,
  ORGANISATIONS,
  type Organisation,
  PEOPLE,
  PROSPECTS,
  phoneText,
  SHORT_NOTES,
} from './people.ts';
import { assemble, type Changes, type ColumnSpec, type Part } from './salesforce.ts';

// ---------- the contacts ----------

export const CONTACTS = PEOPLE.length;
/** A contact known by one word, two that are a company only, and a colleague inside Exchange. */
export const ONE_WORD = 7;
const COMPANY_ONLY = [12, 33];
export const EXCHANGE = 18;
export const EXCHANGE_ADDRESS =
  '/o=ExampleOrg/ou=Exchange Administrative Group (FYDIBOHF23SPDLT)/cn=Recipients/cn=hdunmarrow';

export interface Contact {
  first: string | null;
  middle: string | null;
  last: string | null;
  title: string;
  employer: Organisation | null;
  email: string;
  phone: string;
  mobile: string;
}

export function contact(i: number): Contact {
  const person = nth(PEOPLE, i);
  const companyOnly = COMPANY_ONLY.includes(i);
  const at = companyOnly ? i % ORGANISATIONS.length : person.organisation;
  const employer = at === null ? null : nth(ORGANISATIONS, at);
  const named = !companyOnly && i !== ONE_WORD;
  return {
    first: companyOnly ? null : i === ONE_WORD ? 'Beppe' : person.first,
    middle: named && i % 9 === 4 ? nth(['Maria', 'Johan', 'Elin'], i) : null,
    last: named ? person.last : null,
    title: person.title,
    employer,
    email: companyOnly && employer ? `info@${employer.domain}` : person.email,
    phone: person.phone,
    mobile: person.mobile,
  };
}

/** A further telephone number of the row, one of another invented person. */
export const another = (i: number, k: number): string => {
  const other = nth(PROSPECTS, i * 3 + k);
  return k % 2 ? other.mobile : other.phone;
};

// ---------- cells ----------

export const text = (value: string | null | undefined): Part => ({
  cell: value ?? null,
  value: value ?? '',
});
export const choice = (word: string | null): Part => ({
  cell: word,
  value: newOption(word ?? ''),
});
export const flag = (yes: boolean, words: [string, string]): Part => ({
  cell: words[yes ? 0 : 1],
  value: yes,
});

/** A telephone number as typed; without a country only where the workspace is of that country. */
export function phone(e164: string | null, i: number, language: 'en' | 'sv'): Part {
  if (e164 === null) return { cell: null };
  const national = e164.startsWith('+1') ? language === 'en' : language === 'sv';
  const style = !national || i % 5 === 0 ? 'international' : i % 3 ? 'brackets' : 'dashes';
  return { cell: phoneText(e164, style), value: e164 };
}
/** A column of the further numbers, whose text is the cells joined: the number as written. */
export function phoneAsText(e164: string | null, i: number, language: 'en' | 'sv'): Part {
  return text(phone(e164, i, language).cell);
}

export function email(address: string | null): Part {
  if (address === null) return { cell: null };
  return { cell: address, value: address.toLowerCase() };
}
/** A second address of the person, at another domain. */
export const otherEmail = (i: number, domain: string): string =>
  `${contact(i).email.split('@')[0]}@${domain}`;

export function url(written: string | null): Part {
  if (written === null) return { cell: null };
  return { cell: written, value: written.startsWith('http') ? written : `https://${written}` };
}
export const website = (i: number): string | null => {
  const employer = contact(i).employer;
  if (!employer || i % 3 === 2) return null;
  return i % 2 ? `https://www.${employer.domain}` : `www.${employer.domain}`;
};

/** A long note now and then, else a short one or none. */
export const note = (i: number): string | null =>
  i % 17 === 3 ? longNote(i) : i % 4 === 2 ? nth(SHORT_NOTES, i) : null;

const TAG_OPTIONS: Record<string, string> = {
  Customer: 'customer',
  Partner: 'partner',
  VIP: 'vip',
  Newsletter: 'newsletter',
  Cold: 'cold',
};
/** Names of a list in one cell, divided by `;`: the tags of the template, or new ones. */
export function categories(names: string[]): Part {
  if (names.length === 0) return { cell: null };
  const options = [...new Set(names)].map((name) => {
    const known = TAG_OPTIONS[name];
    return known === undefined ? { newOption: name } : { optionId: known };
  });
  return { cell: names.join(';'), value: { options } };
}

/** A person's name is joined from its columns with a space, not with a comma. */
export function spaced(drafts: Draft[], columns: ExportColumn[], ...keys: string[]): void {
  for (const key of keys) {
    const headers = columns.flatMap(({ header, to }) =>
      Array.isArray(to) && to.includes(key) ? [header] : [],
    );
    for (const row of drafts) {
      const words = headers.map((header) => row.cells[header]?.trim() ?? '').filter(Boolean);
      if (words.length > 0) row.values[key] = words.join(' ');
    }
  }
}

/** An address book as one table in one CSV file. */
export function addressBook(
  about: {
    id: string;
    profile: string;
    language: 'en' | 'sv';
    file: string;
    profileTable: string;
    encode?: (content: string) => Uint8Array;
    /** The headers in the order `more_phones` is joined in, where the file has another order. */
    phoneOrder?: string[];
  },
  specs: ColumnSpec[],
  changes: Changes,
): VendorExport {
  const { id, profile, language, file, profileTable, encode = utf8, phoneOrder } = about;
  const { columns, drafts } = assemble(CONTACTS, specs, changes);
  spaced(drafts, columns, 'first_name', 'phonetic_name');
  if (phoneOrder) {
    const headers = phoneOrder.filter((header) =>
      columns.some((column) => column.header === header && column.to?.includes('more_phones')),
    );
    for (const row of drafts) {
      const numbers = headers.map((header) => row.cells[header]?.trim() ?? '').filter(Boolean);
      if (numbers.length > 0) row.values.more_phones = numbers.join(', ');
    }
  }
  const name = file.replace(/\.csv$/, '');
  const table = recordTable({ file, name, profileTable, type: 'contact' }, columns, drafts);
  return {
    id,
    profile,
    language,
    files: [{ name: file, content: encode(csv(table)) }],
    tables: [table],
  };
}

// ---------- the two header sets of Google ----------

const LABELS = ['Work', 'Mobile', 'Main', 'Home', 'Other'];
const groupCell = (i: number): string => {
  const own = i % 4 === 0 ? 'Kunder ::: ' : i % 6 === 1 ? 'Suppliers ::: Christmas cards ::: ' : '';
  return `${own}* myContacts`;
};
/** A label of an e-mail or phone: none where there is no value beside it. */
const labelOf = (has: boolean, word: string): Part =>
  has ? { cell: word, value: word.trim() } : { cell: null };

const has = {
  email2: (i: number) => i % 3 === 0,
  email3: (i: number) => i % 7 === 1,
  email4: (i: number) => i % 11 === 2,
  email5: (i: number) => i % 13 === 4,
  phone2: (i: number) => i % 2 === 0,
  phone3: (i: number) => i % 5 === 3,
  phone4: (i: number) => i % 9 === 5,
  phone5: (i: number) => i % 12 === 6,
  address2: (i: number) => i % 8 === 1,
  website2: (i: number) => i % 10 === 3,
  second: (i: number) => i % 9 === 2,
};

/** E-mails 1 to 5 under the label word of the header set. */
function emailColumns(word: 'Label' | 'Type'): ColumnSpec[] {
  const values: [to: string, has: (i: number) => boolean, address: (i: number) => string][] = [
    ['email', () => true, (i) => contact(i).email],
    ['email_2', has.email2, (i) => otherEmail(i, 'example.net')],
    ['email_3', has.email3, (i) => otherEmail(i, 'example.org')],
    ['more_emails', has.email4, (i) => otherEmail(i, 'post.example')],
    ['more_emails', has.email5, (i) => otherEmail(i, 'old.example')],
  ];
  return values.flatMap(([to, filled, address], n): ColumnSpec[] => {
    const value = (i: number) => (filled(i) ? address(i) : null);
    return [
      [
        `E-mail ${n + 1} - ${word}`,
        ['email_labels'],
        (i) => labelOf(filled(i), n === 0 ? (i % 2 ? '* Work' : '* ') : nth(LABELS, i + n)),
      ],
      [
        `E-mail ${n + 1} - Value`,
        [to],
        (i) => (to === 'more_emails' ? text(value(i)) : email(value(i))),
      ],
    ];
  });
}

function phoneColumns(word: 'Label' | 'Type'): ColumnSpec[] {
  const values: [to: string, has: (i: number) => boolean, number: (i: number) => string][] = [
    ['phone', () => true, (i) => contact(i).mobile],
    ['phone_2', has.phone2, (i) => contact(i).phone],
    ['phone_3', has.phone3, (i) => another(i, 1)],
    ['more_phones', has.phone4, (i) => another(i, 2)],
    ['more_phones', has.phone5, (i) => another(i, 3)],
  ];
  return values.flatMap(([to, filled, number], n): ColumnSpec[] => {
    const value = (i: number) => (filled(i) ? number(i) : null);
    return [
      [`Phone ${n + 1} - ${word}`, ['phone_labels'], (i) => labelOf(filled(i), nth(LABELS, i + n))],
      [
        `Phone ${n + 1} - Value`,
        [to],
        (i) => (to === 'more_phones' ? phoneAsText : phone)(value(i), i + n, 'en'),
      ],
    ];
  });
}

/** The parts of an address as both sets of headers name them. */
function addressParts(i: number, second: boolean) {
  const at = second ? (has.address2(i) ? nth(ORGANISATIONS, i + 9) : null) : contact(i).employer;
  const poBox = at && i % 10 === 4 ? `Box ${100 + i}` : null;
  const lines = at && [
    at.street,
    at.suite,
    poBox,
    [at.city, at.state, at.postalCode].filter(Boolean).join(', '),
    at.country,
  ];
  return {
    Formatted: lines ? lines.filter(Boolean).join('\n') : null,
    Street: at?.street ?? null,
    City: at?.city ?? null,
    'PO Box': poBox,
    Region: at?.state ?? null,
    'Postal Code': at?.postalCode ?? null,
    Country: at?.country ?? null,
    'Extended Address': at?.suite ?? null,
  };
}

/** Addresses 1 and 2: the whole one fills the field, its parts are the second choice. */
function addressColumns(word: 'Label' | 'Type'): ColumnSpec[] {
  return [false, true].flatMap((second): ColumnSpec[] => {
    const n = second ? 2 : 1;
    const to = second ? 'other_address' : 'address';
    const parts = Object.keys(addressParts(0, second)) as (keyof ReturnType<typeof addressParts>)[];
    return [
      [
        `Address ${n} - ${word}`,
        ['address_labels'],
        (i) => labelOf(addressParts(i, second).Formatted !== null, second ? 'Home' : 'Work'),
      ],
      ...parts.map((part): ColumnSpec => {
        const cell = (i: number) => addressParts(i, second)[part];
        return [
          `Address ${n} - ${part}`,
          part === 'Formatted' ? [to] : null,
          (i) => (part === 'Formatted' ? text(cell(i)) : cell(i)),
        ];
      }),
    ];
  });
}

/** Relations, websites, events and custom fields, the first and the second of each. */
function groupColumns(word: 'Label' | 'Type'): ColumnSpec[] {
  return [1, 2].flatMap((n): ColumnSpec[] => {
    const filled = n === 1 ? (i: number) => i % 3 !== 2 : has.second;
    const only = (i: number, value: string) => (filled(i) ? value : null);
    const site = (i: number) =>
      n === 1 ? website(i) : has.website2(i) ? `blog-${i}.example.org` : null;
    return [
      [`Relation ${n} - ${word}`, null, (i) => only(i, n === 1 ? 'Spouse' : 'Child')],
      [`Relation ${n} - Value`, null, (i) => only(i, nth(PROSPECTS, i + n).first)],
      [`Website ${n} - ${word}`, ['website_labels'], (i) => labelOf(site(i) !== null, 'Work')],
      [`Website ${n} - Value`, [n === 1 ? 'website' : 'website_2'], (i) => url(site(i))],
      [`Event ${n} - ${word}`, null, (i) => only(i, n === 1 ? 'Anniversary' : 'Met')],
      [`Event ${n} - Value`, null, (i) => only(i, `20${10 + n}-06-${10 + (i % 18)}`)],
      [
        `Custom Field ${n} - ${word}`,
        ['custom_fields'],
        (i) => text(only(i, n === 1 ? 'Key number' : 'Invoice reference')),
      ],
      [`Custom Field ${n} - Value`, ['custom_fields'], (i) => text(only(i, `N-${n * 100 + i}`))],
    ];
  });
}

const birthday = (i: number) => (i % 6 === 0 ? `19${60 + (i % 30)}-04-${10 + (i % 18)}` : null);
const photo = (i: number) => (i % 5 === 0 ? `https://photos.example.com/p/${i}` : null);
const suffix = (i: number) => (i % 14 === 6 ? 'Jr.' : null);
const prefix = (i: number) => (i % 8 === 2 ? 'Dr.' : null);
const nickname = (i: number) => (i % 10 === 1 ? (contact(i).first?.slice(0, 3) ?? null) : null);
const phonetic = (i: number, word: string | null) => text(i % 15 === 2 || i === 13 ? word : null);
const company = (i: number) => contact(i).employer?.name ?? null;
const jobTitle = (i: number) => (contact(i).employer ? contact(i).title : null);
const department = (i: number) => (i % 4 === 1 ? nth(['Purchasing', 'Site office'], i) : null);
const fullCell = ({ first, middle, last }: Contact) =>
  [first, middle, last].filter(Boolean).join(' ') || null;
const OWN = 'Kundnummer (egen)';
const ownCell = (i: number) => (i % 5 === 3 ? `K-${4000 + i}` : null);

export function googleContactsNew(): VendorExport {
  const specs: ColumnSpec[] = [
    ['First Name', ['first_name'], (i) => text(contact(i).first)],
    ['Middle Name', ['first_name'], (i) => text(contact(i).middle)],
    ['Last Name', ['last_name'], (i) => text(contact(i).last)],
    ['Phonetic First Name', ['phonetic_name'], (i) => phonetic(i, contact(i).first)],
    ['Phonetic Middle Name', ['phonetic_name'], (i) => phonetic(i, contact(i).middle)],
    ['Phonetic Last Name', ['phonetic_name'], (i) => phonetic(i, contact(i).last)],
    ['Name Prefix', ['salutation'], (i) => text(prefix(i))],
    ['Name Suffix', ['name_suffix'], (i) => text(suffix(i))],
    ['Nickname', ['nickname'], (i) => text(nickname(i))],
    ['File As', null, (i) => fullCell(contact(i))],
    ['Organization Name', ['company_name'], (i) => text(company(i))],
    ['Organization Title', ['job_title'], (i) => text(jobTitle(i))],
    ['Organization Department', ['department'], (i) => text(department(i))],
    ['Birthday', null, birthday],
    ['Notes', ['notes'], (i) => text(note(i))],
    ['Photo', null, photo],
    ['Labels', ['labels'], (i) => text(groupCell(i))],
    ...emailColumns('Label'),
    ...phoneColumns('Label'),
    ...addressColumns('Label'),
    ...groupColumns('Label'),
    [OWN, 'own', ownCell],
  ];
  return addressBook(
    {
      id: 'google-contacts-new',
      profile: 'google-contacts',
      language: 'en',
      file: 'contacts.csv',
      profileTable: 'contacts-new',
    },
    specs,
    {
      blanks: { 'Last Name': [27] },
      broken: {
        'E-mail 1 - Value': [EXCHANGE, EXCHANGE_ADDRESS, 'invalid_email'],
        'E-mail 2 - Value': [
          24,
          'first.one@example.com ::: second.one@example.org',
          'invalid_email',
        ],
        'Phone 1 - Value': [9, 'ask at the desk', 'invalid_phone'],
        'Phone 2 - Value': [26, '+1 212 555 0101 ::: +1 212 555 0102', 'invalid_phone'],
        'Website 1 - Value': [10, 'see the note', 'invalid_url'],
      },
    },
  );
}

export function googleContactsOld(): VendorExport {
  const specs: ColumnSpec[] = [
    ['Name', null, (i) => fullCell(contact(i))],
    ['Given Name', ['first_name'], (i) => text(contact(i).first)],
    ['Additional Name', ['first_name'], (i) => text(contact(i).middle)],
    ['Family Name', ['last_name'], (i) => text(contact(i).last)],
    ['Yomi Name', null, (i) => (i % 15 === 2 ? fullCell(contact(i)) : null)],
    ['Given Name Yomi', ['phonetic_name'], (i) => phonetic(i, contact(i).first)],
    ['Additional Name Yomi', ['phonetic_name'], (i) => phonetic(i, contact(i).middle)],
    ['Family Name Yomi', ['phonetic_name'], (i) => phonetic(i, contact(i).last)],
    ['Name Prefix', ['salutation'], (i) => text(prefix(i))],
    ['Name Suffix', ['name_suffix'], (i) => text(suffix(i))],
    ['Initials', null, (i) => (i % 6 === 1 ? 'A.B.' : null)],
    ['Nickname', ['nickname'], (i) => text(nickname(i))],
    ['Short Name', null, (i) => nickname(i)],
    ['Maiden Name', null, (i) => (i % 11 === 2 ? nth(PROSPECTS, i).last : null)],
    ['Birthday', null, birthday],
    ['Gender', null, (i) => (i % 7 === 0 ? 'Female' : null)],
    ['Location', ['location'], (i) => text(i % 6 === 2 ? 'North yard' : null)],
    ['Billing Information', ['billing_information'], (i) => text(i % 8 === 3 ? 'Net 30' : null)],
    ['Directory Server', null, (i) => (i % 9 === 1 ? 'ldap.example.com' : null)],
    ['Mileage', ['mileage'], (i) => text(i === 5 ? '120 km' : null)],
    ['Occupation', ['profession'], (i) => text(i % 7 === 2 ? 'Carpenter' : null)],
    ['Hobby', null, (i) => (i % 13 === 1 ? 'Sailing' : null)],
    [
      'Sensitivity',
      ['sensitivity'],
      (i) => choice(i % 5 === 0 ? nth(['Personal', 'Confidential'], i) : null),
    ],
    ['Priority', ['priority'], (i) => choice(i % 4 === 3 ? nth(['High', 'Low'], i) : null)],
    ['Subject', ['subject'], (i) => text(i % 9 === 0 ? 'Autumn visit' : null)],
    ['Notes', ['notes'], (i) => text(note(i))],
    ['Language', ['language'], (i) => text(i % 6 === 4 ? 'sv' : null)],
    ['Photo', null, photo],
    ['Group Membership', ['labels'], (i) => text(groupCell(i))],
    ...emailColumns('Type'),
    ['IM 1 - Type', ['chat'], (i) => text(i % 9 === 6 ? 'Work' : null)],
    ['IM 1 - Service', ['chat'], (i) => text(i % 9 === 6 ? 'Skype' : null)],
    ['IM 1 - Value', ['chat'], (i) => text(i % 9 === 6 ? `chat.${i}` : null)],
    ...phoneColumns('Type'),
    ...addressColumns('Type'),
    ['Organization 1 - Type', null, (i) => (company(i) ? 'Work' : null)],
    ['Organization 1 - Name', ['company_name'], (i) => text(company(i))],
    ['Organization 1 - Yomi Name', null, (i) => (i % 15 === 2 ? company(i) : null)],
    ['Organization 1 - Title', ['job_title'], (i) => text(jobTitle(i))],
    ['Organization 1 - Department', ['department'], (i) => text(department(i))],
    ['Organization 1 - Symbol', ['ticker_symbol'], (i) => text(i === 4 ? 'BRDX' : null)],
    [
      'Organization 1 - Location',
      ['office_location'],
      (i) => text(i % 6 === 5 ? 'Second floor' : null),
    ],
    [
      'Organization 1 - Job Description',
      ['job_description'],
      (i) => text(i % 10 === 7 ? 'Orders the materials and signs for them.' : null),
    ],
    ...groupColumns('Type'),
    [OWN, 'own', ownCell],
  ];
  return addressBook(
    {
      id: 'google-contacts-old',
      profile: 'google-contacts',
      language: 'en',
      file: 'google.csv',
      profileTable: 'contacts-old',
    },
    specs,
    {
      blanks: { 'Family Name': [27] },
      broken: {
        'E-mail 1 - Value': [EXCHANGE, EXCHANGE_ADDRESS, 'invalid_email'],
        'E-mail 2 - Value': [
          24,
          'first.one@example.com ::: second.one@example.org',
          'invalid_email',
        ],
        'Phone 1 - Value': [9, 'ask at the desk', 'invalid_phone'],
        'Phone 2 - Value': [26, '+1 212 555 0101 ::: +1 212 555 0102', 'invalid_phone'],
        'Website 1 - Value': [10, 'see the note', 'invalid_url'],
      },
    },
  );
}
