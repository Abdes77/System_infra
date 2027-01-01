// Organization, member and invitation changes of the sign-in library become one audit row and
// one outbox row each, through commitChange on the tenant whose id is the organization id
// (docs/contracts/tenancy.md §7.3).
//
// The library's store is another database than the tenant's, so no transaction holds both. A change of
// members or invitations therefore runs INSIDE the tenant's write transaction that writes its row
// (TS6DS14): `beginChange` opens it before the library changes anything, `recordChange` adds its rows and
// `endChange` commits. That transaction holds the tenant's shared hosting lock from its start to its end, and a move
// takes that lock alone before it closes the tenant (`hosting.enter`; design part 30, 2.4). So either the
// move waits for the change and its row, or the change is refused before the library was called. The
// library's hooks open and end it (./instance.ts); `inChangeScope` ends what a refused call left open.
//
// The transaction can end while the library is still at work: its time limit is 5 seconds, and the
// library may wait for the seat lock or for a connection. Then the store's adapter writes nothing more
// (`assertRecorded`), and what it had committed by then gets its rows in a transaction after it
// (`writeLate`), which goes on by itself while the workspace moves.
// What is left: the tenant's commit itself fails, for a lost connection say, and nobody knows whether
// it was made. An invitation is put back then (`undo`); for a member the request fails and is reported.
// And a process that ends before a move does loses the rows it still holds.
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  type Actor,
  commitChange,
  getTenantDb,
  type Json,
  type TenantDb,
  type TenantWriteTx,
  TransactionTimeoutError,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';
import { tryLater, writePastMove } from '../hosting/past-move.ts';
import { noteUnrecorded } from './unavailable.ts';

export type ChangeAction =
  | 'organization.create'
  | 'organization.update'
  | 'member.add'
  | 'member.update'
  | 'member.remove'
  | 'invitation.create'
  | 'invitation.cancel'
  | 'invitation.reject'
  | 'invitation.accept';

export interface RequestActor {
  userId: string | null;
  staffId: string | null;
  requestId: string;
}

/** One row of a change: what the audit log and the event say of it. */
interface ChangeRow {
  actor: Actor;
  action: ChangeAction;
  objectId: string;
  detail: { [key: string]: Json };
}

const objectOf = ({ action, objectId }: ChangeRow) => ({
  kind: action.split('.')[0] as string,
  id: objectId,
});
const eventOf = ({ action, objectId, detail }: ChangeRow) => ({
  topic: action,
  payload: { id: objectId, ...detail },
});

/** A tenant transaction that waits for a change of the library's store (`openChange`). */
interface OpenChange {
  tenantId: string;
  /** What was changed, in order. */
  rows: ChangeRow[];
  /** Why it ended before it was told to: nothing of it is written then. Null while it waits. */
  lost(): { error: unknown } | null;
  /** Writes the rows and commits; rejects when they are not written. */
  commit(): Promise<void>;
  /** Rolls back; never rejects. */
  abandon(): Promise<void>;
}

/** The transaction the current call of the library has open. */
const changes = new AsyncLocalStorage<{ open: OpenChange | null }>();

/** The library refused, or failed, before there was anything to record. */
class Abandoned extends Error {}

/**
 * One transaction of the tenant for the rows of one change. They are read once `made` has resolved, when
 * it is known what was changed; `planned` stands in until then.
 */
function writeRows(
  db: TenantDb,
  planned: ChangeRow,
  rows: readonly ChangeRow[],
  made: () => Promise<void> = async () => {},
): Promise<void> {
  let own = planned;
  return commitChange(db, {
    // Read by `commitChange` after `apply`.
    get actor() {
      return own.actor;
    },
    get action() {
      return own.action;
    },
    get object() {
      return objectOf(own);
    },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await made();
      // The last is the row of this `commitChange`; those before it are written here, in their order.
      own = rows.at(-1) ?? own;
      for (const row of rows.slice(0, -1)) {
        const { actor, action, detail } = row;
        await writeAuditEntry(tx, { actor, action, object: objectOf(row), detail });
        await writeEvent(tx, eventOf(row));
      }
    },
    audit: () => own.detail,
    events: () => [eventOf(own)],
  });
}

/** Opens the tenant's write transaction for a change, once it holds the tenant's hosting lock. */
async function openChange(
  tenantId: string,
  actor: RequestActor,
  action: ChangeAction,
): Promise<OpenChange> {
  let begun = (): void => {};
  const hasBegun = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const rows: ChangeRow[] = [];
  let finish = (): void => {};
  let refuse = (_reason: Error): void => {};
  const made = new Promise<void>((resolve, reject) => {
    finish = resolve;
    refuse = reject;
  });
  // Nobody waits for it when the transaction ends first.
  made.catch(() => {});
  const planned: ChangeRow = { actor, action, objectId: tenantId, detail: {} };
  const ended = writeRows(getTenantDb(tenantId), planned, rows, () => {
    begun();
    return made;
  });
  let lost: { error: unknown } | null = null;
  // Also when it ends before `commit` or `abandon` waits for it (its time limit, a lost connection).
  ended.catch((error: unknown) => {
    lost = { error };
  });
  await Promise.race([hasBegun, ended]);
  return {
    tenantId,
    rows,
    lost: () => lost,
    async commit() {
      finish();
      await ended;
    },
    async abandon() {
      refuse(new Abandoned());
      await ended.catch(() => {});
    },
  };
}

/**
 * Commits the rows of a change the store has just made with the transaction that waited for it. When
 * that transaction ended before it was told to commit, or ran out of time while it wrote, certainly
 * nothing of it is written: the rows are written after it (`writeLate`). After any other failure they may
 * be there: `undo` puts the change back, and the failure is thrown.
 */
async function closeChange(open: OpenChange, undo?: () => Promise<unknown>): Promise<void> {
  const { tenantId, rows } = open;
  const lost = open.lost() !== null;
  try {
    await open.commit();
  } catch (error) {
    if (lost || error instanceof TransactionTimeoutError) return writeLate(tenantId, rows, undo);
    await undo?.();
    noteUnrecorded(error);
    throw error;
  }
}

/**
 * Writes the rows of a change that stands in the library's store and whose own transaction is over, in one
 * of their own. When that one may have been committed (its connection was lost), they are never written again:
 * two rows would say that somebody joined twice. `undo` puts the change back and the failure is thrown, as
 * in `closeChange`. When the tenant's database certainly took nothing (`tryLater`: it moves, or cannot be reached),
 * `undo` puts the change back; without it, or when it no longer can, the rows are written by
 * themselves as soon as the database takes them. The call fails then either way, and never with the refusal itself:
 * `TENANT_MOVING` would say that nothing was changed.
 */
async function writeLate(
  tenantId: string,
  rows: readonly ChangeRow[],
  undo?: () => Promise<unknown>,
): Promise<void> {
  const [first] = rows;
  if (!first) throw new Error('auth: no change to record');
  const write = (db: TenantDb) => writeRows(db, first, rows);
  try {
    await write(getTenantDb(tenantId));
  } catch (error) {
    const undone = async () => (await undo?.()) !== false;
    const back = undo !== undefined && (await undone().catch(() => false));
    let failure = error;
    if (tryLater(error)) {
      if (!back) writePastMove(tenantId, 'the audit row of a change of members', write);
      const code = String((error as { code?: unknown }).code ?? 'unavailable');
      failure = new Error(`auth: the audit row of a change could not be written at once (${code})`);
    }
    noteUnrecorded(failure);
    throw failure;
  }
}

/**
 * Opens the tenant's write transaction for a change the library is about to make, and resolves once it
 * holds the tenant's hosting lock: throws the refusal of a workspace on the move, and nothing is changed
 * then. Call it as the last thing before the library's change, from a call `inChangeScope` watches.
 * Until `endChange` nothing may ask the tenant's database (it would wait behind a move that waits for
 * this transaction) and nothing outside the two databases is called.
 */
export async function beginChange(
  tenantId: string,
  actor: RequestActor,
  action: ChangeAction,
): Promise<void> {
  const call = changes.getStore();
  if (!call) throw new Error('auth: a change outside a call of the sign-in instance');
  if (call.open) throw new Error('auth: a change inside another one');
  call.open = await openChange(tenantId, actor, action);
}

/** The models of the sign-in store whose changes are rows of a tenant's audit log. */
const RECORDED: readonly string[] = ['member', 'invitation', 'organization'];

/**
 * Asked by the store's adapter right before it writes `model`: throws when the transaction that was to
 * record the change is over (its time limit, a lost connection), so that nothing changes which
 * nobody records. What passes here and is committed after the transaction ended is recorded by
 * `closeChange`.
 */
export function assertRecorded(model: string): void {
  const lost = RECORDED.includes(model) && changes.getStore()?.open?.lost();
  if (!lost) return;
  noteUnrecorded(lost.error);
  throw lost.error;
}

/**
 * One change's audit row and outbox row: added to the transaction `beginChange` has open for the tenant,
 * which `endChange` commits, else written in a transaction of their own.
 */
export async function recordChange(
  tenantId: string,
  actor: RequestActor,
  action: ChangeAction,
  objectId: string,
  detail: { [key: string]: Json },
): Promise<void> {
  const row: ChangeRow = { actor, action, objectId, detail };
  const open = changes.getStore()?.open;
  if (open?.tenantId === tenantId) {
    open.rows.push(row);
    return;
  }
  await writeRows(getTenantDb(tenantId), row, [row]);
}

/**
 * Commits the rows of the change the library has just made (`closeChange`). `undo` puts the library's
 * change back when they cannot be written.
 */
export async function endChange(undo?: () => Promise<unknown>): Promise<void> {
  const call = changes.getStore();
  const open = call?.open;
  if (!call || !open?.rows.length) throw new Error('auth: no change to record');
  call.open = null;
  await closeChange(open, undo);
}

/**
 * Records a change the library has made already: with the transaction open for the tenant, or, when none
 * was opened before it, in one of its own.
 */
export async function recordMade(
  tenantId: string,
  actor: RequestActor,
  action: ChangeAction,
  objectId: string,
  detail: { [key: string]: Json },
): Promise<void> {
  if (changes.getStore()?.open?.tenantId === tenantId) {
    await recordChange(tenantId, actor, action, objectId, detail);
    await endChange();
  } else await writeLate(tenantId, [{ actor, action, objectId, detail }]);
}

interface Instance {
  handler(request: Request): Promise<Response>;
  api: object;
}

/**
 * `instance` with its handler and every endpoint run in a scope of `beginChange`: whatever way the call
 * ends, no transaction of it stays open. A call inside another belongs to that one.
 */
export function inChangeScope<I extends Instance>(instance: I): I {
  const scoped = async <T>(work: () => T): Promise<Awaited<T>> => {
    if (changes.getStore()) return await work();
    const call: { open: OpenChange | null } = { open: null };
    try {
      return await changes.run(call, work);
    } finally {
      await call.open?.abandon();
    }
  };
  const api = Object.fromEntries(
    Object.entries(instance.api).map(([name, endpoint]) => [
      name,
      typeof endpoint !== 'function'
        ? endpoint
        : new Proxy(endpoint, {
            apply: (target, self, args) => scoped(() => Reflect.apply(target, self, args)),
          }),
    ]),
  );
  return { ...instance, api, handler: (request) => scoped(() => instance.handler(request)) };
}

/** An open invitation to cancel. */
export interface OpenInvitation {
  id: string;
  email: string;
}
export type InvitationState = 'pending' | 'canceled';
/** Moves the invitation in the sign-in store; false when it was not in the state `from`. */
export type MoveInvitation = (from: InvitationState, to: InvitationState) => Promise<boolean>;

/** Why the product cancelled an invitation by itself: whoever made it no longer covers its roles. */
const cancelDetail = (invitation: OpenInvitation) => ({
  email: invitation.email,
  reason: 'exceeds_own_rights',
});

/**
 * The audit row and the event of an invitation cancelled with another change (the inviter lost a
 * role), inside that change's transaction.
 */
export async function writeInvitationCancelled(
  tx: TenantWriteTx,
  actor: Actor,
  invitation: OpenInvitation,
): Promise<void> {
  const action = 'invitation.cancel' satisfies ChangeAction;
  const detail = cancelDetail(invitation);
  const object = { kind: 'invitation', id: invitation.id };
  await writeAuditEntry(tx, { actor, action, object, detail });
  await writeEvent(tx, { topic: action, payload: { id: invitation.id, ...detail } });
}

/**
 * A change of the sign-in store that needs no call of the library, made while the tenant's write
 * transaction that writes its row and event is open. `apply` answers whether it changed anything: false
 * writes nothing, and so does this function. `undo` puts the change back when the row cannot be written.
 */
export async function changeRecorded(
  tenantId: string,
  row: ChangeRow,
  apply: () => Promise<boolean>,
  undo?: () => Promise<unknown>,
): Promise<boolean> {
  const open = await openChange(tenantId, row.actor, row.action);
  let changed = false;
  try {
    changed = await changes.run({ open }, apply);
  } finally {
    if (!changed) await open.abandon();
  }
  if (!changed) return false;
  open.rows.push(row);
  await closeChange(open, undo);
  return true;
}

/**
 * Cancels an open invitation with its audit row and event; false when it was open no more. `detail`:
 * what the row says, by default that its inviter no longer covers its roles.
 */
export const cancelInvitation = (
  tenantId: string,
  actor: Actor,
  invitation: OpenInvitation,
  move: MoveInvitation,
  detail: { [key: string]: Json } = cancelDetail(invitation),
): Promise<boolean> =>
  changeRecorded(
    tenantId,
    { actor, action: 'invitation.cancel', objectId: invitation.id, detail },
    () => move('pending', 'canceled'),
    () => move('canceled', 'pending'),
  );
