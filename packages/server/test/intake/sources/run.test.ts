// The runner of the sources (src/intake/sources/run.ts), rule by rule: which connection a source
// is bound to, what its `ctx` can do, how an answer is judged and cleaned, and when a slice goes on,
// waits and stops. The connections, the gate and the vendor are those of kit.ts; the source is the
// sample with the question under test written anew. `callConnector` and `refreshConnection` are the
// real ones, except in a call that says otherwise.
import type { JsonObject } from '@erp/config';
import { getTenantDb, TransactionTimeoutError } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../../src/adapters/egress.ts';
import { callConnector } from '../../../src/connectors/call.ts';
import {
  type ConnectorCallResult,
  ConnectorInputError,
  type RefreshResult,
  readConnection,
  removeConnection,
  storeTokens,
  updateConnection,
} from '../../../src/connectors/index.ts';
import { refreshConnection } from '../../../src/connectors/oauth/refresh.ts';
import {
  askSource,
  type CallOutcome,
  type Cell,
  type IntakeSource,
  type OpenSource,
  type Outcome,
  openSource,
  type ReadQuery,
  type ReadState,
  readPage,
  readSlice,
  type SliceOptions,
  type SliceQuery,
  type SliceResult,
  type SourceContext,
  type SourceField,
  type SourcePage,
  type SourceQuestions,
} from '../../../src/intake/sources/index.ts';
import { seedTenant } from '../../../src/testing.ts';
import { sample, sampleFake, sampleWith } from './fakes/sample.ts';
import { type KitClock, kitClock, prepareKit, type StartedSource, startSource } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../../src/connectors/call.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/connectors/call.ts')>();
  return { ...real, callConnector: vi.fn(real.callConnector) };
});
vi.mock('../../../src/connectors/oauth/refresh.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/connectors/oauth/refresh.ts')>();
  return { ...real, refreshConnection: vi.fn(real.refreshConnection) };
});

const calling = vi.mocked(callConnector);
const refreshing = vi.mocked(refreshConnection);

const DAY = 86_400_000;
const off = { ok: false, code: 'connection_off' };
const badAnswer = { ok: false, code: 'bad_answer' };

/** What the runner logged in one test. */
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args.map(String).join(' '));
  });
  calling.mockClear();
  refreshing.mockClear();
});
afterEach(() => vi.mocked(console.error).mockRestore());

// ---------- a source with one question written anew ----------

let s: StartedSource;

/** One connection for a group of tests: the pasted token (0) or the signed-in one (1). */
function connected(entry: 0 | 1 = 0): void {
  beforeAll(async () => {
    await prepareKit();
    s = await startSource(sample, sampleFake, { entry: sampleFake.entries[entry] });
  }, 60_000);
  afterAll(() => s.close());
}

async function opened(over: Partial<IntakeSource> = {}): Promise<OpenSource> {
  const { connectionId, features } = s;
  const source = { ...sample, ...over };
  const open = await openSource(s.db, s.actor, { connectionId, source, features });
  if (!open.ok) throw new Error(`openSource answers ${open.code}`);
  return open.value;
}

const answers = (value: unknown) => async () => ({ ok: true, value }) as never;

/** What `ctx.call` answers inside a question. */
async function called(operation = 'import_account', input = {}): Promise<CallOutcome> {
  let outcome: CallOutcome | undefined;
  const open = await opened({
    async account(ctx) {
      outcome = await ctx.call(operation, input);
      return { ok: true, value: { id: null, label: null } };
    },
  });
  await askSource(open, 'account', {});
  if (outcome === undefined) throw new Error('the source was not asked');
  return outcome;
}

const field = (column: string): SourceField => ({
  key: column,
  column,
  label: column,
  custom: false,
  type: 'text',
});
const FIELDS = [field('id'), field('name')];

/** A good page of `things` with these ids, and whatever is changed in it. */
function pageOf(ids: readonly string[], change: Partial<SourcePage> = {}): SourcePage {
  return {
    table: { name: 'things', columns: ['id', 'name'], rows: ids.map((id): Cell[] => [id, 'x']) },
    ids: [...ids],
    changedAt: ids.map(() => null),
    cursor: null,
    ...change,
  };
}

const query = (over: Partial<ReadQuery> = {}): ReadQuery => ({
  object: 'things',
  fields: FIELDS,
  params: {},
  since: null,
  cursor: null,
  size: 3,
  ...over,
});

describe('openSource', () => {
  connected();
  /** The sample with a feature of its own, so that all three features differ. */
  const source = { ...sample, feature: 'connectors.slack' as const };
  const ALL = ['connectors.core', 'connectors.http', 'connectors.slack'];
  const open = (over: Partial<Parameters<typeof openSource>[2]> = {}, db = s.db) =>
    openSource(db, s.actor, { connectionId: s.connectionId, source, features: ALL, ...over });

  it('shows the source and the connector, and nothing a source is given', async () => {
    const answer = await open();
    expect(answer).toStrictEqual({ ok: true, value: { source: 'sample', connector: 'sample' } });
    if (!answer.ok) return;
    expect(Reflect.ownKeys(answer.value)).toEqual(['source', 'connector']);
    expect(Object.isFrozen(answer.value)).toBe(true);
  });

  it('refuses the connection of another tenant, and an id that is none', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const other = await seedTenant({
      subdomain: `run${tag}`,
      plan: `run${tag}`,
      users: [`run${tag}@example.test`],
    });
    expect(await open({}, getTenantDb(other.tenantId))).toEqual(off);
    expect(await open({ connectionId: crypto.randomUUID() })).toEqual(off);
    expect(await open({ connectionId: `${s.connectionId}' or true --` })).toEqual(off);
    expect(calling).not.toHaveBeenCalled();
  });

  it('refuses a connection of a connector the source does not name', async () => {
    expect(await open({ source: { ...source, connectors: ['sample_signin'] } })).toEqual(off);
  });

  it('refuses a disabled connection', async () => {
    await setStatus('disabled');
    expect(await open()).toEqual(off);
    await setStatus('active');
    expect(await open()).toMatchObject({ ok: true });
  });

  it.each(ALL)('refuses when the feature %s is off', async (feature) => {
    expect(await open({ features: ALL.filter((key) => key !== feature) })).toEqual(off);
  });

  it('refuses a signed-in connection when connectors.oauth is off', async () => {
    const signedIn = await startSource(sample, sampleFake, { entry: sampleFake.entries[1] });
    try {
      const { connectionId } = signedIn;
      const features = [...ALL, 'connectors.oauth'];
      expect(await open({ connectionId, features })).toMatchObject({ ok: true });
      expect(await open({ connectionId, features: ALL })).toEqual(off);
    } finally {
      await signedIn.close();
      await reconnected();
    }
  });

  it('answers unavailable when our database fails, and logs the class only', async () => {
    const error = Object.assign(new Error('password=hunter2'), { code: 'CONNECTION_CLOSED' });
    const db = { tenantId: s.db.tenantId, read: () => Promise.reject(error) };
    expect(await open({}, db)).toEqual({ ok: false, code: 'unavailable' });
    expect(logged).toEqual(['intake source sample: openSource threw Error']);
  });

  it('takes only what openSource made', async () => {
    const forged: OpenSource = { source: 'sample', connector: 'sample' };
    await expect(askSource(forged, 'account', {})).rejects.toThrow(/not a result of openSource/);
    await expect(readPage({ ...(await opened()) }, query())).rejects.toThrow(TypeError);
  });
});

/** `status` of the connection, as the settings page sets it. */
async function setStatus(status: 'active' | 'disabled'): Promise<void> {
  const row = await readConnection(s.db, s.connectionId);
  if (row === null) throw new Error('the connection is gone');
  const { id, version: expectedVersion } = row;
  await updateConnection(s.db, s.actor, { id, expectedVersion, status });
}

/** The gate is one for the process: after another source was closed, this one starts anew. */
async function reconnected(): Promise<void> {
  await s.close();
  s = await startSource(sample, sampleFake, { entry: s.entry });
}

describe('ctx.call', () => {
  connected();
  const failed = (
    code: string,
    more: { status?: number; transient?: boolean; detail?: JsonObject } = {},
  ) => ({ ok: false, code, ms: 1, transient: false, ...more }) as ConnectorCallResult;

  it.each([
    [{ error: 'cursor_expired' }, 'cursor_expired'],
    [{ error: 'quota_spent', waitMs: 5 }, 'quota_spent'],
    [{ error: 'Your plan has ended' }, 'refused'],
    [{ error: null, code: 'not_found' }, 'refused'],
  ])('the reason an operation reads of an error answer, %o, is %s', async (detail, code) => {
    calling.mockResolvedValueOnce(failed('http_422', { status: 422, detail }));
    expect(await called()).toStrictEqual({ ok: false, code, status: 422 });
  });

  it('a token taken out of the box after openSource is signed_out, and nothing is sent', async () => {
    const open = await opened();
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [s.db.tenantId]);
      await c.query(
        `update tenant.integration_connections set secret_box = null, secret_names = '{}'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [s.db.tenantId, s.connectionId],
      );
      await c.query('commit');
    });
    const before = s.requests.length;
    expect(await askSource(open, 'account', {})).toEqual({ ok: false, code: 'signed_out' });
    expect(s.requests).toHaveLength(before);
    await reconnected();
  });

  it.each([
    [failed('oauth_refresh_failed'), { code: 'signed_out' }],
    [failed('oauth_not_connected'), { code: 'signed_out' }],
    [failed('oauth_no_refresh_token'), { code: 'signed_out' }],
    [failed('secrets_unavailable'), { code: 'signed_out' }],
    [failed('secret_unknown'), { code: 'signed_out' }],
    [failed('http_401', { status: 401 }), { code: 'signed_out', status: 401 }],
    [failed('http_403', { status: 403 }), { code: 'not_allowed', status: 403 }],
    [failed('http_404', { status: 404 }), { code: 'not_found', status: 404 }],
    [failed('http_429', { status: 429, transient: true }), { code: 'rate_limited', status: 429 }],
    [failed('response_too_large'), { code: 'too_large' }],
    [failed('oauth_refresh_busy', { transient: true }), { code: 'unavailable' }],
    [failed('timeout', { transient: true }), { code: 'unavailable' }],
    [failed('dns_failed', { transient: true }), { code: 'unavailable' }],
    [failed('http_503', { status: 503, transient: true }), { code: 'unavailable', status: 503 }],
    [failed('invalid_input'), { code: 'refused' }],
    [failed('host_not_allowed'), { code: 'refused' }],
    [failed('oauth_not_configured'), { code: 'refused' }],
    [failed('constructor'), { code: 'refused' }],
  ])('%o becomes %o', async (result, want) => {
    calling.mockResolvedValueOnce(result);
    expect(await called()).toStrictEqual({ ok: false, ...want });
  });

  it('V1: a failure keeps its status, so a source can make a 400 cursor_expired', async () => {
    s.world.expireCursors();
    calling.mockResolvedValueOnce(failed('http_400', { status: 400 }));
    expect(await called()).toStrictEqual({ ok: false, code: 'refused', status: 400 });
    const open = await opened();
    calling.mockResolvedValueOnce(failed('http_400', { status: 400 }));
    const q = query({ object: 'people', cursor: 'abc' });
    expect(await readPage(open, q)).toEqual({ ok: false, code: 'cursor_expired' });
  });

  it.each(['connection_missing', 'connection_disabled', 'connector_off'])(
    'V5: %s is connection_off',
    async (code) => {
      calling.mockResolvedValueOnce(failed(code));
      expect(await called()).toStrictEqual({ ok: false, code: 'connection_off' });
    },
  );

  it('V5: a connection switched off, or removed, after openSource is connection_off', async () => {
    const open = await opened();
    await setStatus('disabled');
    expect(await askSource(open, 'account', {})).toEqual(off);
    await setStatus('active');
    expect(await askSource(open, 'account', {})).toMatchObject({ ok: true });
    await removeConnection(s.db, s.actor, s.connectionId);
    expect(await askSource(open, 'account', {})).toEqual(off);
    expect(s.requests).toHaveLength(1);
    await reconnected();
  });

  it.each([
    ['rate_limited', 'rate_limited'],
    ['cursor_expired', 'cursor_expired'],
    ['Your plan has ended', 'bad_answer'],
    ['toString', 'bad_answer'],
    [{ message: 'no' }, 'bad_answer'],
    [null, 'bad_answer'],
  ])('an output { error: %o } is %s', async (error, code) => {
    const output = { error, items: [] };
    calling.mockResolvedValueOnce({ ok: true, status: 200, output, ms: 1 });
    expect(await called()).toStrictEqual({ ok: false, code, status: 200 });
  });

  it('refuses an operation the source does not list, without a call', async () => {
    for (const name of ['me', 'import_purge', 'toString', '__proto__', '']) {
      expect(await called(name)).toStrictEqual({ ok: false, code: 'refused' });
    }
    // The connector has this one, the source does not name it.
    const outcomes: CallOutcome[] = [];
    const open = await opened({
      operations: ['import_objects'],
      async account(ctx) {
        outcomes.push(await ctx.call('import_account', {}));
        return { ok: true, value: { id: null, label: null } };
      },
    });
    await askSource(open, 'account', {});
    expect(outcomes).toEqual([{ ok: false, code: 'refused' }]);
    expect(calling).not.toHaveBeenCalled();
  });

  it('refuses more calls than maxCalls in one question, and counts each question anew', async () => {
    const outcomes: CallOutcome[] = [];
    const open = await opened({
      async account(ctx) {
        // At once and one after the other.
        const two = [ctx.call('import_account', {}), ctx.call('import_account', {})];
        outcomes.push(...(await Promise.all([...two, ctx.call('import_account', {})])));
        outcomes.push(await ctx.call('import_account', {}));
        return { ok: true, value: { id: null, label: null } };
      },
    });
    await askSource(open, 'account', {});
    expect(outcomes.map((o) => (o.ok ? 'ok' : o.code))).toEqual(['ok', 'ok', 'refused', 'refused']);
    await askSource(open, 'account', {});
    expect(calling).toHaveBeenCalledTimes(4);
  });

  it('refuses a call after its question ended, whatever became of the question', async () => {
    const kept: SourceContext[] = [];
    const open = await opened({
      async account(ctx) {
        kept.push(ctx);
        return { ok: true, value: { id: null, label: null } };
      },
      async users(ctx) {
        kept.push(ctx);
        throw new Error('no');
      },
    });
    await askSource(open, 'account', {});
    await askSource(open, 'users', { cursor: null, params: {} });
    expect(kept).toHaveLength(2);
    for (const ctx of kept) {
      expect(await ctx.call('import_account', {})).toStrictEqual({ ok: false, code: 'refused' });
    }
    expect(calling).not.toHaveBeenCalled();
  });

  it('waits for a call the source left running', async () => {
    let over = false;
    const open = await opened({
      async account(ctx) {
        void ctx.call('import_account', {}).then(() => {
          over = true;
        });
        return { ok: true, value: { id: 'a', label: null } };
      },
    });
    expect(await askSource(open, 'account', {})).toMatchObject({ ok: true });
    expect(over).toBe(true);
  });

  it('gives the source no more than call, connector and now', async () => {
    let seen: SourceContext | undefined;
    const open = await opened({
      async account(ctx) {
        seen = ctx;
        return { ok: true, value: { id: null, label: null } };
      },
    });
    await askSource(open, 'account', {});
    expect(Reflect.ownKeys(seen ?? {}).sort()).toEqual(['call', 'connector', 'now']);
    expect(Object.isFrozen(seen)).toBe(true);
  });

  it('records each call with the source import, for this connection only', async () => {
    const input = { connectionId: crypto.randomUUID(), source: 'test' };
    expect(await called('import_account', input)).toMatchObject({ ok: true });
    expect(calling.mock.calls[0]?.[2]).toStrictEqual({
      connectionId: s.connectionId,
      operation: 'import_account',
      input,
      source: 'import',
      features: s.features,
    });
    const rows = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [s.db.tenantId]);
      const found = await c.query(
        'select distinct source from tenant.connector_calls where connection_id = $1::uuid',
        [s.connectionId],
      );
      await c.query('commit');
      return found;
    });
    expect(rows).toEqual([{ source: 'import' }]);
  });

  // ---------- V2, made narrower ----------

  it.each([
    ['a TypeError', () => (JSON.parse('null') as { rows: unknown[] }).rows],
    ['a SyntaxError', () => JSON.parse('<html>')],
    ['an address that is none', () => new URL('no address')],
    [
      'the wrong bytes',
      () => new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array([255])),
    ],
    [
      'an error with a code of Node',
      () => {
        throw Object.assign(new Error('no'), { code: 'ERR_INVALID_STATE' });
      },
    ],
    [
      'an error with a text of the vendor',
      () => {
        throw Object.assign(new Error('Quay 3'), { name: 'Quay 3', constructor: { name: 'Quay' } });
      },
    ],
    [
      'nested without end',
      () => {
        let deep: unknown[] = [];
        for (let i = 0; i < 20_000; i += 1) deep = [deep];
        return { deep };
      },
    ],
  ])('V2: an operation that fails on an answer with %s is bad_answer', async (_name, read) => {
    const { source, fake } = sampleWith({
      operations: { import_account: () => ({ read: read as never }) },
    });
    const own = await startSource(source, fake);
    try {
      const open = await own.open();
      expect(await askSource(open, 'account', {})).toEqual(badAnswer);
      expect(own.outcomes).toStrictEqual([badAnswer]);
      expect(own.requests).toHaveLength(1);
      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatch(/^intake source sample: a call threw [A-Za-z]+Error$|threw Error$/);
      expect(logged.join()).not.toMatch(/Quay|html/);
    } finally {
      await own.close();
      await reconnected();
    }
  });

  it('V2: an answer an operation refuses with a ConnectorInputError is bad_answer', async () => {
    const read = () => {
      throw new ConnectorInputError('invalid', 'next');
    };
    const { source, fake } = sampleWith({ operations: { import_account: () => ({ read }) } });
    const own = await startSource(source, fake);
    try {
      const open = await own.open();
      expect(await askSource(open, 'account', {})).toEqual(badAnswer);
      expect(own.outcomes).toStrictEqual([badAnswer]);
      expect(own.requests).toHaveLength(1);
      // `callConnector` catches it and answers `invalid_answer`: nothing was thrown, so no line.
      expect(logged).toEqual([]);
    } finally {
      await own.close();
      await reconnected();
    }
  });

  it('V2: a fault of our own database inside callConnector is unavailable', async () => {
    // A real one of the driver: the text is no uuid.
    const pg = await withConn('admin', 'tenant', (c) => c.query(`select 'secret'::uuid`)).catch(
      (error: unknown) => error,
    );
    const faults = [
      pg,
      new TransactionTimeoutError(5_000),
      Object.assign(new Error('write CONNECTION_CLOSED'), { code: 'CONNECTION_CLOSED' }),
      Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' }),
      // What the driver throws when a TLS alert ends its handshake.
      Object.assign(new Error('ssl3_read_bytes'), { code: 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR' }),
    ];
    for (const fault of faults) {
      calling.mockRejectedValueOnce(fault);
      expect(await called()).toStrictEqual({ ok: false, code: 'unavailable' });
    }
    expect(logged[0]).toBe('intake source sample: a call threw PostgresError');
    expect(logged[1]).toBe('intake source sample: a call threw TransactionTimeoutError');
    expect(logged.join()).not.toContain('secret');
  });

  it('V2: a call record our database refuses is unavailable, and the read waits', async () => {
    const { connectionId, features } = s;
    // The real path: the record names an actor whose id is no uuid.
    const actor = { ...s.actor, userId: 'nobody' };
    const open = await openSource(s.db, actor, { connectionId, source: sample, features });
    if (!open.ok) throw new Error(open.code);
    expect(await askSource(open.value, 'account', {})).toEqual({ ok: false, code: 'unavailable' });
    const answer = await slice(open.value, { object: 'people', fields: FIELDS });
    expect(answer).toMatchObject({ state: 'again', code: 'unavailable' });
  });
});

describe('askSource', () => {
  connected(1);
  const page = { cursor: null, params: {} };
  const ask = async <K extends keyof SourceQuestions>(
    what: K,
    value: unknown,
    q: object = page,
  ): Promise<Outcome<SourceQuestions[K]['answer']>> =>
    askSource(await opened({ [what]: answers(value) }), what, q as SourceQuestions[K]['query']);

  const object = { key: 'a', label: 'A', idField: 'id', count: null, changes: 'full' };
  const good = {
    objects: object,
    fields: field('a'),
    pipelines: {
      id: 'p',
      label: 'P',
      object: 'deals',
      field: 'stage',
      stages: [{ id: 's', label: 'S', order: 0.5, outcome: null }],
    },
    users: { id: 'u', name: 'U', email: null, active: false, role: null },
    files: { id: 'f', name: 'F', size: 0, object: 'deals', recordId: 'd' },
  } as const;
  const lists = Object.keys(good) as (keyof typeof good)[];

  it('answers not_found for a member the source has not, and asks nobody', async () => {
    const open = await opened({ files: undefined });
    expect(await askSource(open, 'files', page)).toEqual({ ok: false, code: 'not_found' });
    expect(refreshing).not.toHaveBeenCalled();
  });

  it('refreshes the token first, once, and answers the code when that fails', async () => {
    const open = await opened();
    expect(await askSource(open, 'account', {})).toMatchObject({ ok: true });
    // The first is the runner's, the second the one of `callConnector`.
    expect(refreshing.mock.calls.map(([, , , options]) => options.within)).toEqual([80, 60]);
    const codes: [RefreshResult | Error, string][] = [
      [{ ok: false, code: 'oauth_refresh_failed', transient: false }, 'signed_out'],
      [{ ok: false, code: 'oauth_refresh_busy', transient: true }, 'unavailable'],
      [{ ok: false, code: 'http_429', transient: true }, 'rate_limited'],
      [{ ok: false, code: 'connection_missing', transient: false }, 'connection_off'],
      [new Error('of our own'), 'unavailable'],
    ];
    calling.mockClear();
    for (const [result, code] of codes) {
      if (result instanceof Error) refreshing.mockRejectedValueOnce(result);
      else refreshing.mockResolvedValueOnce(result);
      expect(await askSource(open, 'account', {})).toEqual({ ok: false, code });
    }
    expect(calling).not.toHaveBeenCalled();
  });

  it('gives every list as it is, without members nobody asked for', async () => {
    for (const what of lists) {
      const value = { items: [{ ...good[what], raw: 'x' }], cursor: 'next', raw: 'x' };
      expect(await ask(what, value)).toStrictEqual({
        ok: true,
        value: { items: [good[what]], cursor: 'next' },
      });
    }
    const account = { id: '1', label: 'A', raw: 'x' };
    expect(await ask('account', account, {})).toStrictEqual({
      ok: true,
      value: { id: '1', label: 'A' },
    });
  });

  it('V3: cleans every text, and refuses an id that becomes empty', async () => {
    const dirty = (text: string) => `${text}\u0000\ud800`;
    const clean = (text: string) => `${text}\ufffd`;
    const options = [{ value: dirty('1'), label: dirty('One') }];
    const value = {
      items: [{ ...field(dirty('a')), refersTo: dirty('b'), options }],
      cursor: dirty('c'),
    };
    expect(await ask('fields', value)).toEqual({
      ok: true,
      value: {
        items: [
          {
            ...field(clean('a')),
            refersTo: clean('b'),
            options: [{ value: clean('1'), label: clean('One') }],
          },
        ],
        cursor: clean('c'),
      },
    });
    for (const what of ['pipelines', 'users', 'files'] as const) {
      const items = [{ ...good[what], id: '\u0000' }];
      expect([what, await ask(what, { items, cursor: null })]).toEqual([what, badAnswer]);
    }
    const items = [{ ...object, key: '\u0000' }];
    expect(await ask('objects', { items, cursor: null })).toEqual(badAnswer);
    expect(await ask('account', { id: '\u0000', label: null }, {})).toEqual(badAnswer);
  });

  it.each([
    ['1,001 items', { items: Array(1_001).fill(object), cursor: null }],
    ['a hole in the list', { items: Array(1), cursor: null }],
    ['no list', { items: { 0: object, length: 1 }, cursor: null }],
    ['an object key of 201 characters', { items: [{ ...object, key: 'k'.repeat(201) }] }],
    ['an unknown kind of changes', { items: [{ ...object, changes: 'toString' }], cursor: null }],
    ['a count of half a row', { items: [{ ...object, count: 0.5 }], cursor: null }],
    ['a label that is no text', { items: [{ ...object, label: { en: 'A' } }], cursor: null }],
    ['no cursor', { items: [object] }],
    ['an empty cursor', { items: [object], cursor: '' }],
    ['a cursor of 65,537 characters', { items: [object], cursor: 'c'.repeat(65_537) }],
    ['the cursor just used', { items: [object], cursor: 'used' }],
    ['a notice with a text', { items: [], cursor: null, notices: [{ code: 'Oh no', count: 1 }] }],
    ['nothing', undefined],
  ])('refuses a list with %s', async (_name, value) => {
    expect(await ask('objects', value, { ...page, cursor: 'used' })).toEqual(badAnswer);
  });

  it('takes the largest list: 1,000 items, a key of 200 and a cursor of 65,536 characters', async () => {
    const items = Array(1_000).fill({ ...object, key: 'k'.repeat(200) });
    const value = { items, cursor: 'c'.repeat(65_536) };
    expect(await ask('objects', value)).toEqual({ ok: true, value });
  });

  it('V2: what the source throws, or answers in another shape, is bad_answer', async () => {
    const wrong: (() => unknown)[] = [
      () => {
        throw new Error('Quay 3');
      },
      () => Promise.reject('Quay 3'),
      () => undefined,
      () => ({ ok: 'yes', value: { id: null, label: null } }),
      () => ({ ok: false, code: 'Quay 3' }),
    ];
    for (const account of wrong) {
      const open = await opened({ account: account as never });
      expect(await askSource(open, 'account', {})).toStrictEqual(badAnswer);
    }
    expect(logged.join()).not.toContain('Quay');
  });

  it('answers the code of the source and nothing beside it', async () => {
    const failure = { ok: false, code: 'not_allowed', status: 403, text: 'Quay 3' };
    const open = await opened({ account: async () => failure as never });
    expect(await askSource(open, 'account', {})).toStrictEqual({ ok: false, code: 'not_allowed' });
  });
});

describe('readPage', () => {
  connected();
  const read = async (page: unknown, q: Partial<ReadQuery> = {}) =>
    readPage(await opened({ read: answers(page) }), query(q));
  const table = pageOf(['1']).table;

  it('gives a good page whole, without members nobody asked for', async () => {
    const page = pageOf(['1', '2'], {
      changedAt: ['2026-03-01T08:00:00.000Z', '2026-03-01'],
      deleted: ['3'],
      mark: 'm',
      waitMs: 1.5,
      notices: [{ code: 'left_out', object: 'things', column: 'name', count: 2 }],
    });
    expect(await read({ ...page, raw: 'x' })).toStrictEqual({
      ok: true,
      value: { page, cutCells: 0 },
    });
  });

  it('takes 1,000 rows and 500 columns, and refuses one more of each', async () => {
    const ids = Array.from({ length: 1_001 }, (_, i) => `r${i}`);
    expect(await read(pageOf(ids.slice(1)))).toMatchObject({ ok: true });
    expect(await read(pageOf(ids))).toEqual(badAnswer);
    const wide = (n: number) => {
      const fields = Array.from({ length: n }, (_, i) => field(`c${i}`));
      const columns = fields.map((f) => f.column);
      const rows = [columns.map(() => 'x')];
      return read(pageOf(['1'], { table: { name: 'things', columns, rows } }), { fields });
    };
    expect(await wide(500)).toMatchObject({ ok: true });
    expect(await wide(501)).toEqual(badAnswer);
  });

  it.each([
    ['another order of columns', { table: { ...table, columns: ['name', 'id'] } }],
    ['a column less', { table: { ...table, columns: ['id'] } }],
    [
      'a column more',
      { table: { name: 'things', columns: ['id', 'name', 'x'], rows: [['1', 'x', 'y']] } },
    ],
    ['the name of another object', { table: { ...table, name: 'others' } }],
    ['a short row', { table: { ...table, rows: [['1']] } }],
    ['a long row', { table: { ...table, rows: [['1', 'x', 'y']] } }],
    ['a hole in a row', { table: { ...table, rows: [Array(2)] } }],
    ['a cell that is a number', { table: { ...table, rows: [['1', 7]] } }],
    ['no table', { table: null }],
    ['an id less', { ids: [] }],
    ['an id more', { ids: ['1', '2'] }],
    ['an empty id', { ids: [''] }],
    ['an id that is a number', { ids: [1] }],
    ['no time', { changedAt: [] }],
    ['a time isoTime did not write', { changedAt: ['2026-03-01T08:00:00Z'] }],
    ['a time that is text of the vendor', { changedAt: ['yesterday'] }],
    ['a time that is undefined', { changedAt: [undefined] }],
    ['an empty deleted id', { deleted: ['\u0000'] }],
    ['1,001 deleted ids', { deleted: Array(1_001).fill('x') }],
    ['no cursor', { cursor: undefined }],
    ['an empty cursor', { cursor: '\u0000' }],
    ['the cursor just used', { cursor: 'used' }],
    ['the cursor just used, once it is clean', { cursor: 'us\u0000ed' }],
    ['a mark before the last page', { cursor: 'next', mark: 'm' }],
    ['an empty mark', { mark: '' }],
  ])('refuses a page with %s', async (_name, change) => {
    const page = { ...pageOf(['1']), ...change };
    expect(await read(page, { cursor: 'used' })).toEqual(badAnswer);
  });

  it('V7: a cursor and a mark have at most 65,536 characters each', async () => {
    const [most, more] = ['c'.repeat(65_536), 'c'.repeat(65_537)];
    expect(await read(pageOf([], { cursor: most }))).toMatchObject({ ok: true });
    expect(await read(pageOf([], { cursor: more }))).toEqual(badAnswer);
    expect(await read(pageOf([], { mark: most }))).toMatchObject({ ok: true });
    expect(await read(pageOf([], { mark: more }))).toEqual(badAnswer);
  });

  it('V11: waitMs is 0 to a day', async () => {
    for (const waitMs of [0, DAY]) {
      expect(await read(pageOf([], { waitMs }))).toMatchObject({ ok: true });
    }
    for (const waitMs of [-1, DAY + 1, Number.NaN, Number.POSITIVE_INFINITY, '5']) {
      expect(await read({ ...pageOf([]), waitMs })).toEqual(badAnswer);
    }
  });

  it('V8: a notice is a code, keys and a count, and loses everything else', async () => {
    const notices = [{ code: 'left_out', count: 1, text: 'Quay 3' }];
    expect(await read({ ...pageOf([]), notices })).toStrictEqual({
      ok: true,
      value: { page: pageOf([], { notices: [{ code: 'left_out', count: 1 }] }), cutCells: 0 },
    });
    const wrong = [
      { code: 'Quay 3 is private', count: 1 },
      { code: 'left_out', count: 0 },
      { code: 'left_out', count: 1.5 },
      { code: 'left_out' },
      { code: 'left_out', count: 1, object: 'o'.repeat(201) },
      { code: 'left_out', count: 1, column: 7 },
      'left_out',
    ];
    for (const notice of wrong) {
      expect([notice, await read({ ...pageOf([]), notices: [notice] })]).toEqual([
        notice,
        badAnswer,
      ]);
    }
    expect(await read({ ...pageOf([]), notices: { code: 'left_out' } })).toEqual(badAnswer);
  });

  it('V3: cells, ids, deleted ids, cursor and mark are cleaned', async () => {
    const [dirty, clean] = ['a\u0000b\ud800', 'ab\ufffd'];
    const rows = [[dirty, '\u0000']];
    const first = pageOf([dirty], { table: { ...table, rows }, deleted: [dirty], cursor: dirty });
    expect(await read(first)).toStrictEqual({
      ok: true,
      value: {
        page: pageOf([clean], {
          table: { ...table, rows: [[clean, null]] },
          deleted: [clean],
          cursor: clean,
        }),
        cutCells: 0,
      },
    });
    const last = await read(pageOf([], { mark: dirty }));
    expect(last).toMatchObject({ value: { page: { mark: clean } } });
    expect(await read(pageOf(['\u0000']))).toEqual(badAnswer);
  });

  it('cuts a cell over 100,000 characters, never inside a pair, and counts it', async () => {
    const x = 'x'.repeat(99_999);
    const rows = [
      [`${x}y`, `${x}yz`],
      [`${x}\u{1f600}`, `${x.slice(1)}\u{1f600}z`],
    ];
    const answer = await read(pageOf(['1', '2'], { table: { ...table, rows } }));
    if (!answer.ok) throw new Error(answer.code);
    expect(answer.value.cutCells).toBe(3);
    const cut = [
      [`${x}y`, `${x}y`],
      [x, `${x.slice(1)}\u{1f600}`],
    ];
    expect(answer.value.page.table.rows).toEqual(cut);
  });
});

// ---------- slices ----------

const slice = (
  open: OpenSource,
  q: Partial<SliceQuery> = {},
  options: Partial<SliceOptions> = {},
): Promise<SliceResult> =>
  readSlice(
    open,
    { object: 'things', fields: FIELDS, params: {}, since: null, state: null, ...q },
    { clock: kitClock(), onPage: async () => {}, ...options },
  );

describe('readSlice', () => {
  connected();
  let clock: KitClock;
  let asked: ReadQuery[] = [];
  let saved: { page: SourcePage; state: ReadState }[] = [];
  beforeEach(() => {
    clock = kitClock(Date.parse('2026-12-22T10:00:00.000Z'));
    asked = [];
    saved = [];
  });

  type Step = SourcePage | { code: string } | 'timeout';
  /** A source whose pages are written out; each takes `ms`, and asks nobody. */
  const scripted = (step: (q: ReadQuery, n: number) => Step, ms = 100, more = {}) =>
    opened({
      pace: { minIntervalMs: 0, pageSize: 8, maxCalls: 1, timeoutMs: 2_000 },
      async read(ctx, q) {
        asked.push(q);
        clock.advance(ms);
        const answer = step(q, asked.length);
        if (answer === 'timeout') {
          const result = { ok: false, code: 'timeout', ms: 1, transient: true } as const;
          calling.mockResolvedValueOnce(result);
          const outcome = await ctx.call('import_account', {});
          return outcome.ok ? { ok: false, code: 'refused' } : outcome;
        }
        return 'code' in answer ? ({ ok: false, ...answer } as never) : { ok: true, value: answer };
      },
      ...more,
    });
  /** Row `n`, then more. */
  const endless = (_q: ReadQuery, n: number): SourcePage => pageOf([`r${n}`], { cursor: `c${n}` });
  const save = async (page: SourcePage, state: ReadState) => {
    saved.push({ page, state });
  };
  const run = (open: OpenSource, state: ReadState | null = null, options = {}) =>
    slice(open, { state }, { clock, onPage: save, ...options });
  const at = (ms: number) => new Date(clock.now().getTime() + ms).toISOString();
  const start: ReadState = {
    cursor: null,
    done: false,
    mark: null,
    notBefore: null,
    size: 8,
    rows: 0,
    bytes: 0,
    cutCells: 0,
    emptyPages: 0,
    refusals: null,
  };

  it('reads to the end, counts rows, bytes and cut cells, and answers the mark', async () => {
    const long = 'é'.repeat(100_001);
    const open = await scripted((_q, n) =>
      n === 1
        ? pageOf(['1', '2'], { cursor: 'c1' })
        : pageOf(['3'], {
            mark: 'm',
            table: { name: 'things', columns: ['id', 'name'], rows: [['3', long]] },
          }),
    );
    const answer = await run(open);
    const read = {
      ...start,
      done: true,
      mark: 'm',
      rows: 3,
      bytes: 4 + 200_001,
      cutCells: 1,
    };
    expect(answer).toStrictEqual({ state: 'done', read, mark: 'm' });
    expect(saved.map(({ page }) => page.ids)).toEqual([['1', '2'], ['3']]);
    expect(saved[0]?.state).toStrictEqual({ ...start, cursor: 'c1', rows: 2, bytes: 4 });
    expect(saved[1]?.state).toStrictEqual(read);
    expect(asked.map((q) => [q.cursor, q.size])).toEqual([
      [null, 8],
      ['c1', 8],
    ]);
  });

  it('a state with done answers done with its mark and asks nobody', async () => {
    const open = await scripted(endless);
    const state = { ...start, done: true, mark: 'm', notBefore: at(60_000) };
    expect(await run(open, state)).toStrictEqual({ state: 'done', read: state, mark: 'm' });
    const plain = { ...start, done: true };
    expect(await run(open, plain)).toStrictEqual({ state: 'done', read: plain });
    expect(asked).toEqual([]);
  });

  it('a state with notBefore ahead answers again with the seconds left', async () => {
    const open = await scripted(endless);
    const state = { ...start, notBefore: at(90_500) };
    expect(await run(open, state)).toStrictEqual({ state: 'again', read: state, afterSeconds: 91 });
    expect(asked).toEqual([]);
    clock.advance(90_500);
    expect(await run(open, state)).toMatchObject({ state: 'again', read: { rows: asked.length } });
    expect(asked.length).toBeGreaterThan(0);
    asked = [];
    // Also when it is short enough to be waited for between two pages.
    const soon = { ...start, notBefore: at(1_500) };
    expect(await run(open, soon)).toStrictEqual({ state: 'again', read: soon, afterSeconds: 2 });
    expect(asked).toEqual([]);
  });

  it('never asks for more rows than the source does now', async () => {
    const open = await scripted(() => pageOf(['1']));
    expect(await run(open, { ...start, size: 500 })).toMatchObject({ state: 'done' });
    expect(asked.map((q) => q.size)).toEqual([8]);
  });

  it('V4: a page starts only while its worst case fits, and onPage counts', async () => {
    // Worst case 2,000 ms: a page may start until just before 13,000 ms.
    const open = await scripted(endless, 1_000);
    const answer = await run(open);
    expect(answer).toMatchObject({ state: 'again', afterSeconds: 0, read: { rows: 13 } });
    expect(asked).toHaveLength(13);
    asked = [];
    const slow = await run(open, null, {
      onPage: async () => clock.advance(5_000),
    });
    expect(slow).toMatchObject({ state: 'again', read: { rows: 3 } });
    asked = [];
    expect(await run(open, null, { budgetMs: 2_000 })).toStrictEqual({
      state: 'again',
      read: start,
      afterSeconds: 0,
    });
    expect(asked).toEqual([]);
  });

  it('V4: the largest page allowed is read when nothing was used yet', async () => {
    const pace = { minIntervalMs: 0, pageSize: 8, maxCalls: 4, timeoutMs: 3_000 };
    const open = await scripted(endless, 3_000, { pace });
    expect(await run(open)).toMatchObject({ state: 'again', read: { rows: 1 } });
  });

  it('too_large halves the size down to 1, keeps it, and stops there', async () => {
    const open = await scripted((q, n) =>
      q.size > 2 ? { code: 'too_large' } : pageOf([`r${n}`], n < 5 ? { cursor: `c${n}` } : {}),
    );
    const answer = await run(open);
    expect(asked.map((q) => q.size)).toEqual([8, 4, 2, 2, 2]);
    expect(saved[0]?.state.size).toBe(2);
    expect(answer).toMatchObject({ state: 'done', read: { size: 2, refusals: null } });
    asked = [];
    const never = await scripted(() => ({ code: 'too_large' }));
    expect(await run(never, { ...start, cursor: 'c', size: 5 })).toStrictEqual({
      state: 'stopped',
      read: { ...start, cursor: 'c', size: 1 },
      code: 'too_large',
    });
    expect(asked.map((q) => [q.size, q.cursor])).toEqual([
      [5, 'c'],
      [2, 'c'],
      [1, 'c'],
    ]);
  });

  it('two timeouts in a row halve the size, and only those', async () => {
    const steps: Step[] = ['timeout', { code: 'unavailable' }, 'timeout', 'timeout', 'timeout'];
    const open = await scripted((_q, n) => steps[n - 1] ?? pageOf(['1']));
    let state: ReadState | null = null;
    const seen: (number | undefined)[][] = [];
    for (const _step of steps) {
      const answer = await run(open, state);
      expect(answer).toMatchObject({ state: 'again', code: 'unavailable' });
      if (answer.state !== 'again') return;
      state = answer.read;
      seen.push([state.size, state.refusals?.tries, state.refusals?.timeouts]);
      clock.advance(answer.afterSeconds * 1_000);
    }
    expect(seen).toEqual([
      [8, 1, 1],
      [8, 2, 0],
      [8, 3, 1],
      [4, 4, 0],
      [4, 5, 1],
    ]);
    expect(await run(open, state)).toMatchObject({ state: 'done', read: { size: 4 } });
  });

  it('two timeouts halve the size that was asked for, not a larger saved one', async () => {
    const open = await scripted(() => 'timeout');
    const refusals = { tries: 1, firstRefusedAt: at(-60_000), timeouts: 1 };
    const answer = await run(open, { ...start, size: 500, refusals });
    expect(asked.map((q) => q.size)).toEqual([8]);
    expect(answer).toMatchObject({ state: 'again', read: { size: 4 } });
  });

  it('a timeout the source calls something else does not count as one', async () => {
    const timeout = { ok: false, code: 'timeout', ms: 1, transient: true } as const;
    calling.mockResolvedValueOnce(timeout);
    const open = await opened({
      async read(ctx) {
        await ctx.call('import_account', {});
        return { ok: false, code: 'rate_limited' };
      },
    });
    const answer = await run(open);
    expect(answer).toMatchObject({ code: 'rate_limited', read: { refusals: { timeouts: 0 } } });
  });

  it('waits up to 2 s for the pace inside the slice', async () => {
    const pace = { minIntervalMs: 900, pageSize: 3, maxCalls: 2, timeoutMs: 2_000 };
    const starts: number[] = [];
    const open = await opened({
      pace,
      async read(ctx, q) {
        starts.push(clock.now().getTime());
        await ctx.call('import_account', {});
        await ctx.call('import_account', {});
        clock.advance(400);
        return { ok: true, value: endless(q, starts.length) };
      },
    });
    const answer = await run(open);
    // Two calls of 900 ms each are owed after a page of 400 ms.
    const gaps = starts.slice(1).map((from, i) => from - (starts[i] ?? 0));
    expect(new Set(gaps)).toEqual(new Set([2_200]));
    expect(answer).toMatchObject({ state: 'again', afterSeconds: 2 });
    expect(answer.read.notBefore).toBe(at(1_800));
  });

  it('a longer pace is the wait of the caller', async () => {
    const pace = { minIntervalMs: 60_000, pageSize: 3, maxCalls: 1, timeoutMs: 2_000 };
    const open = await opened({
      pace,
      async read(ctx, q) {
        asked.push(q);
        await ctx.call('import_account', {});
        return { ok: true, value: endless(q, asked.length) };
      },
    });
    const answer = await run(open);
    expect(answer).toMatchObject({ state: 'again', afterSeconds: 60, read: { rows: 1 } });
    expect(answer.read.notBefore).toBe(at(60_000));
  });

  it('V11: waitMs counts as such a wait, and what is left of it goes into notBefore', async () => {
    const waits = [1_500, 2_001];
    const open = await scripted((q, n) => ({ ...endless(q, n), waitMs: waits[n - 1] ?? 0 }));
    const answer = await run(open);
    expect(asked).toHaveLength(2);
    expect(answer).toMatchObject({ state: 'again', afterSeconds: 3, read: { rows: 2 } });
    expect(answer.read.notBefore).toBe(at(2_001));
    expect(saved[1]?.state).toStrictEqual(answer.read);
    asked = [];
    const day = await scripted((q, n) => ({ ...endless(q, n), waitMs: DAY }));
    expect(await run(day)).toMatchObject({ state: 'again', afterSeconds: 86_400 });
  });

  it('V11: a page that worked ends the count of refusals', async () => {
    const steps: Step[] = [{ code: 'rate_limited' }, { code: 'rate_limited' }];
    const open = await scripted((q, n) => steps[n - 1] ?? endless(q, n));
    const first = await run(open);
    const firstRefusedAt = clock.now().toISOString();
    expect(first).toMatchObject({ state: 'again', code: 'rate_limited' });
    expect(first.read.refusals).toEqual({ tries: 1, firstRefusedAt, timeouts: 0 });
    if (first.state !== 'again') return;
    expect(first.afterSeconds).toBeGreaterThanOrEqual(30);
    expect(first.afterSeconds).toBeLessThanOrEqual(33);
    clock.advance(first.afterSeconds * 1_000);
    const second = await run(open, first.read);
    expect(second).toMatchObject({ state: 'again', read: { refusals: { tries: 2 } } });
    expect(second.read.refusals?.firstRefusedAt).toBe(firstRefusedAt);
    if (second.state !== 'again') return;
    expect(second.afterSeconds).toBeGreaterThanOrEqual(60);
    expect(second.read.notBefore).toBe(at(second.afterSeconds * 1_000));
    clock.advance(second.afterSeconds * 1_000);
    await run(open, second.read);
    expect(saved[0]?.state.refusals).toBeNull();
  });

  describe('the time a vendor asks for with a refusal', () => {
    type Refusal = { status?: number; retryAfterSeconds?: number; detail?: JsonObject };
    const HOUR = 3_600;
    /** A source whose every page is one call that the vendor refuses like this. */
    const refusedWith = (more: Refusal, after?: (q: ReadQuery) => SourcePage) =>
      opened({
        pace: { minIntervalMs: 0, pageSize: 8, maxCalls: 1, timeoutMs: 2_000 },
        async read(ctx, q) {
          asked.push(q);
          const { status = 429 } = more;
          const result = { ok: false, code: `http_${status}`, ms: 1, transient: true, ...more };
          calling.mockResolvedValueOnce({ ...result, status } as ConnectorCallResult);
          const outcome = await ctx.call('import_account', {});
          if (after !== undefined) return { ok: true, value: after(q) };
          return outcome.ok ? { ok: false, code: 'refused' } : outcome;
        },
      });

    it.each<[string, Refusal, number]>([
      ['its Retry-After', { retryAfterSeconds: HOUR }, HOUR],
      ['of a 503 too', { status: 503, retryAfterSeconds: HOUR }, HOUR],
      ['what the operation read', { detail: { waitMs: 90_500 } }, 91],
      ['the longer of both', { retryAfterSeconds: 60, detail: { waitMs: 120_000 } }, 120],
      ['never more than a day', { detail: { waitMs: 9e12 } }, 86_400],
    ])('is waited: %s', async (_name, more, seconds) => {
      const open = await refusedWith(more);
      const answer = await run(open);
      expect(answer).toMatchObject({ state: 'again', afterSeconds: seconds });
      expect(Date.parse(answer.read.notBefore ?? '')).toBeGreaterThan(
        clock.now().getTime() + (seconds - 1) * 1_000,
      );
      // Counted against the week one read may wait in all, and nothing is asked before it is over.
      expect(answer.read.waitedMs).toBeGreaterThan((seconds - 1) * 1_000);
      clock.advance((seconds - 1) * 1_000);
      expect(await run(open, answer.read)).toMatchObject({ state: 'again', afterSeconds: 1 });
      expect(asked).toHaveLength(1);
    });

    it('of several refused calls the longest wait counts, whichever came last', async () => {
      const open = await opened({
        pace: { minIntervalMs: 0, pageSize: 8, maxCalls: 2, timeoutMs: 2_000 },
        async read(ctx) {
          let last: CallOutcome = { ok: false, code: 'refused' };
          for (const retryAfterSeconds of [HOUR, 60]) {
            const result = { ok: false, code: 'http_429', status: 429, ms: 1, transient: true };
            calling.mockResolvedValueOnce({ ...result, retryAfterSeconds } as ConnectorCallResult);
            last = await ctx.call('import_account', {});
          }
          return last.ok ? { ok: false, code: 'refused' } : last;
        },
      });
      expect(await run(open)).toMatchObject({ state: 'again', afterSeconds: HOUR });
    });

    it.each<[string, Refusal]>([
      ['shorter than our own', { retryAfterSeconds: 1 }],
      ['none', {}],
      ['no number', { detail: { waitMs: '3600000' } }],
      ['a negative one', { detail: { waitMs: -5 } }],
    ])('%s: our own wait stands', async (_name, more) => {
      const answer = await run(await refusedWith(more));
      if (answer.state !== 'again') throw new Error(answer.state);
      expect(answer.afterSeconds).toBeGreaterThanOrEqual(30);
      expect(answer.afterSeconds).toBeLessThanOrEqual(33);
    });

    it('also before the next page, when the source has a page all the same', async () => {
      const open = await refusedWith({ retryAfterSeconds: HOUR }, (q) => endless(q, asked.length));
      const answer = await run(open);
      expect(answer).toMatchObject({ state: 'again', afterSeconds: HOUR, read: { rows: 1 } });
      expect(answer.read.waitedMs).toBe(HOUR * 1_000);
      expect(asked).toHaveLength(1);
    });

    it('also when the source finds the page too large: the smaller one waits', async () => {
      const tooLarge = () =>
        opened({
          pace: { minIntervalMs: 0, pageSize: 8, maxCalls: 1, timeoutMs: 2_000 },
          async read(ctx, q) {
            asked.push(q);
            const result = { ok: false, code: 'http_429', status: 429, ms: 1, transient: true };
            calling.mockResolvedValueOnce({
              ...result,
              retryAfterSeconds: HOUR,
            } as ConnectorCallResult);
            await ctx.call('import_account', {});
            return { ok: false, code: 'too_large' };
          },
        });
      const read = { size: 4, waitedMs: HOUR * 1_000 };
      expect(await run(await tooLarge())).toMatchObject({
        state: 'again',
        afterSeconds: HOUR,
        read,
      });
      expect(asked).toHaveLength(1);
      const answer = await run(await tooLarge(), { ...start, waitedMs: 7 * DAY - 1_000 });
      expect(answer).toMatchObject({ state: 'stopped', code: 'quota_spent' });
    });

    it('a read that would wait more than a week in all stops', async () => {
      const waitedMs = 7 * DAY - 1_000;
      const open = await refusedWith({ retryAfterSeconds: HOUR });
      const answer = await run(open, { ...start, waitedMs });
      expect(answer).toMatchObject({ state: 'stopped', code: 'quota_spent' });
    });
  });

  it('a refusal that waiting does not cure stops, and what was handed on stays', async () => {
    const open = await scripted((q, n) => (n === 3 ? { code: 'not_allowed' } : endless(q, n)));
    const answer = await run(open);
    expect(answer).toMatchObject({ state: 'stopped', code: 'not_allowed', read: { rows: 2 } });
    expect(answer.read).toStrictEqual(saved[1]?.state);
  });

  it('after a day of refusals it stops, and a resumed read waits from the beginning', async () => {
    const open = await scripted(() => ({ code: 'rate_limited' }));
    const refusals = { tries: 40, firstRefusedAt: at(-DAY), timeouts: 0 };
    const answer = await run(open, { ...start, refusals });
    expect(answer).toMatchObject({ state: 'stopped', code: 'quota_spent', read: start });
    expect(await run(open, answer.read)).toMatchObject({ state: 'again', code: 'rate_limited' });
  });

  it('hands nothing on twice: the state moves only after onPage returned', async () => {
    const open = await scripted((q, n) => ({ ...endless(q, n), waitMs: 1_500 }));
    let state: ReadState | null = null;
    const answer = await run(open, null, {
      onPage: async (page: SourcePage, next: ReadState) => {
        if (saved.length === 1) throw new Error('Quay 3');
        await save(page, next);
        state = next;
      },
    });
    // The wait of the page that was read, but not saved, holds for the next try.
    expect(answer).toStrictEqual({ state: 'again', read: state, afterSeconds: 2 });
    expect(asked.map((q) => q.cursor)).toEqual([null, 'c1']);
    expect(logged).toEqual(['intake source sample: onPage threw Error']);
    await run(open, answer.read);
    expect(asked[2]?.cursor).toBe('c1');
  });

  it('what onPage does to its state does not change the read', async () => {
    const open = await scripted((_q, n) => pageOf([`r${n}`], n === 1 ? { cursor: 'c1' } : {}));
    const answer = await run(open, null, {
      onPage: async (_page: SourcePage, state: ReadState) => {
        Object.assign(state, { cursor: 'mine', rows: 900, done: false });
      },
    });
    expect(answer).toMatchObject({ state: 'done', read: { rows: 2 } });
    expect(asked.map((q) => q.cursor)).toEqual([null, 'c1']);
  });

  it('a limit of rows or bytes stops the read before the page that goes past it', async () => {
    const open = await scripted((_q, n) =>
      pageOf([`${n}a`, `${n}b`], n < 3 ? { cursor: `c${n}` } : {}),
    );
    const rows = await run(open, null, { limits: { rows: 5 } });
    expect(rows).toMatchObject({ state: 'stopped', code: 'too_many_rows', read: { rows: 4 } });
    expect(saved).toHaveLength(2);
    asked = [];
    // Exactly the limit is a whole read. A page has 6 bytes of cells.
    const whole = await run(open, null, { limits: { rows: 6, bytes: 18 } });
    expect(whole).toMatchObject({ state: 'done', read: { rows: 6, bytes: 18 } });
    asked = [];
    const bytes = await run(open, null, { limits: { bytes: 17 } });
    expect(bytes).toMatchObject({ state: 'stopped', code: 'too_many_bytes', read: { bytes: 12 } });
  });

  it('the limits of an object are 250,000 rows and 524,288,000 bytes', async () => {
    const open = await scripted(() => pageOf(['a']));
    const near = { ...start, cursor: 'c', rows: 249_999, bytes: 524_287_998 };
    expect(await run(open, near)).toMatchObject({ state: 'done', read: { rows: 250_000 } });
    expect(await run(open, { ...near, rows: 250_000 })).toMatchObject({ code: 'too_many_rows' });
    expect(await run(open, { ...near, bytes: 524_287_999 })).toMatchObject({
      code: 'too_many_bytes',
    });
  });

  it('a read that never ends stops after 6,000 pages without rows in a row', async () => {
    const empty = await scripted((_q, n) => pageOf([], { cursor: `e${n}` }), 13_000);
    const late = { ...start, cursor: 'c', emptyPages: 5_998 };
    const answer = await run(empty, late);
    expect(answer).toMatchObject({ state: 'again', read: { emptyPages: 5_999 } });
    const last = await run(empty, answer.read);
    expect(last).toMatchObject({ state: 'again', read: { emptyPages: 6_000 } });
    expect(await run(empty, last.read)).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    // The end is the end, and a row begins the count anew.
    const end = await scripted(() => pageOf([]));
    expect(await run(end, last.read)).toMatchObject({ state: 'done' });
    const row = await scripted((q, n) => endless(q, n), 13_000);
    expect(await run(row, last.read)).toMatchObject({ read: { emptyPages: 0 } });
  });

  it('6,500 pages of deleted ids only are read to the end, each id handed on once', async () => {
    const pages = 6_500;
    const gone = (n: number) => [`g${n}a`, `g${n}b`];
    const open = await scripted((_q, n) =>
      pageOf([], { deleted: gone(n), ...(n < pages && { cursor: `c${n}` }) }),
    );
    let answer = await run(open);
    let slices = 1;
    while (answer.state === 'again' && slices < 200) {
      clock.advance(answer.afterSeconds * 1_000);
      answer = await run(open, JSON.parse(JSON.stringify(answer.read)));
      slices += 1;
    }
    expect(answer).toMatchObject({
      state: 'done',
      read: { rows: 0, emptyPages: 0, emptyInAll: pages },
    });
    expect(slices).toBeGreaterThan(10);
    const all = Array.from({ length: pages }, (_, n) => gone(n + 1)).flat();
    expect(saved.flatMap(({ page }) => page.deleted ?? [])).toEqual(all);
  });

  it('a page with an empty list of deleted ids is a page without any', async () => {
    const none = await scripted((_q, n) => pageOf([], { deleted: [], cursor: `e${n}` }), 13_000);
    const answer = await run(none, { ...start, cursor: 'c', emptyPages: 5_998 });
    expect(answer).toMatchObject({ state: 'again', read: { emptyPages: 5_999 } });
    const last = await run(none, { ...answer.read, emptyPages: 6_000 });
    expect(last).toMatchObject({ state: 'stopped', code: 'bad_answer' });
  });

  it('one page of deleted ids between empty pages begins the count in a row anew', async () => {
    const open = await scripted((_q, n) =>
      pageOf([], { ...(n === 3 && { deleted: ['g'] }), ...(n < 6 && { cursor: `c${n}` }) }),
    );
    const near = { ...start, cursor: 'c', emptyPages: 5_998, emptyInAll: 5_998 };
    let answer = await run(open, near);
    for (let n = 1; n < 20 && answer.state === 'again'; n += 1) {
      answer = await run(open, answer.read);
    }
    expect(answer.state).toBe('done');
    const counts = saved.map(({ state }) => [state.emptyPages, state.emptyInAll]);
    expect(counts).toEqual([
      [5_999, 5_999],
      [6_000, 6_000],
      [0, 6_001],
      [1, 6_002],
      [2, 6_003],
      [3, 6_004],
    ]);
  });
});

describe('readSlice of a signed-in connection', () => {
  connected(1);

  /** The token the vendor takes now, running out in this many seconds. */
  async function tokenFor(seconds: number): Promise<void> {
    const { oauthAccessToken = '', oauthRefreshToken = '' } = s.planted;
    await storeTokens(s.db, s.actor, {
      connectionId: s.connectionId,
      flow: 'code',
      tokens: {
        accessToken: oauthAccessToken,
        refreshToken: oauthRefreshToken,
        expiresAt: new Date(Date.now() + seconds * 1_000),
        scopes: ['read'],
      },
      kind: 'connect',
    });
    s.requests.length = 0;
  }
  const people = async (options: Partial<SliceOptions>) => {
    const open = await opened();
    const fields = [field('id')];
    calling.mockClear();
    refreshing.mockClear();
    s.requests.length = 0;
    return slice(open, { object: 'people', fields }, options);
  };
  const paths = () => s.requests.map((r) => r.path);

  it('V4: a token with 65 s left is refreshed once, before the first page', async () => {
    await tokenFor(65);
    expect(await people({})).toMatchObject({ state: 'done', read: { rows: 9 } });
    expect(paths()).toEqual(['/token', '/v1/people', '/v1/people', '/v1/people']);
    // The runner's own, for all pages, then the one of `callConnector` before each.
    const within = refreshing.mock.calls.map(([, , , options]) => options.within);
    expect(within).toEqual([80, 60, 60, 60]);
    await reconnected();
  });

  it('V4: a longer budget needs a longer token, a shorter one still 80 s', async () => {
    await people({ budgetMs: 100_000 });
    await people({ budgetMs: 5_000 });
    const first = refreshing.mock.calls[0]?.[3].within;
    expect(first).toBe(80);
    refreshing.mockClear();
    const open = await opened();
    await slice(open, { object: 'people', fields: [field('id')] }, { budgetMs: 100_000 });
    expect(refreshing.mock.calls[0]?.[3].within).toBe(165);
  });

  it('V4: a slow token endpoint uses the time of the slice, which answers again', async () => {
    await tokenFor(10);
    const gate = egress();
    setEgressForTests({
      check: (url, policy) => gate.check(url, policy),
      async request(req, policy) {
        if (req.url.endsWith('/token')) await new Promise((r) => setTimeout(r, 1_200));
        return gate.request(req, policy);
      },
    });
    // The real clock: 4,000 ms are the worst case of a page, so 1,000 ms are left for the refresh.
    const from = Date.now();
    const answer = await readSlice(
      await opened(),
      { object: 'people', fields: [field('id')], params: {}, since: null, state: null },
      { budgetMs: 5_000, onPage: () => Promise.reject(new Error('no page may come')) },
    );
    expect(answer).toMatchObject({ state: 'again', afterSeconds: 0, read: { rows: 0 } });
    expect(answer).not.toHaveProperty('code');
    expect(Date.now() - from).toBeLessThan(5_000);
    expect(paths()).toEqual(['/token']);
    await reconnected();
  });

  it('a refresh that fails is a refusal like any other', async () => {
    refreshing.mockResolvedValueOnce({ ok: false, code: 'timeout', transient: true });
    const open = await opened();
    const waits = await slice(open, { object: 'people' });
    // Not a page that was too slow: the size is not at fault.
    expect(waits).toMatchObject({
      state: 'again',
      code: 'unavailable',
      read: { refusals: { tries: 1, timeouts: 0 } },
    });
    refreshing.mockResolvedValueOnce({ ok: false, code: 'oauth_refresh_failed', transient: false });
    const ends = await slice(open, { object: 'people' });
    expect(ends).toMatchObject({ state: 'stopped', code: 'signed_out' });
    expect(calling).not.toHaveBeenCalled();
  });
});
