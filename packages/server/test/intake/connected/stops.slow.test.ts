// A long read that is stopped a hundred times (TIMPVWS04; autobuild/SPEC.md CW13, KIMP20): 25 objects
// of 1,000 rows in pages of 100, read by the job from the made-up vendor of ../sources/fakes/sample.ts,
// through the real source, connector, gate and database. A slow test, collected only with
// `ERP_SLOW_TESTS=1` (vitest.config.ts). The clock is the kit's, so no wait is a real one.
//
// The stops are planned with a fixed seed, at most one for a page:
// - `before the call`: the runner cuts the slice off as the source is about to ask for the page;
// - `after the page`: it does so when the page came and nothing of it is saved;
// - `in the commit`: the commit of the page fails after its rows were written;
// - `after the commit`: the page is saved, and the job dies before it does anything else;
// - `between two objects`: so it does when the object of the page has just ended.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { registerPreCommitCheck } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { defineIntakeSource } from '../../../src/intake/sources/index.ts';
import { sampleWith } from '../sources/fakes/sample.ts';
import { type Fault, figuresFile, prepareKit, startSource } from '../sources/kit.ts';
import { sql } from '../support.ts';
import { connectedProject } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const SEED = 13_100;
const ROWS = 1_000;
const PAGE = 100;
const PAGES = ROWS / PAGE;
const OBJECTS = Array.from('abcdefghijklmnopqrstuvwxy', (letter) => `box_${letter}`);
const EXPECTED = OBJECTS.length * ROWS;
const PLACES = [
  'before the call',
  'after the page',
  'in the commit',
  'after the commit',
  'between two objects',
] as const;
type Place = (typeof PLACES)[number];
const EACH = 20;
const FILE = figuresFile('KIMP20-stops').replace('intake-sources', 'intake-connected');

let tenantId: string;
beforeAll(async () => {
  rmSync(FILE, { force: true });
  // The runner's log of a page that was not saved.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  tenantId = (await prepareKit()).tenant.tenantId;
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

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

const pageKey = (object: string, page: number): string => `${object} ${page}`;

/** Where each stop falls: one between two objects belongs to the last page of the first of them. */
function planOf(random: () => number): Map<string, Place> {
  const plan = new Map<string, Place>();
  const take = (from: string[], place: Place): void => {
    for (let i = 0; i < EACH; i += 1) {
      const [key] = from.splice(Math.floor(random() * from.length), 1);
      plan.set(key as string, place);
    }
  };
  // Not the last object, which no other one comes after.
  take(
    OBJECTS.slice(0, -1).map((object) => pageKey(object, PAGES)),
    'between two objects',
  );
  const pages = OBJECTS.flatMap((object) =>
    Array.from({ length: PAGES }, (_, i) => pageKey(object, i + 1)),
  ).filter((key) => !plan.has(key));
  for (const place of PLACES.slice(0, -1)) take(pages, place);
  return plan;
}

class Stopped extends Error {}

const cursorOf = (from: number): string => `n${from}`;
const fromOf = (cursor: string | null | undefined): number => Number(cursor?.slice(1) ?? 0);

/** What the vendor holds: 1,000 rows in each box. */
const boxes: Fault = (req, real) => {
  const [, , name = '', box = '', part] = req.path.split('/');
  const answer = (items: object[], next: number | null) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      items,
      next: next === null ? null : `https://api.sample.example.test/v1?cursor=${cursorOf(next)}`,
    }),
  });
  if (name === 'objects' && part === 'fields') {
    const fields = ['id', 'name', 'note'].map((key) => ({ key, title: key, type: 'text' }));
    return OBJECTS.includes(box) ? answer(fields, null) : real();
  }
  if (!OBJECTS.includes(name)) return real();
  const from = fromOf(req.query.cursor);
  const end = Math.min(from + Number(req.query.limit), ROWS);
  const items = Array.from({ length: end - from }, (_, i) => {
    const id = `${name}${from + i + 1}`.replace('_', '');
    return { id, name: `Name of ${id}`, note: `Something about ${id}` };
  });
  return answer(items, end < ROWS ? end : null);
};

it('CW13: KIMP20: 100 stops of a read of 25,000 rows, 20 at each of five places: every row once', async () => {
  const plan = planOf(randomFrom(SEED));
  const planned = new Map(plan);
  const byPlace = Object.fromEntries(PLACES.map((place) => [place, 0])) as Record<Place, number>;
  /** The slice that is at work: the runner's signal, and whether the job is dead. */
  let cut = new AbortController();
  let dead = false;
  /** Whether the job dies as soon as the commit under way is made. */
  let dies = false;

  /** Whether the stop is planned here; each happens once, and the page comes again after it. */
  const isDue = (place: Place, key: string): boolean => {
    if (plan.get(key) !== place) return false;
    plan.delete(key);
    byPlace[place] += 1;
    return true;
  };
  /** The runner cuts the slice off; what the slice does after that, it cannot save. */
  const cutOff = (): never => {
    cut.abort();
    throw new Stopped();
  };

  const made = sampleWith({
    operations: {
      import_page: ({ build }) => ({
        build: (connection, { box, ...input }) => {
          const request = build(connection, input);
          return { ...request, url: request.url.replace('/people', `/${String(box)}`) };
        },
      }),
    },
    source: ({ pace, read }) => ({
      key: 'sample_boxes',
      pace: { ...pace, pageSize: PAGE },
      async read(ctx, q) {
        const key = pageKey(q.object, fromOf(q.cursor) / PAGE + 1);
        if (isDue('before the call', key)) cutOff();
        const call: typeof ctx.call = (operation, input) =>
          ctx.call(operation, { ...input, box: q.object });
        // The sample reads by cursor what it knows as people.
        const page = await read({ ...ctx, call }, { ...q, object: 'people' });
        if (isDue('after the page', key)) cutOff();
        if (!page.ok) return page;
        const { table } = page.value;
        return { ok: true, value: { ...page.value, table: { ...table, name: q.object } } };
      },
    }),
  });
  defineIntakeSource(made.source);
  const s = await startSource(made.source, made.fake);
  s.fault = boxes;
  /** The clock is the first thing the job asks after a commit: there it dies. */
  const clock = {
    now: () => {
      if (dies) {
        dies = false;
        dead = true;
      }
      if (dead) throw new Stopped();
      return s.clock.now();
    },
    sleep: (ms: number) => s.clock.sleep(ms),
  };
  const kit = await connectedProject(
    s,
    { objects: OBJECTS },
    {
      clock,
      async onRows(_tx, { object, page }) {
        const key = pageKey(object, Math.ceil(Number(page.ids[0]?.replace(/\D/g, '')) / PAGE));
        if (isDue('in the commit', key)) throw new Stopped();
        if (isDue('after the commit', key)) dies = true;
      },
    },
  );
  const runId = await kit.start();
  let ended = 0;
  const off = registerPreCommitCheck((change) => {
    if (change.action !== 'intake.run.object') return;
    const object = OBJECTS[ended];
    ended += 1;
    if (isDue('between two objects', pageKey(object as string, PAGES))) dies = true;
  });
  const started = performance.now();
  try {
    for (let slices = 1; ; slices += 1) {
      if (slices > 1_000) throw new Error(`seed ${SEED}: 1,000 slices did not end the read`);
      cut = new AbortController();
      dead = false;
      const before = plan.size;
      let answer: Awaited<ReturnType<typeof kit.slice>>;
      try {
        answer = await kit.slice(runId, { signal: cut.signal });
      } catch (error) {
        // Only a planned stop ends a slice this way, and one of them alone.
        if (before - plan.size !== 1) throw error;
        s.clock.advance(1_000);
        continue;
      }
      expect(plan.size, `seed ${SEED}: a stop that stopped nothing`).toBe(before);
      if (!answer) break;
      s.clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
    }
  } finally {
    off();
    await s.close();
  }
  const seconds = Math.round((performance.now() - started) / 100) / 10;

  const [found] = await sql<{ kept: number; all: number; wrong: number }>(
    { tenantId },
    `select count(distinct (o.object_key, r.read_id))::int as kept, count(*)::int as all,
            count(*) filter (where r.cells->>0 is distinct from r.read_id
              or r.cells->>1 is distinct from 'Name of ' || r.read_id
              or r.read_id not like replace(o.object_key, '_', '') || '%')::int as wrong
       from tenant.intake_rows r
       join tenant.intake_objects o on o.tenant_id = r.tenant_id and o.project_id = r.project_id
                                   and o.object_no = r.object_no and o.state = 'ready'
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid`,
    [kit.projectId],
  );
  const { kept = 0, all = 0, wrong } = found ?? {};
  const stops = PLACES.reduce((sum, place) => sum + byPlace[place], 0);
  const figures = { stops, byPlace, expected: EXPECTED, kept, repeated: all - kept, seed: SEED };
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, `${JSON.stringify({ ...figures, seconds }, null, 2)}\n`);

  const why = `seed ${SEED}`;
  expect(planned.size, why).toBe(PLACES.length * EACH);
  expect(await kit.runRow(runId), why).toEqual({ state: 'done', code: null });
  expect({ kept, all, wrong }, why).toEqual({ kept: EXPECTED, all: EXPECTED, wrong: 0 });
  expect(stops, why).toBe(100);
  for (const place of PLACES) expect(byPlace[place], `${why}: ${place}`).toBe(EACH);
  const { progress } = await kit.place(runId);
  for (const object of OBJECTS) {
    // No page was given twice, and no object was read again.
    expect(progress.objects[object], why).toMatchObject({
      state: 'done',
      rows: ROWS,
      restarts: 0,
      notices: {},
    });
  }
}, 300_000);
