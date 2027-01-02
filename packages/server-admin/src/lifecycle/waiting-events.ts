// What a workspace is owed that was closed and is open again: by staff (`tenants.reopen`), or by its own
// deletion, which closed it at its line and gave it back (`delete.ts`).
//
// A failed deletion gives its workspace back in its cleanup, which any host runs: what it must do is on the
// platform. The events lie in the tenant's database, which that host may not reach. One that gives it back in a
// slice may die before it sent them. So the transaction that opens the workspace notes them in the deletion
// (`cursor.waitingEvents`), and the note stays until they are
// sent: by that host when it reaches the database, else by the part `waitingEvents` of the next tick of one
// that does. A deletion may give the workspace back a second time, so each note has an id of its own, and who sent
// one takes away that one alone. The note belongs to the row: a runner never has it in its cursor, and its checkpoints leave it
// as it stands (`withNotedEventsSql`). One host at a time sends noted events (a lease), and the note says which half is left, so each
// event is sent once; only a host that dies between the sending and the note makes a half go out again,
// which the queue takes for the same jobs.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { rebuildPointers } from '@erp/jobs';
import { STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import { releaseLease, takeLease } from '../fleet/cursors.ts';
import { unreachedOf } from '../fleet/unreached.ts';
import type { LifecyclePart } from './operations.ts';

/** Whose events: the tenant's own (`client`), or the staff side's. */
type Half = 'client' | 'admin';
const HALVES: readonly Half[] = ['client', 'admin'];

/** Sends one half; false when that failed, which the log says. */
async function sendHalf(tenantId: string, role: Half, byReach: boolean): Promise<boolean> {
  const topics = role === 'admin' ? 'staff' : 'tenant';
  try {
    await rebuildPointers(
      byReach
        ? { tenantId, role: 'admin', tenantRole: 'reach', topics }
        : { tenantId, role, ...(role === 'admin' ? { topics } : {}) },
    );
    return true;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error('tenants.reopen_events_failed', {
      tenantId,
      role,
      code: typeof code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : 'error',
    });
    return false;
  }
}

/**
 * The events that waited when the tenant was closed: the queue skipped their jobs, so they are sent
 * again, as after a restore. The workspace is open whatever comes of it; `pnpm jobs:rebuild` repeats it.
 * Each half on its own, the tenant's events and the staff side's. `byReach`: background work (the staff task
 * of `tenants.reopen`, a deletion that gives the workspace back) sends both by the reach of the database
 * (T12H), of every region. Without it the first half goes as the client role, which is refused
 * (`WRONG_REGION`) for a workspace another region serves, and the staff events of that one are sent all the same.
 */
export async function sendWaitingEvents(tenantId: string, byReach = false): Promise<void> {
  for (const half of HALVES) await sendHalf(tenantId, half, byReach);
}

/** A new note for the cursor of a deletion, as JSON: the halves that are still to be sent, and its id. */
export const waitingEventsNote = (): string =>
  JSON.stringify({ waitingEvents: HALVES, waitingEventsId: newId() });
/** In an update of an operation: the new `cursor` (an SQL expression) with the note the row has now. */
export const withNotedEventsSql = (cursor: string): string =>
  `${cursor} || case when cursor ? 'waitingEvents'
     then jsonb_build_object('waitingEvents', cursor->'waitingEvents',
                             'waitingEventsId', cursor->'waitingEventsId') else '{}'::jsonb end`;
/** The lease of the one host that sends noted events, and how long it lasts when that host dies. */
const LEASE = 'lifecycle.waitingEvents.running';
const LEASE_SECONDS = 300;
const NOTED = `o.kind = 'delete' and o.cursor->'waitingEvents' is not null`;

/**
 * Sends what the deletion `operationId` notes, when this process reaches the database; else the note stays.
 * A workspace that is closed again is owed nothing now: whoever opens it sends what waits then. True when
 * nothing is left.
 */
export async function sendNotedEvents(operationId: string): Promise<boolean> {
  const [at] = await authDb('admin').query<{ database: string }>(
    `select t.database_id as database
       from platform.tenant_operations o join platform.tenants t on t.id = o.tenant_id
      where o.id = $1::uuid and ${NOTED}`,
    [operationId],
  );
  if (!at) return true;
  if ((await unreachedOf([at.database])).length > 0) return false;
  const holder = newId();
  // Somebody else sends at this moment: the next tick looks again.
  if (!(await takeLease(LEASE, holder, { now: new Date(), seconds: LEASE_SECONDS }))) return false;
  try {
    return await sendUnderLease(operationId);
  } finally {
    await releaseLease(LEASE, holder);
  }
}

/** No transaction is open while the events are sent: the platform's pool is small, and sending needs it too. */
async function sendUnderLease(operationId: string): Promise<boolean> {
  const db = authDb('admin');
  const [owed] = await db.query<{
    tenantId: string;
    open: boolean;
    halves: Half[];
    note: string | null;
  }>(
    `select t.id::text as "tenantId", t.status = 'active' as open,
            o.cursor->'waitingEvents' as halves, o.cursor->>'waitingEventsId' as note
       from platform.tenant_operations o join platform.tenants t on t.id = o.tenant_id
      where o.id = $1::uuid and ${NOTED}`,
    [operationId],
  );
  if (!owed) return true;
  const left: Half[] = [];
  for (const half of owed.open ? owed.halves : []) {
    if (!(await sendHalf(owed.tenantId, half, true))) left.push(half);
  }
  // Given back again meanwhile: the new note stays, for what it speaks of was skipped after this sending.
  const noted = await db.query(
    `update platform.tenant_operations
        set cursor = case when $2::text is null then cursor - 'waitingEvents' - 'waitingEventsId'
                          else jsonb_set(cursor, '{waitingEvents}', $2::text::jsonb) end
      where id = $1::uuid and cursor->>'waitingEventsId' is not distinct from $3::text
      returning id`,
    [operationId, left.length > 0 ? JSON.stringify(left) : null, owed.note],
  );
  return left.length === 0 && noted.length === 1;
}

/** Keeps free what one workspace may take. */
const ROOM_MS = 2_000;

/** The part of every tick that sends what a deletion noted and did not send (see the top of this file). */
export const waitingEvents: LifecyclePart = {
  name: 'waitingEvents',
  async run(ctx) {
    const owed = await authDb('admin').query<{ id: string; database: string }>(
      `select o.id::text as id, lower(t.database_id) as database
         from platform.tenant_operations o join platform.tenants t on t.id = o.tenant_id
        where o.state <> 'done' and ${NOTED}
          and ($1::uuid[] is null or t.id = any($1::uuid[]))
          and ($2::text[] is null or t.database_id = any($2::text[]))
        order by coalesce(o.finished_at, o.checkpoint_at), o.id`,
      [ctx.tenantIds ?? null, ctx.databaseIds ?? null],
    );
    if (owed.length === 0) return { ran: false, units: 0 };
    const off = new Set(await unreachedOf(owed.map(({ database }) => database)));
    for (const databaseId of off) ctx.leftOut?.(databaseId);
    let units = 0;
    for (const { id, database } of owed) {
      if (off.has(database)) continue;
      if (ctx.left() < ROOM_MS) {
        return { ran: units > 0, units, detail: { stopped: STOPPED_FOR_BUDGET } };
      }
      if (await sendNotedEvents(id)) units += 1;
    }
    return { ran: units > 0, units };
  },
};
