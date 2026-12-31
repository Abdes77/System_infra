// The source `airtable` and its connector, attacked (TIMPVAS04): by somebody with an Airtable
// account whose names, records, offsets and answers are of their own choosing, and by a cursor
// changed by hand. The letters H1 to H9, H12 and H14 are the rows of the step's report; H10, H11, H13
// and H15 are airtable-signin-harden.test.ts. What a good Airtable gives is airtable.test.ts.
//
// A test whose name begins `known gap:` pins a fault that is not repaired here. It asserts the faulty
// end and is alone in it: when it turns red the gap is closed, and it is to be turned round.
import { readdirSync, readFileSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import type { TestReply } from '@erp/egress/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectorInputError,
  callConnector,
  oauthClient,
  readConnection,
  readOAuthStatus,
} from '../../../src/connectors/index.ts';
import { clientSecretValues } from '../../../src/connectors/oauth/flow.ts';
import {
  AIRTABLE_HOST,
  airtableProblem,
  airtableSignin,
  airtable as airtableToken,
} from '../../../src/connectors/types/airtable.ts';
import { askPage, firstAsking } from '../../../src/intake/connected/ask.ts';
import { airtable } from '../../../src/intake/sources/airtable.ts';
import {
  type CallOutcome,
  joinFields,
  type ReadState,
  readSlice,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceFile,
  type SourceNotice,
  type SourceObject,
} from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { base64Inside, formsOf, foundIn } from '../../connectors/needles.ts';
import { connectedProject } from '../connected/kit.ts';
import {
  AIRTABLE,
  type AirtableOptions,
  airtableFake,
  airtableWorld,
  boat,
  clockOfWaits,
  FIELD,
} from './fakes/airtable.ts';
import {
  type Drive,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

const { BOAT_YARD, PRIVATE, CLUBHOUSE, BOATS, VISITS, MEMBERS } = AIRTABLE;
const BOATS_KEY = `${BOAT_YARD}:${BOATS}`;
const VISITS_KEY = `${BOAT_YARD}:${VISITS}`;
const MEMBERS_KEY = `${CLUBHOUSE}:${MEMBERS}`;
const ORIGIN = `https://${AIRTABLE_HOST}`;
const BASES_PATH = '/v0/meta/bases';
const tablesPath = (base: string): string => `/v0/meta/bases/${base}/tables`;
const BOATS_PATH = `/v0/${BOAT_YARD}/${BOATS}`;
const VISITS_PATH = `/v0/${BOAT_YARD}/${VISITS}`;
const FOREIGN = 'foreign.example.test';
const TIME = '2026-03-02T08:00:00.000Z';

const ALL_OBJECTS = airtableFake.objects.map((o) => o.key).sort();
const ALL_FILES = (airtableFake.files ?? []).map((file) => file.id).sort();
const VISIT_FILES = ALL_FILES.filter((id) => id.startsWith(VISITS_KEY));

// ---------- a started source and small ways to ask ----------

let s: StartedSource;
let open: StartedSource | null = null;
/** Everything written to the console. */
let logged: string[] = [];
beforeAll(prepareKit, 60_000);
beforeEach(() => {
  logged = [];
  for (const method of ['error', 'warn', 'info', 'log', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      logged.push(args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '));
    });
  }
});
afterEach(async () => {
  await open?.close();
  open = null;
  vi.restoreAllMocks();
});

/** Signed in (0) or by the pasted token (1). */
type Entry = 0 | 1;
const ENTRIES: readonly [name: string, entry: Entry][] = [
  ['airtable_signin', 0],
  ['airtable', 1],
];

async function start(options: AirtableOptions = {}, entry: Entry = 0): Promise<void> {
  await open?.close();
  open = null;
  const fake = { ...airtableFake, world: () => airtableWorld(options) };
  s = await startSource(airtable, fake, { entry: airtableFake.entries[entry] });
  open = s;
}

type List = 'objects' | 'files';
const LISTS: readonly List[] = ['objects', 'files'];

/** One page of a list, asked as a new run would. */
const ask = async (what: List, cursor: string | null = null) =>
  askSource(await s.open(), what, { cursor, params: {} });
const askFields = async (object: string) =>
  askSource(await s.open(), 'fields', { object, cursor: null, params: {} });
const account = async () => askSource(await s.open(), 'account', {});
const read = async (
  object: string,
  fields: SourceField[],
  cursor: string | null = null,
  size = 100,
) => s.page(await s.open(), { object, fields, cursor, size });

const refused = (code: SourceErrorCode) => ({ ok: false, code });
const EXPIRED = refused('cursor_expired');
const BAD = refused('bad_answer');

interface Listed {
  /** Keys of objects or ids of files, each once, sorted. */
  ids: string[];
  /** As they came. */
  given: string[];
  notices: SourceNotice[];
  cursors: string[];
  /** The code that ended the list, when it did not end by itself. */
  code: SourceErrorCode | null;
}

/** A list from `cursor` on, to its end or its first refusal. */
async function list(
  what: List,
  options: { cursor?: string | null; most?: number; before?: () => void } = {},
): Promise<Listed> {
  const out: Listed = { ids: [], given: [], notices: [], cursors: [], code: null };
  let { cursor = null } = options;
  do {
    expect(out.cursors.length).toBeLessThan(options.most ?? 60);
    options.before?.();
    const page = await ask(what, cursor);
    if (!page.ok) {
      out.code = page.code;
      break;
    }
    const { items, notices = [] } = page.value;
    out.given.push(...items.map((item) => ('key' in item ? item.key : item.id)));
    out.notices.push(...notices);
    cursor = page.value.cursor;
    if (cursor !== null) out.cursors.push(cursor);
  } while (cursor !== null);
  out.ids = [...new Set(out.given)].sort();
  return out;
}

/**
 * The files of src that ask the runner this way. A gap that only such a caller can close does not show
 * at the runner itself, so its test turns red as soon as there is one.
 */
function callersOf(name: 'askSource' | 'readSlice'): string[] {
  const src = new URL('../../../src/', import.meta.url);
  return readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('intake/sources/run.ts'))
    .filter((file) => readFileSync(new URL(file, src), 'utf8').includes(`${name}(`));
}

const countOf = (notices: readonly SourceNotice[], code: string): number =>
  notices.filter((n) => n.code === code).reduce((sum, n) => sum + n.count, 0);

/** A state from which a read goes on. */
const stateWith = (more: Partial<ReadState> = {}): ReadState => ({
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size: 100,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
  ...more,
});

const idsOf = (d: Pick<Drive, 'log'>): string[] => d.log.map((row) => row.id).sort();
const rowsOf = (object: string): string[] =>
  (airtableFake.objects.find((o) => o.key === object)?.rows ?? []).map((row) => row.id).sort();

// ---------- faults ----------

const JSON_TYPE = { 'content-type': 'application/json' };
const json = (status: number, body: Json): TestReply => ({
  status,
  headers: JSON_TYPE,
  body: JSON.stringify(body),
});
const at =
  (path: string, reply: () => TestReply): Fault =>
  (req, real) =>
    req.path === path ? reply() : real();
/** Changes the good answers to `path`, or to all paths; `write` makes the text of it. */
const body =
  (
    path: string | null,
    change: (body: JsonObject) => Json,
    write: (body: Json) => string = JSON.stringify,
  ): Fault =>
  async (req, real) => {
    const reply = await real();
    if ((path !== null && req.path !== path) || 'hang' in reply || reply.status !== 200) {
      return reply;
    }
    return { ...reply, body: write(change(JSON.parse(reply.body as string))) };
  };
const both =
  (outer: Fault, inner: Fault): Fault =>
  (req, real) =>
    outer(req, async () => inner(req, real));

const aBase = (id: string, name: Json = 'B'): JsonObject => ({ id, name, permissionLevel: 'read' });
const aRecord = (n: number, fields: Json = {}): JsonObject => ({
  id: boat(n),
  createdTime: TIME,
  fields,
});
const NOT_ITERABLE = { error: { type: 'LIST_RECORDS_ITERATOR_NOT_AVAILABLE' } };

/** Gives the clubhouse a file too, so that a lost boat yard has a base with one after it. */
const CLUB_FILE = `${MEMBERS_KEY}:recMember00000001:attClub`;
const clubFile: Fault = both(
  body(tablesPath(CLUBHOUSE), (answer) => ({
    tables: (answer.tables as JsonObject[]).map((table) => ({
      ...table,
      fields: [
        ...(table.fields as JsonObject[]),
        { id: 'fldClubPapers', name: 'Papers', type: 'multipleAttachments' },
      ],
    })),
  })),
  body(`/v0/${CLUBHOUSE}/${MEMBERS}`, (answer) => ({
    ...answer,
    records: (answer.records as JsonObject[]).map((record) =>
      record.id === 'recMember00000001'
        ? { ...record, fields: { fldClubPapers: [{ id: 'attClub', filename: 'c.txt', size: 1 }] } }
        : record,
    ),
  })),
);

// ---------- the connector by itself ----------

const DEFS = [airtableSignin, airtableToken] as const;
const VIEW = { host: AIRTABLE_HOST, settings: {} };
const GOOD: Readonly<Record<string, JsonObject>> = {
  import_account: {},
  import_bases: { offset: 'itr1/app1' },
  import_tables: { base: BOAT_YARD },
  import_page: { base: BOAT_YARD, table: BOATS, size: 100, offset: 'itr1/rec1' },
  current_user: {},
};
const call = (operation: string, input: JsonObject) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    source: 'import',
    features: s.features,
  });

/** Every request there was goes to the one host, by https, to a path and with names that read. */
function onlyReads(from = 0): void {
  for (const { method, url, body: sent } of s.handed.slice(from)) {
    const parsed = new URL(url);
    expect(parsed.origin).toBe(ORIGIN);
    expect([parsed.username, parsed.password, parsed.port, parsed.hash]).toEqual(['', '', '', '']);
    expect([method, sent]).toEqual(['GET', '']);
    expect(airtableFake.paths.some((path) => path.test(parsed.pathname))).toBe(true);
    for (const name of parsed.searchParams.keys()) {
      expect(['offset', 'pageSize', 'returnFieldsByFieldId']).toContain(name);
    }
  }
  expect(s.requests.every((req) => req.headers.host === AIRTABLE_HOST)).toBe(true);
  expect(s.badRequests()).toEqual([]);
}

/** Addresses a vendor, or somebody with a cursor, would like us to go to. */
const ADDRESSES = [
  `https://${FOREIGN}/v0/steal`,
  `//${FOREIGN}/steal`,
  `@${FOREIGN}/`,
  `.${FOREIGN}/`,
  `:8443@${FOREIGN}`,
  'https://api.airtable.com:8443/v0/meta/bases',
  'https://me:pw@api.airtable.com/v0/meta/bases',
  'http://169.254.169.254/latest/meta-data',
  '\\\\foreign.example.test\\steal',
  '/../../../v0/meta/whoami',
  '#',
  '?offset=x&view=y',
];

describe('H1 hosts', () => {
  it.each(ENTRIES)(
    '%s: an address as offset, base or table never forms one',
    async (_name, entry) => {
      await start({}, entry);
      let sent = 0;
      for (const address of ADDRESSES) {
        for (const operation of ['import_bases', 'import_page'] as const) {
          const input: JsonObject = { ...GOOD[operation], offset: address };
          const before = s.requests.length;
          const got = await call(operation, input);
          // It is only the value of the one name, and the vendor refuses it.
          expect(got).toMatchObject({ ok: false, status: 422 });
          expect(s.requests.slice(before).map((req) => req.query.offset)).toEqual([address]);
          sent += 1;
        }
        for (const name of ['base', 'table']) {
          const input = { ...GOOD.import_page, [name]: address } as JsonObject;
          expect(await call('import_page', input)).toMatchObject({ code: 'invalid_input' });
        }
      }
      expect(s.requests).toHaveLength(sent);
      onlyReads();
    },
    30_000,
  );

  it('an address as offset of an answer goes back as the value of one name', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    for (const address of ADDRESSES) {
      s.fault = body(BOATS_PATH, (answer) => ({ ...answer, offset: address }));
      const first = await read(BOATS_KEY, fields);
      expect(first.ok && first.value.page.cursor).toBe(address);
      s.fault = null;
      expect(await read(BOATS_KEY, fields, address)).toEqual(EXPIRED);
      expect(s.requests.at(-1)?.query.offset).toBe(address);

      s.fault = body(BASES_PATH, (answer) => ({ ...answer, offset: address }));
      const page = await ask('objects');
      if (!page.ok) throw new Error(page.code);
      s.fault = null;
      expect(await ask('objects', page.value.cursor)).toEqual(EXPIRED);
      expect(s.requests.at(-1)?.query.offset).toBe(address);
    }
    onlyReads();
  }, 30_000);

  it('no address an answer names is asked for: of a file, a base, a next page', async () => {
    await start();
    const link = `https://${FOREIGN}/steal`;
    const links = { url: link, next: link, links: { next: link }, nextPage: link };
    s.fault = body(null, (answer) => ({
      ...links,
      ...Object.fromEntries(
        Object.entries(answer).map(([name, value]) => [
          name,
          Array.isArray(value)
            ? value.map((item) => ({ ...(item as JsonObject), ...links }))
            : value,
        ]),
      ),
    }));
    expect((await list('objects')).ids).toEqual(ALL_OBJECTS);
    expect((await list('files')).ids).toEqual(ALL_FILES);
    expect((await s.drive(BOATS_KEY)).end.state).toBe('done');
    onlyReads();
  }, 30_000);
});

/** Ids that would lead a path elsewhere, or that are no id. */
const PATHS = [
  '',
  'meta',
  'meta/bases',
  '..',
  '../meta/whoami',
  `${BOAT_YARD}/..`,
  `${BOAT_YARD}/tables`,
  `${BOAT_YARD}%2F..%2Fmeta`,
  `${BOAT_YARD}%2e%2e`,
  `${BOAT_YARD}?view=x`,
  `${BOAT_YARD}#x`,
  `${BOAT_YARD}\n`,
  `${BOAT_YARD} `,
  `${BOAT_YARD}\u0000`,
  `${BOATS}/../${VISITS}`,
  `${BOATS}?view=x`,
  `${BOATS}\n`,
  '{{secret:token}}',
  'app{{secret:oauthAccessToken}}',
  'appРоat00000000001',
  'tblＢoats00000001',
  'tblقارب',
  '__proto__',
  `app${'a'.repeat(100_000)}`,
  `tbl${'a'.repeat(100_000)}`,
];

describe('H2 paths', () => {
  it.each(ENTRIES)(
    '%s: an id that is none is refused with no request',
    async (_name, entry) => {
      await start({}, entry);
      const open = await s.open();
      for (const id of PATHS) {
        const wrong: [string, JsonObject][] = [
          ['import_tables', { base: id }],
          ['import_page', { ...GOOD.import_page, base: id }],
          ['import_page', { ...GOOD.import_page, table: id }],
        ];
        for (const [operation, input] of wrong) {
          expect(await call(operation, input)).toMatchObject({ ok: false, code: 'invalid_input' });
        }
        for (const object of [`${id}:${BOATS}`, `${BOAT_YARD}:${id}`]) {
          expect(await askFields(object)).toEqual(refused('not_found'));
          expect(await s.page(open, { object, fields: [] })).toEqual(refused('not_found'));
        }
      }
      expect(s.requests).toEqual([]);
      expect(textOf(await recordsOf(s))).not.toContain('meta/whoami');
    },
    30_000,
  );

  it('an id of a base out of an answer that is none ends the list, and is never used', async () => {
    await start();
    for (const id of PATHS) {
      s.fault = at(BASES_PATH, () => json(200, { bases: [aBase(BOAT_YARD), aBase(id)] }));
      const from = s.requests.length;
      for (const what of LISTS) expect(await ask(what)).toEqual(BAD);
      expect(s.requests.slice(from).map((req) => req.path)).toEqual([BASES_PATH, BASES_PATH]);
    }
  }, 30_000);

  it('an id of a table that is none leaves its base out, counted, and the next base comes', async () => {
    await start({ basesPerPage: 3 });
    for (const id of PATHS) {
      s.fault = both(
        clubFile,
        body(tablesPath(BOAT_YARD), (answer) => ({
          tables: [...(answer.tables as JsonObject[]), { id, name: 'T', fields: [] }],
        })),
      );
      const from = s.requests.length;
      const objects = await list('objects');
      expect(objects).toMatchObject({ ids: [MEMBERS_KEY], code: null });
      // The private one and this one.
      expect(countOf(objects.notices, 'base_not_readable')).toBe(2);
      const paths = new Set(s.requests.slice(from).map((req) => req.path));
      expect(paths).toEqual(new Set([BASES_PATH, tablesPath(BOAT_YARD), tablesPath(CLUBHOUSE)]));
    }
    expect(await list('files')).toMatchObject({ ids: [CLUB_FILE], code: null });
    onlyReads();
  }, 30_000);

  it('a table that is linked to is named only by an id of the same base', async () => {
    await start();
    for (const linked of [...PATHS, MEMBERS, 5, null, [BOATS], { id: BOATS }]) {
      s.fault = body(tablesPath(BOAT_YARD), (answer) => ({
        tables: (answer.tables as JsonObject[]).map((table) => ({
          ...table,
          fields: [
            {
              id: 'fldA',
              name: 'A',
              type: 'multipleRecordLinks',
              options: { linkedTableId: linked },
            },
            {
              id: 'fldB',
              name: 'B',
              type: 'multipleRecordLinks',
              options: { linkedTableId: VISITS },
            },
          ],
        })),
      }));
      const got = await askFields(BOATS_KEY);
      if (!got.ok) throw new Error(got.code);
      const references = got.value.items.filter((field) => field.type === 'reference');
      expect(references.map((field) => field.refersTo)).toEqual([undefined, VISITS_KEY]);
    }
  }, 30_000);
});

// ---------- cursors ----------

const objectsPlace = (more: JsonObject = {}): JsonObject => ({
  n: 1,
  at: null,
  left: [CLUBHOUSE],
  ...more,
});
const filesPlace = (more: JsonObject = {}): JsonObject => ({
  n: 1,
  at: null,
  left: [],
  base: BOAT_YARD,
  tables: [],
  table: BOATS,
  fields: [FIELD.photos],
  row: null,
  size: 100,
  tries: 0,
  ...more,
});
const written = (place: JsonObject): string => JSON.stringify(place);

describe('H3 cursors', () => {
  it('read: one that is no offset is cursor_expired with no request', async () => {
    await start();
    const cursors = [
      written(objectsPlace()),
      written(filesPlace()),
      ' ',
      'a b',
      'itr\n',
      'itr\u0000',
      'itrö',
      '{{secret:token}}',
      'x'.repeat(4_097),
      'x'.repeat(100_000),
    ];
    for (const cursor of cursors) {
      expect(await read(BOATS_KEY, [], cursor)).toEqual(EXPIRED);
    }
    expect(s.requests).toEqual([]);
  }, 30_000);

  it('read: the offset of another object, or one made up, is cursor_expired after one', async () => {
    await start();
    const first = await read(BOATS_KEY, []);
    if (!first.ok) throw new Error(first.code);
    const cursor = first.value.page.cursor as string;
    const wrong: [string, string][] = [
      [VISITS_KEY, cursor],
      [MEMBERS_KEY, cursor],
      [BOATS_KEY, `${cursor}x`],
      [BOATS_KEY, cursor.replace('itr', 'itx')],
    ];
    for (const [object, changed] of wrong) {
      const before = s.requests.length;
      expect(await read(object, [], changed)).toEqual(EXPIRED);
      expect(s.requests.length).toBe(before + 1);
    }
    expect((await read(BOATS_KEY, [], cursor)).ok).toBe(true);
  });

  const good: Record<List, (more?: JsonObject) => JsonObject> = {
    objects: objectsPlace,
    files: filesPlace,
  };

  it.each(LISTS)(
    '%s: a place it did not write is cursor_expired with no request',
    async (what) => {
      await start();
      const place = good[what]();
      const text = written(place);
      const cursors = [
        written(good[what === 'objects' ? 'files' : 'objects']()),
        'itrTurn0000000001/recBoat0000000100',
        'null',
        '[]',
        '5',
        `[${text}]`,
        text.slice(0, -1),
        `${text}x`,
        // `JSON.stringify` writes no `__proto__` of an object literal.
        text.replace('{', '{"__proto__":{"n":1},'),
        text.replace('{', '{"__proto__":1,'),
        text.replace('{', '{"constructor":1,'),
        written({ ...place, more: 1 }),
        written({ ...place, name: 'Boat yard' }),
        ...['1', -1, 0, 1.5, null, true, [1]].map((n) => written({ ...place, n })),
        text.replace('"n":1', '"n":1e400'),
        ...[`${BOAT_YARD}/x`, 'meta', '../x', 5, null, [CLUBHOUSE]].map((id) =>
          written({ ...place, left: [id as Json] }),
        ),
        ...['', 'a b', '{{secret:token}}', 'x'.repeat(4_097), 5, [], {}].map((of) =>
          written({ ...place, at: of }),
        ),
        ...Object.keys(place).map((name) => {
          const { [name]: _gone, ...rest } = place;
          return written(rest);
        }),
      ];
      for (const cursor of cursors) expect(await ask(what, cursor)).toEqual(EXPIRED);
      expect(s.requests).toEqual([]);
      // The one it was made of is taken.
      expect((await ask(what, text)).ok).toBe(true);
    },
    30_000,
  );

  it.each(LISTS)('%s: at the limit of its pages it is bad_answer', async (what) => {
    await start({ basesPerPage: 3 });
    const most = what === 'objects' ? 20_000 : 200_000;
    const more = { left: [BOAT_YARD, CLUBHOUSE] };
    const next = await ask(what, written(good[what]({ n: most - 1, ...more })));
    expect(next.ok && JSON.parse(next.value.cursor ?? '').n).toBe(most);
    for (const n of [most, most + 1, Number.MAX_SAFE_INTEGER]) {
      expect(await ask(what, written(good[what]({ n, ...more })))).toEqual(BAD);
    }
  });

  it.each(LISTS)('%s: a text that would pass 65,536 characters is bad_answer', async (what) => {
    await start();
    const ids = Array.from({ length: 1_000 }, (_, i) => `app${String(i).padStart(60, '0')}`);
    const bases = (of: string[]) =>
      at(BASES_PATH, () => json(200, { bases: of.map((id) => aBase(id)) }));
    s.fault = bases([BOAT_YARD, ...ids]);
    expect(await ask(what)).toEqual(BAD);
    // The source says so itself, before the runner does.
    const ctx = company(5_000, () => [BOAT_YARD, ...ids]);
    expect(await sourceList(what)(ctx, { cursor: null, params: {} })).toEqual(BAD);
    // With shorter ones the same number of bases is taken.
    s.fault = bases([BOAT_YARD, ...ids.map((_, i) => `app${String(i).padStart(14, '0')}`)]);
    const page = await ask(what);
    expect(page.ok && page.value.cursor?.length).toBeGreaterThan(20_000);
  });

  it.each(LISTS)(
    '%s: a base the person never allowed is counted, never asked for',
    async (what) => {
      await start({ basesPerPage: 3 });
      const foreign = 'appForeign0000009';
      const left = [foreign, PRIVATE, CLUBHOUSE];
      const place =
        what === 'objects'
          ? objectsPlace({ left })
          : filesPlace({ left, base: null, table: null, fields: null });
      s.fault = clubFile;
      const listed = await list(what, { cursor: written(place) });
      expect(listed).toMatchObject({
        ids: [what === 'objects' ? MEMBERS_KEY : CLUB_FILE],
        notices: [
          { code: 'base_gone', count: 1 },
          { code: 'base_not_readable', count: 1 },
        ],
        code: null,
      });
      const asked = s.requests.map((req) => req.path).join(' ');
      expect(asked).not.toContain(foreign);
      expect(asked).not.toContain(PRIVATE);
    },
  );
});

// ---------- answers of the wrong kind ----------

const MISSING = Symbol('missing');
/** 65 levels are one too many. */
const deep = (levels: number): Json => JSON.parse(`${'['.repeat(levels)}${']'.repeat(levels)}`);
const LONE = '@@1e999@@';
/** JSON knows no infinity, but `1e999` is read as one. */
const withHuge = (value: Json): string => JSON.stringify(value).replaceAll(`"${LONE}"`, '1e999');

const NO_TEXT: readonly unknown[] = [MISSING, null, 5, 1e308, LONE, true, ['x'], { x: 1 }];
const NO_LIST: readonly unknown[] = [MISSING, null, 5, 1e308, 'x', true, { 0: 'x', length: 1 }];
const NO_OBJECT: readonly unknown[] = [null, 5, 1e308, 'x', true, ['x']];
/** `of` with its member `name` made `value`, or left out. */
function withMember(of: Json | undefined, name: string, value: unknown): JsonObject {
  const { [name]: _old, ...rest } = of as JsonObject;
  return value === MISSING ? rest : { ...rest, [name]: value as Json };
}
/** The first item of the list `name` changed. */
const firstOf =
  (name: string, change: (item: JsonObject) => Json) =>
  (answer: JsonObject): JsonObject => {
    const [first, ...rest] = answer[name] as JsonObject[];
    return { ...answer, [name]: [change(first as JsonObject), ...rest] };
  };

describe('H4 answers', () => {
  it('the account: anything but an id is bad_answer', async () => {
    await start();
    for (const value of [...NO_TEXT, '', deep(70)]) {
      s.fault = body('/v0/meta/whoami', (answer) => withMember(answer, 'id', value), withHuge);
      expect(await account()).toEqual(BAD);
    }
  }, 30_000);

  it('the bases: anything wrong in the list, a base or the offset is bad_answer', async () => {
    await start();
    const changes: ((answer: JsonObject) => Json)[] = [
      ...NO_LIST.map((value) => (answer: JsonObject) => withMember(answer, 'bases', value)),
      ...NO_OBJECT.map((value) => firstOf('bases', () => value as Json)),
      ...['id', 'name', 'permissionLevel'].flatMap((name) =>
        NO_TEXT.map((value) => firstOf('bases', (base) => withMember(base, name, value))),
      ),
      ...[null, 5, 1e308, LONE, true, '', ['x'], {}].map(
        (value) => (answer: JsonObject) => ({ ...answer, offset: value }) as JsonObject,
      ),
      firstOf('bases', (base) => ({ ...base, name: deep(70) })),
      () => [],
      () => null,
      () => 'x',
    ];
    for (const change of changes) {
      s.fault = body(BASES_PATH, change, withHuge);
      for (const what of LISTS) expect(await ask(what), String(change)).toEqual(BAD);
    }
  }, 60_000);

  it('the tables: a wrong list or id leaves the base out, and fields is bad_answer', async () => {
    await start({ basesPerPage: 3 });
    const changes: ((answer: JsonObject) => Json)[] = [
      ...NO_LIST.map((value) => (answer: JsonObject) => withMember(answer, 'tables', value)),
      ...NO_OBJECT.map((value) => firstOf('tables', () => value as Json)),
      ...NO_TEXT.map((value) => firstOf('tables', (table) => withMember(table, 'id', value))),
      firstOf('tables', (table) => ({ ...table, name: deep(70) })),
      (answer) => ({ ...answer, offset: 'itrMore' }),
      () => null,
    ];
    for (const change of changes) {
      s.fault = both(clubFile, body(tablesPath(BOAT_YARD), change, withHuge));
      const objects = await list('objects');
      expect(objects, String(change)).toMatchObject({ ids: [MEMBERS_KEY], code: null });
      expect(countOf(objects.notices, 'base_not_readable')).toBe(2);
      expect(await askFields(BOATS_KEY)).toEqual(BAD);
    }
    expect(await list('files')).toMatchObject({ ids: [CLUB_FILE], code: null });
  }, 60_000);

  it('a table whose fields are no list: fields is bad_answer, files counts it', async () => {
    await start({ basesPerPage: 3 });
    for (const value of NO_LIST) {
      const change = firstOf('tables', (table) => withMember(table, 'fields', value));
      s.fault = body(tablesPath(BOAT_YARD), change, withHuge);
      // Two columns of our own would look like a table without any.
      expect(await askFields(BOATS_KEY), String(value)).toEqual(BAD);
      const page = await ask('files');
      if (!page.ok) throw new Error(page.code);
      expect(page.value.notices).toContainEqual({ code: 'table_not_readable', count: 1 });
    }
  }, 30_000);

  it('a field: a wrong one is counted, and no other is lost for it', async () => {
    await start();
    const boats = await s.fields(BOATS_KEY);
    const wrong = async (value: Json) => {
      const change = firstOf('tables', (table) => ({
        ...table,
        fields: [value, ...(table.fields as Json[])],
      }));
      s.fault = body(tablesPath(BOAT_YARD), change, withHuge);
      const got = await askFields(BOATS_KEY);
      if (!got.ok) throw new Error(got.code);
      const { fields } = joinFields([got.value]);
      const keys = fields.map((field) => field.key);
      expect(boats.every((field) => keys.includes(field.key))).toBe(true);
      const { notices = [] } = got.value;
      return { added: fields.filter((f) => !boats.some((b) => b.key === f.key)), notices };
    };
    const field = { id: 'fldWrong', name: 'Wrong', type: 'singleLineText' };
    for (const value of [...NO_OBJECT, ...NO_TEXT.map((id) => withMember(field, 'id', id))]) {
      const got = await wrong(value as Json);
      expect(got.added).toEqual([]);
      // The boats have no broken field of their own.
      expect(countOf(got.notices, 'field_broken')).toBe(1);
    }
    for (const type of NO_TEXT) {
      const got = await wrong(withMember(field, 'type', type));
      expect(got.added).toMatchObject([{ key: 'fldWrong', column: 'Wrong', type: 'other' }]);
      expect(countOf(got.notices, 'field_unknown')).toBe(1);
    }
    // A name that is no text: the column is named by its place and its cells still come.
    for (const name of NO_TEXT) {
      const got = await wrong(withMember(field, 'name', name));
      expect(got.added).toMatchObject([{ key: 'fldWrong', column: 'column_2', type: 'text' }]);
    }
    for (const options of [...NO_OBJECT, MISSING, { choices: 'x' }, { choices: [null, 5, {}] }]) {
      const got = await wrong(withMember({ ...field, type: 'singleSelect' }, 'options', options));
      expect(got.added).toMatchObject([{ key: 'fldWrong', type: 'choice' }]);
      expect(got.added[0]).not.toHaveProperty('options');
      const money = await wrong(withMember({ ...field, type: 'currency' }, 'options', options));
      expect(money.added.map((f) => f.key)).toEqual(['fldWrong', 'fldWrong:currency']);
      // The fee in dollars is one already.
      expect(countOf(money.notices, 'currency_not_read')).toBe(2);
    }
  }, 60_000);

  it('the records: a wrong list, record or offset is bad_answer, and files leaves the table out', async () => {
    await start({ basesPerPage: 3 });
    const fields = await s.fields(BOATS_KEY);
    const changes: ((answer: JsonObject) => Json)[] = [
      ...NO_LIST.map((value) => (answer: JsonObject) => withMember(answer, 'records', value)),
      ...NO_OBJECT.map((value) => firstOf('records', () => value as Json)),
      ...[...NO_TEXT, ''].map((id) => firstOf('records', (record) => withMember(record, 'id', id))),
      ...[...NO_OBJECT, MISSING].map((value) =>
        firstOf('records', (record) => withMember(record, 'fields', value)),
      ),
      ...[null, 5, LONE, true, '', ['x'], {}].map(
        (value) => (answer: JsonObject) => ({ ...answer, offset: value }) as JsonObject,
      ),
      firstOf('records', (record) => ({ ...record, fields: { [FIELD.boatName]: deep(70) } })),
    ];
    for (const change of changes) {
      s.fault = body(BOATS_PATH, change, withHuge);
      expect(await read(BOATS_KEY, fields), String(change)).toEqual(BAD);
      const page = await ask('files', written(filesPlace({ tables: [VISITS] })));
      if (!page.ok) throw new Error(page.code);
      expect(page.value).toMatchObject({
        items: [],
        notices: [{ code: 'table_not_readable', object: BOATS_KEY, count: 1 }],
      });
      expect(JSON.parse(page.value.cursor ?? '')).toMatchObject({ table: VISITS, tables: [] });
    }
  }, 60_000);

  it('a cell of another kind is empty and counted, or its text and counted', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    /** What stands in a column of each kind for this value, and whether it was counted. */
    const cells = async (id: string, column: string, value: Json) => {
      s.fault = at(BOATS_PATH, () => ({
        ...json(200, {}),
        body: withHuge({ records: [aRecord(1, { [id]: value }), aRecord(2)] }),
      }));
      const got = await read(BOATS_KEY, fields);
      if (!got.ok) throw new Error(got.code);
      const { table, notices = [] } = got.value.page;
      return {
        cell: table.rows[0]?.[table.columns.indexOf(column)],
        odd: countOf(notices, 'odd_cells'),
      };
    };
    const numbers: Json[] = ['5', true, { x: 1 }, LONE, ['5']];
    for (const value of numbers) {
      expect(await cells(FIELD.length, 'Length', value)).toEqual({ cell: null, odd: 1 });
      expect(await cells(FIELD.price, 'Price', value)).toEqual({ cell: null, odd: 1 });
    }
    expect((await cells(FIELD.length, 'Length', 1e308)).cell).toBe(`1${'0'.repeat(308)}`);
    for (const value of [5, 'yes', { x: 1 }, LONE] as Json[]) {
      expect(await cells(FIELD.insured, 'Insured', value)).toEqual({ cell: null, odd: 1 });
    }
    for (const value of [5, true, 'tomorrow', '2026-02-30', { x: 1 }, 1e308] as Json[]) {
      expect(await cells(FIELD.launched, 'Launched', value)).toEqual({ cell: null, odd: 1 });
      expect(await cells(FIELD.washed, 'Last washed', value)).toEqual({ cell: null, odd: 1 });
    }
    expect(await cells(FIELD.boatName, 'Name', 5)).toEqual({ cell: '5', odd: 1 });
    expect(await cells(FIELD.boatName, 'Name', { x: 1 })).toEqual({ cell: '{"x":1}', odd: 1 });
    expect(await cells(FIELD.boatName, 'Name', LONE)).toEqual({ cell: null, odd: 1 });
    expect(await cells(FIELD.madeBy, 'Made by', 5)).toEqual({ cell: '5', odd: 1 });
    expect(await cells(FIELD.visits, 'Visits', [5])).toEqual({ cell: '5', odd: 1 });
    // Nothing is nothing, and is not counted.
    for (const value of [null, '', []] as Json[]) {
      expect(await cells(FIELD.length, 'Length', value)).toEqual({ cell: null, odd: 0 });
    }
  }, 30_000);

  it('a table with one id twice, and a record twice on a page and on two, are handed on twice', async () => {
    await start({ basesPerPage: 3 });
    s.fault = body(tablesPath(CLUBHOUSE), (answer) => {
      const [table] = answer.tables as JsonObject[];
      return { tables: [table as JsonObject, { ...table, name: 'Twin' }] };
    });
    const objects = await list('objects');
    expect(objects.given.filter((id) => id === MEMBERS_KEY)).toHaveLength(2);
    expect(objects.ids).toEqual(ALL_OBJECTS);

    const pages: Record<string, JsonObject> = {
      '': { records: [aRecord(1), aRecord(1), aRecord(2)], offset: 'itrA' },
      itrA: { records: [aRecord(2), aRecord(3)] },
    };
    s.fault = at(BOATS_PATH, () => json(200, pages[s.requests.at(-1)?.query.offset ?? ''] ?? {}));
    const d = await s.drive(BOATS_KEY, { fields: [] });
    expect(d.end.state).toBe('done');
    expect(d.log.map((row) => row.id)).toEqual([1, 1, 2, 2, 3].map(boat));
    expect(d.rows.size).toBe(3);
  });

  it('a field deleted between two pages leaves empty cells, one of a new type is counted', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    /** The records of the pages after the first one, changed. */
    const later =
      (change: (fields: JsonObject) => JsonObject): Fault =>
      (req, real) =>
        req.query.offset === undefined
          ? real()
          : body(BOATS_PATH, (answer) => ({
              ...answer,
              records: (answer.records as JsonObject[]).map((record) => ({
                ...record,
                fields: change(record.fields as JsonObject),
              })),
            }))(req, real);
    const columnOf = (d: Drive, column: string) =>
      d.raw
        .slice(1)
        .flatMap(({ table }) => table.rows.map((row) => row[table.columns.indexOf(column)]));

    s.fault = later(({ [FIELD.number]: _gone, ...rest }) => rest);
    const gone = await s.drive(BOATS_KEY, { fields });
    expect(idsOf(gone)).toEqual(rowsOf(BOATS_KEY));
    expect(new Set(columnOf(gone, 'Number'))).toEqual(new Set([null]));
    expect(gone.notices).toEqual([]);

    // The number became a text: 'no 7'.
    s.fault = later((cells) =>
      FIELD.number in cells ? { ...cells, [FIELD.number]: `no ${cells[FIELD.number]}` } : cells,
    );
    const changed = await s.drive(BOATS_KEY, { fields });
    expect(idsOf(changed)).toEqual(rowsOf(BOATS_KEY));
    expect(new Set(columnOf(changed, 'Number'))).toEqual(new Set([null]));
    const numbered = 240 - changed.raw.slice(1).filter(({ ids }) => ids.includes(boat(131))).length;
    expect(changed.notices.every((n) => n.code === 'odd_cells' && n.column === 'Number')).toBe(
      true,
    );
    expect(countOf(changed.notices, 'odd_cells')).toBe(numbered);
  });

  it.each([204, 304])(
    'no body (%i) is a quiet end of the first request only',
    async (status) => {
      await start({ basesPerPage: 1 });
      const nothing = (): TestReply => ({ status, body: '' });
      s.fault = nothing;
      const none = { ok: true, value: { items: [], cursor: null } };
      for (const what of LISTS) {
        const page = await ask(what);
        expect(page).toMatchObject(none);
        // It says so all the same.
        expect(page.ok && page.value.notices).toEqual([{ code: 'no_bases', count: 1 }]);
        const next =
          what === 'objects'
            ? objectsPlace()
            : filesPlace({ left: null, base: null, table: null, fields: null });
        expect(await ask(what, written(next))).toEqual(BAD);
      }
      expect(await askFields(BOATS_KEY)).toEqual(BAD);
      expect(await read(BOATS_KEY, [])).toMatchObject({ ok: true, value: { page: { ids: [] } } });
      expect(await read(BOATS_KEY, [], 'itrTurn0000000001/x')).toEqual(BAD);

      // The tables of a base, by both lists; the tables asked again, a first and a later page of files.
      s.fault = both(clubFile, at(tablesPath(BOAT_YARD), nothing));
      const objects = await list('objects');
      expect(objects).toMatchObject({ ids: [MEMBERS_KEY], code: null });
      expect(countOf(objects.notices, 'base_not_readable')).toBe(2);
      const files = await list('files');
      expect(files).toMatchObject({ ids: [CLUB_FILE], code: null });
      expect(countOf(files.notices, 'base_not_readable')).toBe(2);
      const again = await ask('files', written(filesPlace({ fields: null })));
      const lost = [{ code: 'table_not_readable', object: BOATS_KEY, count: 1 }];
      expect(again).toMatchObject({ ok: true, value: { items: [], notices: lost } });
      s.fault = at(BOATS_PATH, nothing);
      for (const row of [null, 'itrTurn0000000001/x']) {
        const page = await ask('files', written(filesPlace({ row })));
        expect(page).toMatchObject({ ok: true, value: { items: [], notices: lost } });
      }
    },
    30_000,
  );

  it('an attachment: without an id it is counted, with a wrong name or size it comes', async () => {
    await start();
    const good = { id: 'attGood', filename: 'g.txt', size: 1 };
    const wrong = [
      ...NO_OBJECT.filter((value) => !Array.isArray(value)),
      ...[...NO_TEXT, ''].map((id) => withMember(good, 'id', id)),
    ] as Json[];
    const files = async (value: Json) => {
      s.fault = at(BOATS_PATH, () => ({
        ...json(200, {}),
        body: withHuge({ records: [aRecord(1, { [FIELD.photos]: value })] }),
      }));
      const page = await ask('files', written(filesPlace()));
      if (!page.ok) throw new Error(page.code);
      return { items: page.value.items as SourceFile[], notices: page.value.notices };
    };
    const all = await files([good, ...wrong]);
    expect(all.items).toMatchObject([{ id: `${BOATS_KEY}:${boat(1)}:attGood`, name: 'g.txt' }]);
    expect(all.notices).toEqual([{ code: 'file_broken', object: BOATS_KEY, count: wrong.length }]);
    // A value that is there and no list.
    for (const value of ['x', 5, { ...good }] as Json[]) {
      expect(await files(value)).toEqual({
        items: [],
        notices: [{ code: 'file_broken', object: BOATS_KEY, count: 1 }],
      });
    }
    for (const name of NO_TEXT) {
      const { items, notices } = await files([withMember(good, 'filename', name) as Json]);
      expect(items).toMatchObject([{ name: '', size: 1 }]);
      expect(notices).toBeUndefined();
    }
    for (const size of [MISSING, null, '5', -1, 1.5, 1e308, LONE, [1]]) {
      const { items } = await files([withMember(good, 'size', size) as Json]);
      expect(items).toMatchObject([{ name: 'g.txt', size: null }]);
    }
  }, 30_000);
});

// ---------- without end ----------

/** The bases of a made-up company, each with one table that has one file. */
const plainBase = (n: number): string => `appPlain${String(n).padStart(9, '0')}`;
const plainTable = (base: string): string => `tbl${base.slice(3)}`;

/**
 * An Airtable that answers the source by itself, with no gate between: its list of bases may be in
 * another order each time it is asked for anew. An offset goes on in the list as it was when its
 * first page was given, as an iterator does.
 */
function company(per: number, order: () => readonly string[]): SourceContext {
  const lists: (readonly string[])[] = [];
  const bases = (offset: Json | undefined): Record<string, Json> => {
    let [, turn, from] = /^itr(\d+)\/(\d+)$/.exec(String(offset))?.map(Number) ?? [0, -1, 0];
    if (turn === -1) turn = lists.push(order()) - 1;
    const all = lists[turn as number] ?? [];
    const end = (from as number) + per;
    return {
      rows: all.slice(from, end).map((id) => aBase(id, id)),
      ...(end < all.length && { next: `itr${turn}/${end}` }),
    };
  };
  const answer = (operation: string, input: JsonObject): Record<string, Json> => {
    if (operation === 'import_bases') return bases(input.offset);
    if (operation === 'import_tables') {
      const fields = [{ id: 'fldFile', name: 'F', type: 'multipleAttachments' }];
      return { rows: [{ id: plainTable(input.base as string), name: 'T', fields }] };
    }
    return { rows: [aRecord(1, { fldFile: [{ id: 'attOne', filename: 'f', size: 1 }] })] };
  };
  return {
    connector: 'airtable_signin',
    now: new Date(),
    call: async (operation, input): Promise<CallOutcome> => ({
      ok: true,
      value: answer(operation, input),
    }),
  };
}

/** The source's own question, without the runner. */
const sourceList = (what: List) => airtable[what] as NonNullable<typeof airtable.files>;

/** The bases a list gave, or the code that ended it; `between` runs after every page. */
async function basesOf(
  ctx: SourceContext,
  what: List,
  between: (pages: number) => void,
): Promise<string[] | SourceErrorCode> {
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let pages = 1; pages < 100; pages += 1) {
    const page = await sourceList(what)(ctx, {
      cursor,
      params: {},
    });
    if (!page.ok) return page.code;
    for (const item of page.value.items as (SourceFile | SourceObject)[]) {
      seen.push(('key' in item ? item.key : item.id).split(':')[0] as string);
    }
    cursor = page.value.cursor;
    if (cursor === null) return seen;
    between(pages);
  }
  throw new Error('the list does not end');
}

const permutations = <T>(items: readonly T[]): T[][] =>
  items.length < 2
    ? [[...items]]
    : items.flatMap((item, i) =>
        permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
      );

describe('H5 without end', () => {
  it('an offset that comes back as it was used is bad_answer', async () => {
    await start();
    const page = { records: [aRecord(1)], offset: 'itrSame' };
    s.fault = both(
      at(BOATS_PATH, () => json(200, page)),
      at(BASES_PATH, () => json(200, { bases: [], offset: 'itrSame' })),
    );
    const d = await s.drive(BOATS_KEY, { fields: [] });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(d.pages).toBe(1);
    for (const what of LISTS) expect((await list(what)).code).toBe('bad_answer');
    // Of a table in the list of files: it is left out, and the next one comes.
    const files = await list('files', { cursor: written(filesPlace({ tables: [VISITS] })) });
    expect(files).toMatchObject({ code: null });
    expect(files.ids).toEqual(expect.arrayContaining(VISIT_FILES));
    expect(countOf(files.notices, 'table_not_readable')).toBe(1);
  });

  /** Pages for ever; the offset takes turns or is always a new one. */
  const forever = (turns: boolean, records: number): Fault => {
    let n = 0;
    return at(BOATS_PATH, () => {
      n += 1;
      const rows = Array.from({ length: records }, (_, i) => aRecord(n * 1_000 + i));
      return json(200, { records: rows, offset: turns ? `itr${n % 2}` : `itr${n}` });
    });
  };

  it.each([
    ['take turns', true],
    ['are always new', false],
  ])(
    'read: offsets that %s end after 6,000 empty pages, or at 250,000 rows',
    async (_n, turns) => {
      await start();
      s.fault = forever(turns, 0);
      const empty = await s.drive(BOATS_KEY, {
        fields: [],
        state: stateWith({ emptyPages: 5_990 }),
      });
      expect(empty.end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
      expect(empty.pages).toBe(10);
      expect(empty.state).toMatchObject({ emptyPages: 6_000 });

      s.fault = forever(turns, 100);
      const full = await s.drive(BOATS_KEY, { fields: [], state: stateWith({ rows: 249_000 }) });
      expect(full.end).toMatchObject({ state: 'stopped', code: 'too_many_rows' });
      expect(full.pages).toBe(10);
      expect(full.state?.rows).toBe(250_000);
    },
    20_000,
  );

  it.each(LISTS)('%s: bases for ever end by its own count', async (what) => {
    await start();
    let n = 0;
    s.fault = async (req, real) => {
      if (req.path === BASES_PATH) {
        n += 1;
        return json(200, { bases: [aBase(plainBase(n))], offset: `itr${n}` });
      }
      return req.path.endsWith('/tables') ? json(200, { tables: [] }) : real();
    };
    const most = what === 'objects' ? 20_000 : 200_000;
    const { left: _l, ...rest } = (what === 'objects' ? objectsPlace : filesPlace)({ n: most - 5 });
    const nowhere: JsonObject = what === 'objects' ? {} : { base: null, table: null, fields: null };
    const cursor = written({ ...rest, ...nowhere, at: 'itr0', left: null });
    const listed = await list(what, { cursor });
    expect(listed.code).toBe('bad_answer');
    expect(listed.cursors).toHaveLength(5);
  });

  // `cursor_expired` tells the caller to read the object anew: three times by itself, then a person.
  it('read: an offset that always dies is started four times and pauses, however often a person goes on', async () => {
    await start({ offsetDies: 0.4, clock: clockOfWaits(() => s) });
    const kit = await connectedProject(s, { objects: [BOATS_KEY] });
    const runId = await kit.start();
    for (let turn = 1; turn <= 3; turn += 1) {
      const from = s.requests.length;
      expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'cursor_expired' });
      const pages = s.requests.slice(from).filter((req) => req.path === BOATS_PATH);
      const starts = Array.from({ length: 4 }, () => [false, true]).flat();
      expect(pages.map((req) => req.query.offset !== undefined)).toEqual(starts);
      expect(await kit.start()).toBe(runId);
    }
    expect(callersOf('readSlice')).toEqual(['intake/connected/object.ts']);
  });

  it('files: a table whose offset always dies is started three times, and the next ones come', async () => {
    await start({ offsetDies: 0.4, clock: clockOfWaits(() => s), basesPerPage: 3 });
    s.fault = clubFile;
    const listed = await list('files', { before: () => s.clock.advance(1_000) });
    expect(listed.code).toBeNull();
    // Both tables of the boat yard have two pages or more.
    expect(listed.notices.filter((n) => n.code === 'table_not_readable')).toEqual([
      { code: 'table_not_readable', object: BOATS_KEY, count: 1 },
      { code: 'table_not_readable', object: VISITS_KEY, count: 1 },
    ]);
    expect(listed.ids).toContain(CLUB_FILE);
    for (const path of [BOATS_PATH, VISITS_PATH]) {
      const starts = s.requests.filter((req) => req.path === path).map((req) => !req.query.offset);
      expect(starts).toEqual([true, false, true, false, true, false]);
    }
  });

  it.each(LISTS)(
    '%s: bases in another order are all there, or it is cursor_expired',
    async (what) => {
      const bases = [1, 2, 3, 4].map(plainBase);
      const missing: string[] = [];
      let [whole, expired] = [0, 0];
      // A page of three is asked for three times: the cursor must keep its hash to the last one.
      for (const per of [2, 3]) {
        for (const other of permutations(bases)) {
          for (let after = 1; after <= 8; after += 1) {
            let order: readonly string[] = bases;
            const got = await basesOf(
              company(per, () => order),
              what,
              (pages) => {
                if (pages === after) order = other;
              },
            );
            if (got === 'cursor_expired') expired += 1;
            else if (bases.every((base) => got.includes(base))) whole += 1;
            else missing.push(`${per}: ${other.map((id) => id.at(-1))} after ${after}: ${got}`);
          }
        }
      }
      expect(missing).toEqual([]);
      expect(whole).toBeGreaterThan(0);
      expect(expired).toBeGreaterThan(0);
    },
  );

  it.each(LISTS)('%s: a base that comes or goes hides no other', async (what) => {
    const bases = [1, 2, 3, 4, 5].map(plainBase);
    const fresh = plainBase(9);
    const others = [
      ...bases.map((gone) => bases.filter((base) => base !== gone)),
      ...[0, 1, 2, 3, 4, 5].map((i) => [...bases.slice(0, i), fresh, ...bases.slice(i)]),
      // One goes and one comes, at every two places.
      ...bases.flatMap((gone) =>
        [0, 1, 2, 3, 4].map((i) => {
          const rest = bases.filter((base) => base !== gone);
          return [...rest.slice(0, i), fresh, ...rest.slice(i)];
        }),
      ),
    ];
    for (const per of [2, 3]) {
      for (const other of others) {
        for (let after = 1; after <= 8; after += 1) {
          let order: readonly string[] = bases;
          const got = await basesOf(
            company(per, () => order),
            what,
            (pages) => {
              if (pages === after) order = other;
            },
          );
          if (got === 'cursor_expired') continue;
          const stayed = bases.filter((base) => other.includes(base));
          expect(got, `${per}: ${other} after ${after}`).toEqual(expect.arrayContaining(stayed));
        }
      }
    }
  });

  it.each(LISTS)('%s: the same through the runner and the gate', async (what) => {
    await start();
    const [one, two, three, four] = [1, 2, 3, 4].map(plainBase) as [string, string, string, string];
    const answers =
      (first: string[], second: string[]): Fault =>
      (req, real) => {
        if (req.path === BASES_PATH) {
          const later = req.query.offset !== undefined;
          const ids = later ? second : first;
          return json(200, {
            bases: ids.map((id) => aBase(id)),
            ...(!later && { offset: 'itrNext' }),
          });
        }
        if (!req.path.endsWith('/tables')) return real();
        return json(200, { tables: [{ id: plainTable(one), name: 'T', fields: [] }] });
      };
    s.fault = answers([one, two], [three, four]);
    const whole = await list(what);
    expect(whole.code).toBeNull();
    const first = await ask(what);
    if (!first.ok) throw new Error(first.code);
    // The third base took the place of the first, and the second is still the last of its page.
    s.fault = answers([three, two], [one, four]);
    expect(await ask(what, first.value.cursor)).toEqual(EXPIRED);
    // The same bases in another order are the same page.
    s.fault = answers([two, one], [three, four]);
    expect((await list(what, { cursor: first.value.cursor })).code).toBeNull();
  });
});

describe('H6 order and stops', () => {
  it('read: whole in an order that changes, stopped after every page', async () => {
    for (const object of [BOATS_KEY, VISITS_KEY]) {
      await start({ order: 'changing' });
      const d = await s.drive(object, { cut: true });
      expect(d.end.state).toBe('done');
      expect(d.stops).toBe(d.pages);
      expect(idsOf(d)).toEqual(rowsOf(object));
    }
  });

  it('read: whole when the first try to save each page fails, the first page in another order', async () => {
    await start({ order: 'changing' });
    const open = await s.open();
    const kept: string[] = [];
    const lost: string[][] = [];
    let state: ReadState | null = null;
    let done = false;
    for (let run = 0; run < 30 && !done; run += 1) {
      let save = run % 2 === 1;
      const query = { object: BOATS_KEY, fields: [], params: {}, since: null, state };
      await readSlice(open, query, {
        clock: s.clock,
        onPage: async (page, next) => {
          if (!save) {
            lost.push(page.ids);
            throw new Error('not saved');
          }
          kept.push(...page.ids);
          state = next;
          done = next.done;
          // Only one page of a run is saved.
          save = false;
        },
      });
      s.clock.advance(1_000);
    }
    expect([...kept].sort()).toEqual(rowsOf(BOATS_KEY));
    expect(lost.length).toBeGreaterThan(3);
    // It was in another order the first time.
    expect(lost[0]).not.toEqual(kept.slice(0, 100));
  });

  it('read: an offset that dies at a page is cursor_expired there, and a new start is whole', async () => {
    await start({ order: 'changing' });
    const fields = await s.fields(BOATS_KEY);
    for (const dies of [1, 2, 3]) {
      const d = await s.drive(BOATS_KEY, {
        fields,
        afterPage: ({ pages }) => {
          if (pages === dies) s.world.expireCursors();
        },
      });
      expect(d.end).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
      expect(d.pages).toBe(dies);
      const anew = await s.drive(BOATS_KEY, { fields });
      expect(anew.end.state).toBe('done');
      expect(idsOf(anew)).toEqual(rowsOf(BOATS_KEY));
    }
  }, 30_000);

  it.each(LISTS)(
    '%s: offsets that die after a page: whole, or cursor_expired',
    async (what) => {
      await start({ basesPerPage: 1, order: 'changing' });
      const all = what === 'objects' ? ALL_OBJECTS : ALL_FILES;
      const { cursors } = await list(what);
      const ends: (SourceErrorCode | null)[] = [];
      for (let dies = 1; dies <= cursors.length; dies += 1) {
        let pages = 0;
        const listed = await list(what, {
          before: () => {
            if (pages === dies) s.world.expireCursors();
            pages += 1;
          },
        });
        ends.push(listed.code);
        if (listed.code === null) expect(listed.ids).toEqual(all);
        else expect(listed.code).toBe('cursor_expired');
      }
      expect(ends).toContain('cursor_expired');
    },
    30_000,
  );

  it.each(LISTS)(
    '%s: every page asked twice, as after a stop before its save, is whole',
    async (what) => {
      await start({ basesPerPage: 1, order: 'changing' });
      const ids: string[] = [];
      let cursor: string | null = null;
      do {
        const lost = await ask(what, cursor);
        const kept = await ask(what, cursor);
        expect(lost.ok).toBe(true);
        if (!kept.ok) throw new Error(kept.code);
        ids.push(...kept.value.items.map((item) => ('key' in item ? item.key : item.id)));
        cursor = kept.value.cursor;
      } while (cursor !== null);
      expect([...new Set(ids)].sort()).toEqual(what === 'objects' ? ALL_OBJECTS : ALL_FILES);
    },
    30_000,
  );

  const troubles: [name: string, reply: () => TestReply, base: string, table: string][] = [
    ['slow', () => ({ hang: true }), 'base_unavailable', 'table_unavailable'],
    ['500', () => json(500, {}), 'base_unavailable', 'table_unavailable'],
    ['503', () => json(503, {}), 'base_unavailable', 'table_unavailable'],
    ['422', () => json(422, NOT_ITERABLE), 'base_not_readable', 'table_not_readable'],
    ['400', () => json(400, {}), 'base_not_readable', 'table_not_readable'],
    ['odd', () => json(200, { x: 1 }), 'base_not_readable', 'table_not_readable'],
    ['no JSON', () => ({ status: 200, body: '<html>' }), 'base_not_readable', 'table_not_readable'],
  ];
  it.each(troubles)(
    'one base, then one table, that is always %s is counted, and all others come',
    async (name, reply, ofBase, ofTable) => {
      await start({ basesPerPage: 3 });
      if (name === 'slow') s.timeoutMs = 100;
      s.fault = both(clubFile, at(tablesPath(BOAT_YARD), reply));
      // The private base is counted as not readable in each of them.
      const more = ofBase === 'base_not_readable' ? 2 : 1;
      for (const [what, id] of [
        ['objects', MEMBERS_KEY],
        ['files', CLUB_FILE],
      ] as const) {
        const listed = await list(what);
        expect(listed).toMatchObject({ ids: [id], code: null });
        expect(countOf(listed.notices, ofBase)).toBe(more);
      }
      s.fault = both(clubFile, at(BOATS_PATH, reply));
      const files = await list('files');
      expect(files.code).toBeNull();
      expect(files.ids).toEqual([...VISIT_FILES, CLUB_FILE].sort());
      expect(files.notices).toContainEqual({ code: ofTable, object: BOATS_KEY, count: 1 });
      expect((await list('objects')).ids).toEqual(ALL_OBJECTS);
    },
    30_000,
  );
});

// ---------- time and size ----------

/** The least CPU time of a few runs, in milliseconds: what runs beside it only adds. */
function cpuOf(work: () => void, runs = 5): number {
  let least = Number.POSITIVE_INFINITY;
  for (let i = 0; i < runs; i += 1) {
    const before = process.threadCpuUsage();
    work();
    const { user, system } = process.threadCpuUsage(before);
    least = Math.min(least, (user + system) / 1_000);
  }
  return least;
}

/** Every regular expression written in a file of src, found by its text: after `=`, `(` or a line's start. */
function patternsIn(file: string): RegExp[] {
  const url = new URL(`../../../src/${file}`, import.meta.url);
  const code = readFileSync(url, 'utf8').replace(/^\s*(?:\/\/|\/?\*).*$/gm, '');
  const literal =
    /(?<=[=(]\s*|^\s+)\/(?!\*)((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+)\/([a-z]*)(?=[;,.)])/gm;
  return [...code.matchAll(literal)].map(([, source = '', flags]) => new RegExp(source, flags));
}

describe('H7 slow patterns and size', () => {
  it('every regular expression takes 100,000 characters in under 50 ms', () => {
    const files = [
      'connectors/types/airtable.ts',
      'intake/sources/airtable.ts',
      'intake/sources/airtable-cells.ts',
      'intake/sources/cells.ts',
    ];
    const units = [
      'a',
      '0',
      ' ',
      ':',
      '|',
      '/',
      '\\',
      '\\u0000',
      '\n',
      '\u0000',
      'é',
      '🚤',
      '-',
      '.',
    ];
    const begins = ['', 'app', 'tbl', 'fldA:', 'itr/', '2026-03-02T08:00:00.', '2026-03-02 '];
    const ends = ['', ':', '!', ' ', ':email', '\n', 'Z'];
    const patterns = files.map(patternsIn);
    // As many as there are to be seen today: one that is not found would be tried by nothing.
    for (const [i, least] of [5, 6, 1, 4].entries()) {
      expect(patterns[i]?.length, files[i]).toBeGreaterThanOrEqual(least);
    }
    for (const pattern of patterns.flat()) {
      // The short ones first: a slow pattern shows there, and would hold 100,000 for minutes.
      for (const [length, unit] of [1_000, 10_000, 100_000].flatMap((n) =>
        units.map((unit) => [n, unit] as const),
      )) {
        const long = unit.repeat(length / unit.length);
        const texts = begins.flatMap((begin) => ends.map((end) => `${begin}${long}${end}`));
        for (const text of texts) {
          const run = () => {
            if (pattern.global) text.replace(pattern, 'x');
            else pattern.test(text);
          };
          expect(cpuOf(run, 1) < 50 || cpuOf(run) < 50, `${pattern} on ${unit}`).toBe(true);
        }
      }
    }
  }, 60_000);

  it('a page of 100 records of 500 fields costs with names of 8,000 characters what short ones do', async () => {
    // By the token: signed in, the call cleans every text by itself (TIMPVAS04a, G7), which would hide
    // what is measured here.
    await start({}, 1);
    const open = await s.open();
    const page = (chars: number) => {
      const fields: SourceField[] = Array.from({ length: 498 }, (_, i) => {
        // Not of one byte a sign, which is searched too fast to show anything.
        const name = `${i} `.padEnd(chars, 'ш');
        return { key: `fld${i}`, column: name, label: name, custom: true, type: 'number' };
      });
      const value: Json = [{ error: '#ERROR!' }, { state: 'loading' }, 'x'];
      const cells = Object.fromEntries(fields.map((field) => [field.key, value]));
      const records = Array.from({ length: 100 }, (_, i) => aRecord(i + 1, cells));
      const reply = json(200, { records });
      return async () => {
        s.fault = at(BOATS_PATH, () => reply);
        const before = process.threadCpuUsage();
        const got = await s.page(open, { object: BOATS_KEY, fields });
        const { user, system } = process.threadCpuUsage(before);
        if (!got.ok) throw new Error(got.code);
        const { notices = [] } = got.value.page;
        expect(notices.length).toBeLessThanOrEqual(SOURCE_LIMITS.pageRows);
        expect(notices.reduce((sum, notice) => sum + notice.count, 0)).toBe(498 * 100 * 3);
        return (user + system) / 1_000;
      };
    };
    const [short, long] = [page(8), page(8_000)];
    let [least, most] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    for (let i = 0; i < 5; i += 1) {
      least = Math.min(least, await short());
      most = Math.min(most, await long());
    }
    expect(most).toBeLessThan(2 * least);
  }, 30_000);

  it.each(LISTS)(
    '%s: 1,001 tables in one base are counted, and the next base comes',
    async (what) => {
      await start({ basesPerPage: 3 });
      const many = (count: number) =>
        body(tablesPath(BOAT_YARD), () => ({
          tables: Array.from({ length: count }, (_, i) => ({
            id: `tblMany${String(i).padStart(10, '0')}`,
            name: 'T',
            fields: [],
          })),
        }));
      s.fault = both(clubFile, many(1_001));
      const listed = await list(what);
      expect(listed).toMatchObject({
        ids: [what === 'objects' ? MEMBERS_KEY : CLUB_FILE],
        code: null,
      });
      expect(countOf(listed.notices, 'base_too_large')).toBe(1);
      s.fault = both(clubFile, many(1_000));
      const taken = await list(what);
      expect(taken.code).toBeNull();
      expect(countOf(taken.notices, 'base_too_large')).toBe(0);
      if (what === 'objects') expect(taken.ids).toHaveLength(1_001);
    },
    30_000,
  );

  it('a record with 5,000 attachments gives 1,000 files, counts the rest, and the next one comes', async () => {
    // By the token: signed in, the call cleans every text by itself (TIMPVAS04a, G7), for seconds.
    await start({}, 1);
    const attachments = Array.from({ length: 5_000 }, (_, i) => ({
      id: `att${i}`,
      filename: `${i}.txt`,
      size: i,
    }));
    const records = [
      aRecord(1, { [FIELD.photos]: attachments }),
      aRecord(2, { [FIELD.photos]: [{ id: 'attTwo' }] }),
    ];
    s.fault = (req, real) => {
      if (req.path !== BOATS_PATH) return real();
      const from = Number(req.query.offset?.slice(3) ?? 0);
      const end = from + Number(req.query.pageSize);
      return json(200, {
        records: records.slice(from, end),
        ...(end < records.length && { offset: `itr${end}` }),
      });
    };
    const files = await list('files', { cursor: written(filesPlace()) });
    expect(files.code).toBeNull();
    expect(files.ids).toHaveLength(1_001);
    expect(files.ids).toContain(`${BOATS_KEY}:${boat(2)}:attTwo`);
    expect(files.notices).toEqual([{ code: 'files_left_out', object: BOATS_KEY, count: 4_000 }]);
    // The same record as a row: the names in one cell.
    const d = await s.drive(BOATS_KEY);
    expect(d.end.state).toBe('done');
    expect(d.rows.get(boat(1))?.cells.get('Photos')?.split('|')).toHaveLength(5_000);
  }, 30_000);

  it('the largest cursor of each list is read and answered in under a second', async () => {
    const listed = Array.from({ length: 4_000 }, (_, i) => plainBase(i));
    const ctx = company(4_000, () => listed);
    for (const what of LISTS) {
      const place =
        what === 'objects' ? objectsPlace() : filesPlace({ base: null, table: null, fields: null });
      const left = [...listed];
      const cursor = () => written({ ...place, left });
      // The cursor of `files` after this one names a base and a table more.
      const most = SOURCE_LIMITS.cursorChars - (what === 'objects' ? 0 : 200);
      while (cursor().length > most) left.pop();
      expect(cursor().length).toBeGreaterThan(most - 25);
      const before = process.threadCpuUsage();
      const page = await sourceList(what)(ctx, {
        cursor: cursor(),
        params: {},
      });
      const { user, system } = process.threadCpuUsage(before);
      expect(page.ok).toBe(true);
      expect((user + system) / 1_000).toBeLessThan(1_000);
    }
  });
});

// ---------- limits ----------

describe('H8 limits', () => {
  /** Of haste; `spent` is the month. */
  const forms = ['error', 'errors'] as const;

  it.each(forms)('a 429 of the form %s: 30 s pass before the next call of a read', async (form) => {
    // Request 1 lists the fields: the first page is refused, or the second one.
    for (const after of [1, 2]) {
      await start({ tooFast: { form, count: 1, after } });
      const times: number[] = [];
      s.fault = (_req, real) => {
        times.push(s.clock.now().getTime());
        return real();
      };
      const d = await s.drive(BOATS_KEY);
      expect(d.end.state).toBe('done');
      expect(idsOf(d)).toEqual(rowsOf(BOATS_KEY));
      expect(d.refusals.map((r) => r.code)).toEqual(['rate_limited']);
      const wait = (times[after + 1] as number) - (times[after] as number);
      expect(wait).toBeGreaterThanOrEqual(30_000);
    }
  });

  it.each(ENTRIES)(
    '%s: a month that is spent stops a read at any page; it goes on whole, each row once',
    async (_name, entry) => {
      // Request 1 lists the fields, 2 to 5 are the four pages.
      for (const after of [1, 2, 3, 4]) {
        await start({ tooFast: { form: 'spent', count: 1, after } }, entry);
        const fields = await s.fields(BOATS_KEY);
        const times: number[] = [];
        s.fault = (_req, real) => {
          times.push(s.clock.now().getTime());
          return real();
        };
        const d = await s.drive(BOATS_KEY, { fields });
        expect(d.end).toMatchObject({ state: 'stopped', code: 'quota_spent' });
        // The refused request is the last one: it is not tried again, now or in an hour.
        expect([d.pages, times.length, d.refusals]).toEqual([after - 1, after, []]);
        const place = d.raw.at(-1)?.cursor ?? null;
        expect(d.end.read).toMatchObject({ cursor: place, done: false, rows: d.log.length });
        // Nothing is marked: neither the connection nor its sign-in is at fault.
        expect((await readConnection(s.db, s.connectionId))?.status).toBe('active');
        if (entry === 0) {
          const status = await readOAuthStatus(s.db, s.connectionId);
          expect(status).toMatchObject({ connected: true, refreshFailedAt: null, refreshTries: 0 });
        }

        const rest = await s.drive(BOATS_KEY, { fields, state: d.end.read });
        expect(rest.end.state).toBe('done');
        expect(s.requests[after + 1]?.query.offset).toBe(place ?? undefined);
        expect([...idsOf(d), ...idsOf(rest)].sort()).toEqual(rowsOf(BOATS_KEY));
      }
    },
    30_000,
  );

  /** A list by `askPage`, on a clock that moves by what it says; the code that ended it. */
  async function refusedForGood(what: List | 'fields') {
    const from = Date.now();
    const waits: number[] = [];
    let [time, at] = [from, firstAsking];
    for (;;) {
      const q = { params: {}, object: BOATS_KEY };
      const got = await askPage(await s.open(), airtable, what, q, at, new Date(time));
      if (got.state !== 'stopped' && got.next !== null) at = got.next;
      if (got.state === 'wait') {
        if (got.code !== undefined) waits.push(got.afterSeconds);
        time += got.afterSeconds * 1_000;
      } else if (got.state === 'stopped' || got.next === null) {
        // By `nextWait`, which adds up to a tenth.
        expect(waits.slice(0, 3).map((n, i) => n - 30 * 2 ** i <= 3 * 2 ** i)).toEqual([
          true,
          true,
          true,
        ]);
        expect(Math.min(...waits)).toBeGreaterThanOrEqual(30);
        expect(time - from).toBeGreaterThanOrEqual(86_400_000);
        return got.state === 'stopped' ? got.code : null;
      }
    }
  }

  it.each(LISTS)(
    '%s of a month that is spent say so at any call, and go on whole from their place',
    async (what) => {
      const all = what === 'objects' ? ALL_OBJECTS : ALL_FILES;
      await start({ basesPerPage: 3 });
      expect((await list(what)).ids).toEqual(all);
      const calls = s.requests.length;
      expect(calls).toBeGreaterThan(3);
      for (let after = 0; after < calls; after += 1) {
        await start({ basesPerPage: 3, tooFast: { form: 'spent', count: 1, after } });
        const stopped = await list(what);
        // Never a base or a table left out in its place.
        expect(stopped.code, `after ${after}`).toBe('quota_spent');
        expect(s.requests).toHaveLength(after + 1);
        const rest = await list(what, { cursor: stopped.cursors.at(-1) ?? null });
        expect(rest.code).toBeNull();
        expect([...stopped.given, ...rest.given].sort()).toEqual(all);
      }
    },
    30_000,
  );

  // `askSource` neither waits nor counts refusals; whoever asks for a list does it by `askPage`.
  it.each(forms)(
    'lists refused with the form %s are asked again after 30 s and more, and end with quota_spent',
    async (form) => {
      const tooFast = { form, count: Number.POSITIVE_INFINITY };
      for (const what of LISTS) {
        await start({ basesPerPage: 3 });
        const { cursors } = await list(what);
        // At the first request of the list, and at each call of every later page.
        for (let after = 0; after < Math.min(cursors.length * 2, 6); after += 1) {
          await start({ basesPerPage: 3, tooFast: { ...tooFast, after } });
          expect(await refusedForGood(what)).toBe('quota_spent');
        }
      }
      await start({ tooFast });
      expect(await refusedForGood('fields')).toBe('quota_spent');
      expect(callersOf('askSource')).toEqual(['intake/connected/ask.ts']);
    },
    30_000,
  );

  it.each(LISTS)(
    '%s goes on whole from the place that was refused',
    async (what) => {
      const all = what === 'objects' ? ALL_OBJECTS : ALL_FILES;
      for (let after = 0; after < 8; after += 1) {
        await start({ basesPerPage: 3, tooFast: { form: 'error', count: 1, after } });
        const refusedAt = await list(what);
        // Refused after its last call: then nothing may be missing.
        if (refusedAt.code === null) {
          expect(refusedAt.ids).toEqual(all);
          continue;
        }
        expect(refusedAt.code).toBe('rate_limited');
        const cursor = refusedAt.cursors.at(-1) ?? null;
        const rest = await list(what, { cursor });
        expect(rest.code).toBeNull();
        expect([...new Set([...refusedAt.ids, ...rest.ids])].sort()).toEqual(all);
      }
    },
    30_000,
  );

  it('airtableProblem is not led astray by the body', () => {
    const SPENT = 'PUBLIC_API_BILLING_LIMIT_EXCEEDED';
    const LOST = 'LIST_RECORDS_ITERATOR_NOT_AVAILABLE';
    const DENIED = 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND';
    const misleading: Json[] = [
      null,
      5,
      '',
      SPENT,
      [],
      [SPENT],
      [{ error: SPENT }],
      {},
      { error: null },
      { error: [SPENT] },
      { error: { type: [SPENT] } },
      { error: { type: { type: SPENT } } },
      { error: { message: SPENT } },
      { error: { type: `${SPENT} ` } },
      { error: { type: SPENT.toLowerCase() } },
      { type: SPENT, message: SPENT },
      { errors: { error: SPENT } },
      { errors: [SPENT, null, [SPENT], { type: SPENT }, { error: { type: SPENT } }] },
      JSON.parse(`{"__proto__":{"error":"${SPENT}"}}`),
      deep(5_000),
    ];
    for (const of of misleading) expect(airtableProblem(429, of)).toBe('rate_limited');
    // A word counts with the status it belongs to, and with no other.
    const words: [number, string, SourceErrorCode | null][] = [
      [429, LOST, 'rate_limited'],
      [429, DENIED, 'rate_limited'],
      [429, SPENT, 'quota_spent'],
      [422, SPENT, null],
      [422, DENIED, null],
      [422, LOST, 'cursor_expired'],
      [403, SPENT, null],
      [403, LOST, null],
      [403, DENIED, 'not_allowed'],
      [400, LOST, null],
      [401, SPENT, null],
      [500, SPENT, null],
      [503, SPENT, null],
    ];
    for (const [status, word, code] of words) {
      const bodies: Json[] = [
        { error: word },
        { error: { type: word } },
        { errors: [{ error: word }] },
      ];
      for (const of of bodies) {
        expect(airtableProblem(status, of), `${status} ${word}`).toBe(code);
      }
    }
  });

  it('a 403 on one base is counted and the others come; on every base it is ok with no items', async () => {
    await start({ basesPerPage: 3 });
    const denied = () =>
      json(403, { error: { type: 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND', message: 'x' } });
    for (const what of LISTS) {
      s.fault = both(clubFile, at(tablesPath(BOAT_YARD), denied));
      const one = await list(what);
      expect(one).toMatchObject({
        ids: [what === 'objects' ? MEMBERS_KEY : CLUB_FILE],
        code: null,
      });
      expect(countOf(one.notices, 'base_not_readable')).toBe(2);

      s.fault = (req, real) => (req.path.endsWith('/tables') ? denied() : real());
      const none = await list(what);
      expect(none).toMatchObject({ ids: [], code: null });
      // Not "nothing to import", which is `no_bases`.
      expect(new Set(none.notices.map((n) => n.code))).toEqual(new Set(['base_not_readable']));
      expect(countOf(none.notices, 'base_not_readable')).toBe(3);
    }
  }, 30_000);

  /** One time for several who sleep: when all do, it moves to the first one who wakes. */
  function sharedTime(sleepers: number) {
    let time = Date.now();
    let awake = sleepers;
    const asleep: { until: number; wake: () => void }[] = [];
    const move = (): void => {
      if (awake > 0 || asleep.length === 0) return;
      asleep.sort((a, b) => a.until - b.until);
      const [next] = asleep.splice(0, 1);
      time = Math.max(time, next?.until ?? time);
      awake += 1;
      next?.wake();
    };
    return {
      now: () => new Date(time),
      sleep: (ms: number) =>
        new Promise<void>((wake) => {
          asleep.push({ until: time + ms, wake });
          awake -= 1;
          move();
        }),
      /** One of them has ended. */
      leave() {
        awake -= 1;
        move();
      },
    };
  }

  /** Reads these objects side by side, each from its list of fields on; how each ended. */
  async function sideBySide(objects: readonly string[]) {
    const time = sharedTime(objects.length);
    await start({ perSecond: 5, clock: { now: time.now, advance() {} } });
    return Promise.all(
      objects.map(async (object) => {
        try {
          const asked = await askFields(object);
          if (!asked.ok) return asked.code;
          const { fields } = joinFields([asked.value]);
          const query = { object, fields, params: {}, since: null, state: null };
          const end = await readSlice(await s.open(), query, {
            clock: time,
            onPage: async () => {},
          });
          return end.state === 'done' ? 'done' : end.code;
        } finally {
          time.leave();
        }
      }),
    );
  }

  it('one object at a time stays within five calls a second', async () => {
    expect(await sideBySide([BOATS_KEY])).toEqual(['done']);
  });

  // The runner keeps the pace of each object alone; the collector reads one of a connection at a time.
  it('two objects of one connection, of one project or of two, are read one after the other', async () => {
    await start({ perSecond: 5, clock: clockOfWaits(() => s) });
    const statuses = new Set<unknown>();
    s.fault = async (_req, real) => {
      const reply = await real();
      statuses.add('status' in reply && reply.status);
      return reply;
    };
    for (const chosen of [[[BOATS_KEY, VISITS_KEY]], [[BOATS_KEY], [VISITS_KEY]]]) {
      const from = s.requests.length;
      const kits = await Promise.all(chosen.map((objects) => connectedProject(s, { objects })));
      let left = await Promise.all(kits.map(async (kit) => ({ kit, runId: await kit.start() })));
      // Their slices run side by side; the time moves when both are over, by the shorter wait.
      while (left.length > 0) {
        const ends = await Promise.all(left.map(({ kit, runId }) => kit.slice(runId)));
        const over = left.filter((_run, i) => !ends[i]);
        for (const { kit, runId } of over) expect((await kit.runRow(runId)).state).toBe('done');
        left = left.filter((_run, i) => ends[i]);
        const waits = ends.flatMap((end) => (end ? [end.again.afterSeconds ?? 0] : []));
        if (waits.length > 0) s.clock.advance(Math.min(...waits) * 1_000);
      }
      const pages = s.requests.slice(from).map((req) => req.path);
      const ofRows = pages.filter((path) => path === BOATS_PATH || path === VISITS_PATH);
      const turns = ofRows.filter((path, i) => path !== ofRows[i - 1]);
      expect(turns.sort()).toEqual([BOATS_PATH, VISITS_PATH].sort());
    }
    expect(statuses).toEqual(new Set([200]));
    expect(callersOf('readSlice')).toEqual(['intake/connected/object.ts']);
  });
});

// ---------- secrets ----------

describe('H9 secrets', () => {
  /** Of our integration at the vendor, for every customer; a made-up one when nobody signs in. */
  const clientSecret = (): string => {
    const secret = oauthClient(airtableSignin)?.secret ?? 'planted-client-secret-4c1f';
    expect(secret.length).toBeGreaterThan(10);
    return secret;
  };
  /** What the vendor knows of the connection, by name. */
  const plantedIn = (): Record<string, string> => ({ ...s.planted });

  /** Nothing of the planted values in what was handed out, logged or stored. */
  async function nothingOf(planted: Record<string, string>, seen: unknown[]): Promise<void> {
    const needles = Object.entries(planted).flatMap(([name, value]) => formsOf(name, value));
    const records = await recordsOf(s);
    expect(records.calls?.length).toBeGreaterThan(0);
    expect(records.audit?.length).toBeGreaterThan(0);
    for (const text of [textOf(seen), textOf(logged), textOf(records), textOf(s.outcomes)]) {
      expect(foundIn(text, needles)).toEqual([]);
    }
  }

  it.each(ENTRIES)(
    '%s: a token in names, cells and headers is [secret] in every page',
    async (_name, entry) => {
      await start({ basesPerPage: 3 }, entry);
      const planted = plantedIn();
      const echo = faults.echo(airtableFake, Object.values(planted));
      let faulted = 0;
      s.fault = async (req, real) => {
        const reply = await echo(req, real);
        // A body that is no JSON would be refused and prove nothing.
        if ('hang' in reply || reply.status !== 200) throw new Error('the echo is no answer');
        JSON.parse(reply.body as string);
        if (Object.values(planted).some((value) => String(reply.body).includes(value)))
          faulted += 1;
        return reply;
      };
      const seen: unknown[] = [];
      for (const what of LISTS) {
        const from = seen.length;
        let cursor: string | null = null;
        do {
          const page = await ask(what, cursor);
          if (!page.ok) throw new Error(`${what} answers ${page.code}`);
          seen.push(page);
          cursor = page.value.cursor;
        } while (cursor !== null);
        // In a label, and in the name of a file.
        expect(textOf(seen.slice(from))).toContain('[secret]');
      }
      for (const object of [BOATS_KEY, VISITS_KEY]) {
        const got = await askFields(object);
        if (!got.ok) throw new Error(got.code);
        const { fields } = joinFields([got.value]);
        const d = await s.drive(object, { fields });
        expect(d.end.state).toBe('done');
        expect(d.rows.size).toBe(rowsOf(object).length);
        seen.push(
          got,
          d.raw,
          d.state,
          [...d.rows.values()].map((row) => [...row.cells]),
        );
        expect(textOf(d.raw)).toContain('[secret]');
      }
      seen.push(await account());
      expect(faulted).toBeGreaterThan(10);
      await nothingOf(planted, seen);
    },
    60_000,
  );

  it.each(ENTRIES)(
    '%s: a token as an id is bad_answer or counted, and as an offset cursor_expired',
    async (_name, entry) => {
      await start({ basesPerPage: 3 }, entry);
      const planted = plantedIn();
      const fields = await s.fields(BOATS_KEY);
      const seen: unknown[] = [fields];
      const keep = <T>(value: T): T => {
        seen.push(value);
        return value;
      };
      for (const value of Object.values(planted)) {
        s.fault = body(
          BASES_PATH,
          firstOf('bases', (base) => ({ ...base, id: value })),
        );
        for (const what of LISTS) expect(keep(await ask(what))).toEqual(BAD);
        s.fault = both(
          clubFile,
          body(
            tablesPath(BOAT_YARD),
            firstOf('tables', (table) => ({ ...table, id: value })),
          ),
        );
        for (const what of LISTS) {
          const listed = keep(await list(what));
          expect(listed.code).toBeNull();
          expect(countOf(listed.notices, 'base_not_readable')).toBe(2);
        }

        // Of a record and an attachment: text of the vendor, so it is told apart by nothing.
        s.fault = body(BOATS_PATH, (answer) => ({
          records: [
            {
              ...(answer.records as JsonObject[])[0],
              id: value,
              fields: { [FIELD.photos]: [{ id: value, filename: value, size: 1 }] },
            },
          ],
        }));
        const rows = keep(await read(BOATS_KEY, fields));
        expect(rows.ok && rows.value.page.ids).toEqual(['[secret]']);
        const file = keep(await ask('files', written(filesPlace())));
        expect(file.ok && file.value.items).toMatchObject([
          { id: `${BOATS_KEY}:[secret]:[secret]`, name: '[secret]' },
        ]);

        // An offset: what comes back is not what was given, so the vendor refuses it.
        s.fault = body(null, (answer) =>
          'tables' in answer ? answer : { ...answer, offset: `itr/${value}` },
        );
        const page = keep(await read(BOATS_KEY, fields));
        expect(page.ok && page.value.page.cursor).toBe('itr/[secret]');
        const first = keep(await ask('objects'));
        const firstFiles = keep(await ask('files'));
        const later = keep(await ask('files', written(filesPlace())));
        s.fault = null;
        expect(keep(await read(BOATS_KEY, fields, 'itr/[secret]'))).toEqual(EXPIRED);
        expect(s.requests.at(-1)?.query.offset).toBe('itr/[secret]');
        if (!first.ok || !firstFiles.ok || !later.ok) throw new Error('a first page is refused');
        const place = JSON.parse(later.value.cursor ?? '');
        expect(place).toMatchObject({ table: BOATS, row: 'itr/[secret]' });
        const next = written(objectsPlace({ at: 'itr/[secret]', left: null }));
        expect(keep(await ask('objects', next))).toEqual(EXPIRED);
        // Of a table: it is started anew, and is whole.
        const files = keep(await list('files', { cursor: later.value.cursor }));
        expect(files.code).toBeNull();
        expect(files.ids.filter((id) => id.startsWith(BOATS_KEY))).toEqual(
          ALL_FILES.filter((id) => id.startsWith(BOATS_KEY)),
        );

        // The body of a refusal: only our code.
        const all = `${value} ${clientSecret()}`;
        for (const status of [400, 401, 403, 404, 422, 429, 500]) {
          const error = { type: all, message: all, [all]: all };
          s.fault = () => ({
            ...json(status, { error, errors: [{ error: all }] }),
            headers: { ...JSON_TYPE, 'x-echo': all, 'retry-after': all },
          });
          keep(await account());
          for (const what of LISTS) expect(keep(await ask(what)).ok).toBe(false);
          expect(keep(await askFields(BOATS_KEY)).ok).toBe(false);
          expect(keep(await read(BOATS_KEY, fields)).ok).toBe(false);
          keep(await call('import_page', GOOD.import_page as JsonObject));
        }
      }
      await nothingOf({ ...planted, clientSecret: clientSecret() }, seen);
    },
    60_000,
  );

  it('the token in \\u escapes is bad_answer', async () => {
    for (const [, entry] of ENTRIES) {
      await start({}, entry);
      const planted = plantedIn();
      const escaped = (value: string) =>
        [...value].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');
      const seen: unknown[] = [];
      for (const value of Object.values(planted)) {
        s.fault = body(
          null,
          (answer) => ({ ...answer, note: '@@' }),
          (answer) => JSON.stringify(answer).replace('@@', () => escaped(value)),
        );
        for (const what of LISTS) expect(await ask(what)).toEqual(BAD);
        seen.push(await read(BOATS_KEY, []), await askFields(BOATS_KEY), await account());
      }
      for (const answer of seen) expect(answer).toEqual(BAD);
      await nothingOf(planted, seen);
    }
  }, 30_000);

  it.each(ENTRIES)(
    '%s: the client secret in names, cells, offsets and headers is in nothing we log or store',
    async (_name, entry) => {
      await start({ basesPerPage: 3 }, entry);
      const secret = clientSecret();
      const needles = formsOf('clientSecret', secret);
      const fields = await s.fields(BOATS_KEY);
      s.fault = faults.echo(airtableFake, [secret]);
      for (const what of LISTS) {
        const { code, cursors } = await list(what);
        expect(code).toBeNull();
        expect(foundIn(textOf(cursors), needles)).toEqual([]);
      }
      expect((await askFields(BOATS_KEY)).ok).toBe(true);
      s.fault = both(
        body(BOATS_PATH, (answer) => ({ ...answer, offset: `itr/${secret}` })),
        faults.echo(airtableFake, [secret]),
      );
      const first = await read(BOATS_KEY, fields);
      if (!first.ok) throw new Error(first.code);
      s.fault = null;
      // The place goes back to the vendor as it came, and stands in the address of the call.
      expect(await read(BOATS_KEY, fields, first.value.page.cursor)).toEqual(EXPIRED);

      const records = await recordsOf(s);
      expect(records.calls?.length).toBe(s.requests.length);
      expect(records.audit?.length).toBeGreaterThan(0);
      for (const text of [textOf(logged), textOf(records)]) {
        expect(foundIn(text, needles)).toEqual([]);
      }
    },
    30_000,
  );

  it('signed in: the client secret, in each form we send it, is [secret] in all that is handed out', async () => {
    await start({ basesPerPage: 3 });
    const fields = await s.fields(BOATS_KEY);
    const secret = clientSecret();
    // As it is, and in the header of a request for a token.
    const values = [...new Set(clientSecretValues(airtableSignin))];
    expect(values).toContain(secret);
    expect(values.length).toBeGreaterThan(1);
    const seen: unknown[] = [];
    for (const value of values) {
      s.fault = at(BOATS_PATH, () =>
        json(200, {
          records: [
            aRecord(1, {
              [FIELD.boatName]: value,
              [FIELD.photos]: [{ id: 'attOne', filename: `x ${value}.txt`, size: 1 }],
            }),
          ],
          offset: `itr/${value}`,
        }),
      );
      const got = await read(BOATS_KEY, fields);
      if (!got.ok) throw new Error(got.code);
      expect(got.value.page.table.rows[0]?.[1]).toBe('[secret]');
      expect(got.value.page.cursor).toBe('itr/[secret]');
      const files = await ask('files', written(filesPlace()));
      expect(files.ok && files.value.items).toMatchObject([{ name: 'x [secret].txt' }]);

      s.fault = body(tablesPath(BOAT_YARD), (answer) => ({
        tables: (answer.tables as JsonObject[]).map((table) => ({ ...table, name: value })),
      }));
      const objects = await ask('objects');
      expect(objects.ok && objects.value.items[0]?.label).toMatch(/: \[secret\]$/);

      s.fault = () => json(429, { error: { type: value, message: value } });
      seen.push(got, files, objects, await read(BOATS_KEY, fields));
    }
    const planted = Object.fromEntries(values.map((value, i) => [`client ${i}`, value]));
    await nothingOf(planted, seen);
  });

  // The connector of the pasted token has no sign-in, so `clientSecretValues` (connectors/oauth/flow.ts)
  // knows no client secret for it, although Airtable is the vendor of both. Nothing we send by this
  // connection holds it. To repair in connectors/call.ts, `secretsOf`. Then `[secret]` stands there.
  it('known gap: by a pasted token the client secret in a cell comes whole (turn round when repaired)', async () => {
    await start({}, 1);
    const fields = await s.fields(BOATS_KEY);
    const secret = clientSecret();
    s.fault = at(BOATS_PATH, () =>
      json(200, { records: [aRecord(1, { [FIELD.boatName]: secret })] }),
    );
    const got = await read(BOATS_KEY, fields);
    if (!got.ok) throw new Error(got.code);
    expect(got.value.page.table.rows[0]?.[1]).toBe(secret);
  });
});

describe('H12 only reading', () => {
  it.each(ENTRIES)(
    '%s: no input builds anything but a GET with the three names',
    (_name, entry) => {
      const { operations } = DEFS[entry];
      expect(operations.map((o) => o.key).sort()).toEqual(Object.keys(GOOD).sort());
      const names = [
        ...[
          'method',
          'url',
          'path',
          'host',
          'headers',
          'body',
          'policy',
          'query',
          'fields',
          'fields[]',
        ],
        ...[
          'view',
          'sort',
          'filterByFormula',
          'maxRecords',
          'cellFormat',
          'recordMetadata',
          'records',
        ],
        ...['performUpsert', 'typecast', 'constructor', '__proto__', 'toString'],
      ];
      const values: Json[] = [
        ...ADDRESSES,
        ...PATHS,
        ...[
          'POST',
          'x&view=y',
          'x&fields[]=a#',
          '%26view%3Dy',
          'x\r\nx-http-method-override: DELETE',
        ],
        ...[
          0,
          1,
          -1,
          100,
          101,
          1.5,
          1e308,
          true,
          false,
          null,
          [],
          ['POST'],
          {},
          { method: 'POST' },
        ],
      ];
      let [built, refusals] = [0, 0];
      for (const { key, build } of operations) {
        const good = GOOD[key] as JsonObject;
        const known = Object.keys(good);
        const inputs: JsonObject[] = [good];
        for (const value of values) {
          for (const name of known) inputs.push({ ...good, [name]: value });
          for (const name of names) {
            const input: JsonObject = { ...good };
            // `__proto__` as an own member, as JSON gives it.
            Object.defineProperty(input, name, { value, enumerable: true, configurable: true });
            inputs.push(input);
          }
        }
        for (const input of inputs) {
          let request: ReturnType<typeof build>;
          try {
            request = build(VIEW, input);
          } catch (error) {
            expect(error).toBeInstanceOf(ConnectorInputError);
            refusals += 1;
            continue;
          }
          built += 1;
          expect(Object.keys(request).sort()).toEqual(['headers', 'method', 'policy', 'url']);
          expect(request.method).toBe('GET');
          expect(Object.keys(request.headers ?? {})).toEqual(['authorization']);
          const url = new URL(request.url);
          expect(url.origin + url.hash).toBe(ORIGIN);
          expect(airtableFake.paths.some((path) => path.test(url.pathname))).toBe(true);
          const sent = [...url.searchParams.keys()];
          expect(new Set(sent).size).toBe(sent.length);
          for (const name of sent) {
            expect(['offset', 'pageSize', 'returnFieldsByFieldId']).toContain(name);
          }
        }
      }
      expect(built).toBeGreaterThan(50);
      expect(refusals).toBeGreaterThan(1_000);
    },
  );

  it.each(ENTRIES)(
    '%s: a whole import sends nothing else',
    async (_name, entry) => {
      await start({}, entry);
      await account();
      for (const what of LISTS) expect((await list(what)).code).toBeNull();
      for (const object of ALL_OBJECTS) expect((await s.drive(object)).end.state).toBe('done');
      expect(s.requests.length).toBeGreaterThan(20);
      expect(new Set(s.requests.map((req) => req.method))).toEqual(new Set(['GET']));
      expect(new Set(s.requests.flatMap((req) => Object.keys(req.query)))).toEqual(
        new Set(['offset', 'pageSize', 'returnFieldsByFieldId']),
      );
      onlyReads();
    },
    30_000,
  );
});

describe('H14 text of the customer', () => {
  /** In no id of the made-up Airtable, and with signs that each way of writing changes. */
  const NAME = 'Klara Öst/🚤 "x"';
  const jsonEscaped = (text: string): string =>
    text.replace(/[^ -~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

  /** Each way the name can stand in a text, also when it stands in the middle of a longer one. */
  const forms = (): { label: string; value: string }[] => {
    const parts = [NAME, 'Klara Öst', 'Öst/'];
    const plain = parts.flatMap((part) => {
      const inJson = JSON.stringify(part).slice(1, -1);
      const url = base64Inside(part).map((t) => t.replaceAll('+', '-').replaceAll('/', '_'));
      return [
        ...[part, inJson, jsonEscaped(part), jsonEscaped(inJson)],
        ...[encodeURI(part), encodeURIComponent(part), Buffer.from(part).toString('hex')],
        ...base64Inside(part),
        ...url,
      ];
    });
    return [...plain, 'Klara'].map((value) => ({ label: value, value }));
  };

  /** Every free text of an answer is the name, with a number; an attachment's address too. */
  const named: Fault = body(null, (answer) => {
    let n = 0;
    const walk = (value: Json): Json => {
      if (Array.isArray(value)) return value.map(walk);
      if (value === null || typeof value !== 'object') return value;
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => {
          if (typeof item !== 'string' || !['url', ...airtableFake.freeText].includes(key)) {
            return [key, walk(item as Json)];
          }
          n += 1;
          return [key, `${NAME} ${n}`];
        }),
      );
    };
    return walk(answer) as JsonObject;
  });

  it.each(LISTS)(
    '%s: no name is in a cursor, after any page and in any form',
    async (what) => {
      for (const basesPerPage of [1, 2, 3]) {
        await start({ basesPerPage });
        s.fault = named;
        const listed = await list(what);
        expect(listed.code).toBeNull();
        expect(listed.ids).toEqual(what === 'objects' ? ALL_OBJECTS : ALL_FILES);
        const first = await ask(what);
        // The names are there to be found: a label of an object, and of a file its name.
        if (what === 'objects') expect(textOf(first)).toContain(NAME);
        expect(listed.cursors.length).toBeGreaterThan(0);
        for (const cursor of listed.cursors) {
          for (const text of [cursor, textOf(JSON.parse(cursor))]) {
            expect(foundIn(text, forms())).toEqual([]);
          }
        }
      }
    },
    30_000,
  );

  it('a search that would find it: the forms are found where the name does stand', () => {
    const inside = `xy${NAME} 7`;
    const written = [
      inside,
      JSON.stringify({ last: inside }),
      jsonEscaped(JSON.stringify(inside)),
      encodeURIComponent(inside),
      ...[0, 1, 2].map((i) => Buffer.from(inside.slice(i)).toString('base64')),
      ...[0, 1, 2].map((i) => Buffer.from(inside.slice(i)).toString('base64url')),
    ];
    for (const text of written) expect(foundIn(text, forms())).not.toEqual([]);
  });
});
