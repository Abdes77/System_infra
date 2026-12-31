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
// What is left: the library has committed and the tenant's commit then fails, for a lost connection
// say. An invitation is put back then (`undo`); for a member the request fails and is reported.
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  type Actor,
  commitChange,
  getTenantDb,
  type Json,
  type TenantWriteTx,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';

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

/** A tenant transaction that waits for the library's change (`beginChange`). */
interface OpenChange {
  tenantId: string;
  /** What `recordChange` added. */
  rows: ChangeRow[];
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
  let own: ChangeRow = { actor, action, objectId: tenantId, detail: {} };
  const ended = commitChange(getTenantDb(tenantId), {
    // Read by `commitChange` after `apply`, when it is known what was changed.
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
      begun();
      await made;
      // The last is the row of this `commitChange`; those before it are written here, in their order.
      own = rows.at(-1) ?? own;
      for (const row of rows.slice(0, -1)) {
        const { actor: by, action: named, detail } = row;
        await writeAuditEntry(tx, { actor: by, action: named, object: objectOf(row), detail });
        await writeEvent(tx, eventOf(row));
      }
    },
    audit: () => own.detail,
    events: () => [eventOf(own)],
  });
  // Also when it ends before `write` or `abandon` waits for it (its time limit, a lost connection).
  ended.catch(() => {});
  await Promise.race([hasBegun, ended]);
  call.open = {
    tenantId,
    rows,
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
  await changeRecorded(tenantId, row, async () => true);
}

/**
 * Commits the rows of the change the library has just made with the transaction `beginChange` opened.
 * When that fails, `undo` puts the library's change back and the failure is thrown.
 */
export async function endChange(undo?: () => Promise<unknown>): Promise<void> {
  const call = changes.getStore();
  const open = call?.open;
  if (!call || !open?.rows.length) throw new Error('auth: no change to record');
  call.open = null;
  try {
    await open.commit();
  } catch (error) {
    await undo?.();
    throw error;
  }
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

/** Somebody else was first: there is nothing to record. */
class NothingChanged extends Error {}

/**
 * A change of the sign-in store that needs no call of the library, made inside the tenant's write
 * transaction that writes its row and event. `apply` answers whether it changed anything: false writes
 * nothing, and so does this function. `undo` puts the change back when that transaction fails.
 */
export async function changeRecorded(
  tenantId: string,
  row: ChangeRow,
  apply: () => Promise<boolean>,
  undo?: () => Promise<unknown>,
): Promise<boolean> {
  let changed = false;
  try {
    await commitChange(getTenantDb(tenantId), {
      actor: row.actor,
      action: row.action,
      object: objectOf(row),
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {
        changed = await apply();
        if (!changed) throw new NothingChanged();
      },
      audit: () => row.detail,
      events: () => [eventOf(row)],
    });
    return true;
  } catch (error) {
    if (error instanceof NothingChanged) return false;
    if (changed) await undo?.();
    throw error;
  }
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
