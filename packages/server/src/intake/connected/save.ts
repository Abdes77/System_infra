// What a slice of a read holds, and its one way to write (autobuild/SPEC.md Q40.337, Q40.339): rows
// and place in one commit, or neither. Every commit locks the project first and then asks whether the
// place in the database is still the one this slice read (`rev`): of two jobs of one run only one ever
// saves. A commit that keeps something the vendor said also asks whether the connection is still the
// one whose account was asked for. Lock order: the project, then the connection.
//
// Audit entries and events hold ids, numbers and codes; the key of an object is the vendor's word and
// is told by its place in `order`.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import type { JobContext } from '@erp/jobs';
import { type ConnectionRow, connectionPin, lockConnection } from '../../connectors/store.ts';
import { type CollectAnswer, commitInSlice } from '../collect.ts';
import type { IntakeSource, OpenSource, SliceClock, SourcePage } from '../sources/index.ts';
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
import {
  type Binding,
  jsonOf,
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

/** What every slice has, before the connection is opened. */
export interface SliceAtWork {
  readonly ctx: JobContext;
  readonly run: IntakeRun;
  project: ConnectedProject;
  readonly clock: SliceClock;
  /** As last read or saved by this slice; only `save` puts another one here. */
  state: ReadStateOfRun;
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
  /** A page was saved or the vendor refused: the slice does not count as an idle one. */
  got: boolean;
  /** The connection was compared with `binding` in this slice. */
  held: boolean;
  /** A page was saved since then, so the account need not be asked again for its age. */
  trusted: boolean;
}

export const usedMs = (slice: ConnectedSlice): number =>
  slice.clock.now().getTime() - slice.startedAt;

export const isoAfter = (now: Date, ms: number): string =>
  new Date(now.getTime() + ms).toISOString();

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

/** Commits a change of the state with what belongs to it, both or neither. */
export async function save<T>(slice: SliceAtWork, write: Write<T>): Promise<T> {
  const { ctx, run } = slice;
  const at = { projectId: run.projectId, runId: run.id };
  const { result, state } = await commitInSlice(ctx, {
    ...change(ctx.actor, write.action, 'run', run.id),
    authorize: async () => {},
    apply: async (tx) => {
      await touchStaging(tx, at.projectId, at.runId);
      await refuseOvertaken(tx, slice);
      if (write.fromVendor) await refuseOtherConnection(tx, slice);
      const last = jsonOf(slice.state);
      const draft = stateOf(last.progress, last.cursor);
      const result = await write.apply(tx, draft);
      draft.place.rev += 1;
      const { progress, cursor } = jsonOf(draft);
      await saveProgress(tx, { ...at, progress });
      await saveCursor(tx, { ...at, cursor });
      return { result, state: draft };
    },
    audit: ({ state: { place, progress } }) => ({
      ...at,
      rev: place.rev,
      ...(place.now !== null &&
        'object' in place.now && {
          object: progress.order.indexOf(place.now.object) + 1,
          page: place.now.seq,
        }),
    }),
    events: () => [runChanged(at.projectId, at.runId, 'running')],
  });
  slice.state = state;
  return result;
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

/** Every table of the project but those of `kept` is out of date: in no plan, and swept away. */
export async function markStale(
  tx: TenantWriteTx,
  projectId: string,
  kept: readonly string[],
): Promise<void> {
  await tx.query(
    `update tenant.intake_objects set state = 'stale'
      where tenant_id = $1::uuid and project_id = $2::uuid and state <> 'stale'
        and not (object_key = any($3::text[]))`,
    [tx.tenantId, projectId, kept],
  );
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

/** Saves a page of rows with the place after it. */
export function savePage(
  slice: ConnectedSlice,
  page: SourcePage,
  read: NonNullable<ObjectPlace['read']>,
): Promise<void> {
  const { projectId, id: runId } = slice.run;
  return save(slice, {
    action: 'run.page',
    fromVendor: true,
    apply: async (tx, draft) => {
      const at = placeOfObject(draft);
      const { object } = at;
      await refuseEmptied(tx, projectId, at);
      if (page.ids.length > 0) {
        const staged = await stagePage(tx, {
          projectId,
          runId,
          objectKey: object,
          table: page.table,
          readIds: page.ids,
          changedAt: page.changedAt,
          limits: slice.limits,
        });
        if ('refused' in staged) throw new PageRefused(staged.refused);
        at.staged = staged.rows;
      }
      await slice.onRows(tx, { object, page });
      at.read = read;
      at.part = read.done ? 'end' : 'rows';
      at.seq += 1;
      const told = progressOfObject(draft.progress, object);
      told.rows = at.staged;
      told.notices = noticed(told.notices, page.notices);
      draft.place.idle = 0;
      draft.place.notBefore = read.notBefore;
    },
  });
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
      // An id that came twice is one row, the later one.
      const count = (at.read?.rows ?? staged) - staged;
      told.notices = noticed(told.notices, [{ code: 'rows_repeated', count }]);
      draft.place.now = null;
    },
  });
}

// ---------- how a slice ends ----------

/** The answer `again` when the vendor may be asked, in parts of at most `READ_MAX.waitSeconds`. */
export function againWhen({ state, clock }: SliceAtWork): CollectAnswer {
  const { notBefore } = state.place;
  const leftMs = notBefore === null ? 0 : Date.parse(notBefore) - clock.now().getTime();
  const seconds = Math.max(0, Math.ceil(leftMs / 1_000));
  return { state: 'again', afterSeconds: Math.min(seconds, READ_MAX.waitSeconds) };
}

/**
 * Pauses the run with a code; `edit` is saved with it. It gives its place on the connection back, and
 * whoever goes on later waits from the beginning.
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
      Object.assign(place, { claimedAt: null, waits: 0, paused: true, notBefore: null });
      if (place.now !== null) {
        Object.assign(place.now.asking, { tries: 0, firstRefusedAt: null, notBefore: null });
      }
      edit?.(draft);
    },
  });
  return { state: 'paused', code };
}

/** Gives the place on the connection back before the run ends. */
export async function leave(slice: SliceAtWork): Promise<void> {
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
