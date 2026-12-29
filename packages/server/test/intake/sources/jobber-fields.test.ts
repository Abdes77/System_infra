// What a row of Jobber means (jobber-fields.ts). The expected values are written out by hand.
import type { Json, JsonObject } from '@erp/config';
import { describe, expect, it, vi } from 'vitest';
import { joinFields, SOURCE_LIMITS, type SourceField } from '../../../src/intake/sources/index.ts';
import {
  type CustomKind,
  cellsOf,
  changedAtOf,
  customFieldsOf,
  noticesOf,
  OBJECTS,
  standardFields,
} from '../../../src/intake/sources/jobber-fields.ts';

vi.setConfig({ testTimeout: 60_000 });

const ADDRESS = ['street1', 'street2', 'city', 'province', 'postalCode', 'country'];
const address = (of: string) => ADDRESS.map((part) => `${of}_${part}`);

const COLUMNS: Record<string, string[]> = {
  clients: [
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
    ...address('billingAddress'),
    'isLead',
    'isArchived',
    'balance',
    'tags',
    'createdAt',
    'updatedAt',
    'jobberWebUri',
  ],
  properties: ['id', 'client', 'name', ...address('address'), 'isBillingAddress'],
  requests: [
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
  quotes: [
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
  ],
  quote_lines: [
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
  jobs: [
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
  ],
  visits: [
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
  invoices: [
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
  ],
  users: [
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
  client_notes: ['id', 'client', 'message', 'createdAt'],
};

/** The cells of one row by column. */
function read(object: string, row: JsonObject, fields = standardFields(object)) {
  const cells = cellsOf(object, fields)(row);
  return Object.fromEntries(fields.map((field, i) => [field.column, cells[i]]));
}
const field = (object: string, column: string) =>
  standardFields(object).find((one) => one.column === column) as SourceField;

/** The saved fields: the standard ones and the custom ones of each kind, as `joinFields` gives. */
function saved(object: string, ...kinds: [CustomKind, JsonObject[]][]): SourceField[] {
  const pages = [
    standardFields(object),
    ...kinds.map(([kind, definitions]) => customFieldsOf(object, kind, definitions)),
  ];
  return joinFields(pages.map((items) => ({ items, cursor: null }))).fields;
}

const text = (label: string, valueText: unknown) =>
  ({ __typename: 'CustomFieldText', label, valueText }) as JsonObject;
const numeric = (label: string, valueNumeric: unknown, unit: string | null = null) =>
  ({ __typename: 'CustomFieldNumeric', label, valueNumeric, unit }) as JsonObject;
const flag = (label: string, valueTrueFalse: unknown) =>
  ({ __typename: 'CustomFieldTrueFalse', label, valueTrueFalse }) as JsonObject;
const dropdown = (label: string, valueDropdown: unknown) =>
  ({ __typename: 'CustomFieldDropdown', label, valueDropdown }) as JsonObject;
const area = (label: string, length: unknown, width: unknown) =>
  ({ __typename: 'CustomFieldArea', label, valueArea: { length, width } }) as JsonObject;
const link = (label: string) => ({ __typename: 'CustomFieldLink', label }) as JsonObject;

/** Only the columns behind the standard ones. */
const custom = (fields: SourceField[], row: JsonObject, object = 'clients') => {
  const cells = cellsOf(object, fields)(row);
  return Object.fromEntries(
    fields.flatMap((one, i) => (one.custom ? [[one.column, cells[i]]] : [])),
  );
};

describe('columns', () => {
  it('names the ten objects and how each is read for changes', () => {
    expect([...OBJECTS]).toEqual(
      (
        [
          ['clients', 'since', true],
          ['properties', 'full', true],
          ['requests', 'since', false],
          ['quotes', 'since', true],
          ['quote_lines', 'full', false],
          ['jobs', 'since', true],
          ['visits', 'full', false],
          ['invoices', 'since', true],
          ['users', 'full', false],
          ['client_notes', 'full', false],
        ] as const
      ).map(([key, changes, customFields]) => [key, { changes, customFields }]),
    );
  });

  it.each(Object.entries(COLUMNS))('gives the columns of %s', (object, columns) => {
    const fields = standardFields(object);
    expect(fields.map((one) => one.column)).toEqual(columns);
    for (const one of fields) {
      expect([one.key, one.label, one.custom]).toEqual([one.column, one.column, false]);
    }
    expect(joinFields([{ items: fields, cursor: null }]).fields).toEqual(fields);
  });

  it('types links, lists, numbers, money and choices', () => {
    expect(field('jobs', 'jobNumber').type).toBe('number');
    expect(field('quotes', 'quoteNumber').type).toBe('text');
    expect(field('invoices', 'invoiceNumber').type).toBe('text');
    expect(field('quotes', 'discount_type').type).toBe('text');
    expect(field('quote_lines', 'category').type).toBe('text');
    expect(field('invoices', 'amounts_total').type).toBe('money');
    expect(field('jobs', 'client')).toMatchObject({ type: 'reference', refersTo: 'clients' });
    expect(field('invoices', 'jobs')).toMatchObject({ type: 'reference', refersTo: 'jobs' });
    expect(field('visits', 'assignedUsers').type).toBe('user');
    expect(field('invoices', 'invoiceStatus').options).toContainEqual({
      value: 'voided',
      label: 'voided',
    });
    expect(field('users', 'status').options?.map((o) => o.value)).toEqual([
      'ACTIVATED',
      'DEACTIVATED',
    ]);
  });

  it('gives nothing for a name that is no object', () => {
    for (const name of ['nothing', '__proto__', 'constructor']) {
      expect(standardFields(name)).toEqual([]);
      expect(customFieldsOf(name, 'TEXT', [{ id: '1', name: 'a' }])).toEqual([]);
      expect(noticesOf(name, [], [{}])).toEqual([]);
    }
  });
});

describe('cells', () => {
  it('reads nested members, links and lists', () => {
    const row = {
      id: 'c1',
      billingAddress: { city: 'Uddevalla', postalCode: '451 34' },
      emails: [
        { address: 'old@example.com', primary: false },
        { address: 'new@example.com', primary: true },
      ],
      phones: [
        { number: null, primary: true },
        { number: '1', primary: false },
        { number: '2', primary: false },
      ],
      balance: 1234.5,
    };
    expect(read('clients', row)).toMatchObject({
      id: 'c1',
      billingAddress_city: 'Uddevalla',
      billingAddress_postalCode: '451 34',
      billingAddress_street1: null,
      emails: 'new@example.com',
      emails_all: JSON.stringify(row.emails),
      phones: '1',
      phones_all: JSON.stringify(row.phones),
      balance: '1234.5',
    });
    expect(read('quote_lines', { id: 'l', quote: { id: 'q' } }).quote).toBe('q');
    expect(read('client_notes', { id: 'n', client: { id: 'c' } }).client).toBe('c');
    const user = { name: { full: 'A B' }, email: { raw: 'a@example.com' }, phone: { raw: '7' } };
    expect(read('users', user)).toMatchObject({
      name_full: 'A B',
      email: 'a@example.com',
      phone: '7',
    });
  });

  it('keeps an empty list of e-mails empty in both columns', () => {
    expect(read('clients', { emails: [], phones: null })).toMatchObject({
      emails: null,
      emails_all: null,
      phones: null,
      phones_all: null,
    });
  });

  it('tells 0, false and an empty text apart', () => {
    expect(read('clients', { balance: 0, isLead: false, title: '' })).toMatchObject({
      balance: '0',
      isLead: 'false',
      title: null,
    });
    const fields = saved(
      'clients',
      ['NUMERIC', [{ id: 'n', name: 'Dogs' }]],
      ['TRUE_FALSE', [{ id: 'f', name: 'Alarm' }]],
    );
    const row = { customFields: [numeric('Dogs', 0), flag('Alarm', false)] };
    expect(custom(fields, row)).toEqual({ Dogs: '0', Alarm: 'false' });
  });

  it('writes times by isoTime and keeps a form it does not know', () => {
    expect(read('jobs', { startAt: '2026-03-10T09:00:00+02:00', endAt: 'soon' })).toMatchObject({
      startAt: '2026-03-10T07:00:00.000Z',
      endAt: 'soon',
    });
  });

  it('tells when a row changed only for the objects read since', () => {
    const row = { updatedAt: '2026-03-10T09:00:00Z' };
    for (const object of ['clients', 'requests', 'quotes', 'jobs', 'invoices']) {
      expect(changedAtOf(object, row)).toBe('2026-03-10T09:00:00.000Z');
    }
    for (const object of ['visits', 'properties', 'users', 'quote_lines', 'client_notes']) {
      expect(changedAtOf(object, row)).toBeNull();
    }
    expect(changedAtOf('jobs', { updatedAt: null })).toBeNull();
    expect(changedAtOf('jobs', { updatedAt: 'yesterday' })).toBeNull();
  });

  it('writes a member of another kind as its text, never empty', () => {
    const row = {
      title: { a: 1 },
      billingAddress: 'Main street',
      isLead: 'maybe',
      emails: 'a@example.com',
      tags: 'loose',
      balance: Number.POSITIVE_INFINITY,
    };
    expect(read('clients', row)).toMatchObject({
      title: '{"a":1}',
      billingAddress_city: 'Main street',
      isLead: 'maybe',
      emails: 'a@example.com',
      emails_all: 'a@example.com',
      tags: 'loose',
      balance: 'Infinity',
    });
    expect(read('jobs', { client: 'c1' }).client).toBe('c1');
    expect(read('visits', { assignedUsers: [{ id: 'u' }] }).assignedUsers).toBe('[{"id":"u"}]');
    expect(read('invoices', { jobs: { nodes: 'x' } }).jobs).toBe('x');
    expect(read('invoices', { jobs: { edges: [] } }).jobs).toBe('{"edges":[]}');
    expect(read('jobs', { client: { uid: 7 } }).client).toBe('{"uid":7}');
    expect(read('jobs', { client: { id: null } }).client).toBeNull();
    const fields = saved('clients', ['AREA', [{ id: 'a', name: 'Yard' }]]);
    const odd = { __typename: 'CustomFieldArea', label: 'Yard', valueArea: 7 };
    expect(custom(fields, { customFields: [odd] })).toEqual({ Yard_length: '7', Yard_width: '7' });
  });

  it('throws nothing for null at any member of any object', () => {
    for (const object of OBJECTS.keys()) {
      const fields = saved(object, ['TEXT', [{ id: 't', name: 'T' }]]);
      const names = new Set(fields.map((one) => one.column.split('_')[0] as string));
      names.add('notes').add('lineItems').add('customFields');
      const rows: unknown[] = [
        {},
        Object.fromEntries([...names].map((name) => [name, null])),
        Object.fromEntries(
          [...names].map((name) => [
            name,
            {
              id: null,
              raw: null,
              first: null,
              city: null,
              nodes: null,
              pageInfo: null,
              totalCount: null,
            },
          ]),
        ),
        Object.fromEntries([...names].map((name) => [name, [null]])),
        { tags: { nodes: [null, { label: null }], pageInfo: { hasNextPage: null } } },
        { assignedUsers: { nodes: [null, { id: null }] } },
        { customFields: [null, { __typename: null }, { ...text('T', null), label: null }] },
        null,
      ];
      for (const row of rows) {
        expect(cellsOf(object, fields)(row as JsonObject)).toHaveLength(fields.length);
        expect(() => noticesOf(object, fields, [row as JsonObject])).not.toThrow();
        expect(() => changedAtOf(object, row as JsonObject)).not.toThrow();
      }
      for (const kind of ['TEXT', 'AREA', 'DROPDOWN'] as const) {
        const odd = [null, { id: null }, { id: 'x', name: null, dropdownOptions: [null] }];
        expect(() => customFieldsOf(object, kind, odd as JsonObject[])).not.toThrow();
      }
    }
  });

  it('reads 1,000 rows of 500 columns in under a second', () => {
    const definitions = Array.from({ length: 500 - standardFields('clients').length }, (_, i) => ({
      id: `d${i}`,
      name: `Field ${i}`,
    }));
    const fields = saved('clients', ['TEXT', definitions]);
    expect(fields).toHaveLength(500);
    const row = {
      id: 'c',
      createdAt: '2026-01-15T09:30:00Z',
      emails: [{ address: 'a@example.com', primary: true }],
      tags: { nodes: [{ label: 'a' }], pageInfo: { hasNextPage: false } },
      customFields: definitions.map((d) => text(d.name, 'value')),
    };
    expect(
      best(() => {
        const cells = cellsOf('clients', fields);
        for (let i = 0; i < 1_000; i += 1) cells(row);
      }),
    ).toBeLessThan(1_000);
    expect(cellsOf('clients', fields)(row)[499]).toBe('value');
  });

  it('is not slow on 100,000 characters', () => {
    const long = [
      '1'.repeat(100_000),
      `2026-01-01T00:00:00.${'1'.repeat(100_000)}`,
      '\\'.repeat(100_000),
      '|'.repeat(100_000),
    ];
    const fields = saved('jobs', ['TEXT', [{ id: 't', name: long[0] as string }]]);
    for (const value of long) {
      const row = {
        startAt: value,
        updatedAt: value,
        jobStatus: value,
        title: { [value]: value },
        customFields: [text(value, value)],
      };
      expect(
        best(() => {
          cellsOf('jobs', fields)(row);
          noticesOf('jobs', fields, [row]);
          changedAtOf('jobs', row);
        }),
      ).toBeLessThan(200);
    }
  });
});

/** The least processor time of five runs, in milliseconds. */
function best(run: () => void): number {
  let least = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 5; i += 1) {
    const before = process.cpuUsage();
    run();
    const used = process.cpuUsage(before);
    least = Math.min(least, (used.user + used.system) / 1_000);
  }
  return least;
}

describe('choices', () => {
  it('gives a status as it is and counts one not in the list, with its column', () => {
    const fields = standardFields('jobs');
    const rows: JsonObject[] = [
      { jobStatus: 'active', jobType: 'ONE_OFF', billingType: null },
      { jobStatus: 'waiting_for_tide', jobType: 'ONCE|TWICE', billingType: '' },
      { jobStatus: 'waiting_for_tide', jobType: 5 },
    ];
    expect(rows.map((row) => read('jobs', row).jobStatus)).toEqual([
      'active',
      'waiting_for_tide',
      'waiting_for_tide',
    ]);
    expect(read('jobs', rows[1] as JsonObject).jobType).toBe('ONCE|TWICE');
    expect(noticesOf('jobs', fields, rows).filter((n) => n.code === 'unknown_choice')).toEqual([
      { code: 'unknown_choice', object: 'jobs', column: 'jobStatus', count: 2 },
      { code: 'unknown_choice', object: 'jobs', column: 'jobType', count: 2 },
    ]);
  });

  it('gives the label of a custom choice and counts an unknown one without a column', () => {
    const definitions = [{ id: 'd', name: 'Color', dropdownOptions: ['Red', 'Sea|green'] }];
    const fields = saved('clients', ['DROPDOWN', definitions]);
    expect(fields.at(-1)).toMatchObject({
      type: 'choice',
      options: [
        { value: 'Red', label: 'Red' },
        { value: 'Sea|green', label: 'Sea/green' },
      ],
    });
    const rows = ['Red', 'Sea|green', 'Te|al'].map((v) => ({
      customFields: [dropdown('Color', v)],
    }));
    expect(rows.map((row) => custom(fields, row).Color)).toEqual(['Red', 'Sea/green', 'Te|al']);
    expect(noticesOf('clients', fields, rows)).toEqual([
      { code: 'unknown_choice', object: 'clients', count: 1 },
    ]);
  });
});

describe('lists', () => {
  const list = (nodes: unknown[], hasNextPage = false) =>
    ({ nodes, pageInfo: { hasNextPage } }) as JsonObject;

  it('joins the ids and the labels with |', () => {
    const tags = list([{ label: 'paper|mail' }, { label: 'post' }]);
    expect(read('clients', { tags }).tags).toBe('paper/mail|post');
    const jobs = list([{ id: 'a' }, { id: 'b' }]);
    expect(read('invoices', { jobs }).jobs).toBe('a|b');
    expect(read('visits', { assignedUsers: list([]) }).assignedUsers).toBeNull();
  });

  it('counts a list that goes on, and leaves out an id with |', () => {
    const rows = [
      { jobs: list([{ id: 'a' }], true), notes: { totalCount: 0 }, lineItems: { totalCount: 0 } },
      {
        jobs: list([{ id: 'b|c' }, { id: 'd|e' }, { id: 'f' }], true),
        notes: { totalCount: 0 },
        lineItems: { totalCount: 0 },
      },
    ];
    expect(read('invoices', rows[1] as JsonObject).jobs).toBe('f');
    expect(noticesOf('invoices', standardFields('invoices'), rows)).toEqual([
      { code: 'list_cut', object: 'invoices', column: 'jobs', count: 2 },
    ]);
    // Jobber writes null for an entry the app may not read.
    const hidden = { ...rows[0], jobs: list([null, { id: null }, { id: 'j' }]) } as JsonObject;
    expect(read('invoices', hidden).jobs).toBe('j');
    expect(noticesOf('invoices', standardFields('invoices'), [hidden])).toEqual([
      { code: 'list_cut', object: 'invoices', column: 'jobs', count: 1 },
    ]);
    const clients = [{ tags: list([{ label: 'a' }], true) }];
    expect(noticesOf('clients', standardFields('clients'), clients)).toEqual([
      { code: 'list_cut', object: 'clients', column: 'tags', count: 1 },
    ]);
  });
});

describe('custom fields', () => {
  const definitions: [CustomKind, JsonObject[]][] = [
    [
      'TEXT',
      [
        { id: 't1', name: 'title' },
        { id: 't2', name: 'Twin' },
        { id: 't3', name: 'Twin' },
        { id: 't4', name: 'Color' },
      ],
    ],
    ['NUMERIC', [{ id: 'n1', name: 'Lot size', unit: 'm2' }]],
    ['TRUE_FALSE', [{ id: 'f1', name: 'Has alarm' }]],
    ['AREA', [{ id: 'a1', name: 'Yard' }]],
    ['DROPDOWN', [{ id: 'd1', name: 'Color', dropdownOptions: ['Green'] }]],
    ['LINK', [{ id: 'l1', name: 'Folder' }]],
  ];
  const fields = saved('clients', ...definitions);
  const behind = fields.filter((one) => one.custom);

  it('names the columns after the definitions, made unique over all of them', () => {
    expect(behind.map((one) => [one.key, one.column, one.label, one.type])).toEqual([
      ['t1', 'title_2', 'title', 'text'],
      ['t2', 'Twin', 'Twin', 'text'],
      ['t3', 'Twin_2', 'Twin', 'text'],
      ['t4', 'Color', 'Color', 'text'],
      ['n1', 'Lot size', 'Lot size (m2)', 'number'],
      ['f1', 'Has alarm', 'Has alarm', 'boolean'],
      ['a1_length', 'Yard_length', 'Yard (length)', 'number'],
      ['a1_width', 'Yard_width', 'Yard (width)', 'number'],
      ['d1', 'Color_2', 'Color', 'choice'],
      ['l1', 'Folder', 'Folder', 'url'],
    ]);
  });

  const row = {
    title: 'Dr',
    customFields: [
      text('title', 'Harbour master'),
      text('Twin', 'first'),
      text('Twin', 'second'),
      text('Color', 'teal'),
      numeric('Lot size', 640.5, 'm2'),
      flag('Has alarm', true),
      area('Yard', 12, 8.5),
      dropdown('Color', 'Green'),
      link('Folder'),
    ],
  };

  it('places each value by kind and label, never by column', () => {
    expect(custom(fields, row)).toEqual({
      title_2: 'Harbour master',
      Twin: null,
      Twin_2: null,
      Color: 'teal',
      'Lot size': '640.5',
      'Has alarm': 'true',
      Yard_length: '12',
      Yard_width: '8.5',
      Color_2: 'Green',
      Folder: null,
    });
    expect(read('clients', row, fields).title).toBe('Dr');
  });

  it('counts two of one name, a link and a value nothing was saved for', () => {
    const rows = [row, { customFields: [text('New', 'x'), numeric('Lot size', 1, 'ft')] }];
    expect(noticesOf('clients', fields, rows)).toEqual([
      { code: 'custom_value_unplaced', object: 'clients', count: 4 },
      { code: 'custom_value_not_read', object: 'clients', count: 1 },
    ]);
  });

  it('does not guess between two values for one field', () => {
    const two = { customFields: [text('Color', 'one'), text('Color', 'two')] };
    expect(custom(fields, two).Color).toBeNull();
    expect(noticesOf('clients', fields, [two])).toEqual([
      { code: 'custom_value_unplaced', object: 'clients', count: 2 },
    ]);
  });

  it('counts an area of which only one side was saved', () => {
    const many = Array.from({ length: 499 - standardFields('clients').length }, (_, i) => ({
      id: `d${i}`,
      name: `Field ${i}`,
    }));
    const cut = saved('clients', ['TEXT', many], ['AREA', [{ id: 'a', name: 'Yard' }]]);
    expect(cut.at(-1)?.key).toBe('a_length');
    const yard = { customFields: [area('Yard', 12, 8)] };
    expect(custom(cut, yard).Yard_length).toBe('12');
    expect(noticesOf('clients', cut, [yard])).toEqual([
      { code: 'custom_value_unplaced', object: 'clients', count: 1 },
    ]);
  });

  it('fills a definition that was listed twice, which is one definition', () => {
    const twice = saved(
      'jobs',
      ['TEXT', [{ id: 'c', name: 'Crew' }]],
      ['TEXT', [{ id: 'c', name: 'Crew' }]],
    );
    const crew = { customFields: [text('Crew', 'Blue')] };
    expect(custom(twice, crew, 'jobs')).toEqual({ Crew: 'Blue', Crew_2: 'Blue' });
  });

  it('matches a label as the runner cleans it', () => {
    const odd = saved('jobs', ['TEXT', [{ id: 'c', name: 'Cr\u0000ew\ud800' }]]);
    const crew = { customFields: [text('Cr\u0000ew\ud800', 'Blue')] };
    expect(Object.values(custom(odd, crew, 'jobs'))).toEqual(['Blue']);
  });

  it('gives no custom fields to an object without them', () => {
    for (const object of ['requests', 'visits', 'users', 'quote_lines', 'client_notes']) {
      expect(customFieldsOf(object, 'TEXT', [{ id: 't', name: 'a' }])).toEqual([]);
    }
  });
});

describe('notices', () => {
  const counted = { notes: { totalCount: 2 }, lineItems: { totalCount: 3 } };

  it('sums notes and lines where the document asks for them', () => {
    const asked: Record<string, string[]> = {
      requests: ['notes_not_read'],
      quotes: ['notes_not_read'],
      jobs: ['notes_not_read', 'lines_not_read'],
      invoices: ['notes_not_read', 'lines_not_read'],
      visits: ['notes_not_read', 'lines_not_read'],
    };
    for (const object of OBJECTS.keys()) {
      const notices = noticesOf(object, standardFields(object), [counted, counted]).filter(
        (n) => n.code !== 'assigned_users_unseen',
      );
      expect(notices).toEqual(
        (asked[object] ?? []).map((code) => ({
          code,
          object,
          count: code === 'notes_not_read' ? 4 : 6,
        })),
      );
    }
  });

  it('counts a missing or bad total as one, and gives none at 0', () => {
    const bad = [{}, null, -1, 1.5, '4', 2 ** 53, Number.POSITIVE_INFINITY];
    const rows = bad.map((totalCount) => ({ notes: { totalCount } }) as unknown as JsonObject);
    rows.push({});
    expect(noticesOf('quotes', standardFields('quotes'), rows)).toEqual([
      { code: 'notes_not_read', object: 'quotes', count: bad.length + 1 },
    ]);
    const none = { notes: { totalCount: 0 }, lineItems: { totalCount: 0 } };
    expect(noticesOf('jobs', standardFields('jobs'), [none])).toEqual([]);
  });

  it('stops a sum at the largest safe whole number', () => {
    const big = { notes: { totalCount: 9e15 }, lineItems: { totalCount: 0 } };
    expect(noticesOf('jobs', standardFields('jobs'), [big, big])).toEqual([
      { code: 'notes_not_read', object: 'jobs', count: Number.MAX_SAFE_INTEGER },
    ]);
  });

  it('says when no visit of a page names an assigned user', () => {
    const none = { notes: { totalCount: 0 }, lineItems: { totalCount: 0 } };
    const empty = { ...none, assignedUsers: { nodes: [], pageInfo: { hasNextPage: false } } };
    const fields = standardFields('visits');
    expect(noticesOf('visits', fields, [empty, none])).toEqual([
      { code: 'assigned_users_unseen', object: 'visits', column: 'assignedUsers', count: 2 },
    ]);
    const one = { ...none, assignedUsers: { nodes: [{ id: 'u' }] } };
    expect(noticesOf('visits', fields, [empty, one])).toEqual([]);
    const hidden = { ...none, assignedUsers: { nodes: [null] } } as JsonObject;
    expect(noticesOf('visits', fields, [hidden])).toEqual([
      { code: 'list_cut', object: 'visits', column: 'assignedUsers', count: 1 },
      { code: 'assigned_users_unseen', object: 'visits', column: 'assignedUsers', count: 1 },
    ]);
    expect(noticesOf('visits', fields, [])).toEqual([]);
  });

  it('never names the column of a custom field', () => {
    const fields = saved('quotes', [
      'DROPDOWN',
      [{ id: 'd', name: 'Secret', dropdownOptions: [] }],
    ]);
    const rows = [
      {
        notes: { totalCount: 0 },
        customFields: [dropdown('Secret', 'x'), text('Secret', 'y'), link('Secret')],
      },
    ];
    const notices = noticesOf('quotes', fields, rows);
    expect(notices.map((n) => n.code).sort()).toEqual([
      'custom_value_not_read',
      'custom_value_unplaced',
      'unknown_choice',
    ]);
    expect(JSON.stringify(notices)).not.toContain('Secret');
    for (const notice of notices) expect(notice).not.toHaveProperty('column');
  });

  it('counts a custom value that is null or lacks its member, but not an empty one', () => {
    const fields = saved('clients', ['TEXT', [{ id: 't', name: 'T' }]]);
    const lacking = { __typename: 'CustomFieldText', label: 'T' };
    const rows = [{ customFields: [null, text('T', null)] }, { customFields: [lacking] }];
    expect(noticesOf('clients', fields, rows)).toEqual([
      { code: 'custom_value_not_read', object: 'clients', count: 2 },
    ]);
  });

  it('counts a value of a kind nobody knows and custom values that are no list', () => {
    const fields = standardFields('clients');
    const rows = [
      { customFields: [{ __typename: 'CustomFieldRating', label: 'Stars' }, 'loose'] },
      { customFields: 'broken' },
    ];
    expect(noticesOf('clients', fields, rows as unknown as JsonObject[])).toEqual([
      { code: 'custom_value_not_read', object: 'clients', count: 2 },
      { code: 'custom_value_unplaced', object: 'clients', count: 1 },
    ]);
  });
});

describe('hostile values', () => {
  const NAMES = ['__proto__', 'constructor', 'toString'];

  it('looks up names and ids of the prototype like any other', () => {
    const definitions = NAMES.map((name) => ({ id: name, name }));
    const fields = saved('clients', ['TEXT', definitions]);
    const row = JSON.parse(
      JSON.stringify({ customFields: NAMES.map((name) => text(name, `of ${name}`)) }),
    ) as JsonObject;
    expect(custom(fields, row)).toEqual(
      Object.fromEntries(NAMES.map((name) => [name, `of ${name}`])),
    );
    expect(noticesOf('clients', fields, [row])).toEqual([]);
    // A row without the member gives no value of the prototype.
    for (const name of NAMES) {
      const made: SourceField = {
        key: name,
        column: name,
        label: name,
        custom: false,
        type: 'text',
      };
      expect(cellsOf('clients', [made])({})).toEqual([null]);
    }
  });

  it('does not guess when two fields come to one label', () => {
    const fields = saved('clients', [
      'NUMERIC',
      [
        { id: 'a', name: 'Size (m)' },
        { id: 'b', name: 'Size', unit: 'm' },
      ],
    ]);
    const row = { customFields: [numeric('Size', 3, 'm'), numeric('Size (m)', 4)] };
    expect(custom(fields, row)).toEqual({ 'Size (m)': null, Size: null });
    expect(noticesOf('clients', fields, [row])).toEqual([
      { code: 'custom_value_unplaced', object: 'clients', count: 2 },
    ]);
  });

  it('keeps an area apart from a number that has its label', () => {
    const fields = saved(
      'clients',
      ['NUMERIC', [{ id: 'n', name: 'Yard (length)' }]],
      ['AREA', [{ id: 'a', name: 'Yard' }]],
    );
    const row = { customFields: [area('Yard', 2, 3), numeric('Yard (length)', 9)] };
    expect(custom(fields, row)).toEqual({
      'Yard (length)': '9',
      Yard_length: '2',
      Yard_width: '3',
    });
    expect(noticesOf('clients', fields, [row])).toEqual([]);
  });

  it('leaves an id with | out of a list', () => {
    const row = { assignedUsers: { nodes: [{ id: 'a|b' }] } };
    expect(read('visits', row).assignedUsers).toBeNull();
    expect(noticesOf('visits', standardFields('visits'), [row]).map((n) => n.code)).toEqual([
      'list_cut',
      'notes_not_read',
      'lines_not_read',
    ]);
  });

  it('passes every cell on unchanged', () => {
    const uri = 'javascript:alert(1)';
    const values = ['=1+1', '<script>x()</script>', 'a\u202Eb', uri, '  spaced  '];
    for (const value of values) {
      const row = { title: value, jobberWebUri: value };
      expect(read('clients', row)).toMatchObject({ title: value, jobberWebUri: value });
    }
    expect(read('clients', { title: 'x'.repeat(SOURCE_LIMITS.cellChars + 1) }).title).toHaveLength(
      SOURCE_LIMITS.cellChars + 1,
    );
  });
});

describe('whole rows', () => {
  const where = (of: string) => ({
    street1: `${of} street one`,
    street2: `${of} street two`,
    city: `${of} city`,
    province: `${of} province`,
    postalCode: `${of} code`,
    country: `${of} country`,
  });
  const none = { notes: { totalCount: 0 }, lineItems: { totalCount: 0 } };
  const emails = [{ address: 'main@example.com', primary: true }];
  const phones = [{ number: '070-1', primary: true }];

  /** A row of each object and its cells: every value stands in one member of the row only. */
  const ROWS: [string, JsonObject, Record<string, string>][] = [
    [
      'clients',
      {
        id: 'c-id',
        isCompany: false,
        companyName: 'the company name',
        title: 'the title',
        firstName: 'the first name',
        lastName: 'the last name',
        name: 'the name',
        secondaryName: 'the second name',
        emails,
        phones,
        billingAddress: where('billing'),
        isLead: false,
        isArchived: false,
        balance: 11,
        tags: { nodes: [{ label: 'the tag' }], pageInfo: { hasNextPage: false } },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-02T00:00:00Z',
        jobberWebUri: 'https://example.com/c',
      },
      {
        id: 'c-id',
        isCompany: 'false',
        companyName: 'the company name',
        title: 'the title',
        firstName: 'the first name',
        lastName: 'the last name',
        name: 'the name',
        secondaryName: 'the second name',
        emails: 'main@example.com',
        emails_all: '[{"address":"main@example.com","primary":true}]',
        phones: '070-1',
        phones_all: '[{"number":"070-1","primary":true}]',
        billingAddress_street1: 'billing street one',
        billingAddress_street2: 'billing street two',
        billingAddress_city: 'billing city',
        billingAddress_province: 'billing province',
        billingAddress_postalCode: 'billing code',
        billingAddress_country: 'billing country',
        isLead: 'false',
        isArchived: 'false',
        balance: '11',
        tags: 'the tag',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        jobberWebUri: 'https://example.com/c',
      },
    ],
    [
      'properties',
      {
        id: 'p-id',
        client: { id: 'p-client' },
        name: 'p-name',
        address: where('site'),
        isBillingAddress: false,
      },
      {
        id: 'p-id',
        client: 'p-client',
        name: 'p-name',
        address_street1: 'site street one',
        address_street2: 'site street two',
        address_city: 'site city',
        address_province: 'site province',
        address_postalCode: 'site code',
        address_country: 'site country',
        isBillingAddress: 'false',
      },
    ],
    [
      'requests',
      {
        id: 'r-id',
        title: 'r-title',
        requestStatus: 'today',
        source: 'r-source',
        client: { id: 'r-client' },
        property: { id: 'r-property' },
        contactName: 'r-person',
        companyName: 'r-firm',
        email: 'r@example.com',
        phone: 'r-phone',
        createdAt: '2026-02-01T00:00:00Z',
        updatedAt: '2026-02-02T00:00:00Z',
      },
      {
        id: 'r-id',
        title: 'r-title',
        requestStatus: 'today',
        source: 'r-source',
        client: 'r-client',
        property: 'r-property',
        contactName: 'r-person',
        companyName: 'r-firm',
        email: 'r@example.com',
        phone: 'r-phone',
        createdAt: '2026-02-01T00:00:00.000Z',
        updatedAt: '2026-02-02T00:00:00.000Z',
      },
    ],
    [
      'quotes',
      {
        id: 'q-id',
        quoteNumber: 'q-number',
        title: 'q-title',
        message: 'q-message',
        quoteStatus: 'draft',
        client: { id: 'q-client' },
        property: { id: 'q-property' },
        request: { id: 'q-request' },
        amounts: {
          subtotal: 101,
          discountAmount: 102,
          taxAmount: 103,
          depositAmount: 104,
          total: 105,
        },
        discount: { rate: 106, type: 'Unit' },
        sentAt: '2026-03-01T00:00:00Z',
        createdAt: '2026-03-02T00:00:00Z',
        updatedAt: '2026-03-03T00:00:00Z',
      },
      {
        id: 'q-id',
        quoteNumber: 'q-number',
        title: 'q-title',
        message: 'q-message',
        quoteStatus: 'draft',
        client: 'q-client',
        property: 'q-property',
        request: 'q-request',
        amounts_subtotal: '101',
        amounts_discountAmount: '102',
        amounts_taxAmount: '103',
        amounts_depositAmount: '104',
        amounts_total: '105',
        discount_rate: '106',
        discount_type: 'Unit',
        sentAt: '2026-03-01T00:00:00.000Z',
        createdAt: '2026-03-02T00:00:00.000Z',
        updatedAt: '2026-03-03T00:00:00.000Z',
      },
    ],
    [
      'quote_lines',
      {
        id: 'l-id',
        quote: { id: 'l-quote' },
        name: 'l-name',
        description: 'l-description',
        quantity: 201,
        unitPrice: 202,
        totalPrice: 203,
        category: 'l-category',
        taxable: false,
        optional: false,
        recommended: false,
        textOnly: false,
      },
      {
        id: 'l-id',
        quote: 'l-quote',
        name: 'l-name',
        description: 'l-description',
        quantity: '201',
        unitPrice: '202',
        totalPrice: '203',
        category: 'l-category',
        taxable: 'false',
        optional: 'false',
        recommended: 'false',
        textOnly: 'false',
      },
    ],
    [
      'jobs',
      {
        id: 'j-id',
        jobNumber: 301,
        title: 'j-title',
        instructions: 'j-instructions',
        jobStatus: 'late',
        jobType: 'RECURRING',
        billingType: 'VISIT_BASED',
        client: { id: 'j-client' },
        property: { id: 'j-property' },
        quote: { id: 'j-quote' },
        request: { id: 'j-request' },
        startAt: '2026-04-01T00:00:00Z',
        endAt: '2026-04-02T00:00:00Z',
        completedAt: '2026-04-03T00:00:00Z',
        total: 302,
        createdAt: '2026-04-04T00:00:00Z',
        updatedAt: '2026-04-05T00:00:00Z',
      },
      {
        id: 'j-id',
        jobNumber: '301',
        title: 'j-title',
        instructions: 'j-instructions',
        jobStatus: 'late',
        jobType: 'RECURRING',
        billingType: 'VISIT_BASED',
        client: 'j-client',
        property: 'j-property',
        quote: 'j-quote',
        request: 'j-request',
        startAt: '2026-04-01T00:00:00.000Z',
        endAt: '2026-04-02T00:00:00.000Z',
        completedAt: '2026-04-03T00:00:00.000Z',
        total: '302',
        createdAt: '2026-04-04T00:00:00.000Z',
        updatedAt: '2026-04-05T00:00:00.000Z',
      },
    ],
    [
      'visits',
      {
        id: 'v-id',
        title: 'v-title',
        instructions: 'v-instructions',
        startAt: '2026-05-01T00:00:00Z',
        endAt: '2026-05-02T00:00:00Z',
        allDay: false,
        isComplete: false,
        completedAt: '2026-05-03T00:00:00Z',
        visitStatus: 'LATE',
        job: { id: 'v-job' },
        client: { id: 'v-client' },
        property: { id: 'v-property' },
        invoice: { id: 'v-invoice' },
        assignedUsers: { nodes: [{ id: 'v-user' }, { id: 'v-other' }] },
        createdAt: '2026-05-04T00:00:00Z',
      },
      {
        id: 'v-id',
        title: 'v-title',
        instructions: 'v-instructions',
        startAt: '2026-05-01T00:00:00.000Z',
        endAt: '2026-05-02T00:00:00.000Z',
        allDay: 'false',
        isComplete: 'false',
        completedAt: '2026-05-03T00:00:00.000Z',
        visitStatus: 'LATE',
        job: 'v-job',
        client: 'v-client',
        property: 'v-property',
        invoice: 'v-invoice',
        assignedUsers: 'v-user|v-other',
        createdAt: '2026-05-04T00:00:00.000Z',
      },
    ],
    [
      'invoices',
      {
        id: 'i-id',
        invoiceNumber: 'i-number',
        subject: 'i-subject',
        message: 'i-message',
        invoiceStatus: 'paid',
        issuedDate: '2026-06-01',
        dueDate: '2026-06-02',
        receivedDate: '2026-06-03',
        client: { id: 'i-client' },
        jobs: { nodes: [{ id: 'i-job' }] },
        amounts: {
          subtotal: 401,
          discountAmount: 402,
          taxAmount: 403,
          depositAmount: 404,
          tipsTotal: 405,
          paymentsTotal: 406,
          invoiceBalance: 407,
          total: 408,
        },
        createdAt: '2026-06-04T00:00:00Z',
        updatedAt: '2026-06-05T00:00:00Z',
      },
      {
        id: 'i-id',
        invoiceNumber: 'i-number',
        subject: 'i-subject',
        message: 'i-message',
        invoiceStatus: 'paid',
        issuedDate: '2026-06-01',
        dueDate: '2026-06-02',
        receivedDate: '2026-06-03',
        client: 'i-client',
        jobs: 'i-job',
        amounts_subtotal: '401',
        amounts_discountAmount: '402',
        amounts_taxAmount: '403',
        amounts_depositAmount: '404',
        amounts_tipsTotal: '405',
        amounts_paymentsTotal: '406',
        amounts_invoiceBalance: '407',
        amounts_total: '408',
        createdAt: '2026-06-04T00:00:00.000Z',
        updatedAt: '2026-06-05T00:00:00.000Z',
      },
    ],
    [
      'users',
      {
        id: 'u-id',
        name: { first: 'u-first', last: 'u-last', full: 'u-full' },
        email: { raw: 'u@example.com' },
        phone: { raw: 'u-phone' },
        status: 'DEACTIVATED',
        isAccountOwner: false,
        isAccountAdmin: false,
      },
      {
        id: 'u-id',
        name_first: 'u-first',
        name_last: 'u-last',
        name_full: 'u-full',
        email: 'u@example.com',
        phone: 'u-phone',
        status: 'DEACTIVATED',
        isAccountOwner: 'false',
        isAccountAdmin: 'false',
      },
    ],
    [
      'client_notes',
      {
        id: 'n-id',
        client: { id: 'n-client' },
        message: 'n-message',
        createdAt: '2026-07-01T00:00:00Z',
      },
      {
        id: 'n-id',
        client: 'n-client',
        message: 'n-message',
        createdAt: '2026-07-01T00:00:00.000Z',
      },
    ],
  ];

  it('has a row for each object', () => {
    expect(ROWS.map(([object]) => object)).toEqual([...OBJECTS.keys()]);
  });

  it.each(ROWS)('puts every value of %s in its own column', (object, row, expected) => {
    expect(read(object, row)).toEqual(expected);
    const notices = noticesOf(object, standardFields(object), [{ ...none, ...row }]);
    expect(notices).toEqual([]);
  });

  it.each([
    ['clients', 'isCompany'],
    ['clients', 'isLead'],
    ['clients', 'isArchived'],
    ['properties', 'isBillingAddress'],
    ['quote_lines', 'taxable'],
    ['quote_lines', 'optional'],
    ['quote_lines', 'recommended'],
    ['quote_lines', 'textOnly'],
    ['visits', 'allDay'],
    ['visits', 'isComplete'],
    ['users', 'isAccountOwner'],
    ['users', 'isAccountAdmin'],
  ])('puts true of %s.%s in that column alone', (object, column) => {
    const cells = read(object, { [column]: true });
    expect(Object.entries(cells).filter(([, cell]) => cell !== null)).toEqual([[column, 'true']]);
  });
});

describe('types and options', () => {
  const address = (of: string) =>
    ['street1', 'street2', 'city', 'province', 'postalCode', 'country']
      .map((part) => `${of}_${part}:text`)
      .join(' ');
  const TYPES: Record<string, string> = {
    clients: `id:text isCompany:boolean companyName:text title:text firstName:text lastName:text
      name:text secondaryName:text emails:email emails_all:longText phones:phone
      phones_all:longText ${address('billingAddress')} isLead:boolean isArchived:boolean
      balance:money tags:text createdAt:dateTime updatedAt:dateTime jobberWebUri:url`,
    properties: `id:text client:reference>clients name:text ${address('address')}
      isBillingAddress:boolean`,
    requests: `id:text title:text requestStatus:choice source:text client:reference>clients
      property:reference>properties contactName:text companyName:text email:email phone:phone
      createdAt:dateTime updatedAt:dateTime`,
    quotes: `id:text quoteNumber:text title:text message:longText quoteStatus:choice
      client:reference>clients property:reference>properties request:reference>requests
      amounts_subtotal:money amounts_discountAmount:money amounts_taxAmount:money
      amounts_depositAmount:money amounts_total:money discount_rate:number discount_type:text
      sentAt:dateTime createdAt:dateTime updatedAt:dateTime`,
    quote_lines: `id:text quote:reference>quotes name:text description:longText quantity:number
      unitPrice:money totalPrice:money category:text taxable:boolean optional:boolean
      recommended:boolean textOnly:boolean`,
    jobs: `id:text jobNumber:number title:text instructions:longText jobStatus:choice
      jobType:choice billingType:choice client:reference>clients property:reference>properties
      quote:reference>quotes request:reference>requests startAt:dateTime endAt:dateTime
      completedAt:dateTime total:money createdAt:dateTime updatedAt:dateTime`,
    visits: `id:text title:text instructions:longText startAt:dateTime endAt:dateTime
      allDay:boolean isComplete:boolean completedAt:dateTime visitStatus:choice
      job:reference>jobs client:reference>clients property:reference>properties
      invoice:reference>invoices assignedUsers:user createdAt:dateTime`,
    invoices: `id:text invoiceNumber:text subject:text message:longText invoiceStatus:choice
      issuedDate:dateTime dueDate:dateTime receivedDate:dateTime client:reference>clients
      jobs:reference>jobs amounts_subtotal:money amounts_discountAmount:money
      amounts_taxAmount:money amounts_depositAmount:money amounts_tipsTotal:money
      amounts_paymentsTotal:money amounts_invoiceBalance:money amounts_total:money
      createdAt:dateTime updatedAt:dateTime`,
    users: `id:text name_first:text name_last:text name_full:text email:email phone:phone
      status:choice isAccountOwner:boolean isAccountAdmin:boolean`,
    client_notes: 'id:text client:reference>clients message:longText createdAt:dateTime',
  };

  it.each(Object.entries(TYPES))('types every column of %s', (object, types) => {
    const written = standardFields(object).map(
      (one) => `${one.column}:${one.type}${one.refersTo === undefined ? '' : `>${one.refersTo}`}`,
    );
    expect(written).toEqual(types.split(/\s+/));
  });

  const OPTIONS: Record<string, string> = {
    'requests.requestStatus':
      'new unscheduled upcoming today overdue assessment_completed completed converted archived needs_approval',
    'quotes.quoteStatus': 'draft awaiting_response changes_requested approved converted archived',
    'jobs.jobStatus':
      'requires_invoicing archived late today upcoming action_required on_hold unscheduled active',
    'jobs.jobType': 'ONE_OFF RECURRING',
    'jobs.billingType': 'FIXED_PRICE VISIT_BASED',
    'visits.visitStatus': 'ACTIVE COMPLETED LATE TODAY UNSCHEDULED UPCOMING',
    'invoices.invoiceStatus': 'draft awaiting_payment paid past_due bad_debt voided',
    'users.status': 'ACTIVATED DEACTIVATED',
  };

  it('gives the options of every choice, whole and in order', () => {
    const given = [...OBJECTS.keys()].flatMap((object) =>
      standardFields(object).flatMap((one) =>
        one.options === undefined ? [] : [[`${object}.${one.column}`, one.options]],
      ),
    );
    expect(given).toEqual(
      Object.entries(OPTIONS).map(([name, values]) => [
        name,
        values.split(' ').map((value) => ({ value, label: value })),
      ]),
    );
  });

  it('gives options that a caller cannot change for the next one', () => {
    const [first] = field('users', 'status').options ?? [];
    Object.assign(first as object, { value: 'changed', label: 'changed' });
    field('users', 'status').options?.push({ value: 'more', label: 'more' });
    expect(field('users', 'status').options).toEqual([
      { value: 'ACTIVATED', label: 'ACTIVATED' },
      { value: 'DEACTIVATED', label: 'DEACTIVATED' },
    ]);
  });
});

describe('two definitions', () => {
  const unplaced = (object: string, count = 1) => ({
    code: 'custom_value_unplaced',
    object,
    count,
  });
  const unsure = (count: number) => ({ code: 'custom_value_unsure', object: 'clients', count });
  const BEFORE = COLUMNS.clients?.length as number;
  const texts = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `d${i}`, name: `Field ${i}` }));

  it('places nothing when two have the name and the row has one value', () => {
    const fields = saved('clients', [
      'TEXT',
      [
        { id: 'a', name: 'Twin' },
        { id: 'b', name: 'Twin' },
      ],
    ]);
    const row = { customFields: [text('Twin', 'alone')] };
    expect(custom(fields, row)).toEqual({ Twin: null, Twin_2: null });
    expect(noticesOf('clients', fields, [row])).toEqual([unplaced('clients')]);
  });

  it('makes no field of a definition without an id', () => {
    const unnamed: JsonObject[] = [{ name: 'T' }, { id: '', name: 'T' }, { id: null, name: 'T' }];
    for (const definition of unnamed) {
      expect(customFieldsOf('clients', 'TEXT', [definition])).toEqual([]);
      const alone = saved('clients', ['TEXT', [definition]]);
      const row = { customFields: [text('T', 'x')] };
      expect(noticesOf('clients', alone, [row])).toEqual([unplaced('clients')]);
      const beside = saved('clients', ['TEXT', [definition, { id: 'b', name: 'T' }]]);
      expect(custom(beside, row)).toEqual({ T: 'x' });
    }
  });

  it.each(['length', 'width'])('makes no number field of an id that ends in _%s', (side) => {
    const name = `Yard (${side})`;
    expect(customFieldsOf('clients', 'NUMERIC', [{ id: `a_${side}`, name }])).toEqual([]);
    const fields = saved(
      'clients',
      ['NUMERIC', [{ id: `a_${side}`, name }]],
      ['AREA', [{ id: 'a', name: 'Yard' }]],
    );
    const row = { customFields: [area('Yard', 2, 3), numeric(name, 9)] };
    expect(custom(fields, row)).toEqual({ Yard_length: '2', Yard_width: '3' });
    expect(noticesOf('clients', fields, [row])).toEqual([unplaced('clients')]);
    // Other kinds cannot be taken for a side.
    expect(customFieldsOf('clients', 'TEXT', [{ id: `a_${side}`, name }])).toHaveLength(1);
  });

  it('keeps a number field whose id only looks like a side', () => {
    for (const key of ['length', 'xwidth', 'a_length_b', 'a_WIDTH']) {
      const fields = saved('clients', ['NUMERIC', [{ id: key, name: 'Dogs' }]]);
      const row = { customFields: [numeric('Dogs', 2)] };
      expect(custom(fields, row)).toEqual({ Dogs: '2' });
      expect(noticesOf('clients', fields, [row])).toEqual([]);
    }
  });

  it('places nothing when one of the two was listed again behind the other', () => {
    const twin = (id: string) => ({ id, name: 'Twin' });
    const fields = saved('clients', ['TEXT', [twin('a'), twin('b'), twin('b'), twin('a')]]);
    const row = { customFields: [text('Twin', 'alone')] };
    expect(Object.values(custom(fields, row))).toEqual([null, null, null, null]);
    expect(noticesOf('clients', fields, [row])).toEqual([unplaced('clients')]);
  });

  it('places neither side when the second of two areas was cut between its sides', () => {
    const areas = [
      { id: 'a', name: 'Yard' },
      { id: 'b', name: 'Yard' },
    ];
    const fields = saved('clients', ['TEXT', texts(497 - BEFORE)], ['AREA', areas]);
    expect(fields).toHaveLength(500);
    expect(fields.slice(-3).map((one) => one.key)).toEqual(['a_length', 'a_width', 'b_length']);
    const row = { customFields: [area('Yard', 2, 3)] };
    expect(cellsOf('clients', fields)(row).slice(-3)).toEqual([null, null, null]);
    expect(noticesOf('clients', fields, [row])).toEqual([unplaced('clients')]);
  });

  it('takes a custom field for no standard one, whatever its id', () => {
    const fields = saved('clients', ['TEXT', [{ id: 'tags', name: 'Secret' }]]);
    const row = { tags: { nodes: [{ label: 'a' }], pageInfo: { hasNextPage: true } } };
    expect(custom(fields, row)).toEqual({ Secret: null });
    expect(noticesOf('clients', fields, [row])).toEqual([
      { code: 'list_cut', object: 'clients', column: 'tags', count: 1 },
    ]);
  });

  it('looks at a unit for numbers only', () => {
    const fields = saved('clients', ['TEXT', [{ id: 't', name: 'Gate', unit: 'm' }]]);
    expect(fields.at(-1)?.label).toBe('Gate');
    const row = { customFields: [{ ...text('Gate', 'x'), unit: 'cm' }] };
    expect(custom(fields, row)).toEqual({ Gate: 'x' });
  });

  it('counts each value of the kind that may have lost a definition at 500 fields', () => {
    const fields = saved(
      'clients',
      ['NUMERIC', [{ id: 'n', name: 'Dogs' }]],
      ['TEXT', texts(499 - BEFORE)],
    );
    expect(fields).toHaveLength(500);
    const row = { customFields: [text('Field 0', 'a'), text('Field 1', 'b'), numeric('Dogs', 2)] };
    expect(custom(fields, row)).toMatchObject({ 'Field 0': 'a', 'Field 1': 'b', Dogs: '2' });
    expect(noticesOf('clients', fields, [row, row])).toEqual([unsure(4)]);
    // A value that fits nothing is counted as that alone.
    const lost = { customFields: [text('New', 'x')] };
    expect(noticesOf('clients', fields, [lost])).toEqual([unplaced('clients')]);
    // One without its member is not read, and is as unsure as any other.
    const lacking = { customFields: [{ __typename: 'CustomFieldText', label: 'Field 0' }] };
    expect(noticesOf('clients', fields, [lacking])).toEqual([
      { code: 'custom_value_not_read', object: 'clients', count: 1 },
      unsure(1),
    ]);
  });

  it('counts none at 499 fields', () => {
    const fields = saved('clients', ['TEXT', texts(499 - BEFORE)]);
    expect(fields).toHaveLength(499);
    const row = { customFields: [text('Field 0', 'a')] };
    expect(noticesOf('clients', fields, [row])).toEqual([]);
  });

  it('counts none for a kind other than the last, nor behind a standard field', () => {
    const fields = saved(
      'clients',
      ['TEXT', texts(499 - BEFORE)],
      ['NUMERIC', [{ id: 'n', name: 'Dogs' }]],
    );
    expect(fields).toHaveLength(500);
    const row = { customFields: [text('Field 0', 'a')] };
    expect(noticesOf('clients', fields, [row])).toEqual([]);
    // A standard text column last, which has the type of a custom one.
    const turned = [...fields.slice(BEFORE), ...fields.slice(0, BEFORE).reverse()];
    expect(turned.at(-1)).toMatchObject({ key: 'id', custom: false, type: 'text' });
    expect(noticesOf('clients', turned, [row])).toEqual([]);
  });

  it.each([
    ['length', 497, 'b_length'],
    ['width', 498, 'a_width'],
  ])('takes length and width as one kind, the last a %s', (_, filled, last) => {
    const fields = saved(
      'clients',
      ['TEXT', texts(filled - BEFORE)],
      [
        'AREA',
        [
          { id: 'a', name: 'Yard' },
          { id: 'b', name: 'Roof' },
        ],
      ],
    );
    expect(fields).toHaveLength(500);
    expect(fields.at(-1)?.key).toBe(last);
    const row = { customFields: [area('Yard', 2, 3), text('Field 0', 'a')] };
    expect(custom(fields, row)).toMatchObject({ Yard_length: '2', Yard_width: '3' });
    expect(noticesOf('clients', fields, [row])).toEqual([unsure(1)]);
  });
});

describe('wrong shapes', () => {
  const none = { notes: { totalCount: 0 }, lineItems: { totalCount: 0 } };
  const notices = (object: string, row: JsonObject, fields = standardFields(object)) =>
    noticesOf(object, fields, [{ ...none, ...row }]).filter(
      (one) => one.code !== 'assigned_users_unseen',
    );
  const notRead = (object: string, column: string) => ({
    code: 'value_not_read',
    object,
    column,
    count: 1,
  });
  const cut = (object: string, column: string) => ({ code: 'list_cut', object, column, count: 1 });

  it('leaves money and numbers empty when their parent is no object', () => {
    for (const parent of [1200, 'much', true, [], [1]]) {
      const cells = read('quotes', { amounts: parent });
      expect(
        ['subtotal', 'discountAmount', 'taxAmount', 'depositAmount', 'total'].map(
          (part) => cells[`amounts_${part}`],
        ),
      ).toEqual([null, null, null, null, null]);
      expect(notices('quotes', { amounts: parent })).toEqual([
        notRead('quotes', 'amounts_subtotal'),
      ]);
    }
    expect(read('invoices', { amounts: 1200 }).amounts_total).toBeNull();
    expect(read('quotes', { discount: 'ten' })).toMatchObject({
      discount_rate: null,
      discount_type: 'ten',
    });
    expect(notices('quotes', { discount: 'ten' })).toEqual([notRead('quotes', 'discount_rate')]);
  });

  it('keeps the text of a parent of text columns, without a notice', () => {
    expect(read('clients', { billingAddress: 7 }).billingAddress_city).toBe('7');
    expect(notices('clients', { billingAddress: 'Main street' })).toEqual([]);
    expect(notices('properties', { address: 'Main street' })).toEqual([]);
    expect(notices('users', { name: 'A B' })).toEqual([]);
  });

  it.each([
    ['quotes', 'amounts', 'amounts_subtotal', 'total'],
    ['quotes', 'discount', 'discount_rate', 'type'],
    ['invoices', 'amounts', 'amounts_subtotal', 'total'],
    ['clients', 'billingAddress', 'billingAddress_street1', 'country'],
    ['properties', 'address', 'address_street1', 'city'],
    ['users', 'name', 'name_first', 'full'],
  ])('counts %s.%s with none of its parts, and none at null', (object, of, column, part) => {
    for (const parent of [{}, { totalAmount: 1200 }] as JsonObject[]) {
      expect(notices(object, { [of]: parent })).toEqual([notRead(object, column)]);
    }
    expect(notices(object, { [of]: null })).toEqual([]);
    expect(notices(object, {})).toEqual([]);
    expect(notices(object, { [of]: { [part]: null } })).toEqual([]);
  });

  it('counts one for each row and parent, under the saved column', () => {
    const fields = standardFields('quotes').map((one) =>
      one.key === 'amounts_subtotal' ? { ...one, column: 'Subtotal' } : one,
    );
    const row = { notes: { totalCount: 0 }, amounts: 1, discount: {} };
    expect(noticesOf('quotes', fields, [row, row])).toEqual([
      { code: 'value_not_read', object: 'quotes', column: 'Subtotal', count: 2 },
      { code: 'value_not_read', object: 'quotes', column: 'discount_rate', count: 2 },
    ]);
  });

  it('counts a list that is null, whole or in its entries, and none that is missing', () => {
    const lists: Json[] = [null, { nodes: null }, { nodes: null, pageInfo: { hasNextPage: true } }];
    for (const list of lists) {
      expect(notices('clients', { tags: list })).toEqual([cut('clients', 'tags')]);
      expect(notices('invoices', { jobs: list })).toEqual([cut('invoices', 'jobs')]);
      expect(notices('visits', { assignedUsers: list })).toEqual([cut('visits', 'assignedUsers')]);
      expect(read('clients', { tags: list }).tags).toBeNull();
    }
    expect(notices('clients', {})).toEqual([]);
    expect(notices('invoices', {})).toEqual([]);
  });

  it('counts custom fields that are null, only where there are some', () => {
    const notice = { code: 'custom_value_not_read', object: 'clients', count: 1 };
    expect(notices('clients', { customFields: null })).toEqual([notice]);
    expect(notices('requests', { customFields: null })).toEqual([]);
  });

  it('writes an empty array in the place of a list as an empty cell', () => {
    expect(read('clients', { tags: [] }).tags).toBeNull();
    expect(read('invoices', { jobs: [] }).jobs).toBeNull();
    expect(read('visits', { assignedUsers: [] }).assignedUsers).toBeNull();
    expect(notices('invoices', { jobs: [] })).toEqual([]);
  });

  it('never lets text that is no entry read as two ids', () => {
    const texts: Json[] = ['a|b', { nodes: 'a|b' }, { edges: ['a|b'] }, ['a|b']];
    for (const jobs of texts) {
      expect(read('invoices', { jobs }).jobs).toBeNull();
      expect(notices('invoices', { jobs })).toEqual([cut('invoices', 'jobs')]);
    }
    for (const tags of ['a|b', { nodes: 'a|b' }] as Json[]) {
      expect(read('clients', { tags }).tags).toBe('a/b');
      expect(notices('clients', { tags })).toEqual([]);
    }
  });

  it('says that nobody is named unless a real list gave an id or goes on', () => {
    const unseen = (assignedUsers: unknown) =>
      noticesOf('visits', standardFields('visits'), [
        { ...none, assignedUsers } as JsonObject,
      ]).some((one) => one.code === 'assigned_users_unseen');
    for (const list of [{}, [], 'u', ['u'], { nodes: 'u' }, { nodes: [] }, null]) {
      expect(unseen(list)).toBe(true);
    }
    expect(unseen({ nodes: [{ id: 'u' }] })).toBe(false);
    expect(unseen({ nodes: [{ id: 'a|b' }] })).toBe(false);
    for (const list of [{ nodes: [] }, { nodes: null }, {}]) {
      expect(unseen({ ...list, pageInfo: { hasNextPage: true } })).toBe(false);
    }
  });

  it('takes hasNextPage of another kind as going on', () => {
    for (const hasNextPage of ['false', 'true', 0, 1]) {
      const jobs = { nodes: [{ id: 'a' }], pageInfo: { hasNextPage } };
      expect(notices('invoices', { jobs })).toEqual([cut('invoices', 'jobs')]);
    }
  });

  it('says that a list goes on also when its entries are of another shape', () => {
    for (const list of [{}, { nodes: 'x' }] as JsonObject[]) {
      const jobs = { ...list, pageInfo: { hasNextPage: true } };
      expect(notices('invoices', { jobs })).toEqual([cut('invoices', 'jobs')]);
    }
    for (const hasNextPage of [false, null]) {
      const jobs = { nodes: [{ id: 'a' }], pageInfo: { hasNextPage } };
      expect(notices('invoices', { jobs })).toEqual([]);
    }
  });

  it('counts an area that is no object, whose value stands in both columns', () => {
    const fields = saved('clients', ['AREA', [{ id: 'a', name: 'Yard' }]]);
    const yard = (valueArea: Json) => ({
      customFields: [{ __typename: 'CustomFieldArea', label: 'Yard', valueArea }],
    });
    for (const valueArea of [7, '12 x 8', [12, 8]]) {
      expect(noticesOf('clients', fields, [yard(valueArea)])).toEqual([
        { code: 'custom_value_not_read', object: 'clients', count: 1 },
      ]);
    }
    expect(noticesOf('clients', fields, [yard(null)])).toEqual([]);
    expect(noticesOf('clients', fields, [yard({ length: 1, width: null })])).toEqual([]);
  });

  it('takes only true as the mark of the main value', () => {
    for (const primary of ['yes', 1, 'true']) {
      const emails: JsonObject[] = [{ address: 'first' }, { address: 'second', primary }];
      expect(read('clients', { emails }).emails).toBe('first');
    }
  });

  it('looks the label of a dropdown up with the cell that was made', () => {
    const endless = JSON.parse('1e999') as number;
    const fields = saved('clients', [
      'DROPDOWN',
      [{ id: 'd', name: 'Size', dropdownOptions: [endless] }],
    ]);
    const row = { customFields: [dropdown('Size', endless)] };
    expect(custom(fields, row)).toEqual({ Size: 'Infinity' });
    expect(noticesOf('clients', fields, [row])).toEqual([]);
  });

  it('names the saved column of a list, not its key', () => {
    const fields = standardFields('clients').map((one) =>
      one.key === 'tags' ? { ...one, column: 'Labels' } : one,
    );
    expect(notices('clients', { tags: null }, fields)).toEqual([cut('clients', 'Labels')]);
  });
});

describe('time of the notices', () => {
  it('counts 1,000 rows with 470 custom values each in under two seconds', () => {
    const definitions = Array.from({ length: 470 }, (_, i) => ({ id: `d${i}`, name: `F ${i}` }));
    const fields = saved('clients', ['TEXT', definitions]);
    const row = { id: 'c', customFields: definitions.map((d) => text(d.name, 'value')) };
    const rows = Array.from({ length: 1_000 }, () => row);
    expect(noticesOf('clients', fields, [row])).toEqual([]);
    expect(best(() => noticesOf('clients', fields, rows))).toBeLessThan(2_000);
  });
});
