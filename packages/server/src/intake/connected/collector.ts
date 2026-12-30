// Reads a connected project (docs/design/part-40-sources.md section 5; autobuild/SPEC.md Q40.337,
// Q40.339): one slice of at most 15 seconds a call. In every slice, in this order: a wait that is not
// over, the person, the keys and the connection, the place on the connection (claim.ts), the account
// (guard.ts), and then the objects one after the other (object.ts). Everything is saved by save.ts.
//
// Whatever goes wrong at the vendor's or with the connection is a pause with a code. An error of ours
// is thrown: the job tries again, and the last attempt ends the run (`workOnRun`).
import { platformApi } from '@erp/db';
import type { CollectAnswer, Collector } from '../collect.ts';
import { getIntakeSource, openSource, type SliceClock, SOURCE_LIMITS } from '../sources/index.ts';
import type { IntakeProject } from '../store.ts';
import { claim, stillWaits } from './claim.ts';
import { holdConnection, mayRead } from './guard.ts';
import { readObject } from './object.ts';
import {
  type ConnectedProject,
  type ConnectedSlice,
  leave,
  type OnRows,
  objectUnderWay,
  pause,
  type SliceAtWork,
} from './save.ts';
import { stateOf } from './state.ts';

export type { ConnectedSlice, OnRows } from './save.ts';

/**
 * The time of a slice, everything in it counted. A source may need 12 s for one page, which the
 * `COLLECT_SLICE_MS` of the job would never leave; 5 s of the runner's 20 are left to save.
 */
export const CONNECTED_SLICE_MS = SOURCE_LIMITS.sliceMs;

export interface ConnectedCollectorOptions {
  /** The real one by default (tests). */
  clock?: SliceClock;
  /** Default `CONNECTED_SLICE_MS` (tests). */
  budgetMs?: number;
  /** Called in the commit of every page of rows; nothing by default. */
  onRows?: OnRows;
}

const realClock: SliceClock = {
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const isConnected = (project: IntakeProject): project is ConnectedProject =>
  project.connectionId !== null && project.sourceConfig !== null;

/** Ends the run with a code, for what no later slice makes good. */
async function stop(slice: SliceAtWork, code: string): Promise<CollectAnswer> {
  await leave(slice);
  return { state: 'stopped', code };
}

/** Reads object after object until all are done or the slice is over. */
async function readObjects(slice: ConnectedSlice): Promise<CollectAnswer> {
  for (;;) {
    if (objectUnderWay(slice.state, slice.clock.now()) === null) {
      await leave(slice);
      return { state: 'done' };
    }
    const over = await holdConnection(slice);
    if (over) return over;
    // After a new sign-in another object may be the next one.
    const at = objectUnderWay(slice.state, slice.clock.now());
    const ended = at && (await readObject(slice, at));
    if (ended) return ended;
  }
}

/** Who reads the sources of the kind `connector`. */
export function connectedCollector({
  clock = realClock,
  budgetMs = CONNECTED_SLICE_MS,
  onRows = async () => {},
}: ConnectedCollectorOptions = {}): Collector {
  return async ({ ctx, run, project, progress, cursor, limits, owner }) => {
    const startedAt = clock.now().getTime();
    if (!isConnected(project)) return { state: 'stopped', code: 'source_not_available' };
    const begun: SliceAtWork = { ctx, run, project, clock, state: stateOf(progress, cursor) };
    const waiting = await stillWaits(begun);
    if (waiting) return waiting;

    if (!mayRead(owner)) return stop(begun, 'no_access');
    const { source: key, params, objects } = project.sourceConfig;
    const source = getIntakeSource(key);
    // One this build does not know: another one may.
    if (source === undefined) return pause(begun, 'connection_off');
    const runtime = await platformApi().tenant_runtime(ctx.tenantId);
    const opened = await openSource(
      ctx.db,
      { ...ctx.actor, userId: project.ownerUserId },
      { connectionId: project.connectionId, source, features: runtime?.features ?? [] },
    );
    if (!opened.ok) return pause(begun, opened.code);
    if (objects.length === 0) return stop(begun, 'nothing_chosen');

    const elsewhere = await claim(begun);
    if (elsewhere) return elsewhere;
    return readObjects({
      ...begun,
      source,
      open: opened.value,
      params: params as Record<string, string[]>,
      limits,
      budgetMs,
      startedAt,
      onRows,
      got: false,
      held: false,
      trusted: false,
    });
  };
}
