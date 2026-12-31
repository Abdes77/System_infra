// One long read that is interrupted at many places, for long.test.ts and long.slow.test.ts: the
// persons of the made-up Pipedrive, any number of them, read by the real source, connector, gate and
// runner. Only the page is smaller than the source's own 500 rows, so that the stops fall in
// different places.
//
// A stop is planned for a page, and there is at most one for a page:
// - `throws`: `onPage` throws and nothing of the page is saved;
// - `dies`: the page is saved and then nothing more happens in that slice, as when the process is
//   gone; whatever the runner would have answered is never seen;
// - `budget`: the vendor's answer takes so long that no other page fits into the slice.
// Slices that end by their budget at other places are counted as slices, not as stops.
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import {
  getIntakeSource,
  type ReadState,
  SOURCE_LIMITS,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { openSource, readSlice, type SliceResult } from '../../../src/intake/sources/run.ts';
import { longText, pipedriveLong } from './fakes/pipedrive.ts';
import { type KitClock, kitClock, repeatedIn, startSource } from './kit.ts';

const OBJECT = 'persons';
const KINDS = ['throws', 'dies', 'budget'] as const;
export type StopKind = (typeof KINDS)[number];

export interface LongRead {
  rows: number;
  pageRows: number;
  stops: number;
  /** Of the generator that places the stops and draws the times. */
  seed: number;
  /**
   * 'real': the runner's own clock, real waits and real slow answers. 'clock': an injected clock
   * that a call moves by up to its whole timeout, and saving a page by up to `SAVE_MS`.
   */
  time: 'real' | 'clock';
  /** A store that is wrong on purpose: when the process dies, the rows are kept without the state. */
  torn?: boolean;
}

export interface LongFigures {
  /** Different ids committed. */
  rows: number;
  /** Ids of the vendor never committed. */
  missing: number;
  /** Ids committed more than once, from the append log of all commits. */
  repeated: number;
  /** Pages committed. */
  pages: number;
  /** Planned stops that happened. */
  stops: number;
  byKind: Record<StopKind, number>;
  slices: number;
  /** From before `openSource` until the slice answered, or died. */
  longestSliceMs: number;
  /** The latest a page was handed on, counted from the same start. */
  latestPageMs: number;
  /** The largest `heapUsed + external + arrayBuffers` after the tenth page, less that at the start. */
  memoryGrowthBytes: number;
}

/** What saving a page takes at most by the injected clock: what a slice of 18 s leaves after 15 s. */
const SAVE_MS = 3_000;
/** Pages before the memory is looked at. */
const WARM_PAGES = 10;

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

/** Which pages (from 1) are stopped at, and how. Not the last one: after it no budget can end. */
function planOf(random: () => number, pages: number, stops: number): Map<number, StopKind> {
  if (stops >= pages) throw new Error(`long read: ${stops} stops do not fit into ${pages} pages`);
  const places = Array.from({ length: pages - 1 }, (_, i) => i + 1);
  const plan = new Map<number, StopKind>();
  for (let i = 0; i < stops; i += 1) {
    const [page] = places.splice(Math.floor(random() * places.length), 1);
    plan.set(page as number, KINDS[i % KINDS.length] as StopKind);
  }
  return plan;
}

/** Everything the process holds now. Garbage counts: nothing is collected for a sample. */
function memoryNow(): number {
  const { heapUsed, external, arrayBuffers } = process.memoryUsage();
  return heapUsed + external + arrayBuffers;
}

/** The start is measured after a full collection, so that old garbage does not hide growth. */
function memoryAtStart(): number {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  // The flag is the process's, which other files share: left on, every thread started later has a
  // global `gc` that cannot be deleted, and the threads of the picture maker end at it.
  setFlagsFromString('--no-expose-gc');
  collect();
  return memoryNow();
}

class SaveFailed extends Error {}

/** Reads the whole list with its stops. An error names the seed. */
export async function longRead(options: LongRead): Promise<LongFigures> {
  try {
    return await run(options);
  } catch (error) {
    throw new Error(`long read, seed ${options.seed}: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

async function run({ rows, pageRows, stops, seed, time, torn }: LongRead): Promise<LongFigures> {
  const found = getIntakeSource('pipedrive');
  if (found === undefined) throw new Error('the source pipedrive is not registered');
  const source = { ...found, pace: { ...found.pace, pageSize: pageRows } };
  const { timeoutMs } = source.pace;
  /** An answer that takes at least this long ends the slice, however early it was asked for. */
  const slowMs = SOURCE_LIMITS.sliceMs - source.pace.maxCalls * timeoutMs;

  const random = randomFrom(seed);
  const wanted = Math.ceil(rows / pageRows);
  const plan = planOf(random, wanted, stops);
  const clock: KitClock | null = time === 'clock' ? kitClock() : null;
  const now = (): number => (clock === null ? performance.now() : clock.now().getTime());
  const pass = async (ms: number): Promise<void> => {
    if (clock === null) await sleep(ms);
    else clock.advance(ms);
  };

  const answerMs = (page: number): number => {
    const part = random();
    if (plan.get(page) === 'budget') {
      // Mostly just too slow: in real time each of these is waited for.
      return Math.ceil(slowMs + 50 + part ** 4 * (timeoutMs - slowMs - 500));
    }
    if (clock === null) return 0;
    // One in four takes the whole timeout; many of the rest are quick, so that slices hold pages.
    return part < 0.25 ? timeoutMs : Math.floor(random() ** 3 * timeoutMs);
  };
  const fake = pipedriveLong({
    rows,
    asked: (first) => pass(answerMs((first - 1) / pageRows + 1)),
  });

  const s = await startSource(source, fake, { caseId: 'long' });
  try {
    const { db, actor, connectionId, features } = s;
    const fields = await s.fields(OBJECT);
    const column = (key: string): number => fields.findIndex((field) => field.column === key);
    const [idAt, textAt] = [column('id'), column('name_2')];

    /** What is saved: the ids with their pages, and the state as JSON text. */
    const log: { page: number; id: string }[] = [];
    let saved: string | null = null;
    let pages = 0;
    const commit = (page: SourcePage, state: ReadState, stateToo: boolean): void => {
      page.table.rows.forEach((row, i) => {
        const id = page.ids[i] ?? '';
        if (row[idAt] !== id || row[textAt] !== longText(Number(id))) {
          throw new Error(`the row ${id} does not hold what the vendor sent`);
        }
      });
      pages += 1;
      for (const id of page.ids) log.push({ page: pages, id });
      if (stateToo) saved = JSON.stringify(state);
    };

    const byKind: Record<StopKind, number> = { throws: 0, dies: 0, budget: 0 };
    let [slices, longestSliceMs, latestPageMs, memoryGrowthBytes] = [0, 0, 0, 0];
    const startBytes = memoryAtStart();

    for (let done = false; !done; ) {
      slices += 1;
      if (slices > wanted * 3) throw new Error(`${slices} slices did not end the read`);
      const state: ReadState | null = saved === null ? null : JSON.parse(saved);
      const started = now();
      /** The planned stop this slice came to, and what went wrong in the test's own checks. */
      let stopped: StopKind | undefined;
      let wrong: unknown;
      let die = (): void => {};
      const death = new Promise<'dead'>((resolve) => {
        die = () => resolve('dead');
      });

      const slice = async (): Promise<SliceResult> => {
        const opened = await openSource(db, actor, { connectionId, source, features });
        if (!opened.ok) throw new Error(`openSource answers ${opened.code}`);
        const query = { object: OBJECT, fields, params: {}, since: null, state };
        return readSlice(opened.value, query, {
          ...(clock !== null && { clock }),
          async onPage(page, next) {
            latestPageMs = Math.max(latestPageMs, now() - started);
            const place = (Number(page.ids[0]) - 1) / pageRows + 1;
            if (clock !== null) await pass(Math.floor(random() * SAVE_MS));
            if (stopped !== undefined) wrong ??= new Error(`page ${place} follows a ${stopped}`);
            stopped = plan.get(place);
            // Each place stops once: a page that was not saved comes again.
            plan.delete(place);
            if (stopped === 'throws') throw new SaveFailed();
            try {
              commit(page, next, !(torn && stopped === 'dies'));
            } catch (error) {
              // The runner takes what is thrown here for a page not saved.
              wrong ??= error;
              throw error;
            }
            if (pages > WARM_PAGES) {
              memoryGrowthBytes = Math.max(memoryGrowthBytes, memoryNow() - startBytes);
            }
            if (stopped === 'dies') {
              die();
              await new Promise<never>(() => {});
            }
          },
        });
      };
      const answer = await Promise.race([slice(), death]);
      longestSliceMs = Math.max(longestSliceMs, now() - started);
      if (wrong !== undefined) throw wrong;
      if (stopped !== undefined) byKind[stopped] += 1;
      if (answer === 'dead') continue;

      if (answer.state === 'stopped') throw new Error(`the read stops with ${answer.code}`);
      if (answer.state === 'again' && answer.code !== undefined) {
        throw new Error(`the read is refused with ${answer.code}`);
      }
      // What the runner says must be what was saved: the state of the last page that was.
      const stands: ReadState | null = saved === null ? null : JSON.parse(saved);
      const same =
        stands === null
          ? answer.read.cursor === null && answer.read.rows === 0
          : isDeepStrictEqual(answer.read, stands);
      if (!same) throw new Error(`slice ${slices} answers another state than the saved one`);
      if (answer.state === 'again') await pass(answer.afterSeconds * 1_000);
      done = answer.state === 'done';
    }

    const ids = new Set(log.map(({ id }) => id));
    let missing = 0;
    for (let id = 1; id <= rows; id += 1) if (!ids.has(String(id))) missing += 1;
    return {
      rows: ids.size,
      missing,
      repeated: repeatedIn(log).length,
      pages,
      stops: byKind.throws + byKind.dies + byKind.budget,
      byKind,
      slices,
      longestSliceMs: Math.ceil(longestSliceMs),
      latestPageMs: Math.ceil(latestPageMs),
      memoryGrowthBytes,
    };
  } finally {
    await s.close();
  }
}
