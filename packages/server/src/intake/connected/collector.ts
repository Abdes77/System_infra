// Reads a connected project (docs/design/part-40-sources.md section 5; autobuild/SPEC.md Q40.337,
// Q40.339): one slice of at most 15 seconds a call. In every slice, in this order: a wait that is not
// over, the person, the keys and the connection, the place on the connection (claim.ts), the account
// (guard.ts), and then the lists (lists.ts) and the objects (object.ts) one after the other. Everything
// is saved by save.ts.
//
// What the vendor or a limit stops is judged by outcome.ts. An error of ours is thrown: the job tries
// again, and the last attempt ends the run (`workOnRun`); a page that cannot be saved three times in a
// row ends it before that. The last word is the job's: `done` comes with `confirm`, and is taken back
// when a table that was finished is out of date by then.
import { platformApi, type TenantWriteTx } from '@erp/db';
import type { CollectAnswer, Collector } from '../collect.ts';
import { getIntakeSource, openSource, type SliceClock, SOURCE_LIMITS } from '../sources/index.ts';
import type { IntakeProject } from '../store.ts';
import { claim, stillWaits } from './claim.ts';
import { holdConnection, mayRead, paceMs } from './guard.ts';
import { firstPlaceOfList, nextList, onListPage, readList } from './lists.ts';
import { readObject } from './object.ts';
import { verdictOf } from './outcome.ts';
import {
  type ConnectedProject,
  type ConnectedSlice,
  ConnectionChanged,
  isoAfter,
  type Lists,
  notReady,
  type OnRows,
  objectUnderWay,
  owing,
  pause,
  progressOfObject,
  rest,
  SaveGivenUp,
  type SliceAtWork,
  save,
  stop,
  waitingObject,
} from './save.ts';
import { type ListPlace, type ObjectPlace, READ_MAX, stateOf } from './state.ts';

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
  /** The lists of the sources by default (lists.ts); tests bring one of their own. */
  lists?: Partial<Lists>;
}

const ownLists: Lists = { next: nextList, onPage: onListPage, maxItems: READ_MAX.listItems };

const realClock: SliceClock = {
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const isConnected = (project: IntakeProject): project is ConnectedProject =>
  project.connectionId !== null && project.sourceConfig !== null;

/** What is read next: what is under way, else a list, else an object; null when nothing is left. */
function nextPlace({
  state,
  source,
  clock,
  lists,
}: ConnectedSlice): ObjectPlace | ListPlace | null {
  if (state.place.now !== null) return state.place.now;
  const list = lists.next(source, state.progress);
  return list === null ? objectUnderWay(state, clock.now()) : firstPlaceOfList(list);
}

/** Reads on in a list. One that cannot be read is left out, and stops nothing else. */
async function readListAt(slice: ConnectedSlice, at: ListPlace): Promise<CollectAnswer | null> {
  const { list, restarts } = at;
  if (list === 'objects') throw new Error('intake: nobody asks for the list of objects in a run');
  const { params, lists, run } = slice;
  const onPage = lists.onPage(list, { projectId: run.projectId, runId: run.id });
  const read = await readList(slice, list, { params }, at, onPage, { maxItems: lists.maxItems });
  if (read.state === 'done') return null;
  if (read.state === 'again') return rest(slice);
  const { code } = read;
  if (code !== 'too_many_items' && code !== 'cursor_expired') {
    const verdict = verdictOf(code, restarts);
    if (verdict === 'pause') return pause(slice, code);
    if (verdict !== 'leave_out') throw new Error(`intake: a list stopped with ${code}`);
  }
  await save(slice, {
    action: 'run.leave_out',
    fromVendor: true,
    apply: (_tx, { progress, place }) => {
      const told = progress.lists[list] ?? { items: 0, notices: {} };
      progress.lists[list] = { ...told, state: 'left_out', code };
      place.now = null;
      place.idle = 0;
      place.notBefore = isoAfter(slice.clock.now(), paceMs(slice));
    },
  });
  slice.got = true;
  return null;
}

/**
 * Nothing is left to read. The erasure of a person puts every table out of date, finished ones too:
 * such an object is read again, counted as a restart. Else the run ends: `done` when at least one
 * object was read, else with the code of the first one left out.
 */
async function finish(slice: ConnectedSlice): Promise<CollectAnswer | null> {
  const { projectId } = slice.run;
  const { gone, tooOften } = await save(slice, {
    action: 'run.check',
    apply: async (tx, { progress, place }) => {
      const gone = await notReady(tx, projectId, progress);
      let tooOften = false;
      for (const key of gone) {
        const { restarts } = progressOfObject(progress, key);
        if (verdictOf('cursor_expired', restarts) === 'pause') tooOften = true;
        // Without its `since`: the next read of it is whole.
        progress.objects[key] = { ...waitingObject(), restarts: restarts + 1 };
      }
      if (gone.length === 0) place.claimedAt = null;
      return { gone, tooOften };
    },
  });
  if (tooOften) return pause(slice, 'cursor_expired');
  if (gone.length > 0) return null;
  const { progress } = slice.state;
  const all = progress.order.map((key) => progressOfObject(progress, key));
  if (all.some(({ state }) => state === 'done')) {
    const confirm = async (tx: TenantWriteTx) =>
      (await notReady(tx, projectId, progress)).length === 0;
    return { state: 'done', confirm };
  }
  const code = all.find(({ state }) => state === 'left_out')?.code;
  if (code === undefined) throw new Error('intake: a read without an object that was read or left');
  return { state: 'stopped', code };
}

/** Reads one thing after the other until all are done or the slice is over. */
async function readAll(slice: ConnectedSlice): Promise<CollectAnswer> {
  for (;;) {
    const next = nextPlace(slice);
    try {
      let over = next === null ? await finish(slice) : await holdConnection(slice, next);
      // After a new sign-in another object may be the next one.
      const at = next === null || over ? null : nextPlace(slice);
      if (at) over = await ('object' in at ? readObject(slice, at) : readListAt(slice, at));
      if (over) return over;
    } catch (error) {
      if (error instanceof SaveGivenUp) return { state: 'stopped', code: 'internal' };
      if (!(error instanceof ConnectionChanged)) throw error;
      // Nothing of the page was written. The next one comes after the account was asked anew.
      slice.held = false;
      slice.trusted = false;
      await save(slice, {
        action: 'run.doubt',
        apply: (_tx, { place }) => {
          place.checkedAt = null;
          place.notBefore = owing(slice, place.notBefore);
        },
      });
    }
  }
}

/** Who reads the sources of the kind `connector`. */
export function connectedCollector({
  clock = realClock,
  budgetMs = CONNECTED_SLICE_MS,
  onRows = async () => {},
  lists = {},
}: ConnectedCollectorOptions = {}): Collector {
  return async ({ ctx, run, project, progress, cursor, limits, owner }) => {
    const startedAt = clock.now().getTime();
    if (!isConnected(project)) return { state: 'stopped', code: 'source_not_available' };
    const state = stateOf(progress, cursor);
    const begun: SliceAtWork = { ctx, run, project, clock, state, tried: null };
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
    return readAll({
      ...begun,
      source,
      open: opened.value,
      params: params as Record<string, string[]>,
      limits,
      budgetMs,
      startedAt,
      onRows,
      lists: { ...ownLists, ...lists },
      got: false,
      held: false,
      trusted: false,
      told: [],
      owed: null,
    });
  };
}
