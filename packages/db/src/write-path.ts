// The write path (docs/contracts/tenancy.md §5): the only code that opens a writable tenant
// transaction. In one transaction: authorize, pre-commit checks, validate, apply, one audit row,
// one outbox row per event. A throw at any stage rolls everything back and reaches the caller
// as it is.
import {
  type Change,
  InvalidChangeError,
  type Json,
  type PreCommitCheck,
  type TenantDb,
  type TenantWriteTx,
} from './contract.ts';
import { newId } from './id.ts';
import { runWriteTransaction } from './tenant-db.ts';

const checks = new Set<PreCommitCheck>();

/** Adds a pre-commit check (none is registered today); the returned function removes it. */
export function registerPreCommitCheck(check: PreCommitCheck): () => void {
  // A wrapper, so registering the same function twice gives two independent registrations.
  const entry: PreCommitCheck = (change, tx) => check(change, tx);
  checks.add(entry);
  return () => {
    checks.delete(entry);
  };
}

const jsonText = (value: Json | undefined, what: string): string => {
  const text = value === undefined ? undefined : JSON.stringify(value);
  if (text === undefined) throw new InvalidChangeError(`${what} is not JSON`);
  return text;
};

const INSERT_AUDIT = `insert into tenant.audit_log
  (tenant_id, id, actor_user_id, actor_staff_id, action, object_kind, object_id, detail, request_id)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::jsonb, $9)`;
const INSERT_OUTBOX = `insert into tenant.outbox
  (tenant_id, id, topic, payload, attempts, processed_at)
  values ($1::uuid, $2::uuid, $3, $4::jsonb, 0, null)`;

async function writeAudit<T>(tx: TenantWriteTx, change: Change<T>, result: T): Promise<void> {
  const { actor, object } = change;
  await tx.query(INSERT_AUDIT, [
    tx.tenantId,
    newId(),
    actor.userId,
    actor.staffId,
    change.action,
    object.kind,
    object.id,
    jsonText(change.audit(result), 'the audit detail'),
    actor.requestId,
  ]);
}

async function writeOutbox<T>(tx: TenantWriteTx, change: Change<T>, result: T): Promise<void> {
  const events = change.events(result);
  if (!Array.isArray(events) || events.length === 0) {
    throw new InvalidChangeError(`change ${change.action} returned no event`);
  }
  for (const event of events) {
    if (typeof event?.topic !== 'string' || event.topic === '') {
      throw new InvalidChangeError(`change ${change.action} returned an event without a topic`);
    }
    await tx.query(INSERT_OUTBOX, [
      tx.tenantId,
      newId(),
      event.topic,
      jsonText(event.payload, 'an event payload'),
    ]);
  }
}

/** Runs one change in one transaction and resolves to what `apply` returned. */
export function commitChange<T>(db: TenantDb, change: Change<T>): Promise<T> {
  return runWriteTransaction(db, async (tx) => {
    await change.authorize(tx);
    for (const check of [...checks]) await check(change as Change<unknown>, tx);
    await change.validate(tx);
    const result = await change.apply(tx);
    await writeAudit(tx, change, result);
    await writeOutbox(tx, change, result);
    return result;
  });
}

/**
 * The transaction of the outbox processor (outbox.ts): it claims and marks outbox rows of one
 * tenant and changes nothing else. Internal; not exported from the package entry point.
 */
export function runOutboxTransaction<T>(
  db: TenantDb,
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  return runWriteTransaction(db, fn);
}
