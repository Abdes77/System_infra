// How a read of a connected project stops, waits and goes on (TIMPVWS04; autobuild/SPEC.md Q40.338,
// the cases CW14 to CW24 and CW40), through the job, on the made-up vendor of ../sources/fakes/sample.ts
// and the clock of its kit: no test waits. CW13, a hundred stops, is stops.slow.test.ts.
import type { JsonObject } from '@erp/config';
import type * as Db from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeTokens } from '../../../src/connectors/index.ts';
import type { ConnectedCollectorOptions } from '../../../src/intake/connected/index.ts';
import type { OnListPage } from '../../../src/intake/connected/lists.ts';
import { verdictOf } from '../../../src/intake/connected/outcome.ts';
import {
  type ListKind,
  type ObjectPlace,
  READ_MAX,
  type ReadStateOfRun,
} from '../../../src/intake/connected/state.ts';
import {
  askSource,
  defineIntakeSource,
  openSource,
  SOURCE_LIMITS,
  type SourceErrorCode,
} from '../../../src/intake/sources/index.ts';
import { addSourceInfo } from '../../../src/intake/stage.ts';
import { cancelRun, markStagingStale, readySizes } from '../../../src/intake/store.ts';
import { sample, sampleFake, sampleWith } from '../sources/fakes/sample.ts';
import { type Fault, faults, prepareKit, type StartedSource, startSource } from '../sources/kit.ts';
import { inChange, sql } from '../support.ts';
import { type ConnectedKit, connectedProject, type RunRow, setKey, withLimits } from './kit.ts';

const commits = vi.hoisted(() => {
  // This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
  vi.resetModules();
  return {
    /** The answer of the next commit of this action is lost; the commit itself is made. */
    lost: null as string | null,
  };
});
vi.mock('@erp/db', async (importOriginal) => {
  const db = await importOriginal<typeof Db>();
  const commitChange: typeof db.commitChange = async (handle, change) => {
    const result = await db.commitChange(handle, change);
    if (commits.lost !== null && change.action === `intake.${commits.lost}`) {
      commits.lost = null;
      throw new Error('the connection ended before the answer');
    }
    return result;
  };
  return { ...db, commitChange };
});
const { registerPreCommitCheck, TenantBusyError } = await import('@erp/db');

let tenantId: string;
let open: StartedSource[] = [];
let undo: (() => void)[] = [];
beforeAll(async () => {
  tenantId = (await prepareKit()).tenant.tenantId;
}, 60_000);
beforeEach(() => {
  // The runner's log of a page that was not saved.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  commits.lost = null;
  for (const back of undo.splice(0)) back();
  for (const vendor of open.splice(0)) await vendor.close();
  vi.restoreAllMocks();
});
afterAll(async () => {
  open = [];
  undo = [];
  vi.unstubAllEnvs();
  await closeConnections();
  vi.doUnmock('@erp/db');
  vi.resetModules();
});
vi.setConfig({ testTimeout: 60_000 });

// ---------- the vendor ----------

/** Time for one question: the worst case of the sample is 4 s, and a request takes 200 ms. */
const ONE = { budgetMs: 4_100 };
const ALL_PEOPLE = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'];
const THREE = ['people', 'visits', 'orders'];
const DAY = 86_400;
const FIELDS = '/v1/objects/people/fields';
const PEOPLE = '/v1/people';

async function vendorOf(
  { source, fake }: { source: typeof sample; fake: typeof sampleFake } = {
    source: sample,
    fake: sampleFake,
  },
  entry = 0,
): Promise<StartedSource> {
  const s = await startSource(source, fake, { entry: fake.entries[entry] });
  open.push(s);
  return s;
}
const signedIn = () => vendorOf(undefined, 1);

const json = (body: JsonObject): TestReply => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const at = (s: StartedSource, path: string, from = 0): RecordedRequest[] =>
  s.requests.slice(from).filter((r) => r.path === path);
const isFirst = ({ query }: RecordedRequest): boolean =>
  query.cursor === undefined && (query.start ?? '0') === '0';
/** How often the first page of a list or an object was asked for: how often it was read. */
const readsOf = (s: StartedSource, path: string, from = 0): number =>
  at(s, path, from).filter(isFirst).length;
/** `fault` for the requests of one path, from their second page on when `later`. */
const only =
  (path: string, fault: Fault, later = false): Fault =>
  (req, real) =>
    req.path === path && !(later && isFirst(req)) ? fault(req, real) : real();
/** Refuses with this status, and may say for how long. */
const refuse =
  (status: number, seconds?: number): Fault =>
  () => ({
    status,
    headers: seconds === undefined ? {} : { 'retry-after': String(seconds) },
    body: '{}',
  });
/** Does `work` once, after the first request that `is` one, before its answer comes. */
function during(is: (req: RecordedRequest) => boolean, work: () => unknown): Fault {
  let done = false;
  return async (req, real) => {
    if (!done && is(req)) {
      done = true;
      await work();
    }
    return real();
  };
}
/** Fields in pages of four: `n` of them. */
const fieldsAre = (n: number): Fault => {
  const items = Array.from({ length: n }, (_, i) => ({
    key: i === 0 ? 'id' : `k${i}`,
    title: `Field ${i} of ${n}`,
    type: 'text',
    custom: true,
  }));
  return (req) => {
    const from = Number(req.query.cursor?.slice(1) ?? 0);
    const next = from + 4 < n ? `https://api.sample.example.test/v1?cursor=n${from + 4}` : null;
    return json({ items: items.slice(from, from + 4), next });
  };
};

/** The sample whose vendor asks for a wait with every page of rows. */
function waitsAfterPages(key: string, waitMs: number) {
  const made = sampleWith({
    source: ({ read }) => ({
      key,
      read: async (ctx, q) => {
        const page = await read(ctx, q);
        return page.ok ? { ok: true, value: { ...page.value, waitMs } } : page;
      },
    }),
    connector: () => ({}),
  });
  defineIntakeSource(made.source);
  return made;
}

// ---------- our side ----------

/** Does `work` before each of the next `times` commits of this action reads or locks anything. */
function before(action: string, work: (change: Db.Change<unknown>) => unknown, times = 1): void {
  let left = times;
  undo.push(
    registerPreCommitCheck(async (change) => {
      if (left === 0 || change.action !== `intake.${action}`) return;
      left -= 1;
      await work(change);
    }),
  );
}
const fails = (): never => {
  throw new Error('not saved');
};
/** Slice after slice, those that throw too, as the queue tries a job again; what they threw. */
async function runOn(kit: ConnectedKit, runId: string): Promise<RunRow & { thrown: unknown[] }> {
  const thrown: unknown[] = [];
  for (let i = 0; i < 100; i += 1) {
    const answer = await kit.slice(runId).catch((error: unknown) => {
      thrown.push(error);
      return { again: { afterSeconds: 1 } };
    });
    if (!answer) return { ...(await kit.runRow(runId)), thrown };
    vendorClock().advance((answer.again.afterSeconds ?? 0) * 1_000);
  }
  throw new Error('100 slices did not end the read');
}
const vendorClock = () => (open.at(-1) as StartedSource).clock;
const idsOf = async (kit: ConnectedKit, object: string): Promise<string[]> =>
  Object.keys((await kit.staged(object))?.byId ?? {}).sort();
/** A stop as soon as `n` rows of an object are saved. */
const atRows =
  (object: string, n: number) =>
  ({ progress }: ReadStateOfRun): boolean =>
    (progress.objects[object]?.rows ?? 0) >= n;
const readyKeys = async (s: StartedSource, kit: ConnectedKit): Promise<string[]> =>
  (await readySizes(s.db, kit.projectId)).map(({ key }) => key);
/** One page of people is saved; what happens next is the test's. */
async function underWay(
  s: StartedSource,
  objects = ['people'],
  options: ConnectedCollectorOptions = ONE,
) {
  const kit = await connectedProject(s, { objects }, ONE);
  const runId = await kit.start();
  await kit.run(runId, { stopAt: atRows('people', 3) });
  s.clock.advance(1_000);
  kit.use(options);
  return { kit, runId, from: s.requests.length };
}
/** The object under way, as it is saved. */
const placeOf = async (kit: ConnectedKit, runId: string): Promise<ObjectPlace> =>
  (await kit.place(runId)).place.now as ObjectPlace;
/** How often a page of the run was counted as one that could not be saved. */
async function countedOf(runId: string): Promise<number> {
  const [row] = await sql<{ n: number }>(
    { tenantId },
    `select ((select count(*) from tenant.audit_log a where a.tenant_id = $1::uuid
                and a.action = 'intake.run.not_saved' and to_jsonb(a)::text like $2)
           + (select count(*) from tenant.audit_log_v2 a where a.tenant_id = $1::uuid
                and a.action = 'intake.run.not_saved' and to_jsonb(a)::text like $2))::int as n`,
    [`%${runId}%`],
  );
  return (row as { n: number }).n;
}
/** The person signs in at the vendor again. */
const signInAgain = ({ db, actor, connectionId, planted }: StartedSource): Promise<unknown> =>
  storeTokens(db, actor, {
    connectionId,
    flow: 'code',
    tokens: {
      accessToken: planted.oauthAccessToken as string,
      refreshToken: planted.oauthRefreshToken as string,
      expiresAt: new Date(Date.now() + 7_200_000),
      scopes: ['read'],
    },
    kind: 'connect',
  });
/** The erasure of a person: every table of the workspace is out of date. */
const erase = () => inChange({ tenantId }, (tx) => markStagingStale(tx));
/** The waits of a run, slice after slice, until it ends or pauses. */
async function waitsOf(s: StartedSource, kit: ConnectedKit, runId: string): Promise<number[]> {
  const waits: number[] = [];
  for (;;) {
    const answer = await kit.slice(runId);
    if (!answer) return waits;
    waits.push(answer.again.afterSeconds ?? 0);
    s.clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
  }
}

// ---------- the table of outcome.ts ----------

describe('what stops one of two objects', () => {
  /** What the source says of the second page of people. */
  let says: SourceErrorCode | null = null;
  const made = sampleWith({
    source: ({ read }) => ({
      key: 'sample_codes',
      read: (ctx, q) =>
        says !== null && q.object === 'people' && q.cursor !== null
          ? Promise.resolve({ ok: false, code: says })
          : read(ctx, q),
    }),
    connector: () => ({}),
  });
  beforeAll(() => {
    defineIntakeSource(made.source);
  });
  afterEach(() => {
    says = null;
  });

  it.each([
    ['signed_out', 'signed_out'],
    ['connection_off', 'connection_off'],
    ['quota_spent', 'quota_spent'],
    ['unavailable', 'unavailable'],
    // Waited for, and after an hour it is a quota.
    ['rate_limited', 'quota_spent'],
    ['cursor_expired', 'cursor_expired'],
  ] as const)('verdict: %s: the run pauses with the code, and goes on', async (code, paused) => {
    const s = await vendorOf(made);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    says = code;
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: paused });
    const { progress, place } = await kit.place(runId);
    expect(place).toMatchObject({ claimedAt: null, paused: true });
    expect(progress.objects.people?.state).toBe('reading');
    expect(progress.objects.orders?.state).toBe('waiting');
    const starts = code === 'cursor_expired' ? 4 : 1;
    expect(readsOf(s, PEOPLE)).toBe(starts);
    says = null;
    expect(await kit.start()).toBe(runId);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    expect(readsOf(s, PEOPLE)).toBe(code === 'cursor_expired' ? 5 : 1);
  });

  it.each(['not_allowed', 'not_found', 'too_large', 'bad_answer', 'refused'] as const)(
    'verdict: %s: this object is left out with the code, the next one is read',
    async (code) => {
      const s = await vendorOf(made);
      const kit = await connectedProject(s, { objects: ['people', 'orders'] });
      const runId = await kit.start();
      says = code;
      expect(await kit.run(runId)).toMatchObject({ state: 'done', code: null });
      const { objects } = (await kit.place(runId)).progress;
      expect(objects.people).toMatchObject({ state: 'left_out', code, rows: 0, restarts: 0 });
      expect(objects.orders).toMatchObject({ state: 'done', rows: 4 });
      expect(await kit.staged('people')).toMatchObject({ state: 'stale' });
      expect(await readyKeys(s, kit)).toEqual(['orders']);
      expect(readsOf(s, PEOPLE)).toBe(1);
    },
  );

  it.each([
    ['too_many_rows', { 'intake.rows': 8 }],
    ['too_many_bytes', { 'intake.staged_bytes': 500 }],
  ] as const)('verdict: %s: the run ends with the code', async (code, limits) => {
    const s = await vendorOf(made);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    await withLimits(s, limits, async () => {
      expect(await kit.run(runId)).toMatchObject({ state: 'failed', code });
    });
    expect((await kit.place(runId)).place.claimedAt).toBeNull();
    expect(at(s, '/v1/orders')).toHaveLength(0);
  });

  it('verdict: what no read can stop with is an error of ours', () => {
    expect(verdictOf('rate_limited', 0)).toBe('ours');
    expect(verdictOf('cursor_expired', READ_MAX.restarts - 1)).toBe('read_again');
    expect(verdictOf('cursor_expired', READ_MAX.restarts)).toBe('pause');
  });
});

// ---------- pauses and waits ----------

describe('a read that pauses goes on from its place', () => {
  it('CW14: signed_out: paused; signed in again and started, it goes on, nothing is read twice', async () => {
    const s = await signedIn();
    const { kit, runId, from } = await underWay(s, ['people', 'orders'], {});
    s.fault = refuse(401);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'signed_out' });
    const saved = await placeOf(kit, runId);
    expect(saved).toMatchObject({ object: 'people', part: 'rows', staged: 3 });
    s.fault = null;
    await signInAgain(s);
    s.clock.advance(5 * DAY * 1_000);
    expect(await kit.start()).toBe(runId);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    expect([readsOf(s, PEOPLE), readsOf(s, FIELDS)]).toEqual([1, 1]);
    // The page that was refused is the first one asked for then.
    const [refused, again] = at(s, PEOPLE, from);
    expect(again?.query).toEqual(refused?.query);
  });

  it('CW14: signed_out in the middle of the fields: it goes on from that page', async () => {
    const s = await signedIn();
    s.fault = only(FIELDS, refuse(401), true);
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'signed_out' });
    s.fault = null;
    await signInAgain(s);
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(readsOf(s, FIELDS)).toBe(1);
    expect((await kit.fieldPages('people')).flat()).toEqual((await kit.staged('people'))?.columns);
  });

  it.each([
    ['rate_limited', 429, 'quota_spent'],
    ['unavailable', 503, 'unavailable'],
  ])(
    'CW15: %s: waits by nextWait and moves; after 24 h paused (%s: %s)',
    async (_n, status, code) => {
      const s = await vendorOf();
      const { kit, runId, from } = await underWay(s, ['people'], {});
      s.fault = only(PEOPLE, refuse(status));
      const waits: number[] = [];
      for (;;) {
        await kit.standStill(runId, 1);
        const answer = await kit.slice(runId);
        if (!answer) break;
        // Each of these slices moves the run.
        expect(await kit.moves(runId)).toMatchObject({ moved: true });
        expect(await kit.runRow(runId)).toEqual({ state: 'running', code: null });
        waits.push(answer.again.afterSeconds ?? 0);
        s.clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
      }
      for (const [i, step] of [30, 60, 120, 240, 480, 900].entries()) {
        expect(waits[i]).toBeGreaterThanOrEqual(step);
        expect(waits[i]).toBeLessThanOrEqual(step * 1.1 + 1);
      }
      expect(waits.reduce((sum, n) => sum + n, 0)).toBeGreaterThanOrEqual(DAY);
      expect(Math.max(...waits)).toBeLessThanOrEqual(READ_MAX.waitSeconds);
      expect(await kit.runRow(runId)).toEqual({ state: 'paused', code });
      // Every hour once at the end, not with every slice.
      expect(at(s, PEOPLE, from).length).toBeLessThan(40);

      // The 24 hours count anew, after the vendor was asked once.
      const again = s.requests.length;
      await kit.start();
      const next = await kit.slice(runId);
      expect(next?.again.afterSeconds).toBeLessThanOrEqual(34);
      expect(at(s, PEOPLE, again)).toHaveLength(1);
      s.fault = null;
      s.clock.advance(40_000);
      expect(await kit.run(runId)).toMatchObject({ state: 'done' });
      expect(readsOf(s, PEOPLE)).toBe(1);
      expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    },
  );

  it('CW15: refusals from before a pause of another kind do not count after it', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s, ['people'], {});
    s.fault = only(PEOPLE, refuse(503));
    const first = await kit.slice(runId);
    s.clock.advance((first?.again.afterSeconds ?? 0) * 1_000);
    expect((await placeOf(kit, runId)).read?.refusals).toMatchObject({ tries: 1 });
    // Not the connection itself is changed, which would read the object anew.
    await setKey(s, 'connectors.http', false);
    try {
      expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    } finally {
      await setKey(s, 'connectors.http', true);
    }
    s.clock.advance(2 * DAY * 1_000);
    await kit.start();
    const next = await kit.slice(runId);
    expect(next?.again.afterSeconds).toBeGreaterThanOrEqual(30);
    expect((await placeOf(kit, runId)).read?.refusals).toMatchObject({ tries: 1 });
  });

  it('CW15: a list of fields refused for a day: paused, and a person who goes on has a day more', async () => {
    const s = await vendorOf();
    s.fault = only(FIELDS, refuse(503));
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    const waits = await waitsOf(s, kit, runId);
    expect(waits.reduce((sum, n) => sum + n, 0)).toBeGreaterThanOrEqual(DAY);
    expect(await kit.runRow(runId)).toEqual({ state: 'paused', code: 'unavailable' });
    await kit.start();
    expect((await kit.slice(runId))?.again.afterSeconds).toBeLessThanOrEqual(33);
    expect(await placeOf(kit, runId)).toMatchObject({ asking: { tries: 1 } });
    s.fault = null;
    s.clock.advance(40_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
  });

  it('CW24: a wait of a day: nobody asks before it is over, and the sweep leaves the run alone', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s);
    s.fault = refuse(429, DAY);
    const started = s.clock.now().getTime();
    let answer = await kit.slice(runId);
    const from = s.requests.length;
    s.fault = null;
    let slices = 0;
    while (s.clock.now().getTime() - started < DAY * 1_000) {
      expect(s.requests).toHaveLength(from);
      expect(answer?.again.afterSeconds).toBeLessThanOrEqual(READ_MAX.waitSeconds);
      // The next slice comes when the wait is over; until then no sweep takes it for a stuck run.
      const { afterSeconds = 0 } = answer?.again ?? {};
      if (slices % 10 === 0) await kit.sweep(runId, afterSeconds * 1_000);
      expect(await kit.moves(runId)).toEqual({ moved: true, asked: false });
      s.clock.advance(afterSeconds * 1_000);
      await kit.standStill(runId, 1);
      answer = await kit.slice(runId);
      slices += 1;
    }
    expect(slices).toBeGreaterThanOrEqual(DAY / READ_MAX.waitSeconds);
    expect(s.requests.length).toBeGreaterThan(from);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    // The same sweep does find a run that nobody moved.
    const still = await kit.start();
    await kit.slice(still);
    await kit.standStill(still, 2);
    await kit.sweep(still);
    expect(await kit.moves(still)).toEqual({ moved: false, asked: true });
  });

  it('CW24: a pause keeps the wait the vendor asked for with its last page', async () => {
    const made = waitsAfterPages('sample_day', DAY * 1_000);
    const s = await vendorOf(made);
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    // Six and a half days were waited for; a day more is over the week a read may wait.
    await kit.slice(runId);
    await sql(
      { tenantId },
      `update tenant.intake_runs
          set cursor = jsonb_set(cursor, '{now,read,waitedMs}', $3::jsonb)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId, String(6.5 * DAY * 1_000)],
    );
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'quota_spent' });
    expect(await idsOf(kit, 'people')).toHaveLength(6);
    const from = s.requests.length;
    const { read } = await placeOf(kit, runId);
    await kit.start();
    // A person goes on at once, and still nobody asks before the time.
    const over = Date.parse(read?.notBefore as string);
    while (s.clock.now().getTime() < over) {
      const answer = await kit.slice(runId);
      expect(answer?.again.afterSeconds).toBeGreaterThan(0);
      expect(s.requests).toHaveLength(from);
      s.clock.advance((answer?.again.afterSeconds ?? 0) * 1_000);
    }
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });
});

describe('a question the vendor refuses with a time', () => {
  it('asked wait: a list of fields waits as long as the vendor said', async () => {
    const s = await vendorOf();
    s.fault = only(FIELDS, refuse(429, 600));
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    expect(await kit.slice(runId)).toEqual({ again: { afterSeconds: 600 } });
    const from = s.requests.length;
    s.clock.advance(599_000);
    expect(await kit.slice(runId)).toEqual({ again: { afterSeconds: 1 } });
    expect(s.requests).toHaveLength(from);
    s.fault = null;
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
  });

  it('asked wait: so does the question for the account', async () => {
    const s = await vendorOf();
    s.fault = only('/v1/me', refuse(429, 7_200));
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    expect(await kit.slice(runId)).toEqual({ again: { afterSeconds: READ_MAX.waitSeconds } });
    s.fault = null;
    s.clock.advance(7_199_000);
    expect(await kit.slice(runId)).toEqual({ again: { afterSeconds: 1 } });
    expect(s.requests).toHaveLength(1);
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
  });

  it('asked wait: one shorter than our own step changes nothing', async () => {
    const s = await vendorOf();
    for (const path of ['/v1/me', FIELDS]) {
      s.fault = only(path, refuse(429, 5));
      const kit = await connectedProject(s, { objects: ['people'] });
      const runId = await kit.start();
      const { afterSeconds = 0 } = (await kit.slice(runId))?.again ?? {};
      expect(afterSeconds).toBeGreaterThanOrEqual(30);
      expect(afterSeconds).toBeLessThanOrEqual(33);
      s.fault = null;
      s.clock.advance(afterSeconds * 1_000);
      expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    }
  });

  it('asked wait: the runner hands it on with a refusal alone, and never more than a day', async () => {
    const s = await vendorOf();
    const { db, actor, connectionId, features, source } = s;
    const opened = await openSource(db, actor, { connectionId, source, features });
    if (!opened.ok) throw new Error(opened.code);
    const ask = () => askSource(opened.value, 'account', {});
    s.fault = refuse(429, 90);
    expect(await ask()).toEqual({ ok: false, code: 'rate_limited', waitMs: 90_000 });
    s.fault = refuse(429, 3 * DAY);
    expect(await ask()).toMatchObject({ ok: false, waitMs: SOURCE_LIMITS.waitMs });
    s.fault = refuse(429);
    expect(await ask()).toEqual({ ok: false, code: 'rate_limited' });
    s.fault = null;
    expect(await ask()).toEqual({ ok: true, value: { id: '4711', label: 'Harbour Tools' } });
  });
});

// ---------- places that are lost ----------

describe('a place the vendor no longer takes', () => {
  it('CW16: the fields are asked anew and the object read again, with the size it had', async () => {
    const s = await vendorOf();
    // Pages of more than one row are too large, so the read goes on with one at a time.
    s.fault = only(PEOPLE, faults.tooLargeOver(sampleFake, 1));
    const kit = await connectedProject(s, { objects: ['orders', 'people'] }, ONE);
    const runId = await kit.start();
    await kit.run(runId, { stopAt: atRows('people', 2) });
    s.clock.advance(1_000);
    expect((await placeOf(kit, runId)).read?.size).toBe(1);
    s.world.expireCursors();
    const from = s.requests.length;
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(readsOf(s, FIELDS, from)).toBe(1);
    const pages = at(s, PEOPLE, from);
    // The one that was refused, then nine and no larger one.
    expect(pages.map(({ query }) => query.limit)).toEqual(Array.from({ length: 10 }, () => '1'));
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    const { objects } = (await kit.place(runId)).progress;
    expect(objects.people).toMatchObject({ rows: 9, restarts: 1, notices: {} });
    expect(objects.orders).toMatchObject({ rows: 4, restarts: 0 });
    expect(readsOf(s, '/v1/orders')).toBe(1);
  });

  it('CW16: the fourth time the run pauses; started again it has three more', async () => {
    const s = await vendorOf();
    s.fault = only(PEOPLE, refuse(400), true);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    for (const reads of [4, 8]) {
      expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'cursor_expired' });
      expect([readsOf(s, PEOPLE), readsOf(s, FIELDS)]).toEqual([reads, reads]);
      expect(await kit.start()).toBe(runId);
    }
    s.fault = null;
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });

  it('CW16: the size is kept over the pause too', async () => {
    const s = await vendorOf();
    const tooLarge = faults.tooLargeOver(sampleFake, 1);
    s.fault = only(PEOPLE, (req, real) => (isFirst(req) ? tooLarge : refuse(400))(req, real));
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'cursor_expired' });
    s.fault = null;
    const from = s.requests.length;
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(new Set(at(s, PEOPLE, from).map(({ query }) => query.limit))).toEqual(new Set(['1']));
  });

  it('CW40: a list of fields started again with fewer pages: no column of the first try stays', async () => {
    const s = await vendorOf();
    const nine = fieldsAre(9);
    let expired = false;
    s.fault = only(FIELDS, (req, real) => {
      if (expired) return fieldsAre(3)(req, real);
      if (req.query.cursor !== 'n8') return nine(req, real);
      expired = true;
      return refuse(400)(req, real);
    });
    const kit = await connectedProject(s, { objects: ['people'] }, ONE);
    const runId = await kit.start();
    await kit.run(runId, { stopAt: ({ place }) => (place.now as ObjectPlace | null)?.seq === 2 });
    expect((await kit.fieldPages('people')).map((page) => page.length)).toEqual([4, 4]);
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    const columns = ['Field 0 of 3', 'Field 1 of 3', 'Field 2 of 3'];
    expect(await kit.fieldPages('people')).toEqual([columns]);
    expect((await kit.staged('people'))?.columns).toEqual(columns);
    expect((await kit.place(runId)).progress.objects.people?.restarts).toBe(1);
  });
});

describe('a list that does not end', () => {
  /** The sample with a pace of two seconds for a question. */
  const slow = sampleWith({
    connector: () => ({}),
    source: ({ pace }) => ({ key: 'sample_paced', pace: { ...pace, minIntervalMs: 1_000 } }),
  });
  beforeAll(() => {
    defineIntakeSource(slow.source);
  });
  /** A page of fields whose cursor is `next`, whatever was asked for. */
  const listing = (next: (n: number) => string): Fault => {
    let n = 0;
    return only(FIELDS, () => {
      n += 1;
      const items = [{ key: `f${n}`, title: `F${n}`, type: 'text' }];
      return json({ items, next: `https://api.sample.example.test/v1?cursor=${next(n)}` });
    });
  };

  it.each([
    ['never end', (n: number) => `c${n}`, 'too_many_items', 6],
    ['repeat', (n: number) => `c${n % 2}`, 'bad_answer', 4],
  ])(
    'CW23: cursors that %s: bounded, at the pace, and the object is left out',
    async (...given) => {
      const [, next, code, pages] = given;
      const { listPages } = READ_MAX as { listPages: { fields: number } };
      const { fields } = listPages;
      listPages.fields = 6;
      undo.push(() => {
        listPages.fields = fields;
      });
      const s = await vendorOf(slow);
      const times: number[] = [];
      const list = listing(next);
      s.fault = (req, real) => {
        if (req.path.endsWith('/fields')) times.push(s.clock.now().getTime());
        return list(req, real);
      };
      const kit = await connectedProject(s, { objects: ['people', 'orders'] });
      const runId = await kit.start();
      expect(await kit.run(runId)).toMatchObject({ state: 'done' });
      expect(at(s, FIELDS)).toHaveLength(pages);
      const { objects } = (await kit.place(runId)).progress;
      expect(objects.people).toMatchObject({ state: 'left_out', code });
      expect(objects.orders).toMatchObject({ state: 'done', rows: 4 });
      // Every question, the one after the object was left out too, waited for the calls before it.
      const waits = times.slice(1).map((time, i) => time - (times[i] as number));
      expect(Math.min(...waits)).toBeGreaterThanOrEqual(2_000);
    },
  );

  it('CW23: an object whose cursors expire: its fields are asked for again at the pace', async () => {
    const s = await vendorOf(slow);
    const times: { path: string; time: number }[] = [];
    s.fault = (req, real) => {
      times.push({ path: req.path, time: s.clock.now().getTime() });
      return only(PEOPLE, refuse(400), true)(req, real);
    };
    const kit = await connectedProject(s, { objects: ['people'] });
    expect(await kit.run(await kit.start())).toMatchObject({ state: 'paused' });
    const waits = times.flatMap(({ path, time }, i) => {
      const last = times[i - 1];
      return path === FIELDS && last?.path === PEOPLE ? [time - last.time] : [];
    });
    expect(waits).toHaveLength(READ_MAX.restarts);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(2_000);
  });

  it('CW23: cursors that expire: started three times again at the pace, then a pause', async () => {
    const s = await vendorOf(slow);
    const times: number[] = [];
    s.fault = (req, real) => {
      times.push(s.clock.now().getTime());
      return only(FIELDS, refuse(400), true)(req, real);
    };
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    for (const reads of [4, 8]) {
      expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'cursor_expired' });
      expect(at(s, FIELDS)).toHaveLength(2 * reads);
      expect(readsOf(s, FIELDS)).toBe(reads);
      if (reads === 4) {
        const waits = times.slice(1).map((time, i) => time - (times[i] as number));
        expect(Math.min(...waits)).toBeGreaterThanOrEqual(2_000);
      }
      await kit.start();
    }
    s.fault = null;
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
  });
});

// ---------- pages that are not saved ----------

describe('a page that cannot be saved', () => {
  it.each([
    ['of rows', 'run.page', 2],
    ['of fields', 'run.fields', 0],
    ['that is the end of an object', 'run.object', 3],
  ])(
    'CW17: one %s: the third time in a row the run ends as internal',
    async (_n, action, pages) => {
      const s = await vendorOf();
      const kit = await connectedProject(s, { objects: ['people'] }, ONE);
      const runId = await kit.start();
      if (action === 'run.page') await kit.run(runId, { stopAt: atRows('people', 6) });
      const saved = await kit.staged('people');
      let tries = 0;
      before(
        action,
        () => {
          tries += 1;
          fails();
        },
        10,
      );
      s.clock.advance(1_000);
      const ended = await runOn(kit, runId);
      expect(ended).toMatchObject({ state: 'failed', code: 'internal' });
      expect(ended.thrown).toHaveLength(READ_MAX.saveFailures - 1);
      expect(tries).toBe(READ_MAX.saveFailures);
      const { place, progress } = await kit.place(runId);
      expect(place).toMatchObject({ claimedAt: null, now: { failures: 3 } });
      expect(await countedOf(runId)).toBe(READ_MAX.saveFailures);
      expect(progress.objects.people?.rows).toBe(pages * 3);
      if (action === 'run.page') expect(await kit.staged('people')).toEqual(saved);
    },
  );

  it.each([
    ['before it wrote anything', () => fails()],
    [
      'after all of it was written',
      (change: Db.Change<unknown>) => {
        change.audit = fails;
      },
    ],
  ])(
    'CW17: twice %s and then well: nothing is lost, and the count begins anew',
    async (_n, how) => {
      const s = await vendorOf();
      const { kit, runId } = await underWay(s, ['people', 'orders'], {});
      for (const rows of [6, 9]) {
        before('run.page', how, 2);
        for (const failures of [1, 2]) {
          await expect(kit.slice(runId)).rejects.toThrow('not saved');
          const now = await placeOf(kit, runId);
          expect(now).toMatchObject({ failures, staged: rows - 3 });
          s.clock.advance(1_000);
        }
        kit.use(ONE);
        await kit.run(runId, { stopAt: atRows('people', rows) });
        // After the last page the object is ended in the same slice.
        if (rows === 6) expect(await placeOf(kit, runId)).toMatchObject({ failures: 0 });
        s.clock.advance(1_000);
        kit.use({});
      }
      expect(await kit.run(runId)).toMatchObject({ state: 'done' });
      expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
      expect(readsOf(s, PEOPLE)).toBe(1);
      expect((await kit.place(runId)).progress.objects.people).toMatchObject({
        rows: 9,
        restarts: 0,
        notices: {},
      });
    },
  );

  it('CW17: a page that was not saved is asked for no sooner than the vendor said', async () => {
    const paced = waitsAfterPages('sample_waits', 900_000);
    const s = await vendorOf(paced);
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    before('run.page', fails);
    await expect(kit.slice(runId)).rejects.toThrow('not saved');
    const from = s.requests.length;
    s.clock.advance(1_000);
    expect((await kit.slice(runId))?.again.afterSeconds).toBeGreaterThan(890);
    expect(s.requests).toHaveLength(from);
  });

  it.each([
    ['its table was emptied', 'run.page', () => erase()],
    ['somebody signed in meanwhile', 'run.page', (s: StartedSource) => signInAgain(s)],
    ['the table was emptied after the last page', 'run.object', () => erase()],
  ])(
    'CW24: a page that is not kept, since %s: the wait the vendor asked for with it holds all the same',
    async (_n, action, work) => {
      const made = waitsAfterPages(`sample_lost_${action.slice(4)}_${work.length}`, 900_000);
      const s = await vendorOf(made, 1);
      const kit = await connectedProject(s, { objects: ['orders'] });
      const runId = await kit.start();
      let pages = -1;
      before(action, async () => {
        pages = s.requests.length;
        await work(s);
      });
      for (;;) {
        const answer = await kit.slice(runId);
        if (pages >= 0) {
          // Neither the account nor the fields are asked for before the time.
          expect(answer?.again.afterSeconds).toBeGreaterThan(800);
          expect(s.requests).toHaveLength(pages);
          break;
        }
        s.clock.advance((answer?.again.afterSeconds ?? 0) * 1_000);
      }
      s.clock.advance(900_000);
      expect(await kit.run(runId)).toMatchObject({ state: 'done' });
      expect(await kit.staged('orders')).toMatchObject({ state: 'ready', rows: 4 });
    },
  );

  it('CW24: a table that is emptied each time: the pause after it keeps that wait too', async () => {
    const s = await vendorOf(waitsAfterPages('sample_lost_always', 900_000));
    const kit = await connectedProject(s, { objects: ['orders'] });
    const runId = await kit.start();
    before('run.page', erase, 4);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'cursor_expired' });
    const from = s.requests.length;
    await kit.start();
    expect((await kit.slice(runId))?.again.afterSeconds).toBeGreaterThan(800);
    expect(s.requests).toHaveLength(from);
    s.clock.advance(900_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
  });

  it('CW17: a pause sets the count to 0', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s);
    before('run.page', fails, 2);
    for (let i = 0; i < 2; i += 1) {
      await expect(kit.slice(runId)).rejects.toThrow('not saved');
      s.clock.advance(1_000);
    }
    s.fault = refuse(401);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused' });
    s.fault = null;
    await kit.start();
    before('run.page', fails, 2);
    const ended = await runOn(kit, runId);
    expect(ended).toMatchObject({ state: 'done' });
    expect(ended.thrown).toHaveLength(2);
  });

  it.each([
    ['a page of rows', 'run.page'],
    ['a page of fields', 'run.fields'],
    ['the end of an object', 'run.object'],
  ])(
    'CW17: the answer of a commit is lost: %s is there once and the read goes on',
    async (_n, action) => {
      const s = await vendorOf();
      const kit = await connectedProject(s, { objects: ['people', 'orders'] });
      const runId = await kit.start();
      commits.lost = action;
      // Nothing is thrown: the slice that lost it reads to the end.
      expect(await kit.run(runId)).toMatchObject({ state: 'done', slices: 1 });
      expect(commits.lost).toBeNull();
      expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
      expect(at(s, PEOPLE)).toHaveLength(3);
      expect(at(s, FIELDS)).toHaveLength(2);
      const { progress } = await kit.place(runId);
      expect(progress.objects.people).toMatchObject({ rows: 9, restarts: 0, notices: {} });
    },
  );

  it('CW17: the place is that of another job by then: nothing is counted or written', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s);
    before('run.page', async () => {
      await sql(
        { tenantId },
        `update tenant.intake_runs set cursor = jsonb_set(cursor, '{idle}', '7')
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runId],
      );
      fails();
    });
    expect(await kit.slice(runId)).toBeUndefined();
    expect((await kit.place(runId)).place).toMatchObject({ idle: 7, now: { failures: 0 } });
    expect(await kit.runRow(runId)).toEqual({ state: 'running', code: null });
  });
});

describe('what is no page that cannot be saved', () => {
  it('CW18: the runner cuts the slice off: it ends at once, and nothing is counted', async () => {
    const s = await vendorOf();
    const { kit, runId, from } = await underWay(s);
    for (let i = 0; i < 4; i += 1) {
      const cut = new AbortController();
      before('run.page', () => {
        cut.abort();
        fails();
      });
      await expect(kit.slice(runId, { signal: cut.signal })).rejects.toThrow('not saved');
      s.clock.advance(1_000);
    }
    expect(at(s, PEOPLE, from)).toHaveLength(4);
    expect(await placeOf(kit, runId)).toMatchObject({ failures: 0, staged: 3 });
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });

  it('CW18: the workspace is busy: the job is told so each time, and nothing is counted', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s);
    const busy = () => {
      throw new TenantBusyError();
    };
    before('run.page', busy, 5);
    for (let i = 0; i < 5; i += 1) {
      // Thrown on, so that the runner queues the run again without an attempt.
      const slice = kit.slice(runId, { lastAttempt: true });
      await expect(slice).rejects.toBeInstanceOf(TenantBusyError);
      s.clock.advance(1_000);
    }
    expect(await placeOf(kit, runId)).toMatchObject({ failures: 0 });
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
  });

  it.each([
    ['the table was emptied', 'done', () => erase()],
    ['somebody signed in meanwhile', 'done', (s: StartedSource) => signInAgain(s)],
    ['the workspace may hold no more', 'failed', () => {}],
  ])('CW18: %s: no failed page is counted', async (_n, state, work) => {
    const s = await signedIn();
    const { kit, runId } = await underWay(s, ['people'], {});
    before('run.page', () => work(s));
    // 9 rows are not too many for the runner, but with the ones of a second table they are.
    if (state === 'failed') {
      await sql(
        { tenantId },
        `insert into tenant.intake_objects (tenant_id, project_id, object_no, object_key, name,
                columns, signature, profiles, state, rows)
         values ($1::uuid, $2::uuid, 99, 'held', 'held', '[]', 'none', '[]', 'stale', 5)`,
        [kit.projectId],
      );
    }
    const limits: Record<string, number> = state === 'failed' ? { 'intake.rows': 9 } : {};
    await withLimits(s, limits, async () => {
      expect(await kit.run(runId)).toMatchObject({ state });
    });
    expect(await countedOf(runId)).toBe(0);
  });

  it('CW18: the run is cancelled, or over, while a page is on its way: it ends quietly', async () => {
    const s = await vendorOf();
    const userId = s.actor.userId as string;
    const first = await underWay(s);
    s.fault = during(
      ({ path }) => path === PEOPLE,
      () => cancelRun(s.db, s.actor, userId, first.kit.projectId, first.runId),
    );
    expect(await first.kit.run(first.runId)).toMatchObject({ state: 'cancelled', code: null });
    expect(await placeOf(first.kit, first.runId)).toMatchObject({ failures: 0 });

    const second = await underWay(s);
    s.fault = during(
      ({ path }) => path === PEOPLE,
      () =>
        sql(
          { tenantId },
          `update tenant.intake_runs set state = 'cancelled', finished_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [second.runId],
        ),
    );
    expect(await second.kit.slice(second.runId)).toBeUndefined();
    expect(await placeOf(second.kit, second.runId)).toMatchObject({ failures: 0, staged: 3 });
    expect(await second.kit.runRow(second.runId)).toMatchObject({ state: 'cancelled' });
  });
});

// ---------- the erasure of a person ----------

describe('a table that goes out of date beside the read', () => {
  it('CW19: the object being read: it is read again, and counted', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s, ['people', 'orders'], {});
    s.fault = during(({ path }) => path === PEOPLE, erase);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await kit.staged('people')).toMatchObject({ state: 'ready', rows: 9 });
    expect([readsOf(s, PEOPLE), readsOf(s, '/v1/orders')]).toEqual([2, 1]);
    expect((await kit.place(runId)).progress.objects.people?.restarts).toBe(1);
  });

  it('CW19: one that was finished before the object being read: it is read again too', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s, ['orders', 'people'], {});
    expect(await kit.staged('orders')).toMatchObject({ state: 'ready' });
    s.fault = during(({ path }) => path === PEOPLE, erase);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    for (const [object, rows] of [
      ['orders', 4],
      ['people', 9],
    ] as const) {
      expect(await kit.staged(object)).toMatchObject({ state: 'ready', rows });
      expect((await kit.place(runId)).progress.objects[object]).toMatchObject({
        state: 'done',
        rows,
        restarts: 1,
      });
    }
    expect([readsOf(s, '/v1/orders'), readsOf(s, PEOPLE)]).toEqual([2, 2]);
  });

  it.each([
    ['of the object', 'run.object'],
    ['of the run', 'run.end'],
  ])('CW19: between the last page and the end %s: it is read again', async (_n, action) => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    before(action, erase);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await kit.staged('people')).toMatchObject({ state: 'ready', rows: 9 });
    expect(readsOf(s, PEOPLE)).toBe(2);
    expect((await kit.place(runId)).progress.objects.people).toMatchObject({ restarts: 1 });
  });

  it('CW19: a `since` that was kept goes with the table', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['orders', 'people'] }, ONE);
    const runId = await kit.start();
    await kit.run(runId, { stopAt: atRows('people', 3) });
    const planted = s.clock.now().toISOString();
    await sql(
      { tenantId },
      `update tenant.intake_runs
          set progress = jsonb_set(progress, '{objects,orders,since}', $3::jsonb)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId, JSON.stringify({ at: planted, mark: null, account: null })],
    );
    await erase();
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    // What the second read of it keeps is its own.
    const since = (await kit.place(runId)).progress.objects.orders?.since;
    expect(since).toMatchObject({ account: '4711' });
    expect(since?.at).not.toBe(planted);
  });

  it('CW19: again and again: a pause after three new starts, and a person goes on', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['orders'] });
    const runId = await kit.start();
    before('run.check', erase, 4);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'cursor_expired' });
    expect(readsOf(s, '/v1/orders')).toBe(4);
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await kit.staged('orders')).toMatchObject({ state: 'ready', rows: 4 });
  });
});

// ---------- one object against all ----------

describe('an object the vendor does not give', () => {
  it.each([
    ['not_allowed', 403],
    ['not_found', 404],
  ])(
    'CW20: %s on one of three: the others are read, the run is done and says so',
    async (code, status) => {
      const s = await vendorOf();
      const kit = await connectedProject(s, { objects: THREE });
      // It was read once, by an earlier run.
      await kit.run(await kit.start());
      expect(await readyKeys(s, kit)).toEqual(THREE);
      s.fault = only('/v1/visits', refuse(status));
      const runId = await kit.start();
      expect(await kit.run(runId)).toMatchObject({ state: 'done', code: null });
      const { objects } = (await kit.place(runId)).progress;
      expect(objects.visits).toMatchObject({ state: 'left_out', code, rows: 0 });
      expect([objects.people?.state, objects.orders?.state]).toEqual(['done', 'done']);
      expect(await kit.staged('visits')).toMatchObject({ state: 'stale' });
      expect(await readyKeys(s, kit)).toEqual(['people', 'orders']);
    },
  );

  it('CW20: refused with its fields: left out all the same, and its table of before is stale', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    await kit.run(await kit.start());
    s.fault = only(FIELDS, refuse(403));
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    const { people } = (await kit.place(runId)).progress.objects;
    expect(people).toMatchObject({ state: 'left_out', code: 'not_allowed' });
    expect(await readyKeys(s, kit)).toEqual(['orders']);
  });

  it('CW20: on all three: failed with the code of the first, and nothing is in a plan', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: THREE });
    s.fault = (req, real) => {
      if (req.path === PEOPLE) return refuse(404)(req, real);
      return ['/v1/visits', '/v1/orders'].includes(req.path) ? refuse(403)(req, real) : real();
    };
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'failed', code: 'not_found' });
    const { objects } = (await kit.place(runId)).progress;
    expect(THREE.map((key) => objects[key]?.code)).toEqual([
      'not_found',
      'not_allowed',
      'not_allowed',
    ]);
    expect(await readyKeys(s, kit)).toEqual([]);
  });

  it('CW20: refused to somebody who signed in meanwhile: the account is asked first, nothing is left out', async () => {
    const s = await signedIn();
    const { kit, runId } = await underWay(s, ['people', 'orders'], {});
    let other = false;
    s.fault = async (req, real) => {
      if (req.path === '/v1/me' && other) return json({ id: 4712, name: 'Somebody' });
      if (req.path !== PEOPLE) return real();
      await signInAgain(s);
      other = true;
      return refuse(403)(req, real);
    };
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    const { people } = (await kit.place(runId)).progress.objects;
    expect(people).toMatchObject({ state: 'reading', rows: 3 });
  });

  it.each([
    ['rows', PEOPLE],
    ['fields', FIELDS],
  ])(
    'CW16: a place of %s lost to somebody who signed in meanwhile: no new start',
    async (_n, path) => {
      const s = await signedIn();
      let other = false;
      s.fault = async (req, real) => {
        if (req.path === '/v1/me' && other) return json({ id: 4712, name: 'Somebody' });
        if (req.path !== path || isFirst(req)) return real();
        await signInAgain(s);
        other = true;
        return refuse(400)(req, real);
      };
      const kit = await connectedProject(s, { objects: ['people'] });
      const runId = await kit.start();
      expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
      const { people } = (await kit.place(runId)).progress.objects;
      expect(people).toMatchObject({ state: 'reading', restarts: 0 });
      expect(readsOf(s, path)).toBe(1);
    },
  );

  it('CW21: one row that is too large for an answer: this object is left out, the next one is read', async () => {
    const s = await vendorOf();
    s.fault = only(PEOPLE, faults.tooLargeOver(sampleFake, 0));
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(at(s, PEOPLE).at(-1)?.query.limit).toBe('1');
    const { objects } = (await kit.place(runId)).progress;
    expect(objects.people).toMatchObject({ state: 'left_out', code: 'too_large' });
    expect(objects.orders).toMatchObject({ state: 'done' });
  });

  it('CW21: an answer nobody can read: the same', async () => {
    const s = await vendorOf();
    s.fault = only(PEOPLE, faults.notJson(), true);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    const { objects } = (await kit.place(runId)).progress;
    expect(objects.people).toMatchObject({ state: 'left_out', code: 'bad_answer', rows: 0 });
    expect(await kit.staged('people')).toMatchObject({ state: 'stale' });
  });
});

describe('more than the workspace may hold', () => {
  it.each([
    ['too_many_rows', 'of one object, by the runner', ['people'], { 'intake.rows': 8 }],
    ['too_many_rows', 'of two together', ['orders', 'people'], { 'intake.rows': 9 }],
    ['too_many_bytes', 'of one object', ['people'], { 'intake.staged_bytes': 500 }],
    ['too_many_bytes', 'of two together', ['orders', 'people'], { 'intake.staged_bytes': 700 }],
  ])('CW22: %s %s: failed with the code, and nothing staged is in a plan', async (...given) => {
    const [code, , objects, limits] = given;
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects });
    const runId = await kit.start();
    await withLimits(s, limits, async () => {
      expect(await kit.run(runId)).toMatchObject({ state: 'failed', code });
    });
    expect((await kit.staged('people'))?.rows).toBeLessThan(9);
    if (objects.length > 1) {
      expect((await kit.place(runId)).progress.objects.orders).toMatchObject({ state: 'done' });
    }
    expect(await readyKeys(s, kit)).toEqual([]);
    expect((await kit.place(runId)).place.claimedAt).toBeNull();
    // A person makes room, or chooses less, and reads anew.
    const again = await kit.start();
    expect(again).not.toBe(runId);
    expect(await kit.run(again)).toMatchObject({ state: 'done' });
  });
});

// ---------- the seam for lists ----------

describe('a list that is read beside the objects', () => {
  const USERS = '/v1/users';
  /** Users before the objects; a page is kept by `onPage`, whose work stands beside the place. */
  const withUsers = (onPage: OnListPage<unknown>, maxItems?: number, when = 'before') => ({
    lists: {
      next: (_source: unknown, { lists, objects }: ReadStateOfRun['progress']) => {
        const isOver = ['done', 'left_out'].includes(lists.users?.state ?? '');
        const objectsLeft = Object.values(objects).some(({ state }) => state === 'waiting');
        return isOver || (when === 'after' && objectsLeft) ? null : ('users' as const);
      },
      onPage: () => onPage,
      ...(maxItems !== undefined && { maxItems }),
    },
  });
  const keep =
    (kit: () => ConnectedKit, runId: () => string): OnListPage<unknown> =>
    async (tx, { number, items }) => {
      const { projectId } = kit();
      const page = items as JsonObject[];
      const info = { projectId, runId: runId(), object: '', seq: number, items: page };
      await addSourceInfo(tx, { ...info, kind: 'users' });
      return items.length;
    };
  const keptPages = async (kit: ConnectedKit): Promise<string[][]> =>
    (
      await sql<{ items: { id: string }[] }>(
        { tenantId },
        `select items from tenant.intake_source_info
          where tenant_id = $1::uuid and project_id = $2::uuid and kind = 'users' order by seq`,
        [kit.projectId],
      )
    ).map(({ items }) => items.map(({ id }) => id));
  const listOf = async (kit: ConnectedKit, runId: string, kind: ListKind = 'users') =>
    (await kit.place(runId)).progress.lists[kind];
  /** A project of people with such a list, whose hook may be wrapped. */
  async function reading(
    s: StartedSource,
    {
      wrap = (hook: OnListPage<unknown>) => hook,
      maxItems,
      when,
      budget = ONE,
    }: {
      wrap?: (hook: OnListPage<unknown>) => OnListPage<unknown>;
      maxItems?: number;
      when?: string;
      budget?: { budgetMs?: number };
    } = {},
  ) {
    const kit: ConnectedKit = await connectedProject(s, { objects: ['orders'] });
    const runId: string = await kit.start();
    const hook = wrap(
      keep(
        () => kit,
        () => runId,
      ),
    );
    kit.use({ ...budget, ...withUsers(hook, maxItems, when) });
    return { kit, runId };
  }

  it('list hook: a list saved over two slices, before the objects', async () => {
    const s = await vendorOf();
    const pages: unknown[] = [];
    const { kit, runId } = await reading(s, {
      wrap: (hook) => (tx, page) => {
        pages.push({ number: page.number, n: page.items.length, last: page.last });
        return hook(tx, page);
      },
    });
    await kit.run(runId, { stopAt: ({ progress }) => progress.lists.users?.items === 2 });
    expect(await listOf(kit, runId)).toEqual({ state: 'reading', items: 2, notices: {} });
    expect((await kit.place(runId)).place.now).toMatchObject({ list: 'users', seq: 1 });
    expect(await keptPages(kit)).toEqual([['u1', 'u2']]);
    expect(at(s, '/v1/orders')).toHaveLength(0);
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await listOf(kit, runId)).toEqual({ state: 'done', items: 3, notices: {} });
    expect(await keptPages(kit)).toEqual([['u1', 'u2'], ['u3']]);
    expect(pages).toEqual([
      { number: 0, n: 2, last: false },
      { number: 1, n: 1, last: true },
    ]);
    expect(readsOf(s, USERS)).toBe(1);
  });

  it('list hook: a list after the objects', async () => {
    const s = await vendorOf();
    const { kit, runId } = await reading(s, { when: 'after' });
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    const paths = s.requests.map(({ path }) => path);
    expect(paths.indexOf(USERS)).toBeGreaterThan(paths.lastIndexOf('/v1/orders'));
    expect(await listOf(kit, runId)).toMatchObject({ state: 'done', items: 3 });
  });

  it('list hook: one that throws: neither the page nor the place is kept; the third time ends the run', async () => {
    const s = await vendorOf();
    // Each page twice: one that is saved ends the count of those that were not.
    const left = [2, 2];
    const { kit, runId } = await reading(s, {
      wrap: (hook) => async (tx, page) => {
        const n = await hook(tx, page);
        if ((left[page.number] ?? 0) > 0) {
          left[page.number] = (left[page.number] ?? 0) - 1;
          fails();
        }
        return n;
      },
    });
    // The question for the account has a slice of its own.
    await kit.slice(runId);
    for (const failures of [1, 2]) {
      s.clock.advance(1_000);
      await expect(kit.slice(runId)).rejects.toThrow('not saved');
      expect(await keptPages(kit)).toEqual([]);
      expect(await listOf(kit, runId)).toBeUndefined();
      expect((await kit.place(runId)).place.now).toMatchObject({ seq: 0, failures });
    }
    s.clock.advance(1_000);
    await kit.run(runId, { stopAt: ({ progress }) => progress.lists.users?.items === 2 });
    for (const failures of [1, 2]) {
      s.clock.advance(1_000);
      await expect(kit.slice(runId)).rejects.toThrow('not saved');
      expect(await keptPages(kit)).toEqual([['u1', 'u2']]);
      expect(await listOf(kit, runId)).toMatchObject({ state: 'reading', items: 2 });
      expect((await kit.place(runId)).place.now).toMatchObject({ seq: 1, failures });
    }
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await keptPages(kit)).toEqual([['u1', 'u2'], ['u3']]);

    const never = await reading(s, { wrap: () => async () => fails() });
    const ended = await runOn(never.kit, never.runId);
    expect(ended).toMatchObject({ state: 'failed', code: 'internal' });
    expect(ended.thrown).toHaveLength(2);
    expect(await keptPages(never.kit)).toEqual([]);
  });

  it('list hook: over a small maxItems: the last page is saved, items is what the hook answered', async () => {
    const s = await vendorOf();
    // Six users in pages of two, of which the hook keeps one each.
    s.fault = only(USERS, (req) => {
      const from = Number(req.query.cursor?.slice(1) ?? 0);
      const items = [from, from + 1].map((i) => ({ id: `u${i}`, title: `U${i}`, active: true }));
      const next = from < 4 ? `https://api.sample.example.test/v1?cursor=n${from + 2}` : null;
      return json({ items, next });
    });
    const { kit, runId } = await reading(s, {
      maxItems: 1,
      wrap: (hook) => async (tx, page) => {
        await hook(tx, { ...page, items: page.items.slice(0, 1) });
        return 1;
      },
    });
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await listOf(kit, runId)).toEqual({
      state: 'left_out',
      items: 2,
      notices: {},
      code: 'too_many_items',
    });
    expect(await keptPages(kit)).toEqual([['u0'], ['u2']]);
    expect(at(s, USERS)).toHaveLength(2);
    expect((await kit.place(runId)).progress.objects.orders).toMatchObject({ state: 'done' });
  });

  it('list hook: the answer of its commit is lost: the page is there once and the read goes on', async () => {
    const s = await vendorOf();
    const { kit, runId } = await reading(s, { budget: {} });
    commits.lost = 'run.list';
    expect(await kit.run(runId)).toMatchObject({ state: 'done', slices: 1 });
    expect(commits.lost).toBeNull();
    expect(await listOf(kit, runId)).toMatchObject({ state: 'done', items: 3 });
    expect(at(s, USERS)).toHaveLength(2);
  });

  it('list: not allowed: it is left out with the code, and the objects are read', async () => {
    const s = await vendorOf();
    s.fault = only(USERS, refuse(403));
    const { kit, runId } = await reading(s);
    expect(await kit.run(runId)).toMatchObject({ state: 'done', code: null });
    expect(await listOf(kit, runId)).toMatchObject({ state: 'left_out', code: 'not_allowed' });
    expect(await kit.staged('orders')).toMatchObject({ state: 'ready' });
  });

  it('CW23: a list whose cursors expire: started three times again, then left out', async () => {
    const s = await vendorOf();
    s.fault = only(USERS, refuse(400), true);
    const { kit, runId } = await reading(s);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(readsOf(s, USERS)).toBe(4);
    // What the last try gave, and not the sum of all of them.
    expect(await listOf(kit, runId)).toEqual({
      state: 'left_out',
      items: 2,
      notices: {},
      code: 'cursor_expired',
    });
  });

  it('CW23: a pause gives a list three new starts too', async () => {
    const s = await signedIn();
    let status = 400;
    s.fault = only(
      USERS,
      (req, real) => {
        // After three new starts the vendor signs the person out instead.
        if (status === 400 && readsOf(s, USERS) === 4) status = 401;
        return refuse(status)(req, real);
      },
      true,
    );
    const { kit, runId } = await reading(s);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'signed_out' });
    expect((await kit.place(runId)).place.now).toMatchObject({ list: 'users', restarts: 3 });
    s.fault = only(USERS, refuse(400), true);
    await signInAgain(s);
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(readsOf(s, USERS)).toBe(7);
  });

  it('list: signed out: the run pauses and goes on at that page; a refused account keeps the place', async () => {
    const s = await signedIn();
    s.fault = only(USERS, refuse(401), true);
    const { kit, runId } = await reading(s);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'signed_out' });
    expect((await kit.place(runId)).place.now).toMatchObject({ list: 'users', seq: 1 });
    await signInAgain(s);
    await kit.start();
    s.fault = only('/v1/me', refuse(503));
    const first = await kit.slice(runId);
    expect(first?.again.afterSeconds).toBeGreaterThanOrEqual(30);
    expect((await kit.place(runId)).place.now).toMatchObject({
      list: 'users',
      seq: 1,
      asking: { tries: 1 },
    });
    s.fault = null;
    s.clock.advance(40_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(readsOf(s, USERS)).toBe(1);
    expect(await keptPages(kit)).toEqual([['u1', 'u2'], ['u3']]);
  });

  it('list: a busy vendor: waits are counted for the list, and it is asked again', async () => {
    const s = await vendorOf();
    s.fault = only(USERS, refuse(429, 600));
    const { kit, runId } = await reading(s);
    await kit.run(runId, { stopAt: ({ place }) => place.now !== null && 'list' in place.now });
    expect((await kit.place(runId)).place.now).toMatchObject({ asking: { tries: 1 } });
    s.fault = null;
    const waits = await waitsOf(s, kit, runId);
    expect(waits[0]).toBeGreaterThan(590);
    expect(await kit.runRow(runId)).toEqual({ state: 'done', code: null });
  });
});
