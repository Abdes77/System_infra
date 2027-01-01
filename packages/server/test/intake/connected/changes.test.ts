// What changed since the last read, and who is gone (TIMPVWS04a; autobuild/SPEC.md Q40.340, the cases
// CW25 to CW30 and CW41). No job runs a read of changes yet: kit.ts calls the exported collector with
// a run of the kind `changes`. The vendors are those of ../sources/fakes; `told` is the made-up one of
// sample.ts, which also says what a test wants it to say. Every slice is followed by the same look at
// what it left behind (`read`).
import type { JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConnection, storeTokens, updateConnection } from '../../../src/connectors/index.ts';
import { readFrom } from '../../../src/intake/connected/from.ts';
import { noteGone, notGone } from '../../../src/intake/connected/gone.ts';
import type { ConnectedCollectorOptions } from '../../../src/intake/connected/index.ts';
import { READ_MAX, type ReadStateOfRun } from '../../../src/intake/connected/state.ts';
import {
  defineIntakeSource,
  getIntakeSource,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { markStagingStale, runAtWork } from '../../../src/intake/store.ts';
import { runIntakeCollect } from '../../../src/jobs/intake-collect.ts';
import { googleContactsFake } from '../sources/fakes/google-contacts.ts';
import { jobberFake } from '../sources/fakes/jobber.ts';
import {
  DEFAULT_ID,
  KUNDER_ID,
  type MicrosoftWorld,
  microsoftFake,
} from '../sources/fakes/microsoft.ts';
import { pipedriveFake } from '../sources/fakes/pipedrive.ts';
import { sampleWith } from '../sources/fakes/sample.ts';
import {
  type Fault,
  faults,
  prepareKit,
  type SourceFake,
  type StartedSource,
  startSource,
} from '../sources/kit.ts';
import { inChange, logOf, sql } from '../support.ts';
import { type ConnectedKit, connectedProject } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

// ---------- the vendors ----------

/** What the made-up source says beside what its vendor answers, until the end of a test. */
const nothing = {
  /** How it tells the changes of an object, in the place of the sample's own word. */
  kinds: {} as Record<string, SourceObject['changes']>,
  /** Notices of the last page of an object. */
  atEnd: (_object: string, _isOfChanges: boolean): SourceNotice[] => [],
  /** The mark of the last page. */
  mark: null as string | null,
  /** How long it asks to be left alone after the last page. */
  waitMs: 0,
};
let says = { ...nothing };
const told = sampleWith({
  connector: () => ({}),
  source: ({ objects, read }) => ({
    key: 'sample_changes',
    async objects(ctx, q) {
      const page = await objects(ctx, q);
      if (!page.ok) return page;
      const items = page.value.items.map((one) => ({
        ...one,
        changes: says.kinds[one.key] ?? one.changes,
      }));
      return { ok: true, value: { ...page.value, items } };
    },
    async read(ctx, q) {
      const page = await read(ctx, q);
      if (!page.ok || page.value.cursor !== null) return page;
      const notices = [...(page.value.notices ?? []), ...says.atEnd(q.object, q.since !== null)];
      const { mark, waitMs } = says;
      const more = { notices, waitMs, ...(mark !== null && { mark }) };
      return { ok: true, value: { ...page.value, ...more } };
    },
  }),
});
defineIntakeSource(told.source);

let tenantId: string;
let open: StartedSource[] = [];
beforeAll(async () => {
  tenantId = (await prepareKit()).tenant.tenantId;
}, 60_000);
beforeEach(() => {
  // The runner's log of a page that was not saved.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  says = { ...nothing };
  for (const vendor of open.splice(0)) await vendor.close();
  vi.restoreAllMocks();
});
afterAll(async () => {
  open = [];
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});
vi.setConfig({ testTimeout: 60_000 });

/** A vendor whose clock stands at `time`. */
async function vendorAt(
  time: string,
  { source, fake }: { source: StartedSource['source']; fake: SourceFake } = told,
  entry = 0,
): Promise<StartedSource> {
  const s = await startSource(source, fake, { entry: fake.entries[entry] });
  open.push(s);
  clockTo(s, time);
  // The account is asked first, and a request takes 200 ms: the first object begins at `time`.
  s.clock.advance(-200);
  return s;
}
const clockTo = (s: StartedSource, time: string): void =>
  s.clock.advance(Date.parse(time) - s.clock.now().getTime());
function known(key: string, fake: SourceFake) {
  const source = getIntakeSource(key);
  if (!source) throw new Error(`no source ${key}`);
  return { source, fake };
}

const json = (body: JsonObject): TestReply => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
/** A page as the made-up vendor gives it: rows, and the ids it calls deleted. */
interface Said {
  rows?: JsonObject[];
  gone?: string[];
}
const at = (day: number, hour = 8): string =>
  `2026-03-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;
const row = (id: string, name = `Name of ${id}`, updated_at: string | null = at(20)) => ({
  id,
  name,
  updated_at,
});
/** Gives these pages for an object that is read by cursor; every other question is the vendor's. */
const pagesOf =
  (object: string, pages: readonly Said[], more?: Fault): Fault =>
  async (req, real) => {
    const answer = async (): Promise<TestReply> => {
      if (req.path !== `/v1/${object}`) return real();
      const n = Number(req.query.cursor?.slice(1) ?? 0);
      const { rows = [], gone = [] } = pages[n] ?? {};
      const isLast = n + 1 >= pages.length;
      const next = isLast ? null : `https://api.sample.example.test/v1?cursor=n${n + 1}`;
      return json({ items: rows, gone, next, ...(isLast && { mark: 'm-told' }) });
    };
    return more ? more(req, answer) : answer();
  };
const firstPages = (s: StartedSource, object: string, from = 0): RecordedRequest[] =>
  s.requests
    .slice(from)
    .filter(
      ({ path, query }) =>
        path === `/v1/${object}` && query.cursor === undefined && (query.start ?? '0') === '0',
    );
const asked = (s: StartedSource, path: string, from = 0): number =>
  s.requests.slice(from).filter((r) => r.path === path).length;

// ---------- the reads ----------

/** Time for one question: the worst case of the sample is 4 s, and a request takes 200 ms. */
const ONE = { budgetMs: 4_100 };
const WHOLE = '2026-03-05T08:04:00.000Z';
/** Five minutes before it. */
const SINCE = '2026-03-05T07:59:00.000Z';

/** What a slice may never leave behind: counts, rows, bytes and ids that do not fit each other. */
async function check(kit: ConnectedKit, runId: string): Promise<ReadStateOfRun> {
  const saved = await kit.place(runId);
  for (const [object, one] of Object.entries(saved.progress.objects)) {
    const kept = await kit.keptAsGone(runId, object);
    expect(kept.length, 'the count of the ids that are gone').toBe(one.gone);
    expect(new Set(kept).size, 'each id once').toBe(kept.length);
    const [table] = await sql<Record<'rows' | 'bytes' | 'realRows' | 'realBytes', number>>(
      { tenantId },
      `select o.rows, o.bytes::float8 as bytes, count(r.row_no)::int as "realRows",
              coalesce(sum(octet_length(r.cells::text)), 0)::float8 as "realBytes"
         from tenant.intake_objects o
         left join tenant.intake_rows r on r.tenant_id = o.tenant_id
           and r.project_id = o.project_id and r.object_no = o.object_no
        where o.tenant_id = $1::uuid and o.project_id = $2::uuid and o.object_key = $3
          and o.state <> 'stale'
        group by o.tenant_id, o.project_id, o.object_no`,
      [kit.projectId, object],
    );
    if (table === undefined) continue;
    expect([table.rows, table.bytes]).toEqual([table.realRows, table.realBytes]);
    const { now } = saved.place;
    const ids = Object.keys((await kit.staged(object))?.byId ?? {});
    const isRead = now !== null && 'object' in now && now.object === object && now.part === 'rows';
    if (isRead) expect(now.staged).toBe(table.rows);
    if (one.state === 'done') expect(one.rows).toBe(table.rows);
    if (one.state === 'done' || isRead) {
      expect(
        kept.filter((id) => ids.includes(id)),
        'nobody is both',
      ).toEqual([]);
    }
  }
  return saved;
}
/** Slice after slice to the end of the run or to `until`, each followed by `check`. */
async function read(
  s: StartedSource,
  kit: ConnectedKit,
  runId: string,
  until: (saved: ReadStateOfRun) => boolean = () => false,
): Promise<ReadStateOfRun> {
  for (let n = 0; n < 200; n += 1) {
    const answer = await kit.slice(runId);
    const saved = await check(kit, runId);
    if (!answer || until(saved)) return saved;
    s.clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
  }
  throw new Error('200 slices did not end the read');
}
async function readAll(s: StartedSource, kit: ConnectedKit, runId: string) {
  const saved = await read(s, kit, runId);
  expect(await kit.runRow(runId)).toEqual({ state: 'done', code: null });
  return { runId, ...saved.progress, place: saved.place };
}
const whole = async (s: StartedSource, kit: ConnectedKit) => readAll(s, kit, await kit.start());
const changes = async (s: StartedSource, kit: ConnectedKit) =>
  readAll(s, kit, await kit.startChanges());
const idsOf = async (kit: ConnectedKit, object: string): Promise<string[]> =>
  Object.keys((await kit.staged(object))?.byId ?? {}).sort();
const hasGone =
  (object: string) =>
  ({ progress }: ReadStateOfRun): boolean =>
    (progress.objects[object]?.gone ?? 0) > 0;
/** Changes what a run kept for the next one. */
const setSince = (runId: string, object: string, member: string, value: string | null) =>
  sql(
    { tenantId },
    `update tenant.intake_runs
        set progress = jsonb_set(progress, array['objects', $3, 'since', $4], $5::jsonb)
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId, object, member, JSON.stringify(value)],
  );
const peopleOf = (s: StartedSource, options?: ConnectedCollectorOptions) =>
  connectedProject(s, { objects: ['people'] }, options);

describe('a read of changes', () => {
  it('kind changes: the exported collector reads a run of that kind and saves as for collect', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const actions = async (runId: string) =>
      (await logOf({ tenantId }, runId)).filter((l) => l.log === 'audit').map((l) => l.name);
    const first = await whole(s, kit);
    clockTo(s, '2026-03-22T08:00:00.000Z');
    const second = await changes(s, kit);
    const [run] = await sql(
      { tenantId },
      'select kind, state from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
      [second.runId],
    );
    expect(run).toEqual({ kind: 'changes', state: 'done' });
    expect(second.place).toMatchObject({
      now: null,
      claimedAt: null,
      binding: { account: '4711' },
    });
    for (const object of ['people', 'orders']) {
      expect(await kit.staged(object)).toMatchObject({ state: 'ready' });
      expect(second.objects[object]).toMatchObject({ state: 'done', restarts: 0, notices: {} });
    }
    // The same kinds of commits, but for the start, which is the kit's own here.
    const names = async (runId: string) => [...new Set(await actions(runId))].sort();
    expect(['intake.collect.start', ...(await names(second.runId))]).toEqual(
      await names(first.runId),
    );
  });

  it('kind changes: nothing starts one yet, and the job of a whole read leaves one alone', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    const runId = await kit.startChanges();
    expect(await runAtWork(s.db, runId, 'collect')).toBeNull();
    const event = { id: runId, topic: 'job.intake.collect', payload: { runId } };
    await runIntakeCollect({ db: s.db, event } as unknown as Parameters<
      typeof runIntakeCollect
    >[0]);
    expect(await kit.runRow(runId)).toEqual({ state: 'queued', code: null });
    expect(s.requests).toEqual([]);
  });

  it('CW25: since: only what changed is asked for and staged, from five minutes before the last read', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    const first = await whole(s, kit);
    expect(first.objects.people?.since).toEqual({ at: SINCE, mark: null, account: '4711' });
    expect(firstPages(s, 'people')[0]?.query.updated_since).toBeUndefined();

    const from = s.requests.length;
    clockTo(s, '2026-03-10T08:00:00.000Z');
    kit.use(ONE);
    const second = await changes(s, kit);
    const pages = s.requests.slice(from).filter(({ path }) => path === '/v1/people');
    expect(pages[0]?.query.updated_since).toBe(SINCE);
    // The same for the whole read, which took several slices.
    expect(new Set(pages.map(({ query }) => query.updated_since))).toEqual(new Set([SINCE]));
    expect(pages.length).toBeGreaterThan(1);
    expect(await idsOf(kit, 'people')).toEqual(['p5', 'p6', 'p7', 'p8', 'p9']);
    expect(await kit.gone(second.runId, 'people')).toEqual(['p0']);
    expect(second.objects.people).toMatchObject({ state: 'done', rows: 5, gone: 1, restarts: 0 });
    // Nobody had to ask how it tells its changes.
    expect(asked(s, '/v1/objects')).toBe(0);
  });

  it('CW25: since: a row the vendor gives all the same is staged, however old it says it is', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s, ONE);
    await whole(s, kit);
    clockTo(s, '2026-03-10T08:00:00.000Z');
    s.fault = pagesOf('people', [
      { rows: [row('p1', 'Ada', at(1)), row('p2')] },
      { rows: [row('p3', 'Cleo', at(2))] },
    ]);
    await changes(s, kit);
    expect(await idsOf(kit, 'people')).toEqual(['p1', 'p2', 'p3']);
    // Asked once for the object, not once a slice.
    expect(asked(s, '/v1/objects')).toBe(1);
  });

  it('CW25: since: twice in a row: the second goes from the start of the first, of that object', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['visits', 'people'] }, ONE);
    await whole(s, kit);
    clockTo(s, '2026-03-06T10:00:00.000Z');
    let begun = '';
    const own: Fault = (req, real) => {
      if (req.path === '/v1/objects/people/fields' && req.query.cursor === undefined) {
        begun = s.clock.now().toISOString();
        // The object before it took its time.
      } else if (req.path === '/v1/objects/visits/fields' && !req.query.cursor) {
        s.clock.advance(3_600_000);
      }
      return real();
    };
    s.fault = own;
    const second = await changes(s, kit);
    const kept = second.objects.people?.since?.at as string;
    expect(Date.parse(begun)).toBeGreaterThan(Date.parse('2026-03-06T11:00:00.000Z'));
    // At the start of the object or a moment before, never after it.
    const early = Date.parse(begun) - 300_000 - Date.parse(kept);
    expect(early).toBeGreaterThanOrEqual(0);
    expect(early).toBeLessThan(5_000);

    s.fault = null;
    clockTo(s, '2026-03-08T07:00:00.000Z');
    const from = s.requests.length;
    await changes(s, kit);
    expect(firstPages(s, 'people', from)[0]?.query.updated_since).toBe(kept);
    expect(await idsOf(kit, 'people')).toEqual(['p7', 'p8', 'p9']);
  });

  it('CW25: since: a read of changes that may have missed some (order_unsure): the next one is whole', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    await whole(s, kit);
    clockTo(s, '2026-03-10T08:00:00.000Z');
    says.atEnd = (_, isOfChanges) => (isOfChanges ? [{ code: 'order_unsure', count: 2 }] : []);
    const second = await changes(s, kit);
    expect(second.objects.people).toMatchObject({
      state: 'done',
      restarts: 0,
      notices: { order_unsure: 2 },
    });
    expect(second.objects.people?.since).toBeUndefined();
    const from = s.requests.length;
    const third = await changes(s, kit);
    expect(firstPages(s, 'people', from).map(({ query }) => query.updated_since)).toEqual([
      undefined,
    ]);
    // A whole read asks for no order, so the one after it is of changes again.
    expect(third.objects.people).toMatchObject({ rows: 9, since: { account: '4711' } });
  });

  it.each([
    ['pipedrive', pipedriveFake, 'persons'],
    ['pipedrive', pipedriveFake, 'organizations'],
    ['jobber', jobberFake, 'jobs'],
  ] as const)('CW25: since: of %s', async (key, fake, object) => {
    const one = fake.objects.find((o) => o.key === object);
    if (!one?.since) throw new Error('the fake tells nothing by time');
    const s = await vendorAt(one.since.at, known(key, fake));
    s.clock.advance(300_000);
    const kit = await connectedProject(s, { objects: [object] });
    const first = await whole(s, kit);
    expect(first.objects[object]?.since?.at).toBe(one.since.at);
    expect(await kit.gone(first.runId, object)).toEqual(one.deleted ?? []);
    expect(await idsOf(kit, object)).toEqual(one.rows.map(({ id }) => id).sort());
    s.clock.advance(3_600_000);
    const second = await changes(s, kit);
    expect(await idsOf(kit, object)).toEqual([...one.since.ids].sort());
    expect(await kit.gone(second.runId, object)).toEqual(one.since.deleted ?? []);
  });

  it('CW26: mark: what came after the mark, and who is gone since', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['orders'] });
    const first = await whole(s, kit);
    expect(first.objects.orders?.since).toMatchObject({ mark: 'm0-0', account: '4711' });
    s.world.change('orders');
    const from = s.requests.length;
    const second = await changes(s, kit);
    expect(firstPages(s, 'orders', from)[0]?.query.mark).toBe('m0-0');
    expect(await idsOf(kit, 'orders')).toEqual(['o2', 'o5']);
    expect(await kit.gone(second.runId, 'orders')).toEqual(['o1']);
    expect(second.objects.orders?.since?.mark).toBe('m0-1');
    // Its rows are older than the last read, and a mark says enough.
    expect(asked(s, '/v1/objects')).toBe(0);
  });

  it.each([
    ['google_contacts', googleContactsFake],
    ['microsoft_contacts', microsoftFake],
  ] as const)('CW26: mark: of %s', async (key, fake) => {
    const one = fake.objects.find((o) => o.key === 'contacts');
    if (!one?.mark) throw new Error('the fake tells nothing by mark');
    const s = await vendorAt('2026-03-05T08:00:00.000Z', known(key, fake));
    const kit = await connectedProject(s, { objects: ['contacts'] });
    await whole(s, kit);
    expect(await idsOf(kit, 'contacts')).toEqual(one.rows.map(({ id }) => id).sort());
    s.world.change('contacts');
    const second = await changes(s, kit);
    expect(await idsOf(kit, 'contacts')).toEqual(one.mark.rows.map(({ id }) => id).sort());
    expect(await kit.gone(second.runId, 'contacts')).toEqual([...one.mark.deleted].sort());
    // Nothing happened since: nothing comes.
    const third = await changes(s, kit);
    expect(await idsOf(kit, 'contacts')).toEqual([]);
    expect(await kit.gone(third.runId, 'contacts')).toEqual([]);
  });

  it('CW26: an expired mark: one whole read in its place, and the next one is of changes again', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['orders'] }, ONE);
    await whole(s, kit);
    s.world.change('orders');
    s.world.expireMarks();
    clockTo(s, '2026-03-22T08:00:00.000Z');
    const from = s.requests.length;
    const second = await changes(s, kit);
    expect(firstPages(s, 'orders', from).map(({ query }) => query.mark)).toEqual([
      'm0-0',
      undefined,
    ]);
    expect(await idsOf(kit, 'orders')).toEqual(['o2', 'o3', 'o4', 'o5']);
    expect(second.objects.orders).toMatchObject({ state: 'done', restarts: 1, gone: 0 });
    const since = second.objects.orders?.since;
    expect(since?.mark).toBe('m1-1');
    // Of the read that was whole, not of the try before it.
    expect(Date.parse(since?.at as string)).toBeGreaterThan(Date.parse('2026-03-22T07:55:00.000Z'));
    const third = await changes(s, kit);
    expect(third.objects.orders).toMatchObject({ restarts: 0, rows: 0 });
  });

  it('CW26: an expired mark, and a pause before the whole read: it stays whole', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['orders'] }, ONE);
    await whole(s, kit);
    s.world.expireMarks();
    const from = s.requests.length;
    const runId = await kit.startChanges();
    await read(s, kit, runId, ({ progress }) => progress.objects.orders?.restarts === 1);
    s.fault = (req, real) =>
      req.path === '/v1/objects/orders/fields' ? faults.status(401)(req, real) : real();
    await read(s, kit, runId);
    expect(await kit.runRow(runId)).toEqual({ state: 'paused', code: 'signed_out' });
    s.fault = null;
    await readAll(s, kit, await kit.startChanges(runId));
    expect(firstPages(s, 'orders', from).map(({ query }) => query.mark)).toEqual([
      'm0-0',
      undefined,
    ]);
  });

  it('CW26: changes_not_kept in a read of changes: read whole, once, also when that one says it too', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    await whole(s, kit);
    clockTo(s, '2026-03-10T08:00:00.000Z');
    const notice = [{ code: 'changes_not_kept', count: 1 }];
    says.atEnd = (_, isOfChanges) => (isOfChanges ? notice : []);
    let from = s.requests.length;
    const second = await changes(s, kit);
    const sinceIn = () => firstPages(s, 'people', from).map(({ query }) => query.updated_since);
    expect(sinceIn()).toEqual([SINCE, undefined]);
    expect(await idsOf(kit, 'people')).toHaveLength(9);
    expect(second.objects.people).toMatchObject({ rows: 9, gone: 0, restarts: 1, notices: {} });
    expect(second.objects.people?.since).toBeDefined();

    says.atEnd = () => notice;
    from = s.requests.length;
    const third = await changes(s, kit);
    expect(sinceIn()).toEqual([second.objects.people?.since?.at, undefined]);
    expect(third.objects.people).toMatchObject({ restarts: 1, notices: { changes_not_kept: 1 } });
    expect(third.objects.people?.since).toBeUndefined();
    // Nothing was kept, and an older run's time does not stand in for it.
    from = s.requests.length;
    await changes(s, kit);
    expect(sinceIn()).toEqual([undefined]);
  });

  it('CW27: full: older rows are not staged, rows without a time are, and the hook gets them all', async () => {
    const s = await vendorAt(WHOLE);
    const seen: string[] = [];
    const onRows = async (_: unknown, { page }: { page: SourcePage }) => {
      seen.push(...page.ids);
    };
    const kit = await connectedProject(s, { objects: ['visits'] }, { ...ONE, onRows });
    const first = await whole(s, kit);
    expect(await idsOf(kit, 'visits')).toEqual(['v1', 'v2', 'v4', 'v5', 'v6', 'v8']);
    expect(first.objects.visits?.notices).toEqual({ private_rows: 2 });
    seen.splice(0);
    clockTo(s, '2026-03-10T08:00:00.000Z');
    s.fault = async (req, real) => {
      const reply = (await real()) as Extract<TestReply, { status: number }>;
      if (req.path !== '/v1/visits') return reply;
      const body = JSON.parse(String(reply.body)) as { items: JsonObject[] };
      const items = body.items.map((one) => (one.id === 'v2' ? { ...one, updated_at: null } : one));
      return { ...reply, body: JSON.stringify({ ...body, items }) };
    };
    const from = s.requests.length;
    const second = await changes(s, kit);
    expect(await idsOf(kit, 'visits')).toEqual(['v2', 'v5', 'v6', 'v8']);
    expect(seen).toEqual(['v1', 'v2', 'v4', 'v5', 'v6', 'v8']);
    // Those that were passed over are not told as rows that came twice.
    expect(second.objects.visits).toMatchObject({ rows: 4, notices: { private_rows: 2 } });
    expect(Object.keys(second.objects.visits?.notices ?? {})).toEqual(['private_rows']);
    expect(asked(s, '/v1/objects', from)).toBe(1);
  });

  it('CW27: full: the word stands on a later page of the list of objects: asked page by page', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['visits'] }, ONE);
    await whole(s, kit);
    const names = ['a', 'b', 'c', 'visits', 'd'];
    const given: number[] = [];
    s.fault = (req, real) => {
      if (req.path !== '/v1/objects') return real();
      const n = Number(req.query.cursor?.slice(1) ?? 0);
      given.push(n);
      const next =
        n + 1 < names.length ? `https://api.sample.example.test/v1?cursor=n${n + 1}` : null;
      return json({ items: [{ name: names[n] as string, title: 'T' }], next });
    };
    const second = await changes(s, kit);
    expect(given).toEqual([0, 1, 2, 3]);
    expect(await idsOf(kit, 'visits')).toEqual(['v5', 'v6', 'v8']);
    expect(second.objects.visits).toMatchObject({ rows: 3, restarts: 0 });
  });

  it.each([
    ['CW26', 'people', 'changes_not_kept'],
    ['CW27', 'visits', 'nothing_else'],
  ])(
    '%s: a page of %s that is not saved: the wait that came with it holds',
    async (_, object, code) => {
      const s = await vendorAt(WHOLE);
      const kit = await connectedProject(s, { objects: [object] });
      await whole(s, kit);
      says.atEnd = (_object, isOfChanges) => (isOfChanges ? [{ code, count: 1 }] : []);
      says.waitMs = 30_000;
      // The page of visits with the older rows is the last one, too.
      if (object === 'visits') {
        const items = [{ id: 'v1', updated_at: at(1) }];
        s.fault = (req, real) =>
          req.path === '/v1/visits' ? json({ items, more: false }) : real();
      }
      const times: number[] = [];
      const { fault } = s;
      s.fault = (req, real) => {
        times.push(s.clock.now().getTime());
        return fault ? fault(req, real) : real();
      };
      const from = s.requests.length;
      await changes(s, kit);
      const paths = s.requests.slice(from).map(({ path }) => path);
      const own = `/v1/${object}`;
      // Something else is asked after it, and then the object once more.
      const unsaved = paths.findIndex((path, i) => path === own && paths[i + 1] !== own);
      expect(paths.lastIndexOf(own)).toBeGreaterThan(unsaved);
      expect((times[unsaved + 1] as number) - (times[unsaved] as number)).toBeGreaterThanOrEqual(
        30_000,
      );
    },
  );

  it.each([
    ['refused', faults.status(500)],
    ['not named in the list', () => json({ items: [], next: null })],
  ] as [string, Fault][])(
    'CW27: full: the word is %s: every row is staged, none is missed',
    async (_, fault) => {
      const s = await vendorAt(WHOLE);
      const kit = await connectedProject(s, { objects: ['visits'] }, ONE);
      await whole(s, kit);
      const from = s.requests.length;
      s.fault = (req, real) => (req.path === '/v1/objects' ? fault(req, real) : real());
      await changes(s, kit);
      expect(await idsOf(kit, 'visits')).toEqual(['v1', 'v2', 'v4', 'v5', 'v6', 'v8']);
      expect(asked(s, '/v1/objects', from)).toBe(1);
    },
  );

  it.each([
    ['pipedrive', pipedriveFake, 'deal_products', '2026-03-02T18:02:05.000Z', ['602', '603']],
    [
      'google_contacts',
      googleContactsFake,
      'contact_groups',
      '2024-12-01T00:00:00.000Z',
      ['contactGroups/3a1f09c2b7d4e002', 'contactGroups/3a1f09c2b7d4e003'],
    ],
  ] as const)('CW27: full: of %s', async (key, fake, object, since, ids) => {
    const s = await vendorAt(since, known(key, fake));
    s.clock.advance(300_000);
    const kit = await connectedProject(s, { objects: [object] });
    await whole(s, kit);
    const second = await changes(s, kit);
    const rows = fake.objects.find((o) => o.key === object)?.rows ?? [];
    const changed = rows.filter((r) => r.changedAt === null || r.changedAt >= since);
    expect(changed.length).toBeLessThan(rows.length);
    expect(await idsOf(kit, object)).toEqual(changed.map(({ id }) => id).sort());
    expect(await idsOf(kit, object)).toEqual(expect.arrayContaining([...ids]));
    expect(second.objects[object]?.state).toBe('done');
  });
});

describe('of a row and a deletion of one id the later one counts', () => {
  it.each(['collect', 'changes'] as const)('CW28: in a read of the kind %s', async (kind) => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s, ONE);
    if (kind === 'changes') await whole(s, kit);
    s.fault = pagesOf('people', [
      { rows: [row('a'), row('b', 'Å "b" \n'), row('c')], gone: ['x', 'y', 'x'] },
      // A row and then its deletion; a deletion and then a row; both in one page; once more.
      { rows: [row('x'), row('d')], gone: ['a', 'd', 'y'] },
      { gone: ['b', 'never'] },
      { rows: [row('b', 'B again')] },
      { gone: ['b'] },
      { rows: [row('e')] },
    ]);
    const { runId, objects } = await (kind === 'changes' ? changes : whole)(s, kit);
    expect(await idsOf(kit, 'people')).toEqual(['c', 'd', 'e', 'x']);
    expect(await kit.gone(runId, 'people')).toEqual(['a', 'b', 'never', 'y']);
    // Nobody came twice: who came again had been taken out.
    expect(objects.people).toMatchObject({ rows: 4, gone: 4, notices: {} });
  });

  it('CW28: a row that is not staged, since it is older, is there all the same', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s, ONE);
    await whole(s, kit);
    says.kinds = { people: 'full' };
    s.fault = pagesOf('people', [
      { rows: [row('new')], gone: ['a', 'b', 'c'] },
      { rows: [row('a', 'A', at(1))] },
      { rows: [row('c', 'C', at(1))], gone: ['c', 'd'] },
    ]);
    const { runId } = await changes(s, kit);
    expect(await idsOf(kit, 'people')).toEqual(['new']);
    expect(await kit.gone(runId, 'people')).toEqual(['b', 'd']);
  });

  it('CW28: Outlook: moved between two folders is a row, deleted during the read is not', async () => {
    const s = await vendorAt(WHOLE, known('microsoft_contacts', microsoftFake));
    const world = s.world as MicrosoftWorld;
    const kit = await connectedProject(s, { objects: ['contacts'] });
    await whole(s, kit);
    const [deleted, moved, binned] = [DEFAULT_ID(7), DEFAULT_ID(8), DEFAULT_ID(9)];
    world.movePerson(deleted, KUNDER_ID);
    world.movePerson(moved, KUNDER_ID);
    world.binPerson(binned);
    // One of them is deleted after their row was handed on and saved.
    const runId = await kit.startChanges();
    kit.use({ budgetMs: 12_500 });
    await read(s, kit, runId, ({ progress }) => (progress.objects.contacts?.rows ?? 0) > 0);
    expect(await idsOf(kit, 'contacts')).toEqual([deleted]);
    world.deleteRow('contacts', deleted);
    await readAll(s, kit, runId);
    expect(await idsOf(kit, 'contacts')).toEqual([moved]);
    expect(await kit.gone(runId, 'contacts')).toEqual([deleted, binned].sort());
  });
});

describe('who is believed to be gone', () => {
  const GONE: Said[] = [
    { rows: [row('a')], gone: ['x'] },
    { rows: [row('b')] },
    { rows: [row('c')] },
  ];

  it('CW29: a read that is not at its end names nobody: under way, paused, or ended early', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s, ONE);
    await whole(s, kit);
    s.fault = pagesOf('people', GONE);
    const runId = await kit.startChanges();
    const saved = await read(s, kit, runId, hasGone('people'));
    expect(saved.progress.objects.people).toMatchObject({ state: 'reading', gone: 1 });
    expect(await kit.keptAsGone(runId, 'people')).toEqual(['x']);
    expect(await kit.gone(runId, 'people')).toBeNull();
    s.fault = pagesOf('people', GONE, faults.status(401));
    await read(s, kit, runId);
    expect(await kit.runRow(runId)).toEqual({ state: 'paused', code: 'signed_out' });
    expect(await kit.gone(runId, 'people')).toBeNull();
    s.fault = pagesOf('people', GONE, (req, real) =>
      req.query.cursor ? faults.status(403)(req, real) : real(),
    );
    await read(s, kit, await kit.startChanges(runId));
    expect(await kit.runRow(runId)).toEqual({ state: 'failed', code: 'not_allowed' });
    expect(await kit.gone(runId, 'people')).toBeNull();
    // Nor an object nobody read, a name that reaches into an object, or another run.
    for (const object of ['orders', '__proto__', 'constructor', '']) {
      expect(await kit.gone(runId, object)).toBeNull();
    }
    expect(await kit.gone(s.connectionId, 'people')).toBeNull();
  });

  it.each(['too_many_folders', 'list_may_be_short', 'deleted_not_kept'])(
    'CW29: nor does one that is done with %s',
    async (code) => {
      const s = await vendorAt(WHOLE);
      const kit = await peopleOf(s);
      s.fault = pagesOf('people', GONE);
      says.atEnd = () => [{ code, count: 1 }];
      const { runId, objects } = await whole(s, kit);
      expect(objects.people).toMatchObject({ state: 'done', gone: 1, notices: { [code]: 1 } });
      expect(await kit.gone(runId, 'people')).toBeNull();
      // The next read is whole only after the folders that were left out.
      expect(objects.people?.since === undefined).toBe(code === 'too_many_folders');
      const from = s.requests.length;
      await changes(s, kit);
      const { updated_since: since } = firstPages(s, 'people', from)[0]?.query ?? {};
      expect(since).toBe(code === 'too_many_folders' ? undefined : SINCE);
    },
  );

  it('CW29: a later run that writes over the ids of an earlier one: that one says nothing more', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    s.fault = pagesOf('people', GONE);
    const first = await whole(s, kit);
    expect(await kit.gone(first.runId, 'people')).toEqual(['x']);
    s.fault = pagesOf('people', [{ gone: ['y'] }]);
    const second = await changes(s, kit);
    expect(await kit.gone(second.runId, 'people')).toEqual(['y']);
    expect(await kit.gone(first.runId, 'people')).toBeNull();
  });

  it.each([
    [1, 250_000, {}],
    [2, 250_000, { deleted_not_kept: 1 }],
  ] as const)(
    'CW29: the last page brings %i more, and %i is the most: kept or not, rows go all the same',
    async (more, most, notices) => {
      expect(READ_MAX.gone).toBe(most);
      const s = await vendorAt(WHOLE);
      const kit = await peopleOf(s, ONE);
      const last = ['a', 'b'].slice(0, more);
      s.fault = pagesOf('people', [
        { rows: [row('a'), row('b'), row('c')], gone: ['g1'] },
        { rows: [row('d')] },
        { gone: last },
      ]);
      const runId = await kit.start();
      await kit.run(runId, { stopAt: hasGone('people') });
      await sql(
        { tenantId },
        `insert into tenant.intake_source_info
                (tenant_id, project_id, kind, object, seq, items, run_id)
         select $1::uuid, $2::uuid, 'deleted', 'people', 100 + n / 1000,
                jsonb_agg('g' || n order by n), $3::uuid
           from generate_series(2, $4::int) n group by n / 1000`,
        [kit.projectId, runId, most - 1],
      );
      await sql(
        { tenantId },
        `update tenant.intake_runs
            set progress = jsonb_set(progress, '{objects,people,gone}', to_jsonb($3::int))
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runId, most - 1],
      );
      expect(await kit.run(runId)).toMatchObject({ state: 'done' });
      const { people } = (await kit.place(runId)).progress.objects;
      expect(people).toMatchObject({ state: 'done', gone: most, rows: 4 - more });
      expect(people?.notices).toEqual(notices);
      expect(await idsOf(kit, 'people')).toEqual(more === 1 ? ['b', 'c', 'd'] : ['c', 'd']);
      const gone = await kit.gone(runId, 'people');
      expect(gone === null ? null : gone.length).toBe(more === 1 ? most : null);
    },
  );

  it('CW29: many small pages of deletions are kept in a few', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    const n = 60;
    s.fault = pagesOf(
      'people',
      Array.from({ length: n }, (_, i) => ({ gone: [`g${i}`, `g${Math.max(0, i - 1)}`] })),
    );
    const { runId } = await whole(s, kit);
    expect(await kit.gone(runId, 'people')).toHaveLength(n);
    const [pages] = await sql<{ n: number }>(
      { tenantId },
      `select count(*)::int as n from tenant.intake_source_info
        where tenant_id = $1::uuid and run_id = $2::uuid and kind = 'deleted'`,
      [runId],
    );
    expect(pages?.n).toBe(1);
    // A page is full at 1,000; the ids of the next one still meet those of the first.
    const here = { projectId: kit.projectId, runId: await kit.start(), object: 'people' };
    const ids = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => `h${from + i}`);
    await inChange({ tenantId }, async (tx) => {
      expect(await noteGone(tx, { ...here, seq: 0 }, ids(0, 900))).toEqual({
        kept: 900,
        full: false,
      });
      expect(await noteGone(tx, { ...here, seq: 1 }, ids(800, 1_200))).toEqual({
        kept: 300,
        full: false,
      });
      expect(await noteGone(tx, { ...here, seq: 2 }, ids(0, 1_200))).toEqual({
        kept: 0,
        full: false,
      });
      expect(await noteGone(tx, { ...here, seq: 3 }, [])).toEqual({ kept: 0, full: false });
      expect(await notGone(tx, here, ['h5', 'h1000', 'h5', 'nobody'])).toBe(2);
      // Only of this run, this object and this project.
      expect(await notGone(tx, { ...here, object: 'orders' }, ['h6'])).toBe(0);
      expect(await notGone(tx, { ...here, runId }, ['h6'])).toBe(0);
    });
    expect(await kit.keptAsGone(here.runId, 'people')).toHaveLength(1_198);
  });

  it('said nothing: Outlook answers nothing but 204: nobody is gone, nothing is kept, the notices stay', async () => {
    const s = await vendorAt(WHOLE, known('microsoft_contacts', microsoftFake));
    const kit = await connectedProject(s, { objects: ['contacts'] });
    const first = await whole(s, kit);
    expect(first.objects.contacts?.since).toBeDefined();
    s.fault = (req, real) => (req.path === '/v1.0/me' ? real() : faults.empty(204)(req, real));
    for (const way of [whole, changes]) {
      const { runId, objects } = await way(s, kit);
      expect(objects.contacts).toMatchObject({ state: 'done', rows: 0, gone: 0 });
      expect(objects.contacts?.notices).toMatchObject({
        default_folder_unknown: 1,
        changes_not_kept: 1,
      });
      expect(objects.contacts?.since).toBeUndefined();
      expect(await kit.gone(runId, 'contacts')).toEqual([]);
    }
    s.fault = null;
    await changes(s, kit);
    expect((await idsOf(kit, 'contacts')).length).toBe(first.objects.contacts?.rows);
  });
});

describe('whose mark it is', () => {
  const sincesOf = (s: StartedSource, from: number) =>
    firstPages(s, 'people', from).map(({ query }) => query.updated_since);

  it.each(['another account', 'no account'])('CW30: a mark of %s is not used', async (whose) => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    const first = await whole(s, kit);
    await setSince(first.runId, 'people', 'account', whose === 'no account' ? null : '4712');
    const from = s.requests.length;
    const { objects } = await changes(s, kit);
    expect(sincesOf(s, from)).toEqual([undefined]);
    expect(objects.people).toMatchObject({ rows: 9, restarts: 0, since: { account: '4711' } });
  });

  it('CW30: an account without an id keeps nothing, and each read of it is whole', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    s.fault = (req, real) =>
      req.path === '/v1/me' ? json({ id: null, name: 'Somebody' }) : real();
    const first = await whole(s, kit);
    expect(first.objects.people).toMatchObject({ state: 'done', rows: 9, notices: {} });
    expect(first.objects.people?.since).toBeUndefined();
    // Not even with a time somebody else left there.
    await sql(
      { tenantId },
      `update tenant.intake_runs
          set progress = jsonb_set(progress, '{objects,people,since}', $3::jsonb)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [first.runId, JSON.stringify({ at: SINCE, mark: null, account: null })],
    );
    const from = s.requests.length;
    await changes(s, kit);
    expect(sincesOf(s, from)).toEqual([undefined]);
  });

  it('CW30: a mark that does not fit is not kept: the next read of that object is whole', async () => {
    const s = await vendorAt(WHOLE);
    const objects = ['visits', 'people'];
    const kit = await connectedProject(s, { objects });
    says.mark = '€'.repeat(60_000);
    const first = await whole(s, kit);
    expect(first.objects.visits?.since?.mark).toHaveLength(60_000);
    expect(first.objects.people?.since).toBeUndefined();
    expect(first.objects.people?.notices).toEqual({ mark_not_kept: 1 });
    says.mark = null;
    const project = (await runAtWork(s.db, await kit.startChanges(), 'changes')) as NonNullable<
      Awaited<ReturnType<typeof runAtWork>>
    >;
    const from = s.requests.length;
    await read(s, kit, project.run.id);
    expect(sincesOf(s, from)).toEqual([undefined]);
    const found = await readFrom(s.db, project.project, project.run);
    expect([...found].map(([key, { mode, since }]) => [key, mode, since === null])).toEqual([
      ['visits', 'changed', false],
      ['people', 'whole', true],
    ]);
  });

  it('CW25: from the newest run that read the object to its end; one that failed or left it out is passed over', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    await whole(s, kit);
    // Done, but without the people.
    clockTo(s, '2026-03-06T09:00:00.000Z');
    s.fault = (req, real) => (req.path === '/v1/people' ? faults.status(403)(req, real) : real());
    const second = await changes(s, kit);
    expect(second.objects.people).toMatchObject({ state: 'left_out', code: 'not_allowed' });
    // One that was cancelled in the middle, with a time of its own for the people.
    clockTo(s, '2026-03-07T09:00:00.000Z');
    s.fault = null;
    const third = await kit.startChanges();
    kit.use(ONE);
    await read(s, kit, third, ({ progress }) => progress.objects.people?.state === 'done');
    await sql(
      { tenantId },
      `update tenant.intake_runs set state = 'cancelled' where tenant_id = $1::uuid and id = $2::uuid`,
      [third],
    );
    clockTo(s, '2026-03-08T09:00:00.000Z');
    const from = s.requests.length;
    await changes(s, kit);
    expect(sincesOf(s, from)[0]).toBe(SINCE);
    expect(firstPages(s, 'orders', from)[0]?.query.mark).toBe('m0-0');
  });

  it('swept: a read of changes after the sweep cut the run before it down to its marks', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] });
    const first = await whole(s, kit);
    await kit.sweep(first.runId, 40 * 86_400_000);
    const [swept] = await sql<{ progress: JsonObject }>(
      { tenantId },
      'select progress from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
      [first.runId],
    );
    expect(swept?.progress).toEqual({
      objects: {
        people: { since: first.objects.people?.since },
        orders: { since: first.objects.orders?.since },
      },
    });
    expect(await kit.gone(first.runId, 'people')).toBeNull();
    s.world.change('orders');
    const from = s.requests.length;
    const second = await changes(s, kit);
    expect(sincesOf(s, from)).toEqual([SINCE]);
    expect(await idsOf(kit, 'orders')).toEqual(['o2', 'o5']);
    expect(await kit.gone(second.runId, 'orders')).toEqual(['o1']);
  });

  it('swept: an object that run kept nothing for is read whole, whatever an older one kept', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await peopleOf(s);
    await whole(s, kit);
    says.atEnd = () => [{ code: 'changes_not_kept', count: 1 }];
    const second = await whole(s, kit);
    expect(second.objects.people?.since).toBeUndefined();
    says.atEnd = nothing.atEnd;
    await kit.sweep(second.runId, 40 * 86_400_000);
    const from = s.requests.length;
    await changes(s, kit);
    expect(sincesOf(s, from)).toEqual([undefined]);
  });
});

describe('an object that is started again', () => {
  const AGAIN: Said[] = [
    { rows: [row('a')] },
    { rows: [row('b')], gone: ['z'] },
    { rows: [row('c')] },
  ];
  const FIRST: Said[] = [{ rows: [row('a')], gone: ['b', 'x', 'y'] }, { rows: [row('c')] }, {}];

  /** What starts it again once its first page is saved; each answers what the vendor gives then. */
  const reasons: [string, number, (s: StartedSource) => Promise<unknown>][] = [
    [
      'its place is no longer taken',
      0,
      async (s) => {
        let done = false;
        s.fault = pagesOf('people', AGAIN, (req, real) => {
          if (done || req.path !== '/v1/people') return real();
          done = true;
          return faults.status(400)(req, real);
        });
      },
    ],
    [
      'the connection was edited',
      0,
      async (s) => {
        const connection = await readConnection(s.db, s.connectionId);
        await updateConnection(s.db, s.actor, {
          id: s.connectionId,
          expectedVersion: connection?.version as number,
          name: 'Another name',
        });
      },
    ],
    ['its table was emptied', 0, () => inChange({ tenantId }, markStagingStale)],
    [
      'the source could not keep to the changes',
      0,
      async (s) => {
        s.fault = pagesOf('people', FIRST);
        says.atEnd = (_, isOfChanges) => {
          s.fault = pagesOf('people', AGAIN);
          return isOfChanges ? [{ code: 'changes_not_kept', count: 1 }] : [];
        };
      },
    ],
    [
      'somebody signed in to an account without an id',
      1,
      ({ db, actor, connectionId, planted }) =>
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
        }),
    ],
  ];
  it.each(reasons)('CW41: %s: no id of the first try stays', async (_, entry, happens) => {
    const s = await vendorAt(WHOLE, told, entry);
    const kit = await peopleOf(s, ONE);
    const account: Fault = (req, real) =>
      entry === 1 && req.path === '/v1/me' ? json({ id: null, name: 'Somebody' }) : real();
    s.fault = account;
    await whole(s, kit);
    s.fault = pagesOf('people', FIRST, account);
    const runId = await kit.startChanges();
    const saved = await read(s, kit, runId, hasGone('people'));
    expect(saved.progress.objects.people?.gone).toBe(3);
    s.fault = pagesOf('people', AGAIN, account);
    await happens(s);
    // `read` holds the count against the ids after every slice.
    const { objects } = await readAll(s, kit, runId);
    expect(await kit.keptAsGone(runId, 'people')).toEqual(['z']);
    expect(await kit.gone(runId, 'people')).toEqual(['z']);
    expect(objects.people).toMatchObject({ state: 'done', gone: 1, rows: 3 });
    expect(await idsOf(kit, 'people')).toEqual(['a', 'b', 'c']);
  });

  it('CW41: one that was done, when its table went out of date: read whole, from count 0', async () => {
    const s = await vendorAt(WHOLE);
    const kit = await connectedProject(s, { objects: ['people', 'orders'] }, ONE);
    await whole(s, kit);
    s.fault = pagesOf('people', FIRST);
    const runId = await kit.startChanges();
    await read(s, kit, runId, ({ progress }) => progress.objects.people?.state === 'done');
    expect(await kit.gone(runId, 'people')).toEqual(['b', 'x', 'y']);
    await inChange({ tenantId }, markStagingStale);
    s.fault = pagesOf('people', AGAIN);
    const from = s.requests.length;
    const again = await read(
      s,
      kit,
      runId,
      ({ progress }) => progress.objects.people?.state !== 'done',
    );
    expect(again.progress.objects.people).toMatchObject({ gone: 0, restarts: 1 });
    expect(await kit.gone(runId, 'people')).toBeNull();
    await readAll(s, kit, runId);
    expect(await kit.gone(runId, 'people')).toEqual(['z']);
    expect(firstPages(s, 'people', from).map(({ query }) => query.updated_since)).toEqual([
      undefined,
    ]);
  });
});

// ---------- stops ----------

/** Mulberry32: a number from 0 up to 1, the same row of them for the same seed. */
function randomFrom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe('a read of changes that is stopped', () => {
  const SEED = 40_340;
  const PAGES = 40;
  const PLACES = ['before the answer', 'in the commit', 'after the commit'] as const;

  /** Pages with rows, older ones among them, and deletions of the same 30 people, over and over. */
  function storyOf(random: () => number): Said[] {
    const pick = () => `q${Math.floor(random() * 30)}`;
    return Array.from({ length: PAGES }, (_, page) => {
      const ids = [...new Set([pick(), pick(), pick()])];
      return {
        rows: ids.map((id) =>
          row(id, `${id} on page ${page}`, [at(1), at(20), at(21), null][Math.floor(random() * 4)]),
        ),
        gone: random() < 0.7 ? [pick(), pick()] : [],
      };
    });
  }
  /** What is to be left of it, told page by page as Q40.340 says it. */
  function endOf(story: readonly Said[]): { rows: Record<string, string>; gone: string[] } {
    const rows = new Map<string, string>();
    const gone = new Set<string>();
    for (const { rows: given = [], gone: named = [] } of story) {
      const here = new Set(given.map(({ id }) => id as string));
      for (const { id, name, updated_at } of given) {
        gone.delete(id as string);
        const isOlder = updated_at !== null && Date.parse(updated_at as string) < Date.parse(SINCE);
        if (!isOlder) rows.set(id as string, name as string);
      }
      for (const id of named) {
        if (here.has(id)) continue;
        rows.delete(id);
        gone.add(id);
      }
    }
    return { rows: Object.fromEntries(rows), gone: [...gone].sort() };
  }

  it('20 stops: seeded, in a read of changes: the same rows and the same deleted ids as none', async () => {
    const random = randomFrom(SEED);
    const story = storyOf(random);
    const numbers = Array.from({ length: PAGES }, (_, i) => i);
    const plan = new Map<number, (typeof PLACES)[number]>();
    for (let i = 0; i < 20; i += 1) {
      const [page] = numbers.splice(Math.floor(random() * numbers.length), 1);
      plan.set(page as number, PLACES[i % PLACES.length] as (typeof PLACES)[number]);
    }
    says.kinds = { people: 'full' };

    const readWith = async (stops: Map<number, string>) => {
      const s = await vendorAt(WHOLE);
      let cut = new AbortController();
      let [dies, dead] = [false, false];
      const isDue = (page: number, place: string): boolean =>
        stops.get(page) === place && stops.delete(page);
      const clock = {
        now: () => {
          // The first thing that is asked after a commit: there the job dies.
          if (dies) [dies, dead] = [false, true];
          if (dead) throw new Error('stopped');
          return s.clock.now();
        },
        sleep: (ms: number) => s.clock.sleep(ms),
      };
      const kit = await peopleOf(s);
      await whole(s, kit);
      kit.use({
        clock,
        async onRows(_, { page }) {
          const n = page.cursor === null ? PAGES - 1 : Number(page.cursor.slice(1)) - 1;
          if (isDue(n, 'in the commit')) throw new Error('stopped');
          if (isDue(n, 'after the commit')) dies = true;
        },
      });
      s.fault = pagesOf('people', story, (req, real) => {
        const n = Number(req.query.cursor?.slice(1) ?? 0);
        if (req.path === '/v1/people' && isDue(n, 'before the answer')) cut.abort();
        return real();
      });
      const runId = await kit.startChanges();
      let stopped = 0;
      for (let n = 0; ; n += 1) {
        if (n > 300) throw new Error('300 slices did not end the read');
        cut = new AbortController();
        dead = false;
        const before = stops.size;
        try {
          const answer = await kit.slice(runId, { signal: cut.signal });
          expect(stops.size, 'a stop that stopped nothing').toBe(before);
          if (!answer) break;
          s.clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
        } catch (error) {
          if (before - stops.size !== 1) throw error;
          stopped += 1;
          s.clock.advance(1_000);
        }
        await check(kit, runId);
      }
      expect(await kit.runRow(runId)).toEqual({ state: 'done', code: null });
      const rows = (await kit.staged('people'))?.byId ?? {};
      return {
        stopped,
        rows: Object.fromEntries(Object.entries(rows).map(([id, { name }]) => [id, name])),
        gone: await kit.gone(runId, 'people'),
      };
    };

    const expected = endOf(story);
    expect(Object.keys(expected.rows).length).toBeGreaterThan(3);
    expect(expected.gone.length).toBeGreaterThan(3);
    const none = await readWith(new Map());
    expect(none).toEqual({ stopped: 0, ...expected });
    const many = await readWith(plan);
    expect(many, `seed ${SEED}`).toEqual({ stopped: 20, ...expected });
  });
});
