// The collector of connected projects (TIMPVWS03; autobuild/SPEC.md Q40.337, Q40.339, the cases CW1
// to CW12, CW38 and CW39), through the job, on the made-up vendor of ../sources/fakes/sample.ts and
// the clock of its kit. How a read stops, waits and goes on is stops.test.ts (S04).
//
// `ONE` leaves a slice time for one question to the vendor, so that something can happen between any
// two of them.
import type { JsonObject } from '@erp/config';
import { commitChange, getTenantDb, registerPreCommitCheck } from '@erp/db';
import { closeConnections, scratchQueue, withConn } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { dispatchOnce, runJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import * as fc from 'fast-check';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readConnection,
  removeConnection,
  storeTokens,
  updateConnection,
} from '../../../src/connectors/index.ts';
import type { CollectAnswer, CollectSlice } from '../../../src/intake/collect.ts';
import { collectorOf } from '../../../src/intake/collect.ts';
import { CONNECTED_SLICE_MS } from '../../../src/intake/connected/index.ts';
import { namedFields } from '../../../src/intake/connected/object.ts';
import { READ_MAX, type ReadStateOfRun } from '../../../src/intake/connected/state.ts';
import {
  defineIntakeSource,
  type SourceField,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { beginObject } from '../../../src/intake/stage.ts';
import { readySizes } from '../../../src/intake/store.ts';
import { registerIntakeCollectJob } from '../../../src/jobs/intake-collect.ts';
import { sample, sampleFake, sampleWith } from '../sources/fakes/sample.ts';
import { type Fault, faults, prepareKit, type StartedSource, startSource } from '../sources/kit.ts';
import { logOf, sql } from '../support.ts';
import { type ConnectedKit, connectedProject, setKey, setRight, withCollectors } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let tenantId: string;
let open: StartedSource[] = [];
beforeAll(async () => {
  tenantId = (await prepareKit()).tenant.tenantId;
}, 60_000);
beforeEach(async () => {
  // The runner's log of a page that was not saved.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await clearEvents();
});
afterEach(async () => {
  noMoreBefore();
  for (const vendor of open.splice(0)) await vendor.close();
  vi.restoreAllMocks();
});
afterAll(async () => {
  open = [];
  await clearEvents();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});
vi.setConfig({ testTimeout: 60_000 });

/** No event of an earlier test is due any more. */
const clearEvents = () =>
  withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [tenantId]),
  );

/** Time for one question: the worst case of the sample is 4 s, and a request takes 200 ms. */
const ONE = { budgetMs: 4_100 };
const ALL_PEOPLE = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'];
const ORDERS = ['o1', 'o2', 'o3', 'o4'];

async function vendorOf(
  { source, fake }: { source: typeof sample; fake: typeof sampleFake } = {
    source: sample,
    fake: sampleFake,
  },
  entry: 'pasted' | 'signed in' = 'pasted',
): Promise<StartedSource> {
  const s = await startSource(source, fake, { entry: fake.entries[entry === 'pasted' ? 0 : 1] });
  open.push(s);
  return s;
}
const signedIn = () => vendorOf(undefined, 'signed in');

const json = (body: JsonObject): TestReply => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
/** The path and query of the requests from number `from` on, without the token. */
const asked = (s: StartedSource, from = 0): string[] => s.requests.slice(from).map((r) => r.path);
const isFirstPage = (object: string) => (r: RecordedRequest) =>
  r.path === `/v1/${object}` && r.query.cursor === undefined && (r.query.start ?? '0') === '0';
/** How often the first page of an object was asked for: how often it was read. */
const readsOf = (s: StartedSource, object: string): number =>
  s.requests.filter(isFirstPage(object)).length;
/** Whose account the vendor says it is; every other answer is its own, or that of `more`. */
const accountIs =
  (id: number | null, more?: Fault): Fault =>
  (req, real) =>
    req.path === '/v1/me' ? json({ id, name: 'Somebody' }) : more ? more(req, real) : real();
/** Does `work` once, after the first request that `is` one, before its answer comes. */
function during(is: (req: RecordedRequest) => boolean, work: () => Promise<unknown>): Fault {
  let done = false;
  return async (req, real) => {
    if (!done && is(req)) {
      done = true;
      await work();
    }
    return real();
  };
}
let noMoreBefore = (): void => {};
/** Does `work` once, before the first commit of this action reads or locks anything. */
function before(action: string, work: () => unknown): void {
  let done = false;
  noMoreBefore = registerPreCommitCheck(async (change) => {
    if (done || change.action !== `intake.${action}`) return;
    done = true;
    await work();
  });
}
/** The person signs in at the vendor again: new tokens under a new `connected_at`. */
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
async function edit(s: StartedSource, change: { name?: string; status?: 'active' | 'disabled' }) {
  const row = await readConnection(s.db, s.connectionId);
  if (row === null) throw new Error('the connection is gone');
  await updateConnection(s.db, s.actor, {
    id: s.connectionId,
    expectedVersion: row.version,
    ...change,
  });
}
const setHost = (s: StartedSource, host: string) =>
  sql(
    { tenantId },
    `update tenant.integration_connections set host = $3
      where tenant_id = $1::uuid and id = $2::uuid`,
    [s.connectionId, host],
  );

const idsOf = async (kit: ConnectedKit, object: string): Promise<string[]> =>
  Object.keys((await kit.staged(object))?.byId ?? {}).sort();
/** A stop as soon as `n` rows of an object are saved. */
const atRows =
  (object: string, n: number) =>
  ({ progress }: ReadStateOfRun): boolean =>
    (progress.objects[object]?.rows ?? 0) >= n;
const actionsOf = async (runId: string): Promise<string[]> =>
  (await logOf({ tenantId }, runId)).filter((l) => l.log === 'audit').map((l) => l.name);

describe('a connected project is read to its end', () => {
  it('CW1: two objects: every row once, both tables ready, the fields saved, the run done', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['orders', 'people'] });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done', code: null });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    expect(await idsOf(kit, 'orders')).toEqual(ORDERS);
    for (const object of ['people', 'orders']) {
      const table = await kit.staged(object);
      expect(table).toMatchObject({ state: 'ready' });
      expect((await kit.fieldPages(object)).flat()).toEqual(table?.columns);
      expect(readsOf(s, object)).toBe(1);
    }
    expect((await kit.staged('people'))?.byId.p2).toMatchObject({ name: 'Bo', name_2: 'old Bo' });
    // In the order chosen.
    const pages = asked(s).filter((path) => path === '/v1/people' || path === '/v1/orders');
    expect(pages).toEqual([...pages].sort());

    const { progress, place } = await kit.place(runId);
    expect(progress.order).toEqual(['orders', 'people']);
    expect(progress.objects.people).toMatchObject({ state: 'done', rows: 9, notices: {} });
    expect(place).toMatchObject({ now: null, claimedAt: null, binding: { account: '4711' } });
    const [project] = await sql<{ account: JsonObject }>(
      { tenantId },
      `select source_config->'account' as account from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [kit.projectId],
    );
    expect(project?.account).toEqual({ id: '4711', label: 'Harbour Tools' });
  });

  it('CW1: the parameters go with every question, and no log holds a word of the vendor', async () => {
    const s = await vendorOf();
    const params = { areas: ['north', 'south'] };
    const kit = await connectedProject(s, { objects: ['people'], params });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE.slice(0, 8));
    const log = JSON.stringify(await logOf({ tenantId }, runId));
    for (const word of ['people', 'Ada', 'Harbour', '4711', 'example', 'cursor']) {
      expect(log).not.toContain(word);
    }
    expect(collectorOf('connector'), 'the built-in one is known to the job').toBeDefined();
  });

  it('rows hook: it gets every page in the commit of the page, which it can undo', async () => {
    const s = await vendorOf();
    const pages: { object: string; ids: string[] }[] = [];
    let fails = true;
    const onRows = async (_tx: unknown, { object, page }: { object: string; page: SourcePage }) => {
      if (pages.length === 1 && fails) throw new Error('not kept');
      pages.push({ object, ids: page.ids });
    };
    const kit = await connectedProject(s, { objects: ['people'] }, { onRows });
    const runId = await kit.start();
    await expect(kit.slice(runId)).rejects.toThrow('not kept');
    expect(await idsOf(kit, 'people')).toEqual(['p1', 'p2', 'p3']);
    expect((await kit.place(runId)).progress.objects.people?.rows).toBe(3);
    fails = false;
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(pages.map(({ object }) => object)).toEqual(['people', 'people', 'people']);
    expect(pages.flatMap(({ ids }) => ids)).toEqual(ALL_PEOPLE);
  });

  it('nothing chosen: the run ends as nothing_chosen, without a call', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: [] });
    expect(await kit.run(await kit.start())).toMatchObject({
      state: 'failed',
      code: 'nothing_chosen',
    });
    expect(s.requests).toEqual([]);
  });

  it('CW10: an object that is chosen no more is stale after the next read and in no plan', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    await kit.run(await kit.start());
    expect((await readySizes(s.db, kit.projectId)).map(({ key }) => key)).toEqual([
      'people',
      'orders',
    ]);
    await sql(
      { tenantId },
      `update tenant.intake_projects
          set source_config = jsonb_set(source_config, '{objects}', '["orders"]')
        where tenant_id = $1::uuid and id = $2::uuid`,
      [kit.projectId],
    );
    expect(await kit.run(await kit.start())).toMatchObject({ state: 'done' });
    expect(await kit.staged('people')).toMatchObject({ state: 'stale' });
    expect((await readySizes(s.db, kit.projectId)).map(({ key }) => key)).toEqual(['orders']);
    expect([readsOf(s, 'people'), readsOf(s, 'orders')]).toEqual([1, 2]);
  });

  it('CW12: ids given twice on two pages: one row, the later, told as a notice; nothing is read again', async () => {
    const s = await vendorOf();
    s.fault = async (req, real) => {
      const reply = (await real()) as Extract<TestReply, { status: number }>;
      if (req.path !== '/v1/people' || req.query.cursor === undefined) return reply;
      const body = JSON.parse(String(reply.body)) as { items: JsonObject[] };
      const items = body.items.map((row) =>
        row.id === 'p5' ? { ...row, id: 'p1', name: 'Ada the later' } : row,
      );
      return { ...reply, body: JSON.stringify({ ...body, items }) };
    };
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE.filter((id) => id !== 'p5'));
    expect((await kit.staged('people'))?.byId.p1?.name).toBe('Ada the later');
    const { people, orders } = (await kit.place(runId)).progress.objects;
    expect(people).toMatchObject({ rows: 8, restarts: 0, notices: { rows_repeated: 1 } });
    expect(orders?.notices).toEqual({});
    expect(readsOf(s, 'people')).toBe(1);
  });
});

describe('the names of the columns', () => {
  it('CW11: blank, equal and very long names: those saved with the fields are those staged', async () => {
    const s = await vendorOf();
    const long = 'x'.repeat(5_000);
    const names = ['id', '', ' \t ', 'name', 'name', 'name_2', long, long, 'column_2'];
    const items = names.map((title, i) => ({
      key: i === 0 ? 'id' : `k${i}`,
      title,
      type: 'text',
      custom: true,
    }));
    s.fault = (req, real) => {
      if (req.path !== '/v1/objects/people/fields') return real();
      const at = Number(req.query.cursor?.slice(1) ?? 0);
      const next =
        at + 4 < items.length ? `https://api.sample.example.test/v1?cursor=n${at + 4}` : null;
      return json({ items: items.slice(at, at + 4), next });
    };
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    const table = await kit.staged('people');
    const pages = await kit.fieldPages('people');
    expect(pages.map((page) => page.length)).toEqual([4, 4, 1]);
    expect(pages.flat()).toEqual(table?.columns);
    expect(new Set(table?.columns).size).toBe(names.length);
    expect(table?.columns).toEqual(expect.arrayContaining(['id', 'name', 'name_2', long]));
    expect(Object.keys(table?.byId ?? {})).toHaveLength(9);
  });

  it('CW11: fewer pages of fields than the last time: none of the earlier ones stays', async () => {
    const s = await vendorOf();
    const fieldsAre = (n: number): Fault => {
      const items = Array.from({ length: n }, (_, i) => ({
        key: i === 0 ? 'id' : `k${i}`,
        title: `Field ${i}`,
        type: 'text',
        custom: true,
      }));
      return (req, real) => {
        if (req.path !== '/v1/objects/people/fields') return real();
        const at = Number(req.query.cursor?.slice(1) ?? 0);
        const next = at + 4 < n ? `https://api.sample.example.test/v1?cursor=n${at + 4}` : null;
        return json({ items: items.slice(at, at + 4), next });
      };
    };
    const kit = await connectedProject(s, { objects: ['people'] });
    for (const [n, pages] of [
      [9, 3],
      [3, 1],
    ] as const) {
      s.fault = fieldsAre(n);
      expect(await kit.run(await kit.start())).toMatchObject({ state: 'done' });
      const saved = await kit.fieldPages('people');
      expect(saved).toHaveLength(pages);
      expect(saved.flat()).toEqual((await kit.staged('people'))?.columns);
    }
  });

  it('CW11: for any names, over any pages, beginObject answers the names that were saved', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    const field = (column: string, i: number): SourceField => ({
      key: `k${i}`,
      column,
      label: column,
      custom: true,
      type: 'text',
    });
    const name = fc.oneof(
      fc.constantFrom('', ' ', '\u00a0', '\u0000', 'a', 'a_2', 'a_3', 'A', ' a', 'column_1'),
      fc.constantFrom('column_2', 'column_2_2', 'column_3', '__proto__', '\ud800', 'ä|b'),
      fc.string({ unit: 'binary', maxLength: 6 }),
    );
    let n = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.array(name, { maxLength: 5 }), { maxLength: 4 }),
        async (pages) => {
          const fields = pages.map((page, p) => page.map((column, i) => field(column, p * 10 + i)));
          const saved = namedFields(fields).pages;
          expect(saved.map((page) => page.length)).toEqual(pages.map((page) => page.length));
          const columns = saved.flat().map(({ column }) => column);
          n += 1;
          const objectKey = `names ${n}`;
          await beginObject(s.db, s.actor, {
            projectId: kit.projectId,
            runId,
            objectKey,
            name: objectKey,
            columns,
            empty: true,
          });
          expect((await kit.staged(objectKey))?.columns).toEqual(columns);
        },
      ),
      { numRuns: 60, seed: 40_337 },
    );
  });

  it('CW11: more fields than a table has columns: the first 500 are kept, the rest is told', () => {
    const fields = Array.from({ length: 1_203 }, (_, i) => ({
      key: `k${i}`,
      column: i % 2 ? 'same' : '',
      label: '',
      custom: false,
      type: 'text' as const,
    }));
    const pages = [fields.slice(0, 400), fields.slice(400, 900), fields.slice(900)];
    const named = namedFields(pages);
    expect(named.pages.map((page) => page.length)).toEqual([400, 100, 0]);
    expect(named.notices).toEqual([{ code: 'too_many_fields', count: 703 }]);
  });
});

describe('the time of a slice', () => {
  /** The sample whose page may take 12 s at worst, the most a source may. */
  const slowOne = () => {
    const made = sampleWith({
      connector: () => ({}),
      source: ({ pace }) => ({ key: 'sample_slow', pace: { ...pace, timeoutMs: 6_000 } }),
    });
    defineIntakeSource(made.source);
    return made;
  };

  it('CW2: a slow source gets its page in every slice; the time the account took counts', async () => {
    const s = await vendorOf(slowOne());
    // Each answer takes longer than what 12 s leave of the 15.
    s.fault = (_req, real) => {
      s.clock.advance(3_500);
      return real();
    };
    expect(CONNECTED_SLICE_MS).toBe(15_000);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    const slices: string[][] = [];
    for (;;) {
      const from = s.requests.length;
      const answer = await kit.slice(runId);
      slices.push(asked(s, from));
      expect((await kit.place(runId)).place.idle).toBeLessThanOrEqual(1);
      if (!answer) break;
      s.clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
    }
    expect(await kit.runRow(runId)).toEqual({ state: 'done', code: null });
    // No room for a page beside the account, which is asked for once a minute.
    expect(slices.filter((paths) => paths.includes('/v1/me')).length).toBeGreaterThan(0);
    for (const paths of slices.slice(0, -1)) expect(paths).toHaveLength(1);
    slices.forEach((paths, i) => {
      if (paths[0] === '/v1/me')
        expect(slices[i + 1]?.[0]).toMatch(/^\/v1\/(people|orders|objects)/);
    });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });

  it('CW3: 20 slices in a row without a page: a pause as unavailable; a page ends the count', async () => {
    const s = await vendorOf();
    const never = { budgetMs: 3_999 };
    const kit = await connectedProject(s, { objects: ['people'] }, never);
    const runId = await kit.start();
    for (let i = 1; i <= 18; i += 1) {
      expect(await kit.slice(runId)).toEqual({ again: { afterSeconds: 0 } });
    }
    kit.use(ONE);
    // The question for the account is no page, the first page of the fields is one.
    await kit.slice(runId);
    expect(asked(s)).toEqual(['/v1/me']);
    expect((await kit.place(runId)).place.idle).toBe(19);
    s.clock.advance(1_000);
    await kit.slice(runId);
    expect(asked(s)).toEqual(['/v1/me', '/v1/objects/people/fields']);
    expect((await kit.place(runId)).place.idle).toBe(0);
    expect(await kit.runRow(runId)).toMatchObject({ state: 'running' });

    kit.use(never);
    const from = s.requests.length;
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toEqual({ state: 'paused', code: 'unavailable', slices: 20 });
    expect(s.requests).toHaveLength(from);
    expect((await kit.place(runId)).place).toMatchObject({ claimedAt: null, paused: true });
    // Whoever goes on begins the count again.
    kit.use({});
    expect(await kit.start()).toBe(runId);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });

  it('a refusal waits: nobody asks the vendor before its time, a long wait goes in parts', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] }, ONE);
    const runId = await kit.start();
    await kit.run(runId, { stopAt: atRows('people', 3) });
    s.clock.advance(1_000);
    s.fault = () => ({ status: 429, headers: { 'retry-after': '7200' }, body: '{}' });
    expect(await kit.slice(runId)).toEqual({ again: { afterSeconds: 3_000 } });
    s.fault = null;
    const from = s.requests.length;
    s.clock.advance(3_000_000);
    expect(await kit.slice(runId)).toEqual({ again: { afterSeconds: 3_000 } });
    s.clock.advance(3_000_000);
    const last = await kit.slice(runId);
    expect(last?.again.afterSeconds).toBeGreaterThan(1_190);
    expect(last?.again.afterSeconds).toBeLessThanOrEqual(1_200);
    expect(s.requests).toHaveLength(from);
    s.clock.advance(1_200_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(readsOf(s, 'people')).toBe(1);
  });

  it('the account cannot be asked for: waits like any question, and pauses after a day', async () => {
    const s = await vendorOf();
    s.fault = faults.status(503);
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    const waited: number[] = [];
    let answer = await kit.slice(runId);
    while (answer) {
      waited.push(answer.again.afterSeconds ?? 0);
      s.clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
      answer = await kit.slice(runId);
    }
    expect(waited[0]).toBeGreaterThanOrEqual(30);
    expect(waited[1]).toBeGreaterThanOrEqual(60);
    expect(waited.reduce((sum, seconds) => sum + seconds, 0)).toBeGreaterThanOrEqual(86_400);
    expect(await kit.runRow(runId)).toEqual({ state: 'paused', code: 'unavailable' });
    expect(new Set(asked(s))).toEqual(new Set(['/v1/me']));
    s.fault = null;
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
  });
});

/** The rows of `jobs_done` for an event, and whether the event is closed. */
const eventDone = async (id: string): Promise<boolean> => {
  const [row] = await sql<{ done: boolean }>(
    { tenantId },
    `select exists (select 1 from tenant.jobs_done
                     where tenant_id = $1::uuid and outbox_id = $2::uuid) as done`,
    [id],
  );
  return row?.done === true;
};
/** Runs `work` with a queue of its own, which hands out the jobs of the workspace. */
async function withQueue(
  work: (next: () => Promise<{ outcome: string; ref: string }>) => Promise<void>,
): Promise<void> {
  const scratch = await scratchQueue({ retryDelay: 0 });
  resetJobs();
  registerIntakeCollectJob();
  try {
    const { queue } = scratch;
    await withCollectors(() =>
      work(async () => {
        await dispatchOnce(queue, { tenantIds: [tenantId], workerIds: [] });
        const [job] = await queue.fetch('bulk');
        if (!job) throw new Error('no job is due');
        const { ref } = job.data as { ref: string };
        return { outcome: await runJob(job, { queue }), ref };
      }),
    );
  } finally {
    resetJobs();
    await scratch.drop();
  }
}

describe('two jobs of one run', () => {
  it('CW4: one saves, the other writes nothing: its event is done and the run is still running', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] }, ONE);
    const runId = await kit.start();
    // The first job is called by hand; the event of the start is the second one's.
    await kit.run(runId, { stopAt: atRows('people', 3) });
    s.clock.advance(1_000);
    await withQueue(async (next) => {
      let first: unknown;
      s.fault = during(
        ({ path }) => path === '/v1/people',
        async () => {
          first = await kit.slice(runId);
        },
      );
      const { outcome, ref } = await next();
      expect(first).toEqual({ again: { afterSeconds: 1 } });
      expect(outcome).toBe('done');
      expect(await eventDone(ref)).toBe(true);
    });
    expect(await kit.runRow(runId)).toEqual({ state: 'running', code: null });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE.slice(0, 6));
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    const { people } = (await kit.place(runId)).progress.objects;
    expect(people).toMatchObject({ rows: 9, restarts: 0, notices: {} });
    expect(readsOf(s, 'people')).toBe(1);
  });

  /** Another job of the run saved. */
  const moveRev = (runId: string) =>
    sql(
      { tenantId },
      `update tenant.intake_runs set cursor = jsonb_set(cursor, '{rev}', '900')
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );

  /** What the second job does once it has asked whether the place is still its own. */
  const beginsToo = (s: StartedSource, kit: ConnectedKit, runId: string) => async () => {
    const columns = (await kit.fieldPages('people')).flat();
    const table = { projectId: kit.projectId, runId, objectKey: 'people', name: 'people' };
    await beginObject(s.db, s.actor, { ...table, columns, empty: true });
  };

  it.each([
    // Three rows each: the number after the page would be the one from before it.
    ['at its second page, as large as the first', 2],
    ['at its last page', 3],
  ])('CW38: the second job begins the object while the first is %s', async (_name, page) => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const runId = await kit.start();
    let n = 0;
    s.fault = during(
      ({ path }) => {
        if (path === '/v1/people') n += 1;
        return n === page;
      },
      beginsToo(s, kit, runId),
    );
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await kit.staged('people')).toMatchObject({ state: 'ready', rows: 9 });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    expect((await kit.place(runId)).progress.objects.people).toMatchObject({
      rows: 9,
      restarts: 1,
      notices: {},
    });
    expect([readsOf(s, 'people'), readsOf(s, 'orders')]).toEqual([2, 1]);
  });

  it('CW38: the second job begins it between the last page and the end', async () => {
    const s = await vendorOf();
    const cut = new AbortController();
    let rows = 0;
    // The runner cuts the slice off while the last page is saved: that commit still lands.
    const onRows = async (_tx: unknown, { page }: { page: SourcePage }) => {
      rows += page.ids.length;
      if (rows === 9) cut.abort();
    };
    const kit = await connectedProject(s, { objects: ['people'] }, { onRows });
    const runId = await kit.start();
    await expect(kit.slice(runId, { signal: cut.signal })).rejects.toThrow('cut off');
    expect((await kit.place(runId)).place.now).toMatchObject({ part: 'end', staged: 9 });
    await beginsToo(s, kit, runId)();
    s.clock.advance(1_000);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await kit.staged('people')).toMatchObject({ state: 'ready', rows: 9 });
    expect(readsOf(s, 'people')).toBe(2);
  });

  it.each([
    ['whose place another job moved', 'moved'],
    ['that the runner cut off', 'cut'],
  ])('a job %s before it begins an object does not empty its table', async (_name, how) => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] });
    await kit.run(await kit.start());
    const runId = await kit.start();
    const cut = new AbortController();
    const own = getTenantDb(tenantId);
    let done = false;
    // The first thing read after the last fields were saved: the names for the table.
    const { read } = own;
    vi.spyOn(own, 'read').mockImplementation(async (fn) => {
      const { now } = (await kit.place(runId)).place;
      if (!done && now !== null && 'part' in now && now.part === 'begin') {
        done = true;
        if (how === 'cut') cut.abort();
        else await moveRev(runId);
      }
      return read.call(own, fn);
    });
    const slice = kit.slice(runId, { db: own, signal: cut.signal });
    if (how === 'cut') await expect(slice).rejects.toThrow();
    else expect(await slice).toBeUndefined();
    expect((await kit.place(runId)).place.now).toMatchObject({ part: 'begin' });
    expect(await kit.staged('people')).toMatchObject({ state: 'ready', rows: 9 });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });

  it('a table that is emptied again and again: read again a few times, then a pause; a person goes on', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] });
    const runId = await kit.start();
    const empty = beginsToo(s, kit, runId);
    s.fault = async ({ path, query }, real) => {
      if (path === '/v1/people' && query.cursor !== undefined) await empty();
      return real();
    };
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'cursor_expired' });
    expect(readsOf(s, 'people')).toBe(READ_MAX.restarts + 1);
    s.fault = null;
    expect(await kit.start()).toBe(runId);
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });

  it('a place that another job moved: nothing is written, not even a claim', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] }, ONE);
    const runId = await kit.start();
    await kit.run(runId, { stopAt: atRows('people', 3) });
    s.clock.advance(1_000);
    const before = await kit.place(runId);
    s.fault = during(
      ({ path }) => path === '/v1/people',
      () => moveRev(runId),
    );
    expect(await kit.slice(runId)).toBeUndefined();
    const after = await kit.place(runId);
    expect(after.progress).toEqual(before.progress);
    expect(after.place.rev).toBe(900);
    expect(await idsOf(kit, 'people')).toEqual(['p1', 'p2', 'p3']);
    expect(await kit.runRow(runId)).toEqual({ state: 'running', code: null });
  });
});

describe('one read at a time for a connection', () => {
  const two = async (options = ONE) => {
    const s = await vendorOf();
    const first = await connectedProject(s, { objects: ['people'] }, options);
    const second = await connectedProject(s, { objects: ['orders'] }, options);
    return { s, first, second, a: await first.start(), b: await second.start() };
  };

  it.each(['its end', 'a pause'])(
    'CW5: the second waits without a call; after %s of the first it reads',
    async (end) => {
      const { s, first, second, a, b } = await two();
      await first.run(a, { stopAt: atRows('people', 3) });
      const from = s.requests.length;
      expect(await second.slice(b)).toEqual({ again: { afterSeconds: 60 } });
      expect(await second.slice(b)).toEqual({ again: { afterSeconds: 120 } });
      expect(s.requests).toHaveLength(from);
      expect((await second.place(b)).place).toMatchObject({ claimedAt: null, waits: 2, idle: 0 });
      s.clock.advance(1_000);
      if (end === 'a pause') s.fault = faults.status(401);
      const ended = await first.run(a);
      expect(ended).toMatchObject(
        end === 'a pause' ? { state: 'paused', code: 'signed_out' } : { state: 'done' },
      );
      s.fault = null;
      expect(await second.run(b)).toMatchObject({ state: 'done' });
      expect((await second.place(b)).place.waits).toBe(0);
      expect(await idsOf(second, 'orders')).toEqual(ORDERS);
    },
  );

  it('CW5: it waits as long as the first one has to, at most a quarter of an hour', async () => {
    const { s, first, second, a, b } = await two();
    await first.run(a, { stopAt: atRows('people', 3) });
    s.clock.advance(1_000);
    first.use({});
    for (const [seconds, most] of [
      ['600', 600],
      ['7200', 900],
    ] as const) {
      s.fault = ({ path }, real) =>
        path === '/v1/me'
          ? real()
          : { status: 429, headers: { 'retry-after': seconds }, body: '{}' };
      await first.slice(a);
      const answer = await second.slice(b);
      expect(answer?.again.afterSeconds).toBeGreaterThan(most - 5);
      expect(answer?.again.afterSeconds).toBeLessThanOrEqual(most);
      s.clock.advance(Number(seconds) * 1_000);
    }
  });

  it('CW5: a wait of an hour makes at most 16 commits', async () => {
    const { s, first, second, a, b } = await two();
    await first.run(a, { stopAt: atRows('people', 3) });
    const started = s.clock.now().getTime();
    const waits: number[] = [];
    while (s.clock.now().getTime() - started < 3_600_000) {
      const seconds = (await second.slice(b))?.again.afterSeconds ?? 0;
      waits.push(seconds);
      s.clock.advance(seconds * 1_000);
    }
    expect(waits).toEqual([60, 120, 240, 480, 900, 900, 900]);
    const commits = (await actionsOf(b)).filter((name) => name !== 'intake.collect.start');
    expect(commits.length).toBeLessThanOrEqual(16);
  });

  it('CW5: a run that stood still with its claim wakes while the other reads: it gives it back, and both end', async () => {
    const { s, first, second, a, b } = await two();
    await first.run(a, { stopAt: atRows('people', 3) });
    await first.standStill(a, 3);
    // The claim of nobody at work holds nobody up.
    await second.run(b, { stopAt: atRows('orders', 3) });
    const from = s.requests.length;
    expect((await first.place(a)).place.claimedAt).not.toBeNull();
    expect(await first.slice(a)).toEqual({ again: { afterSeconds: 60 } });
    expect((await first.place(a)).place.claimedAt).toBeNull();
    expect(s.requests).toHaveLength(from);
    s.clock.advance(1_000);
    expect(await second.run(b)).toMatchObject({ state: 'done' });
    expect(await first.run(a)).toMatchObject({ state: 'done' });
    expect(await idsOf(first, 'people')).toEqual(ALL_PEOPLE);
    expect(readsOf(s, 'people')).toBe(1);
  });

  it('CW5: one that wakes in the middle of a wait gives its old claim back too', async () => {
    const { s, first, second, a, b } = await two();
    await first.run(a, { stopAt: atRows('people', 3) });
    s.clock.advance(1_000);
    s.fault = () => ({ status: 429, headers: { 'retry-after': '3600' }, body: '{}' });
    await first.slice(a);
    s.fault = null;
    await first.standStill(a, 3);
    await second.run(b, { stopAt: atRows('orders', 3) });
    expect((await first.slice(a))?.again.afterSeconds).toBeGreaterThan(2_900);
    expect((await first.place(a)).place.claimedAt).toBeNull();
    s.clock.advance(1_000);
    expect(await second.run(b)).toMatchObject({ state: 'done' });
    s.clock.advance(3_600_000);
    expect(await first.run(a)).toMatchObject({ state: 'done' });
  });

  it('CW5: of two living claims the earlier goes on, and the other gives its own back', async () => {
    const { s, first, second, a, b } = await two();
    await first.run(a, { stopAt: atRows('people', 3) });
    await first.standStill(a, 3);
    await second.run(b, { stopAt: atRows('orders', 3) });
    await first.standStill(a, 0);
    s.clock.advance(1_000);
    const { claimedAt } = (await first.place(a)).place;
    const from = s.requests.length;
    expect(await second.slice(b)).toEqual({ again: { afterSeconds: 60 } });
    expect(s.requests).toHaveLength(from);
    expect((await second.place(b)).place.claimedAt).toBeNull();
    await first.slice(a);
    expect(s.requests).toHaveLength(from + 1);
    expect((await first.place(a)).place.claimedAt).toBe(claimedAt);
    s.clock.advance(1_000);
    expect(await first.run(a)).toMatchObject({ state: 'done' });
    expect(await second.run(b)).toMatchObject({ state: 'done' });
  });

  it('CW5: two living claims of the same moment: the run with the lower id goes on', async () => {
    const { s, first, second, a, b } = await two();
    await first.run(a, { stopAt: atRows('people', 3) });
    await first.standStill(a, 3);
    await second.run(b, { stopAt: atRows('orders', 3) });
    await first.standStill(a, 0);
    await sql(
      { tenantId },
      `update tenant.intake_runs
          set cursor = jsonb_set(cursor, '{claimedAt}', to_jsonb($4::text))
        where tenant_id = $1::uuid and id in ($2::uuid, $3::uuid)`,
      [a, b, s.clock.now().toISOString()],
    );
    s.clock.advance(1_000);
    const [low, high] =
      a < b
        ? [() => first.slice(a), () => second.slice(b)]
        : [() => second.slice(b), () => first.slice(a)];
    const from = s.requests.length;
    await low();
    expect(s.requests).toHaveLength(from + 1);
    expect(await high()).toEqual({ again: { afterSeconds: 60 } });
    expect(s.requests).toHaveLength(from + 1);
  });

  it('CW5: two that claim at the same moment: one reads, the other waits', async () => {
    const { s, first, second, a, b } = await two({ budgetMs: 15_000 });
    // Both stand before the lock of the connection at once, so neither sees the claim of the other.
    const key = `intake.connection:${tenantId}:${s.connectionId}`;
    const answers = await withConn('migrator', 'tenant', async (c) => {
      await c.query('select pg_advisory_lock(hashtextextended($1, 0))', [key]);
      const both = Promise.all([first.slice(a), second.slice(b)]);
      try {
        await vi.waitFor(
          async () => {
            const [row] = await c.query<{ n: number }>(
              `select count(*)::int as n from pg_locks
                where locktype = 'advisory' and not granted
                  and (classid::bigint << 32 | objid::bigint) = hashtextextended($1, 0)`,
              [key],
            );
            expect(row?.n).toBe(2);
          },
          { timeout: 10_000, interval: 50 },
        );
      } finally {
        await c.query('select pg_advisory_unlock(hashtextextended($1, 0))', [key]);
        await both.catch(() => {});
      }
      return both;
    });
    expect(answers.filter((answer) => answer === undefined)).toHaveLength(1);
    expect(answers.filter((answer) => answer?.again.afterSeconds === 60)).toHaveLength(1);
    expect(asked(s).filter((path) => path === '/v1/me')).toHaveLength(1);
  });
});

describe('for whom and from whom', () => {
  /** Two of the pages of people are read; what happens next is the test's. */
  async function underWay(s: StartedSource, objects = ['orders', 'people']) {
    const kit = await connectedProject(s, { objects }, ONE);
    const runId = await kit.start();
    await kit.run(runId, { stopAt: atRows('people', 6) });
    s.clock.advance(1_000);
    return { kit, runId, from: s.requests.length };
  }

  it('CW6: the owner lost the right between two slices: no_access, without a call', async () => {
    const s = await vendorOf();
    const { kit, runId, from } = await underWay(s);
    await setRight(s, false);
    try {
      expect(await kit.run(runId)).toMatchObject({ state: 'failed', code: 'no_access' });
    } finally {
      await setRight(s, true);
    }
    expect(s.requests).toHaveLength(from);
    expect((await kit.place(runId)).place.claimedAt).toBeNull();
    expect(await kit.staged('people')).toMatchObject({ rows: 6 });
  });

  it('CW6: the owner is no member any more: no_access, without a call', async () => {
    const s = await vendorOf();
    const { kit, runId, from } = await underWay(s);
    const { userId } = s.actor;
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `with gone as (delete from auth.member
                        where organization_id = $1::uuid and user_id = $2::uuid returning *)
         select to_jsonb(gone) as member from gone`,
        [tenantId, userId],
      ),
    );
    try {
      expect(rows).toHaveLength(1);
      expect(await kit.run(runId)).toMatchObject({ state: 'failed', code: 'no_access' });
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          'insert into auth.member select * from jsonb_populate_record(null::auth.member, $1)',
          [JSON.stringify(rows[0]?.member)],
        ),
      );
    }
    expect(s.requests).toHaveLength(from);
  });

  it.each([
    ['a key is switched off', (s: StartedSource) => setKey(s, 'connectors.http', false)],
    ['the connection is disabled', (s: StartedSource) => edit(s, { status: 'disabled' })],
    [
      'the connection is removed',
      (s: StartedSource) => removeConnection(s.db, s.actor, s.connectionId),
    ],
  ])('CW7: %s between two slices: connection_off, without a call', async (_name, change) => {
    const s = await vendorOf();
    const { kit, runId, from } = await underWay(s);
    await change(s);
    try {
      expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    } finally {
      await setKey(s, 'connectors.http', true);
    }
    expect(s.requests).toHaveLength(from);
    expect(await kit.staged('people')).toMatchObject({ rows: 6 });
  });

  it('CW7: disabled while a page is on its way: nothing of the page is kept', async () => {
    const s = await vendorOf();
    const { kit, runId } = await underWay(s);
    s.fault = during(
      ({ path }) => path === '/v1/people',
      () => edit(s, { status: 'disabled' }),
    );
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    expect(await kit.staged('people')).toMatchObject({ rows: 6 });
  });

  it.each([
    ['CW7: switched off', `status = 'disabled'`],
    ['CW8: led to another host', `host = 'elsewhere.example.test'`],
  ])(
    '%s with the same version while a page is on its way: nothing of the page is kept',
    async (_name, set) => {
      const s = await vendorOf();
      const { kit, runId } = await underWay(s);
      s.fault = during(
        ({ path }) => path === '/v1/people',
        () =>
          sql(
            { tenantId },
            `update tenant.integration_connections set ${set}
            where tenant_id = $1::uuid and id = $2::uuid`,
            [s.connectionId],
          ),
      );
      expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
      expect(await kit.staged('people')).toMatchObject({ rows: 6 });
    },
  );

  it('CW8: another account between two slices: connection_off and no row of it; back to the first it goes on', async () => {
    const s = await signedIn();
    const { kit, runId, from } = await underWay(s);
    await signInAgain(s);
    s.fault = accountIs(4712);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    expect(asked(s, from)).toEqual(['/v1/me']);
    // Going on without another sign-in changes nothing.
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    expect(new Set(asked(s, from))).toEqual(new Set(['/v1/me']));
    expect(await kit.staged('people')).toMatchObject({ state: 'staging', rows: 6 });

    await signInAgain(s);
    s.fault = null;
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    expect([readsOf(s, 'orders'), readsOf(s, 'people')]).toEqual([1, 1]);
  });

  it('CW8: another host between two slices: connection_off, without a call; back again it goes on', async () => {
    const s = await vendorOf();
    const { kit, runId, from } = await underWay(s);
    const host = (await readConnection(s.db, s.connectionId))?.host as string;
    await setHost(s, 'elsewhere.example.test');
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    expect(s.requests).toHaveLength(from);
    await setHost(s, host);
    await kit.start();
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(readsOf(s, 'people')).toBe(1);
  });

  it('CW8: an account where the choice was made with none, or with another: nothing is read', async () => {
    const s = await vendorOf();
    for (const account of [
      { id: null, label: null },
      { id: '9', label: 'Harbour Tools' },
    ]) {
      const kit = await connectedProject(s, { objects: ['people'] });
      await sql(
        { tenantId },
        `update tenant.intake_projects
            set source_config = jsonb_set(source_config, '{account}', $3::jsonb)
          where tenant_id = $1::uuid and id = $2::uuid`,
        [kit.projectId, JSON.stringify(account)],
      );
      const from = s.requests.length;
      expect(await kit.run(await kit.start())).toMatchObject({
        state: 'paused',
        code: 'connection_off',
      });
      expect(asked(s, from)).toEqual(['/v1/me']);
      expect(await kit.staged('people')).toBeNull();
    }
  });

  it('CW8: the run keeps its account itself, whatever the project says of it', async () => {
    const s = await signedIn();
    const { kit, runId, from } = await underWay(s);
    await sql(
      { tenantId },
      `update tenant.intake_projects
          set source_config = jsonb_set(source_config, '{account}', 'null')
        where tenant_id = $1::uuid and id = $2::uuid`,
      [kit.projectId],
    );
    await signInAgain(s);
    s.fault = accountIs(4712);
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    expect(asked(s, from)).toEqual(['/v1/me']);
  });

  it('CW9: another pin, the same account: the object under way starts again, the earlier one stays', async () => {
    const s = await vendorOf();
    const { kit, runId, from } = await underWay(s);
    await edit(s, { name: 'Another name' });
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(asked(s, from).slice(0, 2)).toEqual(['/v1/me', '/v1/objects/people/fields']);
    expect([readsOf(s, 'orders'), readsOf(s, 'people')]).toEqual([1, 2]);
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    expect((await kit.place(runId)).progress.objects.people).toMatchObject({
      rows: 9,
      restarts: 0,
      notices: {},
    });
  });

  it('the account is asked for once a minute, not with every slice', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] }, ONE);
    const runId = await kit.start();
    await kit.run(runId, { stopAt: atRows('people', 3) });
    const askedFor = () => asked(s).filter((path) => path === '/v1/me').length;
    expect(askedFor()).toBe(1);
    s.clock.advance(61_000);
    await kit.run(runId, { stopAt: atRows('people', 6) });
    expect(askedFor()).toBe(2);
  });

  it('CW39: a sign-in to another account while a page is on its way: the page is dropped, the run pauses', async () => {
    const s = await signedIn();
    const { kit, runId, from } = await underWay(s);
    kit.use({});
    s.fault = during(
      ({ path }) => path === '/v1/people',
      async () => {
        await signInAgain(s);
        s.fault = accountIs(4712);
      },
    );
    expect(await kit.run(runId)).toMatchObject({ state: 'paused', code: 'connection_off' });
    expect(asked(s, from)).toEqual(['/v1/people', '/v1/me']);
    expect(await kit.staged('people')).toMatchObject({ state: 'staging', rows: 6 });
    expect(await kit.staged('orders')).toMatchObject({ state: 'ready', rows: 4 });
  });

  it('CW39: a sign-in to the same account while a page is on its way: the read goes on from its place', async () => {
    const s = await signedIn();
    const { kit, runId, from } = await underWay(s);
    kit.use({});
    s.fault = during(
      ({ path }) => path === '/v1/people',
      () => signInAgain(s),
    );
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(asked(s, from)).toEqual(['/v1/people', '/v1/me', '/v1/people']);
    const [dropped, , again] = s.requests.slice(from);
    expect(again?.query).toEqual(dropped?.query);
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
    expect((await kit.place(runId)).progress.objects.people?.restarts).toBe(0);
  });

  it('CW39: a sign-in while the fields are on their way: they are dropped and asked for again', async () => {
    const s = await signedIn();
    const isFields = ({ path }: RecordedRequest) => path === '/v1/objects/people/fields';
    s.fault = during(isFields, () => signInAgain(s));
    const kit = await connectedProject(s, { objects: ['people'] });
    expect(await kit.run(await kit.start())).toMatchObject({ state: 'done' });
    const fields = '/v1/objects/people/fields';
    expect(asked(s).slice(0, 4)).toEqual(['/v1/me', fields, '/v1/me', fields]);
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE);
  });

  it('CW39: a sign-in between the last page and the end, no account id: the object does not end, it is read again', async () => {
    const s = await signedIn();
    s.fault = accountIs(null);
    const kit = await connectedProject(s, { objects: ['people'] });
    before('run.object', async () => {
      await signInAgain(s);
      s.world.deleteRow('people', 'p2');
    });
    expect(await kit.run(await kit.start())).toMatchObject({ state: 'done' });
    expect(readsOf(s, 'people')).toBe(2);
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE.filter((id) => id !== 'p2'));
  });

  it('CW39: a sign-in where the vendor gives no account id: all is read again, no row from before stays', async () => {
    const s = await signedIn();
    s.fault = accountIs(null);
    const { kit, runId } = await underWay(s);
    kit.use({});
    expect(await kit.staged('orders')).toMatchObject({ state: 'ready', rows: 4 });
    // The next person sees other rows under the same ids, and not all of them.
    s.fault = accountIs(
      null,
      during(
        ({ path }) => path === '/v1/people',
        async () => {
          await signInAgain(s);
          s.world.change();
          s.world.deleteRow('people', 'p2');
        },
      ),
    );
    expect(await kit.run(runId)).toMatchObject({ state: 'done' });
    expect(await idsOf(kit, 'orders')).toEqual(['o2', 'o3', 'o4', 'o5']);
    expect((await kit.staged('orders'))?.byId.o2?.title).toBe('Large sail');
    expect(await idsOf(kit, 'people')).toEqual(ALL_PEOPLE.filter((id) => id !== 'p2'));
    expect([readsOf(s, 'orders'), readsOf(s, 'people')]).toEqual([2, 2]);
    for (const object of ['orders', 'people']) {
      expect(await kit.staged(object)).toMatchObject({ state: 'ready' });
    }
    const { progress, place } = await kit.place(runId);
    expect(progress.objects.orders).toMatchObject({ state: 'done', rows: 4, restarts: 0 });
    expect(place.binding?.account).toBeNull();
  });

  it('CW39: without an account id nothing of the earlier sign-in is ready before it is read again', async () => {
    const s = await signedIn();
    s.fault = accountIs(null);
    const { kit, runId } = await underWay(s);
    await signInAgain(s);
    // One slice for the account alone.
    await kit.slice(runId);
    for (const object of ['orders', 'people']) {
      expect(await kit.staged(object)).toMatchObject({ state: 'stale' });
      expect(await kit.fieldPages(object)).toEqual([]);
    }
    const { progress, place } = await kit.place(runId);
    expect(place.now).toBeNull();
    expect(progress.objects.orders).toEqual({
      state: 'waiting',
      rows: 0,
      gone: 0,
      restarts: 0,
      notices: {},
    });
    s.clock.advance(1_000);
    await kit.run(runId);
    // A run of its own begins with every table out of date too, chosen or not.
    const again = await kit.start();
    await kit.run(again, { stopAt: ({ place }) => place.binding !== null });
    for (const object of ['orders', 'people']) {
      expect(await kit.staged(object)).toMatchObject({ state: 'stale' });
    }
  });
});

describe('a read that was done may take its word back', () => {
  /** A collector that is done at once, and lets the run end when `mayEnd` says so. */
  const askedFor = (mayEnd: (slice: CollectSlice) => boolean | Promise<boolean>) => {
    const slices: CollectSlice[] = [];
    const collector = async (slice: CollectSlice): Promise<CollectAnswer> => {
      slices.push(slice);
      return {
        state: 'done',
        confirm: async (tx) => {
          await tx.query(
            `update tenant.intake_projects set name = 'Written by confirm'
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, slice.project.id],
          );
          return mayEnd(slice);
        },
      };
    };
    return { slices, collector };
  };
  const nameOf = async (projectId: string) =>
    (
      await sql<{ name: string }>(
        { tenantId },
        'select name from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid',
        [projectId],
      )
    )[0]?.name;

  it('confirm: false writes nothing, leaves the event open and asks at once; then true ends the run', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] });
    let may = false;
    const { slices, collector } = askedFor(() => may);
    kit.use(collector);
    const runId = await kit.start();
    await withQueue(async (next) => {
      const first = await next();
      expect(first.outcome).toBe('again');
      expect(await eventDone(first.ref)).toBe(false);
      expect(await kit.runRow(runId)).toEqual({ state: 'running', code: null });
      expect(await nameOf(kit.projectId)).toBe('Connected');
      expect(await actionsOf(runId)).toEqual(['intake.collect.start', 'intake.run.take_up']);
      may = true;
      // It is due now, not in a while.
      const second = await next();
      expect(second).toEqual({ outcome: 'done', ref: first.ref });
      expect(await eventDone(first.ref)).toBe(true);
    });
    expect(slices).toHaveLength(2);
    expect(slices[0]?.owner.access.grants['config.edit.workflows']).toBe(true);
    expect(await kit.runRow(runId)).toEqual({ state: 'done', code: null });
    expect(await nameOf(kit.projectId)).toBe('Written by confirm');
  });

  it('confirm: it is asked with the project locked, and only for the end of a run', async () => {
    const s = await vendorOf();
    const kit = await connectedProject(s, { objects: ['people'] });
    const locked: boolean[] = [];
    const { collector } = askedFor(async () => {
      locked.push(
        await sql(
          { tenantId },
          `select 1 from tenant.intake_projects
            where tenant_id = $1::uuid and id = $2::uuid for key share nowait`,
          [kit.projectId],
        ).then(
          () => false,
          () => true,
        ),
      );
      return true;
    });
    kit.use(collector);
    const runId = await kit.start();
    const commits: string[] = [];
    await kit.slice(runId, {
      commit: (change) => {
        commits.push(change.action);
        return commitChange(s.db, change);
      },
    });
    expect(locked).toEqual([true]);
    expect(commits).toEqual(['intake.run.end']);
  });
});
