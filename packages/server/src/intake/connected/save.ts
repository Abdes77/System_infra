// What a slice of a read holds, and its one way to write (autobuild/SPEC.md Q40.337, Q40.339): rows
// and place in one commit, or neither. Every commit locks the project first and then asks whether the
// place in the database is still the one this slice read (`rev`): of two jobs of one run only one ever
// saves. A commit that keeps something the vendor said also asks whether the connection is still the
// one whose account was asked for. Lock order: the project, then the connection.
//
// A commit that fails for no reason we know is counted by `kept`, in a commit of its own: the third in
// a row ends the run, and one that was made, of which only the answer was lost, is none.
//
// Audit entries and events hold ids, numbers and codes; the key of an object is the vendor's word and
// is told by its place in `order`.
import { isDeepStrictEqual } from 'node:util';
import { type JsonObject, TenantBusyError, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import type { JobContext } from '@erp/jobs';
import { type ConnectionRow, connectionPin, lockConnection } from '../../connectors/store.ts';
import { type CollectAnswer, commitInSlice } from '../collect.ts';
import type {
  IntakeSource,
  OpenSource,
  SliceClock,
  SourceNotice,
  SourcePage,
} from '../sources/index.ts';
import { endObject, stagePage } from '../stage.ts';
import {
  change,
  IntakeConflictError,
  type IntakeProject,
  type IntakeRun,
  runChanged,
  type SourceConfig,
  saveCursor,
  saveProgress,
  touchStaging,
} from '../store.ts';
import { firstAsking } from './ask.ts';
import { forgetGone, noteGone, notGone, unstage } from './gone.ts';
import type { nextList, onListPage } from './lists.ts';
import {
  type Binding,
  jsonOf,
  keepSince,
  type ListPlace,
  noticed,
  type ObjectPlace,
  type ObjectProgress,
  READ_MAX,
  type ReadProgress,
  type ReadStateOfRun,
  stateOf,
} from './state.ts';

// ---------- a slice ----------

export type ConnectedProject = IntakeProject & { connectionId: string; sourceConfig: SourceConfig };

/** Called in the commit of a page, after its rows were staged. */
export type OnRows = (
  tx: TenantWriteTx,
  page: { object: string; page: SourcePage },
) => Promise<void>;

/** Which lists a read asks for beside its objects, and what becomes of their pages (lists.ts). */
export interface Lists {
  next: typeof nextList;
  onPage: typeof onListPage;
  maxItems: number;
}

/** What every slice has, before the connection is opened. */
export interface SliceAtWork {
  readonly ctx: JobContext;
  readonly run: IntakeRun;
  project: ConnectedProject;
  readonly clock: SliceClock;
  /** As last read or saved by this slice; only `save` and `kept` put another one here. */
  state: ReadStateOfRun;
  /** What the last commit of `save` tried to write; null when it never came to that. */
  tried: ReadStateOfRun | null;
}

export interface ConnectedSlice extends SliceAtWork {
  readonly source: IntakeSource;
  readonly open: OpenSource;
  readonly params: Record<string, string[]>;
  readonly limits: Readonly<Record<string, number>>;
  readonly budgetMs: number;
  /** When the slice began, in milliseconds of `clock`. */
  readonly startedAt: number;
  readonly onRows: OnRows;
  readonly lists: Lists;
  /** A page was saved or the vendor refused: the slice does not count as an idle one. */
  got: boolean;
  /** The connection was compared with `binding` in this slice. */
  held: boolean;
  /** A page was saved since then, so the account need not be asked again for its age. */
  trusted: boolean;
  /** What the hook of a list has to say beside its page, told in the same commit (lists.ts). */
  told: SourceNotice[];
  /** Until when the vendor is to be left alone after the last page that was not saved (`owing`). */
  owed: string | null;
}

export const usedMs = (slice: ConnectedSlice): number =>
  slice.clock.now().getTime() - slice.startedAt;

export const isoAfter = (now: Date, ms: number): string =>
  new Date(now.getTime() + ms).toISOString();

/** The later of `time` and the wait that came with a page that was not saved: it holds all the same. */
export function owing<T extends string | null>({ owed }: ConnectedSlice, time: T): T | string {
  // Times of one form (`time` of state.ts) compare as texts.
  return owed !== null && (time === null || owed > time) ? owed : time;
}

// ---------- why a commit wrote nothing ----------

/** Another job of the run saved meanwhile. `workOnRun` ends quietly, and that job goes on. */
export class Overtaken extends IntakeConflictError {
  constructor() {
    super('run_ended');
    this.name = 'Overtaken';
  }
}

/** Somebody edited the connection or signed in since its account was asked for. */
export class ConnectionChanged extends Error {
  constructor() {
    super('the connection changed while it was read');
    this.name = 'ConnectionChanged';
  }
}

/** The page would go past a limit of the workspace. */
export class PageRefused extends Error {
  constructor(readonly code: 'too_many_rows' | 'too_many_bytes') {
    super(`a page was refused: ${code}`);
    this.name = 'PageRefused';
  }
}

/** A page could not be saved `READ_MAX.saveFailures` times in a row; the run ends as `internal`. */
export class SaveGivenUp extends Error {
  constructor(cause: unknown) {
    super('a page could not be saved, time after time', { cause });
    this.name = 'SaveGivenUp';
  }
}

/** The table is not as our last commit left it, `stale` or with another number of rows. */
export const isEmptied = (error: unknown): boolean =>
  error instanceof IntakeConflictError && error.reason.startsWith('object_');

/** Reasons for which nothing was written, and which say nothing about the page itself. */
const isKnown = (error: unknown): boolean =>
  (error instanceof IntakeConflictError && error.reason === 'run_ended') ||
  error instanceof ConnectionChanged ||
  error instanceof TenantBusyError ||
  error instanceof PageRefused ||
  isEmptied(error);

// ---------- the questions of a commit ----------

/** `Overtaken` unless the place in the database is the one this slice knows. */
export async function refuseOvertaken(
  tx: TenantReadTx | TenantWriteTx,
  { run, state }: SliceAtWork,
): Promise<void> {
  const [now] = await tx.query<{ rev: number }>(
    `select coalesce((cursor->>'rev')::float8, 0) as rev from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, run.id],
  );
  if (now?.rev !== state.place.rev) throw new Overtaken();
}

/** The connection as `binding` keeps it, but for the account; null when it cannot be used. */
export async function boundTo(
  tx: TenantReadTx | TenantWriteTx,
  row: ConnectionRow | null,
): Promise<Omit<Binding, 'account'> | null> {
  if (row === null || row.status !== 'active') return null;
  const [oauth] = await tx.query<{ at: Date | string | null }>(
    `select connected_at as at from tenant.integration_oauth
      where tenant_id = $1::uuid and connection_id = $2::uuid`,
    [tx.tenantId, row.id],
  );
  const at = oauth?.at ?? null;
  return {
    connector: row.connector,
    host: row.host,
    pin: connectionPin(row),
    connectedAt: at === null ? null : new Date(at).toISOString(),
  };
}

export const isSameConnection = (
  a: Omit<Binding, 'account'> | null,
  b: Omit<Binding, 'account'> | null,
): boolean =>
  a !== null &&
  b !== null &&
  a.connector === b.connector &&
  a.host === b.host &&
  a.pin === b.pin &&
  a.connectedAt === b.connectedAt;

/**
 * `ConnectionChanged` unless the connection is the one of `binding`, which it then stays until the
 * commit is over. The time of the sign-in is read after the lock was given: a statement that waited
 * for the lock itself would still see the sign-in from before.
 */
async function refuseOtherConnection(tx: TenantWriteTx, slice: SliceAtWork): Promise<void> {
  const row = await lockConnection(tx, slice.project.connectionId, 'key share');
  if (!isSameConnection(slice.state.place.binding, await boundTo(tx, row))) {
    throw new ConnectionChanged();
  }
}

// ---------- the commit ----------

export interface Write<T> {
  /** Of the audit entry, without `intake.`. */
  action: string;
  /** What is saved came from the vendor: the connection has to be the one that was asked. */
  fromVendor?: boolean;
  /** Changes the draft of the state, which is saved after it, and writes what belongs to it. */
  apply: (tx: TenantWriteTx, draft: ReadStateOfRun) => Promise<T> | T;
}

/**
 * One commit on the state of the run, with the project locked and the run still active. `make`
 * answers the state as it stands after it; what the commit saved is known to the slice from then on.
 */
async function commitState<T>(
  slice: SliceAtWork,
  action: string,
  make: (tx: TenantWriteTx) => Promise<{ result: T; state: ReadStateOfRun }>,
): Promise<T> {
  const { ctx, run } = slice;
  const at = { projectId: run.projectId, runId: run.id };
  const { result, state } = await commitInSlice(ctx, {
    ...change(ctx.actor, action, 'run', run.id),
    authorize: async () => {},
    apply: async (tx) => {
      await touchStaging(tx, at.projectId, at.runId);
      return make(tx);
    },
    audit: ({ state: { place, progress } }) => ({
      ...at,
      rev: place.rev,
      ...(place.now !== null && {
        ...('object' in place.now
          ? { object: progress.order.indexOf(place.now.object) + 1 }
          : { list: place.now.list }),
        page: place.now.seq,
        ...(place.now.failures > 0 && { failures: place.now.failures }),
      }),
    }),
    events: () => [runChanged(at.projectId, at.runId, 'running')],
  });
  slice.state = state;
  return result;
}

/** A state as it reads back from the database, to change it or to compare it. */
function copyOf(state: ReadStateOfRun): ReadStateOfRun {
  const { progress, cursor } = jsonOf(state);
  return stateOf(progress, cursor);
}

/** Writes the draft, as the next one after the place that was read. */
async function writeState(
  tx: TenantWriteTx,
  { run }: SliceAtWork,
  draft: ReadStateOfRun,
): Promise<void> {
  const at = { projectId: run.projectId, runId: run.id };
  const { progress, cursor } = jsonOf(draft);
  await saveProgress(tx, { ...at, progress });
  await saveCursor(tx, { ...at, cursor });
}

/**
 * Whatever starts an object again sets what it counted as gone to 0. Here, and nowhere else, the
 * pages of ids go with it, so that none of an earlier try is ever believed. When rows took out the
 * last id, the pages that go are empty.
 */
async function forgetStartedAgain(
  tx: TenantWriteTx,
  { run, state }: SliceAtWork,
  draft: ReadStateOfRun,
): Promise<void> {
  const again = Object.entries(state.progress.objects)
    .filter(([key, { gone }]) => gone > 0 && !draft.progress.objects[key]?.gone)
    .map(([key]) => key);
  if (again.length > 0) {
    await forgetGone(tx, { projectId: run.projectId, runId: run.id }, again);
  }
}

/** Commits a change of the state with what belongs to it, both or neither. */
export function save<T>(slice: SliceAtWork, write: Write<T>): Promise<T> {
  slice.tried = null;
  return commitState(slice, write.action, async (tx) => {
    await refuseOvertaken(tx, slice);
    if (write.fromVendor) await refuseOtherConnection(tx, slice);
    const draft = copyOf(slice.state);
    const result = await write.apply(tx, draft);
    await forgetStartedAgain(tx, slice, draft);
    draft.place.rev += 1;
    slice.tried = draft;
    await writeState(tx, slice, draft);
    return { result, state: draft };
  });
}

/**
 * Does `work`, the commit of one page or of the end of an object; `at` is the place of a list whose
 * first page it is, which is not saved yet. When it fails for no reason we know, the place is read
 * again with the project locked:
 * - it is the one the commit tried to save: only its answer was lost, and the read goes on;
 * - it is the one from before: the failure is counted there, with nothing of the page but how long
 *   the vendor is to be left alone (`notBefore`), and the error is thrown on, so that the runner
 *   leaves a while before the next try; the third in a row is `SaveGivenUp`;
 * - it is any other: another job of the run saved meanwhile (`Overtaken`).
 */
export async function kept(
  slice: ConnectedSlice,
  at: ObjectPlace | ListPlace,
  notBefore: string | null,
  work: () => Promise<void>,
): Promise<void> {
  try {
    return await work();
  } catch (error) {
    slice.owed = notBefore;
    // Cut off, or a reason of its own: nothing is counted.
    if (slice.ctx.signal.aborted || isKnown(error)) throw error;
    const { tried } = slice;
    const failures = await commitState(slice, 'run.not_saved', async (tx) => {
      const [run] = await tx.query<{ progress: JsonObject; cursor: JsonObject }>(
        `select progress, cursor from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, slice.run.id],
      );
      const now = run && stateOf(run.progress, run.cursor);
      if (tried !== null && isDeepStrictEqual(now, copyOf(tried))) {
        return { result: 0, state: tried };
      }
      const draft = copyOf(slice.state);
      if (!isDeepStrictEqual(now, draft)) throw new Overtaken();
      const { place } = draft;
      const under = place.now ?? at;
      const n = under.failures + 1;
      place.now = { ...under, failures: n };
      place.notBefore = notBefore;
      if (n >= READ_MAX.saveFailures) place.claimedAt = null;
      place.rev += 1;
      await writeState(tx, slice, draft);
      return { result: n, state: draft };
    });
    if (failures === 0) return;
    throw failures >= READ_MAX.saveFailures ? new SaveGivenUp(error) : error;
  }
}

// ---------- the parts of the state ----------

export const waitingObject = (): ObjectProgress => ({
  state: 'waiting',
  rows: 0,
  gone: 0,
  restarts: 0,
  notices: {},
});

export function progressOfObject({ objects }: ReadProgress, object: string): ObjectProgress {
  const one = Object.hasOwn(objects, object) ? objects[object] : undefined;
  if (one === undefined) throw new Error('intake: an object that is not in the order of the read');
  return one;
}

/** Where the read of an object begins. */
export const firstPlaceOf = (object: string, now: Date): ObjectPlace => ({
  object,
  part: 'fields',
  startedAt: now.toISOString(),
  from: null,
  asking: firstAsking,
  read: null,
  size: null,
  staged: 0,
  failures: 0,
  seq: 0,
});

/** The object that is read, or the next one that waits; null when every object is done. */
export function objectUnderWay({ progress, place }: ReadStateOfRun, now: Date): ObjectPlace | null {
  if (place.now !== null && 'object' in place.now) return place.now;
  const next = progress.order.find((key) => progress.objects[key]?.state === 'waiting');
  return next === undefined ? null : firstPlaceOf(next, now);
}

/** The object under way in a draft that is about to be saved. */
export function placeOfObject({ place }: ReadStateOfRun): ObjectPlace {
  if (place.now === null || !('object' in place.now)) {
    throw new Error('intake: no object is being read');
  }
  return place.now;
}

// ---------- staged tables ----------

/** Every table of the project but those of `but` is out of date: in no plan, and swept away. */
export async function markStale(
  tx: TenantWriteTx,
  projectId: string,
  but: readonly string[],
): Promise<void> {
  await tx.query(
    `update tenant.intake_objects set state = 'stale'
      where tenant_id = $1::uuid and project_id = $2::uuid and state <> 'stale'
        and not (object_key = any($3::text[]))`,
    [tx.tenantId, projectId, but],
  );
}

/** The objects that are done and have no `ready` table any more, in their order. */
export async function notReady(
  tx: TenantReadTx | TenantWriteTx,
  projectId: string,
  { order, objects }: ReadProgress,
): Promise<string[]> {
  const done = order.filter((key) => objects[key]?.state === 'done');
  const ready = await tx.query<{ key: string }>(
    `select object_key as key from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready'
        and object_key = any($3::text[])`,
    [tx.tenantId, projectId, done],
  );
  const there = new Set(ready.map(({ key }) => key));
  return done.filter((key) => !there.has(key));
}

/**
 * `object_stale` unless the table is as our last commit left it. `beginObject` of another job and the
 * erasure of a person empty it beside our commits. Asked before anything is staged: a page as large
 * as those that are gone would make up their number.
 */
async function refuseEmptied(
  tx: TenantWriteTx,
  projectId: string,
  { object, staged }: ObjectPlace,
): Promise<void> {
  const [table] = await tx.query<{ state: string; rows: number }>(
    `select state, rows from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and object_key = $3`,
    [tx.tenantId, projectId, object],
  );
  if (table?.state !== 'staging' || table.rows !== staged) {
    throw new IntakeConflictError('object_stale');
  }
}

/** Whether the row stood like this already at the time the read of changes asks from. */
export const isOlder = ({ from }: ObjectPlace, changedAt: string | null): boolean =>
  // Times of one form (`isoTime`, `time` of state.ts) compare as texts.
  from !== null && changedAt !== null && changedAt < from.at;

/** The rows of the page that are staged: all, or with `onlyChanged` those that are not older. */
function stagedOf(
  { table, ids, changedAt }: SourcePage,
  at: ObjectPlace,
  onlyChanged: boolean,
): Pick<SourcePage, 'table' | 'ids' | 'changedAt'> {
  if (!onlyChanged) return { table, ids, changedAt };
  const is = (_: unknown, i: number): boolean => !isOlder(at, changedAt[i] ?? null);
  return {
    table: { ...table, rows: table.rows.filter(is) },
    ids: ids.filter(is),
    changedAt: changedAt.filter(is),
  };
}

/**
 * Saves a page of rows with the place after it. Of a row and a deletion of one id the later one
 * counts, and in one page the row, one that is not staged (`onlyChanged`) included: it is there.
 */
export function savePage(
  slice: ConnectedSlice,
  page: SourcePage,
  read: NonNullable<ObjectPlace['read']>,
  onlyChanged: boolean,
): Promise<void> {
  const { projectId, id: runId } = slice.run;
  return save(slice, {
    action: 'run.page',
    fromVendor: true,
    apply: async (tx, draft) => {
      const at = placeOfObject(draft);
      const { object } = at;
      const told = progressOfObject(draft.progress, object);
      const here = { projectId, runId, object };
      await refuseEmptied(tx, projectId, at);
      const { table, ids, changedAt } = stagedOf(page, at, onlyChanged);
      if (ids.length > 0) {
        const staged = await stagePage(tx, {
          projectId,
          runId,
          objectKey: object,
          table,
          readIds: ids,
          changedAt,
          limits: slice.limits,
        });
        if ('refused' in staged) throw new PageRefused(staged.refused);
        // An id that came twice is one row, the later one.
        const count = ids.length - (staged.rows - at.staged);
        told.notices = noticed(told.notices, [{ code: 'rows_repeated', count }]);
        at.staged = staged.rows;
      }
      if (told.gone > 0 && page.ids.length > 0) told.gone -= await notGone(tx, here, page.ids);
      const rows = new Set(page.ids);
      const gone = (page.deleted ?? []).filter((id) => !rows.has(id));
      if (gone.length > 0) {
        at.staged -= await unstage(tx, here, gone);
        const { kept, full } = await noteGone(tx, { ...here, seq: at.seq }, gone);
        told.gone += kept;
        if (full) {
          const count = gone.length - kept;
          told.notices = noticed(told.notices, [{ code: 'deleted_not_kept', count }]);
        }
      }
      await slice.onRows(tx, { object, page });
      at.read = read;
      at.part = read.done ? 'end' : 'rows';
      at.seq += 1;
      at.failures = 0;
      told.rows = at.staged;
      told.notices = noticed(told.notices, page.notices);
      draft.place.idle = 0;
      draft.place.notBefore = read.notBefore;
    },
  });
}

/** How much earlier than its start the next read asks: two clocks differ, and a vendor may lag. */
const SINCE_EARLIER_MS = 300_000;
/**
 * With one of these the next read has to be whole: the mark is none, people were left out, or changed
 * rows may stand behind the place where a read of changes stopped, and are older than its start.
 */
const NO_SINCE = ['changes_not_kept', 'too_many_folders', 'order_unsure'];

/**
 * Keeps from where the next read of the object asks: the start of this read of it, not of the run,
 * and the mark of its last page. Nothing for an account without an id, for the next read may be that
 * of another person.
 */
function keepFrom({ progress, place }: ReadStateOfRun, at: ObjectPlace): void {
  const told = progressOfObject(progress, at.object);
  const account = place.binding?.account ?? null;
  if (account === null || NO_SINCE.some((code) => Object.hasOwn(told.notices, code))) return;
  const from = isoAfter(new Date(at.startedAt), -SINCE_EARLIER_MS);
  if (!keepSince(progress, at.object, { at: from, mark: at.read?.mark ?? null, account })) {
    told.notices = noticed(told.notices, [{ code: 'mark_not_kept', count: 1 }]);
  }
}

/** Ends the object under way: its table is `ready`, and the next object has its turn. */
export function saveEnd(slice: ConnectedSlice): Promise<void> {
  const { projectId } = slice.run;
  return save(slice, {
    action: 'run.object',
    fromVendor: true,
    apply: async (tx, draft) => {
      const at = placeOfObject(draft);
      const { object, staged } = at;
      await refuseEmptied(tx, projectId, at);
      const { state } = await endObject(tx, { projectId, objectKey: object });
      if (state !== 'ready') throw new IntakeConflictError('object_stale');
      const told = progressOfObject(draft.progress, object);
      told.state = 'done';
      told.rows = staged;
      keepFrom(draft, at);
      draft.place.now = null;
    },
  });
}

// ---------- how a slice ends ----------

type Again = Extract<CollectAnswer, { state: 'again' }>;

/** The answer `again` when the vendor may be asked, in parts of at most `READ_MAX.waitSeconds`. */
export function againWhen({ state, clock }: SliceAtWork): Again {
  const { notBefore } = state.place;
  const leftMs = notBefore === null ? 0 : Date.parse(notBefore) - clock.now().getTime();
  const seconds = Math.max(0, Math.ceil(leftMs / 1_000));
  return { state: 'again', afterSeconds: Math.min(seconds, READ_MAX.waitSeconds) };
}

/**
 * Pauses the run with a code; `edit` is saved with it. It gives its place on the connection back. What
 * was counted goes when somebody goes on (`claim`); a wait the vendor asked for with its last page
 * stays, since it is not over because a person goes on.
 */
export async function pause(
  slice: SliceAtWork,
  code: string,
  edit?: (draft: ReadStateOfRun) => void,
): Promise<CollectAnswer> {
  await save(slice, {
    action: 'run.leave',
    apply: (_tx, draft) => {
      const { place } = draft;
      Object.assign(place, { claimedAt: null, waits: 0, paused: true });
      edit?.(draft);
    },
  });
  return { state: 'paused', code };
}

/** Ends the run with a code, for what no later slice makes good. */
export async function stop(slice: SliceAtWork, code: string): Promise<CollectAnswer> {
  await leave(slice);
  return { state: 'stopped', code };
}

/** Gives the place on the connection back before the run ends. */
async function leave(slice: SliceAtWork): Promise<void> {
  if (slice.state.place.claimedAt === null) return;
  await save(slice, {
    action: 'run.leave',
    apply: (_tx, { place }) => {
      place.claimedAt = null;
    },
  });
}

/**
 * Ends a slice that goes on later. One that got nothing counts, and too many of them in a row are a
 * pause: such a run would otherwise ask for its next slice for ever.
 */
export async function rest(slice: ConnectedSlice): Promise<CollectAnswer> {
  if (!slice.got) {
    const idle = slice.state.place.idle + 1;
    if (idle >= READ_MAX.idleSlices) return pause(slice, 'unavailable');
    await save(slice, {
      action: 'run.idle',
      apply: (_tx, { place }) => {
        place.idle = idle;
      },
    });
  }
  return againWhen(slice);
}

/** The vendor refused for now: nobody asks before `notBefore`. `edit` keeps how often it did. */
export async function waits(
  slice: ConnectedSlice,
  notBefore: string | null,
  edit: (draft: ReadStateOfRun) => void,
): Promise<CollectAnswer> {
  slice.got = true;
  await save(slice, {
    action: 'run.wait',
    apply: (_tx, draft) => {
      draft.place.idle = 0;
      draft.place.notBefore = notBefore;
      edit(draft);
    },
  });
  return againWhen(slice);
}
