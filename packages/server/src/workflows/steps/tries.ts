// What a step that a person retried (`workflows.retry`) must not do again (docs/design/part-08.md
// 2.42): a step that failed may have taken effect all the same, when it ran out of time, or when only
// its own end could not be recorded. So its next step run uses the keys of the ones before it
// (`earlierTries` of ../runs.ts) for what they had begun: the command id of a record, the keys of the
// messages, the key of a call. Each store that knows such a key answers it with what was done then.
import type { Json } from '@erp/db';
import { SENT_STATUSES } from '../../email/tenant-mail.ts';
import type { StepContext } from './index.ts';

const earlierOf = (ctx: StepContext) => ctx.earlier ?? [];

/**
 * The command id of the record this step writes: that of its first try. `command_log` lets one write
 * through for it, also when an earlier try is still at it. It forgets an id after
 * 14 days (`COMMAND_LOG_DAYS`), so a retry later than that writes again.
 */
export const recordCommand = (ctx: StepContext): string =>
  earlierOf(ctx)[0]?.commandId ?? ctx.stepRun.commandId;

/** The record an earlier try of this step has written already; null when none did. */
export async function writtenBefore(ctx: StepContext): Promise<string | null> {
  const earlier = earlierOf(ctx);
  if (earlier.length === 0) return null;
  const ids = [...earlier.map((t) => t.commandId), ctx.stepRun.commandId];
  const [row] = await ctx.job.db.read((tx) =>
    tx.query<{ result: Json }>(
      `select result from tenant.command_log
        where tenant_id = $1::uuid and command_id = any($2::uuid[]) and result is not null
        order by created_at limit 1`,
      [tx.tenantId, ids],
    ),
  );
  const id = (row?.result as { id?: unknown } | undefined)?.id;
  return typeof id === 'string' ? id : null;
}

/**
 * The step run whose id is the idempotency key of this step's call: the first try whose call may have
 * arrived. One that the other system refused gave its call back and is over: the next is a new call.
 * A call whose fate is unknown keeps its key for good, also when a later one under that key is refused:
 * a new key could do it twice. Who has looked at the other system starts the workflow anew.
 */
export const callKey = (ctx: StepContext): string =>
  earlierOf(ctx).find((t) => t.called)?.stepRunId ?? ctx.stepRun.id;

/**
 * The status of a call of an earlier try that the other system took; null when none is known. Its
 * answer is lost, so only a step whose answer nothing uses is done with it. Any other calls again with
 * the same key, and a system that knows no such keys does it twice.
 */
export const callTaken = (ctx: StepContext): number | null =>
  earlierOf(ctx).find((t) => t.taken !== null)?.taken ?? null;

export interface MailKey {
  key: string;
  /** An earlier try has the key: its mail may be out without a row that says so. */
  begun: boolean;
  /** The mail is out, sent and counted by an earlier try (not by an earlier attempt of this one). */
  sent: boolean;
}

/**
 * The key of the message to each of `addresses`; `keyOf` makes it from a step run's id. The one of an
 * earlier try that sent it; else of the first that may have sent it; else the step run's own. A
 * message that was refused then, and so never went out, is a new one now.
 */
export async function mailKeys(
  ctx: StepContext,
  addresses: readonly string[],
  keyOf: (stepRunId: string, address: string) => string,
): Promise<Map<string, MailKey>> {
  const tries = earlierOf(ctx).filter((t) => t.mailed);
  const keys = (address: string) => tries.map((t) => keyOf(t.stepRunId, address));
  const rows =
    tries.length === 0
      ? []
      : await ctx.job.db.read((tx) =>
          tx.query<{ key: string; status: string; own: boolean }>(
            `select idempotency_key as key, status,
                    ref_id is not distinct from $3 as own from tenant.email_messages
              where tenant_id = $1::uuid and idempotency_key = any($2::text[])`,
            [tx.tenantId, addresses.flatMap(keys), ctx.stepRun.id],
          ),
        );
  const statusOf = new Map(rows.map((r) => [r.key, r.status]));
  const own = new Set(rows.filter((r) => r.own).map((r) => r.key));
  const isSent = (key: string) =>
    (SENT_STATUSES as readonly string[]).includes(statusOf.get(key) ?? '');
  return new Map(
    addresses.map((address) => {
      const sent = keys(address).find(isSent);
      const open = sent ?? keys(address).find((key) => !statusOf.has(key));
      const key = open ?? keyOf(ctx.stepRun.id, address);
      return [
        address,
        { key, begun: open !== undefined, sent: sent !== undefined && !own.has(sent) },
      ];
    }),
  );
}
