// Delivery (docs/design/part-37.md section 3; autobuild/SPEC.md Q37.75, KPI KINT1): one attempt
// of one planned row of `tenant.integration_events` (the journal). Each row becomes one push of
// the record's newest values to its rule's vendor object and ends `sent`, `skipped` or `failed`;
// a passing failure is tried again for up to 24 hours after the row was planned; no row stays
// `pending` for ever; no vendor object is made twice for one record and rule.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, owner's own code, see THIRD_PARTY.md): the rules of `deliverOnce` of
// `packages/integrations/src/server/deliver.ts`, adapted: the journal is checked first (a row
// that is no longer pending is never sent again); an attempt claims the row (`locked_until`) in
// its own transaction; one push at a time per record and rule, the oldest row first (the source
// held the lead's `integration_records` row while it called; here the claim refuses a row while
// another pending row of the same rule and record is claimed or older, and no transaction is held
// while the vendor is called); the vendor id a push stored is reused (the last `sent` row of the
// same rule and record, in place of the source's `integration_records`); the outcome is written
// only after the vendor answered; `RETRY_DELAYS_MS` and `retryDelayMs` as they were. The source's
// `MAX_ATTEMPTS` became the 24-hour bound from the row's `created_at`. Not ported: its settings,
// credentials and payload modules, the webhook targets, its notes on the connection.
//
// One attempt, in this order; every write is a `commitChange` that names at least one event
// (ids only); no transaction is open while the vendor is called:
//   1. Read the row and the pending rows of its rule and record: only `pending` goes on; a row not
//      yet due, claimed by a run under way, or behind an older (or claimed) row of the same rule
//      and record answers `again` without a write.
//   2. Claim (`integrations.event.claimed`): under the row locks of every pending row of the rule
//      and record (taken in id order, so two claims of one record and rule wait for each other),
//      a row planned more than 24 hours ago ends `failed`, `expired`; else `locked_until = now +
//      CLAIM_SECONDS` and `first_attempt_at` (a row that had one is `recovering`).
//   3. The rule (gone or inactive: `skipped`, `rule_inactive`), its connection (gone: `failed`,
//      `connection_missing`) and the adapter of its connector (none: `failed`, `no_adapter`).
//   4. The record again as the rule's role reads it (`readForRule`): null is `skipped`,
//      `record_unavailable`; a role that is gone is `failed`, `role_gone`.
//   5. The mapped fields and their hash; the vendor id of the last `sent` row of the rule and
//      record; the same hash as that row: `skipped`, `unchanged`. Then the call quota of the
//      workflows (`integrations.event.metered`): one call counted per attempt that calls out,
//      over `workflows.callsPerMonth` the row is `failed`, `limit_calls`.
//   6. The push, with the key `integrations:<row id>` (the `idempotency-key` header of every call).
//   7. The outcome: `sent` with the vendor id and the hash; a lasting `IntegrationError` `failed`
//      with its code; a passing one tried again after `retryDelayMs`, or `failed` with its code
//      when that is more than 24 hours after `created_at`. Any other error leaves the claim to run
//      out (the sweep or the queue's retry picks the row up), except on the queue's last attempt,
//      where the row ends `failed`, `internal`, before the error is thrown on.
// No code, event, audit row or log line holds a vendor's text, a record's value or a secret.
import type { JsonObject } from '@erp/config';
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { readConnection } from '../connectors/index.ts';
import { RunFailure } from '../workflows/errors.ts';
import { workflowLimitsOf } from '../workflows/limits.ts';
import { addUsage, lockUsage, monthUsage } from '../workflows/usage.ts';
import { adapterConnection, IntegrationError } from './adapter.ts';
import { adapterForConnector } from './adapters/index.ts';
import { applyMapping, payloadHash } from './mapping.ts';
import { publishedSchema, readForRule } from './records.ts';
import { readRule } from './rules.ts';

/** Pauses after failed attempts 1, 2, 3...; the last one is reused (the source's). */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 4 * 60 * 60_000];
/** How long after its `created_at` a row may still be pushed. */
export const DELIVERY_WINDOW_MS = 24 * 60 * 60 * 1000;
/** How long an attempt holds its claim; far more than a run's 20 s. */
export const CLAIM_SECONDS = 120;
/** The shortest wait of a row that cannot claim, so it never loops tightly. */
export const BLOCKED_MIN_SECONDS = 5;

export const CLAIMED_TOPIC = 'integrations.event.claimed';
export const METERED_TOPIC = 'integrations.event.metered';
export const SENT_TOPIC = 'integrations.event.sent';
export const FAILED_TOPIC = 'integrations.event.failed';
export const SKIPPED_TOPIC = 'integrations.event.skipped';
export const RETRY_TOPIC = 'integrations.event.retry';
/** An outcome or a claim that found the row no longer pending (another run ended it). */
export const SUPERSEDED_TOPIC = 'integrations.event.superseded';
/** A claim that found another run's claim, or an older row of the same rule and record. */
export const WAITING_TOPIC = 'integrations.event.waiting';
/** The audit action of every write of a delivery. */
export const DELIVER_ACTION = 'integrations.deliver';

/** The pause after failed attempt `attempt` (1-based), at least the vendor's `retry-after`. */
export function retryDelayMs(attempt: number, retryAfterSeconds: number | null): number {
  const base =
    RETRY_DELAYS_MS[Math.min(Math.max(attempt, 1), RETRY_DELAYS_MS.length) - 1] ?? 60_000;
  return retryAfterSeconds === null ? base : Math.max(base, retryAfterSeconds * 1000);
}

export interface DeliverOptions {
  /** The clock: a fixed time or a function (default: the system clock). */
  now?: Date | (() => Date);
  /** The tenant's feature keys that are on (the connector's feature among them). */
  features: readonly string[];
  /** The tenant's limits map (`tenant_runtime.limits`): `workflows.callsPerMonth`. */
  limits: Readonly<Record<string, number>>;
  /** The queue's last attempt: an unexpected error ends the row `failed`, `internal`. */
  lastAttempt?: boolean;
}

/** What one attempt asks of its caller: to run again after `again` seconds, or nothing. */
export interface DeliverResult {
  again?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_CODE = /^[a-z0-9_.-]{1,100}$/i;

/** A code that may be stored: an adapter's code is short and safe; anything else is `internal`. */
const safeCode = (code: string): string => (SAFE_CODE.test(code) ? code : 'internal');

interface RowSql {
  [column: string]: unknown;
  id: string;
  rule_id: string;
  record_id: string;
  event: string;
  state: string;
  attempts: number;
  next_attempt_at: Date | string;
  locked_until: Date | string | null;
  first_attempt_at: Date | string | null;
  created_at: Date | string;
}

const ROW_COLUMNS = `id::text, rule_id::text, record_id::text, event, state, attempts,
  next_attempt_at, locked_until, first_attempt_at, created_at`;

const time = (v: Date | string): number => new Date(v).getTime();
const timeOrNull = (v: Date | string | null): number | null => (v === null ? null : time(v));
const seconds = (ms: number): number => Math.max(1, Math.ceil(ms / 1000));

/** True when `a` was planned before `b` (by `created_at`, then id). */
const olderThan = (a: RowSql, b: RowSql): boolean =>
  time(a.created_at) < time(b.created_at) ||
  (time(a.created_at) === time(b.created_at) && a.id < b.id);

/**
 * When a row of the same rule and record keeps `own` from being claimed: the latest of its
 * `locked_until` and `next_attempt_at` among the pending rows that are claimed now or older than
 * `own`; null when none does.
 */
function blockedUntil(own: RowSql, siblings: RowSql[], now: number): number | null {
  let until: number | null = null;
  for (const row of siblings) {
    if (row.id === own.id || row.state !== 'pending') continue;
    const locked = timeOrNull(row.locked_until);
    if ((locked !== null && locked > now) || olderThan(row, own)) {
      const at = Math.max(locked ?? 0, time(row.next_attempt_at));
      until = until === null ? at : Math.max(until, at);
    }
  }
  return until;
}

/** The wait of a row that cannot claim: until `until`, at least `BLOCKED_MIN_SECONDS`. */
const blockedAgain = (until: number, now: number): DeliverResult => ({
  again: Math.max(BLOCKED_MIN_SECONDS, seconds(until - now)),
});

/** The pending rows of a rule and record and the row `id` (whatever its state), in id order. */
const SIBLINGS = `select ${ROW_COLUMNS} from tenant.integration_events
  where tenant_id = $1::uuid and rule_id = $2::uuid and record_id = $3::uuid
    and (state = 'pending' or id = $4::uuid)
  order by id`;

type Claim =
  | { kind: 'claimed'; lockedUntil: number; recovering: boolean }
  | { kind: 'expired' }
  | { kind: 'blocked'; until: number }
  | { kind: 'gone' };

const noCheck = async (): Promise<void> => {};

/** The final states a delivery can write, and the events they name. */
type Outcome =
  | { kind: 'sent'; externalId: string; created: boolean; hash: string }
  | { kind: 'failed'; code: string }
  | { kind: 'skipped'; code: string }
  | { kind: 'retry'; code: string; retryAfterSeconds: number | null };

/** The event of what an outcome commit wrote. */
const TOPIC_OF_STATE = {
  sent: SENT_TOPIC,
  failed: FAILED_TOPIC,
  skipped: SKIPPED_TOPIC,
  pending: RETRY_TOPIC,
} as const;

/** What the outcome commit wrote: the state the row has now, or nothing (no longer pending). */
type Written = { state: 'sent' | 'failed' | 'skipped' | 'pending'; again: number | null } | null;

/**
 * Writes the outcome of an attempt, in one `commitChange`, on a row that is still pending. A
 * passing failure is tried again after `retryDelayMs`, or ends `failed` when that time is more
 * than 24 hours after the row's `created_at`.
 */
function finish(
  db: TenantDb,
  actor: Actor,
  id: string,
  now: Date,
  outcome: Outcome,
): Promise<Written> {
  return commitChange<Written>(db, {
    actor,
    action: DELIVER_ACTION,
    object: { kind: 'integration_event', id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx): Promise<Written> {
      const [row] = await tx.query<{ attempts: number; created_at: Date | string }>(
        `select attempts, created_at from tenant.integration_events
          where tenant_id = $1::uuid and id = $2::uuid and state = 'pending' for update`,
        [tx.tenantId, id],
      );
      if (!row) return null;
      if (outcome.kind === 'sent') {
        await tx.query(
          `update tenant.integration_events
              set state = 'sent', external_id = $3, created = $4, payload_hash = $5,
                  sent_at = $6::timestamptz, error_code = null, locked_until = null,
                  updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, outcome.externalId, outcome.created, outcome.hash, now],
        );
        return { state: 'sent', again: null };
      }
      if (outcome.kind === 'retry') {
        const attempts = Number(row.attempts) + 1;
        const delay = retryDelayMs(attempts, outcome.retryAfterSeconds);
        const next = now.getTime() + delay;
        if (next <= time(row.created_at) + DELIVERY_WINDOW_MS) {
          await tx.query(
            `update tenant.integration_events
                set attempts = $3::int, next_attempt_at = $4::timestamptz, error_code = $5,
                    locked_until = null, updated_at = now()
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, id, attempts, new Date(next), outcome.code],
          );
          return { state: 'pending', again: seconds(delay) };
        }
        await endRow(tx, id, 'failed', outcome.code, attempts);
        return { state: 'failed', again: null };
      }
      await endRow(tx, id, outcome.kind, outcome.code, Number(row.attempts));
      return { state: outcome.kind, again: null };
    },
    audit: (written): JsonObject => ({
      id,
      outcome: outcome.kind,
      code: outcome.kind === 'sent' ? null : outcome.code,
      state: written?.state ?? null,
    }),
    events: (written) => [
      {
        topic: written === null ? SUPERSEDED_TOPIC : TOPIC_OF_STATE[written.state],
        payload: { id },
      },
    ],
  });
}

/** Ends a pending row `failed` or `skipped` with `code`, its claim cleared. */
async function endRow(
  tx: TenantWriteTx,
  id: string,
  state: 'failed' | 'skipped',
  code: string,
  attempts: number,
): Promise<void> {
  await tx.query(
    `update tenant.integration_events
        set state = $3, error_code = $4, attempts = $5::int, locked_until = null,
            updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id, state, code, attempts],
  );
}

/** Claims row `own` (step 2), under the locks of the pending rows of its rule and record. */
function claim(db: TenantDb, actor: Actor, own: RowSql, now: Date): Promise<Claim> {
  const at = now.getTime();
  return commitChange<Claim>(db, {
    actor,
    action: DELIVER_ACTION,
    object: { kind: 'integration_event', id: own.id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx): Promise<Claim> {
      const rows = await tx.query<RowSql>(`${SIBLINGS} for update`, [
        tx.tenantId,
        own.rule_id,
        own.record_id,
        own.id,
      ]);
      const row = rows.find((r) => r.id === own.id);
      if (row?.state !== 'pending') return { kind: 'gone' };
      const locked = timeOrNull(row.locked_until);
      if (locked !== null && locked > at) {
        return { kind: 'blocked', until: Math.max(locked, time(row.next_attempt_at)) };
      }
      if (time(row.created_at) + DELIVERY_WINDOW_MS < at) {
        await endRow(tx, row.id, 'failed', 'expired', Number(row.attempts));
        return { kind: 'expired' };
      }
      const until = blockedUntil(row, rows, at);
      if (until !== null) return { kind: 'blocked', until };
      const lockedUntil = new Date(at + CLAIM_SECONDS * 1000);
      await tx.query(
        `update tenant.integration_events
            set locked_until = $3::timestamptz,
                first_attempt_at = coalesce(first_attempt_at, $4::timestamptz),
                updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, row.id, lockedUntil, now],
      );
      return {
        kind: 'claimed',
        lockedUntil: lockedUntil.getTime(),
        recovering: row.first_attempt_at !== null,
      };
    },
    audit: (c): JsonObject => ({ id: own.id, claim: c.kind }),
    events: (c) => [
      {
        topic:
          c.kind === 'claimed'
            ? CLAIMED_TOPIC
            : c.kind === 'expired'
              ? FAILED_TOPIC
              : c.kind === 'blocked'
                ? WAITING_TOPIC
                : SUPERSEDED_TOPIC,
        payload: { id: own.id },
      },
    ],
  });
}

type Metered = 'counted' | 'limit' | 'lost';

/**
 * Counts one connector call of the workflows' quota for the attempt (step 5), under the lock of
 * today's usage row; over `limit` the row ends `failed`, `limit_calls`. A row whose claim is no
 * longer this attempt's (`lockedUntil`) counts nothing and is not pushed.
 */
function meter(
  db: TenantDb,
  actor: Actor,
  id: string,
  lockedUntil: number,
  limit: number,
): Promise<Metered> {
  return commitChange<Metered>(db, {
    actor,
    action: DELIVER_ACTION,
    object: { kind: 'integration_event', id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx): Promise<Metered> {
      const [row] = await tx.query<{ attempts: number; locked_until: Date | string | null }>(
        `select attempts, locked_until from tenant.integration_events
          where tenant_id = $1::uuid and id = $2::uuid and state = 'pending' for update`,
        [tx.tenantId, id],
      );
      if (!row || timeOrNull(row.locked_until) !== lockedUntil) return 'lost';
      await lockUsage(tx);
      if ((await monthUsage(tx)).calls + 1 > limit) {
        await endRow(tx, id, 'failed', 'limit_calls', Number(row.attempts));
        return 'limit';
      }
      await addUsage(tx, { calls: 1 });
      return 'counted';
    },
    audit: (m): JsonObject => ({ id, metered: m }),
    events: (m) => [
      { topic: METERED_TOPIC, payload: { id } },
      ...(m === 'limit' ? [{ topic: FAILED_TOPIC, payload: { id } }] : []),
    ],
  });
}

/** The vendor id and payload hash of the last `sent` row of a rule and record (tests count). */
async function lastSent(
  db: TenantDb,
  ruleId: string,
  recordId: string,
): Promise<{ externalId: string; hash: string | null } | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ external_id: string; payload_hash: string | null }>(
      `select external_id, payload_hash from tenant.integration_events
        where tenant_id = $1::uuid and rule_id = $2::uuid and record_id = $3::uuid
          and state = 'sent' and external_id is not null
        order by sent_at desc nulls last, created_at desc, id desc
        limit 1`,
      [tx.tenantId, ruleId, recordId],
    ),
  );
  return row ? { externalId: row.external_id, hash: row.payload_hash } : null;
}

/** The answer of an outcome to the caller: `again` for a row tried again later. */
const resultOf = (written: Written): DeliverResult =>
  written?.again != null ? { again: written.again } : {};

/**
 * One attempt of the journal row `rowId` (see the top of this file). Resolves to `{ again }`
 * (seconds) when the row should be tried again later by the same caller, else `{}`. Throws an
 * unexpected error after the row's claim is left to run out (or, on `lastAttempt`, after the row
 * ended `failed`, `internal`).
 */
export async function deliverOnce(
  db: TenantDb,
  actor: Actor,
  rowId: string,
  options: DeliverOptions,
): Promise<DeliverResult> {
  const fixed = options.now;
  const clock = (): Date =>
    typeof fixed === 'function' ? fixed() : fixed instanceof Date ? fixed : new Date();
  if (typeof rowId !== 'string' || !UUID.test(rowId)) return {};

  // Step 1: the journal first, and the rows that may keep this one waiting; no write.
  const rows = await db.read(async (tx) => {
    const [own] = await tx.query<RowSql>(
      `select ${ROW_COLUMNS} from tenant.integration_events
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, rowId],
    );
    if (own?.state !== 'pending') return null;
    const siblings = await tx.query<RowSql>(SIBLINGS, [
      tx.tenantId,
      own.rule_id,
      own.record_id,
      own.id,
    ]);
    return { own, siblings };
  });
  if (rows === null) return {};
  const { own, siblings } = rows;
  const start = clock().getTime();
  const due = time(own.next_attempt_at);
  if (due > start) return { again: seconds(due - start) };
  const locked = timeOrNull(own.locked_until);
  if (locked !== null && locked > start) return blockedAgain(locked, start);
  const waiting = blockedUntil(own, siblings, start);
  if (waiting !== null && time(own.created_at) + DELIVERY_WINDOW_MS >= start) {
    return blockedAgain(waiting, start);
  }

  // Step 2: the claim.
  const claimed = await claim(db, actor, own, clock());
  if (claimed.kind === 'gone' || claimed.kind === 'expired') return {};
  if (claimed.kind === 'blocked') return blockedAgain(claimed.until, clock().getTime());

  const end = async (outcome: Outcome): Promise<DeliverResult> =>
    resultOf(await finish(db, actor, rowId, clock(), outcome));

  try {
    // Step 3: the rule, its connection and the adapter.
    const rule = await readRule(db, own.rule_id);
    if (rule === null || !rule.active) return await end({ kind: 'skipped', code: 'rule_inactive' });
    const connection = await readConnection(db, rule.connectionId);
    if (connection === null) return await end({ kind: 'failed', code: 'connection_missing' });
    const adapter = adapterForConnector(connection.connector);
    if (adapter === undefined) return await end({ kind: 'failed', code: 'no_adapter' });

    // Step 4: the record's newest values, as the rule's role reads them.
    let record: Awaited<ReturnType<typeof readForRule>>;
    try {
      record = await readForRule(db, rule, own.record_id, `integrations:deliver:${rowId}`);
    } catch (error) {
      if (error instanceof RunFailure && error.code === 'role_gone') {
        return await end({ kind: 'failed', code: 'role_gone' });
      }
      throw error;
    }
    const type = record
      ? (await publishedSchema(db.tenantId))?.types.find((t) => t.id === rule.typeId)
      : undefined;
    if (!record || !type) return await end({ kind: 'skipped', code: 'record_unavailable' });

    // Step 5: the fields, the vendor id stored before, nothing changed, the quota.
    const fields = applyMapping(type, record, rule.mapping).fields;
    const hash = payloadHash(fields);
    const known = await lastSent(db, rule.id, own.record_id);
    if (known !== null && known.hash === hash)
      return await end({ kind: 'skipped', code: 'unchanged' });
    const limit = workflowLimitsOf(options.limits).callsPerMonth;

    // Step 6: the push, no transaction open. The connection is read before the call is counted,
    // so a connection deleted meanwhile counts nothing.
    let pushed: { externalId: string; created: boolean };
    try {
      const conn = await adapterConnection(db, actor, {
        connectionId: rule.connectionId,
        features: options.features,
        source: own.event === 'test' ? 'test' : 'integrations',
        idempotencyKey: `integrations:${rowId}`,
      });
      const metered = await meter(db, actor, rowId, claimed.lockedUntil, limit);
      if (metered === 'limit') return {};
      // Another run took the row over after this claim ran out: it pushes, not this one.
      if (metered === 'lost') return {};
      pushed = await adapter.push(
        conn,
        rule.object,
        fields,
        `integrations:${rowId}`,
        known === null ? undefined : { externalId: known.externalId },
        { recovering: claimed.recovering },
      );
    } catch (error) {
      if (!(error instanceof IntegrationError)) throw error;
      const code = safeCode(error.code);
      return await end(
        error.lasting
          ? { kind: 'failed', code }
          : { kind: 'retry', code, retryAfterSeconds: error.retryAfterSeconds },
      );
    }

    // Step 7: the outcome, after the vendor answered. An id longer than the journal keeps is
    // no id this platform can update later.
    if (pushed.externalId.length > 200)
      return await end({ kind: 'failed', code: 'invalid_answer' });
    return await end({
      kind: 'sent',
      externalId: pushed.externalId,
      created: pushed.created,
      hash,
    });
  } catch (error) {
    if (options.lastAttempt === true) {
      // The queue gives up after this attempt: the row ends, so it is not pending for ever.
      await finish(db, actor, rowId, clock(), { kind: 'failed', code: 'internal' }).catch(() => {});
    }
    console.warn('integrations.deliver_error', { rowId, last: options.lastAttempt === true });
    throw error;
  }
}
