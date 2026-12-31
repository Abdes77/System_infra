// The full backup of Salesforce (docs/design/part-40-vendors/salesforce.md, 2.1 and 2.4): one zip
// with one CSV an object, the API names as headers, every value in quotes, yes and no as 1 and 0,
// date and time in UTC without a sign. Records are linked by 18-character ids. Which headers come
// from memory stands in the README of `templates/crm/intake`.

import type { Cell, IntakeValue, RowIssue } from '../../../../../packages/intake/src/index.ts';
import { zipped } from '../../../../../packages/intake-files/test/make/archive.ts';
import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { ExportColumn, ExportTable, VendorExport } from '../types.ts';
import {
  columnsOf,
  type Draft,
  draft,
  leadStatus,
  link,
  newOption,
  option,
  otherTable,
  recordTable,
  unreadable,
} from './frame.ts';
import {
  amountText,
  dayAfter,
  FORMER_STAFF,
  generator,
  longNote,
  nth,
  ORGANISATIONS,
  PEOPLE,
  type Person,
  PROSPECTS,
  phoneText,
  SALES,
  type Sale,
  SHORT_NOTES,
  STAFF,
} from './people.ts';

const ZIP = 'WE_00DKx9000PqRsTuAAB_1.zip';

/** 18 characters of invented letters behind the usual beginning of the object. */
function id(prefix: string, i: number): string {
  let tail = '';
  for (let n = i * 7919 + 1013, k = 0; k < 6; k++, n = Math.floor(n / 26))
    tail += String.fromCharCode(65 + (n % 26));
  return `${prefix}Kx9000${tail}AAB`;
}
const accountId = (i: number) => id('001', i);
const contactId = (i: number) => id('003', i);
const leadId = (i: number) => id('00Q', i);
const opportunityId = (i: number) => id('006', i);
const taskId = (i: number) => id('00T', i);
const noteId = (i: number) => id('002', i);
const userId = (i: number) => id('005', i);

// ---------- a table written column by column (the maker of `zoho-crm` uses it too) ----------

/** One cell and what it says. */
export interface Part {
  cell: Cell;
  /** Expected of every field the column fills; a function where the fields differ. */
  value?: IntakeValue | ((field: string) => IntakeValue);
  /** By field, the issue it gets in place of a value. */
  issues?: Record<string, RowIssue['code']>;
  /** Among columns that fill one field, those of the lowest rank decide it. */
  rank?: number;
}

/** A column: its header, what it fills, and its cell in a row. */
export type ColumnSpec = [
  header: string,
  to: ExportColumn['to'] | 'own',
  cell: (row: number) => Part | Cell,
];

export interface Changes {
  /** The rows that get no cell under a header. */
  blanks?: Record<string, number[]>;
  /** Under a header, one cell that cannot be read, with the issue it gives. */
  broken?: Record<string, [row: number, cell: string, code: RowIssue['code']]>;
}

/** What stands between the columns of one field: a name, a text, else an address. */
const JOINERS: Record<string, string> = { name: ' ', body: '\n', description: '\n' };

function joined(field: string, values: IntakeValue[]): IntakeValue | undefined {
  if (values.length < 2) return values[0];
  return values.join(JOINERS[field] ?? ', ');
}

/** An id or a yes or no: the columns that need no empty cell. */
const alwaysFilled = (header: string, parts: Part[]) =>
  /Id$|\.id$/.test(header) || parts.every(({ cell }) => /^(?:0|1|true|false)$/.test(cell ?? ''));

/**
 * The columns and the rows: what is expected of a row follows from the cells left in it. A column
 * that would have no empty cell gets one, at a row that moves with the column.
 */
export function assemble(
  count: number,
  specs: ColumnSpec[],
  { blanks = {}, broken = {} }: Changes = {},
): { columns: ExportColumn[]; drafts: Draft[] } {
  const columns = columnsOf(Object.fromEntries(specs.map(([header, to]) => [header, to])));
  for (const header of [...Object.keys(blanks), ...Object.keys(broken)])
    if (!columns.some((column) => column.header === header))
      throw new Error(`a change under ${header}, which is no column`);
  const written = specs.map(([header, to, cellOf], c) => {
    const parts = Array.from({ length: count }, (_, i): Part => {
      const made = cellOf(i);
      const part = typeof made === 'object' && made !== null ? made : { cell: made };
      return blanks[header]?.includes(i) ? { cell: null } : part;
    });
    if (!alwaysFilled(header, parts) && parts.every(({ cell }) => cell))
      parts[(c * 7 + 3) % count] = { cell: null };
    return { header, to, parts };
  });
  const drafts = Array.from({ length: count }, (_, i) => {
    const row = draft(null, {}, {});
    const found = new Map<string, { rank: number; values: IntakeValue[] }>();
    for (const { header, to, parts } of written) {
      const { cell, value, issues = {}, rank = 0 } = parts[i] ?? { cell: null };
      row.cells[header] = cell;
      const filled = (cell ?? '').trim();
      if (to === 'sourceId') row.sourceId = filled || null;
      if (!Array.isArray(to) || !filled || value === undefined) continue;
      for (const field of to) {
        const code = issues[field];
        if (code !== undefined) {
          row.issues.push({ to: field, code });
          continue;
        }
        const said = typeof value === 'function' ? value(field) : value;
        const before = found.get(field);
        if (!before || rank < before.rank) found.set(field, { rank, values: [said] });
        else if (rank === before.rank) before.values.push(said);
      }
    }
    for (const [field, { values }] of found) row.values[field] = joined(field, values);
    return row;
  });
  for (const [header, [at, cell, code]] of Object.entries(broken)) {
    const to = columns.find((column) => column.header === header)?.to;
    if (!Array.isArray(to)) throw new Error(`${header} fills no field`);
    unreadable(drafts, at, header, cell, code, ...to);
  }
  return { columns, drafts };
}

/** As `csv` of the frame, but with every value in quotes, as the backup of this system has it. */
function quotedCsv({ columns, rows }: ExportTable): string {
  return [columns.map(({ header }) => header), ...rows]
    .map((row) => `${row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`)}\r\n`)
    .join('');
}

// ---------- cells ----------

const text = (value: string | null): Part => ({ cell: value, value: value ?? '' });
const choice = (word: string | null): Part => ({ cell: word, value: newOption(word ?? '') });
const number = (value: number | null): Part => ({
  cell: value === null ? null : String(value),
  value: value ?? 0,
});
const flag = (yes: boolean): Part => ({ cell: yes ? '1' : '0', value: yes });
const reference = (object: string, key: string | null): Part => ({
  cell: key,
  value: link(object, key ?? ''),
});
/** A date as this system writes it, which is what is expected. */
const day = (value: string | null): Part => ({ cell: value, value: value ?? '' });
/** Date and time in UTC, written without a sign. */
function moment(instant: string | null): Part {
  if (instant === null) return { cell: null };
  return { cell: instant.slice(0, 19).replace('T', ' '), value: instant };
}
const instant = (days: number, minutes: number) =>
  `${dayAfter(days)}T${new Date(minutes * 60_000).toISOString().slice(11, 19)}.000Z`;
const phone = (e164: string, i: number): Part => ({
  cell: phoneText(e164, e164.startsWith('+1') && i % 3 ? 'brackets' : 'international'),
  value: e164,
});
function money(minor: number | null, currency: Sale['currency'] = 'USD'): Part {
  if (minor === null) return { cell: null };
  return { cell: amountText({ amount: minor, currency }), value: { amount: minor, currency } };
}
const owner = (i: number): Part => ({
  cell: userId(i % STAFF.length),
  value: { user: { by: 'sourceId', key: userId(i % STAFF.length) } },
});

/** The columns every object of the system ends in; none is imported but the last activity. */
function bookkeeping(seed: string): ColumnSpec[] {
  const next = generator(seed);
  const made = Array.from({ length: 60 }, () => Math.floor(next() * 500));
  const at = (days: number, i: number) => moment(instant(nth(made, i) + days, 480 + i * 7)).cell;
  return [
    ['CreatedDate', null, (i) => at(0, i)],
    ['CreatedById', null, (i) => userId(i % STAFF.length)],
    ['LastModifiedDate', null, (i) => at(30, i)],
    ['LastModifiedById', null, (i) => userId((i + 1) % STAFF.length)],
    ['SystemModstamp', null, (i) => at(31, i)],
    ['IsDeleted', null, () => '0'],
  ];
}
const lastActivity: ColumnSpec = [
  'LastActivityDate',
  ['last_activity'],
  (i) => day(dayAfter(500 + ((i * 11) % 140))),
];

const table = (
  name: string,
  profileTable: string,
  type: string,
  count: number,
  specs: ColumnSpec[],
  changes?: Changes,
): ExportTable => {
  const { columns, drafts } = assemble(count, specs, changes);
  return recordTable({ file: ZIP, name, profileTable, type }, columns, drafts);
};

// ---------- accounts ----------

const INDUSTRY_OPTIONS: Record<string, string> = {
  Technology: 'technology',
  Finance: 'finance',
  Healthcare: 'healthcare',
  Retail: 'retail',
  Manufacturing: 'manufacturing',
  Education: 'education',
  Other: 'other',
};
const ACCOUNT_TYPES = [
  'Customer - Direct',
  'Customer - Channel',
  'Prospect',
  'Installation Partner',
];
const SOURCES = ['Web', 'Partner Referral', 'Phone Inquiry', 'Purchased List', 'Employee Referral'];

function accounts(): ExportTable {
  const org = (i: number) => nth(ORGANISATIONS, i);
  const next = generator('salesforce revenue');
  const revenue = ORGANISATIONS.map(() => Math.floor(next() * 900 + 100) * 1000);
  const website = (i: number): Part => {
    const written = i % 3 ? `https://www.${org(i).domain}` : org(i).domain;
    return { cell: written, value: written.startsWith('http') ? written : `https://${written}` };
  };
  /** A second address, for every third company. */
  const shipping = (i: number, part: string | null): Part => text(i % 3 === 1 ? part : null);
  const industry = (i: number): Part => {
    const word = org(i).industry;
    const known = INDUSTRY_OPTIONS[word];
    return { cell: word, value: known === undefined ? newOption(word) : option(known) };
  };
  return table(
    'Account',
    'accounts',
    'company',
    ORGANISATIONS.length,
    [
      ['Id', 'sourceId', (i) => accountId(i)],
      ['Name', ['name'], (i) => text(org(i).name)],
      ['Type', ['company_type'], (i) => choice(nth(ACCOUNT_TYPES, i))],
      [
        'ParentId',
        ['parent_company'],
        (i) => reference('Account', i % 6 === 5 ? accountId(i - 4) : null),
      ],
      ['Industry', ['industry'], industry],
      ['Phone', ['phone'], (i) => phone(org(i).phone, i)],
      ['Fax', ['fax'], (i) => phone(nth(PEOPLE, i + 7).phone, i + 1)],
      ['Website', ['website'], website],
      ['BillingStreet', ['address'], (i) => text(org(i).street)],
      ['BillingCity', ['address'], (i) => text(org(i).city)],
      ['BillingState', ['address'], (i) => text(org(i).state)],
      ['BillingPostalCode', ['address'], (i) => text(org(i).postalCode)],
      ['BillingCountry', ['address'], (i) => text(org(i).country)],
      ['ShippingStreet', ['shipping_address'], (i) => shipping(i, `Dock ${i + 2}, ${org(i).city}`)],
      ['ShippingCity', ['shipping_address'], (i) => shipping(i, org(i).city)],
      ['ShippingState', ['shipping_address'], (i) => shipping(i, org(i).state)],
      ['ShippingPostalCode', ['shipping_address'], (i) => shipping(i, org(i).postalCode)],
      ['ShippingCountry', ['shipping_address'], (i) => shipping(i, org(i).country)],
      ['AnnualRevenue', ['annual_revenue'], (i) => money((revenue[i] ?? 0) * 100)],
      ['NumberOfEmployees', ['employees'], (i) => number(org(i).staff)],
      [
        'Description',
        ['description'],
        (i) => text(i === 8 ? longNote(2) : i % 4 === 2 ? nth(SHORT_NOTES, i) : null),
      ],
      ['AccountSource', ['lead_source'], (i) => choice(nth(SOURCES, i))],
      ['SicDesc', ['industry_detail'], (i) => text(i % 2 ? `${org(i).industry} services` : null)],
      ['OwnerId', ['owner', 'ownerId'], (i) => owner(i + 1)],
      ...bookkeeping('salesforce accounts'),
      lastActivity,
      ['MasterRecordId', null, (i) => (i === 12 ? accountId(100) : null)],
      ['Jigsaw', null, (i) => (i % 9 === 4 ? `jg${i}` : null)],
    ],
    { blanks: { Name: [28], Website: [2, 14], OwnerId: [19], Phone: [9, 37] } },
  );
}

// ---------- contacts ----------

const SALUTATIONS = ['Ms.', 'Mr.', 'Mrs.', 'Dr.', 'Mx.'];
const DEPARTMENTS = ['Purchasing', 'Operations', 'Finance', 'Site office'];

function contacts(): ExportTable {
  const person = (i: number) => nth(PEOPLE, i);
  const employer = (i: number) => {
    const at = person(i).organisation;
    return at === null ? null : nth(ORGANISATIONS, at);
  };
  const assistant = (i: number) => (i % 5 === 1 ? nth(PROSPECTS, i) : null);
  const home = (i: number, part: string | null | undefined): Part =>
    text(i % 4 === 1 ? (part ?? null) : null);
  return table(
    'Contact',
    'contacts',
    'contact',
    PEOPLE.length,
    [
      ['Id', 'sourceId', (i) => contactId(i)],
      [
        'AccountId',
        ['company'],
        (i) => {
          const at = person(i).organisation;
          return reference('Account', at === null ? null : accountId(at));
        },
      ],
      ['Salutation', ['salutation'], (i) => text(nth(SALUTATIONS, i))],
      ['FirstName', ['first_name'], (i) => text(person(i).first)],
      ['LastName', ['last_name'], (i) => text(person(i).last)],
      ['Name', null, (i) => `${person(i).first} ${person(i).last}`],
      ['Email', ['email'], (i) => ({ cell: person(i).email, value: person(i).email })],
      ['Phone', ['phone'], (i) => phone(person(i).phone, i)],
      ['MobilePhone', ['mobile_phone'], (i) => phone(person(i).mobile, i + 1)],
      ['HomePhone', ['home_phone'], (i) => phone(nth(PEOPLE, i + 11).mobile, i)],
      ['OtherPhone', ['other_phone'], (i) => phone(nth(PEOPLE, i + 19).phone, i + 2)],
      ['Fax', ['fax'], (i) => phone(nth(PEOPLE, i + 23).phone, i + 1)],
      ['Title', ['job_title'], (i) => text(person(i).title)],
      ['Department', ['department'], (i) => text(nth(DEPARTMENTS, i))],
      [
        'ReportsToId',
        ['reports_to'],
        (i) => reference('Contact', i % 4 === 3 ? contactId(i - 3) : null),
      ],
      [
        'AssistantName',
        ['assistant'],
        (i) => {
          const found = assistant(i);
          return text(found && `${found.first} ${found.last}`);
        },
      ],
      [
        'AssistantPhone',
        ['assistant_phone'],
        (i) => {
          const found = assistant(i);
          return found ? phone(found.phone, i) : null;
        },
      ],
      ['Birthdate', null, (i) => (i % 3 === 0 ? dayAfter(-9000 - i * 211) : null)],
      ['LeadSource', ['lead_source'], (i) => choice(nth(SOURCES, i + 2))],
      [
        'Description',
        ['notes'],
        (i) => text(i % 13 === 6 ? longNote(i) : i % 3 === 1 ? nth(SHORT_NOTES, i) : null),
      ],
      ['MailingStreet', ['address'], (i) => text(employer(i)?.street ?? null)],
      ['MailingCity', ['address'], (i) => text(employer(i)?.city ?? null)],
      ['MailingState', ['address'], (i) => text(employer(i)?.state ?? null)],
      ['MailingPostalCode', ['address'], (i) => text(employer(i)?.postalCode ?? null)],
      ['MailingCountry', ['address'], (i) => text(employer(i)?.country ?? null)],
      ['OtherStreet', ['other_address'], (i) => home(i, `${i + 4} Alder Row`)],
      ['OtherCity', ['other_address'], (i) => home(i, employer(i)?.city)],
      ['OtherState', ['other_address'], (i) => home(i, employer(i)?.state)],
      ['OtherPostalCode', ['other_address'], (i) => home(i, employer(i)?.postalCode)],
      ['OtherCountry', ['other_address'], (i) => home(i, employer(i)?.country)],
      ['HasOptedOutOfEmail', ['email_opt_out'], (i) => flag(i % 9 === 2)],
      ['HasOptedOutOfFax', ['fax_opt_out'], (i) => flag(i % 11 === 3)],
      ['DoNotCall', ['do_not_call'], (i) => flag(i % 7 === 5)],
      ['IsEmailBounced', ['email_bounced'], (i) => flag(i % 17 === 8)],
      ['EmailBouncedReason', null, (i) => (i % 17 === 8 ? '550 mailbox unavailable' : null)],
      ['EmailBouncedDate', null, (i) => (i % 17 === 8 ? moment(instant(510 + i, 600)).cell : null)],
      ['IndividualId', null, (i) => (i % 8 === 2 ? id('0PK', i) : null)],
      ['OwnerId', ['owner', 'ownerId'], (i) => owner(i)],
      ...bookkeeping('salesforce contacts'),
      lastActivity,
      // A column of the customer's own.
      [
        'Last_Site_Visit__c',
        'own',
        (i) => (i % 3 === 2 ? null : moment(instant(430 + i, 540 + i * 5)).cell),
      ],
    ],
    {
      blanks: {
        LastName: [6, 25],
        FirstName: [9],
        Email: [4, 17, 38],
        Phone: [8, 31],
        MobilePhone: [0, 13, 40],
        OwnerId: [10, 27],
      },
      broken: {
        Email: [16, 'britt-marie(at)example.com', 'invalid_email'],
        Phone: [21, '555-01', 'invalid_phone'],
      },
    },
  );
}

// ---------- leads ----------

const LEAD_STATUSES = ['Open - Not Contacted', 'Working - Contacted', 'Closed - Not Converted'];
/** What the words mean in the template; none of its options means `Working - Contacted`. */
const LEAD_OPTIONS = {
  'Open - Not Contacted': 'new',
  'Closed - Converted': 'qualified',
  'Closed - Not Converted': 'lost',
};
const RATINGS = ['Hot', 'Warm', 'Cold'];
const LEADS = 44;

function leads(): ExportTable {
  /** Every fifth lead has become the contact of the same number, with a company and a sale. */
  const convertedTo = (i: number) =>
    i % 5 === 1 && PEOPLE[i]?.organisation !== null && i < SALES.length ? i : null;
  const person = (i: number): Person => {
    const at = convertedTo(i);
    return at === null ? nth(PROSPECTS, i) : nth(PEOPLE, at);
  };
  const employer = (i: number) => nth(ORGANISATIONS, person(i).organisation ?? 0);
  const next = generator('salesforce leads');
  const revenue = Array.from({ length: LEADS }, () => Math.floor(next() * 500 + 50) * 1000);
  return table(
    'Lead',
    'leads',
    'lead',
    LEADS,
    [
      ['Id', 'sourceId', (i) => leadId(i)],
      ['Salutation', ['salutation'], (i) => text(nth(SALUTATIONS, i + 1))],
      ['FirstName', ['name'], (i) => text(person(i).first)],
      ['LastName', ['name'], (i) => text(person(i).last)],
      ['Name', null, (i) => `${person(i).first} ${person(i).last}`],
      ['Title', ['job_title'], (i) => text(person(i).title)],
      ['Company', ['company_name'], (i) => text(employer(i).name)],
      ['Street', ['address'], (i) => text(employer(i).street)],
      ['City', ['address'], (i) => text(employer(i).city)],
      ['State', ['address'], (i) => text(employer(i).state)],
      ['PostalCode', ['address'], (i) => text(employer(i).postalCode)],
      ['Country', ['address'], (i) => text(employer(i).country)],
      ['Phone', ['phone'], (i) => phone(person(i).phone, i)],
      ['MobilePhone', ['mobile_phone'], (i) => phone(person(i).mobile, i + 1)],
      ['Fax', ['fax'], (i) => phone(nth(PEOPLE, i + 5).phone, i + 2)],
      ['Email', ['email'], (i) => ({ cell: person(i).email, value: person(i).email })],
      [
        'Website',
        ['website'],
        (i) => ({
          cell: `www.${employer(i).domain}`,
          value: `https://www.${employer(i).domain}`,
        }),
      ],
      ['Description', ['description'], (i) => text(i === 3 ? longNote(4) : nth(SHORT_NOTES, i))],
      ['LeadSource', ['source'], (i) => choice(nth(SOURCES, i))],
      [
        'Status',
        ['status', 'old_status'],
        (i) => {
          const word = convertedTo(i) === null ? nth(LEAD_STATUSES, i) : 'Closed - Converted';
          return { cell: word, ...leadStatus(LEAD_OPTIONS, word) };
        },
      ],
      ['Industry', ['industry'], (i) => choice(employer(i).industry)],
      ['Rating', ['rating'], (i) => choice(nth(RATINGS, i))],
      ['AnnualRevenue', ['annual_revenue'], (i) => money((revenue[i] ?? 0) * 100)],
      ['NumberOfEmployees', ['employees'], (i) => number(employer(i).staff)],
      ['HasOptedOutOfEmail', ['email_opt_out'], (i) => flag(i % 8 === 3)],
      ['DoNotCall', ['do_not_call'], (i) => flag(i % 10 === 4)],
      ['IsConverted', ['converted'], (i) => flag(convertedTo(i) !== null)],
      [
        'ConvertedDate',
        ['converted_at'],
        (i) => day(convertedTo(i) === null ? null : dayAfter(450 + i)),
      ],
      [
        'ConvertedAccountId',
        ['converted_company'],
        (i) => {
          const at = convertedTo(i);
          return reference(
            'Account',
            at === null ? null : accountId(nth(PEOPLE, at).organisation ?? 0),
          );
        },
      ],
      [
        'ConvertedContactId',
        ['converted_contact'],
        (i) => {
          const at = convertedTo(i);
          return reference('Contact', at === null ? null : contactId(at));
        },
      ],
      [
        'ConvertedOpportunityId',
        ['converted_deal'],
        (i) => {
          const at = convertedTo(i);
          return reference('Opportunity', at === null ? null : opportunityId(at));
        },
      ],
      ['IsUnreadByOwner', null, (i) => (i % 4 === 1 ? '1' : '0')],
      ['OwnerId', ['assignee', 'ownerId'], (i) => owner(i + 2)],
      ...bookkeeping('salesforce leads'),
      lastActivity,
    ],
    {
      blanks: {
        FirstName: [7, 29],
        LastName: [7, 29],
        Email: [4, 19],
        Phone: [12, 33],
        OwnerId: [3, 17],
      },
    },
  );
}

// ---------- opportunities ----------

/** Open stages by `Sale.step`; none but the last two is the label of an option. */
const STAGES = ['Prospecting', 'Qualification', 'Needs Analysis', 'Proposal', 'Negotiation'];
const DEAL_TYPES = ['New Business', 'Existing Business'];
const NEXT_STEPS = ['Send the drawings', 'Book a site visit', 'Ask for the deposit'];

function opportunities(): ExportTable {
  const sale = (i: number) => nth(SALES, i);
  const stage = (i: number): Part => {
    const { state, step } = sale(i);
    if (state === 'lost') return { cell: 'Closed Lost', value: option('lost'), rank: 2 };
    if (state === 'won') {
      // A stage of the customer's own that counts as won.
      const word = i % 2 ? 'Closed Won' : 'Installed and paid';
      return { cell: word, value: i % 2 ? option('won') : newOption(word), rank: 2 };
    }
    const word = nth(STAGES, step);
    const same = word === 'Proposal' || word === 'Negotiation';
    return { cell: word, value: same ? option(word.toLowerCase()) : newOption(word), rank: 2 };
  };
  const decided = (yes: boolean, state: 'won' | 'lost', rank: number): Part => ({
    cell: yes ? '1' : '0',
    ...(yes && { value: option(state), rank }),
  });
  const dollars = SALES.flatMap(({ currency }, i) => (currency === 'USD' ? [i] : []));
  const open = SALES.findIndex(({ state }) => state === 'open');
  return table(
    'Opportunity',
    'opportunities',
    'deal',
    SALES.length,
    [
      ['Id', 'sourceId', (i) => opportunityId(i)],
      ['AccountId', ['company'], (i) => reference('Account', accountId(sale(i).organisation))],
      ['ContactId', ['contact'], (i) => reference('Contact', contactId(sale(i).person))],
      ['Name', ['name'], (i) => text(sale(i).name)],
      ['StageName', ['stage'], stage],
      ['IsWon', ['stage'], (i) => decided(sale(i).state === 'won', 'won', 0)],
      ['IsClosed', ['stage'], (i) => decided(sale(i).state !== 'open', 'lost', 1)],
      ['Amount', ['amount'], (i) => money(sale(i).amount, sale(i).currency)],
      ['CurrencyIsoCode', 'currency', (i) => sale(i).currency],
      ['Probability', ['probability'], (i) => number(probability(sale(i)))],
      ['CloseDate', ['expected_close'], (i) => day(sale(i).close)],
      ['Type', ['deal_type'], (i) => choice(i % 5 === 4 ? null : nth(DEAL_TYPES, i))],
      [
        'NextStep',
        ['next_step'],
        (i) => text(sale(i).state === 'open' ? nth(NEXT_STEPS, i) : null),
      ],
      ['LeadSource', ['lead_source'], (i) => choice(nth(SOURCES, i + 1))],
      ['TotalOpportunityQuantity', ['quantity'], (i) => number(i % 3 ? 1 + (i % 12) : null)],
      ['Description', ['description'], (i) => text(sale(i).text)],
      ['OwnerId', ['owner', 'ownerId'], (i) => owner(i)],
      ['ForecastCategory', null, (i) => forecast(sale(i))],
      ['ForecastCategoryName', null, (i) => forecast(sale(i))],
      [
        'ExpectedRevenue',
        null,
        (i) => String(Math.round((Number(amountText(sale(i))) * probability(sale(i))) / 100)),
      ],
      ['FiscalYear', null, (i) => sale(i).close.slice(0, 4)],
      ['FiscalQuarter', null, (i) => String(Math.ceil(Number(sale(i).close.slice(5, 7)) / 3))],
      ['CampaignId', null, (i) => (i % 4 === 1 ? id('701', i % 3) : null)],
      ['HasOpportunityLineItem', null, () => '0'],
      ['Pricebook2Id', null, (i) => (i % 3 ? id('01s', 0) : null)],
      ...bookkeeping('salesforce opportunities'),
      lastActivity,
    ],
    {
      blanks: {
        AccountId: [10, 34],
        ContactId: [21],
        Name: [11, 32],
        Amount: [8, 26],
        // Without a currency the amount is in that of the workspace: only where that is true.
        CurrencyIsoCode: dollars.slice(5, 9),
        CloseDate: [0, 16],
        StageName: [open],
        Description: [5, 25],
        OwnerId: [28],
      },
      broken: {
        Amount: [15, 'to be agreed', 'invalid_money'],
        CloseDate: [23, 'after Easter', 'invalid_date'],
      },
    },
  );
}
const probability = ({ state, step }: Sale) =>
  state === 'won' ? 100 : state === 'lost' ? 0 : (step + 1) * 15;
const forecast = ({ state }: Sale) =>
  state === 'won' ? 'Closed' : state === 'lost' ? 'Omitted' : 'Pipeline';

// ---------- tasks and notes ----------

/** What a task or a note is on: an account, a contact or an opportunity, by turns. */
const accountOfSale = (i: number) => accountId(nth(SALES, i).organisation);

const SUBJECTS = [
  'Call about the dates',
  'Send the offer',
  'Measure the rooms, all floors',
  'Order handles; check the colour',
  'Thank them for the visit',
];
const TASK_STATUS = [
  'Completed',
  'Not Started',
  'In Progress',
  'Waiting on someone else',
  'Deferred',
];
const PRIORITIES: [word: string, id: string][] = [
  ['High', 'high'],
  ['Normal', 'medium'],
  ['Low', 'low'],
];
const TASKS = 42;

function tasks(): ExportTable {
  const onSale = (i: number) => i % 2 === 0;
  const saleAt = (i: number) => (i * 5) % SALES.length;
  const done = (i: number) => nth(TASK_STATUS, i) === 'Completed';
  const call = (i: number) => i % 3 === 1;
  const recurs = (i: number) => i % 14 === 9;
  const recurrence = (header: string, cell: (i: number) => string): ColumnSpec => [
    header,
    null,
    (i) => (recurs(i) ? cell(i) : null),
  ];
  return table(
    'Task',
    'tasks',
    'task',
    TASKS,
    [
      ['Id', 'sourceId', (i) => taskId(i)],
      ['WhoId', ['contact'], (i) => reference('Contact', contactId(nth(SALES, saleAt(i)).person))],
      [
        'WhatId',
        ['deal', 'company'],
        (i) => {
          // An id of one of two objects: the plan links both, and one finds nothing.
          const key = onSale(i) ? opportunityId(saleAt(i)) : accountOfSale(saleAt(i));
          return {
            cell: key,
            value: (field: string): IntakeValue =>
              link(field === 'deal' ? 'Opportunity' : 'Account', key),
          };
        },
      ],
      ['AccountId', null, (i) => accountOfSale(saleAt(i))],
      ['Subject', ['title'], (i) => text(nth(SUBJECTS, i))],
      ['ActivityDate', ['due'], (i) => day(dayAfter(520 + ((i * 7) % 180)))],
      ['Status', ['status'], (i) => choice(nth(TASK_STATUS, i))],
      ['IsClosed', ['done'], (i) => flag(done(i))],
      [
        'Priority',
        ['priority'],
        (i) => {
          const [word, key] = nth(PRIORITIES, i);
          return { cell: word, value: option(key) };
        },
      ],
      ['IsHighPriority', null, (i) => (nth(PRIORITIES, i)[1] === 'high' ? '1' : '0')],
      [
        'Description',
        ['description'],
        (i) => text(i === 4 ? longNote(1) : nth(SHORT_NOTES, i + 3)),
      ],
      [
        'TaskSubtype',
        ['activity_type'],
        (i) => choice(call(i) ? 'Call' : nth(['Task', 'Email'], i)),
      ],
      [
        'CallType',
        ['call_direction'],
        (i) => choice(call(i) ? nth(['Inbound', 'Outbound'], i) : null),
      ],
      ['CallDurationInSeconds', ['call_seconds'], (i) => number(call(i) ? 45 + i * 13 : null)],
      [
        'CallDisposition',
        ['call_result'],
        (i) => text(call(i) ? nth(['Reached', 'Left a message'], i) : null),
      ],
      ['CallObject', null, (i) => (call(i) && i % 2 ? `call-${5000 + i}` : null)],
      [
        'ReminderDateTime',
        ['reminder'],
        (i) => moment(i % 4 === 1 ? instant(519 + ((i * 7) % 180), 450) : null),
      ],
      ['IsReminderSet', null, (i) => (i % 4 === 1 ? '1' : '0')],
      ['IsArchived', null, (i) => (i % 19 === 7 ? '1' : '0')],
      [
        'CompletedDateTime',
        ['completed_at'],
        (i) => moment(done(i) ? instant(500 + i, 610 + i) : null),
      ],
      ['IsRecurrence', null, (i) => (recurs(i) ? '1' : '0')],
      recurrence('RecurrenceActivityId', (i) => taskId(i)),
      recurrence('RecurrenceStartDateOnly', (i) => dayAfter(500 + i)),
      recurrence('RecurrenceEndDateOnly', (i) => dayAfter(700 + i)),
      recurrence('RecurrenceTimeZoneSidKey', () => 'Europe/Stockholm'),
      recurrence('RecurrenceType', () => 'RecursMonthly'),
      recurrence('RecurrenceInterval', () => '1'),
      recurrence('RecurrenceDayOfWeekMask', () => '2'),
      recurrence('RecurrenceDayOfMonth', () => '15'),
      recurrence('RecurrenceInstance', () => 'First'),
      recurrence('RecurrenceMonthOfYear', () => 'March'),
      recurrence('RecurrenceRegeneratedType', () => 'RecurrenceRegenerateAfterDueDate'),
      ['OwnerId', ['assignee', 'ownerId'], (i) => owner(i + 1)],
      ...bookkeeping('salesforce tasks'),
    ],
    {
      blanks: {
        WhoId: [3, 20],
        WhatId: [6],
        Subject: [7, 29],
        ActivityDate: [9, 24],
        Status: [13],
        Priority: [2, 17],
        Description: [1, 18],
        OwnerId: [36],
      },
    },
  );
}

const NOTES = 41;
const TITLES = ['Site visit', 'Phone call', 'Money', 'Access, keys', 'Next steps'];

function notes(): ExportTable {
  const parent = (i: number): Part => {
    const at = (i * 3) % SALES.length;
    const key = nth([accountOfSale(at), contactId(nth(SALES, at).person), opportunityId(at)], i);
    return {
      cell: key,
      // Which of the three it is, the plan cannot tell: each gets the key.
      value: (field: string): IntakeValue =>
        link({ company: 'Account', contact: 'Contact' }[field] ?? 'Opportunity', key),
    };
  };
  return table(
    'Note',
    'notes',
    'note',
    NOTES,
    [
      ['Id', 'sourceId', (i) => noteId(i)],
      ['ParentId', ['company', 'contact', 'deal'], parent],
      ['Title', ['body'], (i) => text(nth(TITLES, i))],
      ['Body', ['body'], (i) => text(i % 9 === 4 ? longNote(i) : nth(SHORT_NOTES, i + 1))],
      ['IsPrivate', ['private'], (i) => flag(i % 6 === 5)],
      ['OwnerId', ['author', 'ownerId'], (i) => owner(i + 2)],
      ...bookkeeping('salesforce notes'),
    ],
    { blanks: { ParentId: [14], Title: [8, 22], Body: [8, 31], OwnerId: [11] } },
  );
}

// ---------- the tables that give no records ----------

/** A table left out: columns side by side with the cells. */
function leftOut(
  name: string,
  profileTable: string,
  columns: [header: string, cell: (i: number) => Cell][],
): ExportTable {
  return otherTable(
    { file: ZIP, name, profileTable },
    columns.map(([header]) => header),
    Array.from({ length: 12 }, (_, i) => columns.map(([, cell]) => cell(i))),
  );
}

function users(): ExportTable {
  const all = [
    ...STAFF.map(({ name, email }, i) => {
      const [first = '', last = ''] = name.split(' ');
      return { first, last, email, phone: nth(PEOPLE, i * 3).mobile };
    }),
    ...FORMER_STAFF,
  ];
  const user = (i: number) => nth(all, i);
  return leftOut('User', 'users', [
    ['Id', (i) => userId(i)],
    ['Username', (i) => user(i).email],
    ['FirstName', (i) => user(i).first],
    ['LastName', (i) => user(i).last],
    ['Email', (i) => user(i).email],
    ['Phone', (i) => phoneText(user(i).phone, 'international')],
    ['Title', (i) => (i < STAFF.length ? 'Sales' : null)],
    ['IsActive', (i) => (i < STAFF.length ? '1' : '0')],
    ['TimeZoneSidKey', () => 'Europe/Stockholm'],
  ]);
}

const cases = (): ExportTable =>
  leftOut('Case', 'cases', [
    ['Id', (i) => id('500', i)],
    ['CaseNumber', (i) => String(1000 + i).padStart(8, '0')],
    ['ContactId', (i) => contactId(i)],
    ['AccountId', (i) => accountId(i)],
    ['Status', (i) => nth(['New', 'Working', 'Closed'], i)],
    ['Subject', (i) => nth(['Door sticks', 'Invoice went to the old address', 'Tap drips'], i)],
    ['Priority', (i) => nth(['Low', 'Medium', 'High'], i)],
    ['Description', (i) => (i % 4 ? nth(SHORT_NOTES, i) : null)],
    ['OwnerId', (i) => userId(i % STAFF.length)],
  ]);

const events = (): ExportTable =>
  leftOut('Event', 'events', [
    ['Id', (i) => id('00U', i)],
    ['WhoId', (i) => contactId(i * 2)],
    ['WhatId', (i) => accountId(i)],
    ['Subject', (i) => nth(['Visit', 'Kitchen meeting', 'Handover'], i)],
    ['Location', (i) => (i % 3 ? nth(ORGANISATIONS, i).city : null)],
    ['StartDateTime', (i) => moment(instant(540 + i, 540)).cell],
    ['EndDateTime', (i) => moment(instant(540 + i, 600)).cell],
    ['Description', (i) => (i % 2 ? nth(SHORT_NOTES, i + 2) : null)],
    ['OwnerId', (i) => userId(i % STAFF.length)],
  ]);

// ---------- the export ----------

export function salesforce(): VendorExport {
  const tables = [
    accounts(),
    contacts(),
    leads(),
    opportunities(),
    tasks(),
    notes(),
    users(),
    cases(),
    events(),
  ];
  return {
    id: 'salesforce',
    profile: 'salesforce',
    language: 'en',
    files: [
      {
        name: ZIP,
        content: zipped(tables.map((made) => [`${made.name}.csv`, utf8(quotedCsv(made))])),
      },
    ],
    tables,
  };
}
