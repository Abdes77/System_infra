// processOutbox (docs/contracts/tenancy.md §5.4): delivers due outbox rows in batches. Rows are
// claimed with `for update skip locked` inside one tenant transaction, so two processors never
// take the same row; the row id is the idempotency key handed to the handler. Rows are claimed
// from `outbox_v2` first, then from the old `outbox` (logs.ts), and each is updated where it is.
import type {
  OutboxDelivery,
  OutboxHandler,
  ProcessOutboxOptions,
  ProcessOutboxResult,
  TenantWriteTx,
} from './contract.ts';
import { OUTBOX_TABLES, type OutboxTable } from './logs.ts';
import { platformApi } from './platform-api.ts';
import { getTenantDb } from './tenant-db.ts';
import { runOutboxTransaction } from './write-path.ts';

const MAX_ATTEMPTS = 10;
const DEFAULT_BATCH = 50;

const claim = (table: OutboxTable) => `select id, topic, payload, attempts from ${table}
  where processed_at is null and available_at <= now() and attempts < ${MAX_ATTEMPTS}
  order by available_at, id
  limit $1::int
  for update skip locked`;
const retryLater = (table: OutboxTable) => `update ${table}
     set attempts = attempts + 1,
         available_at = now() + make_interval(mins => least(power(2, attempts), 1440)::int)
   where tenant_id = $1::uuid and id = $2::uuid`;
const processed = (table: OutboxTable) =>
  `update ${table} set processed_at = now() where tenant_id = $1::uuid and id = $2::uuid`;

interface Claimed {
  table: OutboxTable;
  id: string;
  topic: string;
  payload: OutboxDelivery['payload'];
  attempts: number;
}

/** Up to `batchSize` due rows, from `outbox_v2` first, then from the old table. */
async function claimRows(tx: TenantWriteTx, batchSize: number): Promise<Claimed[]> {
  const claimed: Claimed[] = [];
  for (const table of OUTBOX_TABLES) {
    const room = batchSize - claimed.length;
    if (room <= 0) break;
    const rows = await tx.query<Omit<Claimed, 'table'>>(claim(table), [room]);
    for (const row of rows) claimed.push({ ...row, table });
  }
  return claimed;
}

/** The handler of a topic: its own key, else the longest `<prefix>.*` that covers it. */
function handlerFor(
  handlers: Record<string, OutboxHandler>,
  topic: string,
): OutboxHandler | undefined {
  if (Object.hasOwn(handlers, topic)) return handlers[topic];
  const parts = topic.split('.');
  for (let n = parts.length - 1; n >= 1; n--) {
    const key = `${parts.slice(0, n).join('.')}.*`;
    if (Object.hasOwn(handlers, key)) return handlers[key];
  }
  return undefined;
}

async function processTenant(
  tenantId: string,
  handlers: Record<string, OutboxHandler>,
  batchSize: number,
): Promise<ProcessOutboxResult> {
  const result: ProcessOutboxResult = { processed: 0, failed: 0 };
  await runOutboxTransaction(getTenantDb(tenantId), async (tx: TenantWriteTx) => {
    const rows = await claimRows(tx, batchSize);
    for (const row of rows) {
      const handler = handlerFor(handlers, row.topic);
      try {
        await handler?.({
          id: row.id,
          tenantId,
          topic: row.topic,
          payload: row.payload,
          attempts: row.attempts,
        });
      } catch {
        await tx.query(retryLater(row.table), [tenantId, row.id]);
        result.failed++;
        continue;
      }
      await tx.query(processed(row.table), [tenantId, row.id]);
      result.processed++;
    }
  });
  return result;
}

/** Delivers due outbox rows in batches; safe to run twice. */
export async function processOutbox(opts: ProcessOutboxOptions): Promise<ProcessOutboxResult> {
  const batchSize = opts.batchSize ?? DEFAULT_BATCH;
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new RangeError('processOutbox: batchSize must be a positive integer');
  }
  const total: ProcessOutboxResult = { processed: 0, failed: 0 };
  const add = (r: ProcessOutboxResult) => {
    total.processed += r.processed;
    total.failed += r.failed;
  };
  if (opts.tenantId) {
    add(await processTenant(opts.tenantId, opts.handlers, batchSize));
    return total;
  }
  const api = platformApi();
  let after: string | null = null;
  for (;;) {
    const ids: string[] = await api.sweep_tenants(after, 100);
    if (ids.length === 0) break;
    for (const id of ids) {
      add(await processTenant(id, opts.handlers, batchSize));
      after = id;
    }
  }
  return total;
}
