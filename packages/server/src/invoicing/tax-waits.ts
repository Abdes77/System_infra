// The store of drafts whose posting waits for the tax provider (docs/design/part-15.md R5,
// Q15.133, Q15.134): the only code that reads and writes `tenant.invoicing_tax_waits`. It decides
// nothing about rights and posts nothing.
// - Every write takes the transaction of the caller's `commitChange`, so the wait, the draft's
//   `tax_state`, the audit row and the event are one commit.
// - Lock order everywhere: the document first, then its wait.
// - Times are given (`now`), never read from a clock.
// - A document has at most one `waiting` row (unique index `invoicing_tax_waits_open_key`). An
//   ended wait never changes again: every write asks for `state = 'waiting'`.
import { createHash } from 'node:crypto';
import type { TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { canonicalJson } from '@erp/workflow';
import type { PrincipalRef } from '../workflows/principal.ts';

const FIRST_DELAY_SECONDS = 300;
const LONGEST_DELAY_SECONDS = 21_600;
/** A wait is exhausted at this many attempts, or this long after it was asked for. */
const MAX_ATTEMPTS = 48;
const MAX_AGE_MS = 14 * 86_400_000;

/** An open (`waiting`) wait. */
export interface TaxWait {
  id: string;
  documentId: string;
  legalEntityId: string;
  /** Whose rights the retry uses. */
  principal: PrincipalRef;
  /** The command and rate of the request, given again at the retry. */
  commandId: string;
  exchangeRate: string | null;
  /** The total the poster was shown, in minor units; null when the request named none. */
  expectedTotal: { amount: number; currency: string } | null;
  /** `contentHash` of the draft when its posting was asked. */
  contentHash: string;
  attempts: number;
  requestedAt: Date;
  nextAttemptAt: Date;
  lastIssue: string;
}

export interface OpenWaitInput {
  documentId: string;
  legalEntityId: string;
  principal: PrincipalRef;
  commandId: string;
  exchangeRate: string | null;
  expectedTotal: TaxWait['expectedTotal'];
  contentHash: string;
  issue: string;
  now: Date;
}

/**
 * How a wait ends. `done` with `''`: posted, or no longer a draft. `done` with `changed` or
 * `deleted`: the draft is not what was asked for any more. `failed`: a person must act on the issue.
 */
export type WaitEnd =
  | { state: 'done'; issue: '' | 'changed' | 'deleted' }
  | { state: 'failed'; issue: string };

interface WaitRow extends Record<string, unknown> {
  id: string;
  document_id: string;
  legal_entity_id: string;
  command_id: string;
  principal_kind: 'user' | 'role';
  principal_user_id: string | null;
  principal_role_id: string | null;
  exchange_rate: string | null;
  /** A `bigint`, which the driver may answer as text. */
  expected_total_minor: string | number | null;
  expected_total_currency: string | null;
  content_hash: string;
  attempts: number;
  requested_at: Date;
  next_attempt_at: Date;
  last_issue: string;
}

const COLUMNS = `id, document_id, legal_entity_id, command_id, principal_kind, principal_user_id,
  principal_role_id, exchange_rate, expected_total_minor, expected_total_currency, content_hash,
  attempts, requested_at, next_attempt_at, last_issue`;

const waitOf = (row: WaitRow): TaxWait => ({
  id: row.id,
  documentId: row.document_id,
  legalEntityId: row.legal_entity_id,
  principal: {
    kind: row.principal_kind,
    userId: row.principal_user_id,
    roleId: row.principal_role_id,
  },
  commandId: row.command_id,
  exchangeRate: row.exchange_rate,
  expectedTotal:
    row.expected_total_minor === null || row.expected_total_currency === null
      ? null
      : { amount: Number(row.expected_total_minor), currency: row.expected_total_currency },
  contentHash: row.content_hash,
  attempts: row.attempts,
  requestedAt: row.requested_at,
  nextAttemptAt: row.next_attempt_at,
  lastIssue: row.last_issue,
});

const firstOf = (rows: WaitRow[]): TaxWait | null => (rows[0] ? waitOf(rows[0]) : null);

/** Refuses anything but a code, without repeating it: it may be provider text or customer data. */
function assertIssue(issue: string): void {
  if (typeof issue !== 'string' || !/^[a-z][a-z0-9_]{0,99}$/.test(issue)) {
    throw new TypeError('tax wait: the issue must be a code');
  }
}

/** Seconds until the next attempt after `n` failed retries: 5 minutes doubled, at most 6 hours. */
export function nextDelaySeconds(n: number): number {
  return Math.min(FIRST_DELAY_SECONDS * 2 ** n, LONGEST_DELAY_SECONDS);
}

const nextAttempt = (now: Date, attempts: number): string =>
  new Date(now.getTime() + nextDelaySeconds(attempts) * 1000).toISOString();

/**
 * The hash that tells whether a draft is still the one whose posting was asked: sha-256 in hex,
 * whatever the order of keys and lines. The caller chooses the fields.
 */
export function contentHash(content: {
  header: Readonly<Record<string, unknown>>;
  lines: readonly { readonly id: string }[];
}): string {
  const lines = [...content.lines].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return createHash('sha256')
    .update(canonicalJson({ header: content.header, lines }))
    .digest('hex');
}

/**
 * Opens the wait of a document, or renews its open one with all of these values and no attempts.
 * Two requests at once leave one row: the second waits for the first's commit, then renews it.
 */
export async function openWait(tx: TenantWriteTx, input: OpenWaitInput): Promise<TaxWait> {
  assertIssue(input.issue);
  const { principal, now } = input;
  const rows = await tx.query<WaitRow>(
    `insert into tenant.invoicing_tax_waits
       (tenant_id, id, document_id, legal_entity_id, command_id, principal_kind,
        principal_user_id, principal_role_id, exchange_rate, content_hash, state, attempts,
        requested_at, next_attempt_at, last_issue, created_at, updated_at,
        expected_total_minor, expected_total_currency)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7::uuid, $8::uuid, $9, $10,
             'waiting', 0, $11::timestamptz, $12::timestamptz, $13, $11::timestamptz,
             $11::timestamptz, $14::bigint, $15)
     on conflict (tenant_id, document_id) where state = 'waiting' do update
       set legal_entity_id = excluded.legal_entity_id,
           command_id = excluded.command_id,
           principal_kind = excluded.principal_kind,
           principal_user_id = excluded.principal_user_id,
           principal_role_id = excluded.principal_role_id,
           exchange_rate = excluded.exchange_rate,
           expected_total_minor = excluded.expected_total_minor,
           expected_total_currency = excluded.expected_total_currency,
           content_hash = excluded.content_hash,
           attempts = 0,
           requested_at = excluded.requested_at,
           next_attempt_at = excluded.next_attempt_at,
           last_issue = excluded.last_issue,
           updated_at = excluded.updated_at
     returning ${COLUMNS}`,
    [
      tx.tenantId,
      newId(),
      input.documentId,
      input.legalEntityId,
      input.commandId,
      principal.kind,
      principal.userId,
      principal.roleId,
      input.exchangeRate,
      input.contentHash,
      now.toISOString(),
      nextAttempt(now, 0),
      input.issue,
      input.expectedTotal?.amount ?? null,
      input.expectedTotal?.currency ?? null,
    ],
  );
  return waitOf(rows[0] as WaitRow);
}

/** The open wait of a document, or null. Takes no lock. */
export async function openWaitOf(
  from: TenantReadTx | TenantWriteTx | TenantDb,
  documentId: string,
): Promise<TaxWait | null> {
  if ('read' in from) return from.read((tx) => openWaitOf(tx, documentId));
  return firstOf(
    await from.query<WaitRow>(
      `select ${COLUMNS} from tenant.invoicing_tax_waits
        where tenant_id = $1::uuid and document_id = $2::uuid and state = 'waiting'`,
      [from.tenantId, documentId],
    ),
  );
}

/**
 * The wait as it is now, locked for this transaction (the document is locked before it). Null when
 * it ended or was renewed since it was read: the caller then writes nothing.
 */
export async function lockWait(
  tx: TenantWriteTx,
  seen: Pick<TaxWait, 'id' | 'commandId' | 'requestedAt'>,
): Promise<TaxWait | null> {
  return firstOf(
    await tx.query<WaitRow>(
      `select ${COLUMNS} from tenant.invoicing_tax_waits
        where tenant_id = $1::uuid and id = $2::uuid and state = 'waiting'
          and command_id = $3::uuid and requested_at = $4::timestamptz
        for update`,
      [tx.tenantId, seen.id, seen.commandId, seen.requestedAt.toISOString()],
    ),
  );
}

/**
 * The oldest due wait whose legal entity is not in `skip` and whose id is not in `skipWaits`, or
 * null. One at a time: a company whose account fails cannot fill a list and starve the others.
 * Takes no lock (see `lockWait`).
 */
export function nextDueWait(
  db: TenantDb,
  {
    now,
    skip,
    skipWaits = [],
  }: { now: Date; skip: Iterable<string>; skipWaits?: Iterable<string> },
): Promise<TaxWait | null> {
  return db.read(async (tx) =>
    firstOf(
      await tx.query<WaitRow>(
        `select ${COLUMNS} from tenant.invoicing_tax_waits
          where tenant_id = $1::uuid and state = 'waiting' and next_attempt_at <= $2::timestamptz
            and legal_entity_id <> all($3::uuid[]) and id <> all($4::uuid[])
          order by next_attempt_at, id
          limit 1`,
        [tx.tenantId, now.toISOString(), [...skip], [...skipWaits]],
      ),
    ),
  );
}

/**
 * Counts a failed attempt of an open wait the caller locked with `lockWait`. `later`: the next
 * attempt is set. `exhausted`: 48 attempts, or 14 days since the request; the wait stays open and
 * due, the caller ends it. Null, with nothing written, when the wait is not open.
 */
export async function postponeWait(
  tx: TenantWriteTx,
  id: string,
  { issue, now }: { issue: string; now: Date },
): Promise<'later' | 'exhausted' | null> {
  assertIssue(issue);
  const [row] = await tx.query<{ attempts: number; requested_at: Date }>(
    `select attempts, requested_at from tenant.invoicing_tax_waits
      where tenant_id = $1::uuid and id = $2::uuid and state = 'waiting' for update`,
    [tx.tenantId, id],
  );
  if (!row) return null;
  const attempts = row.attempts + 1;
  const exhausted =
    attempts >= MAX_ATTEMPTS || now.getTime() - row.requested_at.getTime() >= MAX_AGE_MS;
  await tx.query(
    `update tenant.invoicing_tax_waits
        set attempts = $3::int, last_issue = $4, updated_at = $5::timestamptz,
            next_attempt_at = coalesce($6::timestamptz, next_attempt_at)
      where tenant_id = $1::uuid and id = $2::uuid and state = 'waiting'`,
    [
      tx.tenantId,
      id,
      attempts,
      issue,
      now.toISOString(),
      exhausted ? null : nextAttempt(now, attempts),
    ],
  );
  return exhausted ? 'exhausted' : 'later';
}

/** Ends an open wait. False, with nothing written, when it is not open. */
export async function endWait(
  tx: TenantWriteTx,
  id: string,
  { state, issue, now }: WaitEnd & { now: Date },
): Promise<boolean> {
  if (state === 'failed') assertIssue(issue);
  else if (state !== 'done' || !['', 'changed', 'deleted'].includes(issue)) {
    throw new TypeError('tax wait: a wait ends done (no issue, changed or deleted) or failed');
  }
  const rows = await tx.query(
    `update tenant.invoicing_tax_waits
        set state = $3, last_issue = $4, updated_at = $5::timestamptz
      where tenant_id = $1::uuid and id = $2::uuid and state = 'waiting'
      returning id`,
    [tx.tenantId, id, state, issue, now.toISOString()],
  );
  return rows.length > 0;
}
