// KC8 (docs/design/part-09.md 4.6, Q9.102; T09FS08): a scheduled import happens exactly once whatever
// crashes. Each of 24 runs is one firing of a schedule of its own that crashes once, each at another
// place: after the outside answer, inside the commit, after the commit before the queue is told, after
// each row of the import, around its progress and its end. A crash is an error no code expects, put in
// by module mocks here only (as in ../workflows/exactly-once.test.ts); the queue then runs the job
// again. The imports create without a match field, so a row written twice would be two records.
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerRecordsImportJob } from '../../src/jobs/records-import.ts';
import {
  F,
  type FireWorld,
  fireWorld,
  heldReply,
  replyOf,
  rowsOf,
  type Scheduled,
  tag,
} from './fire-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The place of the crash still to come, and how many came. */
const faults = vi.hoisted(() => ({
  armed: null as string | null,
  rows: 0,
  crashes: 0,
  /** Throws when `place` is the one that is armed: once. */
  pass(place: string): void {
    if (this.armed !== place) return;
    this.armed = null;
    this.crashes += 1;
    throw Object.assign(new Error('KC8: injected crash'), { code: 'E_KC8_CRASH' });
  },
}));

type Fn = (...args: never[]) => Promise<unknown>;
/** `fn` with a crash before and one after it. */
const around = vi.hoisted(
  () =>
    <T extends Fn>(name: string, fn: T): T =>
      (async (...args: never[]) => {
        faults.pass(`before ${name}`);
        const result = await fn(...args);
        faults.pass(`after ${name}`);
        return result;
      }) as T,
);

vi.mock('../../src/datasources/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/datasources/index.ts')>();
  return { ...real, connectorRows: around('the call', real.connectorRows) };
});
vi.mock('../../src/imports/start.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/imports/start.ts')>();
  return {
    ...real,
    prepareImport: around('the preparation', real.prepareImport),
    writeImport: around('the import is stored', real.writeImport),
  };
});
vi.mock('../../src/import-schedules/arm.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/import-schedules/arm.ts')>();
  return { ...real, armOrPause: around('the next is armed', real.armOrPause) };
});
// Every commit of the jobs, `ctx.commit` of the runner included.
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const commitChange = ((db: TenantDb, change: { action: string }) =>
    around(`commit ${change.action}`, () => real.commitChange(db, change as never))()) as Fn;
  return { ...real, commitChange };
});
// The importer's store crashes once the row is written.
vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  const recipientAccess: typeof real.recipientAccess = async (...args) => {
    const found = await real.recipientAccess(...args);
    if (!found) return found;
    const store = new Proxy(found.store, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop !== 'create') return value;
        return async (...a: unknown[]) => {
          const written = await (value as (...v: unknown[]) => Promise<unknown>).apply(target, a);
          faults.rows += 1;
          faults.pass(`after row ${faults.rows}`);
          return written;
        };
      },
    });
    return { ...found, store };
  };
  return { ...real, recipientAccess };
});

vi.setConfig({ testTimeout: 300_000 });

const ROWS = 12;
/** Rows of one run of the import: 12 rows are three runs with two commits of progress between. */
const SLICE = 5;
/** Where a due and where a manual firing crashes. */
const DUE = [
  'after the preparation',
  'after the import is stored',
  'before the next is armed',
  'after the next is armed',
  'after commit import_schedule.fire',
];
const MANUAL = [
  'after the call',
  'before the import is stored',
  'before commit import_schedule.fire',
];
const IMPORT = [
  ...Array.from({ length: ROWS }, (_, i) => `after row ${i + 1}`),
  'before commit records.import.progress',
  'after commit records.import.progress',
  'before commit records.import.done',
  'after commit records.import.done',
];

let x: FireWorld;
beforeAll(async () => {
  x = await fireWorld(() => registerRecordsImportJob({ batchRows: SLICE }));
}, 180_000);
afterAll(() => x?.close(), 60_000);

/** Runs a job again and again until it no longer fails, as the queue would; how often it failed. */
async function untilDone(outboxId: string): Promise<number> {
  for (let failed = 0; failed < 5; failed += 1) {
    if ((await x.run(outboxId)) !== 'failed') return failed;
  }
  throw new Error('it fails every time');
}

/** How many records too many hold the codes of `rows`; each row must be in one. */
async function writtenTwice(prefix: string): Promise<number> {
  const codes = (await x.things(prefix)).map((t) => String(t.data[F.code]));
  expect(new Set(codes)).toEqual(new Set(rowsOf(prefix, ROWS).map((r) => r.code)));
  return codes.length - new Set(codes).size;
}

describe('exactly once', () => {
  it('F8-17 24 firings, each with a crash at another place: one import each, no row twice', async () => {
    const places = [
      ...DUE.map((place) => ({ place, manual: false })),
      ...MANUAL.map((place) => ({ place, manual: true })),
      ...IMPORT.map((place, i) => ({ place, manual: i % 2 === 1 })),
    ];
    expect(new Set(places.map((p) => p.place)).size).toBe(24);
    let twice = 0;
    for (const { place, manual } of places) {
      const before = faults.crashes;
      const prefix = `kc8-${tag()}`;
      const s: Scheduled = await x.schedule(replyOf(rowsOf(prefix, ROWS)));
      faults.rows = 0;
      faults.armed = place;
      if (manual) {
        await x.queueManual(s.id);
      } else {
        const { outboxId } = await x.row(s.id);
        await untilDone(outboxId as string);
        // Delivered once more, as after a crash before the queue was told.
        expect(await x.run(outboxId as string), place).toBe('skipped');
      }
      await x.work();
      expect(faults.crashes, `the crash ${place}`).toBe(before + 1);
      const imports = await x.imports(s.id);
      expect(imports, place).toHaveLength(1);
      expect(imports[0], place).toMatchObject({
        status: 'done',
        created: ROWS,
        updated: 0,
        failed: 0,
        chunks: 0,
      });
      const row = await x.row(s.id);
      expect(row, place).toMatchObject({ status: 'active', lastCode: null });
      expect(await x.pending(s.id), place).toEqual([
        { id: row.outboxId, at: row.nextAt?.toISOString() },
      ]);
      expect(await x.audits(s.id, 'import_schedule.fire'), place).toHaveLength(1);
      // A crash before the commit repeats the call and nothing else.
      const again = !place.includes('row') && !place.includes('records.import');
      const committed = place === 'after commit import_schedule.fire';
      expect(s.requests(), place).toBe(again && !committed ? 2 : 1);
      twice += await writtenTwice(prefix);
    }
    console.log(`KC8: ${faults.crashes} crashes, ${twice} rows written twice`);
    expect(faults.crashes).toBe(24);
    expect(twice).toBe(0);
  });

  it('F8-18 one event run by two workers at the same moment: one import', async () => {
    const prefix = `kc8-${tag()}`;
    const held = heldReply(() => replyOf(rowsOf(prefix, ROWS)));
    const s = await x.schedule(held.handler);
    const { outboxId } = await x.row(s.id);
    const runs = [x.run(outboxId as string), x.run(outboxId as string)];
    await held.arrived(2);
    held.open();
    expect((await Promise.all(runs)).sort()).toEqual(['done', 'skipped']);
    expect(await x.imports(s.id)).toHaveLength(1);
    expect(await x.audits(s.id, 'import_schedule.fire')).toHaveLength(1);
    await x.work();
    expect(await writtenTwice(prefix)).toBe(0);
    const row = await x.row(s.id);
    expect(await x.pending(s.id)).toEqual([{ id: row.outboxId, at: row.nextAt?.toISOString() }]);
  });
});
