// The message log and the suppression list of a workspace (design part 9, 2.32, 2.33 and 4.4
// "Procedures"). The log is `tenant.email_messages`, newest first over `email_messages_list_idx`;
// a recipient is looked up through its fingerprint (`email_messages_recipient_idx`), never by
// the address text. A suppression is a fingerprint: it is read and lifted by it, and the audit
// row of a lift holds the fingerprint as the object id, never the address.
import { type Actor, commitChange, getTenantDb } from '@erp/db';
import { addressHash } from './hash.ts';
import { plausibleAddress } from './sender.ts';

/** The page size of `list` when the caller gives none, and its largest value. */
export const LOG_DEFAULT_LIMIT = 50;
export const LOG_MAX_LIMIT = 100;

/** A refused input: the path of the member and the code of the `VALIDATION` issue. */
export class EmailLogRefused extends Error {
  constructor(
    readonly path: 'cursor' | 'address',
    readonly code: 'invalid_cursor' | 'invalid_address',
  ) {
    super(`email: ${path} refused (${code})`);
    this.name = 'EmailLogRefused';
  }
}

/** The statuses of a log row (design 3.3). */
export type EmailMessageStatus =
  | 'sent'
  | 'delayed'
  | 'delivered'
  | 'bounced'
  | 'complained'
  | 'failed'
  | 'held'
  | 'suppressed'
  | 'limited'
  | 'paused'
  | 'invalid';

export interface EmailLogFilter {
  status?: EmailMessageStatus | undefined;
  kind?: string | undefined;
  recipient?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface EmailLogItem {
  id: string;
  createdAt: string;
  kind: string;
  audience: 'member' | 'external';
  recipient: string;
  sender: string | null;
  via: 'own' | 'fallback' | null;
  status: EmailMessageStatus;
  statusAt: string;
  errorCode: string | null;
  ref: { kind: string | null; id: string | null } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** `created_at` as text with its microseconds, in UTC: a JavaScript date would round them. */
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export interface Position {
  at: string;
  id: string;
}

/** The cursor after a row: its time (to the microsecond) and id, as URL-safe base64 of JSON. */
export const encodeCursor = (position: Position): string =>
  Buffer.from(JSON.stringify([position.at, position.id]), 'utf8').toString('base64url');

/**
 * The position a cursor names; for anything `encodeCursor` did not write it throws what `refusal`
 * makes (`EmailLogRefused` by default; `ai.conversationList` passes its own, T13DS03b).
 */
export function decodeCursor(
  cursor: string,
  refusal: () => Error = () => new EmailLogRefused('cursor', 'invalid_cursor'),
): Position {
  const refused = refusal();
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw refused;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw refused;
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) throw refused;
  const [at, id] = parsed as unknown[];
  if (typeof at !== 'string' || typeof id !== 'string' || !STAMP.test(at) || !UUID.test(id)) {
    throw refused;
  }
  return { at, id };
}

type LogRow = {
  id: string;
  created_at: Date;
  stamp: string;
  kind: string;
  audience: 'member' | 'external';
  recipient: string;
  sender: string | null;
  via: 'own' | 'fallback' | null;
  status: EmailMessageStatus;
  status_at: Date;
  error_code: string | null;
  ref_kind: string | null;
  ref_id: string | null;
};

/** One page of the log, newest first by `(created_at desc, id)`. */
export async function listEmailLog(
  tenantId: string,
  filter: EmailLogFilter,
): Promise<{ items: EmailLogItem[]; nextCursor: string | null }> {
  const position = filter.cursor === undefined ? null : decodeCursor(filter.cursor);
  const limit = Math.min(Math.max(filter.limit ?? LOG_DEFAULT_LIMIT, 1), LOG_MAX_LIMIT);
  const rows = await getTenantDb(tenantId).read(async (tx) => {
    const where = ['tenant_id = $1::uuid'];
    const params: unknown[] = [tx.tenantId];
    const add = (sql: string, value: unknown): void => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (filter.status !== undefined) add('status = ?', filter.status);
    if (filter.kind !== undefined) add('kind = ?', filter.kind);
    if (filter.recipient !== undefined) {
      add('recipient_hash = ?', addressHash(tx.tenantId, filter.recipient));
    }
    if (position) {
      params.push(position.at, position.id);
      const at = `$${params.length - 1}::timestamptz`;
      where.push(`(created_at < ${at} or (created_at = ${at} and id > $${params.length}::uuid))`);
    }
    params.push(limit + 1);
    return tx.query<LogRow>(
      `select id::text as id, created_at,
              to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as stamp,
              kind, audience, recipient, sender, via, status, status_at, error_code,
              ref_kind, ref_id
         from tenant.email_messages
        where ${where.join(' and ')}
        order by created_at desc, id
        limit $${params.length}`,
      params,
    );
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => ({
      id: r.id,
      createdAt: r.created_at.toISOString(),
      kind: r.kind,
      audience: r.audience,
      recipient: r.recipient,
      sender: r.sender,
      via: r.via,
      status: r.status,
      statusAt: r.status_at.toISOString(),
      errorCode: r.error_code,
      ref: r.ref_kind === null && r.ref_id === null ? null : { kind: r.ref_kind, id: r.ref_id },
    })),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.stamp, id: last.id }) : null,
  };
}

/** The fingerprint of an address of the tenant; `EmailLogRefused` when it is no single address. */
function fingerprint(tenantId: string, address: string): string {
  const trimmed = address.trim();
  if (!plausibleAddress(trimmed)) throw new EmailLogRefused('address', 'invalid_address');
  return addressHash(tenantId, trimmed);
}

export interface SuppressionView {
  suppressed: boolean;
  reason: 'bounce' | 'complaint' | 'manual' | null;
  at: string | null;
}

/** Whether the tenant suppresses mail to the address, why and since when. */
export async function checkEmailSuppression(
  tenantId: string,
  address: string,
): Promise<SuppressionView> {
  const hash = fingerprint(tenantId, address);
  const row = await getTenantDb(tenantId).read(async (tx) => {
    const [found] = await tx.query<{ reason: 'bounce' | 'complaint' | 'manual'; created_at: Date }>(
      `select reason, created_at from tenant.email_suppressions
        where tenant_id = $1::uuid and address_hash = $2`,
      [tx.tenantId, hash],
    );
    return found;
  });
  return row
    ? { suppressed: true, reason: row.reason, at: row.created_at.toISOString() }
    : { suppressed: false, reason: null, at: null };
}

/**
 * Lifts the suppression of an address (`email_suppression.remove`, the fingerprint as object id
 * and no address anywhere in the audit row or the event). False when it was not suppressed, and
 * then nothing is written.
 */
export async function removeEmailSuppression(
  tenantId: string,
  actor: Actor,
  address: string,
): Promise<boolean> {
  const hash = fingerprint(tenantId, address);
  // The row is locked and checked inside the change, so two lifts at once write one audit row:
  // the second finds nothing, its transaction is rolled back and it answers false.
  const nothing = new Error('email: nothing to lift');
  try {
    await commitChange(getTenantDb(tenantId), {
      actor,
      action: 'email_suppression.remove',
      object: { kind: 'email_suppression', id: hash },
      authorize: async () => {},
      validate: async (tx) => {
        const found = await tx.query(
          `select 1 from tenant.email_suppressions
            where tenant_id = $1::uuid and address_hash = $2 for update`,
          [tx.tenantId, hash],
        );
        if (found.length === 0) throw nothing;
      },
      apply: async (tx) => {
        const rows = await tx.query<{ reason: string }>(
          `delete from tenant.email_suppressions where tenant_id = $1::uuid and address_hash = $2
           returning reason`,
          [tx.tenantId, hash],
        );
        return { removed: rows.length, reason: rows[0]?.reason ?? null };
      },
      audit: (result) => result,
      events: (result) => [{ topic: 'email_suppression.remove', payload: result }],
    });
  } catch (error) {
    if (error === nothing) return false;
    throw error;
  }
  return true;
}
