// The data backup of Zoho CRM (docs/design/part-40-vendors/zoho-crm.md, 2.3 and 2.4): one zip with
// one CSV a module, the field labels as headers, a link as an id column (`.id`) beside a name
// column, dates and times on the clock of the account. Ids are written with and without `zcrm_`,
// the same on both sides of a link. Which headers come from memory stands in the README of
// `templates/crm/intake`.

import type { Cell, IntakeValue } from '../../../../../packages/intake/src/index.ts';
import { zipped } from '../../../../../packages/intake-files/test/make/archive.ts';
import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { ExportTable, VendorExport } from '../types.ts';
import { csv, leadStatus, link, newOption, option, otherTable, recordTable } from './frame.ts';
import {
  amountText,
  dayAfter,
  generator,
  longNote,
  nth,
  ORGANISATIONS,
  PEOPLE,
  PROSPECTS,
  phoneText,
  SALES,
  type Sale,
  SHORT_NOTES,
  STAFF,
  wallTime,
  ZONE,
} from './people.ts';
import { assemble, type Changes, type ColumnSpec, type Part } from './salesforce.ts';

const ZIP = 'Data_001.zip';

/** 19 digits, as many as an id of 64 bits has. */
const number19 = (kind: number, i: number) => `4876876000${kind}${String(100_000 + i * 7)}0`;
// Accounts and contacts were exported with the prefix, the others without it.
const accountId = (i: number) => `zcrm_${number19(10, i)}`;
const contactId = (i: number) => `zcrm_${number19(20, i)}`;
const leadId = (i: number) => number19(30, i);
const dealId = (i: number) => number19(40, i);
const taskId = (i: number) => number19(50, i);
const noteId = (i: number) => number19(60, i);
const userId = (i: number) => number19(90, i % STAFF.length);

// ---------- cells ----------

const text = (value: string | null): Part => ({ cell: value, value: value ?? '' });
const choice = (word: string | null): Part => ({ cell: word, value: newOption(word ?? '') });
const number = (value: number | null): Part => ({
  cell: value === null ? null : String(value),
  value: value ?? 0,
});
const flag = (yes: boolean): Part => ({ cell: String(yes), value: yes });
const reference = (object: string, key: string | null): Part => ({
  cell: key,
  value: link(object, key ?? ''),
});
const day = (value: string | null): Part => ({ cell: value, value: value ?? '' });
/** What the clock of the account shows, `YYYY-MM-DD HH:mm:ss`, at an instant. */
const clock = (instant: string) => `${wallTime(instant, ZONE)}:00`;
const moment = (instant: string | null): Part =>
  instant === null ? { cell: null } : { cell: clock(instant), value: instant };
/** A day field filled from a date and time: its day on the clock of the account. */
const dayOf = (instant: string): Part => ({
  cell: clock(instant),
  value: clock(instant).slice(0, 10),
});
/** An instant of a working day. */
const instant = (days: number, minutes: number) =>
  `${dayAfter(days)}T${new Date((420 + (minutes % 480)) * 60_000).toISOString().slice(11, 19)}.000Z`;
const phone = (e164: string, i: number): Part => ({
  cell: phoneText(e164, e164.startsWith('+1') && i % 3 ? 'dashes' : 'international'),
  value: e164,
});
function money(minor: number | null, currency: Sale['currency'] = 'USD'): Part {
  if (minor === null) return { cell: null };
  return { cell: amountText({ amount: minor, currency }), value: { amount: minor, currency } };
}
const owner = (i: number): Part => ({
  cell: userId(i),
  value: { user: { by: 'sourceId', key: userId(i) } },
});
const email = (value: string): Part => ({ cell: value, value });
/** Tags in one cell, joined by a comma; `same`: words that are an option of the template. */
function tags(words: string[], same: Record<string, string> = {}): Part {
  if (words.length === 0) return { cell: null };
  const options = words.map((word) => {
    const optionId = same[word];
    return optionId === undefined ? { newOption: word } : { optionId };
  });
  return { cell: words.join(','), value: { options } };
}
const TAGS = [['Key account'], [], ['Customer', 'Autumn fair'], [], ['VIP'], []];
const CONTACT_TAGS = { Customer: 'customer', VIP: 'vip' };

/** The columns of the old system's own, around the owner of a record. */
function bookkeeping(seed: string): ColumnSpec[] {
  const next = generator(seed);
  const made = Array.from({ length: 60 }, () => Math.floor(next() * 400));
  const at = (days: number, i: number) => clock(instant(nth(made, i) + days, i * 37));
  const name = (i: number) => nth(STAFF, i).name;
  return [
    ['Created By.id', null, (i) => userId(i)],
    ['Created By', null, (i) => name(i)],
    ['Modified By.id', null, (i) => userId(i + 1)],
    ['Modified By', null, (i) => name(i + 1)],
    ['Created Time', null, (i) => at(0, i)],
    ['Modified Time', null, (i) => at(40, i)],
  ];
}
/** The owner by id, with the name beside it. */
const owned = (header: string, keys: string[], offset: number, seed: string): ColumnSpec[] => [
  [`${header}.id`, [...keys, 'ownerId'], (i) => owner(i + offset)],
  [header, null, (i) => nth(STAFF, i + offset).name],
  ...bookkeeping(seed),
];
const lastActivity: ColumnSpec = [
  'Last Activity Time',
  ['last_activity'],
  (i) => dayOf(instant(500 + ((i * 11) % 140), i * 53)),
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
const ACCOUNT_TYPES = ['Customer', 'Prospect', 'Reseller', 'Supplier'];
const RATINGS = ['Active', 'Acquired', 'Market Failed'];
const OWNERSHIPS = ['Private', 'Public', 'Partnership'];
const SOURCES = ['Advertisement', 'Cold Call', 'Web Download', 'Trade Show', 'External Referral'];

/** The words of an address of the organisation, only where `has` says so. */
const addressColumns = (
  key: string,
  headers: [string, string, string, string, string],
  of: (i: number) => (typeof ORGANISATIONS)[number] | null,
  has: (i: number) => boolean,
  street: (i: number) => string | null,
): ColumnSpec[] => {
  const parts = [
    street,
    (i: number) => of(i)?.city ?? null,
    (i: number) => of(i)?.state ?? null,
    (i: number) => of(i)?.postalCode ?? null,
    (i: number) => of(i)?.country ?? null,
  ];
  return headers.map((header, c) => [
    header,
    [key],
    (i) => text(has(i) ? (parts[c]?.(i) ?? null) : null),
  ]);
};

function accounts(): ExportTable {
  const org = (i: number) => nth(ORGANISATIONS, i);
  const next = generator('zoho revenue');
  const revenue = ORGANISATIONS.map(() => Math.floor(next() * 900 + 100) * 1000);
  const industry = (i: number): Part => {
    const word = org(i).industry;
    const known = INDUSTRY_OPTIONS[word];
    return { cell: word, value: known === undefined ? newOption(word) : option(known) };
  };
  const parent = (i: number) => (i % 6 === 5 ? i - 4 : null);
  return table(
    'Accounts_001',
    'accounts',
    'company',
    ORGANISATIONS.length,
    [
      ['Record Id', 'sourceId', (i) => accountId(i)],
      ...owned('Account Owner', ['owner'], 1, 'zoho accounts'),
      lastActivity,
      ['Tag', ['tags'], (i) => tags(nth(TAGS, i))],
      [
        'Description',
        ['description'],
        (i) => text(i === 8 ? longNote(3) : i % 4 === 2 ? nth(SHORT_NOTES, i) : null),
      ],
      ['Rating', ['rating'], (i) => choice(nth(RATINGS, i))],
      ['Account Name', ['name'], (i) => text(org(i).name)],
      ['Phone', ['phone'], (i) => phone(org(i).phone, i)],
      ['Account Site', ['site'], (i) => text(i % 4 === 1 ? `${org(i).city} office` : null)],
      ['Fax', ['fax'], (i) => phone(nth(PEOPLE, i + 9).phone, i + 1)],
      [
        'Parent Account.id',
        ['parent_company'],
        (i) => {
          const at = parent(i);
          return reference('Accounts_001', at === null ? null : accountId(at));
        },
      ],
      [
        'Parent Account',
        null,
        (i) => {
          const at = parent(i);
          return at === null ? null : org(at).name;
        },
      ],
      [
        'Website',
        ['website'],
        (i) => ({ cell: `www.${org(i).domain}`, value: `https://www.${org(i).domain}` }),
      ],
      ['Account Number', ['account_number'], (i) => text(`AC-${1001 + i}`)],
      [
        'Ticker Symbol',
        ['ticker_symbol'],
        (i) => text(i % 7 === 2 ? org(i).name.slice(0, 4).toUpperCase() : null),
      ],
      ['Account Type', ['company_type'], (i) => choice(nth(ACCOUNT_TYPES, i))],
      ['Ownership', ['ownership'], (i) => choice(nth(OWNERSHIPS, i))],
      ['Industry', ['industry'], industry],
      ['Employees', ['employees'], (i) => number(org(i).staff)],
      ['Annual Revenue', ['annual_revenue'], (i) => money((revenue[i] ?? 0) * 100)],
      ['SIC Code', ['industry_detail'], (i) => text(i % 2 ? String(1500 + i * 3) : null)],
      ...addressColumns(
        'address',
        ['Billing Street', 'Billing City', 'Billing State', 'Billing Code', 'Billing Country'],
        org,
        () => true,
        (i) => org(i).street,
      ),
      ...addressColumns(
        'shipping_address',
        ['Shipping Street', 'Shipping City', 'Shipping State', 'Shipping Code', 'Shipping Country'],
        org,
        (i) => i % 3 === 1,
        (i) => `Dock ${i + 2}`,
      ),
      ['Last Site Visit', 'own', (i) => (i % 3 === 2 ? null : clock(instant(430 + i, i * 41)))],
    ],
    { blanks: { 'Account Name': [28], 'Account Owner.id': [19], Phone: [9, 37] } },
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
  const fullName = (i: number) => `${person(i).first} ${person(i).last}`;
  const reportsTo = (i: number) => (i % 4 === 3 ? i - 3 : null);
  const assistant = (i: number) => (i % 5 === 1 ? nth(PROSPECTS, i) : null);
  /** A handle without a dot, so that nothing looks like a domain. */
  const handle = (i: number) => person(i).email.replace(/@.*/, '').replaceAll('.', '-');
  return table(
    'Contacts_001',
    'contacts',
    'contact',
    PEOPLE.length,
    [
      ['Record Id', 'sourceId', (i) => contactId(i)],
      ...owned('Contact Owner', ['owner'], 0, 'zoho contacts'),
      lastActivity,
      ['Tag', ['tags'], (i) => tags(nth(TAGS, i + 2), CONTACT_TAGS)],
      [
        'Description',
        ['notes'],
        (i) => text(i % 13 === 6 ? longNote(i) : i % 3 === 1 ? nth(SHORT_NOTES, i) : null),
      ],
      ['Lead Source', ['lead_source'], (i) => choice(nth(SOURCES, i))],
      ['First Name', ['first_name'], (i) => text(person(i).first)],
      ['Last Name', ['last_name'], (i) => text(person(i).last)],
      [
        'Account Name.id',
        ['company'],
        (i) => {
          const at = person(i).organisation;
          return reference('Accounts_001', at === null ? null : accountId(at));
        },
      ],
      ['Account Name', null, (i) => employer(i)?.name ?? null],
      ['Vendor Name', ['vendor'], (i) => text(i % 9 === 3 ? nth(ORGANISATIONS, i + 4).name : null)],
      ['Vendor Name.id', null, (i) => (i % 9 === 3 ? number19(70, i) : null)],
      ['Email', ['email'], (i) => email(person(i).email)],
      [
        'Secondary Email',
        ['email_2'],
        (i) => (i % 5 === 2 ? email(`${handle(i)}@example.org`) : null),
      ],
      ['Title', ['job_title'], (i) => text(person(i).title)],
      ['Department', ['department'], (i) => text(nth(DEPARTMENTS, i))],
      ['Phone', ['phone'], (i) => phone(person(i).phone, i)],
      ['Home Phone', ['home_phone'], (i) => phone(nth(PEOPLE, i + 11).mobile, i)],
      ['Other Phone', ['other_phone'], (i) => phone(nth(PEOPLE, i + 19).phone, i + 2)],
      ['Fax', ['fax'], (i) => phone(nth(PEOPLE, i + 23).phone, i + 1)],
      ['Mobile', ['mobile_phone'], (i) => phone(person(i).mobile, i + 1)],
      ['Date of Birth', null, (i) => (i % 3 === 0 ? dayAfter(-9000 - i * 211) : null)],
      [
        'Assistant',
        ['assistant'],
        (i) => {
          const found = assistant(i);
          return text(found && `${found.first} ${found.last}`);
        },
      ],
      [
        'Asst Phone',
        ['assistant_phone'],
        (i) => {
          const found = assistant(i);
          return found ? phone(found.phone, i) : null;
        },
      ],
      ['Email Opt Out', ['email_opt_out'], (i) => flag(i % 9 === 2)],
      ['Skype ID', ['skype'], (i) => text(i % 4 === 0 ? handle(i) : null)],
      ['Salutation', ['salutation'], (i) => text(nth(SALUTATIONS, i))],
      ['Twitter', ['twitter'], (i) => text(i % 6 === 1 ? `@${handle(i)}` : null)],
      [
        'Reporting To.id',
        ['reports_to'],
        (i) => {
          const at = reportsTo(i);
          return reference('Contacts_001', at === null ? null : contactId(at));
        },
      ],
      [
        'Reporting To',
        null,
        (i) => {
          const at = reportsTo(i);
          return at === null ? null : fullName(at);
        },
      ],
      ...addressColumns(
        'address',
        ['Mailing Street', 'Mailing City', 'Mailing State', 'Mailing Zip', 'Mailing Country'],
        employer,
        () => true,
        (i) => employer(i)?.street ?? null,
      ),
      ...addressColumns(
        'other_address',
        ['Other Street', 'Other City', 'Other State', 'Other Zip', 'Other Country'],
        employer,
        (i) => i % 4 === 1,
        (i) => `${i + 4} Alder Row`,
      ),
    ],
    {
      blanks: {
        'Last Name': [6, 25],
        'First Name': [9],
        Email: [4, 17],
        Phone: [8, 31],
        Mobile: [0, 13, 40],
        'Contact Owner.id': [10, 27],
      },
      broken: {
        Email: [16, 'britt-marie(at)example.com', 'invalid_email'],
        Phone: [21, '555-01', 'invalid_phone'],
      },
    },
  );
}

// ---------- leads ----------

const LEAD_STATUSES = ['Not Contacted', 'Attempted to Contact', 'Contact in Future', 'Junk Lead'];
/** What the words mean in the template; none of its options means one of the other two. */
const LEAD_OPTIONS = { 'Not Contacted': 'new', 'Junk Lead': 'not_a_fit' };
const LEADS = 42;

function leads(): ExportTable {
  const person = (i: number) => nth(PROSPECTS, i + 4);
  const employer = (i: number) => nth(ORGANISATIONS, person(i).organisation ?? 0);
  const next = generator('zoho leads');
  const revenue = Array.from({ length: LEADS }, () => Math.floor(next() * 500 + 50) * 1000);
  const handle = (i: number) => person(i).email.replace(/@.*/, '').replaceAll('.', '-');
  return table(
    'Leads_001',
    'leads',
    'lead',
    LEADS,
    [
      ['Record Id', 'sourceId', (i) => leadId(i)],
      ...owned('Lead Owner', ['assignee'], 2, 'zoho leads'),
      lastActivity,
      ['Tag', ['tags'], (i) => tags(nth(TAGS, i))],
      ['Description', ['description'], (i) => text(i === 3 ? longNote(5) : nth(SHORT_NOTES, i))],
      ['Company', ['company_name'], (i) => text(employer(i).name)],
      ['First Name', ['name'], (i) => text(person(i).first)],
      ['Last Name', ['name'], (i) => text(person(i).last)],
      ['Title', ['job_title'], (i) => text(person(i).title)],
      ['Email', ['email'], (i) => email(person(i).email)],
      [
        'Secondary Email',
        ['email_2'],
        (i) => (i % 5 === 3 ? email(`${handle(i)}@example.net`) : null),
      ],
      ['Phone', ['phone'], (i) => phone(person(i).phone, i)],
      ['Fax', ['fax'], (i) => phone(nth(PEOPLE, i + 5).phone, i + 2)],
      ['Mobile', ['mobile_phone'], (i) => phone(person(i).mobile, i + 1)],
      [
        'Website',
        ['website'],
        (i) => ({ cell: employer(i).domain, value: `https://${employer(i).domain}` }),
      ],
      ['Lead Source', ['source'], (i) => choice(nth(SOURCES, i))],
      [
        'Lead Status',
        ['status', 'old_status'],
        (i) => {
          const word = nth(LEAD_STATUSES, i);
          return { cell: word, ...leadStatus(LEAD_OPTIONS, word) };
        },
      ],
      ['Industry', ['industry'], (i) => choice(employer(i).industry)],
      ['No. of Employees', ['employees'], (i) => number(employer(i).staff)],
      ['Annual Revenue', ['annual_revenue'], (i) => money((revenue[i] ?? 0) * 100)],
      ['Rating', ['rating'], (i) => choice(nth(RATINGS, i))],
      ['Email Opt Out', ['email_opt_out'], (i) => flag(i % 8 === 3)],
      ['Skype ID', ['skype'], (i) => text(i % 4 === 0 ? handle(i) : null)],
      ['Salutation', ['salutation'], (i) => text(nth(SALUTATIONS, i + 1))],
      ['Twitter', ['twitter'], (i) => text(i % 6 === 1 ? `@${handle(i)}` : null)],
      ...addressColumns(
        'address',
        ['Street', 'City', 'State', 'Zip Code', 'Country'],
        employer,
        () => true,
        (i) => employer(i).street,
      ),
    ],
    {
      blanks: {
        'First Name': [7, 29],
        'Last Name': [7, 29],
        Email: [4, 19],
        Phone: [12, 33],
        'Lead Owner.id': [3, 17],
      },
    },
  );
}

// ---------- deals ----------

/** Open stages by `Sale.step`; `Negotiation` alone is the label of an option. */
const STAGES = [
  'Qualification',
  'Needs Analysis',
  'Value Proposition',
  'Waiting for the bank',
  'Negotiation',
];
const DEAL_TYPES = ['New Business', 'Existing Business'];
const PIPELINES = ['Standard', 'Service contracts'];
const NEXT_STEPS = ['Send the drawings', 'Book a site visit', 'Ask for the deposit'];

function deals(): ExportTable {
  const sale = (i: number) => nth(SALES, i);
  const stage = (i: number): Part => {
    const { state, step } = sale(i);
    if (state !== 'open')
      return { cell: state === 'won' ? 'Closed Won' : 'Closed Lost', value: option(state) };
    const word = nth(STAGES, step);
    return { cell: word, value: word === 'Negotiation' ? option('negotiation') : newOption(word) };
  };
  const probability = ({ state, step }: Sale) =>
    state === 'won' ? 100 : state === 'lost' ? 0 : (step + 1) * 15;
  const organisation = (i: number) => nth(ORGANISATIONS, sale(i).organisation).name;
  const person = (i: number) => nth(PEOPLE, sale(i).person);
  const dollars = SALES.flatMap(({ currency }, i) => (currency === 'USD' ? [i] : []));
  return table(
    'Deals_001',
    'deals',
    'deal',
    SALES.length,
    [
      ['Record Id', 'sourceId', (i) => dealId(i)],
      ...owned('Deal Owner', ['owner'], 0, 'zoho deals'),
      lastActivity,
      ['Tag', ['tags'], (i) => tags(nth(TAGS, i + 1))],
      ['Description', ['description'], (i) => text(sale(i).text)],
      ['Amount', ['amount'], (i) => money(sale(i).amount, sale(i).currency)],
      ['Currency', 'currency', (i) => sale(i).currency],
      ['Deal Name', ['name'], (i) => text(sale(i).name)],
      ['Closing Date', ['expected_close'], (i) => day(sale(i).close)],
      [
        'Account Name.id',
        ['company'],
        (i) => reference('Accounts_001', accountId(sale(i).organisation)),
      ],
      ['Account Name', null, organisation],
      ['Contact Name.id', ['contact'], (i) => reference('Contacts_001', contactId(sale(i).person))],
      ['Contact Name', null, (i) => `${person(i).first} ${person(i).last}`],
      ['Stage', ['stage'], stage],
      ['Type', ['deal_type'], (i) => choice(i % 5 === 4 ? null : nth(DEAL_TYPES, i))],
      ['Probability (%)', ['probability'], (i) => number(probability(sale(i)))],
      [
        'Next Step',
        ['next_step'],
        (i) => text(sale(i).state === 'open' ? nth(NEXT_STEPS, i) : null),
      ],
      [
        'Expected Revenue',
        null,
        (i) => String(Math.round((Number(amountText(sale(i))) * probability(sale(i))) / 100)),
      ],
      ['Lead Source', ['lead_source'], (i) => choice(nth(SOURCES, i + 1))],
      ['Campaign Source', ['campaign'], (i) => text(i % 4 === 1 ? 'Spring fair' : null)],
      ['Campaign Source.id', null, (i) => (i % 4 === 1 ? number19(80, i % 3) : null)],
      ['Pipeline', ['pipeline'], (i) => choice(nth(PIPELINES, i % 3 === 1 ? 1 : 0))],
      ['Reason For Loss', ['lost_reason'], (i) => text(sale(i).lostBecause)],
      ['Overall Sales Duration', null, (i) => String(20 + i)],
      ['Sales Cycle Duration', null, (i) => String(12 + i)],
    ],
    {
      blanks: {
        'Account Name.id': [10, 34],
        'Account Name': [10, 34],
        'Contact Name.id': [21],
        'Contact Name': [21],
        'Deal Name': [11, 32],
        Amount: [8, 26],
        // Without a currency the amount is in that of the workspace: only where that is true.
        Currency: dollars.slice(5, 9),
        'Closing Date': [0, 16],
        Stage: [20],
        Description: [5, 25],
        'Deal Owner.id': [28],
      },
      broken: {
        Amount: [15, 'to be agreed', 'invalid_money'],
        'Closing Date': [23, 'after Easter', 'invalid_date'],
      },
    },
  );
}

// ---------- tasks and notes ----------

const SUBJECTS = [
  'Call about the dates',
  'Send the offer',
  'Measure the rooms, all floors',
  'Order handles; check the colour',
  'Thank them for the visit',
];
const TASK_STATUS = ['Completed', 'Not Started', 'In Progress', 'Waiting for input', 'Deferred'];
const PRIORITIES: [word: string, id: string][] = [
  ['High', 'high'],
  ['Highest', 'high'],
  ['Normal', 'medium'],
  ['Low', 'low'],
  ['Lowest', 'low'],
];
const TASKS = 41;

function tasks(): ExportTable {
  const saleAt = (i: number) => (i * 5) % SALES.length;
  const sale = (i: number) => nth(SALES, saleAt(i));
  const onSale = (i: number) => i % 2 === 0;
  const done = (i: number) => nth(TASK_STATUS, i) === 'Completed';
  return table(
    'Tasks_001',
    'tasks',
    'task',
    TASKS,
    [
      ['Record Id', 'sourceId', (i) => taskId(i)],
      ...owned('Task Owner', ['assignee'], 1, 'zoho tasks'),
      ['Last Activity Time', null, (i) => clock(instant(520 + i, i * 29))],
      ['Tag', ['tags'], (i) => tags(nth(TAGS, i + 3))],
      [
        'Description',
        ['description'],
        (i) => text(i === 4 ? longNote(1) : nth(SHORT_NOTES, i + 3)),
      ],
      ['Subject', ['title'], (i) => text(nth(SUBJECTS, i))],
      ['Due Date', ['due'], (i) => day(dayAfter(520 + ((i * 7) % 180)))],
      ['Contact Name.id', ['contact'], (i) => reference('Contacts_001', contactId(sale(i).person))],
      [
        'Contact Name',
        null,
        (i) => `${nth(PEOPLE, sale(i).person).first} ${nth(PEOPLE, sale(i).person).last}`,
      ],
      [
        'Related To.id',
        ['deal', 'company'],
        (i) => {
          // An id of one of two modules: the plan links both, and one finds nothing.
          const key = onSale(i) ? dealId(saleAt(i)) : accountId(sale(i).organisation);
          return {
            cell: key,
            value: (field: string): IntakeValue =>
              link(field === 'deal' ? 'Deals_001' : 'Accounts_001', key),
          };
        },
      ],
      [
        'Related To',
        null,
        (i) => (onSale(i) ? sale(i).name : nth(ORGANISATIONS, sale(i).organisation).name),
      ],
      [
        'Status',
        ['done', 'status'],
        (i) => {
          const word = nth(TASK_STATUS, i);
          return {
            cell: word,
            value: (field: string): IntakeValue => (field === 'done' ? done(i) : newOption(word)),
          };
        },
      ],
      [
        'Priority',
        ['priority'],
        (i) => {
          const [word, key] = nth(PRIORITIES, i);
          return { cell: word, value: option(key) };
        },
      ],
      ['Closed Time', ['completed_at'], (i) => moment(done(i) ? instant(500 + i, i * 31) : null)],
    ],
    {
      blanks: {
        'Contact Name.id': [3, 20],
        'Contact Name': [3, 20],
        'Related To.id': [6],
        'Related To': [6],
        Subject: [7, 29],
        'Due Date': [9, 24],
        Status: [13],
        Priority: [2, 17],
        Description: [1, 18],
        'Task Owner.id': [36],
      },
    },
  );
}

const NOTES = 41;
const TITLES = ['Site visit', 'Phone call', 'Money', 'Access, keys', 'Next steps'];

function notes(): ExportTable {
  const parent = (i: number): Part => {
    const at = (i * 3) % SALES.length;
    const key = nth(
      [accountId(nth(SALES, at).organisation), contactId(nth(SALES, at).person), dealId(at)],
      i,
    );
    // Which of the three it is, the plan cannot tell: each gets the key.
    const modules: Record<string, string> = { company: 'Accounts_001', contact: 'Contacts_001' };
    return {
      cell: key,
      value: (field: string): IntakeValue => link(modules[field] ?? 'Deals_001', key),
    };
  };
  return table(
    'Notes_001',
    'notes',
    'note',
    NOTES,
    [
      ['Record Id', 'sourceId', (i) => noteId(i)],
      ...owned('Note Owner', ['author'], 2, 'zoho notes'),
      ['Note Title', ['body'], (i) => text(nth(TITLES, i))],
      ['Note Content', ['body'], (i) => text(i % 9 === 4 ? longNote(i) : nth(SHORT_NOTES, i + 1))],
      ['Parent ID', ['company', 'contact', 'deal'], parent],
    ],
    {
      blanks: {
        'Parent ID': [14],
        'Note Title': [8, 22],
        'Note Content': [8, 31],
        'Note Owner.id': [11],
      },
    },
  );
}

// ---------- the table that gives no records ----------

function calls(): ExportTable {
  const columns: [header: string, cell: (i: number) => Cell][] = [
    ['Record Id', (i) => number19(95, i)],
    ['Call Owner.id', (i) => userId(i)],
    ['Call Owner', (i) => nth(STAFF, i).name],
    ['Subject', (i) => nth(['Asked about the dates', 'Price question', 'No answer'], i)],
    ['Call Type', (i) => nth(['Inbound', 'Outbound', 'Missed'], i)],
    ['Call Start Time', (i) => clock(instant(540 + i, i * 61))],
    ['Call Duration', (i) => (i % 3 === 2 ? null : `0${i % 9}:1${i % 6}`)],
    ['Contact Name.id', (i) => contactId(i)],
    ['Contact Name', (i) => `${nth(PEOPLE, i).first} ${nth(PEOPLE, i).last}`],
    ['Related To.id', (i) => (i % 2 ? accountId(i) : null)],
    ['Related To', (i) => (i % 2 ? nth(ORGANISATIONS, i).name : null)],
    ['Call Result', (i) => (i % 4 ? nth(SHORT_NOTES, i) : null)],
  ];
  return otherTable(
    { file: ZIP, name: 'Calls_001', profileTable: 'calls' },
    columns.map(([header]) => header),
    Array.from({ length: 12 }, (_, i) => columns.map(([, cell]) => cell(i))),
  );
}

// ---------- the export ----------

export function zohoCrm(): VendorExport {
  const tables = [accounts(), contacts(), leads(), deals(), tasks(), notes(), calls()];
  return {
    id: 'zoho-crm',
    profile: 'zoho-crm',
    language: 'en',
    files: [
      {
        name: ZIP,
        content: zipped(tables.map((made) => [`${made.name}.csv`, utf8(csv(made))])),
      },
    ],
    tables,
  };
}
