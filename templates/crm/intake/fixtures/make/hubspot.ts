// Exports as HubSpot writes them (docs/design/part-40-vendors/hubspot.md, 2.2 to 2.4): one CSV an
// object, `Record ID` first, the other properties by the alphabet, the associations last. Which
// headers come from memory stands in the README of `templates/crm/intake`.

import type { Cell, IntakeValue } from '../../../../../packages/intake/src/index.ts';
import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { ExportColumn, VendorExport } from '../types.ts';
import {
  blank,
  csv,
  type Draft,
  draft,
  joinedAddress,
  otherTable,
  recordTable,
  rowAt,
  unreadable,
} from './frame.ts';
import {
  dayAfter,
  generator,
  nth,
  ORGANISATIONS,
  PEOPLE,
  type PhoneStyle,
  phoneText,
  SALES,
  type Sale,
  STAFF,
  wallTime,
} from './people.ts';

const ZONE = 'Europe/Stockholm';

const CONTACTS = 'hubspot-crm-exports-all-contacts-2025-03-14';
const COMPANIES = 'hubspot-crm-exports-all-companies-2025-03-14';
const DEALS = 'hubspot-crm-exports-all-deals-2025-03-14';
const TASKS = 'hubspot-crm-exports-all-tasks-2025-03-14';
const TICKETS = 'hubspot-crm-exports-all-tickets-2025-03-14';
const OWN_SHEET = 'van-service-log';

// One range of ids for each object; the steps leave gaps, as deleted records do.
const contactId = (i: number) => String(60_211_734_051 + i * 37);
const companyId = (i: number) => String(18_844_120_907 + i * 53);
const dealId = (i: number) => String(29_120_348_116 + i * 41);
const taskId = (i: number) => String(74_471_092_833 + i * 29);
const ticketId = (i: number) => String(33_905_518_240 + i * 61);

const link = (object: string, key: string): IntakeValue => ({ reference: { object, key } });
const option = (optionId: string): IntakeValue => ({ option: { optionId } });
const newOption = (word: string): IntakeValue => ({ option: { newOption: word } });

/** The owner of a record: the field of the template and the system's own owner. */
const ownedBy = (field: string, i: number): Draft['values'] => {
  const user: IntakeValue = { user: { by: 'email', key: nth(STAFF, i).email } };
  return { [field]: user, ownerId: user };
};

/** `Record ID` first, then the properties by the alphabet, then the associations. */
function inOrder(columns: Record<string, ExportColumn['to']>): ExportColumn[] {
  const place = (header: string) =>
    header === 'Record ID' ? 0 : header.startsWith('Associated ') ? 2 : 1;
  const key = ({ header }: ExportColumn) => `${place(header)}${header.toLowerCase()}`;
  return Object.entries(columns)
    .map(([header, to]) => ({ header, to }))
    .sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

/** When a record was made, on the clock of the account. */
function createdAt(seed: string): () => string {
  const next = generator(seed);
  return () =>
    wallTime(
      new Date(Date.UTC(2023, 1, 1) + Math.floor(next() * 500 * 1440) * 60_000).toISOString(),
      ZONE,
    );
}

// ---------- contacts ----------

const CONTACT_COLUMNS = inOrder({
  'Record ID': 'sourceId',
  City: ['address'],
  'Company name': ['company_name'],
  'Contact owner': ['owner', 'ownerId'],
  'Country/Region': ['address'],
  'Create date': null,
  Email: ['email'],
  'First name': ['first_name'],
  'Job title': ['job_title'],
  'Last contacted': ['last_contacted'],
  'Last name': ['last_name'],
  'Lead status': null,
  'Lifecycle stage': ['lifecycle_stage'],
  'Loyalty card no': null,
  'Mobile phone number': ['mobile_phone'],
  'Phone number': ['phone'],
  'Postal code': ['address'],
  'State/Region': ['address'],
  'Street address': ['address'],
  'Associated Company': null,
  'Associated Company IDs': ['company'],
});
const LIFECYCLE = [
  'Lead',
  'Customer',
  'Marketing Qualified Lead',
  'Opportunity',
  'Subscriber',
  'Customer',
  'Evangelist',
];
const LEAD_STATUS = ['New', 'Open', 'In Progress', 'Connected'];
const PHONE_STYLES: PhoneStyle[] = ['dashes', 'brackets', 'international', 'dashes'];
/** National for an American number, with its country for every other. */
const written = (e164: string, i: number) =>
  phoneText(e164, e164.startsWith('+1') ? nth(PHONE_STYLES, i) : 'international');

function contacts(): Draft[] {
  const created = createdAt('hubspot contacts');
  const rows = PEOPLE.map((person, i): Draft => {
    const at = person.organisation;
    const employer = at === null ? null : nth(ORGANISATIONS, at);
    const stage = nth(LIFECYCLE, i);
    return draft(
      contactId(i),
      {
        'Record ID': contactId(i),
        City: employer?.city ?? null,
        'Company name': employer?.name ?? null,
        'Contact owner': nth(STAFF, i).email,
        'Country/Region': employer?.country ?? null,
        'Create date': created(),
        Email: person.email,
        'First name': person.first,
        'Job title': person.title,
        'Last contacted': wallTime(person.lastTalk, ZONE),
        'Last name': person.last,
        'Lead status': i % 3 ? nth(LEAD_STATUS, i) : null,
        'Lifecycle stage': stage,
        'Loyalty card no': i % 4 ? null : `L-${1040 + i * 3}`,
        'Mobile phone number': written(person.mobile, i + 1),
        'Phone number': written(person.phone, i),
        'Postal code': employer?.postalCode ?? null,
        'State/Region': employer?.state ?? null,
        'Street address': employer?.street ?? null,
        'Associated Company': employer?.name ?? null,
        'Associated Company IDs': at === null ? null : companyId(at),
      },
      {
        address:
          employer === null
            ? undefined
            : joinedAddress(
                employer.street,
                employer.city,
                employer.state,
                employer.postalCode,
                employer.country,
              ),
        company_name: employer?.name,
        ...ownedBy('owner', i),
        email: person.email,
        first_name: person.first,
        job_title: person.title,
        last_contacted: person.lastTalk,
        last_name: person.last,
        lifecycle_stage: newOption(stage),
        mobile_phone: person.mobile,
        phone: person.phone,
        company: at === null ? undefined : link(COMPANIES, companyId(at)),
      },
    );
  });
  blank(rows, [6, 25, 38], 'Last name', 'last_name');
  blank(rows, [9, 38], 'First name', 'first_name');
  blank(rows, [4, 17, 38], 'Email', 'email');
  blank(rows, [8, 22, 31], 'Phone number', 'phone');
  blank(rows, [0, 5, 13, 29, 40], 'Mobile phone number', 'mobile_phone');
  blank(rows, [2, 19, 33], 'Job title', 'job_title');
  blank(rows, [11, 12, 36, 41], 'Last contacted', 'last_contacted');
  blank(rows, [7, 30], 'Lifecycle stage', 'lifecycle_stage');
  blank(rows, [10, 27], 'Contact owner', 'owner', 'ownerId');
  blank(rows, [15], 'Create date');

  // As people type: capitals in an address, white space around a name.
  rowAt(rows, 3).cells.Email = nth(PEOPLE, 3).email.toUpperCase();
  rowAt(rows, 14).cells['First name'] = '  Niamh ';

  unreadable(rows, 16, 'Email', 'britt-marie(at)example.com', 'invalid_email', 'email');
  unreadable(rows, 21, 'Phone number', '555-01', 'invalid_phone', 'phone');
  const both = '212-555-0123 / 212-555-0124';
  unreadable(rows, 24, 'Mobile phone number', both, 'invalid_phone', 'mobile_phone');

  // Two companies for one person: the plan format has one link for one cell, so the whole cell
  // is the key and it will find nothing.
  for (const [at, second] of [
    [18, 26],
    [34, 1],
  ] as const) {
    const row = rowAt(rows, at);
    const key = `${row.cells['Associated Company IDs']};${companyId(second)}`;
    row.cells['Associated Company'] =
      `${row.cells['Associated Company']};${nth(ORGANISATIONS, second).name}`;
    row.cells['Associated Company IDs'] = key;
    row.values.company = link(COMPANIES, key);
    row.limit = 'ids-joined';
  }
  return rows;
}

// ---------- companies ----------

const COMPANY_COLUMNS = inOrder({
  'Record ID': 'sourceId',
  'Annual revenue': null,
  City: ['address'],
  'Company domain name': null,
  'Company name': ['name'],
  'Company owner': ['owner', 'ownerId'],
  'Country/Region': ['address'],
  'Create date': null,
  Description: null,
  Industry: ['industry'],
  'Number of employees': ['employees'],
  'Phone number': ['phone'],
  'Postal code': ['address'],
  'State/Region': ['address'],
  'Street address': ['address'],
  'Street address 2': ['address'],
  'Website URL': ['website'],
});
/** The words that are the label of an option of the template. */
const INDUSTRY_OPTIONS: Record<string, string> = {
  Technology: 'technology',
  Finance: 'finance',
  Healthcare: 'healthcare',
  Retail: 'retail',
  Manufacturing: 'manufacturing',
  Education: 'education',
  Other: 'other',
};

function companies(): Draft[] {
  const created = createdAt('hubspot companies');
  const next = generator('hubspot revenue');
  const rows = ORGANISATIONS.map((company, i): Draft => {
    const known = INDUSTRY_OPTIONS[company.industry];
    const website = nth(
      [`https://www.${company.domain}`, company.domain, `http://${company.domain}/om-oss`],
      i,
    );
    return draft(
      companyId(i),
      {
        'Record ID': companyId(i),
        'Annual revenue': i % 3 ? String(Math.floor(next() * 900 + 100) * 1000) : null,
        City: company.city,
        'Company domain name': i % 9 === 8 ? null : company.domain,
        'Company name': company.name,
        'Company owner': nth(STAFF, i + 1).email,
        'Country/Region': company.country,
        'Create date': created(),
        Description: i % 4 === 2 ? `${company.industry}, founded by two friends.` : null,
        Industry: company.industry,
        'Number of employees': String(company.staff),
        'Phone number': written(company.phone, i + 2),
        'Postal code': company.postalCode,
        'State/Region': company.state,
        'Street address': company.street,
        'Street address 2': company.suite,
        'Website URL': website,
      },
      {
        name: company.name,
        ...ownedBy('owner', i + 1),
        address: joinedAddress(
          company.street,
          company.suite,
          company.city,
          company.state,
          company.postalCode,
          company.country,
        ),
        industry: known === undefined ? newOption(company.industry) : option(known),
        employees: company.staff,
        phone: company.phone,
        website: website.startsWith('http') ? website : `https://${website}`,
      },
    );
  });
  blank(rows, [28], 'Company name', 'name');
  blank(rows, [5, 23], 'Industry', 'industry');
  blank(rows, [12, 35], 'Number of employees', 'employees');
  blank(rows, [9, 28, 37], 'Phone number', 'phone');
  blank(rows, [2, 14, 30], 'Website URL', 'website');
  blank(rows, [19], 'Company owner', 'owner', 'ownerId');
  blank(rows, [33], 'Create date');
  // One company with no address at all.
  for (const { header } of COMPANY_COLUMNS.filter(({ to }) => to?.includes('address')))
    blank(rows, [22], header, 'address');

  unreadable(rows, 16, 'Number of employees', 'about 40', 'invalid_number', 'employees');
  unreadable(rows, 25, 'Website URL', 'see their card', 'invalid_url', 'website');
  return rows;
}

// ---------- deals ----------

const DEAL_COLUMNS = inOrder({
  'Record ID': 'sourceId',
  Amount: ['amount'],
  'Close date': ['expected_close'],
  'Closed lost reason': ['lost_reason'],
  'Create date': null,
  Currency: 'currency',
  'Deal description': ['description'],
  'Deal name': ['name'],
  'Deal owner': ['owner', 'ownerId'],
  'Deal probability': null,
  'Deal stage': ['stage'],
  'Deal type': null,
  Pipeline: ['pipeline'],
  'Associated Company': null,
  'Associated Company IDs': ['company'],
  'Associated Contact': null,
  'Associated Contact IDs': ['contact'],
});
/** Name, probability and the option of the same name, if there is one, by `Sale.step`. */
const SALES_STAGES: [string, string, string?][] = [
  ['Appointment scheduled', '0.2'],
  ['Qualified to buy', '0.4'],
  ['Presentation scheduled', '0.6'],
  ['Decision maker bought-in', '0.8'],
  ['Contract sent', '0.9'],
];
const SERVICE_STAGES: [string, string, string?][] = [
  ['Site visit booked', '0.1'],
  ['Qualified', '0.3', 'qualified'],
  ['Proposal', '0.5', 'proposal'],
  ['Negotiation', '0.7', 'negotiation'],
  ['Waiting for signature', '0.95'],
];
const PIPELINES = { sales: 'Sales Pipeline', service: 'Service contracts' };

function stageOf(sale: Sale, service: boolean): [string, string, string?] {
  if (sale.state === 'won') return ['Closed won', '1', 'won'];
  if (sale.state === 'lost') return ['Closed lost', '0', 'lost'];
  return nth(service ? SERVICE_STAGES : SALES_STAGES, sale.step);
}

/** Plain digits with a point; the decimals only where there are any. */
function amountText({ amount, currency }: Sale): string {
  if (currency === 'JPY') return String(amount);
  return amount % 100 ? (amount / 100).toFixed(2) : String(amount / 100);
}

const fullName = (i: number) => `${nth(PEOPLE, i).first} ${nth(PEOPLE, i).last}`;

function deals(): Draft[] {
  const created = createdAt('hubspot deals');
  const rows = SALES.map((sale, i): Draft => {
    const service = i % 3 === 1;
    const pipeline = service ? PIPELINES.service : PIPELINES.sales;
    const [stage, probability, same] = stageOf(sale, service);
    return draft(
      dealId(i),
      {
        'Record ID': dealId(i),
        Amount: amountText(sale),
        'Close date': `${sale.close} ${i % 2 ? '17:00' : '09:30'}`,
        'Closed lost reason': sale.lostBecause,
        'Create date': created(),
        Currency: sale.currency,
        'Deal description': sale.text,
        'Deal name': sale.name,
        'Deal owner': nth(STAFF, i).email,
        'Deal probability': probability,
        'Deal stage': stage,
        'Deal type': i % 5 === 4 ? null : i % 2 ? 'Existing Business' : 'New Business',
        Pipeline: pipeline,
        'Associated Company': nth(ORGANISATIONS, sale.organisation).name,
        'Associated Company IDs': companyId(sale.organisation),
        'Associated Contact': fullName(sale.person),
        'Associated Contact IDs': contactId(sale.person),
      },
      {
        name: sale.name,
        amount: { amount: sale.amount, currency: sale.currency },
        expected_close: sale.close,
        lost_reason: sale.lostBecause ?? undefined,
        description: sale.text,
        ...ownedBy('owner', i),
        stage: same === undefined ? newOption(stage) : option(same),
        pipeline: newOption(pipeline),
        company: link(COMPANIES, companyId(sale.organisation)),
        contact: link(CONTACTS, contactId(sale.person)),
      },
    );
  });
  // Without a currency the amount is in that of the workspace: only where that is true.
  const dollars = SALES.flatMap(({ currency }, i) => (currency === 'USD' ? [i] : []));
  blank(rows, dollars.slice(5, 9), 'Currency');
  blank(rows, [11], 'Deal name', 'name');
  blank(rows, [20], 'Deal stage', 'stage');
  blank(rows, [20], 'Deal probability');
  blank(rows, [8, 26], 'Amount', 'amount');
  blank(rows, [0, 16, 35], 'Close date', 'expected_close');
  blank(rows, [5, 14, 25, 39], 'Deal description', 'description');
  blank(rows, [28], 'Deal owner', 'owner', 'ownerId');
  blank(rows, [30], 'Pipeline', 'pipeline');
  blank(rows, [31], 'Create date');
  blank(rows, [10, 33], 'Associated Company');
  blank(rows, [10, 33], 'Associated Company IDs', 'company');
  blank(rows, [21, 33], 'Associated Contact');
  blank(rows, [21, 33], 'Associated Contact IDs', 'contact');

  unreadable(rows, 15, 'Amount', 'to be agreed', 'invalid_money', 'amount');
  unreadable(rows, 23, 'Close date', 'after Easter', 'invalid_date', 'expected_close');
  return rows;
}

// ---------- tasks ----------

const TASK_COLUMNS = inOrder({
  'Record ID': 'sourceId',
  'Assigned to': ['assignee', 'ownerId'],
  'Create date': null,
  'Due date': ['due'],
  Priority: ['priority'],
  'Task notes': ['description'],
  'Task status': ['done'],
  'Task title': ['title'],
  'Task type': ['activity_type'],
  'Associated Company': null,
  'Associated Company IDs': ['company'],
  'Associated Contact': null,
  'Associated Contact IDs': ['contact'],
  'Associated Deal': null,
  'Associated Deal IDs': ['deal'],
});
const TASK_KINDS: [title: string, type: string][] = [
  ['Call about the dates', 'Call'],
  ['Send the offer', 'Email'],
  ['Measure the rooms, all floors', 'To-do'],
  ['Order handles; check the colour', 'To-do'],
  ['Thank them for the visit', 'Email'],
];
const TASK_STATUS = ['Completed', 'Not started', 'In progress', 'Completed', 'Waiting', 'Deferred'];
const PRIORITIES: ([word: string, id: string] | null)[] = [
  ['High', 'high'],
  null,
  ['Medium', 'medium'],
  ['Low', 'low'],
];

function tasks(): Draft[] {
  const created = createdAt('hubspot tasks');
  const next = generator('hubspot due');
  const rows = Array.from({ length: 41 }, (_, i): Draft => {
    // A task of a sale, of its company and of its person, not always of all three.
    const at = (i * 5) % SALES.length;
    const sale = nth(SALES, at);
    const [title, type] = nth(TASK_KINDS, i);
    const status = nth(TASK_STATUS, i);
    const priority = nth(PRIORITIES, i);
    const due = dayAfter(330 + Math.floor(next() * 200));
    const ofDeal = i % 4 !== 3;
    const ofCompany = i % 5 !== 2;
    const ofContact = i % 3 !== 1;
    const text = nth(SALES, i + 3).text;
    return draft(
      taskId(i),
      {
        'Record ID': taskId(i),
        'Assigned to': nth(STAFF, i + 2).email,
        'Create date': created(),
        'Due date': due,
        Priority: priority?.[0] ?? null,
        'Task notes': text,
        'Task status': status,
        'Task title': title,
        'Task type': type,
        'Associated Company': ofCompany ? nth(ORGANISATIONS, sale.organisation).name : null,
        'Associated Company IDs': ofCompany ? companyId(sale.organisation) : null,
        'Associated Contact': ofContact ? fullName(sale.person) : null,
        'Associated Contact IDs': ofContact ? contactId(sale.person) : null,
        'Associated Deal': ofDeal ? sale.name : null,
        'Associated Deal IDs': ofDeal ? dealId(at) : null,
      },
      {
        title,
        ...ownedBy('assignee', i + 2),
        due,
        priority: priority ? option(priority[1]) : undefined,
        description: text,
        done: status === 'Completed',
        activity_type: newOption(type),
        company: ofCompany ? link(COMPANIES, companyId(sale.organisation)) : undefined,
        contact: ofContact ? link(CONTACTS, contactId(sale.person)) : undefined,
        deal: ofDeal ? link(DEALS, dealId(at)) : undefined,
      },
    );
  });
  blank(rows, [7, 29], 'Task title', 'title');
  blank(rows, [1, 18, 32], 'Task notes', 'description');
  blank(rows, [13], 'Task status', 'done');
  blank(rows, [15], 'Task type', 'activity_type');
  blank(rows, [9, 24], 'Due date', 'due');
  blank(rows, [36], 'Assigned to', 'assignee', 'ownerId');
  blank(rows, [27], 'Create date');
  return rows;
}

// ---------- the two tables that give no records ----------

const TICKET_HEADERS = [
  'Record ID',
  'Create date',
  'Pipeline',
  'Priority',
  'Ticket description',
  'Ticket name',
  'Ticket owner',
  'Ticket status',
  'Associated Contact',
  'Associated Contact IDs',
];
const FAULTS = ['Door sticks', 'Invoice went to the old address', 'Tap drips, second floor'];

function tickets(): Cell[][] {
  const created = createdAt('hubspot tickets');
  return Array.from({ length: 12 }, (_, i) => [
    ticketId(i),
    created(),
    'Support Pipeline',
    i % 3 ? nth(['Low', 'High'], i) : null,
    i % 4 ? `They wrote: "${nth(FAULTS, i)}", and ask when we can come.` : null,
    nth(FAULTS, i),
    i % 5 ? nth(STAFF, i).email : null,
    nth(['New', 'Waiting on contact', 'Closed'], i),
    i % 6 ? fullName(i * 3) : null,
    i % 6 ? contactId(i * 3) : null,
  ]);
}

/** A sheet the customer keeps beside the system. */
const SHEET_HEADERS = ['Van', 'Workshop visit', 'Odometer', 'Work done', 'Winter tyres'];
const VAN_WORK = ['Oil and filters', 'Brake pads, front', 'New wipers', 'Yearly inspection'];

function vans(): Cell[][] {
  const next = generator('vans');
  return Array.from({ length: 14 }, (_, i) => [
    nth(['White van', 'Blue van', 'Trailer'], i),
    dayAfter(20 + i * 31),
    i % 3 === 2 ? null : String(42_000 + i * 2_150 + Math.floor(next() * 900)),
    nth(VAN_WORK, i),
    i % 3 === 2 ? null : i % 2 ? 'yes' : 'no',
  ]);
}

// ---------- the exports ----------

const file = (name: string) => `${name}.csv`;

export function hubspotEn(): VendorExport {
  const tables = [
    recordTable(
      { file: file(CONTACTS), name: CONTACTS, profileTable: 'contacts', type: 'contact' },
      CONTACT_COLUMNS,
      contacts(),
    ),
    recordTable(
      { file: file(COMPANIES), name: COMPANIES, profileTable: 'companies', type: 'company' },
      COMPANY_COLUMNS,
      companies(),
    ),
    recordTable(
      { file: file(DEALS), name: DEALS, profileTable: 'deals', type: 'deal' },
      DEAL_COLUMNS,
      deals(),
    ),
    recordTable(
      { file: file(TASKS), name: TASKS, profileTable: 'tasks', type: 'task' },
      TASK_COLUMNS,
      tasks(),
    ),
    otherTable(
      { file: file(TICKETS), name: TICKETS, profileTable: 'tickets' },
      TICKET_HEADERS,
      tickets(),
    ),
    otherTable(
      { file: file(OWN_SHEET), name: OWN_SHEET, profileTable: null },
      SHEET_HEADERS,
      vans(),
    ),
  ];
  return {
    id: 'hubspot-en',
    profile: 'hubspot',
    language: 'en',
    files: tables.map((table) => ({ name: table.file, content: utf8(csv(table)) })),
    tables,
  };
}
