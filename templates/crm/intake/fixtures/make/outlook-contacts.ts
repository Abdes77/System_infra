// The address book of Outlook as CSV (docs/design/part-40-vendors/outlook-contacts.md 2.2 to 2.4):
// the classic form with 92 columns in English and, in Windows-1252, in Swedish; the web form with
// 61, in English and with the few Swedish headers the notes know; and Google's Outlook form (google-contacts.md 2.5), which the same profile reads. Each table
// ends in one column of the customer's own. Which words come from memory stands in the README of
// `templates/crm/intake`.

import { cp1252, utf8Marked } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { ExportColumn, VendorExport } from '../types.ts';
import {
  addressBook,
  another,
  CONTACTS,
  categories,
  choice,
  contact,
  EXCHANGE,
  EXCHANGE_ADDRESS,
  email,
  flag,
  note,
  otherEmail,
  phone,
  phoneAsText,
  text,
  url,
  website,
} from './google-contacts.ts';
import { nth, ORGANISATIONS, PROSPECTS } from './people.ts';
import type { ColumnSpec, Part } from './salesforce.ts';

type Language = 'en' | 'sv';
type To = ExportColumn['to'];

/** A column by its English header: the Swedish one, what it fills and its cell. */
type Column = [sv: string, to: To, cell: (i: number, language: Language) => Part | string | null];

const every = (i: number, n: number, k: number) => i % n === k;
const only = (yes: boolean, value: string | null) => (yes ? value : null);

/** A telephone column that joins into `more_phones`: filled now and then. */
const rare = (sv: string, n: number, k: number): Column => [
  sv,
  ['more_phones'],
  (i, language) => phoneAsText(every(i, n, k) ? another(i, k) : null, i, language),
];
const numberColumn = (
  sv: string,
  to: string,
  has: (i: number) => boolean,
  number: (i: number) => string,
): Column => [sv, [to], (i, language) => phone(has(i) ? number(i) : null, i, language)];

// ---------- the three addresses ----------

/** Where the address of one kind is, and whether the row has only a box number for it. */
function place(kind: 'Business' | 'Home' | 'Other', i: number) {
  const at =
    kind === 'Business'
      ? contact(i).employer
      : kind === 'Home'
        ? every(i, 4, 1)
          ? nth(ORGANISATIONS, i + 3)
          : null
        : every(i, 9, 2)
          ? nth(ORGANISATIONS, i + 5)
          : null;
  // A box stands alone: the order of a box among the other parts is no matter of these files.
  const boxOnly = at !== null && every(i, 16, kind === 'Business' ? 3 : kind === 'Home' ? 5 : 4);
  const entrance = at && !boxOnly && (i % 3 === 0 || i === 11) ? 'Entrance B' : null;
  return { at, boxOnly, box: boxOnly ? `Box ${200 + i}` : null, entrance };
}

function addressColumns(
  kind: 'Business' | 'Home' | 'Other',
  sv: [string, string, string, string, string, string, string],
): Record<string, Column> {
  const to = kind === 'Business' ? 'address' : kind === 'Home' ? 'home_address' : 'other_address';
  const part =
    (value: (at: (typeof ORGANISATIONS)[number], i: number) => string | null) => (i: number) => {
      const { at, boxOnly } = place(kind, i);
      return text(at && !boxOnly ? value(at, i) : null);
    };
  const [street, street2, street3, city, state, postal, country] = sv;
  return {
    [`${kind} Street`]: [street, [to], part((at) => at.street)],
    [`${kind} Street 2`]: [street2, [to], part((at) => at.suite)],
    [`${kind} Street 3`]: [street3, [to], (i) => text(place(kind, i).entrance)],
    [`${kind} City`]: [city, [to], part((at) => at.city)],
    [`${kind} State`]: [state, [to], part((at) => at.state)],
    [`${kind} Postal Code`]: [postal, [to], part((at) => at.postalCode)],
    [`${kind} Country/Region`]: [country, [to], part((at) => at.country)],
  };
}

/** The whole address as Google writes it beside its parts: the second choice. */
const whole =
  (kind: 'Business' | 'Home' | 'Other') =>
  (i: number): string | null => {
    const { at, box, entrance } = place(kind, i);
    if (!at) return null;
    const town = [at.city, at.state, at.postalCode].filter(Boolean).join(', ');
    return box ?? [at.street, at.suite, entrance, town, at.country].filter(Boolean).join('\n');
  };

// ---------- every column of the notes ----------

const mail = (i: number) => contact(i).email;
const has2 = (i: number) => i % 3 === 0;
const has3 = (i: number) => i % 7 === 1;
const display = (i: number, address: string) =>
  `${contact(i).first ?? contact(i).employer?.name ?? ''} (${address})`;
const addressType = (i: number) => (i === EXCHANGE ? 'EX' : 'SMTP');
const isPrivate = (i: number) => every(i, 8, 5);
const person = (i: number, k: number) =>
  `${nth(PROSPECTS, i + k).first} ${nth(PROSPECTS, i + k).last}`;
const tags = (i: number) => {
  if (every(i, 4, 0)) return categories(['Customer']);
  if (every(i, 6, 1)) return categories(['Kunder', 'VIP', 'Julkort']);
  if (every(i, 11, 2)) return categories(['Supplier', 'Newsletter']);
  return categories([]);
};
const date = (i: number, language: Language) =>
  i % 6 === 0
    ? language === 'sv'
      ? `19${60 + (i % 30)}-04-${10 + (i % 18)}`
      : `4/${10 + (i % 18)}/19${60 + (i % 30)}`
    : '0/0/00';

const COLUMNS: Record<string, Column> = {
  Title: ['Titel', ['salutation'], (i) => text(only(every(i, 8, 2), 'Dr.'))],
  'First Name': ['Förnamn', ['first_name'], (i) => text(contact(i).first)],
  'Middle Name': ['Mellannamn', ['first_name'], (i) => text(contact(i).middle)],
  'Last Name': ['Efternamn', ['last_name'], (i) => text(contact(i).last)],
  Suffix: ['Namnsuffix', ['name_suffix'], (i) => text(only(every(i, 14, 6), 'Jr.'))],
  Company: ['Företag', ['company_name'], (i) => text(contact(i).employer?.name)],
  Department: ['Avdelning', ['department'], (i) => text(only(every(i, 4, 1), 'Purchasing'))],
  'Job Title': [
    'Befattning',
    ['job_title'],
    (i) => text(contact(i).employer ? contact(i).title : null),
  ],
  ...addressColumns('Business', [
    'Gatuadress, arbete',
    'Gatuadress 2, arbete',
    'Gatuadress 3, arbete',
    'Ort, arbete',
    'Region, arbete',
    'Postadress, arbete',
    'Land, arbete',
  ]),
  ...addressColumns('Home', [
    'Gatuadress, hem',
    'Gatuadress 2, hem',
    'Gatuadress 3, hem',
    'Hemort',
    'Region, hem',
    'Postnr, hem',
    'Land, hem',
  ]),
  ...addressColumns('Other', [
    'Annan gata',
    'Annan gata 2',
    'Annan gata 3',
    'Annan ort',
    'Annan region',
    'Annat postnummer',
    'Annat land',
  ]),
  "Assistant's Phone": numberColumn(
    'Telefon, assistent',
    'assistant_phone',
    (i) => every(i, 10, 3),
    (i) => another(i, 4),
  ),
  'Business Fax': numberColumn(
    'Fax arbete',
    'fax',
    (i) => every(i, 5, 2),
    (i) => another(i, 5),
  ),
  'Business Phone': numberColumn(
    'Arbete',
    'business_phone',
    (i) => i % 3 !== 2,
    (i) => contact(i).phone,
  ),
  'Business Phone 2': numberColumn(
    'Telefon 2, arbete',
    'phone_2',
    (i) => every(i, 7, 4),
    (i) => another(i, 6),
  ),
  Callback: rare('Motringning', 23, 1),
  'Car Phone': rare('Biltelefon', 19, 2),
  'Company Main Phone': numberColumn(
    'Företag, växel',
    'company_phone',
    (i) => contact(i).employer !== null && every(i, 3, 1),
    (i) => contact(i).employer?.phone ?? '',
  ),
  'Home Fax': rare('Fax, hem', 17, 3),
  'Home Phone': numberColumn(
    'Hem',
    'home_phone',
    (i) => every(i, 4, 1),
    (i) => another(i, 7),
  ),
  'Home Phone 2': numberColumn(
    'Telefon 2, hem',
    'phone_3',
    (i) => every(i, 11, 5),
    (i) => another(i, 8),
  ),
  ISDN: rare('ISDN', 29, 4),
  'Mobile Phone': numberColumn(
    'Mobiltelefon',
    'phone',
    () => true,
    (i) => contact(i).mobile,
  ),
  'Other Fax': rare('Fax, annan', 31, 5),
  'Other Phone': numberColumn(
    'Telefon, annan',
    'other_phone',
    (i) => every(i, 9, 4),
    (i) => another(i, 9),
  ),
  Pager: rare('Personsökare', 37, 6),
  'Primary Phone': rare('Telefon 1', 13, 7),
  'Radio Phone': rare('Telefon 2', 41, 8),
  'TTY/TDD Phone': rare('TTY/TDD-telefon', 43, 9),
  Telex: rare('Telex', 47, 10),
  Account: ['Konto', ['account'], (i) => text(only(every(i, 8, 3), `A-${700 + i}`))],
  Anniversary: ['Årsdag', null, (i, language) => date(i + 2, language)],
  "Assistant's Name": [
    'Namn, assistent',
    ['assistant'],
    (i) => text(only(every(i, 10, 3), person(i, 1))),
  ],
  'Billing Information': [
    'Fakturering',
    ['billing_information'],
    (i) => text(only(every(i, 8, 3), 'Net 30')),
  ],
  Birthday: ['Födelsedag', null, date],
  'Business Address PO Box': [
    'Arbetsadress, box',
    ['address'],
    (i) => text(place('Business', i).box),
  ],
  Categories: ['Kategorier', ['tags'], tags],
  Children: ['Barn', null, (i) => only(every(i, 12, 4), 'Two')],
  'Directory Server': ['Katalogserver', null, (i) => only(every(i, 9, 1), 'ldap.example.com')],
  'E-mail Address': ['E-postadress', ['email'], (i) => email(mail(i))],
  'E-mail Type': ['E-posttyp', null, addressType],
  'E-mail Display Name': ['E-postnamn', null, (i) => display(i, mail(i))],
  'E-mail 2 Address': [
    'E-postadress 2',
    ['email_2'],
    (i) => email(has2(i) ? otherEmail(i, 'example.net') : null),
  ],
  'E-mail 2 Type': ['E-posttyp 2', null, (i) => only(has2(i), 'SMTP')],
  'E-mail 2 Display Name': [
    'E-postnamn 2',
    null,
    (i) => only(has2(i), display(i, otherEmail(i, 'example.net'))),
  ],
  'E-mail 3 Address': [
    'E-postadress 3',
    ['email_3'],
    (i) => email(has3(i) ? otherEmail(i, 'example.org') : null),
  ],
  'E-mail 3 Type': ['E-posttyp 3', null, (i) => only(has3(i), 'SMTP')],
  'E-mail 3 Display Name': [
    'E-postnamn 3',
    null,
    (i) => only(has3(i), display(i, otherEmail(i, 'example.org'))),
  ],
  Gender: ['Kön', null, (i) => only(every(i, 7, 0), 'Female')],
  'Government ID Number': ['Personnummer', null, (i) => only(i === 3, '000000-0000')],
  Hobby: ['Hobby', null, (i) => only(every(i, 13, 1), 'Sailing')],
  'Home Address PO Box': ['Hemadress, box', ['home_address'], (i) => text(place('Home', i).box)],
  Initials: ['Initialer', null, (i) => only(every(i, 6, 1), 'A.B.')],
  'Internet Free Busy': [
    'Ledig/upptagen-information för Internet',
    null,
    (i) => only(every(i, 15, 2), `https://calendar.example.com/free/${i}`),
  ],
  Keywords: ['Nyckelord', ['keywords'], (i) => text(only(every(i, 6, 2), 'kitchen, oak'))],
  Language: ['Språk', ['language'], (i) => text(only(every(i, 6, 4), 'Svenska'))],
  Location: ['Plats', ['location'], (i) => text(only(every(i, 6, 2), 'North yard'))],
  "Manager's Name": ['Namn, chef', ['manager'], (i) => text(only(every(i, 5, 4), person(i, 2)))],
  Mileage: ['Reseersättning (km)', ['mileage'], (i) => text(only(i === 5, '120'))],
  Notes: ['Anteckningar', ['notes'], (i) => text(note(i))],
  'Office Location': [
    'Arbetsplats',
    ['office_location'],
    (i) => text(only(every(i, 6, 5), 'Second floor')),
  ],
  'Organizational ID Number': [
    'Organisationsnummer',
    ['organisation_number'],
    (i) => text(only(every(i, 9, 6), `000000-00${10 + (i % 80)}`)),
  ],
  'Other Address PO Box': [
    'Annan adress, box',
    ['other_address'],
    (i) => text(place('Other', i).box),
  ],
  Priority: [
    'Prioritet',
    ['priority'],
    (i, language) =>
      choice(only(i % 4 !== 2, i % 9 !== 4 ? 'Normal' : language === 'sv' ? 'Hög' : 'High')),
  ],
  Private: [
    'Privat',
    ['private'],
    (i, language) => flag(isPrivate(i), language === 'sv' ? ['Sant', 'Falskt'] : ['True', 'False']),
  ],
  Profession: ['Yrke', ['profession'], (i) => text(only(every(i, 7, 2), 'Carpenter'))],
  'Referred By': ['Referens', ['referred_by'], (i) => text(only(every(i, 8, 6), person(i, 3)))],
  Sensitivity: [
    'Känslighet',
    ['sensitivity'],
    (i, language) =>
      choice(
        only(i % 3 !== 1, !isPrivate(i) ? 'Normal' : language === 'sv' ? 'Privat' : 'Private'),
      ),
  ],
  Spouse: ['Make maka', null, (i) => only(every(i, 12, 4), person(i, 4))],
  'User 1': ['Användare 1', ['user_1'], (i) => text(only(every(i, 5, 0), `C-${100 + i}`))],
  'User 2': ['Användare 2', ['user_2'], (i) => text(only(every(i, 7, 3), 'Key at the desk'))],
  'User 3': ['Användare 3', ['user_3'], (i) => text(only(every(i, 11, 6), 'Gate B'))],
  'User 4': ['Användare 4', ['user_4'], (i) => text(only(every(i, 13, 8), 'Blue folder'))],
  'Web Page': ['Webbsida', ['website'], (i) => url(website(i))],
};

/** The columns only the web form has. It names no Swedish header. */
const WEB_ONLY: Record<string, Column> = {
  Nickname: [
    '',
    ['nickname'],
    (i) => text(only(every(i, 10, 1), contact(i).first?.slice(0, 3) ?? null)),
  ],
  'Given Yomi': ['', ['phonetic_name'], (i) => text(only(every(i, 15, 2), contact(i).first))],
  'Surname Yomi': ['', ['phonetic_name'], (i) => text(only(every(i, 15, 2), contact(i).last))],
  IMAddress: ['', ['chat'], (i) => text(only(every(i, 9, 6), `chat.${i}`))],
  'Company Yomi': ['', null, (i) => only(every(i, 15, 2), contact(i).employer?.name ?? null)],
  'Personal Web Page': [
    '',
    ['website_2'],
    (i) => url(only(every(i, 10, 3), `blog-${i}.example.org`)),
  ],
  Schools: ['', null, (i) => only(every(i, 14, 5), 'The old school')],
};

const names = (list: string) => list.split('|');

/** The order of the classic form. */
const CLASSIC = names(
  'Title|First Name|Middle Name|Last Name|Suffix|Company|Department|Job Title|Business Street|Business Street 2|Business Street 3|Business City|Business State|Business Postal Code|Business Country/Region|Home Street|Home Street 2|Home Street 3|Home City|Home State|Home Postal Code|Home Country/Region|Other Street|Other Street 2|Other Street 3|Other City|Other State|Other Postal Code|Other Country/Region|' +
    "Assistant's Phone|Business Fax|Business Phone|Business Phone 2|Callback|Car Phone|Company Main Phone|Home Fax|Home Phone|Home Phone 2|ISDN|Mobile Phone|Other Fax|Other Phone|Pager|Primary Phone|Radio Phone|TTY/TDD Phone|Telex|" +
    "Account|Anniversary|Assistant's Name|Billing Information|Birthday|Business Address PO Box|Categories|Children|Directory Server|E-mail Address|E-mail Type|E-mail Display Name|E-mail 2 Address|E-mail 2 Type|E-mail 2 Display Name|E-mail 3 Address|E-mail 3 Type|E-mail 3 Display Name|" +
    "Gender|Government ID Number|Hobby|Home Address PO Box|Initials|Internet Free Busy|Keywords|Language|Location|Manager's Name|Mileage|Notes|Office Location|Organizational ID Number|Other Address PO Box|Priority|Private|Profession|Referred By|Sensitivity|Spouse|User 1|User 2|User 3|User 4|Web Page",
);

const WEB = names(
  'First Name|Middle Name|Last Name|Title|Suffix|Nickname|Given Yomi|Surname Yomi|E-mail Address|E-mail 2 Address|E-mail 3 Address|Home Phone|Home Phone 2|Business Phone|Business Phone 2|Mobile Phone|Car Phone|Other Phone|Primary Phone|Pager|Business Fax|Home Fax|Other Fax|Company Main Phone|Callback|Radio Phone|Telex|TTY/TDD Phone|' +
    "IMAddress|Job Title|Department|Company|Office Location|Manager's Name|Assistant's Name|Assistant's Phone|Company Yomi|Business Street|Business City|Business State|Business Postal Code|Business Country/Region|Home Street|Home City|Home State|Home Postal Code|Home Country/Region|Other Street|Other City|Other State|Other Postal Code|Other Country/Region|" +
    'Personal Web Page|Spouse|Schools|Hobby|Location|Web Page|Birthday|Anniversary|Notes',
);

/** Google's Outlook form, with its names for the countries and the whole addresses. */
const GOOGLE = names(
  'First Name|Middle Name|Last Name|Title|Suffix|Initials|Web Page|Gender|Birthday|Anniversary|Location|Language|Internet Free Busy|Notes|E-mail Address|E-mail 2 Address|E-mail 3 Address|Primary Phone|Home Phone|Home Phone 2|Mobile Phone|Pager|Home Fax|Home Address|Home Street|Home Street 2|Home Street 3|Home Address PO Box|Home City|Home State|Home Postal Code|Home Country|' +
    "Spouse|Children|Manager's Name|Assistant's Name|Referred By|Company Main Phone|Business Phone|Business Phone 2|Business Fax|Assistant's Phone|Company|Job Title|Department|Office Location|Organizational ID Number|Profession|Account|Business Address|Business Street|Business Street 2|Business Street 3|Business Address PO Box|Business City|Business State|Business Postal Code|Business Country|" +
    'Other Phone|Other Fax|Other Address|Other Street|Other Street 2|Other Street 3|Other Address PO Box|Other City|Other State|Other Postal Code|Other Country|Callback|Car Phone|ISDN|Radio Phone|TTY/TDD Phone|Telex|User 1|User 2|User 3|User 4|Keywords|Mileage|Hobby|Billing Information|Directory Server|Sensitivity|Priority|Private|Categories',
);

/** The only Swedish headers the notes know of the web form; its others stay English. */
const WEB_SV: Record<string, string> = {
  'First Name': 'Förnamn',
  'Middle Name': 'Mellannamn',
  'Last Name': 'Efternamn',
  Title: 'Titel',
};

/** The columns of these names, each under its header and with the cells of the language. */
function specs(
  order: string[],
  language: Language,
  header: (name: string) => string,
): ColumnSpec[] {
  return order.map((name): ColumnSpec => {
    const address = /^(Business|Home|Other) Address$/.exec(name)?.[1] as
      | 'Business'
      | 'Home'
      | 'Other'
      | undefined;
    if (address) return [name, null, whole(address)];
    // Google names a country without its region.
    const column =
      COLUMNS[name] ?? WEB_ONLY[name] ?? COLUMNS[name.replace(/Country$/, 'Country/Region')];
    if (!column) throw new Error(`no column ${name}`);
    const [, to, cell] = column;
    return [header(name), to, (i) => cell(i, language)];
  });
}

/** What every one of these exports has that cannot be read, under its headers. */
function changes(header: (name: string) => string, web: boolean) {
  return {
    blanks: { [header('Last Name')]: [27] },
    broken: {
      [header('E-mail Address')]: [EXCHANGE, EXCHANGE_ADDRESS, 'invalid_email'],
      [header('E-mail 2 Address')]: [24, 'name.example.com', 'invalid_email'],
      [header('Mobile Phone')]: [9, 'ask at the desk', 'invalid_phone'],
      [header('Business Phone')]: [
        26,
        web ? '212-555-0101 / 212-555-0102' : '+1 212 555 0101; +1 212 555 0102',
        'invalid_phone',
      ],
      [header('Web Page')]: [10, 'see the note', 'invalid_url'],
    } satisfies Record<string, [number, string, 'invalid_email' | 'invalid_phone' | 'invalid_url']>,
  };
}

const OWN: ColumnSpec = [
  'Loyalty card',
  'own',
  (i) => (i % 5 === 3 && i < CONTACTS ? `L-${9000 + i}` : null),
];
const OWN_SV: ColumnSpec = ['Stamkundskort', OWN[1], OWN[2]];

function outlook(
  id: string,
  language: Language,
  file: string,
  order: string[],
  encode?: (content: string) => Uint8Array,
): VendorExport {
  const web = id.startsWith('outlook-contacts-web');
  const header = (name: string) => {
    if (language === 'en') return name;
    return (web ? WEB_SV[name] : COLUMNS[name]?.[0]) ?? name;
  };
  return addressBook(
    {
      id,
      profile: 'outlook-contacts',
      language,
      file,
      profileTable: web ? 'contacts-web' : 'contacts-classic',
      encode,
      // One profile table reads both classic orders of columns: the numbers are joined in its order.
      phoneOrder: web ? undefined : CLASSIC.map(header),
    },
    [...specs(order, language, header), language === 'sv' ? OWN_SV : OWN],
    changes(header, web),
  );
}

export const googleContactsOutlook = (): VendorExport =>
  outlook('google-contacts-outlook', 'en', 'contacts-outlook.csv', GOOGLE);
export const outlookContactsEn = (): VendorExport =>
  outlook('outlook-contacts-en', 'en', 'contacts.csv', CLASSIC);
export const outlookContactsSv = (): VendorExport =>
  outlook('outlook-contacts-sv', 'sv', 'kontakter.csv', CLASSIC, cp1252);
export const outlookContactsWeb = (): VendorExport =>
  outlook('outlook-contacts-web', 'en', 'contacts.csv', WEB, utf8Marked);
export const outlookContactsWebSv = (): VendorExport =>
  outlook('outlook-contacts-web-sv', 'sv', 'kontakter.csv', WEB, utf8Marked);
