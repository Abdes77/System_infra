// The tenant databases a tick leaves out (T12H): those this process does not reach by their state and
// its addresses (`tenantReach` of `@erp/db`); another host may. Whoever claims work of a tenant
// database asks here first and does not claim what belongs to one of them, so that nothing loses an
// attempt, is marked failed or holds up the work of the other databases. The tick names them in its
// summary (`unreached`).
//
// Hourly work that opens tenant databases has a claim per database (T12HS04c): the cursor of the work
// with `:<database id>` behind it. So two hosts of which one reaches fewer databases share the work,
// and what neither of them reaches stays due.
import { type TenantReach, tenantReach } from '@erp/db';
import { answersWithin } from '@erp/jobs';
import {
  type CursorDbOption,
  claimSlot,
  databaseCursor,
  duePass,
  readCursors,
  slotDue,
} from './cursors.ts';

/** As which role this process opens a tenant database; default `tenantReach`. Seam of the ticks. */
export type ReachOf = (databaseId: string) => Promise<Pick<TenantReach, 'role'>>;

/** The reach of a caller whose databases need not exist: it claims every id it names (seams). */
export const EVERY_REACHED: ReachOf = async () => ({ role: 'ops' });

/** What a tick gives its parts: names a database that was left out. */
export type LeftOut = (databaseId: string) => void;

/** How long the question to one database may take, in milliseconds. */
const ANSWER_MS = 2_000;

/**
 * Those of `databaseIds` that are `off` here, in lower case and sorted. They are asked at once. One
 * that gives no answer in time, or an error, is not `off`: its work is taken and fails as the work of
 * a database that is away does.
 */
export async function unreachedOf(
  databaseIds: Iterable<string>,
  reachOf: ReachOf = tenantReach,
): Promise<string[]> {
  const ids = [...new Set([...databaseIds].map((id) => id.toLowerCase()))].sort();
  const off = await Promise.all(
    ids.map(async (id) => {
      try {
        return (await answersWithin(ANSWER_MS, reachOf(id))).role === 'off';
      } catch {
        return false;
      }
    }),
  );
  return ids.filter((_, i) => off[i]);
}

/** The databases a tick left out, for its summary: nothing when there is none. */
export const unreachedIn = (ids: ReadonlySet<string>): { unreached?: string[] } =>
  ids.size > 0 ? { unreached: [...ids].sort() } : {};

export interface ClaimOptions extends CursorDbOption {
  reachOf?: ReachOf | undefined;
  /** Told each database whose work is due and that this process does not reach. */
  leftOut?: LeftOut | undefined;
}

/** `databaseIds` without those that are `off` here, which `leftOut` is told. */
async function reachedOf(databaseIds: readonly string[], opts: ClaimOptions): Promise<string[]> {
  if (databaseIds.length === 0) return [];
  const off = new Set(await unreachedOf(databaseIds, opts.reachOf));
  for (const databaseId of off) opts.leftOut?.(databaseId);
  return databaseIds.filter((id) => !off.has(id.toLowerCase()));
}

/**
 * Those of `databaseIds` for which the work `name` is still due at `slot` and that this process
 * reaches, in their order. Only the ones that are due are asked. Nothing is claimed.
 */
export async function databasesDue(
  name: string,
  slot: string,
  databaseIds: readonly string[],
  opts: ClaimOptions = {},
): Promise<string[]> {
  const ids = [...new Set(databaseIds)];
  if (ids.length === 0) return [];
  const held = await readCursors(
    ids.map((id) => databaseCursor(name, id)),
    opts,
  );
  return reachedOf(
    ids.filter((id) => slotDue(held.get(databaseCursor(name, id)), slot)),
    opts,
  );
}

/** Claims `slot` of the work `name` for each of `databaseIds`: those that are now the caller's. */
export async function claimDatabases(
  name: string,
  slot: string,
  databaseIds: readonly string[],
  opts: CursorDbOption = {},
): Promise<string[]> {
  const claimed: string[] = [];
  for (const id of databaseIds) {
    if (await claimSlot(databaseCursor(name, id), slot, opts)) claimed.push(id);
  }
  return claimed;
}

/**
 * Those of `databaseIds` in which the page walk `name` has a pass to begin or to go on with and that
 * this process reaches; the one whose pass began longest ago first, so that a large database never
 * keeps the others waiting pass after pass.
 */
export async function passesDue(
  name: string,
  databaseIds: readonly string[],
  opts: ClaimOptions & { now: Date; everySeconds: number },
): Promise<string[]> {
  const held = await readCursors(
    databaseIds.map((id) => databaseCursor(name, id)),
    opts,
  );
  const due = databaseIds.flatMap((id) => {
    const old = held.get(databaseCursor(name, id)) ?? null;
    if (duePass(old, opts.now, opts.everySeconds) === null) return [];
    return [{ id, began: typeof old?.start === 'string' ? old.start : '' }];
  });
  due.sort((x, y) => (x.began < y.began ? -1 : x.began > y.began ? 1 : 0));
  return reachedOf(
    due.map(({ id }) => id),
    opts,
  );
}
