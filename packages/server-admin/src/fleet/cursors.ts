// The positions and claims of the fleet tick (track T11D, docs/design/part-11.md section 2.9,
// autobuild/steps/T11D-contract.md section 2). Every position is a row of the existing
// `platform.job_cursors (name, cursor, updated_at)`; `cursor` holds JSON text. No session advisory
// lock is taken on a pooled connection.
//
// A claim is one SQL statement whose row lock decides who wins: the claimer reads the row, works
// out the next value, and writes it with a compare-and-set (`update … where name = $1 and cursor
// is not distinct from $old`, or `insert … on conflict do nothing` for a missing row). Of two
// processes that read the same value, the second waits on the first one's row lock, finds the
// value changed and writes nothing; it reads again and decides on the new value. So two
// processes never take the same slot, page or lease.
//
// A cursor value that cannot be read (not JSON, not an object, a field of the wrong kind) is
// treated as empty: the claim starts afresh, never fails.

import type { SqlRunner } from '@erp/db';
import { type AuthDb, authDb } from '@erp/db';

/** The connection a claim runs on; default `authDb('admin')` (tests pass their own). */
export interface CursorDbOption {
  db?: SqlRunner | AuthDb;
}

/** How many times a claim reads again after losing its compare-and-set to another process. */
export const CLAIM_ATTEMPTS = 8;

type Json = Record<string, unknown>;

const dbOf = (opts?: CursorDbOption): SqlRunner => opts?.db ?? authDb('admin');

/** The JSON object of a cursor text; null for anything that is not one (start afresh). */
export function readCursorObject(text: string | null | undefined): Json | null {
  if (typeof text !== 'string' || text === '') return null;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Json)
      : null;
  } catch {
    return null;
  }
}

/** The text of cursor `name`; undefined when it has no row. */
async function readRaw(db: SqlRunner, name: string): Promise<string | null | undefined> {
  const rows = await db.query<{ cursor: string | null }>(
    'select cursor from platform.job_cursors where name = $1',
    [name],
  );
  return rows.length === 0 ? undefined : (rows[0]?.cursor ?? null);
}

/** The JSON object cursor `name` holds; null when it has no row or cannot be read. */
export async function readCursor(name: string, opts?: CursorDbOption): Promise<Json | null> {
  return readCursorObject(await readRaw(dbOf(opts), name));
}

/** The cursor of the work `name` on one tenant database (T12H): each database has its own. */
export const databaseCursor = (name: string, databaseId: string): string => `${name}:${databaseId}`;

/** What the cursors `names` hold, in one statement; absent: no row, or a value that cannot be read. */
export async function readCursors(
  names: readonly string[],
  opts?: CursorDbOption,
): Promise<Map<string, Json>> {
  const rows = await dbOf(opts).query<{ name: string; cursor: string | null }>(
    'select name, cursor from platform.job_cursors where name = any($1::text[])',
    [[...names]],
  );
  return new Map(
    rows.flatMap((row): [string, Json][] => {
      const value = readCursorObject(row.cursor);
      return value ? [[row.name, value]] : [];
    }),
  );
}

/**
 * Moves cursor `name` from the value it holds to `next(old)` in one statement, only if no other
 * process changed it in between; `next` answering null leaves it as it is. Resolves to the value
 * written and the value it replaced, or null when nothing was written. A lost compare-and-set
 * reads again (at most `CLAIM_ATTEMPTS` times; then it gives up and answers null).
 */
export async function updateCursor<T extends Json>(
  name: string,
  next: (old: Json | null) => T | null | Promise<T | null>,
  opts?: CursorDbOption,
): Promise<{ value: T; old: Json | null } | null> {
  const db = dbOf(opts);
  for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt++) {
    const raw = await readRaw(db, name);
    const old = readCursorObject(raw);
    const value = await next(old);
    if (value === null) return null;
    const text = JSON.stringify(value);
    const written =
      raw === undefined
        ? await db.query(
            `insert into platform.job_cursors (name, cursor, updated_at) values ($1, $2, now())
             on conflict (name) do nothing returning name`,
            [name, text],
          )
        : await db.query(
            `update platform.job_cursors set cursor = $2, updated_at = now()
              where name = $1 and cursor is not distinct from $3 returning name`,
            [name, text, raw],
          );
    if (written.length === 1) return { value, old };
  }
  return null;
}

/**
 * True only for the one caller that moves cursor `name` to `slot` (an hour `2026-12-17T14`, a day
 * `2026-12-17`, the start of an interval). A cursor already at `slot` or later answers false.
 * Slots of one cursor have one form, so they compare as text. The cursor is `{"slot": "<slot>"}`.
 */
export async function claimSlot(
  name: string,
  slot: string,
  opts?: CursorDbOption,
): Promise<boolean> {
  const claimed = await updateCursor(name, (old) => (slotDue(old, slot) ? { slot } : null), opts);
  return claimed !== null;
}

/** Whether the cursor that holds `old` is still before `slot`. */
export const slotDue = (old: Json | null | undefined, slot: string): boolean =>
  typeof old?.slot !== 'string' || old.slot < slot;

/**
 * Gives `slot` of cursor `name` back: whoever claimed it could not do the work, and another host may.
 * Nothing happens when the cursor stands at another slot by now.
 */
export async function giveBackSlot(
  name: string,
  slot: string,
  opts?: CursorDbOption,
): Promise<void> {
  await updateCursor(name, (old) => (old?.slot === slot ? { slot: '' } : null), opts);
}

/** The state of a page walk: `{"start": <pass start>, "after": <last id or null>, "done": bool}`. */
export interface PageState extends Json {
  start: string;
  after: string | null;
  done: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pageStateOf(old: Json | null): PageState | null {
  if (!old) return null;
  const { start, after, done } = old;
  if (typeof start !== 'string' || !Number.isFinite(Date.parse(start))) return null;
  if (!(after === null || (typeof after === 'string' && UUID.test(after)))) return null;
  if (typeof done !== 'boolean') return null;
  return { start, after, done };
}

/**
 * Where the pass of a page walk stands whose cursor holds `old`: the pass that is under way, a new
 * one when `everySeconds` have gone by since the start of the last, else null (nothing is due).
 */
export function duePass(old: Json | null, now: Date, everySeconds: number): PageState | null {
  const state = pageStateOf(old);
  if (state && !state.done) return state;
  if (state && now.getTime() < Date.parse(state.start) + everySeconds * 1000) return null;
  return { start: now.toISOString(), after: null, done: false };
}

export interface ClaimPageOptions extends CursorDbOption {
  now: Date;
  /** A pass starts when this many seconds have gone by since the start of the previous one. */
  everySeconds: number;
  pageSize: number;
  /** Walk only the tenants of this tenant database. */
  databaseId?: string;
  /** Seam: walk only these tenants. */
  tenantIds?: readonly string[];
}

/**
 * The next page of active tenant ids (ordered by id, read on `tenants_status_id_idx`, those of one
 * database on `tenants_database_idx`), moving cursor `name` past it in the same claim; null when the
 * pass is finished and the next one is not due. A pass starts when `everySeconds` have gone by since the start of the previous one; it ends
 * when a claim finds no tenant after the cursor.
 */
export async function claimPage(name: string, opts: ClaimPageOptions): Promise<string[] | null> {
  const db = dbOf(opts);
  const size = Math.max(1, Math.floor(opts.pageSize));
  const only = opts.tenantIds ? [...opts.tenantIds] : null;
  let page: string[] = [];
  const claimed = await updateCursor<PageState>(
    name,
    async (old) => {
      const from = duePass(old, opts.now, opts.everySeconds);
      if (from === null) return null;
      // Read for each attempt; only the attempt whose write wins hands its page out.
      page = await pageFor(db, from.after, size, only, opts.databaseId ?? null);
      return page.length === 0
        ? { start: from.start, after: from.after, done: true }
        : { start: from.start, after: page[page.length - 1] ?? null, done: false };
    },
    opts,
  );
  if (!claimed || claimed.value.done) return null;
  return page;
}

async function pageFor(
  db: SqlRunner,
  after: string | null,
  size: number,
  only: string[] | null,
  databaseId: string | null,
): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select id::text as id from platform.tenants
      where status = 'active' and ($1::uuid is null or id > $1::uuid)
        and ($3::uuid[] is null or id = any($3::uuid[]))
        ${databaseId === null ? '' : 'and database_id = $4'}
      order by status, id limit $2`,
    databaseId === null ? [after, size, only] : [after, size, only, databaseId],
  );
  return rows.map((r) => r.id);
}

/** The holder of a lease and the end of its time: `{"holder": <id or null>, "until": <iso>}`. */
interface LeaseState extends Json {
  holder: string | null;
  until: string | null;
}

/**
 * Takes the lease `name` for `holder` when it is free or its time ran out (or `holder` already
 * has it: the time is renewed), in one statement; true when taken.
 */
export async function takeLease(
  name: string,
  holder: string,
  opts: CursorDbOption & { now: Date; seconds: number },
): Promise<boolean> {
  const until = new Date(opts.now.getTime() + opts.seconds * 1000).toISOString();
  const taken = await updateCursor<LeaseState>(
    name,
    (old) => {
      const current = typeof old?.holder === 'string' ? old.holder : null;
      const end = typeof old?.until === 'string' ? Date.parse(old.until) : Number.NaN;
      const held = current !== null && Number.isFinite(end) && end > opts.now.getTime();
      return held && current !== holder ? null : { holder, until };
    },
    opts,
  );
  return taken !== null;
}

/** Releases the lease `name` when `holder` has it, in one statement; true when released. */
export async function releaseLease(
  name: string,
  holder: string,
  opts?: CursorDbOption,
): Promise<boolean> {
  const released = await updateCursor<LeaseState>(
    name,
    (old) => (old?.holder === holder ? { holder: null, until: null } : null),
    opts,
  );
  return released !== null;
}
