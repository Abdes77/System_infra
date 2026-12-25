// The schema Jobber is checked against, and every document this track sends (TIMPVJS02).
import { describe, expect, it } from 'vitest';
import { checkDocument, costOf, JOBBER_SDL } from './fakes/jobber-schema.ts';

const PAGE = 'totalCount pageInfo { hasNextPage endCursor }';
const PAGED = '$first: Int!, $after: String';
const ARGS = 'first: $first, after: $after';
const SINCE = `${PAGED}, $since: ISO8601DateTime!`;
const SINCE_ARGS = `${ARGS}, filter: { updatedAt: { after: $since } }`;
const NOTES = 'notes(first: 1) { totalCount }';
const LINES = 'lineItems(first: 1) { totalCount }';
const ADDRESS = '{ street1 street2 city province postalCode country }';
const CUSTOM =
  'customFields { __typename ... on CustomFieldText { label valueText } ' +
  '... on CustomFieldNumeric { label valueNumeric unit } ' +
  '... on CustomFieldDropdown { label valueDropdown } ' +
  '... on CustomFieldTrueFalse { label valueTrueFalse } ' +
  '... on CustomFieldArea { label valueArea { length width } } ' +
  '... on CustomFieldLink { label } }';

const CLIENT =
  'id isCompany isLead isArchived companyName title firstName lastName name secondaryName ' +
  'emails { address description primary } phones { number description primary smsAllowed } ' +
  'tags(first: 20) { nodes { label } pageInfo { hasNextPage } } ' +
  `billingAddress ${ADDRESS} balance createdAt updatedAt jobberWebUri ${CUSTOM}`;
const PROPERTY = `id client { id } name address ${ADDRESS} isBillingAddress ${CUSTOM}`;
const REQUEST =
  'id title requestStatus source client { id } property { id } contactName companyName email phone ' +
  `createdAt updatedAt ${NOTES}`;
const QUOTE =
  'id quoteNumber title message quoteStatus client { id } property { id } request { id } ' +
  'amounts { subtotal discountAmount taxAmount depositAmount total } discount { rate type } ' +
  `sentAt createdAt updatedAt ${NOTES} ${CUSTOM}`;
const JOB =
  'id jobNumber title instructions jobStatus jobType billingType client { id } property { id } ' +
  `quote { id } request { id } startAt endAt completedAt total createdAt updatedAt ${NOTES} ${LINES} ${CUSTOM}`;
const VISIT =
  'id title instructions startAt endAt allDay isComplete completedAt visitStatus job { id } ' +
  'client { id } property { id } invoice { id } ' +
  'assignedUsers(first: 10) { nodes { id } pageInfo { hasNextPage } } ' +
  `createdAt ${NOTES} ${LINES}`;
const INVOICE =
  'id invoiceNumber subject message invoiceStatus issuedDate dueDate receivedDate client { id } ' +
  'jobs(first: 10) { nodes { id } pageInfo { hasNextPage } } ' +
  'amounts { subtotal discountAmount taxAmount depositAmount tipsTotal paymentsTotal invoiceBalance total } ' +
  `createdAt updatedAt ${NOTES} ${LINES} ${CUSTOM}`;
const USER =
  'id name { first last full } email { raw } phone { raw } status isAccountOwner isAccountAdmin';
const LINE =
  'id name description quantity unitPrice totalPrice category taxable optional recommended textOnly';
const NOTE = 'id message createdAt';

const page = (list: string, row: string, variables = PAGED, args = ARGS) =>
  `query (${variables}) { ${list}(${args}) { nodes { ${row} } ${PAGE} } }`;
const nested = (name: string, size: number, row: string) =>
  `id ${name}(first: ${size}) { nodes { ${row} } pageInfo { hasNextPage endCursor } }`;
const rest = (one: string, name: string, row: string) =>
  `query ($id: EncodedId!, ${PAGED}) { ${one}(id: $id) { id ${name}(${ARGS}) { nodes { ${row} } ${PAGE} } } }`;

const APPLIES_TO = [
  'ALL_CLIENTS',
  'ALL_PROPERTIES',
  'ALL_QUOTES',
  'ALL_JOBS',
  'ALL_INVOICES',
  'TEAM',
];
const VALUE_TYPES = ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'];
const definitions = (appliesTo: string, valueType: string) =>
  page(
    'customFieldConfigurations',
    'id name unit dropdownOptions',
    PAGED,
    `${ARGS}, filter: { appliesTo: ${appliesTo}, valueType: ${valueType} }`,
  );

const SINCE_TIME = '2026-12-01T00:00:00Z';
const paged = { first: 50 };
const since = { first: 50, since: SINCE_TIME };
/**
 * Name, text, variables of a page at the source's size, and the cost reckoned by hand: points of one row
 * (a custom value list is 16), plus 1 for `totalCount`, times `first`. clients 66, properties 28,
 * requests 15, quotes 40, jobs 39, visits 30, invoices 49, users 12, a quote with 20 lines of 11 fields
 * 221, a client with 10 notes 31.
 */
const DOCUMENTS: [string, string, Record<string, unknown>, number][] = [
  ['clients', page('clients', CLIENT), paged, 3350],
  ['clients since', page('clients', CLIENT, SINCE, SINCE_ARGS), since, 3350],
  ['properties', page('properties', PROPERTY), paged, 1450],
  ['requests', page('requests', REQUEST), paged, 800],
  ['requests since', page('requests', REQUEST, SINCE, SINCE_ARGS), since, 800],
  ['quotes', page('quotes', QUOTE), paged, 2050],
  ['quotes since', page('quotes', QUOTE, SINCE, SINCE_ARGS), since, 2050],
  ['jobs', page('jobs', JOB), paged, 2000],
  [
    'jobs newest first',
    page('jobs', JOB, PAGED, `${ARGS}, sort: [{ key: UPDATED_AT, direction: DESCENDING }]`),
    paged,
    2000,
  ],
  ['visits', page('visits', VISIT), paged, 1550],
  ['invoices', page('invoices', INVOICE), paged, 2500],
  ['invoices since', page('invoices', INVOICE, SINCE, SINCE_ARGS), since, 2500],
  [
    'users_activated',
    page('users', USER, PAGED, `${ARGS}, filter: { status: ACTIVATED }`),
    paged,
    650,
  ],
  [
    'users_deactivated',
    page('users', USER, PAGED, `${ARGS}, filter: { status: DEACTIVATED }`),
    paged,
    650,
  ],
  ['quote_lines', page('quotes', nested('lineItems', 20, LINE)), { first: 20 }, 4440],
  ['client_notes', page('clients', nested('notes', 10, NOTE)), paged, 1600],
  [
    'import_rest quote_lines',
    rest('quote', 'lineItems', LINE),
    { id: 'Q1', first: 50, after: 'c' },
    602,
  ],
  ['import_rest client_notes', rest('client', 'notes', NOTE), { id: 'C1', first: 50 }, 202],
  ['import_account and current_account', 'query { account { id name } }', {}, 3],
];
const DEFINITIONS = APPLIES_TO.flatMap((a) => VALUE_TYPES.map((v) => definitions(a, v)));

const CLIENTS = `query { clients(first: 5) { nodes { id } ${PAGE} } }`;

describe('the schema', () => {
  it('names a fact on every line', () => {
    for (const line of JOBBER_SDL.split('\n').filter((l) => l.trim() !== '')) {
      expect(line).toMatch(
        /# (F\d+|(clients|properties|requests|quotes|quote_lines|jobs|visits|invoices|users|client_notes|account|custom values)\b)/,
      );
    }
  });

  it('takes a good document, __typename included', () => {
    expect(checkDocument(CLIENTS, {})).toBeNull();
    expect(checkDocument('query { __typename account { __typename id } }', {})).toBeNull();
  });

  it.each([
    ['a mutation', 'mutation { account { id } }'],
    ['a subscription', 'subscription { account { id } }'],
    ['two operations', 'query A { account { id } } query B { account { name } }'],
    ['no operation', 'fragment F on Account { id }'],
    ['a syntax error', 'query { account { id }'],
    ['__schema', 'query { __schema { types { name } } }'],
    ['__type', 'query { __type(name: "Account") { name } }'],
    [
      '__schema in a fragment',
      'query { ...F } fragment F on Query { __schema { types { name } } }',
    ],
    ['a misspelt field', 'query { account { id nmae } }'],
    ['a misspelt argument', 'query { clients(frist: 5) { totalCount } }'],
    ['a missing first', 'query { clients { totalCount } }'],
    ['a null first', 'query { clients(first: null) { totalCount } }'],
    ['a missing first inside', 'query { clients(first: 1) { nodes { notes { totalCount } } } }'],
    ['updatedAt on a visit', 'query { visits(first: 1) { nodes { updatedAt } } }'],
    ['updatedAt on a property', 'query { properties(first: 1) { nodes { updatedAt } } }'],
    ['updatedAt on a user', 'query { users(first: 1) { nodes { updatedAt } } }'],
    ['lineItems on a request', `query { requests(first: 1) { nodes { ${LINES} } } }`],
    ['salesperson', 'query { quotes(first: 1) { nodes { salesperson { id } } } }'],
    [
      'a label outside the fragments',
      'query { clients(first: 1) { nodes { customFields { __typename label } } } }',
    ],
  ])('refuses %s', (_name, query) => {
    expect(checkDocument(query, {})).toEqual(expect.any(String));
  });

  it.each(['CustomFieldNumber', 'CustomFieldSelect', 'CustomFieldBoolean'])(
    'refuses the old kind %s',
    (kind) => {
      const query = `query { clients(first: 1) { nodes { customFields { ... on ${kind} { label } } } } }`;
      expect(checkDocument(query, {})).toContain(kind);
    },
  );

  const ONE =
    'query ($first: Int!, $after: String) { clients(first: $first, after: $after) { totalCount } }';
  const SINCE_ONE = `query (${SINCE}) { clients(${SINCE_ARGS}) { totalCount } }`;
  const BY_ID = 'query ($id: EncodedId!) { client(id: $id) { id } }';

  it('takes the four variables of the right kind', () => {
    expect(checkDocument(ONE, { first: 1 })).toBeNull();
    expect(checkDocument(ONE, { first: 101, after: null })).toBeNull();
    expect(checkDocument(ONE, { first: 1, after: 'abc' })).toBeNull();
    expect(checkDocument(SINCE_ONE, { first: 1, since: SINCE_TIME })).toBeNull();
    expect(
      checkDocument(SINCE_ONE, { first: 1, since: '2028-02-29T23:59:59.123456+00:00' }),
    ).toBeNull();
    expect(checkDocument(BY_ID, { id: 'x' })).toBeNull();
  });

  it.each<[string, string, Record<string, unknown>]>([
    ['first as text', ONE, { first: '5' }],
    ['first of 0', ONE, { first: 0 }],
    ['first beyond an Int', ONE, { first: 2 ** 31 }],
    ['first left out', ONE, {}],
    ['after as a number', ONE, { first: 1, after: 3 }],
    ['since that is no time', SINCE_ONE, { first: 1, since: 'yesterday' }],
    ['since that does not exist', SINCE_ONE, { first: 1, since: '2026-13-40T00:00:00Z' }],
    ['since on 30 February', SINCE_ONE, { first: 1, since: '2026-02-30T00:00:00Z' }],
    ['since at hour 24', SINCE_ONE, { first: 1, since: '2026-04-30T24:00:00Z' }],
    ['an empty id', BY_ID, { id: '' }],
    ['an id as a number', BY_ID, { id: 7 }],
    ['an unknown variable given', ONE, { first: 1, extra: 1 }],
    ['a variable the document does not name', BY_ID, { id: 'x', first: 1 }],
    [
      'an unknown variable declared',
      'query ($size: Int!) { clients(first: $size) { totalCount } }',
      { size: 1 },
    ],
    [
      'a variable of another type',
      'query ($first: Int) { clients(first: $first) { totalCount } }',
      { first: 1 },
    ],
    [
      'since declared as text',
      'query ($since: String!) { clients(first: 1, filter: { updatedAt: { after: $since } }) { totalCount } }',
      { since: SINCE_TIME },
    ],
  ])('refuses %s', (_name, query, variables) => {
    expect(checkDocument(query, variables)).toEqual(expect.any(String));
  });
});

describe('documents', () => {
  it.each(DOCUMENTS)('%s passes and costs less than 8,000', (_name, query, variables, cost) => {
    expect(checkDocument(query, variables)).toBeNull();
    expect(costOf(query, variables)).toBe(cost);
    expect(cost).toBeLessThan(8000);
  });

  it('has the definitions of every object and kind, each at 250', () => {
    expect(DEFINITIONS).toHaveLength(36);
    expect(new Set(DEFINITIONS).size).toBe(36);
    for (const query of DEFINITIONS) {
      expect(checkDocument(query, paged)).toBeNull();
      expect(costOf(query, paged)).toBe(250);
    }
  });

  it('asks the total and the cursor on every page, and never writes or sorts a full read', () => {
    for (const [name, query] of DOCUMENTS.filter(([n]) => !n.includes('account'))) {
      expect(query).toContain(PAGE);
      if (name !== 'jobs newest first') expect(query).not.toContain('sort');
    }
  });
});

describe('cost', () => {
  it("is 50 for Jobber's example", () => {
    const query = 'query { quotes(first: 10) { nodes { id title message quoteStatus sentAt } } }';
    expect(costOf(query, {})).toBe(50);
  });

  it('counts edges, nodes, pageInfo and the connection as nothing', () => {
    expect(costOf('query { clients(first: 10) { pageInfo { hasNextPage endCursor } } }', {})).toBe(
      0,
    );
    // node 1 + id 1, ten times.
    expect(costOf('query { clients(first: 10) { edges { node { id } } } }', {})).toBe(20);
  });

  it('multiplies nested connections', () => {
    // Ten clients, each id and three notes of two fields: 10 * (1 + 3 * 2).
    const query =
      'query { clients(first: 10) { nodes { id notes(first: 3) { nodes { id message } } } } }';
    expect(costOf(query, {})).toBe(70);
  });

  it('takes 100 where first is missing', () => {
    expect(costOf('query { clients { nodes { id } } }', {})).toBe(100);
    expect(costOf(`query (${PAGED}) { clients(${ARGS}) { nodes { id } } }`, {})).toBe(100);
  });

  it('counts an object field, __typename and every fragment', () => {
    // address 1 + 2.
    expect(
      costOf('query { properties(first: 2) { nodes { address { city country } } } }', {}),
    ).toBe(6);
    const custom =
      'query { jobs(first: 1) { nodes { customFields { __typename ... on CustomFieldText { label valueText } ...F } } } } fragment F on CustomFieldArea { valueArea { length width } }';
    // customFields 1, __typename 1, label and valueText 2, valueArea 1 + 2.
    expect(costOf(custom, {})).toBe(7);
  });
});
