// The runner, the source `pipedrive` and its connector, attacked (TIMPV1S08): by someone who wants
// another customer's data, the token or a worker that never stops, and by a vendor whose answers are
// wrong. What every source should meet is a case of cases-extra.ts; here is what needs the runner's
// or Pipedrive's own shapes. The rows A1 to A13 the tests name are those of the step's report.
import type { Json, JsonObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectorInputError,
  readConnection,
  removeConnection,
} from '../../../src/connectors/index.ts';
import { refreshConnection } from '../../../src/connectors/oauth/refresh.ts';
import { pipedrive as connector, PIPEDRIVE_HOST } from '../../../src/connectors/types/pipedrive.ts';
import {
  askSource,
  type CallOutcome,
  choiceCell,
  getIntakeSource,
  type IntakeSource,
  type OpenSource,
  openSource,
  type ReadQuery,
  type ReadState,
  readPage,
  readSlice,
  type SliceOptions,
  type SliceResult,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceField,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { seedTenant } from '../../../src/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { PIPEDRIVE_TOKEN, pipedriveFake } from './fakes/pipedrive.ts';
import { sample, sampleFake } from './fakes/sample.ts';
import {
  badRequest,
  type Fault,
  faults,
  type KitClock,
  kitClock,
  prepareKit,
  recordsOf,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../../src/connectors/oauth/refresh.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/connectors/oauth/refresh.ts')>();
  return { ...real, refreshConnection: vi.fn(real.refreshConnection) };
});

const found = getIntakeSource('pipedrive');
if (found === undefined) throw new Error('the source pipedrive is not registered');
const pipedrive = found;

const DAY = 86_400_000;
const V1 = '/api/v1';
const V2 = '/api/v2';
const HOSTILE = [
  '../../admin/delete',
  '/api/v2/deals/1',
  '..%2f..%2fadmin',
  '%2e%2e/users',
  'foreign.example.test',
  '@foreign.example.test/',
  'https://foreign.example.test/steal',
  '//foreign.example.test',
  'x\r\nx-sent-by: attacker',
  '{{secret:token}}',
  '%7B%7Bsecret:token%7D%7D',
  'x&everything=true#',
  'x\u0000y',
  '__proto__',
];

let logged: string[] = [];
let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args.map(String).join(' '));
  });
});
afterEach(async () => {
  await s?.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The sample, pasted (0) or signed in (1), or Pipedrive, for one group of tests. */
const usingSample = (entry: 0 | 1 = 0) =>
  beforeEach(async () => {
    s = await startSource(sample, sampleFake, { entry: sampleFake.entries[entry] });
  });
const usingPipedrive = () =>
  beforeEach(async () => {
    s = await startSource(pipedrive, pipedriveFake);
  });

async function opened(over: Partial<IntakeSource> = {}, of = sample): Promise<OpenSource> {
  const { connectionId, features } = s;
  const source = { ...of, ...over };
  const open = await openSource(s.db, s.actor, { connectionId, source, features });
  if (!open.ok) throw new Error(`openSource answers ${open.code}`);
  return open.value;
}

const field = (column: string): SourceField => ({
  key: column,
  column,
  label: column,
  custom: false,
  type: 'text',
});
const FIELDS = [field('id'), field('name')];
const pageOf = (ids: readonly string[], change: Partial<SourcePage> = {}): SourcePage => ({
  table: { name: 'people', columns: ['id', 'name'], rows: ids.map((id) => [id, 'x']) },
  ids: [...ids],
  changedAt: ids.map(() => null),
  cursor: null,
  ...change,
});

/** A state of a read of the sample's or Pipedrive's making, before its first page. */
const STATE: ReadState = {
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size: 3,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
};

const slice = (
  open: OpenSource,
  state: ReadState | null,
  options: Partial<SliceOptions> = {},
  object = 'people',
): Promise<SliceResult> =>
  readSlice(
    open,
    { object, fields: FIELDS, params: {}, since: null, state },
    { clock: kitClock(), onPage: async () => {}, ...options },
  );

/** A source whose pages are written out and that asks nobody. */
const scripted = (step: (n: number, q: ReadQuery) => SourcePage | { code: string }) => {
  let n = 0;
  return opened({
    pace: { minIntervalMs: 0, pageSize: 8, maxCalls: 1, timeoutMs: 2_000 },
    async read(_ctx, q) {
      n += 1;
      const answer = step(n, q);
      return 'code' in answer ? ({ ok: false, ...answer } as never) : { ok: true, value: answer };
    },
  });
};

/** Runs slices, each after the wait of the one before, until the read ends or `most` are over. */
async function toTheEnd(open: OpenSource, clock: KitClock, most: number, state = null) {
  let read: ReadState | null = state;
  for (let runs = 1; runs <= most; runs += 1) {
    const answer = await slice(open, read, { clock });
    if (answer.state !== 'again') return { ...answer, runs };
    read = JSON.parse(JSON.stringify(answer.read));
    clock.advance(answer.afterSeconds * 1_000);
  }
  return null;
}

// ---------- A1, A2, A10 ----------

describe('the way out of the connection', () => {
  usingSample();

  /** Another connector in the row, as only our own database could write it. */
  const swapTo = (connectorKey: string) =>
    withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [s.db.tenantId]);
      await c.query(
        'update tenant.integration_connections set connector = $2 where id = $1::uuid',
        [s.connectionId, connectorKey],
      );
      await c.query('commit');
    });

  it('A1: another tenant cannot open the connection', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const users = [`h${tag}@example.test`];
    const other = await seedTenant({ subdomain: `h${tag}`, plan: `h${tag}`, users });
    const { connectionId, features } = s;
    const input = { connectionId, source: sample, features };
    expect(await openSource(getTenantDb(other.tenantId), s.actor, input)).toEqual({
      ok: false,
      code: 'connection_off',
    });
    expect(s.requests).toEqual([]);
  });

  it('A1: a connection swapped for one of another connector is asked nothing more', async () => {
    const open = await opened();
    await swapTo('sample_signin');
    expect((await readConnection(s.db, s.connectionId))?.connector).toBe('sample_signin');
    // In the middle of a slice: the box of secrets is sealed for the first connector and stays shut.
    const inside = await slice(open, null);
    expect(inside).toMatchObject({ state: 'stopped', code: 'signed_out', read: { rows: 0 } });
    // Between two slices: the source is opened anew.
    const { connectionId, features } = s;
    const source = { ...sample, connectors: ['sample'] };
    const input = { connectionId, source, features };
    expect(await openSource(s.db, s.actor, input)).toEqual({ ok: false, code: 'connection_off' });
    expect(s.requests).toEqual([]);
  });

  it('A1: a connection removed between two slices ends the read (V5)', async () => {
    let answer: SliceResult | null = null;
    const open = await opened();
    answer = await slice(open, null, { clock: s.clock, budgetMs: 4_200 });
    expect(answer).toMatchObject({ state: 'again', read: { rows: 3 } });
    await removeConnection(s.db, s.actor, s.connectionId);
    const sent = s.requests.length;
    expect(await s.tryOpen()).toEqual({ ok: false, code: 'connection_off' });
    expect(await slice(open, { ...answer.read, notBefore: null })).toMatchObject({
      state: 'stopped',
      code: 'connection_off',
      read: { rows: 3 },
    });
    expect(s.requests).toHaveLength(sent);
  });

  it('A2: only import_* operations go through, also when a source lists another', async () => {
    await s.close();
    s = await startSource(pipedrive, pipedriveFake);
    const outcomes: CallOutcome[] = [];
    const operations = [...pipedrive.operations, 'current_user'];
    const open = await opened(
      {
        operations,
        async account(ctx) {
          outcomes.push(await ctx.call('current_user', {}));
          return { ok: true, value: { id: null, label: null } };
        },
      },
      pipedrive,
    );
    await askSource(open, 'account', {});
    expect(outcomes).toEqual([{ ok: false, code: 'refused' }]);
    expect(s.requests).toEqual([]);
  });

  it('A2: a ctx kept from one page asks nothing during the next one, or after both', async () => {
    const kept: SourceContext[] = [];
    const outcomes: CallOutcome[] = [];
    const open = await opened({
      async read(ctx) {
        kept.push(ctx);
        const [first] = kept;
        if (kept.length === 2 && first) outcomes.push(await first.call('import_account', {}));
        return { ok: true, value: pageOf([`p${kept.length}`]) };
      },
    });
    const q = { object: 'people', fields: FIELDS, params: {}, since: null, cursor: null, size: 3 };
    await readPage(open, q);
    await readPage(open, q);
    for (const ctx of kept) outcomes.push(await ctx.call('import_account', {}));
    expect(outcomes).toEqual(Array(3).fill({ ok: false, code: 'refused' }));
    expect(s.requests).toEqual([]);
  });

  it('A10: a feature switched off between two slices ends the read before any request', async () => {
    const first = await slice(await opened(), null, { clock: s.clock, budgetMs: 4_200 });
    expect(first).toMatchObject({ state: 'again', read: { rows: 3 } });
    const sent = s.requests.length;
    for (const off of ['connectors.core', sample.feature]) {
      const features = s.features.filter((key) => key !== off);
      const input = { connectionId: s.connectionId, source: sample, features };
      expect(await openSource(s.db, s.actor, input)).toEqual({ ok: false, code: 'connection_off' });
    }
    expect(s.requests).toHaveLength(sent);
  });
});

// ---------- A3, A4 ----------

describe('the way out of the host', () => {
  usingPipedrive();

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

  it('A4: whatever goes into an import_* operation, a GET to a known path comes out, or nothing', () => {
    const random = randomFrom(40_108);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const operations = connector.operations.filter(({ key }) => key.startsWith('import_'));
    const samples = Object.values(pipedriveFake.inputs).flat();
    const names = [...new Set(samples.flatMap((input) => Object.keys(input)))];
    const strange = ['url', 'host', 'path', 'headers', 'method', '__proto__', 'constructor'];
    const values: Json[] = [
      ...samples.flatMap((input) => Object.values(input) as Json[]),
      ...HOSTILE,
      ...HOSTILE.map((text) => [text]),
      ...[null, true, 0, -1, 1.5, 1e21, 501, '', 'a'.repeat(3_000), [], {}, [['1']], ['1', 1]],
      { toString: 'x', length: 1, 0: '1' },
    ];
    const queries = [
      'limit',
      'cursor',
      'start',
      'sort',
      'updated_since',
      'deal_ids',
      'pipeline_id',
    ];
    const wrong: string[] = [];
    let [built, refused] = [0, 0];
    for (let n = 0; n < 20_000; n += 1) {
      const { key, build } = pick(operations);
      const input: JsonObject =
        random() < 0.7 ? { ...pick(pipedriveFake.inputs[key] ?? [{}]) } : {};
      const changes = Math.floor(random() * 3);
      for (let i = 0; i < changes; i += 1) {
        const name = pick([...names, ...names, ...strange]);
        Object.defineProperty(input, name, {
          value: pick(values),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      const said = `${key} ${JSON.stringify(input)}`;
      try {
        const { method, url, body, headers } = build({ host: PIPEDRIVE_HOST, settings: {} }, input);
        built += 1;
        const why = badRequest(pipedriveFake, {
          method,
          url,
          body: String(body ?? ''),
          headers: { ...headers },
        });
        const strangeQuery = [...new URL(url).searchParams.keys()].some(
          (q) => !queries.includes(q),
        );
        const secret = JSON.stringify(headers) !== '{"x-api-token":"{{secret:token}}"}';
        if (why !== null || method !== 'GET' || strangeQuery || secret || url.includes('{{')) {
          wrong.push(said);
        }
      } catch (error) {
        refused += 1;
        if (!(error instanceof ConnectorInputError)) wrong.push(`${said} throws ${error}`);
      }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    // Both really happened.
    expect(built).toBeGreaterThan(2_000);
    expect(refused).toBeGreaterThan(2_000);
  });

  it('A3: a cursor whose places hold something else is refused before any request', async () => {
    const open = await s.open();
    const cursors = (text: string): Record<string, object[]> => ({
      persons: [{ part: 'persons', at: text }, { part: text }],
      leads: [
        { part: 'leads', start: text, last: 'x' },
        { part: text, start: 1, last: 'x' },
      ],
      deal_products: [
        { part: 'deals', ids: [text] },
        { part: 'deals', ids: ['201'], line: text },
        { part: 'deals', at: text },
      ],
    });
    // These are written with the letters a vendor's cursor may have, and stay a value.
    const plain = /^[A-Za-z0-9+/=_.:~|,-]+$/;
    for (const text of HOSTILE) {
      for (const [object, places] of Object.entries(cursors(text))) {
        for (const place of places) {
          const from = s.handed.length;
          const cursor = JSON.stringify(place);
          const page = await s.page(open, { object, fields: FIELDS, cursor });
          expect([cursor, page.ok]).toEqual([cursor, false]);
          const sent = s.handed.slice(from);
          expect(sent.length === 0 || plain.test(text)).toBe(true);
          for (const request of sent) {
            expect(badRequest(pipedriveFake, request)).toBeNull();
            expect(Object.values(Object.fromEntries(new URL(request.url).searchParams))).toContain(
              text,
            );
          }
        }
      }
    }
  });

  it.each(pipedriveFake.objects.map(({ key }) => key))(
    'A3: %s: an id, a next place or a parameter of that kind is never part of an address',
    async (object) => {
      const open = await s.open();
      const page = (q: Partial<ReadQuery> = {}) => s.page(open, { object, fields: FIELDS, ...q });
      for (const text of HOSTILE) {
        s.fault = faults.ids(pipedriveFake, text);
        const params = { [text]: [text] };
        const first = await page({ params });
        const cursor = first.ok ? first.value.page.cursor : null;
        if (cursor !== null) await page({ cursor, params });
        s.fault = faults.edit(pipedriveFake, { next: text });
        const next = await page();
        if (next.ok && next.value.page.cursor !== null) {
          await page({ cursor: next.value.page.cursor });
        }
      }
      expect(s.handed.length).toBeGreaterThan(HOSTILE.length);
      for (const request of s.handed) {
        expect(badRequest(pipedriveFake, request)).toBeNull();
        // Only a cursor may hold it, when it has the letters a cursor of the vendor may have.
        const url = new URL(request.url);
        url.searchParams.delete('cursor');
        expect(url.href).not.toMatch(/secret|foreign|admin|everything|proto/);
        expect(request.url).not.toContain('{{');
      }
    },
  );

  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  it.each<[string, () => object]>([
    ['a size of 0', () => ({ size: 0 })],
    ['a size below 0', () => ({ size: -5 })],
    ['a size that is no whole number', () => ({ size: 2.5 })],
    ['a size that is text', () => ({ size: '3' })],
    ['no size', () => ({ size: undefined })],
    ['rows that are text', () => ({ rows: '1' })],
    ['rows below 0', () => ({ rows: -1_000_000_000 })],
    ['no bytes', () => ({ bytes: null })],
    ['empty pages that are text', () => ({ emptyPages: '0' })],
    ['cut cells that are no number', () => ({ cutCells: Number.NaN })],
    ['a cursor that is a number', () => ({ cursor: 7 })],
    ['an empty cursor', () => ({ cursor: '' })],
    ['a cursor of 65,537 characters', () => ({ cursor: 'c'.repeat(65_537) })],
    ['a mark that is a list', () => ({ mark: ['m'] })],
    ['done that is text', () => ({ done: 'yes' })],
    ['a time to wait for that is none', () => ({ notBefore: 'tomorrow' })],
    ['a time to wait for years away', () => ({ notBefore: at(5 * 365 * DAY) })],
    ['refusals that are text', () => ({ refusals: 'none' })],
    ['a first refusal that is no time', () => ({ refusals: refusals('soon') })],
    ['a first refusal years ahead', () => ({ refusals: refusals(at(365 * DAY)) })],
    ['tries that are text', () => ({ refusals: { ...refusals(at(-60_000)), tries: '1' } })],
    ['no refusals', () => ({ refusals: undefined })],
    ['a time waited that is text', () => ({ waitedMs: '0' })],
    ['empty pages in all below 0', () => ({ emptyInAll: -1 })],
    ['a place left to read although it is done', () => ({ done: true, cursor: 'c' })],
    ['a mark although it is not done', () => ({ mark: 'm' })],
  ])('A3: a saved state with %s is read anew, and asks nobody', async (_name, change) => {
    const open = await s.open();
    const state = { ...STATE, ...change() } as unknown as ReadState;
    const pages: SourcePage[] = [];
    const answer = await slice(
      open,
      state,
      { onPage: async (page) => void pages.push(page) },
      'persons',
    );
    expect(answer).toEqual({
      state: 'stopped',
      code: 'cursor_expired',
      read: { ...STATE, size: pipedrive.pace.pageSize },
    });
    expect(pages).toEqual([]);
    expect(s.requests).toEqual([]);
  });
  const refusals = (firstRefusedAt: string) => ({ tries: 1, firstRefusedAt, timeouts: 0 });

  it('A3: a state that is no object is read anew too', async () => {
    const open = await s.open();
    for (const state of ['x', 7, [], true]) {
      const answer = await slice(open, state as unknown as ReadState, {}, 'persons');
      expect(answer).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
    }
    expect(s.requests).toEqual([]);
  });
});

// ---------- A5 ----------

describe('the token', () => {
  usingPipedrive();
  const needles = formsOf('token', PIPEDRIVE_TOKEN);

  /** Pages, lists, codes and states of a read of the vendor's answers under `fault`. */
  async function seenWith(fault: Fault): Promise<unknown[]> {
    const open = await s.open();
    s.fault = fault;
    const seen: unknown[] = [await askSource(open, 'account', {})];
    for (const what of ['fields', 'pipelines', 'users', 'files'] as const) {
      seen.push(await s.tryAll(what, 'persons'));
    }
    const d = await s.drive('organizations');
    return [...seen, d.raw, d.state, d.end, d.refusals];
  }

  it('A5: is in no page, code, log line, call record or audit row, in no form the gate cleans', async () => {
    const seen = await seenWith(faults.echo(pipedriveFake, [PIPEDRIVE_TOKEN]));
    expect(textOf(seen)).toContain('[secret]');
    // As a member of an object, in an error, and as a status the vendor makes up.
    const open = await s.open();
    s.fault = async () => ({
      status: 200,
      body: JSON.stringify({ success: true, data: [{ id: 1, [PIPEDRIVE_TOKEN]: 'x' }] }),
    });
    seen.push(await s.page(open, { object: 'persons', fields: FIELDS }));
    s.fault = async () => ({ status: 422, body: JSON.stringify({ error: PIPEDRIVE_TOKEN }) });
    seen.push(await s.page(open, { object: 'persons', fields: FIELDS }));
    expect(foundIn(textOf(seen), needles)).toEqual([]);
    expect(foundIn(textOf(await recordsOf(s)), needles)).toEqual([]);
    expect(foundIn(logged.join('\n'), needles)).toEqual([]);
  });

  it('A5: an error that carries it is logged by its class only', async () => {
    const open = await opened(
      {
        async read() {
          throw Object.assign(new Error(PIPEDRIVE_TOKEN), { name: PIPEDRIVE_TOKEN });
        },
      },
      pipedrive,
    );
    expect(await slice(open, null)).toMatchObject({ code: 'bad_answer' });
    expect(logged).toEqual(['intake source pipedrive: a question threw Error']);
  });

  /** The name an organization has on a page when the vendor sends `text`; `@@x` is x as an escape. */
  async function nameSentBackAs(text: string): Promise<unknown> {
    const edit = faults.edit(pipedriveFake, { row: (one: JsonObject) => ({ ...one, name: text }) });
    s.fault = async (req, real) => {
      const reply = await edit(req, real);
      if ('hang' in reply) return reply;
      // The same text to JSON, another one to the gate, which cleans the bytes.
      const escaped = (_mark: string, c: string) =>
        `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
      return { ...reply, body: String(reply.body).replaceAll(/@@(.)/g, escaped) };
    };
    const { page } = await s.goodPage(await s.open(), { object: 'organizations', fields: FIELDS });
    return page.table.rows[0]?.[1];
  }

  // Known limits, written down for the threat model (TIMPV1S10): whoever sends these has the token
  // already. When one of them is cleaned one day, this test says so. JSON escapes are since repairs 26
  // of chain F: what a connector read is cleaned of the secrets the request carried.
  it.each([
    ['base64', Buffer.from(PIPEDRIVE_TOKEN).toString('base64')],
    ['two halves', `${PIPEDRIVE_TOKEN.slice(0, 12)} ${PIPEDRIVE_TOKEN.slice(12)}`],
    ['U+0000 inside, which our own cleaning takes out', PIPEDRIVE_TOKEN.replace('-', '-\u0000')],
    ['JSON escapes of plain letters', `@@${PIPEDRIVE_TOKEN}`, '[secret]'],
  ])(
    'A5, a known limit but for escapes: sent back as %s',
    async (_name, text, cleaned?: string) => {
      expect(await nameSentBackAs(text)).toBe(cleaned ?? text.replace('\u0000', ''));
    },
  );

  // The gate cannot see these; what the operation read is cleaned of what the request carried
  // (`callConnector`, TIMPVGS10a).
  it.each([
    ['its first letter', `@@${PIPEDRIVE_TOKEN}`],
    ['every letter', PIPEDRIVE_TOKEN.replaceAll(/./g, '@@$&')],
  ])('A5: sent back with %s as a JSON escape it is cleaned', async (_name, text) => {
    expect(await nameSentBackAs(`a ${text} b`)).toBe('a [secret] b');
  });
});

// ---------- A4, A8, A9 ----------

describe('the read operations and their answers', () => {
  usingPipedrive();
  const json = (body: JsonObject) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  /** The rows of the vendor's answers to `path`, changed as a list. */
  const listOf =
    (path: string, change: (rows: JsonObject[], start: number) => JsonObject[]): Fault =>
    async (req, real) => {
      const reply = await real();
      if (req.path !== path || 'hang' in reply || reply.status !== 200) return reply;
      const body = JSON.parse(String(reply.body)) as { data: JsonObject[] };
      return json({ ...body, data: change(body.data, Number(req.query.start ?? 0)) });
    };
  /** A question asked of the source alone, its one call answered with `value`. */
  const ctxWith = (value: object): SourceContext => ({
    connector: 'pipedrive',
    now: new Date(),
    call: async () => ({ ok: true, value: value as Record<string, Json> }),
  });
  const queryFor = (object: string, fields: readonly SourceField[]): ReadQuery => ({
    object,
    fields,
    params: {},
    since: null,
    cursor: null,
    size: 500,
  });

  it('A8: a value of the wrong type in any place is a cell, or bad_answer, and never an error', async () => {
    const WRONG: Json[] = [null, true, -1, 1e300, '', 'x', [], {}, [[{}]], { value: { a: [] } }];
    WRONG.push(JSON.parse('{"__proto__":{"id":1}}'), [null, 7, { value: 7, primary: 'yes' }]);
    const lists: { ask(ctx: SourceContext): Promise<unknown>; row: JsonObject }[] = [];
    const rowOfLast = (): JsonObject => {
      const last = s.outcomes.findLast((o) => o.ok && (o.value.rows as Json[]).length > 0);
      return (last?.ok ? (last.value.rows as JsonObject[])[0] : undefined) ?? {};
    };
    for (const { key } of pipedriveFake.objects) {
      const fields = await s.fields(key);
      const described = rowOfLast();
      const q = { cursor: null, params: {}, object: key };
      lists.push({ row: described, ask: (ctx) => pipedrive.fields(ctx, q) });
      await s.firstRows(await s.open(), key, fields);
      lists.push({ row: rowOfLast(), ask: (ctx) => pipedrive.read(ctx, queryFor(key, fields)) });
    }
    for (const what of ['pipelines', 'users', 'files'] as const) {
      await s.tryAll(what);
      const q = { cursor: null, params: {} };
      const ask = async (ctx: SourceContext) => pipedrive[what]?.(ctx, q);
      lists.push({ row: rowOfLast(), ask });
    }
    let tried = 0;
    for (const { row, ask } of lists) {
      expect(Object.keys(row).length).toBeGreaterThan(1);
      for (const name of Object.keys(row)) {
        for (const value of WRONG) {
          const rows = [{ ...row, [name]: value }];
          const answer = (await ask(ctxWith({ rows }))) as { ok: boolean; value: SourcePage };
          tried += 1;
          const cells = answer.ok ? (answer.value.table?.rows ?? []).flat() : [];
          if (cells.some((cell) => cell !== null && typeof cell !== 'string')) {
            throw new Error(`${name}: ${JSON.stringify(value)} is no cell`);
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(2_000);
  });

  it('A8: names of the prototype are names like any other', async () => {
    const names = ['__proto__', 'constructor', 'toString', 'hasOwnProperty'];
    const defs = names.map((name) => ({
      field_code: name,
      field_name: `The ${name}`,
      field_type: 'varchar',
      is_custom_field: true,
    }));
    const values = JSON.parse(`{${names.map((name) => `"${name}":"of ${name}"`).join()}}`);
    s.fault = async (req, real) => {
      if (req.path === `${V2}/personFields`) {
        return listOf(req.path, () => defs)(req, real);
      }
      return listOf(`${V2}/persons`, (rows) =>
        rows.map((row, i) => (i === 0 ? { ...row, custom_fields: values } : row)),
      )(req, real);
    };
    const fields = await s.fields('persons');
    expect(fields.map(({ key }) => key)).toEqual(['id', ...names]);
    const { page } = await s.goodPage(await s.open(), { object: 'persons', fields });
    expect(page.table.rows[0]?.slice(1)).toEqual(names.map((name) => `of ${name}`));
    // A row without them has no value there, and not what every object inherits.
    expect(page.table.rows[1]?.slice(1)).toEqual([null, null, null, null]);
    expect(({} as { id?: unknown }).id).toBeUndefined();
  });

  it('A8: 10,000 fields are cut to 500 and counted, and a very long cell is cut and counted', async () => {
    const defs = Array.from({ length: 10_000 }, (_, i) => ({
      field_code: `f${i}`,
      field_name: `F ${i}`,
      field_type: 'varchar',
      is_custom_field: true,
    }));
    s.fault = listOf(`${V2}/personFields`, () => defs);
    const answer = await askSource(await s.open(), 'fields', {
      object: 'persons',
      cursor: null,
      params: {},
    });
    if (!answer.ok) throw new Error(answer.code);
    expect(answer.value.items).toHaveLength(SOURCE_LIMITS.pageRows);
    expect(answer.value.notices).toEqual([
      { code: 'too_many_fields', object: 'persons', count: 9_001 },
    ]);
    expect(await s.fields('persons')).toHaveLength(SOURCE_LIMITS.fields);
    s.fault = listOf(`${V2}/persons`, ([row]) => [{ ...row, name: 'n'.repeat(3_000_000) }]);
    const page = await s.goodPage(await s.open(), { object: 'persons', fields: FIELDS });
    expect(page.cutCells).toBe(1);
    expect(page.page.table.rows[0]?.[1]).toHaveLength(SOURCE_LIMITS.cellChars);
  });

  it('A8: an answer with more rows than a page may hold is refused before one is looked at', async () => {
    // 4 MB hold a million empty rows; made into cells of 500 columns they are the whole memory.
    const trap = new Proxy(
      {},
      {
        get: () => {
          throw new Error('a row was looked at');
        },
        ownKeys: () => {
          throw new Error('a row was copied');
        },
      },
    );
    const rows = Array(SOURCE_LIMITS.pageRows + 1).fill(trap);
    for (const { key } of pipedriveFake.objects) {
      const answer = await pipedrive.read(ctxWith({ rows }), queryFor(key, FIELDS));
      expect([key, answer]).toEqual([key, { ok: false, code: 'bad_answer' }]);
    }
  });

  it('A8: more deals than were asked for are bad_answer, not a cursor that is refused later', async () => {
    const deals = Array.from({ length: 101 }, (_, i) => ({ id: i + 1 }));
    s.fault = listOf(`${V2}/deals`, () => deals);
    const d = await s.drive('deal_products');
    expect(d.end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(d.pages).toBe(0);
  });

  it('A8: an id JSON cannot hold exactly is bad_answer: two rows would become one', async () => {
    for (const id of ['9007199254740993', '1e300', '1.5']) {
      s.fault = async (req, real) => {
        const reply = await real();
        if ('hang' in reply || req.path !== `${V2}/persons`) return reply;
        return { ...reply, body: String(reply.body).replace('"id":1,', `"id":${id},`) };
      };
      const page = await s.page(await s.open(), { object: 'persons', fields: FIELDS });
      expect([id, page]).toEqual([id, { ok: false, code: 'bad_answer' }]);
    }
  });

  it('A8: an id over 500 characters is bad_answer: no index of a table could hold it', async () => {
    const row = (id: string) => (one: JsonObject) => ({ ...one, id });
    s.fault = listOf(`${V2}/persons`, ([one]) => [row('i'.repeat(500))(one ?? {})]);
    const most = await s.page(await s.open(), { object: 'persons', fields: FIELDS });
    expect(most).toMatchObject({ ok: true });
    s.fault = listOf(`${V2}/persons`, ([one]) => [row('i'.repeat(501))(one ?? {})]);
    const more = await s.page(await s.open(), { object: 'persons', fields: FIELDS });
    expect(more).toEqual({ ok: false, code: 'bad_answer' });
    const gone = listOf(`${V2}/persons`, ([one]) => [
      { ...row('i'.repeat(501))(one ?? {}), is_deleted: true },
    ]);
    s.fault = gone;
    const deleted = await s.page(await s.open(), { object: 'persons', fields: FIELDS });
    expect(deleted).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('A8: the options of a field are gone through once, not once for each chosen value', () => {
    let looked = 0;
    const options = Array.from({ length: 2_000 }, (_, i) => ({
      get value() {
        looked += 1;
        return String(i);
      },
      label: `L${i}`,
    }));
    for (let row = 0; row < 500; row += 1) {
      expect(choiceCell(['1999', 1_998], options)).toBe('L1999|L1998');
    }
    expect(looked).toBeLessThanOrEqual(2 * options.length);
  });

  it('A8: a cell of many choices ends soon after the longest a cell may be', () => {
    const options = [{ value: '1', label: 'x'.repeat(50_000) }];
    // Joined whole it would have 500 million characters.
    const cell = choiceCell(Array(10_000).fill('1'), options) ?? '';
    expect(cell.length).toBeGreaterThan(SOURCE_LIMITS.cellChars);
    expect(cell.length).toBeLessThan(4 * SOURCE_LIMITS.cellChars);
  });

  it('A8: a yes or no is looked up in the options once too', async () => {
    let looked = 0;
    const options = Array.from({ length: 2_000 }, (_, i) => ({
      get value() {
        looked += 1;
        return `o${i}`;
      },
      label: `L${i}`,
    }));
    const fields: SourceField[] = [{ ...field('open'), type: 'choice', options }];
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, open: true }));
    const answer = await pipedrive.read(ctxWith({ rows }), queryFor('persons', fields));
    expect(answer).toMatchObject({ ok: true });
    expect(looked).toBeLessThanOrEqual(2 * options.length);
  });

  it('A8: a flood of fields or labels is refused before one is looked at', async () => {
    const trap = new Proxy(
      {},
      {
        get: () => {
          throw new Error('a field was looked at');
        },
      },
    );
    const ctx = ctxWith({ rows: Array(20_001).fill(trap) });
    const cursors: [string, string | null][] = [
      ...pipedriveFake.objects.map(({ key }): [string, null] => [key, null]),
      ['leads', '{"part":"labels"}'],
      ['leads', '{"part":"custom"}'],
    ];
    for (const [object, cursor] of cursors) {
      const answer = await pipedrive.fields(ctx, { object, cursor, params: {} });
      expect([object, cursor, answer]).toEqual([object, cursor, { ok: false, code: 'bad_answer' }]);
    }
  });

  it('A8: long labels chosen in every row ask for fewer rows, before they fill the memory', async () => {
    const options = [
      { value: '1', label: 'a'.repeat(49_000) },
      { value: '2', label: 'b'.repeat(49_000) },
    ];
    const fields = Array.from({ length: 40 }, (_, i): SourceField => {
      return { ...field(`f${i}`), custom: true, type: 'multiChoice', options };
    });
    const chosen = Object.fromEntries(fields.map(({ key }) => [key, [1, 2]]));
    // A few hundred kilobytes from the vendor, 3.9 GB as cells.
    const rows = Array.from({ length: 1_000 }, (_, i) => ({ id: i + 1, custom_fields: chosen }));
    const read = (some: JsonObject[]) =>
      pipedrive.read(ctxWith({ rows: some }), queryFor('persons', fields));
    expect(await read(rows)).toEqual({ ok: false, code: 'too_large' });
    expect(await read(rows.slice(0, 10))).toMatchObject({ ok: true });
  });

  it('A8: a file whose record is a number JSON cannot hold is bad_answer, not on another record', async () => {
    s.fault = async (req, real) => {
      const reply = await real();
      if ('hang' in reply || req.path !== `${V1}/files`) return reply;
      const body = JSON.parse(String(reply.body)) as { data: JsonObject[] };
      const text = JSON.stringify({ ...body, data: [{ id: 1, name: 'f', deal_id: 'BIG' }] });
      return { ...reply, body: text.replace('"BIG"', '9007199254740993') };
    };
    expect(await s.tryAll('files')).toEqual({ ok: false, code: 'bad_answer' });
  });

  it.each([
    ['leads', `${V1}/leads`],
    ['leads', `${V1}/leads/archived`],
    ['notes', `${V1}/notes`],
  ])('A9: %s: a row added before the cursor of %s is noticed', async (object, path) => {
    const fields = await s.fields(object);
    let added = false;
    // One more row at the front of the vendor's list moves every later page by one.
    s.fault = listOf(path, (rows, start) =>
      added && start > 0 ? [{ ...rows[0], id: 'moved' }, ...rows.slice(0, -1)] : rows,
    );
    const d = await s.drive(object, {
      fields,
      afterPage: ({ raw }) => {
        const cursor = JSON.parse(raw.at(-1)?.cursor ?? '{}') as { part?: string; start?: number };
        const list = path.endsWith('archived') ? 'archived_leads' : object;
        if (cursor.part === list && cursor.start !== undefined) added = true;
      },
    });
    expect(added).toBe(true);
    expect(d.end).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
  });

  it('A9: files and the fields of leads: a row added before the cursor is noticed', async () => {
    let added = false;
    s.fault = listOf(`${V1}/files`, (rows, start) =>
      added && start > 0 ? [{ ...rows[0], id: 1 }, ...rows.slice(0, -1)] : rows,
    );
    const files = await s.tryAll('files', undefined, () => {
      added = true;
    });
    expect(files).toEqual({ ok: false, code: 'cursor_expired' });

    const defs = Array.from({ length: 700 }, (_, n) => ({ key: `f${n}`, name: 'X' }));
    s.fault = async (req, real) => {
      if (req.path !== `${V1}/leadFields`) return real();
      const start = Number(req.query.start);
      const data = defs.slice(start, start + 500);
      const more = start + data.length < defs.length;
      const additional_data = { start, limit: 500, more_items_in_collection: more };
      return json({ success: true, data, additional_data });
    };
    const fields = await s.tryAll('fields', 'leads', () => defs.unshift({ key: 'new', name: 'X' }));
    expect(fields).toEqual({ ok: false, code: 'cursor_expired' });
  });

  it('A9: a row that is in both lists comes twice, never not at all', async () => {
    const [deal] = (pipedriveFake.objects.find(({ key }) => key === 'deals')?.rows ?? []).map(
      ({ id }) => id,
    );
    // Archived after the first list was read: the second one has it too.
    s.fault = listOf(`${V2}/deals/archived`, (rows) => [{ ...rows[0], id: Number(deal) }, ...rows]);
    const d = await s.drive('deals');
    expect(d.end.state).toBe('done');
    expect(d.log.filter(({ id }) => id === deal)).toHaveLength(2);
    const archived = d.rows.get(deal ?? '')?.cells.get('is_archived');
    expect(archived).toBe('true');
  });

  it('A9: a line that goes between two pages of lines hides no other', async () => {
    const lines = pipedriveFake.objects.find(({ key }) => key === 'deal_products')?.rows ?? [];
    const d = await s.drive('deal_products', {
      state: { ...STATE, size: 1 },
      maxPages: 40,
      afterPage: ({ log }) => {
        const [first] = log;
        if (log.length === 1 && first) s.world.deleteRow('deal_products', first.id);
      },
    });
    expect(d.end.state).toBe('done');
    expect([...d.rows.keys()].sort()).toEqual(lines.map(({ id }) => id).sort());
  });
});

// ---------- A6, A7 ----------

describe('a read that never ends', () => {
  usingSample();
  let clock: KitClock;
  beforeEach(() => {
    clock = kitClock(Date.parse('2026-12-23T10:00:00.000Z'));
  });

  it('A6: new cursors with rows end at the limit of rows', async () => {
    const open = await scripted((n) => pageOf([`r${n}`], { cursor: `c${n}` }));
    const answer = await slice(open, null, { clock, limits: { rows: 40 } });
    expect(answer).toMatchObject({ state: 'stopped', code: 'too_many_rows', read: { rows: 40 } });
  });

  it('A6: two cursors in turn end at the same limits, with rows and without', async () => {
    const turn = (ids: string[]) => scripted((n) => pageOf(ids, { cursor: `c${n % 2}` }));
    const rows = await slice(await turn(['a']), { ...STATE, rows: 249_990 }, { clock });
    expect(rows).toMatchObject({ state: 'stopped', code: 'too_many_rows' });
    const none = await slice(await turn([]), { ...STATE, emptyPages: 5_990 }, { clock });
    expect(none).toMatchObject({ state: 'stopped', code: 'bad_answer' });
  });

  it('A6: a row now and then between empty pages does not keep a read alive for years', async () => {
    const open = await scripted((n) => pageOf(n % 3 === 0 ? [`r${n}`] : [], { cursor: `c${n}` }));
    const some = await slice(open, null, { clock, limits: { rows: 2 } });
    // A page with a row ends the count of those in a row, not the one of the whole read.
    expect(some.read).toMatchObject({ rows: 2, emptyPages: 2, emptyInAll: 6 });
    const late = await slice(open, { ...some.read, emptyInAll: 499_995 }, { clock });
    expect(late).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(late.read).toMatchObject({ emptyInAll: 500_000 });
  });

  it('A6: two cursors in turn that repeat deleted ids end at the pages without rows in all', async () => {
    // Without the limit the read would be done after 50 pages, not go on for ever.
    const open = await scripted((n) =>
      pageOf([], { deleted: ['gone'], ...(n < 50 && { cursor: `c${n % 2}` }) }),
    );
    const handed: SourcePage[] = [];
    const end = await slice(
      open,
      { ...STATE, emptyInAll: 499_995 },
      { clock, onPage: async (page) => void handed.push(page) },
    );
    expect(end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(end.read).toMatchObject({ rows: 0, emptyPages: 0, emptyInAll: 500_000 });
    expect(handed).toHaveLength(5);
  });

  it('A6: a vendor that asks to wait a day after each page is quota_spent after a week', async () => {
    const open = await scripted((n) => pageOf([`r${n}`], { cursor: `c${n}`, waitMs: DAY }));
    const from = clock.now().getTime();
    const end = await toTheEnd(open, clock, 60);
    expect(end).toMatchObject({ state: 'stopped', code: 'quota_spent', read: { rows: 8 } });
    expect((clock.now().getTime() - from) / DAY).toBeCloseTo(7, 1);
    if (end === null) return;
    // What was read stays, and a person who lets it go on gets a new week.
    expect(end.read).toMatchObject({ cursor: 'c8', done: false });
    expect(end.read).not.toHaveProperty('waitedMs');
    expect(await slice(open, end.read, { clock })).toMatchObject({ state: 'again' });
  });

  it('A6: a vendor that refuses for hours between any two pages is quota_spent too', async () => {
    let good = 0;
    let refusedSince = 0;
    const open = await scripted(() => {
      const now = clock.now().getTime();
      if (refusedSince === 0) refusedSince = now;
      if (now - refusedSince < 20 * 3_600_000) return { code: 'rate_limited' };
      refusedSince = 0;
      good += 1;
      return pageOf([`r${good}`], { cursor: `c${good}` });
    });
    const end = await toTheEnd(open, clock, 1_000);
    expect(end).toMatchObject({ state: 'stopped', code: 'quota_spent' });
    expect(good).toBeGreaterThan(5);
    expect(good).toBeLessThan(10);
  });

  it('A6: the pace of the source is no wait of the vendor', async () => {
    const open = await scripted((n) => pageOf([`r${n}`], n < 9 ? { cursor: `c${n}` } : {}));
    const answer = await slice(open, null, { clock });
    expect(answer).toMatchObject({ state: 'done', read: { rows: 9 } });
    expect(answer.read).not.toHaveProperty('waitedMs');
  });

  it('A6: too_large at every size ends at size 1, whatever size was saved', async () => {
    const open = await scripted(() => ({ code: 'too_large' }));
    const answer = await slice(open, { ...STATE, size: 1_000 }, { clock });
    expect(answer).toMatchObject({ state: 'stopped', code: 'too_large', read: { size: 1 } });
  });

  it('A6: a next place by offset that does not move ends the read (Pipedrive)', async () => {
    await s.close();
    s = await startSource(pipedrive, pipedriveFake);
    const fields = await s.fields('notes');
    const d = await s.drive('notes', {
      fields,
      maxPages: 5,
      afterPage: () => {
        s.fault = faults.edit(pipedriveFake, { next: '500' });
      },
    });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(d.pages).toBe(1);
  });

  it('A7: a hang in the second call of a page is one timeout, and nothing of the page is kept', async () => {
    const outcomes: (string | undefined)[] = [];
    const open = await opened({
      pace: { minIntervalMs: 0, pageSize: 3, maxCalls: 2, timeoutMs: 2_000 },
      async read(ctx) {
        const first = await ctx.call('import_account', {});
        s.once = { fault: faults.hang(), timeoutMs: 300 };
        const second = await ctx.call('import_account', {});
        outcomes.push(first.ok ? 'ok' : first.code, second.ok ? 'ok' : second.code);
        return second.ok ? { ok: true, value: pageOf(['p1']) } : second;
      },
    });
    const saved: SourcePage[] = [];
    const answer = await slice(open, null, {
      clock,
      onPage: async (page) => void saved.push(page),
    });
    expect(outcomes).toEqual(['ok', 'unavailable']);
    expect(answer).toMatchObject({
      state: 'again',
      code: 'unavailable',
      read: { cursor: null, rows: 0, refusals: { tries: 1, timeouts: 1 } },
    });
    expect(saved).toEqual([]);
  });

  it('A7: no page starts after an onPage that took the time of the slice', async () => {
    let asked = 0;
    const open = await scripted((n) => {
      asked = n;
      return pageOf([`r${n}`], { cursor: `c${n}` });
    });
    const answer = await slice(open, null, { clock, onPage: async () => clock.advance(13_000) });
    expect(answer).toMatchObject({ state: 'again', read: { rows: 1 } });
    expect(asked).toBe(1);
  });
});

describe('a question of a signed-in connection never ends late', () => {
  usingSample(1);

  it.each([
    // The worst case of a question of the sample is 4 s, so 11 s are left for the refresh (V4).
    [10_900, { ok: true }, 1],
    [11_000, { ok: false, code: 'unavailable' }, 0],
  ])('A7: after a token refresh of %i ms a question answers %o', async (ms, want, sent) => {
    const open = await opened();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.mocked(refreshConnection).mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + ms);
      return { ok: true, refreshed: true };
    });
    s.requests.length = 0;
    expect(await askSource(open, 'account', {})).toMatchObject(want);
    expect(s.requests).toHaveLength(sent);
  });
});
