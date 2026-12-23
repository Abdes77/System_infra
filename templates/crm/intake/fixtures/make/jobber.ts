// The client export of Jobber (docs/design/part-40-vendors/jobber.md 2.2 and 2.3): one CSV, one
// row a client and property, emails divided by commas and telephone numbers by semicolons. Which
// words and forms come from memory stands in the README of `templates/crm/intake`.

import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { VendorExport } from '../types.ts';
import { csv, newOption, recordTable } from './frame.ts';
import { nth, ORGANISATIONS, PEOPLE, PROSPECTS, phoneText } from './people.ts';
import { assemble, type ColumnSpec, type Part } from './salesforce.ts';

/** Which client each row is of: client 9 has two properties and so two rows. */
const CLIENTS = [...PEOPLE.keys()].flatMap((i) => (i === 9 ? [i, i] : [i]));
const SECOND_PROPERTY = 10;
/** Company clients: no name of a person. */
const COMPANIES = [5, 31];
/** Rows of clients without a property. */
const NO_PROPERTY = [4, 22];

const client = (row: number) => nth(CLIENTS, row);
const person = (row: number) => nth(PEOPLE, client(row));
const isCompany = (row: number) => COMPANIES.includes(row);
const companyName = (row: number): string | null => {
  const at = person(row).organisation;
  return at === null ? null : nth(ORGANISATIONS, at).name;
};
const name = (row: number) =>
  isCompany(row) ? companyName(row) : `${person(row).first} ${person(row).last}`;

/** The service address of a row: the second property of a client is another house. */
function property(row: number) {
  if (NO_PROPERTY.includes(row)) return null;
  const at = nth(ORGANISATIONS, row === SECOND_PROPERTY ? client(row) + 3 : client(row) + 1);
  return {
    ...at,
    label: row === SECOND_PROPERTY ? 'Summer house' : client(row) % 4 === 1 ? 'Home' : null,
  };
}
const billing = (row: number) =>
  client(row) % 3 === 0 ? nth(ORGANISATIONS, client(row) + 7) : null;

const jobberId = (row: number) =>
  `${1200 + client(row)}_${property(row) ? (row === SECOND_PROPERTY ? 2 : 1) : ''}`;

const text = (value: string | null | undefined): Part => ({
  cell: value ?? null,
  value: value ?? '',
});
const flag = (yes: boolean): Part => ({ cell: String(yes), value: yes });
function phone(e164: string | null, row: number): Part {
  if (e164 === null) return { cell: null };
  const style = e164.startsWith('+46') ? 'international' : client(row) % 3 ? 'brackets' : 'dashes';
  return { cell: phoneText(e164, style), value: e164 };
}
const other = (row: number, k: number) => {
  const found = nth(PROSPECTS, client(row) * 3 + k);
  return k % 2 ? found.mobile : found.phone;
};
const sparse = (row: number, n: number, k: number) =>
  client(row) % n === k ? other(row, k) : null;

const TAG_OPTIONS: Record<string, string> = { VIP: 'vip', Newsletter: 'newsletter' };
function tags(row: number): Part {
  const names =
    client(row) % 5 === 0 ? ['VIP'] : client(row) % 7 === 2 ? ['Newsletter', 'Weekly clean'] : [];
  if (names.length === 0) return { cell: null };
  const options = names.map((word) => {
    const known = TAG_OPTIONS[word];
    if (known === undefined) return { newOption: word };
    return { optionId: known };
  });
  return { cell: names.join(','), value: { options } };
}

export function jobber(): VendorExport {
  const lines = (
    kind: 'Service' | 'Billing',
    to: string,
    at: (row: number) => ReturnType<typeof billing>,
  ) =>
    (
      [
        ['Street 1', 'street'],
        ['Street 2', 'suite'],
        ['City', 'city'],
        ['State', 'state'],
        ['Zip code', 'postalCode'],
        ['Country', 'country'],
      ] as const
    ).map(
      ([header, key]): ColumnSpec => [`${kind} ${header}`, [to], (row) => text(at(row)?.[key])],
    );
  const reminder = (header: string, n: number): ColumnSpec => [
    `Receives automatic ${header}?`,
    null,
    (row) => String(client(row) % n !== 0),
  ];
  const specs: ColumnSpec[] = [
    ['J-ID', 'sourceId', jobberId],
    ['Is Company?', ['is_company'], (row) => flag(isCompany(row))],
    ['Display Name', null, name],
    ['Company Name', ['company_name'], (row) => text(companyName(row))],
    [
      'Title',
      ['salutation'],
      (row) =>
        text(
          !isCompany(row) && client(row) % 4 === 0
            ? nth(['Mr', 'Mrs', 'Dr'], client(row) / 4)
            : null,
        ),
    ],
    ['First Name', ['first_name'], (row) => text(isCompany(row) ? null : person(row).first)],
    ['Last Name', ['last_name'], (row) => text(isCompany(row) ? null : person(row).last)],
    ['E-mails', ['email'], (row) => ({ cell: person(row).email, value: person(row).email })],
    ['Main Phone #s', ['phone'], (row) => phone(person(row).phone, row)],
    ['Mobile Phone #s', ['mobile_phone'], (row) => phone(person(row).mobile, row)],
    ['Home Phone #s', ['home_phone'], (row) => phone(sparse(row, 6, 1), row)],
    ['Work Phone #s', ['business_phone'], (row) => phone(sparse(row, 5, 2), row)],
    ['Fax Phone #s', ['fax'], (row) => phone(sparse(row, 13, 3), row)],
    ['Other Phone #s', ['other_phone'], (row) => phone(sparse(row, 11, 4), row)],
    [
      'Text Message Enabled Phone #',
      ['sms_phone'],
      (row) => phone(client(row) % 3 === 0 ? person(row).mobile : null, row),
    ],
    ['Tags', ['tags'], tags],
    [
      'Lead Source',
      ['lead_source'],
      (row) => {
        const c = client(row);
        const word = c % 3 === 2 ? null : nth(['Referral', 'Website', 'Flyer'], c);
        return { cell: word, value: newOption(word ?? '') };
      },
    ],
    ['Created Date', null, (row) => `2024-0${1 + (client(row) % 9)}-1${client(row) % 10}`],
    ['Archived', ['archived'], (row) => flag(client(row) % 8 === 6)],
    reminder('visit reminders', 4),
    reminder('job follow-ups', 5),
    reminder('quote follow-ups', 6),
    reminder('invoice follow-ups', 7),
    ['Service Property Name', ['property_name'], (row) => text(property(row)?.label)],
    ...lines('Service', 'address', property),
    ...lines('Billing', 'billing_address', billing),
    ['CFT[Gate code]', 'own', (row) => (client(row) % 4 === 3 ? `#${2000 + client(row)}` : null)],
    ['CFT[Pet name]', 'own', (row) => (client(row) % 9 === 5 ? 'Bamse' : null)],
  ];
  const { columns, drafts } = assemble(CLIENTS.length, specs, {
    blanks: { 'Last Name': [27] },
    broken: {
      'E-mails': [15, 'first.one@example.com, second.one@example.org', 'invalid_email'],
      'Main Phone #s': [8, '(212) 555-0101; (212) 555-0102', 'invalid_phone'],
      'Mobile Phone #s': [20, 'call the office', 'invalid_phone'],
    },
  });
  // Every row has its number: the frame empties one cell of a column that has none empty.
  drafts.forEach((draft, row) => {
    draft.cells['J-ID'] = jobberId(row);
    draft.sourceId = jobberId(row);
    if (client(row) === 9) draft.limit = 'client-rows';
  });
  const table = recordTable(
    { file: 'clients.csv', name: 'clients', profileTable: 'clients', type: 'contact' },
    columns,
    drafts,
  );
  return {
    id: 'jobber',
    profile: 'jobber',
    language: 'en',
    files: [{ name: 'clients.csv', content: utf8(csv(table)) }],
    tables: [table],
  };
}
