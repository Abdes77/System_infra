// A made-up Jobber for the kit (kit.ts). It runs each document against the test schema of
// jobber-schema.ts, so a field that was not asked for is not in the answer. Names, paths and numbers
// are those of the reports of TIMPVJS01 and TIMPVJS02; none was confirmed on a current page of
// Jobber's. Stricter than a vendor may be: it takes only documents `checkDocument` passes, wants the
// content type, and refuses a sort or a filter it does not know. A custom value of a kind nobody
// knows cannot come out of the schema and is written into the finished answer. Every person, firm,
// address and number is invented.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import {
  type DocumentNode,
  executeSync,
  type FieldNode,
  GraphQLError,
  Kind,
  parse,
  type SelectionSetNode,
} from 'graphql';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';
import { checkDocument, costOf, jobberSchema } from './jobber-schema.ts';

const HOST = 'api.getjobber.com';
const PATH = '/api/graphql';
const POOL = 10_000;
const RESTORE = 500;
const OLD_VERSION = '2025-04-16';

/** An id as Jobber writes one (`EncodedId`): base64, with its padding. */
export const gid = (type: string, n: number): string =>
  Buffer.from(`gid://Jobber/${type}/${n}`).toString('base64');

type Row = Record<string, unknown>;
type ListName =
  | 'clients'
  | 'properties'
  | 'requests'
  | 'quotes'
  | 'jobs'
  | 'visits'
  | 'invoices'
  | 'users';
const CUSTOM_OBJECTS = ['clients', 'properties', 'quotes', 'jobs', 'invoices'] as const;
const CHANGING = ['clients', 'requests', 'quotes', 'jobs', 'invoices'];

// ---------- times ----------

const MINUTE = 60_000;
const START = {
  clients: Date.UTC(2026, 2, 2, 8),
  requests: Date.UTC(2026, 2, 3, 8),
  quotes: Date.UTC(2026, 2, 4, 8),
  invoices: Date.UTC(2026, 2, 5, 8),
};
const JOBS_AT = Date.UTC(2026, 2, 6, 12);
/** As the vendor writes a time: no parts of a second unless there are some. */
const time = (ms: number): string => new Date(ms).toISOString().replace('.000Z', 'Z');
const CREATED = '2026-01-15T09:30:00Z';
/** `since.at` of each object, and the row of the making order that changed at exactly that time. */
const BOUNDARY = { clients: 150, requests: 70, quotes: 40, invoices: 75 };

/** The time of row `i`; the row before the boundary is 1 ms older than it. */
const updated = (list: keyof typeof BOUNDARY, i: number): string => {
  const k = BOUNDARY[list];
  return time(i === k - 1 ? START[list] + k * MINUTE - 1 : START[list] + i * MINUTE);
};

/** 119 times, oldest first: 67 older, one 1 ms older, five at the time, 46 newer. Job 31 has none. */
const JOB_TIMES: (string | null)[] = Array.from({ length: 119 }, (_, i) => {
  if (i < 67) return time(JOBS_AT - (67 - i) * MINUTE);
  if (i === 67) return time(JOBS_AT - 1);
  return time(i < 73 ? JOBS_AT : JOBS_AT + (i - 72) * MINUTE);
});
JOB_TIMES.splice(30, 0, null);

// ---------- custom fields ----------

type Kinds = 'TEXT' | 'NUMERIC' | 'TRUE_FALSE' | 'AREA' | 'DROPDOWN' | 'LINK';
interface Definition {
  appliesTo: string;
  valueType: Kinds;
  id: string;
  name: string;
  unit: string | null;
  dropdownOptions: string[] | null;
}

const APPLIES: Record<string, string> = {
  clients: 'ALL_CLIENTS',
  properties: 'ALL_PROPERTIES',
  quotes: 'ALL_QUOTES',
  jobs: 'ALL_JOBS',
  invoices: 'ALL_INVOICES',
};

function definitionsOfStart(): Definition[] {
  let n = 0;
  const def = (
    appliesTo: string,
    valueType: Kinds,
    name: string,
    unit: string | null = null,
    dropdownOptions: string[] | null = null,
  ): Definition => {
    n += 1;
    const id = gid('CustomFieldConfiguration', n);
    return { appliesTo, valueType, id, name, unit, dropdownOptions };
  };
  return [
    def('ALL_CLIENTS', 'TEXT', 'Gate code'),
    def('ALL_CLIENTS', 'TEXT', 'title'),
    def('ALL_CLIENTS', 'TEXT', 'Twin'),
    def('ALL_CLIENTS', 'TEXT', 'Twin'),
    def('ALL_CLIENTS', 'TEXT', 'Color'),
    def('ALL_CLIENTS', 'NUMERIC', 'Lot size', 'm2'),
    def('ALL_CLIENTS', 'NUMERIC', 'Dogs'),
    def('ALL_CLIENTS', 'TRUE_FALSE', 'Has alarm'),
    def('ALL_CLIENTS', 'AREA', 'Yard'),
    def('ALL_CLIENTS', 'DROPDOWN', 'Color', null, ['Red', 'Green', 'Blue']),
    def('ALL_CLIENTS', 'LINK', 'Folder'),
    def('ALL_PROPERTIES', 'TEXT', 'Access'),
    def('ALL_PROPERTIES', 'DROPDOWN', 'Roof', null, ['Tile', 'Metal']),
    def('ALL_QUOTES', 'NUMERIC', 'Margin', '%'),
    def('ALL_JOBS', 'TEXT', 'Crew'),
    def('ALL_INVOICES', 'TEXT', 'PO number'),
    def('TEAM', 'TEXT', 'Shirt size'),
    def('TEAM', 'NUMERIC', 'Badge'),
  ];
}

const text = (label: string, valueText: string) => ({
  __typename: 'CustomFieldText',
  label,
  valueText,
});
const numeric = (label: string, valueNumeric: number, unit: string | null = null) => ({
  __typename: 'CustomFieldNumeric',
  label,
  valueNumeric,
  unit,
});
const flag = (label: string, valueTrueFalse: boolean) => ({
  __typename: 'CustomFieldTrueFalse',
  label,
  valueTrueFalse,
});
const dropdown = (label: string, valueDropdown: string) => ({
  __typename: 'CustomFieldDropdown',
  label,
  valueDropdown,
});
const area = (label: string, length: number, width: number) => ({
  __typename: 'CustomFieldArea',
  label,
  valueArea: { length, width },
});
const link = (label: string) => ({ __typename: 'CustomFieldLink', label });
/** A kind the schema has not: it goes through `execute` as a text under this label. */
const UNKNOWN_LABEL = 'Stars';
const UNKNOWN_KIND = 'CustomFieldRating';

// ---------- the data ----------

const FIRST = ['Alva', 'Bosse', 'Cilla', 'Didrik', 'Elsa', 'Folke', 'Greta', 'Hugo'];
const LAST = ['Aspvik', 'Brolund', 'Castberg', 'Dalstrand', 'Ekmyr', 'Forsby', 'Granlo'];
const pick = (list: readonly string[], n: number): string => list[n % list.length] as string;
const range = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
const phone = (n: number): string => `+46 70 174 06 ${String(n % 100).padStart(2, '0')}`;
const ref = (type: string, n: number) => ({ id: gid(type, n) });
const address = (n: number): Row => ({
  street1: `Hamngatan ${n}`,
  street2: null,
  city: 'Uddevalla',
  province: 'Västra Götaland',
  postalCode: '451 34',
  country: 'Sweden',
});

// The last character is never half of an emoji.
export const LONG_NAME =
  `<b>Kvarn & Söner</b>\r\n<script>x()</script>\n😀 ${'å😀 lång '.repeat(4_000)}`
    .slice(0, 30_000)
    .replace(/[\ud800-\udbff]$/, '!');

function plainClient(i: number): Row {
  const n = i + 1;
  const first = pick(FIRST, n);
  const last = pick(LAST, n);
  return {
    id: gid('Client', n),
    isCompany: false,
    isLead: false,
    isArchived: false,
    companyName: null,
    title: null,
    firstName: first,
    lastName: last,
    name: `${first} ${last}`,
    secondaryName: null,
    emails: [{ address: `client${n}@example.com`, description: 'Main', primary: true }],
    phones: [{ number: phone(n), description: 'Mobile', primary: true, smsAllowed: true }],
    tags: [],
    billingAddress: address(n),
    balance: 0,
    createdAt: CREATED,
    updatedAt: updated('clients', i),
    jobberWebUri: `https://secure.getjobber.com/clients/${n}`,
    notes: [],
    customFields: [text('Gate code', `G${n}`), flag('Has alarm', false)],
  };
}

/** The clients that are not plain, by their place in the making order (from 0). */
const SPECIAL: Record<number, Row> = {
  // Everything filled.
  50: {
    isCompany: true,
    isLead: false,
    isArchived: false,
    companyName: 'Kajens Fastigheter AB',
    title: 'Dr',
    firstName: 'Ingrid',
    lastName: 'Vassmark',
    name: 'Kajens Fastigheter AB',
    secondaryName: 'Ingrid Vassmark',
    emails: [{ address: 'ingrid@example.com', description: 'Work', primary: true }],
    phones: [{ number: '+46 70 174 06 05', description: 'Work', primary: true, smsAllowed: false }],
    tags: [{ label: 'VIP' }, { label: 'North' }],
    billingAddress: {
      street1: 'Varvsvägen 2',
      street2: 'Floor 3',
      city: 'Göteborg',
      province: 'Västra Götaland',
      postalCode: '417 64',
      country: 'Sweden',
    },
    balance: 1234.5,
    customFields: [
      text('Gate code', '4411'),
      text('title', 'Harbour master'),
      text('Twin', 'first twin'),
      text('Twin', 'second twin'),
      text('Color', 'teal'),
      numeric('Lot size', 640.5, 'm2'),
      numeric('Dogs', 0),
      flag('Has alarm', true),
      area('Yard', 12, 8.5),
      dropdown('Color', 'Green'),
      link('Folder'),
    ],
  },
  // Nothing but an id.
  51: {
    isCompany: null,
    isLead: null,
    isArchived: null,
    companyName: null,
    title: null,
    firstName: null,
    lastName: null,
    name: null,
    secondaryName: null,
    emails: null,
    phones: null,
    tags: null,
    billingAddress: null,
    balance: null,
    createdAt: null,
    updatedAt: null,
    jobberWebUri: null,
    customFields: null,
  },
  52: {
    isCompany: true,
    companyName: 'Fyrens Bygg',
    firstName: null,
    lastName: null,
    name: 'Fyrens Bygg',
    // Lists that are there and hold nothing; the client before has none at all.
    emails: [],
    phones: [],
  },
  53: { firstName: 'Saga', lastName: null, name: 'Saga' },
  54: {
    emails: [
      { address: 'old@example.com', description: 'Old', primary: false },
      { address: 'new@example.com', description: 'New', primary: true },
    ],
  },
  55: {
    phones: [
      { number: '+46 70 174 06 11', description: 'Home', primary: false, smsAllowed: false },
      { number: '+46 70 174 06 12', description: 'Boat', primary: false, smsAllowed: true },
    ],
  },
  56: { tags: range(23).map((i) => ({ label: `tag ${i + 1}` })) },
  57: { tags: [{ label: 'paper|mail' }, { label: 'post' }] },
  58: { name: LONG_NAME },
  59: { isArchived: true },
  60: { isArchived: true },
  61: { isLead: true },
  62: { customFields: [{ __typename: 'CustomFieldText', label: UNKNOWN_LABEL, valueText: '5' }] },
};

/** How many notes a client has, by its place; the others have none. */
const CLIENT_NOTES: Record<number, number> = { 0: 1, 1: 10, 2: 11, 3: 25, 130: 2 };

const note = (n: number): Row => ({
  id: gid('Note', n),
  message: `Note ${n}: call before you come.`,
  createdAt: time(Date.UTC(2026, 1, 1) + n * MINUTE),
});
const plainLine = (n: number): Row => ({
  id: gid('LineItem', n),
  name: `Line ${n}`,
  description: 'Work and parts',
  quantity: 2,
  unitPrice: 150,
  totalPrice: 300,
  category: 'SERVICE',
  taxable: true,
  optional: false,
  recommended: false,
  textOnly: false,
});

/** Lines of the quotes by place; 19 and 39 end a page of 20 quotes, 44 ends the list. */
const QUOTE_LINES: Record<number, number> = {
  0: 3,
  1: 3,
  2: 3,
  3: 20,
  4: 21,
  5: 3,
  19: 47,
  39: 22,
  44: 21,
};

function makeData() {
  let noteNo = 0;
  const nextNote = () => {
    noteNo += 1;
    return note(noteNo);
  };
  const notes = (count: number) => range(count).map(nextNote);
  let lineNo = 0;
  const nextLine = () => {
    lineNo += 1;
    return plainLine(lineNo);
  };
  const lines = (count: number) => range(count).map(nextLine);
  /** Notes and lines of the objects that only tell how many. */
  const counted = (i: number, at: Record<number, number>) => notes(at[i] ?? 0);
  const countedLines = (i: number, at: Record<number, number>) => lines(at[i] ?? 0);

  const clients = range(163).map((i): Row => {
    return { ...plainClient(i), ...SPECIAL[i], notes: notes(CLIENT_NOTES[i] ?? 0) };
  });

  const properties = range(80).map(
    (i): Row => ({
      id: gid('Property', i + 1),
      client: ref('Client', i + 1),
      name: `Yard ${i + 1}`,
      address: address(i + 101),
      isBillingAddress: i % 2 === 0,
      customFields: [text('Access', 'Side gate'), dropdown('Roof', 'Tile')],
    }),
  );

  const requests = range(80).map(
    (i): Row => ({
      id: gid('Request', i + 1),
      title: `Request ${i + 1}`,
      requestStatus: i === 7 ? 'waiting_for_tide' : i === 0 ? 'assessment_completed' : 'new',
      source: 'Website',
      client: ref('Client', i + 1),
      property: ref('Property', i + 1),
      contactName: `${pick(FIRST, i)} ${pick(LAST, i)}`,
      companyName: i === 0 ? 'Fyrens Bygg' : null,
      email: `request${i + 1}@example.com`,
      phone: phone(i),
      createdAt: CREATED,
      updatedAt: updated('requests', i),
      notes: counted(i, { 0: 2, 60: 3 }),
    }),
  );

  const quotes = range(45).map((i): Row => {
    const own = lines(QUOTE_LINES[i] ?? 0);
    // One line twice in one answer: the second of the first quote comes again at once.
    if (i === 0) own.splice(2, 0, { ...own[1] });
    return {
      id: gid('Quote', i + 1),
      quoteNumber: `Q-${i + 1}`,
      title: `Quote ${i + 1}`,
      message: 'Thank you for asking.',
      quoteStatus: i === 0 ? 'awaiting_response' : 'draft',
      client: ref('Client', i + 1),
      property: ref('Property', i + 1),
      request: ref('Request', i + 1),
      amounts: {
        subtotal: 1000,
        discountAmount: 100,
        taxAmount: 225,
        depositAmount: 0,
        total: 1125,
      },
      discount: { rate: 10, type: 'Percent' },
      sentAt: i === 0 ? '2026-02-01T10:00:00Z' : null,
      createdAt: CREATED,
      updatedAt: updated('quotes', i),
      lineItems: own,
      notes: counted(i, { 0: 1, 30: 4 }),
      customFields: [numeric('Margin', 17.5, '%')],
    };
  });
  const [firstLine] = (quotes[0] as Row).lineItems as Row[];
  Object.assign(firstLine as Row, {
    name: 'Pier boards',
    description: 'Oak,\nplaned',
    quantity: 12.5,
    unitPrice: 80,
    totalPrice: 1000,
    category: 'PRODUCT',
    taxable: true,
    optional: false,
    recommended: true,
    textOnly: false,
  });

  const jobs = JOB_TIMES.map(
    (updatedAt, i): Row => ({
      id: gid('Job', i + 1),
      jobNumber: 1001 + i,
      title: `Job ${i + 1}`,
      instructions: 'Ring the bell.',
      jobStatus: i === 0 ? 'requires_invoicing' : 'active',
      jobType: i === 0 ? 'RECURRING' : 'ONE_OFF',
      billingType: i === 0 ? 'VISIT_BASED' : 'FIXED_PRICE',
      client: ref('Client', i + 1),
      property: ref('Property', (i % 80) + 1),
      quote: i < 45 ? ref('Quote', i + 1) : null,
      request: i < 80 ? ref('Request', i + 1) : null,
      startAt: '2026-03-10T07:00:00Z',
      endAt: '2026-03-11T16:00:00Z',
      completedAt: i === 0 ? '2026-03-11T15:45:00Z' : null,
      total: 4500.25,
      createdAt: CREATED,
      updatedAt,
      notes: counted(i, { 0: 2, 70: 1 }),
      lineItems: countedLines(i, { 0: 4, 100: 3 }),
      customFields: [text('Crew', 'Blue crew')],
    }),
  );

  const visits = range(80).map(
    (i): Row => ({
      id: gid('Visit', i + 1),
      title: `Visit ${i + 1}`,
      instructions: 'Bring the ladder.',
      startAt: '2026-03-12T08:00:00Z',
      endAt: '2026-03-12T10:00:00Z',
      allDay: false,
      isComplete: i === 0,
      completedAt: i === 0 ? '2026-03-12T10:05:00Z' : null,
      visitStatus: i === 0 ? 'COMPLETED' : 'UPCOMING',
      job: ref('Job', i + 1),
      client: ref('Client', i + 1),
      property: ref('Property', i + 1),
      invoice: i === 0 ? ref('Invoice', 1) : null,
      assignedUsers:
        i === 9
          ? range(12).map((u) => ref('User', u + 1))
          : i === 0
            ? [ref('User', 1), ref('User', 2)]
            : i % 4 === 3
              ? []
              : [ref('User', (i % 5) + 1)],
      createdAt: CREATED,
      notes: counted(i, { 1: 1, 55: 2 }),
      lineItems: countedLines(i, { 2: 5 }),
    }),
  );

  const invoices = range(80).map(
    (i): Row => ({
      id: gid('Invoice', i + 1),
      invoiceNumber: `INV-${i + 1}`,
      subject: `For services ${i + 1}`,
      message: 'Pay within 30 days.',
      invoiceStatus: i === 5 ? 'voided' : i === 0 ? 'paid' : 'awaiting_payment',
      issuedDate: '2026-02-01T00:00:00Z',
      dueDate: '2026-03-03T00:00:00Z',
      receivedDate: i === 0 ? '2026-02-20T00:00:00Z' : null,
      client: ref('Client', i + 1),
      jobs:
        i === 4
          ? range(12).map((j) => ref('Job', j + 1))
          : i === 0
            ? [ref('Job', 1), ref('Job', 2)]
            : [ref('Job', i + 1)],
      amounts: {
        subtotal: 800,
        discountAmount: 0,
        taxAmount: 200,
        depositAmount: 100,
        tipsTotal: 25,
        paymentsTotal: 900,
        invoiceBalance: 0.5,
        total: 1000,
      },
      createdAt: CREATED,
      updatedAt: updated('invoices', i),
      notes: counted(i, { 3: 6 }),
      lineItems: countedLines(i, { 0: 2, 79: 9 }),
      customFields: [text('PO number', 'PO-77')],
    }),
  );

  const users = range(75).map((i): Row => {
    const first = pick(FIRST, i);
    const last = pick(LAST, i);
    return {
      id: gid('User', i + 1),
      name: { first, last, full: `${first} ${last}` },
      email: { raw: `user${i + 1}@example.com` },
      phone: { raw: phone(i) },
      status: i < 55 ? 'ACTIVATED' : 'DEACTIVATED',
      isAccountOwner: i === 0,
      isAccountAdmin: i === 1,
    };
  });

  return {
    lists: { clients, properties, requests, quotes, jobs, visits, invoices, users },
    definitions: definitionsOfStart(),
    lineNo,
    noteNo,
  };
}

// ---------- the world ----------

export type HiddenType =
  | 'Client'
  | 'Property'
  | 'Request'
  | 'Quote'
  | 'Job'
  | 'Visit'
  | 'Invoice'
  | 'User'
  | 'Note'
  | 'LineItem'
  | 'Account'
  | 'CustomFieldConfiguration';

/** What the ids of a list's rows name. */
const TYPE_OF: Record<ListName, HiddenType> = {
  clients: 'Client',
  properties: 'Property',
  requests: 'Request',
  quotes: 'Quote',
  jobs: 'Job',
  visits: 'Visit',
  invoices: 'Invoice',
  users: 'User',
};

/** The keys of an answer under which objects of a type stand. */
const HOLDS: Record<HiddenType, readonly string[]> = {
  Client: ['clients', 'client'],
  Property: ['properties', 'property'],
  Request: ['requests', 'request'],
  Quote: ['quotes', 'quote'],
  Job: ['jobs', 'job'],
  Visit: ['visits'],
  Invoice: ['invoices', 'invoice'],
  User: ['users', 'assignedUsers'],
  Note: ['notes'],
  LineItem: ['lineItems'],
  Account: ['account'],
  CustomFieldConfiguration: ['customFieldConfigurations'],
};

export interface JobberWorld extends FakeWorld {
  answer(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply;
  pool(available: number, maximum?: number): void;
  /** 'nulls': null for each such object; 'nothing': no `data`; 'silent' (`User`): nobody assigned. */
  hide(type: HiddenType, how: 'nulls' | 'nothing' | 'silent'): void;
  touch(object: string, id: string, at: string): void;
  addLines(quoteId: string, n: number): void;
  setNotes(clientId: string, texts: readonly string[]): void;
  repeatLine(quoteId: string): void;
  shift(): void;
  /** A new row before or behind all others of a list, with no lines and notes; gives its id. */
  insertRow(object: string, where: 'first' | 'last'): string;
  oldVersion(): void;
  /** Moves a row behind all others of its list, as a vendor does that sorts by the last change. */
  moveLast(object: string, id: string): void;
  /** Takes away the first definition of a custom field of this name; the values stay. */
  deleteField(object: string, name: string): void;
  /** From now on `updatedAt: { after }` takes the very moment too; only one source says it does not. */
  inclusive(): void;
}

/** Where a row stands in its list: `rank` is its time when sorted, else 0; `seq` its making. */
interface Place {
  rank: number;
  seq: number;
}
interface Cursor {
  list: string;
  last: Place;
  given: number;
}

type Direction = 'ASCENDING' | 'DESCENDING' | null;
const order =
  (direction: Direction) =>
  (a: Place, b: Place): number => {
    if (a.rank !== b.rank) {
      return (a.rank < b.rank ? -1 : 1) * (direction === 'DESCENDING' ? -1 : 1);
    }
    return a.seq - b.seq;
  };

interface Args {
  first?: number | null;
  after?: string | null;
  filter?: {
    status?: string;
    updatedAt?: Record<string, string>;
    appliesTo?: string;
    valueType?: string;
  } | null;
  sort?: { key: string; direction: Direction }[] | null;
  id?: string;
}

const isObject = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The fields of the answer, each 1 point; a connection, its `nodes` and `pageInfo` cost nothing. */
function actualCost(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + actualCost(item), 0);
  if (!isObject(value)) return 0;
  let sum = 0;
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'pageInfo') continue;
    const free =
      key === 'nodes' ||
      key === 'edges' ||
      (isObject(inner) && ('nodes' in inner || 'pageInfo' in inner || 'totalCount' in inner));
    sum += (free ? 0 : 1) + actualCost(inner);
  }
  return sum;
}

const ACCOUNT = { id: gid('Account', 1), name: 'Nordkaj Service AB' };

/** A made-up Jobber; `account` is the account its tokens belong to. */
export function jobberWorld(account: { id: string; name: string } = ACCOUNT): JobberWorld {
  const data = makeData();
  const { lists, definitions } = data;
  /** The making order of a row, which stays when rows before it go. */
  const seqs = new WeakMap<Row, number>();
  let seq = 0;
  let before = 0;
  const seqOf = (row: Row): number => {
    let n = seqs.get(row);
    if (n === undefined) {
      seq += 1;
      n = seq;
      seqs.set(row, n);
    }
    return n;
  };
  for (const list of Object.values(lists)) {
    for (const row of list) {
      seqOf(row);
      for (const name of ['lineItems', 'notes'])
        for (const item of (row[name] as Row[]) ?? []) seqOf(item);
    }
  }

  const cursors = new Map<string, Cursor>();
  let cursorNo = 0;
  let lineNo = data.lineNo;
  let noteNo = data.noteNo;
  let added = 0;
  let inserted = 0;
  let shifted = false;
  let old = false;
  let inclusive = false;
  let pool: { available: number; maximum: number } | null = null;
  const hidden = new Map<HiddenType, 'nulls' | 'nothing' | 'silent'>();
  const repeats = new Set<string>();

  /** Plain base64 with a `+` and a `/` in it, often with padding: no source gives the form (F29). */
  const newCursor = (): string => {
    cursorNo += 1;
    return Buffer.from(`>>>???:${cursorNo}`).toString('base64');
  };

  /** One page of `rows`; `list` names the list, its filter and its order, and binds the cursor. */
  function connection(rows: Row[], list: string, args: Args, direction: Direction) {
    const size = Math.min(args.first ?? 100, 100);
    const place = (row: Row): Place => ({
      rank:
        direction === null
          ? 0
          : typeof row.updatedAt === 'string'
            ? Date.parse(row.updatedAt)
            : Number.POSITIVE_INFINITY,
      seq: seqOf(row),
    });
    const compare = order(direction);
    // Rows not seen yet take their number in the order of making, not in that of the sorting.
    rows.forEach(seqOf);
    const sorted = [...rows].sort((a, b) => compare(place(a), place(b)));
    let from = 0;
    let givenBefore = 0;
    if (args.after !== undefined && args.after !== null) {
      const cursor = cursors.get(args.after);
      if (cursor === undefined || cursor.list !== list) throw new GraphQLError('Invalid cursor');
      givenBefore = cursor.given;
      if (shifted) from = cursor.given;
      else {
        const at = sorted.findIndex((row) => compare(place(row), cursor.last) > 0);
        from = at < 0 ? sorted.length : at;
      }
    }
    const nodes = sorted.slice(from, from + size);
    const mint = (row: Row, given: number): string => {
      const made = newCursor();
      cursors.set(made, { list, last: place(row), given });
      return made;
    };
    const last = nodes.at(-1);
    return {
      nodes,
      totalCount: sorted.length,
      pageInfo: {
        hasNextPage: from + nodes.length < sorted.length,
        hasPreviousPage: from > 0,
        startCursor: null,
        endCursor: last === undefined ? null : mint(last, givenBefore + nodes.length),
      },
    };
  }

  /** The lines of a quote, with the first one again where `repeatLine` asked for it. */
  function lineConnection(quote: Row, args: Args) {
    const id = quote.id as string;
    const rows = quote.lineItems as Row[];
    const page = connection(rows, `lineItems:${id}`, args, null);
    const [first] = rows;
    if (!repeats.has(id) || first === undefined || page.nodes.includes(first)) return page;
    repeats.delete(id);
    const size = Math.min(args.first ?? 100, 100);
    const kept = page.nodes.slice(0, size - 1);
    if (kept.length === page.nodes.length) return { ...page, nodes: [first, ...kept] };
    // The page was full: what gives way for the repeated line comes with the next page.
    const made = newCursor();
    const before = cursors.get(args.after as string);
    const last = kept.at(-1);
    cursors.set(made, {
      list: `lineItems:${id}`,
      last:
        last === undefined ? (before?.last ?? { rank: 0, seq: 0 }) : { rank: 0, seq: seqOf(last) },
      given: (before?.given ?? 0) + kept.length,
    });
    return {
      ...page,
      nodes: [first, ...kept],
      pageInfo: { ...page.pageInfo, hasNextPage: true, endCursor: made },
    };
  }

  /** A row as the schema reads it: its lists answer as connections. */
  function view(row: Row): Row {
    const out: Row = { ...row };
    for (const name of ['tags', 'assignedUsers', 'jobs'] as const) {
      const items = row[name];
      // Nested rows have no cursor of their own here: no document asks for one.
      if (Array.isArray(items)) {
        out[name] = ({ first }: Args) => ({
          nodes: items.slice(0, Math.min(first ?? 100, 100)),
          totalCount: items.length,
          pageInfo: { hasNextPage: items.length > Math.min(first ?? 100, 100), endCursor: null },
        });
      }
    }
    for (const name of ['lineItems', 'notes'] as const) {
      const items = row[name];
      if (!Array.isArray(items)) continue;
      out[name] = (args: Args) =>
        name === 'lineItems'
          ? lineConnection(row, args)
          : connection(items as Row[], `notes:${row.id}`, args, null);
    }
    return out;
  }

  function listOf(name: ListName, args: Args) {
    let rows = lists[name];
    const filter = args.filter ?? undefined;
    const since = filter?.updatedAt;
    if (since !== undefined && since !== null) {
      const { after, ...others } = since;
      if (after === undefined || Object.keys(others).length > 0) {
        throw new GraphQLError('Unsupported filter');
      }
      const from = Date.parse(after);
      rows = rows.filter((row) => {
        const at = Date.parse(row.updatedAt as string);
        return inclusive ? at >= from : at > from;
      });
    }
    if (filter?.status !== undefined) rows = rows.filter((row) => row.status === filter.status);
    let direction: Direction = null;
    if (args.sort !== undefined && args.sort !== null) {
      const [sort] = args.sort;
      if (args.sort.length !== 1 || sort?.key !== 'UPDATED_AT')
        throw new GraphQLError('Unsupported sort');
      direction = sort.direction;
    }
    const key = `${name}:${JSON.stringify([args.filter ?? null, direction])}`;
    const page = connection(rows, key, args, direction);
    const nodes = page.nodes.map(view);
    return { ...page, nodes, edges: nodes.map((node) => ({ node, cursor: null })) };
  }

  const one = (name: ListName, id: string | undefined): Row | null => {
    const found = lists[name].find((row) => row.id === id);
    return found === undefined ? null : view(found);
  };

  const root = {
    ...Object.fromEntries(
      (Object.keys(lists) as ListName[]).map((name) => [name, (args: Args) => listOf(name, args)]),
    ),
    client: ({ id }: Args) => one('clients', id),
    quote: ({ id }: Args) => one('quotes', id),
    account: () => ({ ...account }),
    customFieldConfigurations: (args: Args) => {
      const { appliesTo, valueType } = args.filter ?? {};
      const rows = definitions.filter(
        (d) =>
          (appliesTo === undefined || d.appliesTo === appliesTo) &&
          (valueType === undefined || d.valueType === valueType),
      ) as unknown as Row[];
      return connection(rows, `definitions:${appliesTo}:${valueType}`, args, null);
    },
  };

  /** Writes what the schema cannot say, and hides what the app may not read. */
  function finish(value: unknown, errors: Set<string>, rootKey: string): unknown {
    if (Array.isArray(value)) return value.map((item) => finish(item, errors, rootKey));
    if (!isObject(value)) return value;
    if (value.__typename === 'CustomFieldText' && value.label === UNKNOWN_LABEL) {
      return { __typename: UNKNOWN_KIND };
    }
    const out: Row = {};
    for (const [key, inner] of Object.entries(value)) {
      let next = finish(inner, errors, rootKey);
      for (const [type, how] of hidden) {
        if (!HOLDS[type].includes(key) || next === null) continue;
        if (how === 'silent') {
          if (key === 'assignedUsers' && isObject(next)) {
            // Only what was asked for: a document without `pageInfo` must not get one here.
            next = {
              ...next,
              ...('nodes' in next && { nodes: [] }),
              ...('totalCount' in next && { totalCount: 0 }),
              ...(isObject(next.pageInfo) && {
                pageInfo: { ...next.pageInfo, hasNextPage: false },
              }),
            };
          }
          continue;
        }
        if (how === 'nothing') {
          errors.add(
            `The field ${rootKey} on an object of type Query was hidden due to permissions`,
          );
          continue;
        }
        errors.add(`An object of type ${type} was hidden due to permissions`);
        if (isObject(next) && Array.isArray(next.nodes)) {
          next = { ...next, nodes: next.nodes.map(() => null) };
        } else next = null;
      }
      out[key] = next;
    }
    return out;
  }

  const reply = (status: number, body: unknown): TestReply => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  function answer(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply {
    if (req.path !== PATH) return reply(404, { message: 'Not found' });
    if (req.method !== 'POST') return reply(405, { message: 'Method not allowed' });
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (token === undefined || !tokens.has(token)) return reply(401, { message: 'Unauthorized' });
    const version = req.headers['x-jobber-graphql-version'];
    if (!version) return reply(400, { message: 'No API version' });
    const sent = sentOf(req);
    if (sent === null || !/^application\/json\b/.test(req.headers['content-type'] ?? '')) {
      return reply(400, { message: 'Bad request' });
    }
    const { query } = sent;
    const variables = { ...sent.variables };
    const maximum = pool?.maximum ?? POOL;
    const available = pool?.available ?? maximum;
    const extensions = (requested: number, actual: number) => ({
      cost: {
        requestedQueryCost: requested,
        actualQueryCost: actual,
        throttleStatus: {
          maximumAvailable: maximum,
          currentlyAvailable: available - actual,
          restoreRate: RESTORE,
        },
      },
      versioning: old
        ? { version: OLD_VERSION, warning: 'This version of the API will be removed soon' }
        : { version },
    });
    const failed = (message: string, requested = 0, code?: string) =>
      reply(200, {
        errors: [{ message, ...(code && { extensions: { code } }) }],
        extensions: extensions(requested, 0),
      });

    const why = checkDocument(query, variables);
    if (why !== null) return failed(why);
    // More than 100 is cut without a word.
    if (typeof variables.first === 'number') variables.first = Math.min(variables.first, 100);
    const requested = costOf(query, variables);
    if (requested > Math.min(available, maximum))
      return failed('Throttled', requested, 'THROTTLED');

    const document = parse(query);
    const result = executeSync({
      schema: jobberSchema,
      document,
      rootValue: root,
      variableValues: variables,
    });
    const [error] = result.errors ?? [];
    if (error !== undefined) return failed(error.message, requested);
    const errors = new Set<string>();
    const top = rootField(document);
    const rootKey = top?.name.value ?? '';
    const shown = top === undefined ? rootKey : nameInAnswer(top);
    // What is hidden is told by the vendor's own name of a list, whatever the document calls it.
    const data = renamed(JSON.parse(JSON.stringify(result.data)), shown, rootKey);
    const made = renamed(finish(data, errors, rootKey) as Row, rootKey, shown);
    const nothing = [...errors].some((message) => message.startsWith('The field'));
    return reply(200, {
      ...(!nothing && { data: made }),
      ...(errors.size > 0 && { errors: [...errors].map((message) => ({ message })) }),
      extensions: extensions(requested, Math.min(requested, actualCost(made))),
    });
  }

  const find = (name: ListName, id: string): Row => {
    const row = lists[name].find((r) => r.id === id);
    if (row === undefined) throw new Error(`fake: no ${name} ${id}`);
    return row;
  };

  return {
    answer,
    addField(object) {
      if (!(CUSTOM_OBJECTS as readonly string[]).includes(object)) return;
      added += 1;
      const name = `Added ${added}`;
      definitions.push({
        appliesTo: APPLIES[object] as string,
        valueType: 'TEXT',
        id: gid('CustomFieldConfiguration', 100 + added),
        name,
        unit: null,
        dropdownOptions: null,
      });
      for (const row of lists[object as ListName]) {
        row.customFields = [...((row.customFields as Row[] | null) ?? []), text(name, 'new')];
      }
    },
    deleteRow(name, id) {
      const nested = { quote_lines: ['quotes', 'lineItems'], client_notes: ['clients', 'notes'] }[
        name as 'quote_lines'
      ];
      if (nested !== undefined) {
        const [list, member] = nested as [ListName, string];
        for (const row of lists[list]) {
          row[member] = (row[member] as Row[]).filter((item) => item.id !== id);
        }
        return;
      }
      const rows = lists[name as ListName];
      const at = rows?.findIndex((row) => row.id === id) ?? -1;
      if (at >= 0) rows.splice(at, 1);
    },
    // The vendor gives no marks.
    change() {},
    expireMarks() {},
    expireCursors() {
      cursors.clear();
    },
    pool(available, maximum = POOL) {
      pool = { available, maximum };
    },
    hide(type, how) {
      if (how === 'silent' && type !== 'User') throw new Error('fake: only users go silently');
      hidden.set(type, how);
    },
    touch(object, id, at) {
      if (!CHANGING.includes(object)) throw new Error(`fake: ${object} has no updatedAt`);
      find(object as ListName, id).updatedAt = at;
    },
    addLines(quoteId, n) {
      const quote = find('quotes', quoteId);
      const more = range(n).map(() => {
        lineNo += 1;
        return plainLine(lineNo);
      });
      more.forEach(seqOf);
      quote.lineItems = [...(quote.lineItems as Row[]), ...more];
    },
    setNotes(clientId, texts) {
      const notes = texts.map((message) => {
        noteNo += 1;
        return { ...note(noteNo), message };
      });
      notes.forEach(seqOf);
      find('clients', clientId).notes = notes;
    },
    repeatLine(quoteId) {
      find('quotes', quoteId);
      repeats.add(quoteId);
    },
    shift() {
      shifted = true;
    },
    insertRow(object, where) {
      if (!Object.hasOwn(lists, object)) throw new Error(`fake: no list ${object}`);
      const name = object as ListName;
      const rows = lists[name];
      const beside = rows.at(where === 'first' ? 0 : -1);
      if (beside === undefined) throw new Error(`fake: ${object} is empty`);
      inserted += 1;
      const id = gid(TYPE_OF[name], 9_000 + inserted);
      const row: Row = {
        ...beside,
        id,
        ...('notes' in beside && { notes: [] }),
        ...('lineItems' in beside && { lineItems: [] }),
        ...(name === 'users' && { isAccountOwner: false, isAccountAdmin: false }),
      };
      if (where === 'first') {
        before -= 1;
        seqs.set(row, before);
        rows.unshift(row);
      } else {
        seqOf(row);
        rows.push(row);
      }
      return id;
    },
    moveLast(object, id) {
      const rows = lists[object as ListName];
      const row = find(object as ListName, id);
      rows.push(...rows.splice(rows.indexOf(row), 1));
      seq += 1;
      seqs.set(row, seq);
    },
    deleteField(object, name) {
      const at = definitions.findIndex((d) => d.appliesTo === APPLIES[object] && d.name === name);
      if (at < 0) throw new Error(`fake: ${object} has no custom field ${name}`);
      definitions.splice(at, 1);
    },
    oldVersion() {
      old = true;
    },
    inclusive() {
      inclusive = true;
    },
  };
}

// ---------- what a request says ----------

/** The body as the fake takes it: exactly `query` and `variables`. */
function sentOf(req: Pick<RecordedRequest, 'body'>): { query: string; variables: Row } | null {
  let body: unknown;
  try {
    body = JSON.parse(req.body);
  } catch {
    return null;
  }
  if (!isObject(body) || Object.keys(body).sort().join() !== 'query,variables') return null;
  const { query, variables } = body;
  return typeof query === 'string' && isObject(variables) ? { query, variables } : null;
}

const fieldsOf = (set: SelectionSetNode | undefined): FieldNode[] =>
  (set?.selections ?? []).filter((s): s is FieldNode => s.kind === Kind.FIELD);

function rootField(document: DocumentNode): FieldNode | undefined {
  const [operation] = document.definitions;
  return operation?.kind === Kind.OPERATION_DEFINITION
    ? fieldsOf(operation.selectionSet)[0]
    : undefined;
}

/** The name a field has in the answer: its alias, when the document gives one. */
const nameInAnswer = (field: FieldNode): string => field.alias?.value ?? field.name.value;

const renamed = (row: Row, from: string, to: string): Row =>
  Object.fromEntries(Object.entries(row).map(([key, value]) => [key === from ? to : key, value]));

/** The root field of a request's document, and the list of lines or notes that holds its rows. */
function rowsOf(req: RecordedRequest): { root: FieldNode; nested: string | null } | null {
  const sent = sentOf(req);
  if (sent === null) return null;
  let root: FieldNode | undefined;
  try {
    root = rootField(parse(sent.query));
  } catch {
    return null;
  }
  if (root === undefined) return null;
  const name = root.name.value;
  if (name === 'account' || name === 'customFieldConfigurations') return null;
  const member = name.startsWith('quote')
    ? 'lineItems'
    : name.startsWith('client')
      ? 'notes'
      : null;
  const inside = fieldsOf(root.selectionSet);
  const parent = name === 'quote' || name === 'client';
  const holders = parent
    ? inside
    : fieldsOf(inside.find((f) => f.name.value === 'nodes')?.selectionSet);
  const nested = holders.find(
    (f) =>
      f.name.value === member && fieldsOf(f.selectionSet).some((g) => g.name.value === 'nodes'),
  );
  return { root, nested: nested === undefined ? null : member };
}

/** The outermost `first` of a page of rows. */
function asked(req: RecordedRequest): number | null {
  const found = rowsOf(req);
  if (found === null) return null;
  const variables = sentOf(req)?.variables ?? {};
  const queue = [found.root];
  for (const field of queue) {
    const value = field.arguments?.find((a) => a.name.value === 'first')?.value;
    if (value?.kind === Kind.INT) return Number(value.value);
    if (value?.kind === Kind.VARIABLE) return Number(variables[value.name.value]);
    queue.push(...fieldsOf(field.selectionSet));
  }
  return null;
}

function edit(req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject {
  const found = rowsOf(req);
  const out = JSON.parse(JSON.stringify(body)) as JsonObject;
  if (found === null || !isObject(out.data)) return out;
  const top = (out.data as Row)[nameInAnswer(found.root)];
  if (!isObject(top)) return out;
  const parents = Array.isArray(top.nodes) ? (top.nodes as Row[]) : [top];
  const connections = (
    found.nested === null ? [top] : parents.map((p) => p?.[found.nested as string])
  ).filter(isObject);
  for (const one of connections) {
    if (Array.isArray(one.nodes)) {
      const row = change.row;
      one.nodes = change.noRows ? [] : row ? (one.nodes as JsonObject[]).map(row) : one.nodes;
    }
    if (change.next !== undefined) {
      one.pageInfo = {
        ...(one.pageInfo as Row),
        hasNextPage: true,
        endCursor: change.next as Json,
      };
    }
  }
  return out;
}

// ---------- what the kit is told ----------

const since = '2026-03-02T10:29:59Z';
const paged = { first: 50, cursor: 'abc=' };
const LISTS = [
  'clients',
  'properties',
  'requests',
  'quotes',
  'jobs',
  'visits',
  'invoices',
  'users_activated',
  'users_deactivated',
  'quote_lines',
  'client_notes',
];
const inputs: Record<string, JsonObject[]> = {
  import_account: [{}],
  current_account: [{}],
  import_page: [
    ...LISTS.map((list) => ({ list, ...paged })),
    ...['clients', 'requests', 'quotes', 'invoices'].map((list) => ({
      list,
      ...paged,
      updated_since: since,
    })),
    { list: 'jobs', ...paged, newest_first: true },
    { list: 'quote_lines', ...paged, ids_only: true },
    { list: 'client_notes', ...paged, ids_only: true },
  ],
  import_rest: [
    { list: 'quote_lines', id: gid('Quote', 20), ...paged },
    { list: 'client_notes', id: gid('Client', 4), ...paged },
  ],
  import_fields: [...CUSTOM_OBJECTS, 'team'].flatMap((object) =>
    ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'].map((kind) => ({
      object,
      kind,
      cursor: 'abc=',
    })),
  ),
};

/** What a row of `list` changed at, in the form a source gives it. */
const changed = (list: keyof typeof BOUNDARY, i: number): string =>
  new Date(updated(list, i)).toISOString();

/** The rows 1 to `count`; `cells` are written out for the places that have some. */
const rowsFor = (
  type: string,
  count: number,
  changedAt: (i: number) => string | null,
  cells: Record<number, NonNullable<FakeRow['cells']>>,
): FakeRow[] =>
  range(count).map((i) => ({
    id: gid(type, i + 1),
    changedAt: changedAt(i),
    ...(cells[i] && { cells: cells[i] }),
  }));
const never = () => null;
const sinceOf = (type: string, list: keyof typeof BOUNDARY, count: number) => ({
  at: changed(list, BOUNDARY[list]),
  ids: range(count - BOUNDARY[list]).map((i) => gid(type, BOUNDARY[list] + i + 1)),
});

const ADDRESS = ['street1', 'street2', 'city', 'province', 'postalCode', 'country'];
const CUSTOM_OF_CLIENTS = [
  'Gate code',
  'title_2',
  'Twin',
  'Twin_2',
  'Color',
  'Lot size',
  'Dogs',
  'Has alarm',
  'Yard_length',
  'Yard_width',
  'Color_2',
  'Folder',
];

const CLIENTS: FakeObject = {
  key: 'clients',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'isCompany',
    'companyName',
    'title',
    'firstName',
    'lastName',
    'name',
    'secondaryName',
    'emails',
    'emails_all',
    'phones',
    'phones_all',
    ...ADDRESS.map((part) => `billingAddress_${part}`),
    'isLead',
    'isArchived',
    'balance',
    'tags',
    'createdAt',
    'updatedAt',
    'jobberWebUri',
    ...CUSTOM_OF_CLIENTS,
  ],
  rows: rowsFor('Client', 163, (i) => (i === 51 ? null : changed('clients', i)), {
    50: {
      id: gid('Client', 51),
      isCompany: 'true',
      companyName: 'Kajens Fastigheter AB',
      title: 'Dr',
      firstName: 'Ingrid',
      lastName: 'Vassmark',
      name: 'Kajens Fastigheter AB',
      secondaryName: 'Ingrid Vassmark',
      emails: 'ingrid@example.com',
      emails_all: '[{"address":"ingrid@example.com","description":"Work","primary":true}]',
      phones: '+46 70 174 06 05',
      phones_all:
        '[{"number":"+46 70 174 06 05","description":"Work","primary":true,"smsAllowed":false}]',
      billingAddress_street1: 'Varvsvägen 2',
      billingAddress_street2: 'Floor 3',
      billingAddress_city: 'Göteborg',
      billingAddress_province: 'Västra Götaland',
      billingAddress_postalCode: '417 64',
      billingAddress_country: 'Sweden',
      isLead: 'false',
      isArchived: 'false',
      balance: '1234.5',
      tags: 'VIP|North',
      createdAt: '2026-01-15T09:30:00.000Z',
      updatedAt: '2026-03-02T08:50:00.000Z',
      jobberWebUri: 'https://secure.getjobber.com/clients/51',
      'Gate code': '4411',
      title_2: 'Harbour master',
      Twin: null,
      Twin_2: null,
      Color: 'teal',
      'Lot size': '640.5',
      Dogs: '0',
      'Has alarm': 'true',
      Yard_length: '12',
      Yard_width: '8.5',
      Color_2: 'Green',
      Folder: null,
    },
    51: {
      id: gid('Client', 52),
      isCompany: null,
      name: null,
      updatedAt: null,
      emails: null,
      phones: null,
      billingAddress_city: null,
      balance: null,
      tags: null,
      'Gate code': null,
    },
    52: {
      isCompany: 'true',
      companyName: 'Fyrens Bygg',
      firstName: null,
      name: 'Fyrens Bygg',
      emails: null,
      emails_all: null,
      phones: null,
      phones_all: null,
    },
    53: { firstName: 'Saga', lastName: null, name: 'Saga' },
    54: { emails: 'new@example.com' },
    55: { phones: '+46 70 174 06 11' },
    56: {
      tags:
        'tag 1|tag 2|tag 3|tag 4|tag 5|tag 6|tag 7|tag 8|tag 9|tag 10|' +
        'tag 11|tag 12|tag 13|tag 14|tag 15|tag 16|tag 17|tag 18|tag 19|tag 20',
    },
    57: { tags: 'paper/mail|post' },
    58: { name: LONG_NAME },
    59: { isArchived: 'true' },
    60: { isArchived: 'true' },
    61: { isLead: 'true' },
    62: { Color: null },
    149: { updatedAt: '2026-03-02T10:29:59.999Z' },
  }),
  since: sinceOf('Client', 'clients', 163),
  raw: { id: 'id', text: 'name', textColumn: 'name' },
};

const PROPERTIES: FakeObject = {
  key: 'properties',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: [
    'id',
    'client',
    'name',
    ...ADDRESS.map((part) => `address_${part}`),
    'isBillingAddress',
    'Access',
    'Roof',
  ],
  rows: rowsFor('Property', 80, never, {
    0: {
      id: gid('Property', 1),
      client: gid('Client', 1),
      name: 'Yard 1',
      address_street1: 'Hamngatan 101',
      address_street2: null,
      address_city: 'Uddevalla',
      address_province: 'Västra Götaland',
      address_postalCode: '451 34',
      address_country: 'Sweden',
      isBillingAddress: 'true',
      Access: 'Side gate',
      Roof: 'Tile',
    },
  }),
  raw: { id: 'id', text: 'name', textColumn: 'name' },
};

const REQUESTS: FakeObject = {
  key: 'requests',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'title',
    'requestStatus',
    'source',
    'client',
    'property',
    'contactName',
    'companyName',
    'email',
    'phone',
    'createdAt',
    'updatedAt',
  ],
  rows: rowsFor('Request', 80, (i) => changed('requests', i), {
    0: {
      id: gid('Request', 1),
      title: 'Request 1',
      requestStatus: 'assessment_completed',
      source: 'Website',
      client: gid('Client', 1),
      property: gid('Property', 1),
      contactName: 'Alva Aspvik',
      companyName: 'Fyrens Bygg',
      email: 'request1@example.com',
      phone: '+46 70 174 06 00',
      createdAt: '2026-01-15T09:30:00.000Z',
      updatedAt: '2026-03-03T08:00:00.000Z',
    },
    7: { requestStatus: 'waiting_for_tide' },
  }),
  since: sinceOf('Request', 'requests', 80),
  fixedFields: 'no custom fields are asked of a request',
  raw: { id: 'id', text: 'title', textColumn: 'title' },
};

const QUOTES: FakeObject = {
  key: 'quotes',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'quoteNumber',
    'title',
    'message',
    'quoteStatus',
    'client',
    'property',
    'request',
    'amounts_subtotal',
    'amounts_discountAmount',
    'amounts_taxAmount',
    'amounts_depositAmount',
    'amounts_total',
    'discount_rate',
    'discount_type',
    'sentAt',
    'createdAt',
    'updatedAt',
    'Margin',
  ],
  rows: rowsFor('Quote', 45, (i) => changed('quotes', i), {
    0: {
      id: gid('Quote', 1),
      quoteNumber: 'Q-1',
      title: 'Quote 1',
      message: 'Thank you for asking.',
      quoteStatus: 'awaiting_response',
      client: gid('Client', 1),
      property: gid('Property', 1),
      request: gid('Request', 1),
      amounts_subtotal: '1000',
      amounts_discountAmount: '100',
      amounts_taxAmount: '225',
      amounts_depositAmount: '0',
      amounts_total: '1125',
      discount_rate: '10',
      discount_type: 'Percent',
      sentAt: '2026-02-01T10:00:00.000Z',
      createdAt: '2026-01-15T09:30:00.000Z',
      updatedAt: '2026-03-04T08:00:00.000Z',
      Margin: '17.5',
    },
  }),
  since: sinceOf('Quote', 'quotes', 45),
  raw: { id: 'id', text: 'title', textColumn: 'title' },
};

/** 143 lines, in the order the quotes hold them. */
const QUOTE_LINE_ROWS: FakeObject = {
  key: 'quote_lines',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: [
    'id',
    'quote',
    'name',
    'description',
    'quantity',
    'unitPrice',
    'totalPrice',
    'category',
    'taxable',
    'optional',
    'recommended',
    'textOnly',
  ],
  rows: rowsFor('LineItem', 143, never, {
    0: {
      id: gid('LineItem', 1),
      quote: gid('Quote', 1),
      name: 'Pier boards',
      description: 'Oak,\nplaned',
      quantity: '12.5',
      unitPrice: '80',
      totalPrice: '1000',
      category: 'PRODUCT',
      taxable: 'true',
      optional: 'false',
      recommended: 'true',
      textOnly: 'false',
    },
    // The one that comes twice in one answer, and the last of the last quote.
    1: { quote: gid('Quote', 1), name: 'Line 2' },
    142: { quote: gid('Quote', 45), name: 'Line 143' },
  }),
  fixedFields: 'a line has no custom fields',
  raw: { id: 'id', text: 'name', textColumn: 'name' },
};

const JOBS: FakeObject = {
  key: 'jobs',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'jobNumber',
    'title',
    'instructions',
    'jobStatus',
    'jobType',
    'billingType',
    'client',
    'property',
    'quote',
    'request',
    'startAt',
    'endAt',
    'completedAt',
    'total',
    'createdAt',
    'updatedAt',
    'Crew',
  ],
  rows: rowsFor('Job', 120, (i) => (JOB_TIMES[i] ? new Date(JOB_TIMES[i]).toISOString() : null), {
    0: {
      id: gid('Job', 1),
      jobNumber: '1001',
      title: 'Job 1',
      instructions: 'Ring the bell.',
      jobStatus: 'requires_invoicing',
      jobType: 'RECURRING',
      billingType: 'VISIT_BASED',
      client: gid('Client', 1),
      property: gid('Property', 1),
      quote: gid('Quote', 1),
      request: gid('Request', 1),
      startAt: '2026-03-10T07:00:00.000Z',
      endAt: '2026-03-11T16:00:00.000Z',
      completedAt: '2026-03-11T15:45:00.000Z',
      total: '4500.25',
      createdAt: '2026-01-15T09:30:00.000Z',
      updatedAt: '2026-03-06T10:53:00.000Z',
      Crew: 'Blue crew',
    },
    30: { updatedAt: null },
    68: { updatedAt: '2026-03-06T11:59:59.999Z' },
    69: { updatedAt: '2026-03-06T12:00:00.000Z' },
  }),
  // The job without a time (31), the five at the time (70 to 74) and the 46 newer ones.
  since: {
    at: '2026-03-06T12:00:00.000Z',
    ids: [31, ...range(51).map((i) => 70 + i)].map((n) => gid('Job', n)),
  },
  raw: { id: 'id', text: 'title', textColumn: 'title' },
};

const VISITS: FakeObject = {
  key: 'visits',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: [
    'id',
    'title',
    'instructions',
    'startAt',
    'endAt',
    'allDay',
    'isComplete',
    'completedAt',
    'visitStatus',
    'job',
    'client',
    'property',
    'invoice',
    'assignedUsers',
    'createdAt',
  ],
  rows: rowsFor('Visit', 80, never, {
    0: {
      id: gid('Visit', 1),
      title: 'Visit 1',
      instructions: 'Bring the ladder.',
      startAt: '2026-03-12T08:00:00.000Z',
      endAt: '2026-03-12T10:00:00.000Z',
      allDay: 'false',
      isComplete: 'true',
      completedAt: '2026-03-12T10:05:00.000Z',
      visitStatus: 'COMPLETED',
      job: gid('Job', 1),
      client: gid('Client', 1),
      property: gid('Property', 1),
      invoice: gid('Invoice', 1),
      assignedUsers: `${gid('User', 1)}|${gid('User', 2)}`,
      createdAt: '2026-01-15T09:30:00.000Z',
    },
    3: { assignedUsers: null },
    9: {
      assignedUsers: range(10)
        .map((u) => gid('User', u + 1))
        .join('|'),
    },
  }),
  fixedFields: 'a visit has no custom fields',
  raw: { id: 'id', text: 'title', textColumn: 'title' },
};

const INVOICES: FakeObject = {
  key: 'invoices',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'invoiceNumber',
    'subject',
    'message',
    'invoiceStatus',
    'issuedDate',
    'dueDate',
    'receivedDate',
    'client',
    'jobs',
    'amounts_subtotal',
    'amounts_discountAmount',
    'amounts_taxAmount',
    'amounts_depositAmount',
    'amounts_tipsTotal',
    'amounts_paymentsTotal',
    'amounts_invoiceBalance',
    'amounts_total',
    'createdAt',
    'updatedAt',
    'PO number',
  ],
  rows: rowsFor('Invoice', 80, (i) => changed('invoices', i), {
    0: {
      id: gid('Invoice', 1),
      invoiceNumber: 'INV-1',
      subject: 'For services 1',
      message: 'Pay within 30 days.',
      invoiceStatus: 'paid',
      issuedDate: '2026-02-01T00:00:00.000Z',
      dueDate: '2026-03-03T00:00:00.000Z',
      receivedDate: '2026-02-20T00:00:00.000Z',
      client: gid('Client', 1),
      jobs: `${gid('Job', 1)}|${gid('Job', 2)}`,
      amounts_subtotal: '800',
      amounts_discountAmount: '0',
      amounts_taxAmount: '200',
      amounts_depositAmount: '100',
      amounts_tipsTotal: '25',
      amounts_paymentsTotal: '900',
      amounts_invoiceBalance: '0.5',
      amounts_total: '1000',
      createdAt: '2026-01-15T09:30:00.000Z',
      updatedAt: '2026-03-05T08:00:00.000Z',
      'PO number': 'PO-77',
    },
    4: {
      jobs: range(10)
        .map((j) => gid('Job', j + 1))
        .join('|'),
    },
    5: { invoiceStatus: 'voided' },
  }),
  since: sinceOf('Invoice', 'invoices', 80),
  raw: { id: 'id', text: 'subject', textColumn: 'subject' },
};

const USERS: FakeObject = {
  key: 'users',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: [
    'id',
    'name_first',
    'name_last',
    'name_full',
    'email',
    'phone',
    'status',
    'isAccountOwner',
    'isAccountAdmin',
  ],
  rows: rowsFor('User', 75, never, {
    0: {
      id: gid('User', 1),
      name_first: 'Alva',
      name_last: 'Aspvik',
      name_full: 'Alva Aspvik',
      email: 'user1@example.com',
      phone: '+46 70 174 06 00',
      status: 'ACTIVATED',
      isAccountOwner: 'true',
      isAccountAdmin: 'false',
    },
    55: { status: 'DEACTIVATED' },
  }),
  fixedFields: 'the custom fields of a user are counted, not read',
  raw: { id: 'id', text: 'status', textColumn: 'status' },
};

const CLIENT_NOTE_ROWS: FakeObject = {
  key: 'client_notes',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: ['id', 'client', 'message', 'createdAt'],
  rows: rowsFor('Note', 49, never, {
    0: {
      id: gid('Note', 1),
      client: gid('Client', 1),
      message: 'Note 1: call before you come.',
      createdAt: '2026-02-01T00:01:00.000Z',
    },
    // The eleventh of the third client, and the last of client 131.
    21: { client: gid('Client', 3) },
    48: { client: gid('Client', 131) },
  }),
  fixedFields: 'a note has no custom fields',
  raw: { id: 'id', text: 'message', textColumn: 'message' },
};

export const jobberFake: SourceFake = {
  hosts: [HOST],
  entries: [{ connector: 'jobber', settings: {}, secrets: {} }],
  world: () => jobberWorld(),
  account: { id: gid('Account', 1), label: 'Nordkaj Service AB' },
  objects: [
    CLIENTS,
    PROPERTIES,
    REQUESTS,
    QUOTES,
    QUOTE_LINE_ROWS,
    JOBS,
    VISITS,
    INVOICES,
    USERS,
    CLIENT_NOTE_ROWS,
  ],
  users: range(75).map((i) => ({
    id: gid('User', i + 1),
    name: `${pick(FIRST, i)} ${pick(LAST, i)}`,
    email: `user${i + 1}@example.com`,
    active: i < 55,
    role: i === 0 ? 'owner' : i === 1 ? 'admin' : null,
  })),
  notices: [
    { code: 'list_cut', object: 'clients', column: 'tags', count: 2 },
    { code: 'custom_value_not_read', object: 'clients', count: 3 },
    { code: 'custom_value_unplaced', object: 'clients', count: 2 },
    { code: 'unknown_choice', object: 'requests', column: 'requestStatus', count: 1 },
    { code: 'notes_not_read', object: 'requests', count: 5 },
    { code: 'notes_not_read', object: 'quotes', count: 5 },
    { code: 'row_repeated', object: 'quote_lines', count: 1 },
    { code: 'notes_not_read', object: 'jobs', count: 3 },
    { code: 'lines_not_read', object: 'jobs', count: 7 },
    { code: 'notes_not_read', object: 'visits', count: 3 },
    { code: 'lines_not_read', object: 'visits', count: 5 },
    { code: 'list_cut', object: 'visits', column: 'assignedUsers', count: 1 },
    { code: 'notes_not_read', object: 'invoices', count: 6 },
    { code: 'lines_not_read', object: 'invoices', count: 11 },
    { code: 'list_cut', object: 'invoices', column: 'jobs', count: 1 },
  ],
  params: {},
  inputs,
  paths: [],
  posts: [
    {
      path: PATH,
      allows(body) {
        const sent = sentOf({ body });
        return sent !== null && checkDocument(sent.query, sent.variables) === null;
      },
    },
  ],
  freeText: [
    'name',
    'companyName',
    'title',
    'firstName',
    'lastName',
    'secondaryName',
    'address',
    'description',
    'number',
    'label',
    'street1',
    'street2',
    'city',
    'province',
    'postalCode',
    'country',
    'source',
    'contactName',
    'email',
    'phone',
    'raw',
    'first',
    'last',
    'full',
    'message',
    'instructions',
    'subject',
    'quoteNumber',
    'invoiceNumber',
    'category',
    'type',
    'valueText',
    'valueDropdown',
    'unit',
    'dropdownOptions',
  ],
  ids: ['id'],
  asked,
  edit,
};
