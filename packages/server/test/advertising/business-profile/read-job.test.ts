// The job `advertising.business-profile` (Q41.2305, Q41.2308) against the fake of Google, through the
// real gate, `callConnector` and the database: every case of step TADQS05, then the rules without a
// case. No test waits: the clock is moved by the requests, a slow Google is a promise, and each
// continuation is a call of the handler.
import { commitChange, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { EgressError, type EgressRequest } from '@erp/egress';
import {
  enqueueJob,
  type JobContext,
  type JobResult,
  jobByName,
  RUN_LIMIT_MS,
  registeredSchedules,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import type { BusinessProfileFacts } from '../../../src/advertising/business-profile/facts.ts';
import {
  BUSINESS_PROFILE_JOB,
  LAST_START_MS,
  readBusinessProfile,
  WRITING_MS,
} from '../../../src/advertising/business-profile/read-job.ts';
import { googleBusiness, OAUTH_TIMEOUT_MS } from '../../../src/connectors/index.ts';
import { REQUEST_TIMEOUT_MS } from '../../../src/connectors/types/google-business.ts';
import { registerServerJobs } from '../../../src/jobs/index.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { asMigrator } from '../../schedule/support.ts';
import {
  casesOf,
  type GivenAnswer,
  type GivenTenant,
  type ProfileRow,
  type RunAttack,
  type RunExpectation,
} from './cases/cases.ts';
import {
  connectBusinessProfile,
  type FakeGoogle,
  type FakePerson,
  harbourBikes,
  startFakeGoogle,
} from './fake-google.ts';
import {
  actor,
  answered,
  type Columns,
  columnsOf,
  contextOf,
  expectRow,
  JOB_TOPIC,
  outputOf,
  type ProfileTenant,
  profileTenant,
  putRow,
  removeRow,
  STORED,
  setConnectedAt,
  setRow,
  written,
} from './support.ts';

const NOW = '2027-03-01T09:00:00.000Z';
const after = (minutes: number, from = NOW) =>
  new Date(Date.parse(from) + minutes * 60_000).toISOString();
const LOCATION = '4711000000000000001';
const SIGNED_IN = '2027-02-07T09:00:00.000Z';

let google: FakeGoogle;
let a: ProfileTenant;
let b: ProfileTenant;
/** The connection of `a`, signed in anew before each test. */
let connectionId: string;
/** The clock of the runs, and how far each request moves it. */
let time: number;
let takesMs: number;
/** Called for each request at the gate, the renewals too, before it is sent. */
let atGate: ((req: EgressRequest) => Promise<void> | void) | null;

const clock = () => new Date(time);
const requests = () => Object.values(google.counts).reduce((sum, n) => sum + n, 0);
const renewals = () => google.vendor.requests.filter((r) => r.path === '/token').length;
const rowOf = async (t = a) => (await columnsOf(t.tenantId)) as Columns;
const isRenewal = (req: EgressRequest) => req.url.startsWith('https://oauth2.');

/** A row that is due: read a week ago. */
const due: ProfileRow = {
  state: 'ready',
  location_id: LOCATION,
  candidates: null,
  more: false,
  listed_at: '2027-02-08T09:00:00.000Z',
  facts: 'stored',
  read_at: '2027-02-22T03:00:00.000Z',
  next_read_at: after(-10),
  asked_at: null,
  tried_at: '2027-02-22T03:00:00.000Z',
  missing_at: null,
  error_code: null,
};
/** What `refresh` makes. */
const asked: ProfileRow = {
  ...due,
  state: 'listing',
  location_id: null,
  listed_at: null,
  facts: null,
  read_at: null,
  next_read_at: null,
  asked_at: after(-10),
  tried_at: null,
};
const put = (row: Partial<ProfileRow>, t = a, of = connectionId) => putRow(t.tenantId, of, row);

interface RunOptions {
  payload?: JsonObject;
  signal?: AbortSignal;
  commit?: JobContext['commit'];
}
/** One run of the handler at `at`. */
function run(at = NOW, { payload, signal, commit }: RunOptions = {}, t = a): Promise<JobResult> {
  time = Date.parse(at);
  const ctx = contextOf(t, commit ?? ((c) => commitChange(t.db, c)), payload, signal);
  return readBusinessProfile(ctx, clock);
}
/** Runs until no continuation of a second is left; the clock goes on with them. */
async function runThrough(at = NOW, options: RunOptions = {}, t = a): Promise<number> {
  let runs = 0;
  for (
    let result = await run(at, options, t);
    ;
    result = await run(clock().toISOString(), options, t)
  ) {
    runs += 1;
    if (result?.again.afterSeconds !== 1) return runs;
    time += 1_000;
  }
}

const connect = async (
  t: ProfileTenant,
  at: string | null,
  person?: FakePerson,
  expiresInMs?: number,
) => {
  const { connectionId: id } = await connectBusinessProfile(t.db, actor, google, {
    ...(person ? { person } : {}),
    ...(expiresInMs === undefined ? {} : { expiresInMs }),
  });
  await setConnectedAt(t.tenantId, id, at);
  return id;
};
const sql = (text: string, params: unknown[] = [], t = a) => asMigrator(t.tenantId, text, params);
/** The token of the connection runs out within the minute: the next call renews it. */
const runOut = () =>
  sql(`update tenant.integration_oauth set expires_at = now() where connection_id = $1::uuid`, [
    connectionId,
  ]);

beforeAll(async () => {
  google = await startFakeGoogle();
  google.vendor.stubClientEnv(googleBusiness);
  const { gate } = google.vendor;
  setEgressForTests({
    check: (url, policy) => gate.check(url, policy),
    async request(req, policy) {
      await atGate?.(req);
      return gate.request(req, policy);
    },
  });
  [a, b] = await Promise.all([profileTenant(), profileTenant()]);
}, 60_000);

beforeEach(async () => {
  google.clear();
  google.vendor.mode.error = null;
  google.person = harbourBikes();
  atGate = null;
  takesMs = 0;
  time = Date.parse(NOW);
  google.onRequest = () => {
    time += takesMs;
  };
  connectionId = await connect(a, SIGNED_IN);
  google.vendor.requests.length = 0;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await closeJobsHarness();
  resetJobs();
  setEgressForTests(null);
  await google?.close();
});

// --- The cases ---

/** Makes the gate, the connection or the variables give a code; the result undoes it. */
async function arrange(answer: Extract<GivenAnswer, { code: string }>): Promise<() => unknown> {
  const { code, operation } = answer;
  const nothing = () => {};
  switch (code) {
    case 'response_too_large':
      google.next({ operation, raw: 'x'.repeat(1_100_000) });
      return nothing;
    case 'timeout':
      // The real one takes 5 seconds: the request goes out and its answer comes too late.
      google.onRequest = () => {
        throw new Error('no answer');
      };
      atGate = async (req) => {
        await google.vendor.gate.request(req, { hosts: [new URL(req.url).hostname], ports: [443] });
        throw new EgressError('timeout');
      };
      return nothing;
    case 'secrets_unavailable':
      await sql(
        `update tenant.integration_connections c set secret_box = o.secret_box
           from tenant.integration_connections o
          where c.id = $1::uuid and o.id = $2::uuid`,
        [connectionId, await connect(a, SIGNED_IN)],
      );
      return nothing;
    case 'oauth_refresh_failed':
      await runOut();
      google.vendor.mode.error = { status: 400, error: 'invalid_grant' };
      return nothing;
    case 'connection_missing':
      await sql('update tenant.ads_business_profiles set connection_id = $1::uuid', [newId()]);
      return nothing;
    case 'connection_disabled':
      await sql(
        `update tenant.integration_connections set status = 'disabled' where id = $1::uuid`,
        [connectionId],
      );
      return nothing;
    case 'oauth_not_connected':
      await sql('delete from tenant.integration_oauth where connection_id = $1::uuid', [
        connectionId,
      ]);
      return nothing;
    case 'connector_off':
      await overrideFeatures(a.tenantId, { 'connectors.oauth': false });
      return () => overrideFeatures(a.tenantId, { 'connectors.oauth': true });
    case 'oauth_not_configured':
      await runOut();
      vi.stubEnv('OAUTH_GOOGLE_BUSINESS_ID', '');
      return () => google.vendor.stubClientEnv(googleBusiness);
    case 'oauth_refresh_busy':
      // Another caller takes the lease over while this one renews the token.
      await runOut();
      atGate = async (req) => {
        if (!isRenewal(req)) return;
        await sql(
          `update tenant.integration_oauth set refresh_lease_id = $2::uuid
            where connection_id = $1::uuid`,
          [connectionId, newId()],
        );
      };
      return nothing;
    default:
      throw new Error(`no way to the code ${code}`);
  }
}

/** Prepares the answers in their order; the result undoes what outlives the test. */
async function prepare(answers: readonly GivenAnswer[]): Promise<() => unknown> {
  let undo: () => unknown = () => {};
  for (const answer of answers) {
    if ('code' in answer) undo = await arrange(answer);
    else google.next(answer);
  }
  return undo;
}

const factsOf = (answers: readonly GivenAnswer[]): BusinessProfileFacts | null => {
  const last = answers.at(-1);
  if (last?.operation !== 'get_location') return null;
  const body = answered(last)?.body;
  try {
    return outputOf('get_location', body).facts as unknown as BusinessProfileFacts;
  } catch {
    return null;
  }
};

async function expectRun(
  c: { now: string; answers: GivenAnswer[]; expect: RunExpectation; through?: true },
  payload?: JsonObject,
): Promise<void> {
  const before = await rowOf();
  const jobs = (await written(a.tenantId, 'event', JOB_TOPIC)).length;
  const asksBefore = requests();
  const undo = await prepare(c.answers);
  const started = await rowOf();
  let result: JobResult;
  try {
    const options = payload ? { payload } : {};
    result = await run(c.now, options);
    while (c.through && result && result.again.afterSeconds === 1)
      result = await run(c.now, options);
  } finally {
    await undo();
  }

  const row = await rowOf();
  const { again, only, unchanged } = c.expect;
  expect(requests() - asksBefore).toBe(c.expect.requests);
  expect(google.strays).toEqual([]);
  if (unchanged) expect(row).toEqual(started);
  if (only) {
    const others = (columns: Columns) => {
      const free = new Set<string>([...only, 'version', 'updated_at']);
      return Object.fromEntries(Object.entries(columns).filter(([name]) => !free.has(name)));
    };
    expect(others(row)).toEqual(others(before));
  }
  if (c.expect.row) expectRow(row, c.expect.row, factsOf(c.answers));
  if (again === undefined) return;
  const queued = (await written(a.tenantId, 'event', JOB_TOPIC)).slice(jobs);
  if (again?.by === 'retry') {
    expect(result).toBeUndefined();
    expect(queued).toMatchObject([{ detail: again.payload, at: after(again.minutes, c.now) }]);
  } else {
    expect(queued).toEqual([]);
    expect(result).toEqual(
      again ? { again: { afterSeconds: again.minutes * 60 + (again.seconds ?? 0) } } : undefined,
    );
  }
}

describe('the cases of the table', () => {
  for (const c of casesOf('TADQS05')) {
    if (!('line' in c)) continue;
    it(`${c.line} [${c.id}] ${c.title}`, async () => {
      await setConnectedAt(a.tenantId, connectionId, c.connected_at);
      await put(c.row);
      takesMs = (c.takes_seconds ?? 0) * 1_000;
      const payload = c.payload && { ...c.payload };
      await expectRun(c, payload);
      if (c.then) await expectRun(c.then, c.then.by === 'again' ? payload : undefined);
    });
  }
});

describe('attacks', () => {
  const isRun = (c: { given?: unknown }): c is RunAttack => 'given' in c;
  for (const c of casesOf('TADQS05').filter(isRun)) {
    it(`[${c.id}] ${c.title}`, async () => {
      const { given, expect: expected } = c;
      const connections = { A: connectionId, B: await connect(b, SIGNED_IN) };
      for (const [name, t] of [
        ['A', a],
        ['B', b],
      ] as const) {
        const tenant: GivenTenant | undefined = given.tenants[name];
        await removeRow(t.tenantId);
        if (tenant === undefined) continue;
        await setConnectedAt(t.tenantId, connections[name], tenant.connected_at);
        await put(tenant.row, t, connections[name]);
      }
      const before = { A: await columnsOf(a.tenantId), B: await columnsOf(b.tenantId) };
      let meanwhile: Columns | null = null;
      google.onRequest = async () => {
        if (requests() !== given.meanwhile?.while_request) return;
        const { does, row } = given.meanwhile;
        if (does === 'remove') await removeRow(a.tenantId);
        // The new row starts at version 1 again.
        if (does === 'remove_and_refresh') await put(row as ProfileRow);
        if (does === 'write') {
          await put(row as ProfileRow);
          await setRow(a.tenantId, `created_at = '${before.A?.created_at}'`);
        }
        meanwhile = await columnsOf(a.tenantId);
      };
      const answers = given.answers ?? [];
      await prepare(answers);
      if (given.through) await runThrough(given.now);
      else await run(given.now);

      expect(requests()).toBe(expected.requests);
      const now = { A: await columnsOf(a.tenantId), B: await columnsOf(b.tenantId) };
      for (const [name, want] of Object.entries(expected.tenants)) {
        const row = now[name as 'A' | 'B'];
        if (want === null) expect(row).toBeNull();
        else if (want === 'unchanged') expect(row).toEqual(before[name as 'A' | 'B']);
        else if (want === 'as_written_meanwhile') {
          expect(meanwhile).not.toBeNull();
          expect(row).toEqual(meanwhile);
        } else expectRow(row as Columns, want, factsOf(answers));
      }
    });
  }
});

// --- Rules without a case ---

const refusal = (operation: 'get_location', answer: string) => google.next({ operation, answer });

describe('retries', () => {
  it('5, 30 and 120 minutes, each from the end of the attempt before it, all of one try', async () => {
    await put({ ...due, next_read_at: after(5_000), asked_at: after(-1) });
    takesMs = 4_000;
    const queued: { payload: JsonObject; at: string }[] = [];
    let options: RunOptions = {};
    let at = NOW;
    const of = after(4 / 60);
    for (const [i, minutes] of [5, 30, 120].entries()) {
      refusal('get_location', 'error-503');
      expect(await run(at, options)).toBeUndefined();
      const job = (await written(a.tenantId, 'event', JOB_TOPIC)).at(-1);
      expect(job?.detail).toEqual({ try: i + 1, of });
      expect(job?.at).toBe(after(minutes + 4 / 60, at));
      const row = await rowOf();
      // The second and third leave the row as it is, its version too.
      expect(row).toMatchObject({ version: 2, tried_at: of, next_read_at: after(5_000) });
      queued.push({ payload: job?.detail ?? {}, at: job?.at ?? '' });
      options = { payload: job?.detail ?? {} };
      // Each comes three minutes late.
      at = after(3, job?.at);
    }
    const jobs = (await written(a.tenantId, 'event', JOB_TOPIC)).length;
    refusal('get_location', 'error-503');
    expect(await run(at, options)).toBeUndefined();
    expect(await written(a.tenantId, 'event', JOB_TOPIC)).toHaveLength(jobs);
    expect(await rowOf()).toMatchObject({ tried_at: of, next_read_at: of, facts: STORED });

    // A newer try, which fails too: the retries of the older one end without a request.
    refusal('get_location', 'error-503');
    await run(after(1_440));
    const asks = requests();
    for (const { payload } of queued) {
      expect(await run(after(1_445), { payload })).toBeUndefined();
    }
    expect(requests()).toBe(asks);
  });

  it('goes on after a retry that lists a slice, and after one that finds the location gone', async () => {
    await put({ ...asked, tried_at: after(-5) });
    takesMs = 3_000;
    const payload = { try: 1, of: after(-5) };
    expect(await runThrough(NOW, { payload })).toBeGreaterThan(2);
    expect(await rowOf()).toMatchObject({ state: 'ready', location_id: LOCATION });

    takesMs = 0;
    await put({ ...due, tried_at: after(-5) });
    refusal('get_location', 'error-404');
    expect(await run(NOW, { payload })).toEqual({ again: { afterSeconds: 3_600 } });
    refusal('get_location', 'error-404');
    await run(after(60), { payload });
    expect(await rowOf()).toMatchObject({ state: 'lost', error_code: 'http_404' });
  });
});

describe('a location that is gone', () => {
  it('the second read is made by a daily run too, although the next one is days away', async () => {
    await put({
      ...due,
      next_read_at: after(5_000),
      tried_at: after(-600),
      missing_at: after(-600),
    });
    refusal('get_location', 'error-403-no-permission');
    await run(NOW);
    expect(await rowOf()).toMatchObject({
      state: 'lost',
      error_code: 'http_403',
      location_id: null,
      facts: null,
      missing_at: null,
      next_read_at: null,
    });
  });

  it('a 404, a success, and a 404 a week later lose nothing', async () => {
    await put(due);
    refusal('get_location', 'error-404');
    await run(NOW);
    await run(after(60));
    expect(await rowOf()).toMatchObject({ state: 'ready', missing_at: null, error_code: null });
    refusal('get_location', 'error-404');
    const week = after(8 * 1_440);
    expect(await run(week)).toEqual({ again: { afterSeconds: 3_600 } });
    expect(await rowOf()).toMatchObject({ state: 'ready', missing_at: week, tried_at: week });
  });
});

describe('listing', () => {
  const shop = (id: number, verified = true) => ({
    name: `locations/${id}`,
    title: `Shop ${id}`,
    storefrontAddress: { regionCode: 'US', locality: 'Reno' },
    metadata: verified ? { hasVoiceOfMerchant: true } : {},
  });
  const shops = (from: number, count: number, verified?: boolean) =>
    Array.from({ length: count }, (_, i) => shop(from + i, verified));

  it('200 locations in 3 accounts, one of them twice, over several slices', async () => {
    google.person = {
      accounts: [{ name: 'accounts/1' }, { name: 'accounts/2' }, { name: 'accounts/3' }],
      // 200 different ones: shop 100 stands in the first account and in the last.
      locations: { 1: shops(1, 120), 2: shops(121, 50), 3: [shop(100), ...shops(171, 30)] },
      facts: {},
    };
    await put(asked);
    takesMs = 3_000;
    // One slice for each request: the accounts, two pages, and one page of each other account.
    expect(await runThrough()).toBe(5);
    expect(google.counts).toEqual({ list_accounts: 1, list_locations: 4, get_location: 0 });
    const row = await rowOf();
    expect(row).toMatchObject({ state: 'choose', more: false, listed_at: NOW });
    expect(row.candidates?.cursor).toBeNull();
    const ids = row.candidates?.items.map((item) => Number(item.id));
    expect(ids).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
  });

  it('none verified and a page left at the 20th request: `not_verified`, and there are more', async () => {
    google.person.accounts = [{ name: 'accounts/1' }];
    google.person.locations = { 1: shops(1, 2_000, false) };
    await put(asked);
    // Small pages: 20 requests bring fewer than 200 locations.
    for (let i = 1; i < 20; i += 1) {
      google.next({
        operation: 'list_locations',
        status: 200,
        body: { locations: [shop(i, false)], nextPageToken: `p${i}` },
      });
    }
    takesMs = 1_000;
    await runThrough();
    expect(requests()).toBe(20);
    expect(await rowOf()).toMatchObject({
      state: 'not_verified',
      more: true,
      candidates: null,
      error_code: null,
      listed_at: NOW,
    });
  });

  it('a page token that is too long ends it as a failure, never in a loop', async () => {
    await put(asked);
    google.next({
      operation: 'list_accounts',
      status: 200,
      body: {
        accounts: [{ name: 'accounts/100000000000000000001' }],
        nextPageToken: 'x'.repeat(90_000),
      },
    });
    takesMs = 3_000;
    await runThrough();
    expect(google.counts).toEqual({ list_accounts: 1, list_locations: 1, get_location: 0 });
    expect(await rowOf()).toMatchObject({
      state: 'failed',
      error_code: 'invalid_input',
      candidates: null,
      location_id: null,
    });
  });
});

describe('reading', () => {
  it('another location than the one asked for is refused, and nothing of it is stored', async () => {
    await put(due);
    google.next({
      operation: 'get_location',
      status: 200,
      body: {
        name: 'locations/4711000000000000009',
        title: 'Somebody else',
        metadata: { hasVoiceOfMerchant: true },
      },
    });
    await run();
    expect(await rowOf()).toMatchObject({
      state: 'failed',
      error_code: 'invalid_answer',
      location_id: LOCATION,
      facts: STORED,
    });
  });

  it('a location outside the United States is read like any other', async () => {
    const [entry] = Object.values(google.person.facts);
    Object.assign(entry ?? {}, {
      storefrontAddress: {
        regionCode: 'DE',
        postalCode: '20457',
        locality: 'Hamburg',
        addressLines: ['Am Sandtorkai 1'],
      },
      serviceArea: {
        regionCode: 'DE',
        places: {
          placeInfos: [{ placeName: 'Hamburg, Germany' }, { placeName: 'Zürich, Switzerland' }],
        },
      },
    });
    await put(asked);
    await run();
    const row = await rowOf();
    expect(row).toMatchObject({ state: 'ready', location_id: LOCATION });
    expect(row.facts?.address).toEqual({
      country: 'DE',
      region: null,
      city: 'Hamburg',
      postalCode: '20457',
      street: 'Am Sandtorkai 1',
    });
    expect(row.facts?.areas).toEqual(['Hamburg, Germany', 'Zürich, Switzerland']);
  });

  it('a row made with the defaults of its columns, microseconds and all, is found again', async () => {
    await put({ state: 'listing' });
    await sql(`update tenant.ads_business_profiles
                  set created_at = date_trunc('second', created_at) + interval '123457 microseconds'`);
    await run();
    const row = await rowOf();
    expect(row.created_at).toContain('.123457');
    expect(row).toMatchObject({ state: 'ready', version: 3 });
  });

  it('a read is never earlier than the sign-in that made it, whatever the clocks say', async () => {
    // The clock of the database runs ahead of ours, and it counts microseconds.
    await setConnectedAt(a.tenantId, connectionId, '2027-03-01T09:00:07.123456Z');
    await put(asked);
    await run();
    const read = '2027-03-01T09:00:07.124Z';
    expect(await rowOf()).toMatchObject({ state: 'ready', listed_at: read, read_at: read });
    const asks = requests();
    await run(after(1));
    expect(requests()).toBe(asks);
  });
});

describe('another sign-in', () => {
  const others = (): FakePerson => ({
    accounts: [{ name: 'accounts/7' }],
    locations: {
      7: [{ name: 'locations/77', title: 'Other shop', metadata: { hasVoiceOfMerchant: true } }],
    },
    facts: {},
  });

  it('is found in `choose` by a daily run', async () => {
    const items = [{ id: LOCATION, title: 'x', city: null, verified: true }];
    const candidates = { items, cursor: null };
    const listed = after(-1_440);
    await put({ ...asked, state: 'choose', candidates, listed_at: listed, tried_at: listed });
    expect(await run()).toBeUndefined();
    expect(requests()).toBe(0);
    await setConnectedAt(a.tenantId, connectionId, after(-60));
    google.person = others();
    await run();
    expect(await rowOf()).toMatchObject({ state: 'ready', location_id: '77', listed_at: NOW });
  });

  it('while Google is asked: the answer is not stored, and the locations are listed anew', async () => {
    await put(due);
    const held = google.hold('get_location');
    const running = run();
    await held.reached;
    // Earlier than the request by the clock of the database: only that it is another one counts.
    await setConnectedAt(a.tenantId, connectionId, after(-1));
    google.person = others();
    held.release();
    expect(await running).toEqual({ again: { afterSeconds: 1 } });
    expect(await rowOf()).toMatchObject({
      state: 'listing',
      location_id: null,
      facts: null,
      read_at: null,
    });
    await run(after(1));
    expect(await rowOf()).toMatchObject({ state: 'ready', location_id: '77' });
    expect((await rowOf()).facts?.title).toBe('Other shop');
  });

  it('between two pages of a new row: the pages of the one before are forgotten', async () => {
    await put(asked);
    google.onRequest = async ({ operation }) => {
      if (operation !== 'list_accounts' || google.counts.list_accounts > 1) return;
      await setConnectedAt(a.tenantId, connectionId, after(-1));
    };
    google.next({ operation: 'list_accounts', answer: 'accounts-two' });
    google.person = others();
    await run();
    expect(google.counts).toEqual({ list_accounts: 2, list_locations: 1, get_location: 1 });
    expect(await rowOf()).toMatchObject({ state: 'ready', location_id: '77' });
  });

  it('with a removal and a new request while the old run waits: only the new row is written', async () => {
    await put(due);
    const held = google.hold('get_location');
    const old = run();
    await held.reached;
    await removeRow(a.tenantId);
    const second = await connect(a, after(-1), others());
    await put({ ...asked, asked_at: NOW }, a, second);
    await run();
    const made = await rowOf();
    expect(made).toMatchObject({ connection_id: second, state: 'ready', location_id: '77' });
    held.release();
    expect(await old).toBeUndefined();
    expect(await rowOf()).toEqual(made);
  });
});

describe('a row that changes while a run is out', () => {
  it('between two requests: the old run asks nothing more, and its list is in no new row', async () => {
    await put(asked);
    const held = google.hold('list_accounts');
    const old = run();
    await held.reached;
    const second = await connect(a, after(-1));
    await put({ ...asked, asked_at: NOW }, a, second);
    const made = await rowOf();
    held.release();
    expect(await old).toBeUndefined();
    expect(requests()).toBe(1);
    expect(await rowOf()).toEqual(made);
  });

  it('asked again while a retry waits for Google: it queues no other, the new request reads', async () => {
    await put({ ...due, tried_at: after(-5) });
    const held = google.hold('get_location');
    refusal('get_location', 'error-503');
    const jobs = await written(a.tenantId, 'event', JOB_TOPIC);
    const retry = run(NOW, { payload: { try: 1, of: after(-5) } });
    await held.reached;
    await setRow(a.tenantId, `asked_at = '${NOW}'`);
    const made = await rowOf();
    held.release();
    expect(await retry).toBeUndefined();
    expect(await rowOf()).toEqual(made);
    expect(await written(a.tenantId, 'event', JOB_TOPIC)).toEqual(jobs);

    // The run of the request waits for the 60th minute after the try, then reads.
    expect(await run(NOW, { payload: {} })).toEqual({ again: { afterSeconds: 3_300 } });
    expect(requests()).toBe(1);
    await run(after(55), { payload: {} });
    expect(await rowOf()).toMatchObject({ state: 'ready', read_at: after(55) });
  });
});

describe('the time of a run', () => {
  it('a renewal, a request and the writing after the last start stay under the limit', () => {
    expect(LAST_START_MS).toBe(2_000);
    expect(LAST_START_MS + OAUTH_TIMEOUT_MS + REQUEST_TIMEOUT_MS + WRITING_MS).toBeLessThanOrEqual(
      RUN_LIMIT_MS,
    );
  });

  it('a request may begin 2 seconds after the run did and not later', async () => {
    for (const [ms, asks] of [
      [1_000, 3],
      [1_001, 2],
    ] as const) {
      await put(asked);
      google.clear();
      google.onRequest = () => {
        time += ms;
      };
      await run();
      expect(requests(), `${ms} ms`).toBe(asks);
    }
    // Two requests found the location; the third is the next slice's.
    expect(await rowOf()).toMatchObject({
      state: 'listing',
      location_id: LOCATION,
      tried_at: null,
    });
  });

  it('the token is renewed in front of the second request', async () => {
    await put(asked);
    google.onRequest = async ({ nth, operation }) => {
      if (operation === 'list_accounts' && nth === 1) await runOut();
    };
    await run();
    expect(renewals()).toBe(1);
    expect(google.counts).toEqual({ list_accounts: 1, list_locations: 1, get_location: 1 });
    // The renewal is no other sign-in.
    expect(await rowOf()).toMatchObject({ state: 'ready', listed_at: NOW });
  });
});

describe('a run that is cut off', () => {
  const writes: [string, Partial<ProfileRow>, GivenAnswer[], RunOptions?, number?][] = [
    ['L1', asked, [], {}, 3_000],
    ['L2', asked, [{ operation: 'list_accounts', answer: 'accounts-one' }]],
    [
      'L3',
      asked,
      [
        { operation: 'list_accounts', answer: 'accounts-one' },
        { operation: 'list_locations', answer: 'locations-two-verified' },
      ],
    ],
    ['L5', asked, [{ operation: 'list_accounts', answer: 'error-401' }]],
    ['R1', due, []],
    ['R4', due, [{ operation: 'get_location', answer: 'error-404' }]],
    ['C1', due, [{ operation: 'get_location', code: 'connection_disabled', sent: false }]],
    ['C3, the first', due, [{ operation: 'get_location', answer: 'error-503' }]],
    [
      'C3, the second',
      { ...due, tried_at: after(-5) },
      [{ operation: 'get_location', answer: 'error-503' }],
      { payload: { try: 1, of: after(-5) } },
    ],
    ['C4', due, [{ operation: 'get_location', answer: 'error-403-rate-limit' }]],
    ['C5', { ...due, read_at: '2027-02-06T09:00:00.000Z', listed_at: null }, []],
  ];
  for (const [line, row, answers, options, takes] of writes) {
    it(`writes nothing: ${line}`, async () => {
      await put(row);
      await prepare(answers);
      const before = await rowOf();
      const jobs = await written(a.tenantId, 'event', JOB_TOPIC);
      const audit = await written(a.tenantId, 'audit');
      const cut = new AbortController();
      // Cut off before the write of the line: at the last request in front of it, or from the start.
      const last = line === 'L2' || line === 'L3' ? 'list_locations' : null;
      if (line.startsWith('C1') || line === 'C5') cut.abort();
      google.onRequest = ({ operation }) => {
        time += takes ?? 0;
        if (last === null || operation === last) cut.abort();
      };
      await expect(run(NOW, { ...options, signal: cut.signal })).rejects.toThrow('cut off');
      expect(await rowOf()).toEqual(before);
      expect(await written(a.tenantId, 'event', JOB_TOPIC)).toEqual(jobs);
      expect(await written(a.tenantId, 'audit')).toEqual(audit);
    });
  }

  it('also when the limit comes while it writes', async () => {
    await put(due);
    const before = await rowOf();
    const cut = new AbortController();
    const commit: JobContext['commit'] = (change) => {
      cut.abort();
      return commitChange(a.db, change);
    };
    await expect(run(NOW, { signal: cut.signal, commit })).rejects.toThrow('cut off');
    expect(await rowOf()).toEqual(before);
  });

  it('between the answer and the write leaves the old row, and the next run reads', async () => {
    await put(due);
    const before = await rowOf();
    const commit = () => Promise.reject(new Error('killed'));
    await expect(run(NOW, { commit })).rejects.toThrow('killed');
    expect(await rowOf()).toEqual(before);
    await run();
    expect(await rowOf()).toMatchObject({ state: 'ready', read_at: NOW, version: 2 });
  });
});

describe('two runs at once', () => {
  it('leave one right row, whichever writes first', async () => {
    for (const firstWrites of ['404', 'facts'] as const) {
      google.clear();
      await put(due);
      // The first request gets the 404, the second the facts.
      const holds = [google.hold('get_location'), google.hold('get_location')];
      refusal('get_location', 'error-404');
      const runs = [run(), run()];
      await Promise.all(holds.map((hold) => hold.reached));
      const audit = (await written(a.tenantId, 'audit')).length;
      if (firstWrites === 'facts') holds.reverse();
      holds[0]?.release();
      await Promise.race(runs);
      const made = await rowOf();
      if (firstWrites === '404') expect(made).toMatchObject({ missing_at: NOW, facts: STORED });
      else expect(made).toMatchObject({ missing_at: null, facts: { title: 'Harbour Bikes' } });
      holds[1]?.release();
      await Promise.all(runs);
      expect(await rowOf()).toEqual(made);
      expect(made.version).toBe(2);
      expect(await written(a.tenantId, 'audit')).toHaveLength(audit + 1);
    }
  });

  it('list from the start without mixing what they found', async () => {
    await put(asked);
    await Promise.all([run(), run()]);
    expect(await rowOf()).toMatchObject({ state: 'ready', location_id: LOCATION, version: 3 });
  });
});

describe('no text of a profile leaves the row', () => {
  it('audit rows, events and call records hold states and codes', async () => {
    await put(asked);
    await run();
    await put({ ...due, tried_at: null });
    refusal('get_location', 'error-503');
    await run();
    const details = [
      ...(await written(a.tenantId, 'audit')),
      ...(await written(a.tenantId, 'event')),
    ].map((entry) => entry.detail);
    expect(details).toContainEqual({ state: 'ready' });
    expect(details).toContainEqual({ state: 'ready', code: 'http_503' });
    for (const detail of details) {
      expect(Object.keys(detail).filter((name) => name !== 'state' && name !== 'code')).toEqual([]);
    }
    const everything = JSON.stringify([
      await sql('select to_jsonb(x) as row from tenant.audit_log x'),
      await sql('select to_jsonb(x) as row from tenant.audit_log_v2 x'),
      await sql('select to_jsonb(x) as row from tenant.outbox x'),
      await sql('select to_jsonb(x) as row from tenant.outbox_v2 x'),
      await sql('select to_jsonb(x) as row from tenant.connector_calls x'),
    ]);
    expect(everything).toContain(connectionId);
    expect(everything).not.toMatch(/Harbour|Zeppelin|Portland/);
  });

  it('a refusal of the database is thrown with its code alone', async () => {
    await put(due);
    const before = await rowOf();
    const commit: JobContext['commit'] = (change) =>
      commitChange(a.db, {
        ...change,
        async apply(tx) {
          const result = await change.apply(tx);
          await tx.query(`update tenant.ads_business_profiles set state = 'lost'`);
          return result;
        },
      });
    const error = await run(NOW, { commit }).catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code: '23514' });
    const all = Object.getOwnPropertyNames(error).map((name) =>
      String(Reflect.get(error as object, name)),
    );
    expect(all.join('\n')).not.toMatch(/Harbour|Zeppelin/);
    expect((error as Error).cause).toBeUndefined();
    expect(await rowOf()).toEqual(before);
  });
});

describe('the registered job', () => {
  beforeAll(() => {
    resetJobs();
    registerServerJobs();
  });

  /** Queues the job, as `refresh` will without a payload, and runs what is ready. */
  const queue = async (payload: JsonObject = {}, t = a) => {
    await commitChange(t.db, {
      actor,
      action: 'test.queued',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => enqueueJob(tx, BUSINESS_PROFILE_JOB, payload),
      audit: () => ({}),
      events: () => [{ topic: 'test.queued', payload: {} }],
    });
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    return ran.filter((r) => r.job === BUSINESS_PROFILE_JOB).map((r) => r.outcome);
  };

  it('is on the queue `bulk` under its own key, every day', () => {
    const job = jobByName(BUSINESS_PROFILE_JOB);
    expect(job).toMatchObject({ queue: 'bulk', feature: 'advertising.business_profile' });
    expect(registeredSchedules().filter((s) => s.job === job)).toMatchObject([
      { name: BUSINESS_PROFILE_JOB, everySeconds: 86_400 },
    ]);
  });

  it('finds and reads the location of a new row', async () => {
    await put({ state: 'listing' });
    await setConnectedAt(a.tenantId, connectionId, '2026-01-01T00:00:00Z');
    expect(await queue()).toEqual(['done']);
    expect(await rowOf()).toMatchObject({ state: 'ready', location_id: LOCATION });
  }, 30_000);

  it('a retry that fails is done together with the next one that it queues', async () => {
    const of = new Date(Date.now() - 300_000).toISOString();
    await put({ ...due, listed_at: of, read_at: of, tried_at: of });
    await setConnectedAt(a.tenantId, connectionId, '2026-01-01T00:00:00Z');
    refusal('get_location', 'error-503');
    expect(await queue({ try: 1, of })).toEqual(['done']);
    const [retry, next] = (await written(a.tenantId, 'event', JOB_TOPIC)).slice(-2);
    expect([retry?.detail, next?.detail]).toEqual([
      { try: 1, of },
      { try: 2, of },
    ]);
    // Another delivery of the first finds it done; the second is not ready yet.
    expect(
      await sql('select job from tenant.jobs_done where outbox_id = $1::uuid', [retry?.id]),
    ).toEqual([{ job: BUSINESS_PROFILE_JOB }]);
    expect(requests()).toBe(1);
  }, 30_000);

  it('a run that goes on leaves its event open, or the continuation would be skipped', async () => {
    const before = new Date(Date.now() - 300_000).toISOString();
    await put({ ...due, listed_at: before, read_at: before, tried_at: null });
    await setConnectedAt(a.tenantId, connectionId, '2026-01-01T00:00:00Z');
    refusal('get_location', 'error-404');
    expect(await queue()).toEqual(['again']);
    expect(await rowOf()).toMatchObject({ state: 'ready', facts: STORED });
    expect((await rowOf()).missing_at).not.toBeNull();
    const event = (await written(a.tenantId, 'event', JOB_TOPIC)).at(-1);
    expect(
      await sql('select job from tenant.jobs_done where outbox_id = $1::uuid', [event?.id]),
    ).toEqual([]);
  }, 30_000);

  it('with the key off it does not run', async () => {
    await put({ ...asked, asked_at: null });
    const before = await rowOf();
    await overrideFeatures(a.tenantId, { 'advertising.business_profile': false });
    try {
      expect(await queue()).toEqual(['skipped']);
    } finally {
      await overrideFeatures(a.tenantId, { 'advertising.business_profile': true });
    }
    expect(google.vendor.requests).toEqual([]);
    expect(await rowOf()).toEqual(before);
  }, 30_000);

  it('without the two variables nothing changes once the token has run out', async () => {
    await put(due);
    await runOut();
    const before = await rowOf();
    vi.stubEnv('OAUTH_GOOGLE_BUSINESS_ID', '');
    vi.stubEnv('OAUTH_GOOGLE_BUSINESS_SECRET', '');
    try {
      expect(await run()).toBeUndefined();
    } finally {
      google.vendor.stubClientEnv(googleBusiness);
    }
    expect(google.vendor.requests).toEqual([]);
    expect(await rowOf()).toEqual(before);
  });

  it('a tenant without a row makes one query and ends', async () => {
    await removeRow(a.tenantId);
    let reads = 0;
    const db = {
      tenantId: a.tenantId,
      read: ((fn) => {
        reads += 1;
        return a.db.read(fn);
      }) as typeof a.db.read,
    };
    expect(await run(NOW, {}, { ...a, db })).toBeUndefined();
    await put({ ...due, next_read_at: after(1_500) });
    expect(await run(NOW, {}, { ...a, db })).toBeUndefined();
    expect(reads).toBe(2);
    expect(google.vendor.requests).toEqual([]);
  });
});
