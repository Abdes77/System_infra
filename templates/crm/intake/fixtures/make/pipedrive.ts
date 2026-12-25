// An export as Pipedrive writes it (docs/design/part-40-vendors/pipedrive.md, section 2): one CSV a
// type, each header `<Object> - <Field>`, so that a row can hold fields of another object too.
// No page of the vendor lists the headers; the README of `templates/crm/intake` says which come
// from the notes and which from memory. Records are linked by name, only a deal by its id.

import type { Cell, IntakeValue } from '../../../../../packages/intake/src/index.ts';
import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { VendorExport } from '../types.ts';
import {
  blank,
  columnsOf,
  csv,
  type Draft,
  draft,
  joinedAddress,
  link,
  newOption,
  option,
  ownedBy,
  recordTable,
  unreadable,
} from './frame.ts';
import {
  amountText,
  createdAt,
  dayAfter,
  fullName,
  generator,
  LONGER_NAMES,
  nth,
  ORGANISATIONS,
  PEOPLE,
  phoneText,
  SALES,
  SECOND_OF_A_NAME,
  SHORT_NOTES,
  STAFF,
  wallTime,
  ZONE,
} from './people.ts';

const ORGANIZATIONS = 'organizations-8431207-2';
const PERSONS = 'people-8431207-3';
const DEALS = 'deals-8431207-1';
const ACTIVITIES = 'activities-8431207-4';
const NOTES = 'notes-8431207-5';

// Every type counts from 1; the gaps are deleted records.
const organizationId = (i: number) => String(3 + i * 2);
const personId = (i: number) => String(11 + i * 3);
const dealId = (i: number) => String(101 + i * 3);
const activityId = (i: number) => String(1204 + i * 7);
const noteId = (i: number) => String(57 + i * 2);

const organisations = [...ORGANISATIONS, SECOND_OF_A_NAME];
const people = [...PEOPLE, ...LONGER_NAMES];

/** A day, or a day and a time, in the form this user chose: `MM/DD/YYYY` and `MM/DD/YYYY HH:mm`. */
const american = (iso: string) => iso.replace(/^(\d{4})-(\d\d)-(\d\d)/, '$2/$3/$1');

/** An instant of a working day, some days after `day`. */
function later(next: () => number, day: string, days: number): string {
  const minutes = Math.floor(next() * days) * 1440 + 420 + Math.floor(next() * 540);
  return new Date(Date.parse(day) + minutes * 60_000).toISOString();
}
const written = (instant: string) => american(wallTime(instant, ZONE));

/** Labels in one cell, and what each becomes: an option of the same name, or a new one. */
function labels(
  words: string[],
  same: Record<string, string> = {},
): { cell: Cell; value: IntakeValue | undefined } {
  if (words.length === 0) return { cell: null, value: undefined };
  const options = words.map((word) => {
    const optionId = same[word];
    return optionId === undefined ? { newOption: word } : { optionId };
  });
  return { cell: words.join(', '), value: { options } };
}

// ---------- organizations ----------

const ORGANIZATION_COLUMNS = columnsOf({
  'Organization - ID': 'sourceId',
  'Organization - Name': ['name'],
  'Organization - Label': ['tags'],
  'Organization - Owner': ['owner', 'ownerId'],
  'Organization - Address': ['address'],
  'Organization - Snow clearing': 'own',
});
const ORGANIZATION_LABELS = [['Customer'], [], ['Supplier'], ['Customer', 'Key account'], []];

function organizations(): Draft[] {
  const rows = organisations.map((organisation, i): Draft => {
    const { name, street, suite, city, state, postalCode, country } = organisation;
    const { cell, value } = labels(nth(ORGANIZATION_LABELS, i));
    const address = joinedAddress(street, suite, city, state, postalCode, country);
    return draft(
      organizationId(i),
      {
        'Organization - ID': organizationId(i),
        'Organization - Name': name,
        'Organization - Label': cell,
        'Organization - Owner': nth(STAFF, i + 1).email,
        'Organization - Address': address ?? null,
        'Organization - Snow clearing': i % 5 === 1 ? 'By their caretaker' : null,
      },
      { name, tags: value, ...ownedBy('owner', i + 1), address },
    );
  });
  // Nobody works there and nothing is sold to them, so no link needs the name.
  blank(rows, [43], 'Organization - Name', 'name');
  blank(rows, [9, 27], 'Organization - Owner', 'owner', 'ownerId');
  blank(rows, [14, 36], 'Organization - Address', 'address');
  return rows;
}

// ---------- people ----------

const PERSON_COLUMNS = columnsOf({
  'Person - ID': 'sourceId',
  'Person - Name': ['first_name', 'last_name'],
  'Person - Label': ['tags'],
  'Person - Organization': ['company'],
  'Person - Email': ['email'],
  'Person - Phone': ['phone'],
  'Person - Phone - Mobile': ['mobile_phone'],
  'Person - Owner': ['owner', 'ownerId'],
  'Person - Key box code': 'own',
});
const PERSON_LABELS = [
  ['Customer'],
  ['Hot lead'],
  [],
  ['Customer', 'VIP'],
  ['Cold lead'],
  [],
  ['Partner'],
  ['Warm lead', 'Newsletter'],
];
/** The labels that are the name of an option of the template. */
const SAME_TAGS = {
  Customer: 'customer',
  VIP: 'vip',
  Partner: 'partner',
  Newsletter: 'newsletter',
};

function persons(): Draft[] {
  const rows = people.map((person, i): Draft => {
    const at = person.organisation;
    const employer = at === null ? null : nth(organisations, at).name;
    const { cell, value } = labels(nth(PERSON_LABELS, i), SAME_TAGS);
    const phone = (e164: string, n: number) =>
      phoneText(e164, e164.startsWith('+1') && n % 3 ? 'brackets' : 'international');
    return draft(
      personId(i),
      {
        'Person - ID': personId(i),
        'Person - Name': fullName(person),
        'Person - Label': cell,
        'Person - Organization': employer,
        'Person - Email': person.email,
        'Person - Phone': phone(person.phone, i),
        'Person - Phone - Mobile': phone(person.mobile, i + 1),
        'Person - Owner': nth(STAFF, i).email,
        'Person - Key box code': i % 6 === 2 ? `Box ${i + 14}` : null,
      },
      {
        first_name: person.first,
        last_name: person.last,
        tags: value,
        company: employer === null ? undefined : link(ORGANIZATIONS, employer),
        email: person.email,
        phone: person.phone,
        mobile_phone: person.mobile,
        ...ownedBy('owner', i),
      },
    );
  });
  // No sale, activity or note names these two.
  blank(rows, [43, 45], 'Person - Name', 'first_name', 'last_name');
  blank(rows, [4, 17, 38], 'Person - Email', 'email');
  blank(rows, [8, 22], 'Person - Phone', 'phone');
  blank(rows, [0, 5, 13, 29, 40], 'Person - Phone - Mobile', 'mobile_phone');
  blank(rows, [10, 27], 'Person - Owner', 'owner', 'ownerId');

  // Two addresses in one cell are none, and so is half a number.
  const two = `${nth(people, 16).email}, britt-marie@example.org`;
  unreadable(rows, 16, 'Person - Email', two, 'invalid_email', 'email');
  unreadable(rows, 21, 'Person - Phone', '555-01', 'invalid_phone', 'phone');
  return rows;
}

// ---------- deals ----------

const DEAL_COLUMNS = columnsOf({
  'Deal - ID': 'sourceId',
  'Deal - Title': ['name'],
  'Deal - Value': ['amount'],
  'Deal - Currency': 'currency',
  'Deal - Pipeline': ['pipeline'],
  'Deal - Stage': ['stage'],
  'Deal - Status': ['stage'],
  'Deal - Label': ['tags'],
  'Deal - Owner': ['owner', 'ownerId'],
  'Deal - Source Channel': ['lead_source'],
  'Deal - Add time': null,
  'Deal - Expected close date': ['expected_close'],
  'Deal - Won time': ['won_at'],
  'Deal - Lost time': ['lost_at'],
  'Deal - Lost reason': ['lost_reason'],
  'Deal - Paint colour': 'own',
  'Organization - Name': ['company'],
  'Person - Name': ['contact'],
});
/** Name and the option of the same name, if there is one, by `Sale.step`. */
type Stage = [name: string, same?: string];
const PIPELINES: { name: string; stages: Stage[] }[] = [
  {
    name: 'Pipeline',
    stages: [
      ['Qualified', 'qualified'],
      ['Contact Made'],
      ['Demo Scheduled'],
      ['Proposal Made'],
      ['Negotiations Started'],
    ],
  },
  {
    name: 'Service contracts',
    stages: [
      ['Site visit booked'],
      ['Qualified', 'qualified'],
      ['Proposal', 'proposal'],
      ['Negotiation', 'negotiation'],
      ['Waiting for signature'],
    ],
  },
];
const STATUS = { open: 'Open', won: 'Won', lost: 'Lost' };
const CHANNELS = ['Web Forms', null, 'Referral', 'Live Chat', null];
const DEAL_LABELS = [['Hot'], [], ['Warm'], [], ['Cold', 'Rush'], []];

function deals(): Draft[] {
  const created = createdAt('pipedrive deals');
  const next = generator('pipedrive closed');
  const rows = SALES.map((sale, i): Draft => {
    const pipeline = nth(PIPELINES, i % 3 === 1 ? 1 : 0);
    // A sale that is won or lost keeps the stage it had: only the status says how it ended.
    const [stage, same] = nth(pipeline.stages, sale.step);
    const reached = same === undefined ? newOption(stage) : option(same);
    const { cell, value } = labels(nth(DEAL_LABELS, i));
    const channel = nth(CHANNELS, i);
    const closed = sale.state === 'open' ? null : later(next, sale.close, 20);
    const won = sale.state === 'won' ? closed : null;
    const lost = sale.state === 'lost' ? closed : null;
    const organisation = nth(ORGANISATIONS, sale.organisation).name;
    const person = fullName(nth(PEOPLE, sale.person));
    return draft(
      dealId(i),
      {
        'Deal - ID': dealId(i),
        'Deal - Title': sale.name,
        'Deal - Value': amountText(sale),
        'Deal - Currency': sale.currency,
        'Deal - Pipeline': pipeline.name,
        'Deal - Stage': stage,
        'Deal - Status': STATUS[sale.state],
        'Deal - Label': cell,
        'Deal - Owner': nth(STAFF, i).email,
        'Deal - Source Channel': channel,
        'Deal - Add time': american(created()),
        'Deal - Expected close date': american(sale.close),
        'Deal - Won time': won && written(won),
        'Deal - Lost time': lost && written(lost),
        'Deal - Lost reason': sale.lostBecause,
        'Deal - Paint colour': i % 7 === 4 ? 'Oxide red' : null,
        'Organization - Name': organisation,
        'Person - Name': person,
      },
      {
        name: sale.name,
        amount: { amount: sale.amount, currency: sale.currency },
        pipeline: newOption(pipeline.name),
        stage: sale.state === 'open' ? reached : option(sale.state),
        tags: value,
        ...ownedBy('owner', i),
        lead_source: channel === null ? undefined : newOption(channel),
        expected_close: sale.close,
        won_at: won ?? undefined,
        lost_at: lost ?? undefined,
        lost_reason: sale.lostBecause ?? undefined,
        company: link(ORGANIZATIONS, organisation),
        contact: link(PERSONS, person),
      },
    );
  });
  // Without a currency the amount is in that of the workspace: only where that is true.
  const dollars = SALES.flatMap(({ currency }, i) => (currency === 'USD' ? [i] : []));
  blank(rows, dollars.slice(5, 9), 'Deal - Currency');
  blank(rows, [11, 32], 'Deal - Title', 'name');
  blank(rows, [8, 26], 'Deal - Value', 'amount');
  blank(rows, [30], 'Deal - Pipeline', 'pipeline');
  // One of the two still says it: the status of a sale that is won, the stage of an open one.
  const at = (state: string) => SALES.findIndex((sale) => sale.state === state);
  blank(rows, [at('won')], 'Deal - Stage');
  blank(rows, [at('open')], 'Deal - Status');
  blank(rows, [28], 'Deal - Owner', 'owner', 'ownerId');
  blank(rows, [31], 'Deal - Add time');
  blank(rows, [0, 16, 35], 'Deal - Expected close date', 'expected_close');
  blank(rows, [10, 34], 'Organization - Name', 'company');
  blank(rows, [21], 'Person - Name', 'contact');

  unreadable(rows, 15, 'Deal - Value', 'ask Ingrid', 'invalid_money', 'amount');
  unreadable(
    rows,
    23,
    'Deal - Expected close date',
    'end of June',
    'invalid_date',
    'expected_close',
  );
  return rows;
}

/** The columns of the records an activity or a note is on, and what they link to. */
const PARENT_COLUMNS = {
  'Deal - ID': ['deal'],
  'Deal - Title': null,
  'Organization - Name': ['company'],
  'Person - Name': ['contact'],
};
function parents(
  at: number,
  on: { deal: boolean; organisation: boolean; person: boolean },
): Pick<Draft, 'cells' | 'values'> {
  const sale = nth(SALES, at);
  const organisation = nth(ORGANISATIONS, sale.organisation).name;
  const person = fullName(nth(PEOPLE, sale.person));
  return {
    cells: {
      'Deal - ID': on.deal ? dealId(at) : null,
      'Deal - Title': on.deal ? sale.name : null,
      'Organization - Name': on.organisation ? organisation : null,
      'Person - Name': on.person ? person : null,
    },
    values: {
      deal: on.deal ? link(DEALS, dealId(at)) : undefined,
      company: on.organisation ? link(ORGANIZATIONS, organisation) : undefined,
      contact: on.person ? link(PERSONS, person) : undefined,
    },
  };
}

// ---------- activities ----------

const ACTIVITY_COLUMNS = columnsOf({
  'Activity - ID': 'sourceId',
  'Activity - Subject': ['title'],
  'Activity - Type': ['activity_type'],
  'Activity - Due date': ['due'],
  'Activity - Duration': null,
  'Activity - Done': ['done'],
  'Activity - Marked as done time': ['completed_at'],
  'Activity - Assigned to user': ['assignee', 'ownerId'],
  'Activity - Priority': ['priority'],
  'Activity - Note': ['description'],
  'Activity - Add time': null,
  ...PARENT_COLUMNS,
});
const KINDS: [subject: string, type: string, duration: string | null][] = [
  ['Call about the dates', 'Call', '00:15'],
  ['Walk through the rooms, all floors', 'Meeting', '01:30'],
  ['Send the measurements to the workshop', 'Task', null],
  ['Last day for the offer', 'Deadline', null],
  ['Ask for the drawings; both versions', 'Email', '00:10'],
  ['Lunch with the caretaker', 'Lunch', '01:00'],
];
const PRIORITIES: ([word: string, id: string] | null)[] = [
  ['High', 'high'],
  null,
  ['Medium', 'medium'],
  null,
  ['Low', 'low'],
];

function activities(): Draft[] {
  const created = createdAt('pipedrive activities');
  const next = generator('pipedrive activities done');
  const rows = Array.from({ length: 41 }, (_, i): Draft => {
    const [subject, type, duration] = nth(KINDS, i);
    const priority = nth(PRIORITIES, i);
    const due = dayAfter(330 + Math.floor(next() * 200));
    const done = i % 5 < 2;
    const completed = done ? later(next, due, 3) : null;
    const text = nth(SALES, i + 5).text;
    const on = { deal: i % 4 !== 3, organisation: i % 5 !== 2, person: i % 3 !== 1 };
    const { cells, values } = parents((i * 5) % SALES.length, on);
    return draft(
      activityId(i),
      {
        'Activity - ID': activityId(i),
        'Activity - Subject': subject,
        'Activity - Type': type,
        'Activity - Due date': american(due),
        'Activity - Duration': duration,
        'Activity - Done': done ? 'Done' : 'To do',
        'Activity - Marked as done time': completed && written(completed),
        'Activity - Assigned to user': nth(STAFF, i + 2).email,
        'Activity - Priority': priority?.[0] ?? null,
        'Activity - Note': text,
        'Activity - Add time': american(created()),
        ...cells,
      },
      {
        title: subject,
        activity_type: newOption(type),
        due,
        done,
        completed_at: completed ?? undefined,
        ...ownedBy('assignee', i + 2),
        priority: priority ? option(priority[1]) : undefined,
        description: text,
        ...values,
      },
    );
  });
  blank(rows, [7, 29], 'Activity - Subject', 'title');
  blank(rows, [15], 'Activity - Type', 'activity_type');
  blank(rows, [9, 24], 'Activity - Due date', 'due');
  blank(rows, [36], 'Activity - Assigned to user', 'assignee', 'ownerId');
  blank(rows, [2, 18, 32], 'Activity - Note', 'description');
  blank(rows, [27], 'Activity - Add time');
  return rows;
}

// ---------- notes ----------

const NOTE_COLUMNS = columnsOf({
  'Note - ID': 'sourceId',
  'Note - Content': ['body'],
  'Note - Add time': null,
  'Note - User': ['author', 'ownerId'],
  ...PARENT_COLUMNS,
});

function notes(): Draft[] {
  const created = createdAt('pipedrive notes');
  const rows = Array.from({ length: 42 }, (_, i): Draft => {
    const at = (i * 11) % SALES.length;
    const body = i % 6 === 1 ? nth(SHORT_NOTES, i) : nth(SALES, i).text;
    const on = { deal: i % 3 === 0, organisation: i % 3 !== 2, person: i % 3 !== 1 };
    const { cells, values } = parents(at, on);
    return draft(
      noteId(i),
      {
        'Note - ID': noteId(i),
        'Note - Content': body,
        'Note - Add time': american(created()),
        'Note - User': nth(STAFF, i + 1).email,
        ...cells,
      },
      { body, ...ownedBy('author', i + 1), ...values },
    );
  });
  // A note that is only a picture.
  blank(rows, [14], 'Note - Content', 'body');
  blank(rows, [20], 'Note - User', 'author', 'ownerId');
  blank(rows, [8], 'Note - Add time');
  return rows;
}

// ---------- the export ----------

export function pipedriveEn(): VendorExport {
  const about = (name: string, profileTable: string, type: string) => ({
    file: `${name}.csv`,
    name,
    profileTable,
    type,
  });
  const tables = [
    recordTable(about(PERSONS, 'people', 'contact'), PERSON_COLUMNS, persons()),
    recordTable(
      about(ORGANIZATIONS, 'organizations', 'company'),
      ORGANIZATION_COLUMNS,
      organizations(),
    ),
    recordTable(about(DEALS, 'deals', 'deal'), DEAL_COLUMNS, deals()),
    recordTable(about(ACTIVITIES, 'activities', 'task'), ACTIVITY_COLUMNS, activities()),
    recordTable(about(NOTES, 'notes', 'note'), NOTE_COLUMNS, notes()),
  ];
  return {
    id: 'pipedrive-en',
    profile: 'pipedrive',
    language: 'en',
    files: tables.map((table) => ({ name: table.file, content: utf8(csv(table)) })),
    tables,
  };
}
