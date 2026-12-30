// The versions of the code become rows, and the pointer to the version in use follows the code
// (track TSI1, docs/design/part-44.md section 5.8). A deployment that brings a new text brings a
// new version. While it runs, processes of two builds are alive and each sees its own base, so the
// pointer moves only to a base that every tick has seen for five minutes; a deployment that is
// rolled back moves it back the same way. It moves by itself only from a version that came from
// code (origin `code`, or `automations.base` names it): what staff or the improver put in use
// stays, and is carried over when a deployment changes the parts (`format`).
import { type AutomationDef, checkContent } from '@erp/automations';
import { type AuthDb, authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { baseSha256, contentSha256 } from '@erp/server';
import { staffAudit } from '../audit.ts';
import { AUTO_AUDIT } from '../credits/audit.ts';
import { fleetErrorCode } from '../fleet/budget.ts';
import {
  type AutomationRow,
  getVersion,
  insertEvent,
  insertVersion,
  lockAutomation,
  movePointer,
  type StoredVersion,
} from './store.ts';

/** How long every tick must have seen the same base before the pointer follows it. */
export const BASE_SEEN_MS = 5 * 60_000;
/** The longest wait for a row that another process holds; the next tick tries again. */
const LOCK_WAIT_MS = 5_000;

type MoveEvent = 'registered' | 'code_moved' | 'upgraded' | 'upgrade_failed';
interface Move {
  to: number;
  event: MoveEvent;
  /** Why a version could not be carried over. */
  code?: string;
}
interface Done {
  /** New versions. */
  added: number;
  /** The pointer went from one version to another. */
  moved: number;
}

/**
 * Makes the base of each definition a version and moves the pointer where it follows the code, one
 * transaction per definition. One that fails is logged and the next goes on. No definition starts
 * once `left()` is 0.
 */
export async function registerBases(
  defs: readonly AutomationDef[],
  o: { now: Date; left(): number; db?: AuthDb },
): Promise<Done> {
  const db = o.db ?? authDb('admin');
  const total: Done = { added: 0, moved: 0 };
  for (const def of defs) {
    if (o.left() <= 0) break;
    try {
      const done = await db.transaction((tx) => registerBase(tx, def, o.now));
      total.added += done.added;
      total.moved += done.moved;
    } catch (error) {
      console.error(`automations: ${def.key} not registered ${fleetErrorCode(error)}`);
    }
  }
  return total;
}

async function registerBase(tx: SqlRunner, def: AutomationDef, now: Date): Promise<Done> {
  await tx.query(`select set_config('lock_timeout', $1, true)`, [String(LOCK_WAIT_MS)]);
  const row = await lockedRow(tx, def.key);
  const since = await noteBaseSeen(
    tx,
    row,
    baseSha256({ format: def.format, content: def.base }),
    now,
  );
  const base = await insertVersion(tx, {
    key: def.key,
    parent: row.inUse,
    origin: 'code',
    format: def.format,
    content: def.base,
    state: 'ready',
    createdBy: null,
  });
  const done: Done = { added: base.existed ? 0 : 1, moved: 0 };

  if (row.inUse === null) {
    if (await isOut(tx, def)) return done;
    await move(tx, row, { to: base.number, event: 'registered' });
    await nameBase(tx, row, base.number);
    return done;
  }
  if (!base.existed) {
    await insertEvent(tx, { key: row.key, number: base.number, event: 'code_ready' });
  }
  if (now.getTime() - since.getTime() < BASE_SEEN_MS) return done;

  if (row.inUse !== base.number) {
    const inUse = await getVersion(tx, row.key, row.inUse);
    if (inUse === null) throw new Error('automations: the version in use does not exist');
    const next = await nextMove(tx, def, row, inUse, base.number);
    if (next !== null) {
      await move(tx, row, next);
      done.moved = 1;
      if (next.event === 'upgraded') await carryPrevious(tx, def, row, next.to);
    }
  }
  // Only now: until here `row.base` says whether the version in use came from code.
  await nameBase(tx, row, base.number);
  return done;
}

async function lockedRow(tx: SqlRunner, key: string): Promise<AutomationRow> {
  const there = await lockAutomation(tx, key);
  if (there !== null) return there;
  await tx.query('insert into platform.automations (key) values ($1) on conflict do nothing', [
    key,
  ]);
  const made = await lockAutomation(tx, key);
  if (made === null) throw new Error('automations: no row to lock');
  return made;
}

/**
 * Notes that this base was seen and answers since when every tick has seen it. `rev` stays: the
 * compare-and-set of staff must not fail because two builds take turns. The time never goes back
 * when another base is seen, so a tick that comes late or has a slow clock cannot make its base
 * look older than the last change; a time far ahead of `now` (a clock that ran ahead) starts anew.
 */
async function noteBaseSeen(
  tx: SqlRunner,
  row: AutomationRow,
  seen: string,
  now: Date,
): Promise<Date> {
  const before = row.baseSeenSince;
  let since = now;
  if (before !== null) {
    if (row.baseSeen !== seen) since = before > now ? before : now;
    else if (before.getTime() - now.getTime() <= BASE_SEEN_MS) return before;
  }
  await tx.query(
    `update platform.automations
        set base_seen = $2, base_seen_since = $3::timestamptz, updated_at = now()
      where key = $1`,
    [row.key, seen, since.toISOString()],
  );
  return since;
}

async function nameBase(tx: SqlRunner, row: AutomationRow, number: number): Promise<void> {
  if (row.base === number) return;
  await tx.query(
    'update platform.automations set base = $2::int, updated_at = now() where key = $1',
    [row.key, number],
  );
}

/** `returnedBases` of `platform_api.automation_state`: by the hash alone, as every process compares. */
async function isOut(tx: SqlRunner, def: AutomationDef): Promise<boolean> {
  const rows = await tx.query(
    `select number from platform.automation_versions
      where key = $1 and sha256 = $2 and (set_aside or state in ('returned', 'refused')) limit 1`,
    [def.key, contentSha256(def.base)],
  );
  return rows.length > 0;
}

/** Where the pointer goes from a version in use that is not the base; null: it stays. */
async function nextMove(
  tx: SqlRunner,
  def: AutomationDef,
  row: AutomationRow,
  inUse: StoredVersion,
  base: number,
): Promise<Move | null> {
  const toBase = async (event: MoveEvent, code?: string): Promise<Move | null> =>
    (await isOut(tx, def)) ? null : { to: base, event, ...(code ? { code } : {}) };

  if (inUse.origin === 'code' || inUse.number === row.base) return toBase('code_moved');
  if (inUse.format < def.format) {
    const carried = await carryOver(tx, def, inUse);
    return 'number' in carried
      ? { to: carried.number, event: 'upgraded' }
      : toBase('upgrade_failed', carried.code);
  }
  if (inUse.format > def.format) {
    const before = inUse.parent === null ? null : await getVersion(tx, row.key, inUse.parent);
    return before !== null && mayComeBack(def, before)
      ? { to: before.number, event: 'code_moved' }
      : toBase('code_moved');
  }
  return null;
}

/**
 * The version a carried-over one was made from may come into use again when the deployment is
 * rolled back. One of the code may not: the pointer would leave it for the base in the next tick.
 */
const mayComeBack = (def: AutomationDef, v: StoredVersion): boolean =>
  v.format === def.format &&
  v.state === 'kept' &&
  !v.setAside &&
  v.origin !== 'code' &&
  checkContent(def, v.content).ok;

/** The version with the parts of today's `format`, made by `upgrade` or there already. */
async function carryOver(
  tx: SqlRunner,
  def: AutomationDef,
  old: StoredVersion,
): Promise<{ number: number } | { code: string }> {
  let content: unknown = null;
  try {
    content = def.upgrade?.(old.content, old.format) ?? null;
  } catch {
    return { code: 'upgrade_threw' };
  }
  if (content === null) return { code: 'no_upgrade' };
  const checked = checkContent(def, content);
  if (!checked.ok) return { code: 'content_refused' };
  const { number, existed } = await insertVersion(tx, {
    key: def.key,
    parent: old.number,
    origin: old.origin,
    fork: old.fork,
    format: def.format,
    content: checked.content,
    state: 'kept',
    createdBy: null,
  });
  if (existed) {
    const there = await getVersion(tx, def.key, number);
    if (there === null || there.setAside || isReturned(there)) return { code: 'version_returned' };
  }
  return { number };
}

const isReturned = (v: StoredVersion): boolean => v.state === 'returned' || v.state === 'refused';

/**
 * After a carry-over `previous` names the version before it in the new form too. When that one
 * cannot be carried over, or was returned, `previous` stays what the move made it: the version left.
 */
async function carryPrevious(
  tx: SqlRunner,
  def: AutomationDef,
  row: AutomationRow,
  inUse: number,
): Promise<void> {
  if (row.previous === null) return;
  const old = await getVersion(tx, row.key, row.previous);
  if (old === null || isReturned(old) || old.format > def.format) return;
  const carried = old.format === def.format ? old : await carryOver(tx, def, old);
  if (!('number' in carried) || carried.number === inUse) return;
  await tx.query(
    `update platform.automations set previous = $2::int, updated_at = now() where key = $1`,
    [row.key, carried.number],
  );
}

/** Moves the pointer, with the event and the audit row of it. */
async function move(tx: SqlRunner, row: AutomationRow, next: Move): Promise<void> {
  const { key } = row;
  const moved = await movePointer(tx, { key, rev: row.rev, to: next.to, byStaff: false });
  // The row is locked, so nobody else moved it; if so all the same, nothing of this tick is kept.
  if (moved === null) throw new Error('automations: the pointer was moved by another process');
  const { from, to } = moved;
  await insertEvent(tx, {
    key,
    number: to,
    event: next.event,
    ...(next.code ? { code: next.code } : {}),
    detail: { from },
  });
  const id = newId();
  await staffAudit(
    {
      id,
      staffId: AUTO_AUDIT.staffId,
      procedure: 'automations.code_moved',
      target: `automation:${key}`,
      input: { key },
      requestId: id,
      detail: { source: AUTO_AUDIT.source, event: next.event, from, to },
    },
    tx,
  );
}
