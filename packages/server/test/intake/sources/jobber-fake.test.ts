// The made-up Jobber of fakes/jobber.ts (TIMPVJS03), asked the way a connector will ask it.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest } from '@erp/egress/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { joinFields } from '../../../src/intake/sources/index.ts';
import { gid, jobberFake, jobberWorld, LONG_NAME } from './fakes/jobber.ts';
import { faults } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const PAGE = 'totalCount pageInfo { hasNextPage endCursor }';
const PAGED = '$first: Int!, $after: String';
const ARGS = 'first: $first, after: $after';
const CUSTOM =
  'customFields { __typename ... on CustomFieldText { label valueText } ' +
  '... on CustomFieldNumeric { label valueNumeric unit } ' +
  '... on CustomFieldDropdown { label valueDropdown } ' +
  '... on CustomFieldTrueFalse { label valueTrueFalse } ' +
  '... on CustomFieldArea { label valueArea { length width } } ' +
  '... on CustomFieldLink { label } }';
const COUNTS = 'notes(first: 1) { totalCount } lineItems(first: 1) { totalCount }';

const list = (name: string, row: string, filter = '', variables = PAGED) =>
  `query (${variables}) { ${name}(${ARGS}${filter}) { nodes { ${row} } ${PAGE} } }`;
const SINCE = `${PAGED}, $since: ISO8601DateTime!`;
const BY_SINCE = ', filter: { updatedAt: { after: $since } }';
const NEWEST = ', sort: [{ key: UPDATED_AT, direction: DESCENDING }]';
const CLIENTS = list(
  'clients',
  'id name emails { address description primary } tags(first: 20) { nodes { label } pageInfo { hasNextPage } } updatedAt ' +
    CUSTOM,
);
const LINE = 'id name';
const LINES = list(
  'quotes',
  `id lineItems(first: 20) { nodes { ${LINE} } totalCount pageInfo { hasNextPage endCursor } }`,
);
const REST = `query ($id: EncodedId!, ${PAGED}) { quote(id: $id) { id lineItems(${ARGS}) { nodes { ${LINE} } ${PAGE} } } }`;
const NOTES = list(
  'clients',
  'id notes(first: 10) { nodes { id message createdAt } pageInfo { hasNextPage endCursor } }',
);
const ACCOUNT = 'query { account { id name } }';
const VISITS = list(
  'visits',
  `id assignedUsers(first: 10) { nodes { id } pageInfo { hasNextPage } } ${COUNTS}`,
);
const DEFINITIONS = (appliesTo: string, valueType: string) =>
  list(
    'customFieldConfigurations',
    'id name unit dropdownOptions',
    `, filter: { appliesTo: ${appliesTo}, valueType: ${valueType} }`,
  );

const TOKENS = new Set(['good']);
const HEADERS = {
  authorization: 'Bearer good',
  'content-type': 'application/json',
  'x-jobber-graphql-version': '2026-09-25',
};
const request = (
  query: string,
  variables: JsonObject = {},
  more: Partial<RecordedRequest> = {},
): RecordedRequest => ({
  method: 'POST',
  path: '/api/graphql',
  url: '/api/graphql',
  query: {},
  headers: HEADERS,
  body: JSON.stringify({ query, variables }),
  ...more,
});

// biome-ignore lint/suspicious/noExplicitAny: answers are read as they come
type Answer = any;
type World = ReturnType<typeof jobberWorld>;

function ask(world: World, query: string, variables: JsonObject = {}): Answer {
  const reply = world.answer(request(query, variables), TOKENS);
  if ('hang' in reply) throw new Error('the fake hangs');
  expect(reply.status).toBe(200);
  return JSON.parse(reply.body as string);
}

/** Every answer of a list, to its end. */
function pages(world: World, query: string, variables: JsonObject = {}, first = 50): Answer[] {
  const out: Answer[] = [];
  let after: string | null = null;
  do {
    const answer = ask(world, query, { ...variables, first, after });
    expect(answer.errors).toBeUndefined();
    const [page] = Object.values(answer.data) as Answer[];
    out.push(answer);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after !== null);
  return out;
}
const nodesOf = (answers: Answer[]): Answer[] =>
  answers.flatMap((a) => (Object.values(a.data)[0] as Answer).nodes);
const rowsOf = (world: World, name: string, row: string, filter = '') =>
  nodesOf(pages(world, list(name, row, filter)));
const object = (key: string) => {
  const found = jobberFake.objects.find((o) => o.key === key);
  if (found === undefined) throw new Error(key);
  return found;
};
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('answers', () => {
  it('gives the fields asked for, the cost and the version', () => {
    expect(ask(jobberWorld(), ACCOUNT)).toEqual({
      data: { account: { id: 'Z2lkOi8vSm9iYmVyL0FjY291bnQvMQ==', name: 'Nordkaj Service AB' } },
      extensions: {
        cost: {
          requestedQueryCost: 3,
          actualQueryCost: 3,
          throttleStatus: { maximumAvailable: 10000, currentlyAvailable: 9997, restoreRate: 500 },
        },
        versioning: { version: '2026-09-25' },
      },
    });
    const [row] = ask(jobberWorld(), list('clients', 'id'), { first: 1 }).data.clients.nodes;
    expect(row).toEqual({ id: 'Z2lkOi8vSm9iYmVyL0NsaWVudC8x' });
  });

  it('answers 401, 400, 404 and 405', () => {
    const status = (more: Partial<RecordedRequest>, tokens = TOKENS) => {
      const reply = jobberWorld().answer(request(ACCOUNT, {}, more), tokens);
      return 'hang' in reply ? 0 : reply.status;
    };
    expect(status({})).toBe(200);
    expect(status({}, new Set(['other']))).toBe(401);
    expect(status({ headers: { ...HEADERS, authorization: 'good' } })).toBe(401);
    expect(status({ headers: { ...HEADERS, 'x-jobber-graphql-version': '' } })).toBe(400);
    expect(status({ headers: { ...HEADERS, 'content-type': 'text/plain' } })).toBe(400);
    expect(status({ body: '{' })).toBe(400);
    expect(status({ body: JSON.stringify({ query: ACCOUNT }) })).toBe(400);
    expect(status({ path: '/api/graphql/' })).toBe(404);
    expect(status({ method: 'GET' })).toBe(405);
  });

  it('gives null without an error for an unknown id', () => {
    const answer = ask(jobberWorld(), REST, { id: 'bm9uZQ==', first: 5 });
    expect(answer.data).toEqual({ quote: null });
    expect(answer.errors).toBeUndefined();
  });

  it('takes `after` as later than, and sorts jobs newest first', () => {
    const world = jobberWorld();
    const at = (since: string) =>
      ask(world, list('clients', 'id', BY_SINCE, SINCE), { first: 100, since }).data.clients
        .totalCount;
    // The row of exactly 10:30 is number 151 of 163.
    expect(at('2026-03-02T10:30:00Z')).toBe(12);
    expect(at('2026-03-02T10:29:59.999Z')).toBe(13);
    expect(at('2026-03-02T10:29:59Z')).toBe(14);
    world.inclusive();
    expect(at('2026-03-02T10:30:00Z')).toBe(13);
    expect(at('2026-03-02T10:30:00.001Z')).toBe(12);

    const made = rowsOf(world, 'jobs', 'jobNumber');
    expect(made.slice(0, 3).map((j) => j.jobNumber)).toEqual([1001, 1002, 1003]);
    const newest = rowsOf(world, 'jobs', 'jobNumber updatedAt', NEWEST);
    expect(newest.length).toBe(120);
    expect(newest[0]).toEqual({ jobNumber: 1031, updatedAt: null });
    expect(newest[1]).toEqual({ jobNumber: 1120, updatedAt: '2026-03-06T12:46:00Z' });
    expect(newest.slice(47, 53).map((j) => [j.jobNumber, j.updatedAt])).toEqual([
      [1070, '2026-03-06T12:00:00Z'],
      [1071, '2026-03-06T12:00:00Z'],
      [1072, '2026-03-06T12:00:00Z'],
      [1073, '2026-03-06T12:00:00Z'],
      [1074, '2026-03-06T12:00:00Z'],
      [1069, '2026-03-06T11:59:59.999Z'],
    ]);
  });

  it('allows only JSON of a query that passes, whatever the cursor says', () => {
    const [post] = jobberFake.posts;
    const allows = (body: unknown) => post?.allows(JSON.stringify(body));
    const query = list('clients', 'id');
    expect(allows({ query, variables: { first: 5, after: '../../x {{secret:a}}' } })).toBe(true);
    expect(allows({ query, variables: { first: 5 }, operationName: 'x' })).toBe(false);
    expect(allows({ query })).toBe(false);
    expect(allows({ query: 'mutation { x }', variables: {} })).toBe(false);
    expect(post?.allows('query')).toBe(false);
  });

  it('has an input for every document', () => {
    expect(jobberFake.inputs.import_page?.length).toBe(18);
    expect(jobberFake.inputs.import_rest?.length).toBe(2);
    expect(jobberFake.inputs.import_fields?.length).toBe(36);
    expect(Object.keys(jobberFake.inputs).sort()).toEqual([
      'current_account',
      'import_account',
      'import_fields',
      'import_page',
      'import_rest',
    ]);
  });
});

describe('refusals', () => {
  it('answers a refused document with errors and no data', () => {
    const answer = ask(jobberWorld(), 'query { visits { nodes { id } } }');
    expect(answer.errors).toEqual([{ message: 'the connection visits has no first' }]);
    expect('data' in answer).toBe(false);
  });

  it('refuses a cursor that was not given for this list, filter and order', () => {
    const world = jobberWorld();
    const cursor = ask(world, list('jobs', 'id'), { first: 5 }).data.jobs.pageInfo.endCursor;
    const invalid = [{ message: 'Invalid cursor' }];
    for (const [query, variables] of [
      [list('jobs', 'id', NEWEST), {}],
      [list('visits', 'id'), {}],
      [list('jobs', 'id'), { after: 'abc=' }],
    ] as const) {
      const answer = ask(world, query, { first: 5, after: cursor, ...variables });
      expect(answer.errors).toEqual(invalid);
      expect('data' in answer).toBe(false);
    }
    const since = list('clients', 'id', BY_SINCE, SINCE);
    const made = ask(world, since, { first: 5, since: '2026-01-01T00:00:00Z' });
    const other = { first: 5, since: '2026-01-02T00:00:00Z' };
    const after = made.data.clients.pageInfo.endCursor;
    expect(ask(world, since, { ...other, after }).errors).toEqual(invalid);
    world.expireCursors();
    expect(ask(world, list('jobs', 'id'), { first: 5, after: cursor }).errors).toEqual(invalid);
  });

  it('gives cursors with every sign of base64, for lists and for lines', () => {
    const world = jobberWorld();
    const top = ask(world, LINES, { first: 20 }).data.quotes;
    const nested = top.nodes[19].lineItems.pageInfo.endCursor;
    for (const cursor of [top.pageInfo.endCursor, nested]) {
      expect(cursor).toMatch(/^[A-Za-z0-9+/]+=*$/);
      expect(cursor).toContain('+');
      expect(cursor).toContain('/');
    }
    const one = ask(jobberWorld(), list('jobs', 'id'), { first: 1 }).data.jobs.pageInfo.endCursor;
    expect(one).toMatch(/=$/);
  });

  it('hides in the two wordings, without a code', () => {
    const world = jobberWorld();
    world.hide('User', 'nulls');
    const nulls = ask(world, VISITS, { first: 2 });
    expect(nulls.errors).toEqual([
      { message: 'An object of type User was hidden due to permissions' },
    ]);
    expect(nulls.data.visits.nodes[0].assignedUsers.nodes).toEqual([null, null]);
    world.hide('Client', 'nothing');
    const nothing = ask(world, CLIENTS, { first: 2 });
    expect(nothing.errors).toEqual([
      { message: 'The field clients on an object of type Query was hidden due to permissions' },
    ]);
    expect('data' in nothing).toBe(false);
  });

  it('hides the account and the definitions of custom fields', () => {
    const team = DEFINITIONS('TEAM', 'TEXT');
    const world = jobberWorld();
    world.hide('Account', 'nulls');
    world.hide('CustomFieldConfiguration', 'nulls');
    const account = ask(world, ACCOUNT);
    expect(account.data).toEqual({ account: null });
    expect(account.errors).toEqual([
      { message: 'An object of type Account was hidden due to permissions' },
    ]);
    const nulls = ask(world, team, { first: 50 });
    expect(nulls.data.customFieldConfigurations.nodes).toEqual([null]);
    expect(nulls.errors).toEqual([
      { message: 'An object of type CustomFieldConfiguration was hidden due to permissions' },
    ]);
    world.hide('CustomFieldConfiguration', 'nothing');
    const nothing = ask(world, team, { first: 50 });
    expect('data' in nothing).toBe(false);
    expect(nothing.errors).toEqual([
      {
        message:
          'The field customFieldConfigurations on an object of type Query was hidden due to permissions',
      },
    ]);
  });

  it('hides a list the document gives another name, under the name Jobber knows', () => {
    const aliased = list('quote_ids: quotes', 'id');
    const world = jobberWorld();
    const [first] = ask(world, aliased, { first: 1 }).data.quote_ids.nodes;
    expect(first).toEqual({ id: 'Z2lkOi8vSm9iYmVyL1F1b3RlLzE=' });
    world.hide('Quote', 'nulls');
    const nulls = ask(world, aliased, { first: 2 });
    expect(nulls.data.quote_ids.nodes).toEqual([null, null]);
    expect(nulls.errors).toEqual([
      { message: 'An object of type Quote was hidden due to permissions' },
    ]);
    world.hide('Quote', 'nothing');
    const nothing = ask(world, aliased, { first: 2 });
    expect('data' in nothing).toBe(false);
    expect(nothing.errors).toEqual([
      { message: 'The field quotes on an object of type Query was hidden due to permissions' },
    ]);
  });

  it('can say nothing about hidden users', () => {
    const world = jobberWorld();
    world.hide('User', 'silent');
    const answer = ask(world, VISITS, { first: 50 });
    expect(answer.errors).toBeUndefined();
    for (const visit of answer.data.visits.nodes) {
      expect(visit.assignedUsers).toEqual({ nodes: [], pageInfo: { hasNextPage: false } });
    }
    // Nothing comes that was not asked for.
    const bare = list('visits', 'assignedUsers(first: 10) { totalCount }');
    expect(ask(world, bare, { first: 1 }).data.visits.nodes).toEqual([
      { assignedUsers: { totalCount: 0 } },
    ]);
  });
});

describe('limits', () => {
  it('cuts a `first` above 100 without a word', () => {
    const answer = ask(jobberWorld(), list('clients', 'id'), { first: 500 });
    expect(answer.data.clients.nodes.length).toBe(100);
    expect(answer.errors).toBeUndefined();
    expect(answer.extensions.cost.requestedQueryCost).toBe(200);
  });

  it('says what is left, and nothing is carried over', () => {
    const world = jobberWorld();
    const status = () => ask(world, ACCOUNT).extensions.cost.throttleStatus.currentlyAvailable;
    expect([status(), status()]).toEqual([9997, 9997]);
    world.pool(100, 2000);
    expect([status(), status()]).toEqual([97, 97]);
    expect(ask(world, ACCOUNT).extensions.cost.throttleStatus.maximumAvailable).toBe(2000);
  });

  it('throttles a document the pool has no room for', () => {
    const world = jobberWorld();
    world.pool(2);
    const answer = ask(world, ACCOUNT);
    expect(answer.errors).toEqual([{ message: 'Throttled', extensions: { code: 'THROTTLED' } }]);
    expect('data' in answer).toBe(false);
    expect(answer.extensions.cost.requestedQueryCost).toBe(3);
    expect(answer.extensions.cost.throttleStatus.currentlyAvailable).toBe(2);
    world.pool(3);
    expect(ask(world, ACCOUNT).data.account.name).toBe('Nordkaj Service AB');
  });
});

describe('data', () => {
  it('has the rows the objects name, each id in one answer only', () => {
    const world = jobberWorld();
    const lists = [
      ['clients', 163],
      ['properties', 80],
      ['requests', 80],
      ['quotes', 45],
      ['jobs', 120],
      ['visits', 80],
      ['invoices', 80],
      ['users', 75],
    ] as const;
    for (const [name, count] of lists) {
      const ids = rowsOf(world, name, 'id').map((r) => r.id);
      expect(ids.length).toBe(count);
      expect(ids).toEqual(object(name).rows.map((r) => r.id));
    }
    expect(pages(world, CLIENTS).map((a) => a.data.clients.nodes.length)).toEqual([50, 50, 50, 13]);
    for (const other of jobberFake.objects) expect(other.rows.length).toBeLessThanOrEqual(163);
  });

  it('has lines and notes as long as said', () => {
    const world = jobberWorld();
    const parents = nodesOf(pages(world, LINES, {}, 20));
    const counts = parents.map((q) => q.lineItems.totalCount);
    // The first quote holds its three lines and one of them again.
    expect(counts.slice(0, 7)).toEqual([4, 3, 3, 20, 21, 3, 0]);
    expect([counts[19], counts[39], counts[44]]).toEqual([47, 22, 21]);
    const all: string[] = [];
    for (const quote of parents) {
      const own = quote.lineItems.nodes.map((l: Answer) => l.id);
      let after = quote.lineItems.pageInfo.hasNextPage ? quote.lineItems.pageInfo.endCursor : null;
      while (after !== null) {
        const { lineItems } = ask(world, REST, { id: quote.id, first: 20, after }).data.quote;
        own.push(...lineItems.nodes.map((l: Answer) => l.id));
        after = lineItems.pageInfo.hasNextPage ? lineItems.pageInfo.endCursor : null;
      }
      expect(own.length).toBe(quote.lineItems.totalCount);
      all.push(...new Set<string>(own));
    }
    expect(all).toEqual(object('quote_lines').rows.map((r) => r.id));
    expect(new Set(all).size).toBe(143);
    const first = parents[0].lineItems.nodes.map((l: Answer) => l.id);
    expect(first).toEqual([1, 2, 2, 3].map((n) => gid('LineItem', n)));

    const clients = nodesOf(pages(world, NOTES));
    const sizes = clients.slice(0, 5).map((c) => c.notes.nodes.length);
    expect(sizes).toEqual([1, 10, 10, 10, 0]);
    expect(clients.slice(0, 5).map((c) => c.notes.pageInfo.hasNextPage)).toEqual([
      false,
      false,
      true,
      true,
      false,
    ]);
    const noteCounts = clients.map((c) =>
      c.notes.pageInfo.hasNextPage ? 0 : c.notes.nodes.length,
    );
    // Besides the eleven and twenty-five of the third and fourth client: 1, 10 and 2.
    expect(sum(noteCounts)).toBe(13);
    expect(object('client_notes').rows.length).toBe(13 + 11 + 25);
  });

  it('has the sums the notices name', () => {
    const world = jobberWorld();
    const total = (name: string, member: string) =>
      sum(
        rowsOf(world, name, `${member}(first: 1) { totalCount }`).map((r) => r[member].totalCount),
      );
    expect([total('requests', 'notes'), total('quotes', 'notes')]).toEqual([5, 5]);
    expect([total('jobs', 'notes'), total('jobs', 'lineItems')]).toEqual([3, 7]);
    expect([total('visits', 'notes'), total('visits', 'lineItems')]).toEqual([3, 5]);
    expect([total('invoices', 'notes'), total('invoices', 'lineItems')]).toEqual([6, 11]);
    const cut = (name: string, member: string) =>
      rowsOf(world, name, `${member}(first: 10) { nodes { id } pageInfo { hasNextPage } }`).filter(
        (r) => r[member].pageInfo.hasNextPage,
      ).length;
    expect([cut('visits', 'assignedUsers'), cut('invoices', 'jobs')]).toEqual([1, 1]);
    const tags = rowsOf(
      world,
      'clients',
      'tags(first: 20) { nodes { label } pageInfo { hasNextPage } }',
    );
    expect(tags.filter((c) => c.tags?.pageInfo.hasNextPage).length).toBe(1);
    // A list that was cut is a standard column, so its notice names it; a sum has no column.
    const named = jobberFake.notices.filter((n) => n.column !== undefined);
    expect(named.map((n) => [n.code, n.object, n.column])).toEqual([
      ['list_cut', 'clients', 'tags'],
      ['unknown_choice', 'requests', 'requestStatus'],
      ['list_cut', 'visits', 'assignedUsers'],
      ['list_cut', 'invoices', 'jobs'],
    ]);
    const statuses = rowsOf(world, 'requests', 'requestStatus').map((r) => r.requestStatus);
    expect(statuses.filter((s) => s === 'waiting_for_tide').length).toBe(1);
  });

  it('has no page of visits where nobody is assigned', () => {
    const [visit, ...others] = pages(jobberWorld(), VISITS);
    for (const answer of [visit, ...others]) {
      const names = answer.data.visits.nodes.map((v: Answer) => v.assignedUsers.nodes.length);
      expect(names).toContain(0);
      expect(Math.max(...names)).toBeGreaterThan(0);
    }
    expect(others.length).toBe(1);
  });

  it('has the custom values and their definitions', () => {
    const rows = rowsOf(jobberWorld(), 'clients', `name ${CUSTOM}`);
    // Lists that hold nothing, beside a client that has none at all.
    const mails = rowsOf(jobberWorld(), 'clients', 'emails { address } phones { number }');
    expect(mails[51]).toEqual({ emails: null, phones: null });
    expect(mails[52]).toEqual({ emails: [], phones: [] });
    expect(rows[62].customFields).toEqual([{ __typename: 'CustomFieldRating' }]);
    expect(rows[50].customFields.length).toBe(11);
    expect(rows[50].customFields[5]).toEqual({
      __typename: 'CustomFieldNumeric',
      label: 'Lot size',
      valueNumeric: 640.5,
      unit: 'm2',
    });
    expect(rows[58].name).toBe(LONG_NAME);
    expect(LONG_NAME.length).toBe(30000);
    expect(LONG_NAME.isWellFormed()).toBe(true);
    const kinds = ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'];
    const world = jobberWorld();
    const fields = kinds.map((kind) => ({
      cursor: null,
      items: nodesOf(pages(world, DEFINITIONS('ALL_CLIENTS', kind))).flatMap((d) =>
        (kind === 'AREA' ? [`${d.name}_length`, `${d.name}_width`] : [d.name]).map((column) => ({
          key: d.id,
          column: column as string,
          label: column as string,
          custom: true,
          type: 'text' as const,
        })),
      ),
    }));
    const standard = object('clients').columns.slice(0, 25);
    const joined = joinFields([
      {
        cursor: null,
        items: standard.map((column) => ({
          key: column,
          column,
          label: column,
          custom: false,
          type: 'text' as const,
        })),
      },
      ...fields,
    ]).fields.map((f) => f.column);
    expect(joined).toEqual(object('clients').columns);
  });

  it('writes each column in a row, and names the changes', () => {
    for (const { key, columns, rows } of jobberFake.objects) {
      const bare = columns.filter((column) => !rows.some((row) => column in (row.cells ?? {})));
      expect([key, bare]).toEqual([key, []]);
      for (const row of rows) {
        for (const column of Object.keys(row.cells ?? {})) expect(columns).toContain(column);
      }
    }
    const world = jobberWorld();
    for (const name of ['clients', 'requests', 'quotes', 'invoices']) {
      const { since, rows } = object(name);
      const at = since?.at as string;
      const late = ask(world, list(name, 'id updatedAt', BY_SINCE, SINCE), {
        first: 100,
        since: new Date(Date.parse(at) - 1000).toISOString(),
      }).data[name].nodes;
      const kept = late.filter((r: Answer) => Date.parse(r.updatedAt) >= Date.parse(at));
      expect(kept.map((r: Answer) => r.id)).toEqual(since?.ids);
      // Exactly one row is 1 ms older than the time.
      expect(rows.filter((r) => Date.parse(r.changedAt ?? '') === Date.parse(at) - 1).length).toBe(
        1,
      );
      expect(rows.filter((r) => r.changedAt === at).length).toBe(1);
    }
    expect(object('jobs').since?.ids.length).toBe(52);
    const jobs = rowsOf(world, 'jobs', 'id updatedAt').filter(
      (j) => j.updatedAt === null || Date.parse(j.updatedAt) >= Date.parse('2026-03-06T12:00:00Z'),
    );
    expect(jobs.map((j) => j.id).sort()).toEqual([...(object('jobs').since?.ids ?? [])].sort());
  });

  it('keeps a flooded first page of clients under 4 MiB', async () => {
    const world = jobberWorld();
    const every = list(
      'clients',
      'id isCompany isLead isArchived companyName title firstName lastName name secondaryName ' +
        'emails { address description primary } phones { number description primary smsAllowed } ' +
        'tags(first: 20) { nodes { label } pageInfo { hasNextPage } } ' +
        'billingAddress { street1 street2 city province postalCode country } ' +
        `balance createdAt updatedAt jobberWebUri ${CUSTOM}`,
    );
    const rows = ask(world, every, { first: 50 }).data.clients.nodes;
    for (const row of rows) expect(Buffer.byteLength(JSON.stringify(row))).toBeLessThan(1300);
    const req = request(every, { first: 50 });
    const flooded = await faults.flood(3000)(req, async () => world.answer(req, TOKENS));
    if ('hang' in flooded) throw new Error('hang');
    expect(JSON.parse(flooded.body as string).data.clients.nodes.length).toBeGreaterThan(3000);
    expect(Buffer.byteLength(flooded.body as string)).toBeLessThan(4_194_304);
  });
});

describe('world', () => {
  const names = (world: World) => ask(world, list('clients', 'id'), { first: 5 }).data.clients;
  const second = (world: World, after: string) =>
    ask(world, list('clients', 'id'), { first: 1, after }).data.clients.nodes[0].id;

  it('passes over a row only after `shift`', () => {
    for (const [shift, next] of [
      [false, 6],
      [true, 7],
    ] as const) {
      const world = jobberWorld();
      if (shift) world.shift();
      const page = names(world);
      world.deleteRow('clients', gid('Client', 2));
      expect(second(world, page.pageInfo.endCursor)).toBe(gid('Client', next));
      expect(names(world).totalCount).toBe(162);
    }
  });

  it('changes rows, lines and notes', () => {
    const world = jobberWorld();
    world.touch('jobs', gid('Job', 3), '2027-01-01T00:00:00Z');
    const [newest] = ask(world, list('jobs', 'id', NEWEST), { first: 2 }).data.jobs.nodes.slice(1);
    expect(newest.id).toBe(gid('Job', 3));
    expect(() => world.touch('visits', gid('Visit', 1), '2027-01-01T00:00:00Z')).toThrow();

    const quote = gid('Quote', 7);
    world.addLines(quote, 30);
    const rest = ask(world, REST, { id: quote, first: 100 }).data.quote.lineItems;
    expect(rest.totalCount).toBe(30);

    const client = gid('Client', 5);
    world.setNotes(client, ['x'.repeat(5_000_000)]);
    const notes = world.answer(request(NOTES, { first: 5 }), TOKENS);
    expect('hang' in notes ? 0 : (notes.body as string).length).toBeGreaterThan(4_194_304);

    world.deleteRow('quote_lines', rest.nodes[0].id);
    expect(ask(world, REST, { id: quote, first: 100 }).data.quote.lineItems.totalCount).toBe(29);
  });

  it('repeats the first line in the next answer about a quote', () => {
    const world = jobberWorld();
    const quote = nodesOf(pages(world, LINES, {}, 20))[19];
    const first = quote.lineItems.nodes[0].id;
    world.repeatLine(quote.id);
    const after = quote.lineItems.pageInfo.endCursor;
    const next = ask(world, REST, { id: quote.id, first: 20, after }).data.quote.lineItems;
    expect(next.nodes.length).toBe(20);
    expect(next.nodes[0].id).toBe(first);
    const last = ask(world, REST, { id: quote.id, first: 20, after: next.pageInfo.endCursor }).data
      .quote.lineItems;
    // Nothing is lost: 20 + 19 new + the 8 left.
    expect(last.nodes.length).toBe(8);
    expect(last.pageInfo.hasNextPage).toBe(false);
    const all = [...quote.lineItems.nodes, ...next.nodes, ...last.nodes].map((l: Answer) => l.id);
    expect([all.length, new Set(all).size]).toEqual([48, 47]);
  });

  it('takes a new row before or behind all others of a list', () => {
    const names = ['clients', 'properties', 'requests', 'quotes', 'jobs', 'visits', 'invoices'];
    for (const name of [...names, 'users']) {
      const world = jobberWorld();
      const active = name === 'users' ? ', filter: { status: ACTIVATED }' : '';
      const closed = name === 'users' ? ', filter: { status: DEACTIVATED }' : '';
      const idsOf = (filter: string) => rowsOf(world, name, 'id', filter).map((r) => r.id);
      const old = [idsOf(active), idsOf(closed)] as const;
      const [first, second, last] = [
        world.insertRow(name, 'first'),
        world.insertRow(name, 'first'),
        world.insertRow(name, 'last'),
      ];
      expect(new Set([first, second, last, ...old[0]]).size).toBe(old[0].length + 3);
      if (name === 'users') {
        expect(idsOf(active)).toEqual([second, first, ...old[0]]);
        expect(idsOf(closed)).toEqual([...old[1], last]);
      } else expect(idsOf('')).toEqual([second, first, ...old[0], last]);
    }
    const world = jobberWorld();
    const quote = world.insertRow('quotes', 'first');
    const lines = ask(world, REST, { id: quote, first: 20 }).data.quote.lineItems;
    expect(lines).toMatchObject({ nodes: [], totalCount: 0 });
    expect(() => world.insertRow('quote_lines', 'first')).toThrow('no list');
  });

  it('moves the rows by one behind a new first row, only after `shift`', () => {
    for (const [shift, next] of [
      [false, 6],
      [true, 5],
    ] as const) {
      const world = jobberWorld();
      if (shift) world.shift();
      const page = names(world);
      world.insertRow('clients', 'first');
      expect(second(world, page.pageInfo.endCursor)).toBe(gid('Client', next));
      expect(names(world).totalCount).toBe(164);
    }
  });

  it('moves a row behind all others, which keeps the sum', () => {
    const world = jobberWorld();
    const [, second_, third] = names(world).nodes.map((row: { id: string }) => row.id);
    world.moveLast('clients', second_);
    const now = rowsOf(world, 'clients', 'id').map((row) => row.id);
    expect([now.length, now[1], now.at(-1)]).toEqual([163, third, second_]);
    expect(() => world.moveLast('clients', 'x')).toThrow('no clients');
  });

  it('takes a definition away and says whose account it is', () => {
    const world = jobberWorld({ id: gid('Account', 2), name: 'Another' });
    expect(ask(world, ACCOUNT).data).toEqual({
      account: { id: gid('Account', 2), name: 'Another' },
    });
    const twins = () =>
      nodesOf(pages(world, DEFINITIONS('ALL_CLIENTS', 'TEXT'))).map((d) => d.name);
    world.deleteField('clients', 'Twin');
    expect(twins()).toEqual(['Gate code', 'title', 'Twin', 'Color']);
    expect(() => world.deleteField('jobs', 'Twin')).toThrow('no custom field');
  });

  it('can name an old version', () => {
    const world = jobberWorld();
    world.oldVersion();
    expect(ask(world, ACCOUNT).extensions.versioning).toEqual({
      version: '2025-04-16',
      warning: 'This version of the API will be removed soon',
    });
  });

  it('adds a custom field where there are custom fields', () => {
    for (const { key, fixedFields } of jobberFake.objects) {
      const custom = ['clients', 'properties', 'quotes', 'jobs', 'invoices'].includes(key);
      expect([key, fixedFields === undefined]).toEqual([key, custom]);
    }
    const world = jobberWorld();
    const appliesTo = DEFINITIONS('ALL_JOBS', 'TEXT');
    world.addField('jobs');
    expect(rowsOf(world, 'jobs', CUSTOM).every((j) => j.customFields.length === 2)).toBe(true);
    expect(nodesOf(pages(world, appliesTo)).map((d) => d.name)).toEqual(['Crew', 'Added 1']);
    world.addField('visits');
    expect(nodesOf(pages(world, DEFINITIONS('TEAM', 'TEXT'))).map((d) => d.name)).toEqual([
      'Shirt size',
    ]);
  });
});

describe('edit', () => {
  const edited = (
    query: string,
    variables: JsonObject,
    change: Parameters<typeof jobberFake.edit>[2],
  ): Answer => {
    const body = ask(jobberWorld(), query, variables) as JsonObject;
    return jobberFake.edit(request(query, variables), body, change);
  };
  const mark = (row: JsonObject): JsonObject => ({ ...row, mark: true as Json });

  it('writes into the list of rows', () => {
    const page = edited(CLIENTS, { first: 2 }, { row: mark, next: 'n1' }).data.clients;
    expect(page.nodes.map((n: Answer) => n.mark)).toEqual([true, true]);
    expect(page.pageInfo).toMatchObject({ hasNextPage: true, endCursor: 'n1' });
    expect(edited(CLIENTS, { first: 2 }, { noRows: true }).data.clients.nodes).toEqual([]);
  });

  it('writes into the lines and notes of a page of parents and of one parent', () => {
    const lines = edited(LINES, { first: 2 }, { row: mark }).data.quotes.nodes;
    expect(lines[0].mark).toBeUndefined();
    expect(lines[0].lineItems.nodes[0].mark).toBe(true);
    const rest = edited(REST, { id: gid('Quote', 2), first: 2 }, { noRows: true, next: 'n2' }).data;
    expect(rest.quote.lineItems.nodes).toEqual([]);
    expect(rest.quote.lineItems.pageInfo.endCursor).toBe('n2');
    const notes = edited(NOTES, { first: 2 }, { row: mark }).data.clients.nodes;
    expect(notes[1].notes.nodes[0].mark).toBe(true);
  });

  it('writes into a list the document gives another name', () => {
    const aliased = list('quote_lines: quotes', 'id lineItems(first: 2) { nodes { id } }');
    const { quote_lines } = edited(aliased, { first: 2 }, { row: mark, next: 'n3' }).data;
    expect(quote_lines.nodes[0].mark).toBeUndefined();
    expect(quote_lines.nodes[0].lineItems.nodes[0].mark).toBe(true);
    expect(quote_lines.nodes[1].lineItems.pageInfo.endCursor).toBe('n3');
  });

  it('leaves what is no page of rows', () => {
    const body = ask(jobberWorld(), ACCOUNT) as JsonObject;
    expect(jobberFake.edit(request(ACCOUNT), body, { noRows: true, next: 'x' })).toEqual(body);
  });
});

describe('asked', () => {
  it('is the outermost `first` of a page of rows, else null', () => {
    const asked = (query: string, variables: JsonObject) =>
      jobberFake.asked(request(query, variables));
    expect(asked(CLIENTS, { first: 50 })).toBe(50);
    expect(asked(LINES, { first: 20 })).toBe(20);
    expect(asked(REST, { id: gid('Quote', 1), first: 7 })).toBe(7);
    expect(asked(ACCOUNT, {})).toBeNull();
    expect(asked(DEFINITIONS('TEAM', 'TEXT'), { first: 50 })).toBeNull();
  });
});
