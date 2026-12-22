// The repeat-safe helper (docs/design/part-03.md D6 and 4.3; docs/contracts/records.md §6.14): a
// write that carries a `commandId` made by the client claims it in `tenant.command_log` inside
// its own write transaction, so the same command sent twice is applied once. The log holds
// identifiers only: who sent the command (a user, a staff member or an API key), the action, the
// object, and the ids of what it wrote.
// `commitChange` is not changed: the store calls `claimCommand` and `completeCommand` from its
// `Change`, and the daily sweep deletes old rows through `commitChange` in batches.
import {
  type Actor,
  type Change,
  type Json,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from './contract.ts';
import { commitChange } from './write-path.ts';

/** A `commandId`: a lower-case UUID, as `newId()` makes them. */
export const COMMAND_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** How long a command is remembered by default (decision 013). */
export const COMMAND_LOG_DAYS = 14;
/** Rows deleted by one `Change` of the sweep. */
export const COMMAND_SWEEP_BATCH = 5000;

/** What a command acts on: for a record write `{ kind: 'record', id }` or `{ kind: 'type', id }`. */
export interface CommandObject {
  kind: string;
  id: string;
}
export interface CommandClaim {
  commandId: string;
  actor: Actor;
  /** The action of the write, for example `record.update`. */
  action: string;
  object: CommandObject;
}
/** A new claim, or the command seen before: `result` is what `completeCommand` stored. */
export type ClaimResult = { replay: false } | { replay: true; result: Json | null };
/** The identifiers of what a command wrote; never values. */
export interface CommandResult {
  typeId: string;
  id: string;
  version: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function commandIdOf(value: unknown): string {
  if (typeof value !== 'string' || !COMMAND_ID.test(value)) {
    throw new ValidationError([{ path: 'commandId', code: 'invalid_format' }]);
  }
  return value;
}

/** A user or staff id of the actor: a UUID or null; anything else is a programming error. */
function actorId(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new TypeError(`claimCommand: the actor's ${what} must be a UUID or null`);
  }
  return value;
}

// The request id of a write of an API key starts with `apikey:<key id>:` (design part-09 2.9).
const KEY_REQUEST = /^(apikey:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):/;

/**
 * Who the actor is when it is neither a user nor staff: `apikey:<key id>` for a write of an API
 * key, else null (members, staff, workflows, jobs). Only an actor with a null user and staff id
 * can be a key: a member who sends such a request id stays that member.
 */
export function commandPrincipal(actor: Actor): string | null {
  if ((actor?.userId ?? null) !== null || (actor?.staffId ?? null) !== null) return null;
  return KEY_REQUEST.exec(actor?.requestId ?? '')?.[1] ?? null;
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new TypeError(`claimCommand: ${what} must be a non-empty string`);
  }
  return value;
}

// The second of two equal inserts at the same moment waits here on the first's key: once the
// first commits it inserts nothing, and the read after it (a new statement) sees the row.
const CLAIM = `insert into tenant.command_log
  (tenant_id, command_id, actor_user_id, actor_staff_id, action, object_kind, object_id,
   actor_principal)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8)
  on conflict (tenant_id, command_id) do nothing
  returning 1 as claimed`;
// Only whether the stored row is the same command leaves the database, and its result then.
const SEEN = `select (actor_user_id is not distinct from $3::uuid
           and actor_staff_id is not distinct from $4::uuid
           and actor_principal is not distinct from $8::text
           and action = $5 and object_kind = $6 and object_id = $7) as same,
         case when actor_user_id is not distinct from $3::uuid
           and actor_staff_id is not distinct from $4::uuid
           and actor_principal is not distinct from $8::text
           and action = $5 and object_kind = $6 and object_id = $7 then result end as result
    from tenant.command_log
   where tenant_id = $1::uuid and command_id = $2::uuid`;
const COMPLETE = `update tenant.command_log set result = $3::jsonb
  where tenant_id = $1::uuid and command_id = $2::uuid`;

/**
 * Claims `commandId` in the caller's write transaction. A new id: `{ replay: false }`, and the
 * claim commits or rolls back with the write. The id of the same user (or staff id, or API key),
 * action, object kind and object id seen before: `{ replay: true, result }`. An id used before
 * for anything else: `ValidationError` `{ path: 'commandId', code: 'key_reused' }`, with nothing of
 * the earlier command in it.
 */
export async function claimCommand(tx: TenantWriteTx, claim: CommandClaim): Promise<ClaimResult> {
  const commandId = commandIdOf(claim?.commandId);
  const params = [
    tx.tenantId,
    commandId,
    actorId(claim.actor?.userId, 'user id'),
    actorId(claim.actor?.staffId, 'staff id'),
    nonEmpty(claim.action, 'the action'),
    nonEmpty(claim.object?.kind, 'the object kind'),
    nonEmpty(claim.object?.id, 'the object id'),
    commandPrincipal(claim.actor),
  ];
  // A row swept between the two statements is claimed again on the next turn.
  for (let turn = 0; turn < 3; turn++) {
    if ((await tx.query(CLAIM, params)).length > 0) return { replay: false };
    const [seen] = await tx.query<{ same: boolean; result: Json | null }>(SEEN, params);
    if (!seen) continue;
    if (!seen.same) throw new ValidationError([{ path: 'commandId', code: 'key_reused' }]);
    return { replay: true, result: seen.result ?? null };
  }
  throw new Error('claimCommand: the command could not be claimed');
}

/** Stores the identifiers of what the command wrote, in the transaction that claimed it. */
export async function completeCommand(
  tx: TenantWriteTx,
  commandId: string,
  result: CommandResult,
): Promise<void> {
  const id = commandIdOf(commandId);
  const version = result?.version;
  if (
    typeof result?.typeId !== 'string' ||
    !UUID.test(result.typeId) ||
    typeof result.id !== 'string' ||
    !UUID.test(result.id) ||
    typeof version !== 'number' ||
    !Number.isInteger(version)
  ) {
    throw new TypeError('completeCommand: the result is { typeId, id, version } of a record');
  }
  // Built here member by member: nothing but the three identifiers is ever stored.
  const ids = { typeId: result.typeId, id: result.id, version };
  await tx.query(COMPLETE, [tx.tenantId, id, JSON.stringify(ids)]);
}

// The batch's ids are read once, as an array (an InitPlan), and the delete matches against it.
// Written as `in (select …)` the planner may, with statistics older than the rows (a bulk of
// commands since the last analyze), re-run the limited select for every row of the tenant: a
// quadratic delete that ran past the transaction limit.
const SWEEP = `with gone as (
    delete from tenant.command_log c
     where c.tenant_id = $1::uuid
       and c.command_id = any(array(
         select o.command_id from tenant.command_log o
          where o.tenant_id = $1::uuid and o.created_at < now() - make_interval(days => $2::int)
          order by o.created_at
          limit $3::int))
    returning 1)
  select count(*)::int as n from gone`;
const ANY_OLD = `select 1 from tenant.command_log
  where tenant_id = $1::uuid and created_at < now() - make_interval(days => $2::int) limit 1`;

/** One batch of the sweep: its own `Change`, identifiers only in the audit row and the event. */
function sweepChange(db: TenantDb, days: number): Change<number> {
  return {
    actor: { userId: null, staffId: null, requestId: 'command_log.sweep' },
    action: 'command_log.sweep',
    object: { kind: 'command_log', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ n: number }>(SWEEP, [tx.tenantId, days, COMMAND_SWEEP_BATCH]);
      return row?.n ?? 0;
    },
    audit: (deleted) => ({ deleted, olderThanDays: days }),
    events: (deleted) => [{ topic: 'command_log.swept', payload: { deleted } }],
  };
}

/**
 * Deletes the tenant's commands older than `olderThanDays` days, at most 5,000 per `Change`
 * through `commit` (default `commitChange(db, …)`; a job passes `ctx.commit`); resolves to the
 * number deleted. With nothing old it reads once and writes nothing.
 */
export async function sweepCommands(
  db: TenantDb,
  olderThanDays: number = COMMAND_LOG_DAYS,
  commit: <T>(change: Change<T>) => Promise<T> = (change) => commitChange(db, change),
): Promise<number> {
  if (!Number.isInteger(olderThanDays) || olderThanDays < 0 || olderThanDays > 3650) {
    throw new RangeError('sweepCommands: olderThanDays is a whole number of days, 0 to 3650');
  }
  const old = await db.read((tx) => tx.query(ANY_OLD, [tx.tenantId, olderThanDays]));
  if (old.length === 0) return 0;
  let total = 0;
  for (;;) {
    const deleted = await commit(sweepChange(db, olderThanDays));
    total += deleted;
    if (deleted < COMMAND_SWEEP_BATCH) return total;
  }
}
