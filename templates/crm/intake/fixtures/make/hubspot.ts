// Exports as HubSpot writes them (docs/design/part-40-vendors/hubspot.md, 2.2 to 2.4): one CSV an
// object, `Record ID` first, the other properties by the alphabet, the associations last. Which
// headers come from memory stands in the README of `templates/crm/intake`.

import type { Cell } from '../../../../../packages/intake/src/index.ts';
import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { ExportColumn, ExportTable, VendorExport } from '../types.ts';
import {
  blank,
  columnsOf,
  csv,
  type Draft,
  draft,
  joinedAddress,
  leadStatus,
  link,
  newOption,
  option,
  otherTable,
  ownedBy,
  recordTable,
  rowAt,
  unreadable,
} from './frame.ts';
import {
  amountText,
  createdAt,
  dayAfter,
  fullName,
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
  ZONE,
} from './people.ts';

/** What differs between two accounts: the language of the headers and the words of the owner. */
interface Account {
  id: string;
  language: VendorExport['language'];
  /** The name of the table of each object, which is that of its file. */
  tables: Record<'contacts' | 'companies' | 'deals' | 'leads' | 'tasks', string>;
  /** That of the workspace. */
  currency: Sale['currency'];
  sales: Sale[];
  /** A telephone number as this account writes it: only its own country's may be national. */
  phone: (e164: string, i: number) => string;
  pipelines: { sales: string; service: string };
  serviceStages: Stage[];
  taskKinds: [title: string, type: string][];
}
/** Name, probability and the option of the same name, if there is one. */
type Stage = [name: string, probability: string, same?: string];

const TICKETS = 'hubspot-crm-exports-all-tickets-2025-03-14';
const OWN_SHEET = 'van-service-log';

// One range of ids for each object; the steps leave gaps, as deleted records do.
const contactId = (i: number) => String(60_211_734_051 + i * 37);
const companyId = (i: number) => String(18_844_120_907 + i * 53);
const dealId = (i: number) => String(29_120_348_116 + i * 41);
const taskId = (i: number) => String(74_471_092_833 + i * 29);
const leadId = (i: number) => String(41_662_730_915 + i * 47);
const ticketId = (i: number) => String(33_905_518_240 + i * 61);

/** `Record ID` first, then the properties by the alphabet, then the associations. */
function inOrder(columns: ExportColumn[]): ExportColumn[] {
  const place = (header: string) =>
    /^(?:Record|Post)[ -]ID$/.test(header) ? 0 : header.startsWith('Associated ') ? 2 : 1;
  const key = ({ header }: ExportColumn) => `${place(header)}${header.toLowerCase()}`;
  return columns.toSorted((a, b) => (key(a) < key(b) ? -1 : 1));
}

// ---------- contacts ----------

const CONTACT_COLUMNS = columnsOf({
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
  'Lead status': ['lead_status'],
  'Lifecycle stage': ['lifecycle_stage'],
  'Loyalty card no': 'own',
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
function contacts({ phone, tables }: Account): Draft[] {
  const created = createdAt('hubspot contacts');
  const rows = PEOPLE.map((person, i): Draft => {
    const at = person.organisation;
    const employer = at === null ? null : nth(ORGANISATIONS, at);
    const stage = nth(LIFECYCLE, i);
    const status = i % 3 ? nth(LEAD_STATUS, i) : null;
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
        'Lead status': status,
        'Lifecycle stage': stage,
        'Loyalty card no': i % 4 ? null : `L-${1040 + i * 3}`,
        'Mobile phone number': phone(person.mobile, i + 1),
        'Phone number': phone(person.phone, i),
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
        lead_status: status === null ? undefined : newOption(status),
        lifecycle_stage: newOption(stage),
        mobile_phone: person.mobile,
        phone: person.phone,
        company: at === null ? undefined : link(tables.companies, companyId(at)),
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
    row.values.company = link(tables.companies, key);
    row.limit = 'ids-joined';
  }
  return rows;
}

// ---------- companies ----------

const COMPANY_COLUMNS = columnsOf({
  'Record ID': 'sourceId',
  'Annual revenue': ['annual_revenue'],
  City: ['address'],
  'Company domain name': null,
  'Company name': ['name'],
  'Company owner': ['owner', 'ownerId'],
  'Country/Region': ['address'],
  'Create date': null,
  Description: ['description'],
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

function companies({ phone, currency }: Account): Draft[] {
  const created = createdAt('hubspot companies');
  const next = generator('hubspot revenue');
  const rows = ORGANISATIONS.map((company, i): Draft => {
    const known = INDUSTRY_OPTIONS[company.industry];
    const website = nth(
      [`https://www.${company.domain}`, company.domain, `http://${company.domain}/om-oss`],
      i,
    );
    const revenue = i % 3 ? Math.floor(next() * 900 + 100) * 1000 : null;
    const about = i % 4 === 2 ? `${company.industry}, founded by two friends.` : null;
    return draft(
      companyId(i),
      {
        'Record ID': companyId(i),
        'Annual revenue': revenue === null ? null : String(revenue),
        City: company.city,
        'Company domain name': i % 9 === 8 ? null : company.domain,
        'Company name': company.name,
        'Company owner': nth(STAFF, i + 1).email,
        'Country/Region': company.country,
        'Create date': created(),
        Description: about,
        Industry: company.industry,
        'Number of employees': String(company.staff),
        'Phone number': phone(company.phone, i + 2),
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
        annual_revenue: revenue === null ? undefined : { amount: revenue * 100, currency },
        description: about ?? undefined,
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

const DEAL_COLUMNS = columnsOf({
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
  'Deal type': ['deal_type'],
  Pipeline: ['pipeline'],
  'Associated Company': null,
  'Associated Company IDs': ['company'],
  'Associated Contact': null,
  'Associated Contact IDs': ['contact'],
});
/** By `Sale.step`; those of `SERVICE_STAGES` are the account's own. */
const SALES_STAGES: Stage[] = [
  ['Appointment scheduled', '0.2'],
  ['Qualified to buy', '0.4'],
  ['Presentation scheduled', '0.6'],
  ['Decision maker bought-in', '0.8'],
  ['Contract sent', '0.9'],
];
const SERVICE_STAGES: Stage[] = [
  ['Site visit booked', '0.1'],
  ['Qualified', '0.3', 'qualified'],
  ['Proposal', '0.5', 'proposal'],
  ['Negotiation', '0.7', 'negotiation'],
  ['Waiting for signature', '0.95'],
];

function stageOf(sale: Sale, open: Stage[]): Stage {
  if (sale.state === 'won') return ['Closed won', '1', 'won'];
  if (sale.state === 'lost') return ['Closed lost', '0', 'lost'];
  return nth(open, sale.step);
}

function deals({ sales, currency, tables, pipelines, serviceStages }: Account): Draft[] {
  const created = createdAt('hubspot deals');
  const rows = sales.map((sale, i): Draft => {
    const service = i % 3 === 1;
    const pipeline = service ? pipelines.service : pipelines.sales;
    const type = i % 5 === 4 ? null : i % 2 ? 'Existing Business' : 'New Business';
    const [stage, probability, same] = stageOf(sale, service ? serviceStages : SALES_STAGES);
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
        'Deal type': type,
        Pipeline: pipeline,
        'Associated Company': nth(ORGANISATIONS, sale.organisation).name,
        'Associated Company IDs': companyId(sale.organisation),
        'Associated Contact': fullName(nth(PEOPLE, sale.person)),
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
        deal_type: type === null ? undefined : newOption(type),
        company: link(tables.companies, companyId(sale.organisation)),
        contact: link(tables.contacts, contactId(sale.person)),
      },
    );
  });
  // Without a currency the amount is in that of the workspace: only where that is true.
  const usual = sales.flatMap((sale, i) => (sale.currency === currency ? [i] : []));
  blank(rows, usual.slice(5, 9), 'Currency');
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

const TASK_COLUMNS = columnsOf({
  'Record ID': 'sourceId',
  'Assigned to': ['assignee', 'ownerId'],
  'Create date': null,
  'Due date': ['due'],
  Priority: ['priority'],
  'Task notes': ['description'],
  'Task status': ['done', 'status'],
  'Task title': ['title'],
  'Task type': ['activity_type'],
  'Associated Company': null,
  'Associated Company IDs': ['company'],
  'Associated Contact': null,
  'Associated Contact IDs': ['contact'],
  'Associated Deal': null,
  'Associated Deal IDs': ['deal'],
});
const TASK_KINDS: Account['taskKinds'] = [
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

function tasks({ sales, tables, taskKinds }: Account): Draft[] {
  const created = createdAt('hubspot tasks');
  const next = generator('hubspot due');
  const rows = Array.from({ length: 41 }, (_, i): Draft => {
    // A task of a sale, of its company and of its person, not always of all three.
    const at = (i * 5) % sales.length;
    const sale = nth(sales, at);
    const [title, type] = nth(taskKinds, i);
    const status = nth(TASK_STATUS, i);
    const priority = nth(PRIORITIES, i);
    const due = dayAfter(330 + Math.floor(next() * 200));
    const ofDeal = i % 4 !== 3;
    const ofCompany = i % 5 !== 2;
    const ofContact = i % 3 !== 1;
    const text = nth(sales, i + 3).text;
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
        'Associated Contact': ofContact ? fullName(nth(PEOPLE, sale.person)) : null,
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
        status: newOption(status),
        activity_type: newOption(type),
        company: ofCompany ? link(tables.companies, companyId(sale.organisation)) : undefined,
        contact: ofContact ? link(tables.contacts, contactId(sale.person)) : undefined,
        deal: ofDeal ? link(tables.deals, dealId(at)) : undefined,
      },
    );
  });
  blank(rows, [7, 29], 'Task title', 'title');
  blank(rows, [1, 18, 32], 'Task notes', 'description');
  blank(rows, [13], 'Task status', 'done', 'status');
  blank(rows, [15], 'Task type', 'activity_type');
  blank(rows, [9, 24], 'Due date', 'due');
  blank(rows, [36], 'Assigned to', 'assignee', 'ownerId');
  blank(rows, [27], 'Create date');
  return rows;
}

// ---------- leads ----------

const LEAD_COLUMNS = columnsOf({
  'Record ID': 'sourceId',
  'Create date': null,
  'Lead Label': ['lead_label'],
  'Lead Name': ['name'],
  'Lead Owner': ['assignee', 'ownerId'],
  'Lead Pipeline': ['pipeline'],
  'Lead Pipeline Stage': ['status', 'old_status'],
  'Lead Type': ['lead_type'],
});
const LEAD_STAGES = ['New', 'Attempting', 'Connected', 'Qualified', 'Disqualified'];
/** What the stages mean in the template; none of its options means one of the other two. */
const LEAD_OPTIONS = { New: 'new', Qualified: 'qualified', Disqualified: 'not_a_fit' };
const LEAD_LABELS = ['Hot', 'Warm', null, 'Cold'];
const LEAD_TYPES = ['New business', 'Re-attempting', null, 'Upsell'];
const WISHES = ['nytt kök', 'målning av trapphus', 'byte av lås; tre dörrar', 'årlig service'];

function leads(): Draft[] {
  const created = createdAt('hubspot leads');
  const next = generator('hubspot lead stages');
  const rows = Array.from({ length: 41 }, (_, i): Draft => {
    const name = `${fullName(nth(PEOPLE, i * 3 + 1))}, ${nth(WISHES, i)}`;
    const stage = nth(LEAD_STAGES, Math.floor(next() * LEAD_STAGES.length));
    const pipeline = i % 6 === 5 ? 'Mässan i Göteborg' : 'Lead pipeline';
    const label = nth(LEAD_LABELS, i);
    const type = nth(LEAD_TYPES, i + 1);
    const status = leadStatus(LEAD_OPTIONS, stage);
    const row = draft(
      leadId(i),
      {
        'Record ID': leadId(i),
        'Create date': created(),
        'Lead Label': label,
        'Lead Name': name,
        'Lead Owner': nth(STAFF, i + 1).email,
        'Lead Pipeline': pipeline,
        'Lead Pipeline Stage': stage,
        'Lead Type': type,
      },
      {
        name,
        ...ownedBy('assignee', i + 1),
        status: status.issues.status ? undefined : status.value('status'),
        old_status: status.value('old_status'),
        pipeline: newOption(pipeline),
        lead_label: label === null ? undefined : newOption(label),
        lead_type: type === null ? undefined : newOption(type),
      },
    );
    for (const [to, code] of Object.entries(status.issues)) row.issues.push({ to, code });
    return row;
  });
  blank(rows, [6, 24], 'Lead Name', 'name');
  blank(rows, [3, 17], 'Lead Owner', 'assignee', 'ownerId');
  blank(rows, [12], 'Lead Pipeline', 'pipeline');
  blank(rows, [12, 30], 'Lead Pipeline Stage', 'status', 'old_status');
  blank(rows, [21], 'Create date');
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
    i % 6 ? fullName(nth(PEOPLE, i * 3)) : null,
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

/** The table of one object, its columns in the order of an export. */
function table(
  { tables }: Account,
  object: keyof Account['tables'],
  type: string,
  columns: ExportColumn[],
  rows: Draft[],
): ExportTable {
  const name = tables[object];
  return recordTable(
    { file: file(name), name, profileTable: object, type },
    inOrder(columns),
    rows,
  );
}

const exported = ({ id, language }: Account, tables: ExportTable[]): VendorExport => ({
  id,
  profile: 'hubspot',
  language,
  files: tables.map((made) => ({ name: made.file, content: utf8(csv(made)) })),
  tables,
});

export function hubspotEn(): VendorExport {
  const account: Account = {
    id: 'hubspot-en',
    language: 'en',
    tables: {
      contacts: 'hubspot-crm-exports-all-contacts-2025-03-14',
      companies: 'hubspot-crm-exports-all-companies-2025-03-14',
      deals: 'hubspot-crm-exports-all-deals-2025-03-14',
      leads: 'hubspot-crm-exports-all-leads-2025-03-14',
      tasks: 'hubspot-crm-exports-all-tasks-2025-03-14',
    },
    currency: 'USD',
    sales: SALES,
    phone: (e164, i) =>
      phoneText(e164, e164.startsWith('+1') ? nth(PHONE_STYLES, i) : 'international'),
    pipelines: { sales: 'Sales Pipeline', service: 'Service contracts' },
    serviceStages: SERVICE_STAGES,
    taskKinds: TASK_KINDS,
  };
  return exported(account, [
    table(account, 'contacts', 'contact', CONTACT_COLUMNS, contacts(account)),
    table(account, 'companies', 'company', COMPANY_COLUMNS, companies(account)),
    table(account, 'deals', 'deal', DEAL_COLUMNS, deals(account)),
    table(account, 'tasks', 'task', TASK_COLUMNS, tasks(account)),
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
  ]);
}

// ---------- the same system in Swedish ----------

/** The Swedish headers of each object; every other one stays English. */
const SWEDISH: Record<keyof Account['tables'], Record<string, string>> = {
  contacts: {
    'Record ID': 'Post-ID',
    'First name': 'Förnamn',
    'Last name': 'Efternamn',
    Email: 'E-post',
    'Phone number': 'Telefonnummer',
    'Job title': 'Jobbtitel',
    'Company name': 'Företagsnamn',
    'Contact owner': 'Kontaktägare',
    // The customer's own, so in the customer's words.
    'Loyalty card no': 'Stamkundskort',
  },
  companies: { 'Record ID': 'Post-ID' },
  deals: { 'Record ID': 'Record-ID', Amount: 'Belopp', Currency: 'Valuta' },
  leads: { 'Record ID': 'Record-ID' },
  tasks: { 'Record ID': 'Record-ID' },
};

/** The table of one object with its Swedish headers. */
function swedishTable(
  account: Account,
  object: keyof Account['tables'],
  type: string,
  columns: ExportColumn[],
  rows: Draft[],
): ExportTable {
  const named = (header: string) => SWEDISH[object][header] ?? header;
  return table(
    account,
    object,
    type,
    columns.map((column) => ({ ...column, header: named(column.header) })),
    rows.map((row) => ({
      ...row,
      cells: Object.fromEntries(
        Object.entries(row.cells).map(([header, cell]) => [named(header), cell]),
      ),
    })),
  );
}

/** Contacts with the day they became a customer: in Swedish `Stängningsdatum`. */
function contactsWithDay(account: Account): Draft[] {
  const next = generator('hubspot customers since');
  return contacts(account).map((row, i) => {
    const since = /Customer|Evangelist/.test(nth(LIFECYCLE, i))
      ? dayAfter(Math.floor(next() * 400))
      : null;
    return {
      ...row,
      cells: { ...row.cells, Stängningsdatum: since },
      values: { ...row.values, customer_since: since ?? undefined },
    };
  });
}

/** The ranges the system offers, by the highest number of each. */
const EMPLOYEE_RANGES: [most: number, range: string][] = [
  [1, '1'],
  [10, '2-10'],
  [50, '11-50'],
  [200, '51-200'],
  [500, '201-500'],
  [1000, '501-1000'],
  [Number.POSITIVE_INFINITY, '1001+'],
];

function companiesWithRange(account: Account): Draft[] {
  const rows = companies(account).map((row, i): Draft => {
    const { staff } = nth(ORGANISATIONS, i);
    const range = EMPLOYEE_RANGES.find(([most]) => staff <= most)?.[1] ?? '';
    return {
      ...row,
      cells: { ...row.cells, 'Employee range': range },
      values: { ...row.values, employee_range: newOption(range) },
    };
  });
  blank(rows, [7, 12, 35], 'Employee range', 'employee_range');
  return rows;
}

export function hubspotSv(): VendorExport {
  const account: Account = {
    id: 'hubspot-sv',
    language: 'sv',
    tables: {
      contacts: 'hubspot-crm-exports-alla-kontakter-2025-03-14',
      companies: 'hubspot-crm-exports-alla-foretag-2025-03-14',
      deals: 'hubspot-crm-exports-alla-affarer-2025-03-14',
      leads: 'hubspot-crm-exports-alla-leads-2025-03-14',
      tasks: 'hubspot-crm-exports-alla-uppgifter-2025-03-14',
    },
    currency: 'SEK',
    sales: SALES.map((sale) => ({ ...sale, currency: 'SEK' })),
    phone: (e164, i) =>
      phoneText(e164, e164.startsWith('+46') && i % 3 ? 'dashes' : 'international'),
    pipelines: { sales: 'Sales Pipeline', service: 'Serviceavtal' },
    serviceStages: [
      ['Platsbesök bokat', '0.1'],
      ['Qualified', '0.3', 'qualified'],
      ['Proposal', '0.5', 'proposal'],
      ['Negotiation', '0.7', 'negotiation'],
      ['Väntar på underskrift', '0.95'],
    ],
    taskKinds: [
      ['Ring om datumen', 'Call'],
      ['Skicka offerten', 'Email'],
      ['Mät rummen, alla våningar', 'To-do'],
      ['Beställ handtag; kolla färgen', 'To-do'],
      ['Tacka för besöket', 'Email'],
    ],
  };
  const contactColumns = [
    ...CONTACT_COLUMNS,
    ...columnsOf({ Stängningsdatum: ['customer_since'] }),
  ];
  const companyColumns = [
    ...COMPANY_COLUMNS,
    ...columnsOf({ 'Employee range': ['employee_range'] }),
  ];
  return exported(account, [
    swedishTable(account, 'contacts', 'contact', contactColumns, contactsWithDay(account)),
    swedishTable(account, 'companies', 'company', companyColumns, companiesWithRange(account)),
    swedishTable(account, 'deals', 'deal', DEAL_COLUMNS, deals(account)),
    swedishTable(account, 'leads', 'lead', LEAD_COLUMNS, leads()),
    swedishTable(account, 'tasks', 'task', TASK_COLUMNS, tasks(account)),
  ]);
}
