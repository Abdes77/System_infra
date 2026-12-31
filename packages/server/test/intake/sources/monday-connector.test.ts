// The connector `monday` through the real gate, against the made-up monday.com of fakes/monday.ts: that
// a request is one of a closed set of texts whatever goes in, what each operation gives back, every
// input it refuses, the code of every error the vendor hides in a good answer, and that no secret
// comes out. The source that uses it is tested on its own.
import { readFileSync } from 'node:fs';
import { FEATURES, type Json, type JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { EgressResponse } from '@erp/egress';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { callConnector } from '../../../src/connectors/index.ts';
import { ConnectorInputError, getConnector } from '../../../src/connectors/registry.ts';
import {
  DOCUMENTS,
  MONDAY_HOST,
  MONDAY_VERSION,
  monday,
  mondayOperations,
} from '../../../src/connectors/types/monday.ts';
import type { IntakeSource } from '../../../src/intake/sources/index.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  BOARDS,
  DOCUMENTS as FAKE_DOCUMENTS,
  MONDAY_TOKEN,
  type MondayError,
  type MondayWorld,
  mondayFake,
  mondayWorld,
} from './fakes/monday.ts';
import {
  badRequest,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type SourceFake,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const fake: SourceFake = { ...mondayFake, objects: [], notices: [] };

/** The kit starts a connection for a source; this one is never asked anything. */
const none = async () => ({ ok: false as const, code: 'not_found' as const });
const nobody: IntakeSource = {
  key: 'monday',
  feature: 'intake.monday',
  connectors: ['monday'],
  kind: 'sheet',
  operations: [],
  params: [],
  pace: { minIntervalMs: 0, pageSize: 500, maxCalls: 1, timeoutMs: 10_000 },
  account: none,
  objects: none,
  fields: none,
  read: none,
};

let s: StartedSource;
let world: MondayWorld;
beforeAll(prepareKit, 60_000);
async function start(of: SourceFake = fake): Promise<void> {
  s = await startSource(nobody, of);
  world = s.world as MondayWorld;
}
beforeEach(() => start());
afterEach(() => s.close());

const call = (operation: string, input: JsonObject = {}, features = s.features) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    source: 'import',
    features,
  });

// biome-ignore lint/suspicious/noExplicitAny: an output is looked into by hand in every test
type Output = Record<string, any>;
/** The output of a call that must work. */
async function output(operation: string, input: JsonObject = {}): Promise<Output> {
  const answer = await call(operation, input);
  if (!answer.ok) throw new Error(`${operation} answers ${answer.code}`);
  return answer.output;
}
const idsIn = (rows: readonly JsonObject[]): Json[] => rows.map((row) => row.id ?? null);

const operationOf = (key: string) => {
  const found = monday.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: MONDAY_HOST, settings: {} };
const bodyOf = (operation: string, input: JsonObject): string => {
  const { body } = operationOf(operation).build(view, input);
  if (typeof body !== 'string') throw new Error('no text was sent');
  return body;
};

type DocumentName = keyof typeof DOCUMENTS;
/** Which text the last request held, and the values beside it. */
function asked(): { document: DocumentName | undefined; variables: JsonObject } {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  const { query, variables } = JSON.parse(got.body);
  const names = Object.keys(DOCUMENTS) as DocumentName[];
  return { document: names.find((name) => DOCUMENTS[name] === query), variables };
}

// ---------- an answer read without the gate, for the long tables ----------

const TOKENS: ReadonlySet<string> = new Set([MONDAY_TOKEN]);
/** What the made-up vendor says to an operation. */
async function saidTo(operation: string, input: JsonObject, by = mondayWorld()) {
  const req: RecordedRequest = {
    method: 'POST',
    path: '/v2',
    url: '/v2',
    query: {},
    headers: {
      host: MONDAY_HOST,
      authorization: MONDAY_TOKEN,
      'api-version': MONDAY_VERSION,
      'content-type': 'application/json',
    },
    body: bodyOf(operation, input),
  };
  const reply = await by.answer(req, TOKENS);
  if ('hang' in reply || reply.status !== 200) throw new Error(`${operation} is refused`);
  return { headers: reply.headers ?? {}, body: JSON.parse(String(reply.body)) as Output };
}
const responseOf = (
  body: Json | Uint8Array,
  headers: Record<string, string> = {},
  status = 200,
): EgressResponse => ({
  status,
  headers,
  body: body instanceof Uint8Array ? body : new TextEncoder().encode(JSON.stringify(body)),
  ms: 1,
  address: '127.0.0.1',
  call: { method: 'POST', host: MONDAY_HOST, path: '/v2' },
});
const readBy = (
  operation: string,
  body: Json | Uint8Array,
  headers: Record<string, string> = {},
  status = 200,
) => operationOf(operation).read(responseOf(body, headers, status));

/** The vendor answers this and nothing else. */
const says =
  (body: Json, status = 200): Fault =>
  () => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const ORDERS = { board: BOARDS.orders, limit: 500, columns: ['ref'] };
const SUPPORT = { board: BOARDS.support, limit: 100, columns: ['text'] };
const PROJECTS = {
  board: BOARDS.projects,
  limit: 100,
  columns: ['status', 'numbers'],
  all_levels: true,
};
const JOBS = { board: BOARDS.jobs, child: BOARDS.jobsChild, limit: 100, columns: ['status'] };
const TASKS = { ids: ['8610000001', '8610000004'], child: BOARDS.jobsChild, columns: ['status'] };

/** A good input for every text, none of whose answers has a next page. */
const ALL: readonly [operation: string, input: JsonObject, document: DocumentName][] = [
  ['import_objects', { limit: 100, page: 1 }, 'objects'],
  ['import_objects', { limit: 100, page: 2 }, 'objects_next'],
  ['import_fields', { board: BOARDS.jobs }, 'fields'],
  ['import_fields', { board: BOARDS.jobsChild, parent: BOARDS.jobs }, 'fields_child'],
  ['import_page', SUPPORT, 'page'],
  ['import_page', PROJECTS, 'page_levels'],
  ['import_page', { ...SUPPORT, group: 'closed' }, 'page_group'],
  ['import_children', JOBS, 'children'],
  ['import_children', { ...JOBS, group: 'topics' }, 'children_group'],
  ['import_items', TASKS, 'items'],
  ['import_users', { limit: 1_000, page: 1 }, 'users'],
  ['import_users', { limit: 300, page: 2 }, 'users_next'],
  ['import_account', {}, 'account'],
  ['current_user', {}, 'account'],
];
/** Those that name a board, with the member of the answer it stands in. */
const WITH_BOARD = ALL.filter(([, , document]) => /^(fields|page|children)/.test(document));
const PAGED = ALL.filter(([, , document]) => /^(page|children)/.test(document));
const CHILDREN = ALL.filter(([, , document]) => document.startsWith('children'));
const GROUPED = ALL.filter(([, , document]) => document.endsWith('_group'));

describe('registered', () => {
  it('with the fixed host, the token as its only secret and the eight operations that read', () => {
    expect(getConnector('monday')).toBe(monday);
    expect(monday.hosts).toEqual({ fixed: ['api.monday.com'] });
    expect(monday.settings).toEqual([]);
    expect(monday.secrets.map((secret) => secret.name)).toEqual(['token']);
    expect(monday.oauth).toBeUndefined();
    expect(monday.operations.map((o) => o.key)).toEqual([
      'import_objects',
      'import_fields',
      'import_page',
      'import_children',
      'import_items',
      'import_users',
      'import_account',
      'current_user',
    ]);
    for (const operation of monday.operations) {
      expect(operation.output).toEqual([]);
      expect(operation).not.toHaveProperty('rows');
      expect(operation).not.toHaveProperty('raw');
    }
    expect(monday.test).toMatchObject({ operation: 'current_user', input: {} });
    expect([199, 200, 204, 301, 401].map((status) => monday.test?.ok?.(status))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it('its feature is off: known, granted to nobody, and without it nothing is called', async () => {
    const [feature, ...more] = FEATURES.filter((f) => f.key === 'intake.monday');
    expect(more).toEqual([]);
    expect(feature?.description).toMatch(/never writing; off unless granted$/);
    expect(monday.feature).toBe('intake.monday');
    const without = s.features.filter((key) => key !== 'intake.monday');
    expect(await call('current_user', {}, without)).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(s.handed).toEqual([]);
  });

  it('every label it names has a text', () => {
    const file = new URL('../../../../i18n/locales/en.json', import.meta.url);
    const { connectors } = JSON.parse(readFileSync(file, 'utf8'));
    const keys = [
      monday.nameKey,
      ...monday.secrets.map((secret) => secret.labelKey),
      ...monday.operations.flatMap((o) => [o.labelKey, ...o.input.map((f) => f.labelKey)]),
    ];
    for (const key of keys) {
      const [space, path = ''] = key.split(':');
      expect(space).toBe('connectors');
      const text = path.split('.').reduce((at, name) => at?.[name], connectors);
      expect(text, key).toMatch(/\S/);
    }
  });

  it('sends one pinned version, never one that takes signed-in tokens only', async () => {
    expect(MONDAY_VERSION).toMatch(/^20\d\d-(01|04|07|10)$/);
    expect(MONDAY_VERSION < '2027-04').toBe(true);
    await output('current_user');
    expect(s.requests[0]?.headers['api-version']).toBe(MONDAY_VERSION);
  });

  it('the same operations serve another header, and only that changes', () => {
    const header = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
    const others = mondayOperations({ host: 'other.example.com', header });
    expect(others.map((o) => o.key)).toEqual(monday.operations.map((o) => o.key));
    for (const [operation, input] of ALL) {
      const mine = operationOf(operation).build(view, input);
      expect(others.find((o) => o.key === operation)?.build(view, input)).toEqual({
        ...mine,
        url: 'https://other.example.com/v2',
        headers: { ...mine.headers, ...header },
      });
    }
  });
});

// ---------- the documents ----------

/** Mulberry32, so that a failure can be made again. */
const randomFrom = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};
const MUTATION = '1]) { id } } mutation { delete_board(board_id: 1) { id } } #';
const HOSTILE = [
  MUTATION,
  `"${MUTATION}`,
  `\\"${MUTATION}`,
  `"""${MUTATION}"""`,
  `\n${MUTATION}\n`,
  '$' + '{MUTATION}',
  '$board',
  '","query":"mutation { x }","a":"',
  '{{secret:token}}',
  'a {{ b',
  'x\r\nx-sent-by: attacker',
  'x\u0000y',
  '\ud800',
  '../../v3',
  'https://foreign.example.com/v2',
  '__proto__',
  '7100000001 ',
  '7100000001\n',
  '007',
  '0',
  '12e3',
];

describe('documents', () => {
  const declaredIn = (text: string): string[] =>
    [...(/^query \(([^)]*)\)/.exec(text)?.[1] ?? '').matchAll(/\$(\w+):/g)].map((m) => m[1] ?? '');
  const [{ allows }] = mondayFake.posts as [(typeof mondayFake.posts)[number]];

  it('are the texts that were parsed and validated, and none of them changes anything', () => {
    expect(DOCUMENTS).toEqual(FAKE_DOCUMENTS);
    for (const text of Object.values(DOCUMENTS)) {
      expect(text).toMatch(/^query /);
      expect(text).not.toMatch(/mutation|subscription/i);
      // Every one asks who is there, so that a board is believed gone only beside a live account.
      expect(text).toMatch(/\{ me \{ id /);
    }
  });

  it('are what is sent, each for its inputs, with one header of the token and within the limits', () => {
    for (const [operation, input, document] of ALL) {
      const { method, url, headers, body, policy, ...more } = operationOf(operation).build(
        view,
        input,
      );
      expect([method, url, more]).toEqual(['POST', 'https://api.monday.com/v2', {}]);
      expect(headers).toEqual({
        'content-type': 'application/json',
        'api-version': MONDAY_VERSION,
        authorization: '{{secret:token}}',
      });
      expect(policy).toEqual({ timeoutMs: 10_000, maxResponseBytes: 4_194_304 });
      expect(JSON.parse(String(body)).query, document).toBe(DOCUMENTS[document]);
      expect(allows(String(body))).toBe(true);
    }
    expect(new Set(ALL.map(([, , document]) => document)).size).toBe(Object.keys(DOCUMENTS).length);
  });

  it('20,000 inputs: a text of the set with the variables it declares, or nothing', () => {
    const random = randomFrom(40_286);
    const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)] as T;
    const texts = Object.values(DOCUMENTS) as string[];
    const operations = monday.operations.filter(({ key }) => key.startsWith('import_'));
    const samples = [...Object.values(fake.inputs).flat(), ...ALL.map(([, input]) => input)];
    const names = [...new Set(samples.flatMap((input) => Object.keys(input)))];
    const strange = ['url', 'host', 'query', 'variables', 'operationName', 'order_by', '__proto__'];
    const values: Json[] = [
      ...samples.flatMap((input) => Object.values(input) as Json[]),
      ...HOSTILE,
      ...HOSTILE.map((text) => [text]),
      ...[null, true, false, 0, -1, 1.5, 1e21, 501, '', 'a'.repeat(3_000), [], {}, [['1']]],
      ['1', 1],
      [null],
      { toString: 'x', length: 1, 0: '1' },
    ];
    const wrong: string[] = [];
    const reached = new Set<string>();
    let [built, refused] = [0, 0];
    for (let n = 0; n < 20_000; n += 1) {
      const { key, build } = pick(operations);
      const good = ALL.filter(([operation]) => operation === key).map(([, input]) => input);
      const input: JsonObject = random() < 0.8 ? { ...pick(good) } : {};
      const changes = Math.floor(random() * 3);
      for (let i = 0; i < changes; i += 1) {
        Object.defineProperty(input, pick([...names, ...names, ...strange]), {
          value: pick(values),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      const said = `${key} ${JSON.stringify(input)}`;
      try {
        const request = build(view, input);
        built += 1;
        const body = String(request.body);
        const sent = JSON.parse(body);
        const { query, variables } = sent;
        reached.add(query);
        const declared = declaredIn(query);
        const fine =
          Object.keys(sent).join() === 'query,variables' &&
          texts.includes(query) &&
          Object.keys(variables).every((name) => declared.includes(name)) &&
          allows(body) &&
          !body.includes('{{') &&
          badRequest(fake, { ...request, body, headers: { ...request.headers } }) === null;
        if (!fine) wrong.push(said);
      } catch (error) {
        refused += 1;
        if (!(error instanceof ConnectorInputError)) wrong.push(`${said}: ${error}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(built).toBeGreaterThan(5_000);
    expect(refused).toBeGreaterThan(5_000);
    // `account` too: every text was sent by some of them.
    expect(reached.size).toBe(texts.length);
  });

  it('text the vendor made goes out and comes back as it is, in a variable', async () => {
    const strange = [MUTATION, 'x'.repeat(3_000), '%22"\\ {"a":[1]} å 李 \n', '\ud800', '{ {'];
    for (const cursor of strange) {
      const { query, variables } = JSON.parse(bodyOf('import_page', { ...SUPPORT, cursor }));
      expect(query).toBe(DOCUMENTS.page);
      expect(variables).toEqual({ ...SUPPORT, cursor });
      s.fault = faults.edit(fake, { next: cursor });
      expect((await output('import_page', SUPPORT)).next).toBe(cursor);
    }
    const named = JSON.parse(
      bodyOf('import_page', { ...SUPPORT, group: MUTATION, columns: ['"]'] }),
    );
    expect(named).toEqual({
      query: DOCUMENTS.page_group,
      variables: { ...SUPPORT, group: MUTATION, columns: ['"]'] },
    });
  });
});

// ---------- the operations ----------

describe('import_objects', () => {
  it('gives the boards of both kinds, and from page 2 the ids of the page before', async () => {
    const first = await output('import_objects', { limit: 100, page: 1 });
    expect(asked()).toEqual({ document: 'objects', variables: { limit: 100, page: 1 } });
    expect(s.requests[0]).toMatchObject({ method: 'POST', url: '/v2' });
    expect(s.requests[0]?.headers.authorization).toBe(MONDAY_TOKEN);
    expect(Object.keys(first)).toEqual(['rows']);
    expect(first.rows).toHaveLength(100);
    expect(first.rows.find((row: JsonObject) => row.id === BOARDS.projects)).toEqual({
      id: BOARDS.projects,
      name: 'Projects',
      type: 'board',
      hierarchy_type: 'multi_level',
      items_count: 6,
      columns: [
        { id: 'subitems', title: 'Subitems', settings: { boardIds: [Number(BOARDS.projects)] } },
      ],
    });
    const second = await output('import_objects', { limit: 100, page: 2 });
    expect(asked()).toEqual({
      document: 'objects_next',
      variables: { limit: 100, page: 2, before: 1 },
    });
    expect(second.rows.length).toBeGreaterThan(0);
    expect(second.before).toEqual(idsIn(first.rows));
  });

  it('an empty page is an empty list, before too', async () => {
    const third = await output('import_objects', { limit: 100, page: 3 });
    expect(third.rows).toEqual([]);
    expect(third.before.length).toBeGreaterThan(0);
    expect(await output('import_objects', { limit: 100, page: 9 })).toEqual({
      rows: [],
      before: [],
    });
  });
});

describe('import_fields', () => {
  it('gives a board with its groups and columns, settings and rollup', async () => {
    const { board, ...more } = await output('import_fields', { board: BOARDS.projects });
    expect(asked()).toEqual({ document: 'fields', variables: { board: BOARDS.projects } });
    expect(more).toEqual({});
    expect(board).toMatchObject({
      id: BOARDS.projects,
      name: 'Projects',
      state: 'active',
      hierarchy_type: 'multi_level',
      groups: [
        { id: 'topics', title: 'Now' },
        { id: 'next', title: 'Next' },
      ],
    });
    const columns = new Map(board.columns.map((one: JsonObject) => [one.id, one]));
    expect(columns.get('numbers')).toEqual({
      id: 'numbers',
      title: 'Cost',
      type: 'numbers',
      archived: false,
      settings: {},
      capabilities: { calculated: { function: 'SUM' } },
    });
  });

  it('gives beside a board of subitems the subtasks column of its parent', async () => {
    const input = { board: BOARDS.jobsChild, parent: BOARDS.jobs };
    const { board, parent } = await output('import_fields', input);
    expect(asked()).toEqual({ document: 'fields_child', variables: input });
    expect([board.id, board.type]).toEqual([BOARDS.jobsChild, 'sub_items_board']);
    expect(parent).toEqual({
      id: BOARDS.jobs,
      state: 'active',
      subtasks: [{ id: 'subitems', settings: { boardIds: [Number(BOARDS.jobsChild)] } }],
    });
  });
});

describe('import_page', () => {
  it('reads a long board to its end, each row once, and the board with every page', async () => {
    const seen: Json[] = [];
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const got = await output('import_page', { ...ORDERS, cursor });
      const names = ['board', 'rows', 'next', 'cost', 'budget', 'left', 'resetMs'];
      expect(Object.keys(got)).toEqual(names);
      expect(got.board).toEqual({
        id: BOARDS.orders,
        state: 'active',
        type: 'board',
        hierarchy_type: 'classic',
        items_count: 1_640,
        groups: [{ id: 'topics' }, { id: 'done' }],
        columns: [
          { id: 'name', type: 'name', archived: false },
          { id: 'ref', type: 'text', archived: false },
        ],
      });
      expect([got.cost, got.budget]).toEqual([5_010, 10_000_000]);
      expect(asked()).toEqual({
        document: 'page',
        variables: { ...ORDERS, ...(cursor !== null && { cursor }) },
      });
      sizes.push(got.rows.length);
      seen.push(...idsIn(got.rows));
      cursor = got.next;
    } while (cursor !== null);
    expect(sizes).toEqual([500, 500, 500, 140]);
    expect(new Set(seen).size).toBe(1_640);
  });

  it('gives rows as they come, with the columns that were asked for', async () => {
    const { rows } = await output('import_page', { ...ORDERS, limit: 1 });
    expect(rows).toEqual([
      {
        id: '8100000001',
        name: 'Order 1',
        created_at: '2026-03-02T08:01:05Z',
        updated_at: '2026-03-02T08:31:05Z',
        board: { id: BOARDS.orders },
        group: { id: 'topics', title: 'Open' },
        parent_item: null,
        column_values: [{ id: 'ref', type: 'text', text: 'R-1' }],
      },
    ]);
  });

  it('with all_levels gives every level and what is calculated; without it the top only', async () => {
    const { all_levels, ...top } = PROJECTS;
    const all = await output('import_page', PROJECTS);
    expect(asked()).toEqual({ document: 'page_levels', variables: top });
    expect(all.rows).toHaveLength(6);
    const [house] = all.rows;
    expect(house.column_values.map((one: JsonObject) => [one.id, one.is_leaf])).toEqual([
      ['status', false],
      ['numbers', false],
    ]);
    for (const input of [top, { ...top, all_levels: false }, { ...top, all_levels: null }]) {
      const { rows } = await output('import_page', input);
      expect(asked().document).toBe('page');
      expect(idsIn(rows)).toEqual(['8500000001', '8500000006']);
    }
    expect(all_levels).toBe(true);
    // Beside the rows stands which columns are calculated: a sum looks like a value typed in.
    const rollups = (of: Output) =>
      of.board.columns.map((one: Output) => [one.id, one.capabilities?.calculated?.function]);
    expect(rollups(all)).toEqual([
      ['name', undefined],
      ['subitems', undefined],
      ['status', 'COUNT_KEYS'],
      ['numbers', 'SUM'],
      ['date', 'MAX'],
      ['timeline', 'MIN_MAX'],
      ['status_1', 'NONE'],
      ['text', undefined],
    ]);
    expect(all.board.columns[0].capabilities).toEqual({ calculated: null });
    const { board } = await output('import_page', top);
    expect(board.columns[0]).not.toHaveProperty('capabilities');
  });

  it('with a group reads that one to its end, by a cursor of its own', async () => {
    const some = { ...SUPPORT, limit: 5, group: 'group_mk1' };
    const first = await output('import_page', some);
    expect(asked()).toEqual({ document: 'page_group', variables: some });
    const last = await output('import_page', { ...some, cursor: first.next });
    expect([first.rows.length, last.rows.length, last.next]).toEqual([5, 3, null]);
    for (const row of [...first.rows, ...last.rows]) expect(row.group.id).toBe('group_mk1');
    expect(first.board).not.toHaveProperty('one');
    expect(first.board.columns).toHaveLength(2);
    // The source compares it: a page of another group may have no row to tell.
    expect([first.group, last.group]).toEqual(['group_mk1', 'group_mk1']);
    world.switches.rewrite = (body) => {
      const { data, ...more } = structuredClone(body) as Output;
      data.boards[0].one[0] = { id: 'another', items_page: { cursor: null, items: [] } };
      return { data, ...more };
    };
    expect(await output('import_page', some)).toMatchObject({ group: 'another', rows: [] });
    expect(await output('import_children', { ...JOBS, group: 'topics' })).toMatchObject({
      group: 'another',
      parents: [],
    });
  });

  it('a cursor the vendor no longer takes is cursor_expired, and only then', async () => {
    const { next } = await output('import_page', ORDERS);
    expect(await output('import_page', { ...ORDERS, cursor: 'bm90LW1pbmU=' })).toEqual({
      error: 'refused',
    });
    world.clock.advance(60 * 60_000);
    expect(await output('import_page', { ...ORDERS, cursor: next })).toEqual({
      error: 'cursor_expired',
    });
  });
});

describe('import_children', () => {
  it('gives parents with their subitems and ids, and both boards', async () => {
    const got = await output('import_children', JOBS);
    expect(asked()).toEqual({ document: 'children', variables: JOBS });
    const names = ['board', 'child', 'parents', 'next', 'cost', 'budget', 'left', 'resetMs'];
    expect(Object.keys(got)).toEqual(names);
    expect(got.board).toEqual({
      id: BOARDS.jobs,
      state: 'active',
      type: 'board',
      hierarchy_type: 'classic',
      items_count: 12,
      groups: [{ id: 'topics' }],
      subtasks: [{ id: 'subitems', settings: { boardIds: [Number(BOARDS.jobsChild)] } }],
    });
    expect(got.child).toEqual({
      id: BOARDS.jobsChild,
      state: 'active',
      columns: [
        { id: 'name', type: 'name', archived: false },
        { id: 'status', type: 'status', archived: false },
        { id: 'date0', type: 'date', archived: false },
      ],
    });
    expect(got.parents).toHaveLength(12);
    const [first, second] = got.parents;
    expect(first).toMatchObject({
      id: '8600000001',
      board: BOARDS.jobs,
      createdAt: '2026-03-02T11:20:05Z',
      updatedAt: '2026-03-02T11:50:05Z',
      ids: ['8610000001', '8610000002', '8610000003'],
    });
    expect(Object.keys(first)).toEqual(['id', 'board', 'createdAt', 'updatedAt', 'ids', 'rows']);
    expect(idsIn(first.rows)).toEqual(first.ids);
    expect(first.rows[0].board).toEqual({ id: BOARDS.jobsChild });
    expect([second.ids, second.rows]).toEqual([[], []]);
    expect(got.next).toBeNull();
  });

  it('hands on both the ids and the rows where the vendor cut the list without a word', async () => {
    world.switches.cutSubitems = 25;
    const { parents } = await output('import_children', JOBS);
    expect([parents[2].ids.length, parents[2].rows.length]).toEqual([27, 25]);
  });

  it('with a group, and page by page', async () => {
    const some = { ...JOBS, limit: 7, group: 'topics' };
    const first = await output('import_children', some);
    expect(asked()).toEqual({ document: 'children_group', variables: some });
    const last = await output('import_children', { ...some, cursor: first.next });
    expect(asked().variables).toEqual({ ...some, cursor: first.next });
    expect([first.parents.length, last.parents.length, last.next]).toEqual([7, 5, null]);
    expect(first.board).not.toHaveProperty('one');
  });
});

describe('import_items', () => {
  it('gives items by their ids, and leaves the comparing to the source', async () => {
    const got = await output('import_items', TASKS);
    expect(asked()).toEqual({ document: 'items', variables: TASKS });
    // What is left of the minute stands beside them: this text does not ask what it cost.
    expect(Object.keys(got)).toEqual(['child', 'rows', 'budget', 'left', 'resetMs']);
    expect(got.child).toMatchObject({ id: BOARDS.jobsChild, state: 'active' });
    expect(idsIn(got.rows)).toEqual(TASKS.ids);
    const fewer = await output('import_items', { ...TASKS, ids: ['8610000001', '1'] });
    expect(idsIn(fewer.rows)).toEqual(['8610000001']);
    expect((await output('import_items', { ...TASKS, ids: ['1'] })).rows).toEqual([]);
  });

  it('gives a hundred, not the 25 of the vendor when no limit is said', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => String(8_100_000_001 + i));
    const { rows } = await output('import_items', { ...TASKS, ids, columns: [] });
    expect(rows).toHaveLength(100);
  });
});

describe('import_users', () => {
  it('gives all users, those that left and those not yet there too', async () => {
    const { rows, ...more } = await output('import_users', { limit: 1_000, page: 1 });
    expect(asked()).toEqual({ document: 'users', variables: { limit: 1_000, page: 1 } });
    expect([rows.length, more]).toEqual([512, {}]);
    expect(rows[3]).toEqual({
      id: '5004',
      name: 'Dag Holm',
      email: 'user5004@example.com',
      kind: 'member',
      status: 'INACTIVE',
    });
    expect(rows[4].status).toBe('PENDING');
  });

  it('gives beside a later page the ids of the one before', async () => {
    const first = await output('import_users', { limit: 500, page: 1 });
    const second = await output('import_users', { limit: 500, page: 2 });
    expect(asked()).toEqual({
      document: 'users_next',
      variables: { limit: 500, page: 2, before: 1 },
    });
    expect(second.rows).toHaveLength(12);
    expect(second.before).toEqual(idsIn(first.rows));
    expect(await output('import_users', { limit: 500, page: 4 })).toEqual({ rows: [], before: [] });
  });
});

for (const operation of ['import_account', 'current_user']) {
  describe(operation, () => {
    it('says which account the token is of, with its tier', async () => {
      expect(await output(operation)).toEqual({
        id: '5001',
        name: 'Ada Lindqvist',
        account: { id: '1200345', name: 'Harbour Tools', slug: 'harbour-tools', tier: 'pro' },
      });
      expect(asked()).toEqual({ document: 'account', variables: {} });
    });

    it('takes a missing tier, and never an account without an id', async () => {
      const me = { id: '5001', name: 'Ada', account: { id: '7', name: 'Yard', slug: 'yard' } };
      s.fault = says({ data: { me } });
      expect(await output(operation)).toEqual({ ...me, account: { ...me.account, tier: null } });
      for (const account of [null, {}, { id: null }, { id: 7 }, [], 'x'] as Json[]) {
        s.fault = says({ data: { me: { ...me, account } } });
        expect(await output(operation)).toEqual({ error: 'bad_answer' });
      }
    });

    it('a token the vendor refuses in a good answer is signed_out', async () => {
      s.fault = says({ errors: [{ message: 'Not Authenticated' }] });
      expect(await output(operation)).toEqual({ error: 'signed_out' });
      s.fault = says({ data: { me: null } });
      expect(await output(operation)).toEqual({ error: 'signed_out' });
    });
  });
}

// ---------- what is refused ----------

describe('refuses', () => {
  type Bad = [operation: string, input: JsonObject, path: string];
  const without = (input: JsonObject, name: string): JsonObject =>
    Object.fromEntries(Object.entries(input).filter(([key]) => key !== name));
  const gap = undefined as unknown as Json;
  const IDS: [string, JsonObject, string[]][] = [
    ['import_fields', { board: '1', parent: '2' }, ['board', 'parent']],
    ['import_page', SUPPORT, ['board']],
    ['import_children', JOBS, ['board', 'child']],
    ['import_items', TASKS, ['child']],
  ];
  const NUMBERS: [string, JsonObject, string, number][] = [
    ['import_objects', { limit: 100, page: 1 }, 'limit', 100],
    ['import_objects', { limit: 100, page: 1 }, 'page', 1_000_000],
    ['import_page', SUPPORT, 'limit', 500],
    ['import_children', JOBS, 'limit', 100],
    ['import_users', { limit: 500, page: 1 }, 'limit', 1_000],
    ['import_users', { limit: 500, page: 1 }, 'page', 1_000_000],
  ];
  const LONG = 'a'.repeat(201);
  const BAD: Bad[] = [
    ...IDS.flatMap(([operation, input, names]) =>
      names.flatMap((name) => [
        // A parent may be left out.
        ...(name === 'parent' ? [] : [gap, null]).map(
          (bad): Bad => [operation, { ...input, [name]: bad }, name],
        ),
        ...[...HOSTILE, '', '1'.repeat(20), 7_100_000_001, true, ['1'], { id: '1' }].map(
          (bad): Bad => [operation, { ...input, [name]: bad }, name],
        ),
      ]),
    ),
    ...NUMBERS.flatMap(([operation, input, name, most]) =>
      [gap, null, 0, -1, 1.5, most + 1, Number.NaN, Number.POSITIVE_INFINITY, '5', [5], {}].map(
        (bad): Bad => [operation, { ...input, [name]: bad }, name],
      ),
    ),
    ...(
      [
        ['import_page', SUPPORT],
        ['import_children', JOBS],
        ['import_items', TASKS],
      ] as const
    ).flatMap(([operation, input]) =>
      [
        ...[gap, null, 'text', { 0: 'text', length: 1 }, [''], [LONG], [1], [null], [['text']]],
        ...[['{{secret:token}}'], Array.from({ length: 501 }, (_, i) => `c${i}`), new Array(2)],
      ].map((bad): Bad => [operation, { ...input, columns: bad as Json }, 'columns']),
    ),
    ...[
      ...[gap, null, [], '1', ['0'], ['1', '1 '], [1], [null], [MUTATION], new Array(1)],
      Array.from({ length: 101 }, (_, i) => String(i + 1)),
    ].map((bad): Bad => ['import_items', { ...TASKS, ids: bad as Json }, 'ids']),
    ...(
      [
        ['import_page', SUPPORT],
        ['import_children', JOBS],
      ] as const
    ).flatMap(([operation, input]) => [
      ...['', 'a'.repeat(16_385), '{{secret:token}}', 'a{{b', 5, true, ['a'], { a: 1 }].map(
        (bad): Bad => [operation, { ...input, cursor: bad }, 'cursor'],
      ),
      ...['', LONG, '{{secret:token}}', 5, true, ['a'], {}].map(
        (bad): Bad => [operation, { ...input, group: bad }, 'group'],
      ),
    ]),
    ...['true', 1, 0, '', [], {}].map(
      (bad): Bad => ['import_page', { ...SUPPORT, all_levels: bad }, 'all_levels'],
    ),
    // No text asks for every level of one group.
    ['import_page', { ...PROJECTS, group: 'topics' }, 'group'],
    ...ALL.flatMap(([operation, input]) =>
      [
        'url',
        'host',
        'query',
        'variables',
        'operationName',
        'order_by',
        'query_params',
        'before',
      ].map((name): Bad => [operation, { ...input, [name]: 'x' }, name]),
    ),
    ['import_objects', { limit: 1, page: 1, state: 'all' }, 'state'],
    ['import_items', { ...TASKS, limit: 5 }, 'limit'],
    ['import_account', { board: '1' }, 'board'],
  ];

  it('every bad input with ConnectorInputError, naming the input and not its value', () => {
    expect(BAD.length).toBeGreaterThan(300);
    for (const [operation, input, path] of BAD) {
      const what = `${operation} ${path} ${JSON.stringify(input).slice(0, 300)}`;
      let error: unknown;
      try {
        operationOf(operation).build(view, input);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, what).toBeInstanceOf(ConnectorInputError);
      expect((error as ConnectorInputError).path, what).toBe(path);
      expect((error as ConnectorInputError).code, what).toMatch(/^(invalid|unknown)_[a-z]+$/);
      expect((error as Error).message, what).not.toContain('delete_board');
    }
  });

  it('it before anything is sent: invalid_input, no request and no call record', async () => {
    const seen = new Set<string>();
    for (const [operation, input, path] of BAD) {
      if (seen.has(`${operation} ${path}`)) continue;
      seen.add(`${operation} ${path}`);
      expect(await call(operation, input)).toMatchObject({ ok: false, code: 'invalid_input' });
    }
    expect(seen.size).toBeGreaterThan(50);
    expect(s.handed).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  });

  it('not what is good: null as left out, and every edge of a limit', () => {
    const good: [string, JsonObject][] = [
      ['import_objects', { limit: 1, page: 1_000_000 }],
      ['import_fields', { board: '9'.repeat(19), parent: null }],
      ['import_page', { ...SUPPORT, limit: 500, columns: [], cursor: null, group: null }],
      ['import_page', { ...SUPPORT, limit: 1, cursor: 'a'.repeat(16_384), group: 'a'.repeat(200) }],
      ['import_page', { ...SUPPORT, columns: Array.from({ length: 500 }, (_, i) => `c${i}`) }],
      ['import_items', { ...TASKS, ids: Array.from({ length: 100 }, (_, i) => String(i + 1)) }],
      ['import_users', { limit: 1, page: 2, url: null }],
    ];
    for (const [operation, input] of good) {
      expect(() => operationOf(operation).build(view, input), operation).not.toThrow();
    }
    expect(() => operationOf('import_page').build(view, without(SUPPORT, 'columns'))).toThrow();
  });

  it('to mix up two calls that overlap: each answers as it does alone', async () => {
    // What is left of the minute is another number at every call.
    world.switches.headers = { ratelimit: '"complexityMinute";r=9000000;t=30' };
    const alone: Output[] = [];
    for (const [operation, input] of ALL) alone.push(await output(operation, input));
    // No answer leaves before every question is there; then the last one asked comes first.
    const waiting: (() => void)[] = [];
    s.fault = async (_req, real): Promise<TestReply> => {
      const reply = await real();
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        if (waiting.length === ALL.length) {
          [...waiting].reverse().forEach((go, i) => {
            setTimeout(go, i * 5);
          });
        }
      });
      return reply;
    };
    const together = await Promise.all(ALL.map(([operation, input]) => output(operation, input)));
    expect(waiting).toHaveLength(ALL.length);
    expect(together).toEqual(alone);
  });
});

// ---------- the errors ----------

/** Every code of the vendor's pages, in the words of the fake, and ours for it. */
const CODES: Record<MondayError, string> = {
  Unauthorized: 'signed_out',
  UserUnauthorizedException: 'not_allowed',
  USER_ACCESS_DENIED: 'not_allowed',
  missingRequiredPermissions: 'not_allowed',
  API_VERSION_REQUIRED: 'refused',
  'Bad request': 'refused',
  API_TEMPORARILY_BLOCKED: 'rate_limited',
  ResourceNotFoundException: 'not_found',
  InvalidArgumentException: 'refused',
  CursorExpiredError: 'cursor_expired',
  CursorException: 'refused',
  maxConcurrencyExceeded: 'rate_limited',
  'Rate Limit Exceeded': 'rate_limited',
  COMPLEXITY_BUDGET_EXHAUSTED: 'rate_limited',
  IP_RATE_LIMIT_EXCEEDED: 'rate_limited',
  REQUEST_MAX_COMPLEXITY_EXCEEDED: 'too_large',
  DAILY_LIMIT_EXCEEDED: 'quota_spent',
  FIELD_LIMIT_EXCEEDED: 'field_limit',
};
/** Others the pages or an older version name, and what nobody knows. */
const MORE: Record<string, string> = {
  'Not Authenticated': 'signed_out',
  maxComplexityExceeded: 'too_large',
  'Your ip is restricted': 'not_allowed',
  'Minute limit rate exceeded': 'rate_limited',
  'Concurrency limit exceeded': 'rate_limited',
  SomethingNew: 'bad_answer',
  constructor: 'bad_answer',
  ['__proto__']: 'bad_answer',
  '': 'bad_answer',
};
const outputFor = (code: string): JsonObject =>
  code === 'field_limit' ? { field_limit: true } : { error: code };
const TABLE = [...Object.entries(CODES), ...Object.entries(MORE)].map(
  ([said, code]) => [said, outputFor(code)] as const,
);
/** What must be in no output: the vendor's words, here with a customer's name and the token. */
const WORDS = `Item "Marked Name AB" ${MONDAY_TOKEN}`;

describe('errors', () => {
  it.each(TABLE)('%s, in every form and operation, is %j and nothing else', async (said, want) => {
    const forms = (): JsonObject[] => [
      {
        errors: [
          {
            message: WORDS,
            path: ['boards'],
            extensions: { code: said, error_data: { x: WORDS } },
          },
        ],
      },
      { error_code: said, error_message: WORDS, error_data: { x: WORDS }, status_code: 200 },
      // Some answers have words only.
      { errors: [{ message: said }] },
      { errors: [said] },
    ];
    for (const [operation, input] of ALL) {
      const { body, headers } = await saidTo(operation, input);
      expect(readBy(operation, body, headers)).not.toHaveProperty('error');
      for (const form of forms()) {
        for (const beside of [
          {},
          { data: null },
          { data: [] },
          { data: body.data },
        ] as JsonObject[]) {
          const got = readBy(operation, { ...beside, ...form });
          expect(got, `${operation} ${JSON.stringify(form)}`).toEqual(want);
        }
      }
    }
  });

  it('through the gate, on the first page and on a later one, no row is handed on', async () => {
    const { next } = await output('import_page', ORDERS);
    for (const cursor of [null, next]) {
      for (const [code, ours] of Object.entries(CODES) as [MondayError, string][]) {
        for (const old of [false, true]) {
          for (const withData of [false, true]) {
            world.fail({ code, old, withData, status: 200 });
            expect(await output('import_page', { ...ORDERS, cursor }), code).toEqual(
              outputFor(ours),
            );
          }
        }
      }
    }
  });

  it('an answer in the older form without its code is an error too, never a page or a board gone', async () => {
    const forms: [JsonObject, string][] = [
      [{ error_message: 'Internal server error', status_code: 500 }, 'bad_answer'],
      [{ error_message: WORDS }, 'bad_answer'],
      [{ error_message: null }, 'bad_answer'],
      [{ error: 'x' }, 'bad_answer'],
      [{ error: { code: 'x' } }, 'bad_answer'],
      [{ status_code: 400 }, 'bad_answer'],
      [{ status_code: '503' }, 'bad_answer'],
      [{ error_message: 'Not Authenticated', status_code: 401 }, 'signed_out'],
      [{ error: 'Unauthorized' }, 'signed_out'],
      [{ error_code: null, error_message: 'Daily limit exceeded' }, 'quota_spent'],
    ];
    for (const [operation, input] of ALL) {
      const { body } = await saidTo(operation, input);
      const { me } = body.data;
      for (const [form, error] of forms) {
        for (const data of [body.data, { me, boards: [], child: [] }, undefined]) {
          const said = { ...(data !== undefined && { data }), ...form };
          expect(readBy(operation, said), JSON.stringify(form)).toEqual({ error });
        }
      }
      expect(readBy(operation, { ...body, status_code: 200 })).not.toHaveProperty('error');
    }
    // Beside a list the same members say the same again.
    const errors = [{ extensions: { code: 'FIELD_LIMIT_EXCEEDED' } }];
    const both = { errors, error_message: 'x', status_code: 429 };
    expect(readBy('import_children', both)).toEqual({ field_limit: true });
  });

  it('a hostile answer does not hold the thread: many errors, long headers', async () => {
    const error = { extensions: { code: 'COMPLEXITY_BUDGET_EXHAUSTED' } };
    const errors = new TextEncoder().encode(
      `{"errors":[${Array(70_000).fill(JSON.stringify(error))}]}`,
    );
    expect(errors.byteLength).toBeGreaterThan(3_500_000);
    expect(errors.byteLength).toBeLessThan(4_194_304);
    const { body } = await saidTo('import_page', SUPPORT);
    /** CPU time, the shortest of five. */
    const cpuMs = (work: () => void): number =>
      Math.min(
        ...Array.from({ length: 5 }, () => {
          const from = process.cpuUsage();
          work();
          const { user, system } = process.cpuUsage(from);
          return (user + system) / 1_000;
        }),
      );
    const blanks = ' '.repeat(15_000);
    for (const header of [
      `"complexityMinute"${blanks}x;r=1`,
      `"complexityMinute";r=1${blanks}x`,
      `${blanks}${';'.repeat(1_000)}`,
      '"complexityMinute";r=1,'.repeat(600),
      `"complexityMinute";${'r=1;'.repeat(3_500)}`,
    ]) {
      const headers = { ratelimit: header, 'ratelimit-policy': header };
      expect(readBy('import_page', errors, headers)).toEqual({ error: 'rate_limited' });
      expect(cpuMs(() => readBy('import_page', errors, headers))).toBeLessThan(1_500);
      expect(cpuMs(() => readBy('import_page', body, headers))).toBeLessThan(50);
    }
  });

  it('of several the first of our order counts, wherever it stands', () => {
    const inOrder = [
      'Unauthorized',
      'USER_ACCESS_DENIED',
      'DAILY_LIMIT_EXCEEDED',
      'IP_RATE_LIMIT_EXCEEDED',
      'REQUEST_MAX_COMPLEXITY_EXCEEDED',
      'CursorExpiredError',
      'ResourceNotFoundException',
      'InvalidArgumentException',
      'SomethingNew',
      'FIELD_LIMIT_EXCEEDED',
    ];
    const table = new Map<string, JsonObject>(TABLE);
    const error = (code: string) => ({ message: 'x', extensions: { code } });
    inOrder.forEach((first, i) => {
      for (const second of inOrder.slice(i)) {
        const want = table.get(first);
        for (const pair of [
          [first, second],
          [second, first],
        ]) {
          expect(readBy('import_page', { errors: pair.map(error) }), pair.join()).toEqual(want);
        }
        const mixed = { error_code: second, errors: [error(first)] };
        expect(readBy('import_page', mixed)).toEqual(want);
      }
    });
  });

  it('a list of errors that is no list, or empty, is an error nobody knows', async () => {
    const { body } = await saidTo('import_page', SUPPORT);
    for (const errors of [[], null, {}, 'x', 5, [null], [{}], [[]], [{ extensions: null }]]) {
      expect(readBy('import_page', { ...body, errors } as Json), JSON.stringify(errors)).toEqual({
        error: 'bad_answer',
      });
    }
    const many = [...Array<string>(150_000).fill('x'), 'Unauthorized'];
    expect(readBy('import_page', { errors: many })).toEqual({ error: 'signed_out' });
    // A warning is none.
    const extensions = { request_id: 'r', warnings: [{ code: 'API_VERSION_REQUIRED_SOON' }] };
    expect(readBy('import_page', { ...body, extensions }).rows).toHaveLength(24);
  });

  it('a budget that is spent is waited for; one that no query of this size fits is too_large', async () => {
    const code = 'COMPLEXITY_BUDGET_EXHAUSTED';
    world.switches.forms = { [code]: 200 };
    world.switches.budget = 1_000;
    const dear = { ...SUPPORT, limit: 100 };
    // As the vendor's page says it: the rest drops to 0, so nobody can tell the two apart.
    expect(await output('import_page', dear)).toEqual({ error: 'rate_limited' });
    world.switches.budgetLeftShown = true;
    expect(await output('import_page', dear)).toEqual({ error: 'too_large' });
    // Now part of it is really spent.
    expect((await output('import_page', { ...SUPPORT, limit: 50 })).rows).toHaveLength(24);
    expect(await output('import_page', dear)).toEqual({ error: 'rate_limited' });
  });

  it.each([
    ['nine tenths', '"complexityMinute";r=900', '"complexityMinute";q=1000;w=60', 'too_large'],
    ['less', '"complexityMinute";r=899', '"complexityMinute";q=1000;w=60', 'rate_limited'],
    ['no budget said', '"complexityMinute";r=900', '', 'rate_limited'],
    ['no rest said', '', '"complexityMinute";q=1000', 'rate_limited'],
    ['a budget of 0', '"complexityMinute";r=0', '"complexityMinute";q=0', 'rate_limited'],
    ['odd numbers', '"complexityMinute";r=many', '"complexityMinute";q=1000', 'rate_limited'],
    ['another limit', '"minuteRate";r=1000', '"minuteRate";q=1000', 'rate_limited'],
  ])('the budget by its headers: %s', (_what, ratelimit, policy, error) => {
    const body = { errors: [{ extensions: { code: 'COMPLEXITY_BUDGET_EXHAUSTED' } }] };
    const headers = { ratelimit, 'ratelimit-policy': policy };
    expect(readBy('import_page', body, headers)).toEqual({ error });
  });

  it('the limit of a field gives no rows, though the vendor sent some', async () => {
    world.switches.parentsAtOnce = 2;
    expect(await output('import_children', JOBS)).toEqual({ field_limit: true });
    expect((await output('import_children', { ...JOBS, limit: 2 })).parents).toHaveLength(2);
  });

  it('an error in one cell refuses the page', async () => {
    const path = ['boards', 0, 'items_page', 'items', 3, 'column_values', 0, 'text'];
    for (const [code, error] of [
      ['ColumnValueBroken', 'bad_answer'],
      ['missingRequiredPermissions', 'not_allowed'],
    ] as const) {
      world.switches.rewrite = (body) => {
        const { data } = structuredClone(body) as Output;
        data.boards[0].items_page.items[3].column_values[0].text = null;
        return { data, errors: [{ message: WORDS, path, extensions: { code } }] };
      };
      expect(await output('import_page', SUPPORT)).toEqual({ error });
    }
  });

  it('as an HTTP status only the status is seen, and our code stands beside it for later', async () => {
    for (const [code, status, detail] of [
      ['DAILY_LIMIT_EXCEEDED', 429, { error: 'quota_spent' }],
      ['COMPLEXITY_BUDGET_EXHAUSTED', 429, { error: 'rate_limited' }],
      ['FIELD_LIMIT_EXCEEDED', 429, { field_limit: true }],
      ['Unauthorized', 401, { error: 'signed_out' }],
      ['CursorExpiredError', 400, { error: 'cursor_expired' }],
    ] as const) {
      world.fail({ code, status });
      const got = await call('import_page', SUPPORT);
      expect(got).toMatchObject({ ok: false, code: `http_${status}`, status, detail });
    }
    s.fault = says({ errors: [{ message: WORDS, extensions: { code: WORDS } }] }, 400);
    expect(await call('import_page', SUPPORT)).not.toHaveProperty('detail');
    s.fault = () => ({ status: 502, body: '<html>' });
    expect(await call('import_page', SUPPORT)).not.toHaveProperty('detail');
  });
});

// ---------- what is not there ----------

const BAD = { error: 'bad_answer' };
const GONE = { error: 'not_found' };

describe('no board', () => {
  /** The answer with another value at a place; `undefined` takes the member away. */
  async function changed(
    operation: string,
    input: JsonObject,
    path: readonly (string | number)[],
    value: Json | undefined,
  ) {
    const { body, headers } = await saidTo(operation, input);
    let at: Output = body.data;
    for (const name of path.slice(0, -1)) at = at[name];
    const last = path.at(-1) as string;
    if (!Object.hasOwn(at, last)) throw new Error(`${operation} has no ${path.join('.')}`);
    if (value === undefined) delete at[last];
    else at[last] = value;
    return readBy(operation, body, headers);
  }
  const pathTo = (document: string): (string | number)[] =>
    document.endsWith('_group') ? ['boards', 0, 'one', 0] : ['boards', 0];

  it('a list without the board is not_found, and any other absence bad_answer', async () => {
    for (const [operation, input, document] of WITH_BOARD) {
      const { body } = await saidTo(operation, input);
      const [board] = body.data.boards;
      const lists = document.startsWith('children')
        ? ['groups', 'subtasks']
        : ['groups', 'columns'];
      const cases: [(string | number)[], Json | undefined, JsonObject][] = [
        [['boards'], [], GONE],
        ...[undefined, null, [null], [board, board], {}, 'x', [[]]].map(
          (value): [string[], Json | undefined, JsonObject] => [['boards'], value, BAD],
        ),
        ...lists.flatMap((name) =>
          [undefined, null, [null], {}, 'x'].map(
            (value): [(string | number)[], Json | undefined, JsonObject] => [
              ['boards', 0, name],
              value,
              BAD,
            ],
          ),
        ),
      ];
      for (const [path, value, want] of cases) {
        const what = `${document} ${path.join('.')} ${JSON.stringify(value)}`.slice(0, 200);
        expect(await changed(operation, input, path, value), what).toEqual(want);
      }
    }
  });

  it('a page without its items, or one that does not say whether it ends, is bad_answer', async () => {
    for (const [operation, input, document] of PAGED) {
      const at = [...pathTo(document), 'items_page'];
      const cases: [(string | number)[], Json | undefined][] = [
        ...[undefined, null, [], 'x'].map((value): [typeof at, Json | undefined] => [at, value]),
        ...[undefined, null, [null], {}, [1]].map((value): [typeof at, Json | undefined] => [
          [...at, 'items'],
          value,
        ]),
        ...[undefined, '', 5, false, {}, 'a{{b', 'a'.repeat(16_385)].map(
          (value): [typeof at, Json | undefined] => [[...at, 'cursor'], value],
        ),
      ];
      for (const [path, value] of cases) {
        const what = `${document} ${path.join('.')} ${JSON.stringify(value)}`.slice(0, 200);
        expect(await changed(operation, input, path, value), what).toEqual(BAD);
      }
      // The longest cursor is handed on whole; a page without rows that goes on is no end.
      const long = 'å"\\%{'.repeat(3_276);
      expect((await changed(operation, input, [...at, 'cursor'], long)).next).toBe(long);
      const none = await changed(operation, input, [...at, 'items'], []);
      expect(none.rows ?? none.parents).toEqual([]);
      expect(none.next).toBeNull();
    }
  });

  it('a group that is gone is said so; null in its place, or two of them, is bad_answer', async () => {
    for (const [operation, input] of GROUPED) {
      const { body } = await saidTo(operation, input);
      const [{ one, items_page: _none, ...board }] = body.data.boards;
      expect(await changed(operation, input, ['boards', 0, 'one'], [])).toEqual({
        board,
        group_gone: true,
      });
      for (const value of [null, [null], [one[0], one[0]], {}, 'x']) {
        expect(await changed(operation, input, ['boards', 0, 'one'], value)).toEqual(BAD);
      }
      expect(await changed(operation, input, ['boards', 0, 'one'], undefined)).toEqual(BAD);
    }
    world.removeGroup(BOARDS.support, 'closed');
    const got = await output('import_page', { ...SUPPORT, group: 'closed' });
    expect(got).toMatchObject({ group_gone: true, board: { id: BOARDS.support } });
    expect(got).not.toHaveProperty('rows');
    expect(got).not.toHaveProperty('error');
  });

  it('the board of the subitems, and the parent, are held to the same', async () => {
    const named: [string, JsonObject, string, string][] = [
      ...CHILDREN.map(([operation, input]): [string, JsonObject, string, string] => [
        operation,
        input,
        'child',
        'columns',
      ]),
      ['import_items', TASKS, 'child', 'columns'],
      ['import_fields', { board: BOARDS.jobsChild, parent: BOARDS.jobs }, 'parent', 'subtasks'],
    ];
    for (const [operation, input, name, list] of named) {
      expect(await changed(operation, input, [name], [])).toEqual(GONE);
      for (const value of [null, [null], [{}, {}], {}]) {
        expect(await changed(operation, input, [name], value)).toEqual(BAD);
      }
      for (const value of [undefined, null, [null]]) {
        expect(await changed(operation, input, [name, 0, list], value)).toEqual(BAD);
      }
    }
    for (const [operation, input] of [...CHILDREN, ['import_items', TASKS] as const]) {
      expect(await changed(operation, input, ['child'], undefined)).toEqual(BAD);
    }
  });

  it('subitems that are null without an error, or ids that are missing, are bad_answer', async () => {
    const at = ['boards', 0, 'items_page', 'items', 0];
    for (const value of [undefined, null, [null], {}, 'x']) {
      expect(await changed('import_children', JOBS, [...at, 'subitems'], value)).toEqual(BAD);
      expect(await changed('import_children', JOBS, [...at, 'links'], value)).toEqual(BAD);
      const ids = [...at, 'links', 0, 'subitems_ids'];
      expect(await changed('import_children', JOBS, ids, value)).toEqual(BAD);
    }
    expect(await changed('import_children', JOBS, [...at, 'id'], null)).toEqual(BAD);
    // The board has a column of subitems and the parent no value for it: unknown, never "none".
    for (const subitems of [[], [{ id: '2' }]]) {
      const { body } = await saidTo('import_children', JOBS);
      Object.assign(body.data.boards[0].items_page.items[0], { links: [], subitems });
      const { parents } = readBy('import_children', body) as Output;
      expect([parents[0].ids, parents[0].rows]).toEqual([null, subitems]);
      body.data.boards[0].subtasks = [];
      expect((readBy('import_children', body) as Output).parents[0].ids).toEqual([]);
    }
    // What a row says of its board or its times is the source's to judge.
    const odd = await changed('import_children', JOBS, [...at, 'board'], null);
    expect((odd.parents as JsonObject[])[0]).toMatchObject({ board: null });
    const untimed = await changed('import_children', JOBS, [...at, 'updated_at'], null);
    expect((untimed.parents as JsonObject[])[0]).toMatchObject({ updatedAt: null });
  });

  it('empty lists of boards, users and items are lists; null in them is bad_answer', async () => {
    const lists: [string, JsonObject, string][] = [
      ['import_objects', { limit: 100, page: 2 }, 'boards'],
      ['import_objects', { limit: 100, page: 2 }, 'before'],
      ['import_users', { limit: 300, page: 2 }, 'users'],
      ['import_users', { limit: 300, page: 2 }, 'before'],
      ['import_items', TASKS, 'items'],
    ];
    for (const [operation, input, name] of lists) {
      const empty = await changed(operation, input, [name], []);
      expect(empty[name === 'before' ? 'before' : 'rows'], `${operation} ${name}`).toEqual([]);
      expect(empty).not.toHaveProperty('error');
      for (const value of [null, [null], {}, 'x']) {
        expect(await changed(operation, input, [name], value), `${operation} ${name}`).toEqual(BAD);
      }
      if (name === 'before') continue;
      expect(await changed(operation, input, [name], undefined)).toEqual(BAD);
    }
  });

  it('no two answers share an object that one of them could change', async () => {
    const gone = await changed('import_page', SUPPORT, ['boards'], []);
    expect(() => Object.assign(gone, { error: 'x' })).toThrow(TypeError);
    expect(await changed('import_fields', { board: BOARDS.jobs }, ['boards'], [])).toEqual(GONE);
  });

  it('without the account beside it nothing is believed, in every operation', async () => {
    for (const [operation, input] of ALL) {
      expect(await changed(operation, input, ['me'], null)).toEqual({ error: 'signed_out' });
      for (const value of [undefined, {}, [], 'x', { id: null }] as (Json | undefined)[]) {
        expect(await changed(operation, input, ['me'], value), operation).toEqual(BAD);
      }
      const empty = { data: { me: null, boards: [], child: [], parent: [], items: [], users: [] } };
      expect(readBy(operation, empty)).toEqual({ error: 'signed_out' });
    }
  });

  it('on a later page too: gone, archived or closed to the person between two pages', async () => {
    for (const vanish of [
      () => world.removeBoard(BOARDS.orders),
      () => world.changeBoard(BOARDS.orders, { state: 'archived' }),
      () => world.changeBoard(BOARDS.orders, { visible: false }),
    ]) {
      await s.close();
      await start();
      const { next } = await output('import_page', ORDERS);
      vanish();
      expect(await output('import_page', { ...ORDERS, cursor: next })).toEqual(GONE);
      expect(await output('import_fields', { board: BOARDS.orders })).toEqual(GONE);
    }
    expect(await output('import_page', { ...ORDERS, board: '4' })).toEqual(GONE);
  });

  it('an empty 204 or 304 is said to be empty; nothing else that cannot be read throws', async () => {
    const levels = `{"data":${'['.repeat(10_000)}${']'.repeat(10_000)}}`;
    const bytes = (text: string) => new TextEncoder().encode(text);
    for (const [operation, input] of ALL) {
      for (const status of [204, 304]) {
        expect(readBy(operation, bytes(''), {}, status)).toEqual({ empty: true });
      }
      const { body } = await saidTo(operation, input);
      const whole = JSON.stringify(body);
      for (const text of ['', 'null', '[]', '5', '{}', '<html>', levels, whole.slice(0, -9)]) {
        expect(readBy(operation, bytes(text)), `${operation} ${text.slice(0, 20)}`).toEqual(BAD);
      }
      for (const data of [null, [], 'x', {}]) expect(readBy(operation, { data })).toEqual(BAD);
      expect(readBy(operation, Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]))).toEqual(
        BAD,
      );
    }
    s.fault = faults.empty(204);
    expect(await output('import_page', SUPPORT)).toEqual({ empty: true });
  });
});

// ---------- the headers ----------

describe('limits', () => {
  const POLICY =
    '"minuteRate";q=2500;w=60, "concurrency";q=100;qu="concurrent-requests", "complexityMinute";q=10000000;w=60;qu="content-bytes"';
  const wait = async (
    ratelimit: string | null,
    policy: string | null = POLICY,
    of: readonly [string, JsonObject] = ['import_page', SUPPORT],
  ) => {
    const { body } = await saidTo(of[0], of[1]);
    const headers = {
      ...(ratelimit !== null && { ratelimit }),
      ...(policy !== null && { 'ratelimit-policy': policy }),
    };
    const got = readBy(of[0], body, headers);
    // The rows are always there, whatever the headers say.
    expect(got).not.toHaveProperty('error');
    return got.waitMs;
  };

  it('a minute nearly spent is waited for, beside the rows and through the gate', async () => {
    world.switches.calls = 4;
    const first = await output('import_page', SUPPORT);
    expect(first).not.toHaveProperty('waitMs');
    const second = await output('import_page', SUPPORT);
    expect(second.rows).toHaveLength(24);
    // The vendor gives no `t` here: the whole window.
    expect(second.waitMs).toBe(60_000);
    expect((await output('import_children', JOBS)).waitMs).toBe(60_000);
    expect((await output('import_items', TASKS)).waitMs).toBe(60_000);
    expect(await output('import_page', SUPPORT).catch(String)).toMatch(/http_429/);
  });

  it('a group that is gone has the wait too', async () => {
    world.switches.headers = { ratelimit: '"minuteRate";r=0;t=9' };
    const got = await output('import_page', { ...SUPPORT, group: 'never' });
    expect(got).toMatchObject({ group_gone: true, waitMs: 9_000 });
  });

  it('points are nearly spent when a page like this one no longer fits', async () => {
    world.switches.budget = 2_500;
    const input = { ...SUPPORT, limit: 100 };
    expect(await output('import_page', input)).toMatchObject({ cost: 1_010, budget: 2_500 });
    const second = await output('import_page', input);
    expect(second.rows).toHaveLength(24);
    expect(second.waitMs).toBeGreaterThan(50_000);
    expect(second.waitMs).toBeLessThanOrEqual(60_000);
  });

  it.each([
    ['calls, with the time', '"minuteRate";r=0;t=38', 38_000],
    ['calls, a tenth left', '"minuteRate";r=250', undefined],
    ['calls, less than a tenth', '"minuteRate";r=249', 60_000],
    ['points, with the time', '"complexityMinute";r=5;t=12', 12_000],
    ['points, enough left', '"complexityMinute";r=9000000;t=12', undefined],
    ['both: the longer', '"minuteRate";r=1;t=5, "complexityMinute";r=5;t=12', 12_000],
    ['no blanks', '"minuteRate";r=1;t=5,"complexityMinute";r=5;t=12', 12_000],
    ['more than a minute', '"complexityMinute";r=5;t=3600', 60_000],
    ['the window turns now', '"complexityMinute";r=5;t=0', undefined],
    ['a moment instead of a length', '"complexityMinute";r=5;t=1790000000', undefined],
    ['a time that is text', '"minuteRate";r=0;t=soon', undefined],
    ['a negative time', '"minuteRate";r=0;t=-5', undefined],
    ['a rest that is text', '"minuteRate";r=few;t=5', undefined],
    ['a negative rest', '"minuteRate";r=-1;t=5', undefined],
    ['no rest', '"minuteRate";t=5', undefined],
    ['an exponent', '"minuteRate";r=0;t=1e1', undefined],
    ['named twice', '"minuteRate";r=0;t=5, "minuteRate";r=9;t=5', undefined],
    ['without quotes', 'minuteRate;r=0;t=5', undefined],
    ['only the concurrency', '"concurrency";r=0', undefined],
    ['another limit', '"dayRate";r=0;t=5', undefined],
    ['text', 'none left', undefined],
    ['empty', '', undefined],
    ['missing', null, undefined],
  ])('%s: a wait of %s is %s', async (_what, header, waitMs) => {
    expect(await wait(header)).toBe(waitMs);
  });

  it('without `t` the wait is the window of the same limit, and none where that is odd', async () => {
    const spent = '"minuteRate";r=0';
    expect(await wait(spent, '"minuteRate";q=2500;w=20')).toBe(20_000);
    expect(await wait(spent, '"minuteRate";q=2500;w=600')).toBe(60_000);
    for (const policy of [
      '"minuteRate";q=2500',
      '"minuteRate";q=2500;w=soon',
      '"minuteRate";q=2500;w=-1',
      '"minuteRate";q=2500;w=0',
      '"complexityMinute";q=2500;w=20',
      'odd',
      '',
      null,
    ]) {
      expect(await wait(spent, policy), String(policy)).toBeUndefined();
    }
    // Without a quota only a rest of next to nothing counts.
    expect(await wait('"minuteRate";r=2;t=5', null)).toBe(5_000);
    expect(await wait('"minuteRate";r=3;t=5', null)).toBeUndefined();
  });

  it('gives what is left of the points and when they turn, for a next page that is dearer', async () => {
    world.switches.budget = 2_500;
    const input = { ...SUPPORT, limit: 100 };
    const page = await output('import_page', input);
    // A page like this fits once more, one of 200 rows does not.
    expect(page).toMatchObject({ cost: 1_010, budget: 2_500, left: 1_490 });
    expect(page).not.toHaveProperty('waitMs');
    expect(page.resetMs).toBeGreaterThan(50_000);
    expect(page.resetMs).toBeLessThanOrEqual(60_000);
    const parents = await output('import_children', { ...JOBS, limit: 10 });
    expect(parents.left).toBe(1_380);
    expect(parents.resetMs).toBeLessThanOrEqual(page.resetMs);

    const { body } = await saidTo('import_page', SUPPORT);
    const cases: [string, string, JsonObject][] = [
      [
        '"complexityMinute";r=5000;t=12',
        '"complexityMinute";w=60',
        { left: 5_000, resetMs: 12_000 },
      ],
      ['"complexityMinute";r=5000', '"complexityMinute";w=20', { left: 5_000, resetMs: 20_000 }],
      ['"complexityMinute";r=5000;t=900', '', { left: 5_000, resetMs: 60_000 }],
      ['"complexityMinute";r=5000;t=0', '"complexityMinute";w=20', { left: 5_000, resetMs: 0 }],
      ['"complexityMinute";r=5000;t=soon', '"complexityMinute";w=20', { left: 5_000 }],
      ['"complexityMinute";r=5000;t=1790000000', '', { left: 5_000 }],
      ['"complexityMinute";r=5000', '', { left: 5_000 }],
      ['"complexityMinute";r=many;t=12', '', { resetMs: 12_000 }],
      // Each header has its own numbers.
      ['"complexityMinute";w=9', '"complexityMinute";r=7;t=9', {}],
      ['"minuteRate";r=5000;t=12', '"minuteRate";w=60', {}],
      ['', '', {}],
    ];
    for (const [ratelimit, policy, want] of cases) {
      const { board, rows, next, cost, ...more } = readBy('import_page', body, {
        ratelimit,
        'ratelimit-policy': policy,
      });
      expect([rows, next, cost], ratelimit).toEqual([expect.any(Array), null, 1_010]);
      expect(board).toBeDefined();
      expect(more, `${ratelimit} | ${policy}`).toEqual(want);
    }
  });

  it('gives cost and budget where they can be read, and leaves them out where not', async () => {
    const { body, headers } = await saidTo('import_page', SUPPORT);
    expect(readBy('import_page', body, headers)).toMatchObject({ cost: 1_010, budget: 10_000_000 });
    for (const complexity of [null, {}, { query: null }, { query: '5' }, { query: -1 }, 'x']) {
      const data = { ...body.data, complexity };
      const got = readBy('import_page', { data }, headers);
      expect(got.rows).toHaveLength(24);
      expect(got).not.toHaveProperty('cost');
    }
    expect(readBy('import_page', body)).not.toHaveProperty('budget');
  });
});

// ---------- the token ----------

describe('secrets', () => {
  /** One as the vendor's look, and one whose percent-encoded form differs from the plain one. */
  const TOKENS_IN_USE = [MONDAY_TOKEN, 'mo+token/planted=7d20c94be815f36a'];

  it.each(TOKENS_IN_USE)(
    '%s comes out of no operation, though the vendor sends it back',
    async (token) => {
      await s.close();
      await start({
        ...fake,
        entries: [{ connector: 'monday', settings: {}, secrets: { token } }],
      });
      const needles = formsOf('token', token);
      const seen: unknown[] = [];
      const encoded = encodeURIComponent(token);

      // In every name, title, label and cell, and in the headers.
      s.fault = faults.echo(fake, [token]);
      for (const [operation, input] of ALL) {
        const got = await output(operation, input);
        expect(textOf(got), operation).toContain('[secret]');
        expect(got).not.toHaveProperty('error');
        seen.push(got);
      }
      // In the cursor.
      for (const [operation, input] of PAGED) {
        for (const next of [token, encoded, `a ${token} b`]) {
          s.fault = faults.edit(fake, { next });
          const got = await output(operation, input);
          expect(got.next).toContain('[secret]');
          seen.push(got);
        }
      }
      // In the errors of a good answer, as text and as the code.
      for (const [operation, input] of ALL) {
        for (const said of [token, encoded]) {
          const error = { message: said, extensions: { code: said, error_data: { [said]: said } } };
          for (const body of [
            { errors: [error] },
            { error_code: said, error_message: said },
          ] as JsonObject[]) {
            s.fault = says(body);
            const got = await output(operation, input);
            expect(got).toEqual({ error: 'bad_answer' });
            seen.push(got);
            s.fault = says(body, 400);
            seen.push(await call(operation, input));
          }
        }
      }
      // As an input that is refused.
      seen.push(await call('import_fields', { board: token }));

      const records = await recordsOf(s);
      expect(records.calls).toHaveLength(ALL.length * 9 + PAGED.length * 3);
      expect(records.audit?.length).toBeGreaterThan(0);
      expect(foundIn(textOf(seen), needles)).toEqual([]);
      expect(foundIn(textOf(records), needles)).toEqual([]);
    },
  );

  it('the cleaning is the gate’s: read without it, the same answers hold the token', async () => {
    const { body, headers } = await saidTo('import_page', SUPPORT);
    const rows = body.data.boards[0].items_page.items;
    rows[0].name = `x ${MONDAY_TOKEN}`;
    expect(
      foundIn(textOf(readBy('import_page', body, headers)), formsOf('t', MONDAY_TOKEN)),
    ).toEqual(['t (plain)', 't (url-encoded)']);
  });

  it('what is handed to the gate holds the placeholder, in one header and nowhere else', async () => {
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.handed).toHaveLength(ALL.length);
    for (const { headers, url, body } of s.handed) {
      expect(headers).toEqual({
        'content-type': 'application/json',
        'api-version': MONDAY_VERSION,
        authorization: '{{secret:token}}',
      });
      expect(`${url}${body}`).not.toMatch(/secret/);
    }
    for (const request of s.requests) {
      expect(`${request.url}${request.body}`).not.toContain(MONDAY_TOKEN);
      expect(request.headers.authorization).toBe(MONDAY_TOKEN);
    }
    expect(s.badRequests()).toEqual([]);
  });

  it('a token the vendor does not know is its 401', async () => {
    await s.close();
    await start({
      ...fake,
      world: () => {
        const real = fake.world();
        return { ...real, answer: (req) => real.answer(req, new Set(['another token'])) };
      },
    });
    expect(await call('current_user')).toMatchObject({ ok: false, code: 'http_401', status: 401 });
  });
});
