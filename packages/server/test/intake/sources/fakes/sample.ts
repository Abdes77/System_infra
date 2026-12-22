// A made-up vendor, its connectors and the source that reads it: the source that obeys every rule,
// for the kit itself (kit.ts). Three objects: `people`, read by cursor and filtered by time;
// `visits`, read by offset; `orders`, whose changes are read by a mark that also names what is
// gone. It can be connected with a pasted token (`sample`) or signed in (`sample_signin`).
// `sampleWith` makes the same source with one thing changed, for breakers.ts.
import { isDeepStrictEqual } from 'node:util';
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import {
  type ConnectorDef,
  ConnectorInputError,
  type ConnectorOperation,
  defineConnector,
} from '../../../../src/connectors/registry.ts';
import {
  type CallOutcome,
  type Cell,
  cellOf,
  choiceCell,
  defineIntakeSource,
  type IntakeSource,
  isoTime,
  type Outcome,
  type Paged,
  type ReadQuery,
  readAnswer,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceField,
  type SourcePage,
} from '../../../../src/intake/sources/index.ts';
import type { AnswerChange, FakeWorld, SourceFake } from '../kit.ts';

const HOST = 'api.sample.example.test';
export const SAMPLE_API = `https://${HOST}/v1`;
/** A pasted token whose characters JSON and URLs write otherwise. */
const TOKEN = 'smp"Q/7\\x-planted-4b7e91c2';
const TIMEOUT_MS = 2_000;

// ---------- the connectors ----------

const KEY = /^[a-z_]{1,40}$/;
const CURSOR = /^[A-Za-z0-9_-]{1,300}$/;
const ID = /^[A-Za-z0-9]{1,40}$/;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

function checked(input: JsonObject, name: string, pattern: RegExp): string {
  const value = input[name];
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new ConnectorInputError('invalid', name);
  }
  return value;
}

function count(input: JsonObject, name: string): number {
  const value = input[name];
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new ConnectorInputError('invalid', name);
  }
  return value as number;
}

/** `path` with the query of the names that `input` has. */
function address(path: string, query: Record<string, string | number | null>): string {
  const pairs = Object.entries(query).filter(([, value]) => value !== null);
  const text = pairs.map(([name, value]) => `${name}=${encodeURIComponent(value as string)}`);
  return `${SAMPLE_API}${path}${text.length > 0 ? '?' : ''}${text.join('&')}`;
}

const given = (input: JsonObject, name: string, pattern: RegExp): string | null =>
  input[name] === undefined || input[name] === null ? null : checked(input, name, pattern);

/** The body of an answer; `null` (an empty 204) is an empty one, and what is no object is refused. */
function bodyOf(value: Json): JsonObject {
  if (value === null) return { items: [] };
  if (typeof value !== 'object' || Array.isArray(value)) throw new TypeError('no object');
  return value as JsonObject;
}

function itemsOf(value: Json | undefined): JsonObject[] {
  if (!Array.isArray(value)) throw new TypeError('no list');
  return value.map(bodyOf);
}

/** The vendor gives the address of the next page: only its cursor is kept. */
function cursorIn(next: Json | undefined): string | null {
  if (next === undefined || next === null) return null;
  const cursor = new URL(next as string).searchParams.get('cursor');
  if (cursor === null || !CURSOR.test(cursor)) throw new TypeError('no cursor');
  return cursor;
}

const listOf = (value: Json): Record<string, Json> => {
  const body = bodyOf(value);
  return { items: itemsOf(body.items), next: cursorIn(body.next) };
};

function operation(
  key: string,
  secret: string,
  url: (input: JsonObject) => string,
  pick: (value: Json) => Record<string, Json>,
): ConnectorOperation {
  return {
    key,
    labelKey: `connectors:sample.${key}`,
    input: [],
    output: [],
    build: (_connection, input) => ({
      method: 'GET',
      url: url(input),
      headers: { authorization: `Bearer {{secret:${secret}}}` },
      policy: { timeoutMs: TIMEOUT_MS, maxResponseBytes: SOURCE_LIMITS.answerBytes },
    }),
    read: (res) => readAnswer(res, pick),
  };
}

const operationByStart = (key: string, secret: string, path: string): ConnectorOperation =>
  operation(
    key,
    secret,
    (input) => address(path, { start: count(input, 'start'), limit: count(input, 'limit') }),
    (value) => {
      const { items, more = false, next_start: next } = bodyOf(value);
      if (more === true && !Number.isInteger(next)) throw new TypeError('no start');
      return { items: itemsOf(items), next: more === true ? (next as number) : null };
    },
  );

const operationsOf = (secret: string): ConnectorOperation[] => [
  operation(
    'import_account',
    secret,
    () => address('/me', {}),
    (value) => {
      const { id, name } = bodyOf(value);
      return { id: cellOf(id), label: cellOf(name) };
    },
  ),
  operation(
    'import_objects',
    secret,
    (input) => address('/objects', { cursor: given(input, 'cursor', CURSOR) }),
    listOf,
  ),
  operation(
    'import_fields',
    secret,
    (input) => {
      const path = `/objects/${checked(input, 'object', KEY)}/fields`;
      return address(path, { cursor: given(input, 'cursor', CURSOR) });
    },
    listOf,
  ),
  operation(
    'import_page',
    secret,
    (input) =>
      address(`/${checked(input, 'object', /^(people|orders)$/)}`, {
        limit: count(input, 'limit'),
        cursor: given(input, 'cursor', CURSOR),
        updated_since: given(input, 'since', TIME),
        mark: given(input, 'mark', CURSOR),
        areas: given(input, 'areas', /^[\s\S]{1,500}$/),
      }),
    (value) => {
      const body = bodyOf(value);
      const { gone = [], mark = null } = body;
      return { ...listOf(value), gone, mark: mark === null ? null : String(mark) };
    },
  ),
  operationByStart('import_page_by_start', secret, '/visits'),
  operation(
    'import_users',
    secret,
    (input) => address('/users', { cursor: given(input, 'cursor', CURSOR) }),
    listOf,
  ),
  operation(
    'import_pipelines',
    secret,
    (input) => address('/pipelines', { cursor: given(input, 'cursor', CURSOR) }),
    listOf,
  ),
  operation(
    'import_stages',
    secret,
    (input) => address(`/pipelines/${checked(input, 'id', ID)}/stages`, {}),
    listOf,
  ),
  operationByStart('import_files', secret, '/files'),
];

/** The entry with a pasted token and the signed-in one: the same operations. */
function connectorsOf(key: string): ConnectorDef[] {
  const common = { settings: [], hosts: { fixed: [HOST] } };
  return [
    {
      ...common,
      key,
      feature: 'connectors.http',
      nameKey: 'connectors:sample.name',
      secrets: [{ name: 'token', labelKey: 'connectors:sample.token' }],
      operations: operationsOf('token'),
    },
    {
      ...common,
      key: `${key}_signin`,
      feature: 'connectors.oauth',
      nameKey: 'connectors:sample_signin.name',
      secrets: [],
      operations: operationsOf('oauthAccessToken'),
      oauth: {
        flow: 'code',
        authorizeUrl: `https://${HOST}/authorize`,
        tokenUrl: `https://${HOST}/token`,
        scopes: ['read'],
        clientIdEnv: 'OAUTH_SAMPLE_CLIENT_ID',
        clientSecretEnv: 'OAUTH_SAMPLE_CLIENT_SECRET',
      },
    },
  ];
}

// ---------- the source ----------

const CHANGES = { people: 'since', visits: 'full', orders: 'mark' } as const;

/** A refused cursor is a 400 here and a refused mark a 410 (V1): both can be read anew. */
function failure(outcome: CallOutcome & { ok: false }, used: boolean) {
  const expired = used && (outcome.status === 400 || outcome.status === 410);
  return { ok: false as const, code: expired ? ('cursor_expired' as const) : outcome.code };
}

/** One page of a list, each item made by `item`. */
async function listPage<T>(
  ctx: SourceContext,
  name: string,
  input: JsonObject,
  item: (row: JsonObject) => T,
): Promise<Outcome<Paged<T>>> {
  const answer = await ctx.call(name, input);
  if (!answer.ok) return failure(answer, input.cursor !== null);
  const { items, next } = answer.value as { items: JsonObject[]; next: string | null };
  return { ok: true, value: { items: items.map(item), cursor: next } };
}

const textIn = (row: JsonObject, name: string): string => cellOf(row[name]) ?? '';

function cellFor(field: SourceField, row: JsonObject): Cell {
  const value = row[field.key];
  if (field.type === 'choice') return choiceCell(value, field.options);
  return field.type === 'dateTime' ? isoTime(value) : cellOf(value);
}

function pageOf(q: ReadQuery, rows: JsonObject[], rest: Partial<SourcePage>): Outcome<SourcePage> {
  const table = {
    name: q.object,
    columns: q.fields.map((field) => field.column),
    rows: rows.map((row) => q.fields.map((field) => cellFor(field, row))),
  };
  // As the vendor sends them: the runner cleans ids and refuses an empty one (V3).
  const ids = rows.map((row) => String(row.id ?? ''));
  const changedAt = rows.map((row) => isoTime(row.updated_at));
  return { ok: true, value: { table, ids, changedAt, cursor: null, ...rest } };
}

async function readByCursor(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>> {
  const { cursor, object, params, since } = q;
  const mark = object === 'orders' ? (since?.mark ?? null) : null;
  const areas = object === 'people' && params.areas?.length ? params.areas.join(',') : null;
  const answer = await ctx.call('import_page', {
    object,
    limit: q.size,
    cursor,
    since: object === 'people' ? (since?.at ?? null) : null,
    mark: cursor === null ? mark : null,
    areas,
  });
  if (!answer.ok) return failure(answer, cursor !== null || mark !== null);
  const { items, next, gone } = answer.value as { items: JsonObject[]; next: string; gone: Json[] };
  const deleted = [
    ...gone.map(String),
    ...items.filter((r) => r.deleted).map((r) => textIn(r, 'id')),
  ];
  const last = next === null && typeof answer.value.mark === 'string';
  return pageOf(
    q,
    items.filter((row) => row.deleted !== true),
    { cursor: next, deleted, ...(last && { mark: answer.value.mark as string }) },
  );
}

/** Where a read by offset goes on: the row before it must still be there (V9). */
function placeIn(cursor: string | null): { start: number; last: string } | null {
  if (cursor === null) return { start: 0, last: '' };
  try {
    const place = JSON.parse(cursor) as { start: number; last: string };
    const good = Number.isInteger(place.start) && place.start > 0 && typeof place.last === 'string';
    return good ? { start: place.start, last: place.last } : null;
  } catch {
    return null;
  }
}

/** The rows of a page by offset, and the cursor after them. */
async function rowsByStart(
  ctx: SourceContext,
  operation: string,
  q: { cursor: string | null; size: number },
): Promise<Outcome<{ rows: JsonObject[]; cursor: string | null }>> {
  const place = placeIn(q.cursor);
  if (place === null) return { ok: false, code: 'cursor_expired' };
  const { start, last } = place;
  // One row early, to compare it with the last row of the page before.
  const early = start > 0 ? 1 : 0;
  const answer = await ctx.call(operation, {
    start: start - early,
    limit: q.size + early,
  });
  if (!answer.ok) return failure(answer, false);
  const { items, next } = answer.value as { items: JsonObject[]; next: number | null };
  if (early === 1 && (items[0] === undefined || textIn(items[0], 'id') !== last)) {
    return { ok: false, code: 'cursor_expired' };
  }
  const rows = items.slice(early);
  const end = rows.at(-1);
  if (next !== null && (end === undefined || next <= start))
    return { ok: false, code: 'bad_answer' };
  const cursor =
    next === null ? null : JSON.stringify({ start: next, last: textIn(end ?? {}, 'id') });
  return { ok: true, value: { rows, cursor } };
}

async function readByStart(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>> {
  const answer = await rowsByStart(ctx, 'import_page_by_start', q);
  if (!answer.ok) return answer;
  const { rows, cursor } = answer.value;
  const open = rows.filter((row) => row.private !== true);
  const hidden = rows.length - open.length;
  return pageOf(q, open, {
    cursor,
    ...(hidden > 0 && { notices: [{ code: 'private_rows', object: q.object, count: hidden }] }),
  });
}

function sourceOf(connectors: readonly string[]): IntakeSource {
  return {
    key: 'sample',
    feature: 'connectors.http',
    connectors,
    kind: 'crm',
    operations: operationsOf('').map((op) => op.key),
    params: [
      {
        name: 'areas',
        labelKey: 'connectors:sample.areas',
        type: 'text_list',
        required: false,
        max: 5,
      },
    ],
    pace: { minIntervalMs: 20, pageSize: 3, maxCalls: 2, timeoutMs: TIMEOUT_MS },
    async account(ctx) {
      const answer = await ctx.call('import_account', {});
      if (!answer.ok) return failure(answer, false);
      const { id, label } = answer.value as { id: Cell; label: Cell };
      return { ok: true, value: { id, label } };
    },
    objects: (ctx, { cursor }) =>
      listPage(ctx, 'import_objects', { cursor }, (row) => ({
        key: textIn(row, 'name'),
        label: textIn(row, 'title'),
        idField: 'id',
        count: typeof row.total === 'number' ? row.total : null,
        changes: CHANGES[textIn(row, 'name') as keyof typeof CHANGES] ?? 'full',
      })),
    fields: (ctx, { cursor, object }) =>
      listPage(ctx, 'import_fields', { cursor, object }, (row): SourceField => {
        const [key, label, custom] = [
          textIn(row, 'key'),
          textIn(row, 'title'),
          row.custom === true,
        ];
        const field = { key, label, custom, column: custom ? label : key };
        const type = textIn(row, 'type') as SourceField['type'];
        if (!Array.isArray(row.options)) return { ...field, type };
        const options = (row.options as JsonObject[]).map((option) => ({
          value: textIn(option, 'value'),
          label: textIn(option, 'title'),
        }));
        return { ...field, type, options };
      }),
    async read(ctx, q) {
      if (!Object.hasOwn(CHANGES, q.object)) return { ok: false, code: 'not_found' };
      return q.object === 'visits' ? readByStart(ctx, q) : readByCursor(ctx, q);
    },
    /** One pipeline a page, then its stages: two calls. */
    async pipelines(ctx, { cursor }) {
      const page = await listPage(ctx, 'import_pipelines', { cursor }, (row) => row);
      if (!page.ok) return page;
      const items = [];
      for (const row of page.value.items) {
        const id = textIn(row, 'id');
        const stages = await listPage(ctx, 'import_stages', { id, cursor: null }, (stage) => ({
          id: textIn(stage, 'id'),
          label: textIn(stage, 'title'),
          order: Number(stage.order),
          outcome: stage.won === true ? ('won' as const) : ('open' as const),
        }));
        if (!stages.ok) return stages;
        const label = textIn(row, 'title');
        items.push({ id, label, object: 'orders', field: 'stage', stages: stages.value.items });
      }
      return { ok: true, value: { items, cursor: page.value.cursor } };
    },
    users: (ctx, { cursor }) =>
      listPage(ctx, 'import_users', { cursor }, (row) => ({
        id: textIn(row, 'id'),
        name: textIn(row, 'title'),
        email: cellOf(row.email),
        active: row.active === true,
        role: cellOf(row.role),
      })),
    async files(ctx, { cursor }) {
      const answer = await rowsByStart(ctx, 'import_files', { cursor, size: 2 });
      if (!answer.ok) return answer;
      const items = answer.value.rows.map((row) => ({
        id: textIn(row, 'id'),
        name: textIn(row, 'title'),
        size: typeof row.size === 'number' ? row.size : null,
        object: 'people',
        recordId: textIn(row, 'person'),
      }));
      return { ok: true, value: { items, cursor: answer.value.cursor } };
    },
  };
}

// ---------- the vendor ----------

const T = (day: number): string => `2026-03-${String(day).padStart(2, '0')}T08:00:00Z`;
const person = (id: string, name: string, status: string, area: string, day: number) => ({
  id,
  name,
  note: `about ${name}`,
  status,
  updated_at: T(day),
  c1: `old ${name}`,
  area,
});
const visit = (id: string, place: string, minutes: number, day: number) => ({
  id,
  place,
  minutes,
  updated_at: T(day),
});
const order = (id: string, title: string, amount: number, day: number) => ({
  id,
  title,
  amount,
  stage: 's1',
  updated_at: T(day),
});
const field = (key: string, title: string, type: string, more: JsonObject = {}) => ({
  key,
  title,
  type,
  ...more,
});

const PEOPLE_ROWS: JsonObject[] = [
  person('p1', 'Ada', '1', 'north', 1),
  person('p2', 'Bo', '2', 'north', 2),
  person('p3', 'Cleo', '1', 'south', 3),
  person('p4', 'Dag', '2', 'south', 4),
  person('p5', 'Eva', '1', 'north', 5),
  person('p6', 'Finn', '1', 'south', 6),
  person('p7', 'Gro', '2', 'north', 7),
  person('p8', 'Hal', '1', 'north', 8),
  // Of an area the parameter does not name.
  person('p9', 'Ida', '1', 'west', 9),
];
/** Named only in a list of changes. */
const PEOPLE_GONE: JsonObject = { id: 'p0', deleted: true, area: 'north', updated_at: T(7) };

const VISITS: JsonObject[] = [
  visit('v1', 'Quay 1', 30, 1),
  visit('v2', 'Quay 2', 45, 2),
  // The last row of the first page: the next page begins by comparing it.
  { id: 'v3', private: true },
  visit('v4', 'Quay 4', 15, 4),
  visit('v5', 'Quay 5', 60, 5),
  visit('v6', 'Quay 6', 0.5, 6),
  { id: 'v7', private: true },
  visit('v8', 'Quay 8', 90, 8),
];

const ORDERS: JsonObject[] = [
  order('o1', 'Rope', 1200, 1),
  order('o2', 'Sail', 98.5, 2),
  order('o3', 'Mast', 1e21, 3),
  order('o4', 'Oar', 0, 4),
];

const STANDARD = [field('id', 'Id', 'text'), field('updated_at', 'Changed', 'dateTime')];
const STATUS = {
  options: [
    { value: 1, title: 'New|open' },
    { value: 2, title: 'Known' },
  ],
};
const FIELDS: Record<string, JsonObject[]> = {
  people: [
    field('id', 'Id', 'text'),
    field('name', 'Name', 'text'),
    field('note', 'Note', 'longText'),
    field('status', 'Status', 'choice', STATUS),
    field('updated_at', 'Changed', 'dateTime'),
    // A custom field whose label is the key of a standard one, on another page of the list.
    field('c1', 'name', 'text', { custom: true }),
  ],
  visits: [...STANDARD, field('place', 'Place', 'text'), field('minutes', 'Minutes', 'number')],
  orders: [
    ...STANDARD,
    field('title', 'Title', 'text'),
    field('amount', 'Amount', 'money'),
    field('stage', 'Stage', 'other'),
  ],
};

const LISTS: Record<string, JsonObject[]> = {
  objects: [
    { name: 'people', title: 'People', total: 9 },
    { name: 'visits', title: 'Visits' },
    { name: 'orders', title: 'Orders', total: 4 },
  ],
  users: [
    { id: 'u1', title: 'Mia', email: 'mia@example.test', active: true, role: 'admin' },
    { id: 'u2', title: 'Nils', email: 'nils@example.test', active: false },
    { id: 'u3', title: 'Ola', active: true, role: 'member' },
  ],
  pipelines: [
    { id: 'l1', title: 'Shop' },
    { id: 'l2', title: 'Yard' },
  ],
};
const FILES: JsonObject[] = [
  { id: 'f1', title: 'map.pdf', size: 2048, person: 'p1' },
  { id: 'f2', title: 'notes.txt', person: 'p2' },
  { id: 'f3', title: 'boat.jpg', size: 7, person: 'p2' },
];
const STAGES: Record<string, JsonObject[]> = {
  l1: [
    { id: 's1', title: 'Asked', order: 1 },
    { id: 's2', title: 'Paid', order: 2, won: true },
  ],
  l2: [{ id: 's3', title: 'Drawn', order: 1 }],
};

const json = (status: number, body: JsonObject): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const LIST_PAGE: Record<string, number> = { pipelines: 1 };

function sampleWorld(): FakeWorld {
  const people = structuredClone(PEOPLE_ROWS);
  const visits = structuredClone(VISITS);
  const orders = structuredClone(ORDERS);
  const files = structuredClone(FILES);
  const rows: Record<string, JsonObject[]> = { people, visits, orders, files };
  const fields = structuredClone(FIELDS);
  /** What a read of orders from a mark gives, by the age of the mark. */
  let changes: { ids: string[]; gone: string[] } = { ids: [], gone: [] };
  let [markAge, cursorAge, marks] = [0, 0, 0];

  /** A cursor holds where to go on and the filter of the read. */
  const cursorOf = (place: JsonObject): string =>
    Buffer.from(JSON.stringify({ ...place, age: cursorAge })).toString('base64url');
  const placeOf = (cursor: string): JsonObject | null => {
    try {
      const place = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as JsonObject;
      return place.age === cursorAge ? place : null;
    } catch {
      return null;
    }
  };

  /** A page by cursor of what `choose` picks for the filter. */
  const byCursor = (
    req: RecordedRequest,
    filter: JsonObject,
    limit: number,
    choose: (filter: JsonObject) => JsonObject[],
    more: (filter: JsonObject, first: boolean, last: boolean) => JsonObject = () => ({}),
  ): TestReply => {
    let place: JsonObject | null = { ...filter, path: req.path, at: 0 };
    if (req.query.cursor !== undefined) {
      place = placeOf(req.query.cursor);
      if (place === null || place.path !== req.path) return json(400, { error: 'cursor' });
    }
    const at = place.at as number;
    const all = choose(place);
    const end = at + limit;
    const last = end >= all.length;
    const next = last
      ? null
      : `https://${HOST}${req.path}?cursor=${cursorOf({ ...place, at: end })}`;
    return json(200, { items: all.slice(at, end), next, ...more(place, at === 0, last) });
  };

  const markOf = (): string => `m${markAge}-${marks}`;

  function answer(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (token === undefined || !tokens.has(token)) return json(401, { error: 'token' });
    if (req.method !== 'GET') return json(405, { error: 'method' });
    const [, , name = '', id = '', part] = req.path.split('/');
    const { query } = req;
    if (req.path === '/v1/me') return json(200, { id: 4711, name: 'Harbour Tools' });
    if (name === 'objects' && part === 'fields') {
      return byCursor(req, {}, 3, () => fields[id] ?? []);
    }
    if (name === 'pipelines' && part === 'stages') return json(200, { items: STAGES[id] ?? [] });
    if (id !== '') return json(404, { error: 'path' });
    const list = LISTS[name];
    if (list !== undefined) return byCursor(req, {}, LIST_PAGE[name] ?? 2, () => list);
    const limit = Number(query.limit);
    if (name === 'people') {
      const filter = { since: query.updated_since ?? null, areas: query.areas ?? null };
      return byCursor(req, filter, limit, ({ since, areas }) => {
        const from = since === null ? null : Date.parse(since as string);
        const known = from === null ? people : [PEOPLE_GONE, ...people];
        return known.filter(
          (row) =>
            (from === null || Date.parse(row.updated_at as string) >= from) &&
            (areas === null || (areas as string).split(',').includes(row.area as string)),
        );
      });
    }
    if (name === 'visits' || name === 'files') {
      const all = rows[name] ?? [];
      const start = Number(query.start);
      const items = all.slice(start, start + limit);
      const next = start + items.length;
      return json(200, { items, more: next < all.length, next_start: next });
    }
    if (name === 'orders') {
      const { mark = null } = query;
      if (mark !== null && !mark.startsWith(`m${markAge}-`)) return json(410, { error: 'mark' });
      return byCursor(
        req,
        { mark },
        limit,
        (filter) => {
          if (filter.mark === null) return orders;
          if (filter.mark === markOf()) return [];
          return orders.filter((row) => changes.ids.includes(row.id as string));
        },
        (filter, first, last) => ({
          ...(first && filter.mark !== null && filter.mark !== markOf() && { gone: changes.gone }),
          ...(last && { mark: markOf() }),
        }),
      );
    }
    return json(404, { error: 'path' });
  }

  return {
    answer,
    addField(object) {
      // First in the list and in every row, so that everything else moves.
      fields[object]?.unshift(field('added', 'Added', 'text'));
      const list = rows[object] ?? [];
      list.forEach((row, i) => {
        list[i] = { added: 'new', ...row };
      });
    },
    deleteRow(object, id) {
      const list = rows[object] ?? [];
      list.splice(
        list.findIndex((row) => row.id === id),
        1,
      );
    },
    change() {
      marks += 1;
      orders.splice(0, 1);
      const sail = orders.find((row) => row.id === 'o2');
      if (sail !== undefined) Object.assign(sail, { title: 'Large sail', updated_at: T(20) });
      orders.push(order('o5', 'Keel', 7, 21));
      changes = { ids: ['o2', 'o5'], gone: ['o1'] };
    },
    expireMarks() {
      markAge += 1;
    },
    expireCursors() {
      cursorAge += 1;
    },
  };
}

// ---------- what the kit expects, written out by hand ----------

const iso = (day: number): string => `2026-03-${String(day).padStart(2, '0')}T08:00:00.000Z`;
const personRow = (id: string, name: string, status: string, day: number) => ({
  id,
  changedAt: iso(day),
  cells: {
    id,
    name,
    note: `about ${name}`,
    status,
    updated_at: iso(day),
    name_2: `old ${name}`,
  },
});
const visitRow = (id: string, place: string, minutes: string, day: number) => ({
  id,
  changedAt: iso(day),
  cells: { id, updated_at: iso(day), place, minutes },
});
const orderRow = (id: string, title: string, amount: string, day: number) => ({
  id,
  changedAt: iso(day),
  cells: { id, updated_at: iso(day), title, amount, stage: 's1' },
});

const sampleFakeOf = (key: string): SourceFake => ({
  hosts: [HOST],
  entries: [
    { connector: key, settings: {}, secrets: { token: TOKEN } },
    { connector: `${key}_signin`, settings: {}, secrets: {} },
  ],
  world: sampleWorld,
  account: { id: '4711', label: 'Harbour Tools' },
  objects: [
    {
      key: 'people',
      idField: 'id',
      changes: 'since',
      paging: 'cursor',
      columns: ['id', 'name', 'note', 'status', 'updated_at', 'name_2'],
      rows: [
        personRow('p1', 'Ada', 'New/open', 1),
        personRow('p2', 'Bo', 'Known', 2),
        personRow('p3', 'Cleo', 'New/open', 3),
        personRow('p4', 'Dag', 'Known', 4),
        personRow('p5', 'Eva', 'New/open', 5),
        personRow('p6', 'Finn', 'New/open', 6),
        personRow('p7', 'Gro', 'Known', 7),
        personRow('p8', 'Hal', 'New/open', 8),
      ],
      since: { at: iso(5), ids: ['p5', 'p6', 'p7', 'p8'], deleted: ['p0'] },
      raw: { id: 'id', text: 'note', textColumn: 'note' },
    },
    {
      key: 'visits',
      idField: 'id',
      changes: 'full',
      paging: 'offset',
      columns: ['id', 'updated_at', 'place', 'minutes'],
      rows: [
        visitRow('v1', 'Quay 1', '30', 1),
        visitRow('v2', 'Quay 2', '45', 2),
        visitRow('v4', 'Quay 4', '15', 4),
        visitRow('v5', 'Quay 5', '60', 5),
        visitRow('v6', 'Quay 6', '0.5', 6),
        visitRow('v8', 'Quay 8', '90', 8),
      ],
      raw: { id: 'id', text: 'place', textColumn: 'place' },
    },
    {
      key: 'orders',
      idField: 'id',
      changes: 'mark',
      paging: 'cursor',
      columns: ['id', 'updated_at', 'title', 'amount', 'stage'],
      rows: [
        orderRow('o1', 'Rope', '1200', 1),
        orderRow('o2', 'Sail', '98.5', 2),
        orderRow('o3', 'Mast', '1000000000000000000000', 3),
        orderRow('o4', 'Oar', '0', 4),
      ],
      mark: {
        rows: [orderRow('o2', 'Large sail', '98.5', 20), orderRow('o5', 'Keel', '7', 21)],
        deleted: ['o1'],
      },
      raw: { id: 'id', text: 'title', textColumn: 'title' },
    },
  ],
  pipelines: [
    {
      id: 'l1',
      label: 'Shop',
      object: 'orders',
      field: 'stage',
      stages: [
        { id: 's1', label: 'Asked', order: 1, outcome: 'open' },
        { id: 's2', label: 'Paid', order: 2, outcome: 'won' },
      ],
    },
    {
      id: 'l2',
      label: 'Yard',
      object: 'orders',
      field: 'stage',
      stages: [{ id: 's3', label: 'Drawn', order: 1, outcome: 'open' }],
    },
  ],
  users: [
    { id: 'u1', name: 'Mia', email: 'mia@example.test', active: true, role: 'admin' },
    { id: 'u2', name: 'Nils', email: 'nils@example.test', active: false, role: null },
    { id: 'u3', name: 'Ola', email: null, active: true, role: 'member' },
  ],
  files: [
    { id: 'f1', name: 'map.pdf', size: 2048, object: 'people', recordId: 'p1' },
    { id: 'f2', name: 'notes.txt', size: null, object: 'people', recordId: 'p2' },
    { id: 'f3', name: 'boat.jpg', size: 7, object: 'people', recordId: 'p2' },
  ],
  offsetLists: ['files'],
  notices: [{ code: 'private_rows', object: 'visits', count: 2 }],
  params: { areas: ['north', 'south'] },
  inputs: {
    import_account: [{}],
    import_objects: [{ cursor: null }, { cursor: 'abc' }],
    import_fields: [{ object: 'people', cursor: 'abc' }],
    import_page: [
      { object: 'people', limit: 3, cursor: 'abc', since: iso(1), areas: 'north,south' },
      { object: 'orders', limit: 3, mark: 'm0-0' },
    ],
    import_page_by_start: [{ start: 2, limit: 4 }],
    import_users: [{ cursor: 'abc' }],
    import_pipelines: [{ cursor: 'abc' }],
    import_stages: [{ id: 'l1' }],
    import_files: [{ start: 1, limit: 3 }],
  },
  paths: [
    /^\/v1\/(me|objects|people|visits|orders|users|pipelines|files)$/,
    /^\/v1\/objects\/(people|visits|orders)\/fields$/,
    /^\/v1\/pipelines\/[A-Za-z0-9]+\/stages$/,
  ],
  posts: [],
  freeText: ['title', 'note', 'place'],
  ids: ['id'],
  asked: (req) => (req.query.limit === undefined ? null : Number(req.query.limit)),
  edit(req: RecordedRequest, body: JsonObject, change: AnswerChange) {
    const items = change.noRows
      ? []
      : (body.items as JsonObject[]).map(change.row ?? ((row) => row));
    const out: JsonObject = { ...body, items };
    if (change.next === undefined) return out;
    const { next } = change;
    if (req.path === '/v1/visits' || req.path === '/v1/files') {
      return { ...out, more: true, next_start: /^\d+$/.test(next) ? Number(next) : next };
    }
    const whole = next.startsWith('https:') ? next : `https://${HOST}${req.path}?cursor=${next}`;
    return { ...out, next: whole };
  },
});

// ---------- the sample, and the sample with one thing changed ----------

export interface SampleChange {
  /** Operations by key, each made from the right one. */
  operations?: Record<string, (op: ConnectorOperation) => Partial<ConnectorOperation>>;
  connector?: (def: ConnectorDef) => Partial<ConnectorDef>;
  source?: (source: IntakeSource) => Partial<IntakeSource>;
}

let variants = 0;

/**
 * The sample with a change, and its fake. A change of operations or of the connector gets
 * connectors of its own, since a connector is found by its key; the source is not registered.
 */
export function sampleWith(change: SampleChange): { source: IntakeSource; fake: SourceFake } {
  let key = 'sample';
  if (change.operations !== undefined || change.connector !== undefined) {
    variants += 1;
    key = `sample_${variants}`;
    for (const def of connectorsOf(key)) {
      const operations = def.operations.map((op) => ({
        ...op,
        ...change.operations?.[op.key]?.(op),
      }));
      if (isDeepStrictEqual(operations, def.operations) && change.connector === undefined) {
        throw new Error('sampleWith: nothing was changed');
      }
      const made = { ...def, operations };
      defineConnector({ ...made, ...change.connector?.(made) });
    }
  }
  const source = sourceOf([key, `${key}_signin`]);
  return { source: { ...source, ...change.source?.(source) }, fake: sampleFakeOf(key) };
}

for (const def of connectorsOf('sample')) defineConnector(def);

export const sample = defineIntakeSource(sourceOf(['sample', 'sample_signin']));
export const sampleFake = sampleFakeOf('sample');
