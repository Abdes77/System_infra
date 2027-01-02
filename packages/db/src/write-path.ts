// The write path (docs/contracts/tenancy.md §5): the only code that opens a writable tenant
// transaction. In one transaction: authorize, pre-commit checks, validate, apply, one audit row,
// one outbox row per event and, per outbox row, one pointer in `jobs.due`, then the change feed
// (`writeFeed`): one `tenant.change_log` row per event that names a record or carries `feed`, and
// one `feed.ticks` row for the transaction. A throw at any stage rolls everything back and
// reaches the caller as it is. The audit row and the outbox rows go to the tables the database's
// flag names (`logTables`, logs.ts); the change feed has one table whatever the flag. Beside it,
// three small transactions that touch only the outbox (both tables) and `tenant.jobs_done`:
// markEventDone, settleEvents, failEvent. And one that adds page views of websites to
// `tenant.site_beacons` and nothing else: insertBeacon (site-beacons.ts).
import {
  type Change,
  type DuePointer,
  InvalidChangeError,
  type Json,
  type OutboxEvent,
  type PreCommitCheck,
  type TenantDb,
  type TenantWriteTx,
} from './contract.ts';
import { newId } from './id.ts';
import {
  type AuditTable,
  type LogTables,
  logTables,
  OUTBOX_SOURCE,
  OUTBOX_TABLES,
  type OutboxTable,
  settleOutboxRows,
  updateOutboxRow,
} from './logs.ts';
import { type BeaconRow, beaconRowsJson, INSERT_BEACONS } from './site-beacons.ts';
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

const insertAudit = (table: AuditTable) => `insert into ${table}
  (tenant_id, id, actor_user_id, actor_staff_id, action, object_kind, object_id, detail, request_id)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::jsonb, $9)`;
const INSERT_AUDIT: Record<AuditTable, string> = {
  'tenant.audit_log': insertAudit('tenant.audit_log'),
  'tenant.audit_log_v2': insertAudit('tenant.audit_log_v2'),
};
// `available_at` and the pointer's `run_at` take the same value: the event's time, else `now()`,
// which is the same instant for every statement of the transaction.
const insertOutbox = (table: OutboxTable) => `insert into ${table}
  (tenant_id, id, topic, payload, available_at, attempts, processed_at)
  values ($1::uuid, $2::uuid, $3, $4::jsonb, coalesce($5::timestamptz, now()), 0, null)`;
const INSERT_OUTBOX: Record<OutboxTable, string> = {
  'tenant.outbox': insertOutbox('tenant.outbox'),
  'tenant.outbox_v2': insertOutbox('tenant.outbox_v2'),
};
// No `returning`: the app roles may insert pointers but not read them.
const INSERT_POINTER = `insert into jobs.due (tenant_id, outbox_id, topic, run_at)
  values ($1::uuid, $2::uuid, $3, coalesce($4::timestamptz, now()))`;

async function writeAudit<T>(
  tx: TenantWriteTx,
  tables: LogTables,
  change: Pick<Change<T>, 'actor' | 'action' | 'object' | 'audit'>,
  result: T,
): Promise<void> {
  const { actor, object } = change;
  await tx.query(INSERT_AUDIT[tables.audit], [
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

/** One audit row beside the one of the change whose transaction it is written in. */
export type AuditEntry = Pick<Change<unknown>, 'actor' | 'action' | 'object'> & { detail: Json };

/**
 * Writes one more audit row inside the caller's write transaction (`apply` of a `commitChange`),
 * for a change of its own that must be recorded with it or not at all; its event is written with
 * `writeEvent`. The change itself has its row and events as ever.
 */
export async function writeAuditEntry(tx: TenantWriteTx, entry: AuditEntry): Promise<void> {
  const { detail, ...change } = entry;
  await writeAudit(tx, await logTables(tx), { ...change, audit: () => detail }, undefined);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError(`${what} must be a UUID`);
  return value;
}

/** The ISO text of an optional time, or null for "now"; anything but a valid Date is refused. */
function timeText(value: unknown, refuse: (message: string) => Error): string | null {
  if (value === undefined) return null;
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw refuse('the time must be a valid Date');
  }
  return value.toISOString();
}

/**
 * Writes one outbox row and its pointer in `jobs.due` inside the caller's write transaction,
 * which it never opens itself; resolves to the outbox id. The row goes to the outbox table the
 * database's flag names (`logTables`). The pointer is always for the transaction's tenant, and
 * `run_at` equals the row's `available_at`.
 */
export async function writeEvent(tx: TenantWriteTx, event: OutboxEvent): Promise<string> {
  const checked = checkedEvent(event);
  return insertEvent(tx, await logTables(tx), checked);
}

interface CheckedEvent {
  topic: string;
  payload: string;
  at: string | null;
}

/** The event's topic, payload text and time; a malformed event throws before any statement. */
function checkedEvent(event: OutboxEvent): CheckedEvent {
  if (typeof event?.topic !== 'string' || event.topic === '') {
    throw new InvalidChangeError('an event has no topic');
  }
  const payload = jsonText(event.payload, 'an event payload');
  const at = timeText(
    event.availableAt,
    (m) => new InvalidChangeError(`event ${event.topic}: ${m}`),
  );
  return { topic: event.topic, payload, at };
}

async function insertEvent(
  tx: TenantWriteTx,
  tables: LogTables,
  { topic, payload, at }: CheckedEvent,
): Promise<string> {
  const id = newId();
  await tx.query(INSERT_OUTBOX[tables.outbox], [tx.tenantId, id, topic, payload, at]);
  await tx.query(INSERT_POINTER, [tx.tenantId, id, topic, at]);
  return id;
}

/**
 * Writes one more pointer for an outbox row of the transaction's tenant (a staff retry, the
 * rebuild), inside the caller's write transaction. A pointer is a hint: the outbox row decides.
 */
export async function writePointer(tx: TenantWriteTx, pointer: DuePointer): Promise<void> {
  const outboxId = uuidOf(pointer?.outboxId, 'writePointer: the outbox id');
  if (typeof pointer.topic !== 'string' || pointer.topic === '') {
    throw new TypeError('writePointer: the topic must be a non-empty string');
  }
  const at = timeText(pointer.runAt, (m) => new TypeError(`writePointer: ${m}`));
  await tx.query(INSERT_POINTER, [tx.tenantId, outboxId, pointer.topic, at]);
}

async function writeOutbox<T>(
  tx: TenantWriteTx,
  tables: LogTables,
  change: Change<T>,
  result: T,
): Promise<readonly OutboxEvent[]> {
  const events = change.events(result);
  if (!Array.isArray(events) || events.length === 0) {
    throw new InvalidChangeError(`change ${change.action} returned no event`);
  }
  for (const event of events) {
    if (typeof event?.topic !== 'string' || event.topic === '') {
      throw new InvalidChangeError(`change ${change.action} returned an event without a topic`);
    }
    await insertEvent(tx, tables, checkedEvent(event));
  }
  return events;
}

// ---------- the change feed (docs/design/part-06.md 2.2, 2.3, 4.1) ----------

/** The topics of a record write, by the kind their change-log row gets. */
const RECORD_KINDS: ReadonlyMap<string, string> = new Map([
  ['record.created', 'created'],
  ['record.updated', 'updated'],
  ['record.deleted', 'deleted'],
  ['record.restored', 'restored'],
]);
const SUBJECT = /^[a-z][a-z0-9_.]{0,39}$/;
const INT_MAX = 2 ** 31 - 1;

/** One row of `tenant.change_log` as written: identifiers, the kind and the version only. */
interface FeedRow {
  id: string;
  type_id: string | null;
  record_id: string | null;
  subject: string | null;
  user_id: string | null;
  kind: string;
  version: number | null;
}

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** The record row of an event that names a record, else null. Reads nothing else of the payload. */
function recordRow(event: OutboxEvent): FeedRow | null {
  const kind = RECORD_KINDS.get(event.topic);
  const payload = event.payload;
  if (kind === undefined || payload === null || typeof payload !== 'object') return null;
  if (Array.isArray(payload)) return null;
  const { typeId, id, version } = payload as { typeId?: unknown; id?: unknown; version?: unknown };
  if (!isUuid(typeId) || !isUuid(id)) return null;
  const whole =
    typeof version === 'number' && Number.isInteger(version) && Math.abs(version) <= INT_MAX;
  return {
    id: newId(),
    type_id: typeId,
    record_id: id,
    subject: null,
    user_id: null,
    kind,
    version: whole ? version : null,
  };
}

/** The subject row of an event that carries `feed`, else null; a malformed `feed` is refused. */
function subjectRow(event: OutboxEvent): FeedRow | null {
  const feed: unknown = event.feed;
  if (feed === undefined) return null;
  const refuse = (what: string) => new InvalidChangeError(`event ${event.topic}: the feed ${what}`);
  if (feed === null || typeof feed !== 'object' || Array.isArray(feed))
    throw refuse('is not an object');
  const { subject, userId } = feed as { subject?: unknown; userId?: unknown };
  if (typeof subject !== 'string' || !SUBJECT.test(subject)) {
    throw refuse(`subject must match ${SUBJECT.source}`);
  }
  if (userId !== undefined && !isUuid(userId)) throw refuse('user id must be a UUID');
  return {
    id: newId(),
    type_id: null,
    record_id: null,
    subject,
    user_id: userId ?? null,
    kind: 'subject',
    version: null,
  };
}

// One statement: the change-log rows (none for an empty list), then the one tick. `txid`, `slot`
// and `at` come from the column defaults, so both rows carry this transaction's own number.
const INSERT_FEED = `with logged as (
    insert into tenant.change_log (tenant_id, id, type_id, record_id, subject, user_id, kind, version)
    select $1::uuid, r.id, r.type_id, r.record_id, r.subject, r.user_id, r.kind, r.version
    from jsonb_to_recordset($2::jsonb) as r(id uuid, type_id uuid, record_id uuid, subject text,
      user_id uuid, kind text, version int)
    returning 1)
  insert into feed.ticks (tenant_id) values ($1::uuid)`;

/**
 * Writes the change feed of one change inside its transaction: one `tenant.change_log` row per
 * event of a record topic whose payload names the record by the UUIDs `typeId` and `id` (with its
 * whole-number `version`), then one per event with `feed`, then exactly one `feed.ticks` row. No
 * other value of a payload is written. Called by `commitChange` only, once per transaction.
 */
async function writeFeed(tx: TenantWriteTx, events: readonly OutboxEvent[]): Promise<void> {
  const subjects = events.map(subjectRow);
  const records = events.map(recordRow);
  const rows = [...records, ...subjects].filter((row): row is FeedRow => row !== null);
  await tx.query(INSERT_FEED, [tx.tenantId, JSON.stringify(rows)]);
}

/** Runs one change in one transaction and resolves to what `apply` returned. */
export function commitChange<T>(db: TenantDb, change: Change<T>): Promise<T> {
  return runWriteTransaction(db, async (tx) => {
    await change.authorize(tx);
    for (const check of [...checks]) await check(change as Change<unknown>, tx);
    await change.validate(tx);
    const result = await change.apply(tx);
    // After `apply`: a `writeEvent` there has read the flag already, so this costs no statement.
    const tables = await logTables(tx);
    await writeAudit(tx, tables, change, result);
    const events = await writeOutbox(tx, tables, change, result);
    await writeFeed(tx, events);
    return result;
  });
}

/**
 * The outbox-only transaction: the outbox processor (outbox.ts) and the three functions below,
 * which touch only the outbox (both tables) and `tenant.jobs_done`. Internal; not exported from the
 * package entry point, so it never runs arbitrary SQL for a caller outside this package.
 */
export function runOutboxTransaction<T>(
  db: TenantDb,
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  return runWriteTransaction(db, fn);
}

const INSERT_DONE = `insert into tenant.jobs_done (tenant_id, outbox_id, job)
  values ($1::uuid, $2::uuid, $3) on conflict do nothing`;
// Two jobs that finish the same event in transactions open at the same time cannot see each
// other's `jobs_done` row, so each would find a subscriber missing and the event would stay
// unprocessed for ever. Whoever records with a list therefore takes the event's row lock first:
// the second waits for the first to end, and its later statements see what the first committed.
// The event is in one of the two outbox tables (v2 or the old one); one statement locks it in
// either.
const [OUTBOX_V2, OUTBOX_OLD] = OUTBOX_TABLES as [OutboxTable, OutboxTable];
const lockIn = (table: OutboxTable) => `select 1 from ${table} o
    where o.tenant_id = $1::uuid and o.id = $2::uuid and o.processed_at is null
    for update`;
const LOCK_EVENT = `with v2 as materialized (${lockIn(OUTBOX_V2)}),
    old as materialized (${lockIn(OUTBOX_OLD)})
  select (select count(*) from v2) + (select count(*) from old) as n`;
// Every name of the list (an empty list holds none, a repeated name counts once) has its row; on
// both outbox tables in one statement.
const processIn = (table: OutboxTable) => `update ${table} o set processed_at = now()
  where o.tenant_id = $1::uuid and o.id = $2::uuid and o.processed_at is null
    and not exists (
      select from jsonb_array_elements_text($3::jsonb) as s(job)
      where not exists (
        select from tenant.jobs_done d
        where d.tenant_id = $1::uuid and d.outbox_id = $2::uuid and d.job = s.job))`;
const PROCESS_WHEN_ALL_DONE = `with v2 as (${processIn(OUTBOX_V2)})
  ${processIn(OUTBOX_OLD)}`;
// Whether `job` is recorded already, and the topic of the event while it is open and has not
// failed for good (`failEvent`, as `rebuildPointers` counts it), written before $3 when given: the
// options of `recordEventDone` point at such an event again.
const IS_DONE = `select 1 from tenant.jobs_done d
  where d.tenant_id = $1::uuid and d.outbox_id = $2::uuid and d.job = $3`;
const OPEN_TOPIC = `select o.topic from ${OUTBOX_SOURCE} o
  where o.tenant_id = $1::uuid and o.id = $2::uuid and o.processed_at is null and o.attempts < 10
    and ($3::timestamptz is null or o.created_at < $3::timestamptz)`;
const SETTLE_LIMIT = 500;

function subscriberList(subscribers: unknown): string | null {
  if (subscribers === null) return null;
  if (!Array.isArray(subscribers) || subscribers.some((s) => typeof s !== 'string' || s === '')) {
    throw new TypeError('recordEventDone: subscribers must be a list of job names or null');
  }
  return JSON.stringify(subscribers);
}

/** Options of `recordEventDone` and `markEventDone`. */
export interface EventDoneOptions {
  /**
   * More than one build is alive (T08ES16b): another build may subscribe jobs this list lacks, so
   * the event is not closed. Instead it gets a new pointer (due now), so a dispatcher sends it
   * again and, once one build is left, a run of that build closes it.
   */
  hold?: boolean;
  /**
   * Without `hold`: when the first record of `job` leaves an event written before this time open,
   * it writes a pointer for it (T08ES16b). The build that sent the event may have lacked a job of
   * this list; sent again, it reaches every job of the list and closes.
   */
  pointBefore?: Date;
}

/**
 * Records in the caller's write transaction that `job` has finished the event `outboxId` of the
 * transaction's tenant. With a list of `subscribers`, sets the event's `processed_at` once every
 * name in the list is recorded (an empty list: at once); `null` only records (a staff discard).
 * With a list it holds the event's row lock until the transaction ends, so jobs that finish the
 * same event at once record one after the other and the last of them closes the event. With
 * `hold` (and a list) it never closes the event: the first record of `job` writes a pointer for
 * the open event instead. With `pointBefore` (and a list) the first record of `job` that leaves
 * open an event written before that time writes a pointer for it. Neither points at an event that
 * failed for good.
 */
export async function recordEventDone(
  tx: TenantWriteTx,
  outboxId: string,
  job: string,
  subscribers: readonly string[] | null,
  options: EventDoneOptions = {},
): Promise<void> {
  const id = uuidOf(outboxId, 'recordEventDone: the outbox id');
  if (typeof job !== 'string' || job === '') {
    throw new TypeError('recordEventDone: the job must be a non-empty string');
  }
  const names = subscriberList(subscribers);
  const hold = options.hold === true;
  const before = options.pointBefore ?? null;
  if (before !== null && (!(before instanceof Date) || Number.isNaN(before.getTime()))) {
    throw new TypeError('recordEventDone: pointBefore must be a valid Date');
  }
  // Only the first record of `job` points at the event again: the runner records once more after
  // `ctx.commit`, and that repeat writes no second pointer.
  const points = names !== null && (hold || before !== null);
  if (names !== null) await tx.query(LOCK_EVENT, [tx.tenantId, id]);
  const first = points && (await tx.query(IS_DONE, [tx.tenantId, id, job])).length === 0;
  await tx.query(INSERT_DONE, [tx.tenantId, id, job]);
  if (names === null) return;
  if (!hold) await tx.query(PROCESS_WHEN_ALL_DONE, [tx.tenantId, id, names]);
  if (!first) return;
  // The event stays open while builds overlap (or it was written before this process began and
  // may come from a build without every job of the list): a pointer makes sure a dispatcher
  // sends it again, also when the pointer it came from was deleted before.
  const open = await tx.query<{ topic: string }>(OPEN_TOPIC, [
    tx.tenantId,
    id,
    hold || before === null ? null : before.toISOString(),
  ]);
  const topic = open[0]?.topic;
  if (topic !== undefined) await writePointer(tx, { outboxId: id, topic, runAt: new Date() });
}

/** `recordEventDone` in a small write transaction of its own; repeating it changes nothing. */
export function markEventDone(
  db: TenantDb,
  outboxId: string,
  job: string,
  subscribers: readonly string[] | null,
  options: EventDoneOptions = {},
): Promise<void> {
  return runOutboxTransaction(db, (tx) => recordEventDone(tx, outboxId, job, subscribers, options));
}

/**
 * Sets `processed_at` for the given unprocessed outbox rows of this tenant (events nobody
 * subscribed to), in either outbox table; at most 500 ids. Resolves to the number of rows it set.
 */
export async function settleEvents(db: TenantDb, outboxIds: readonly string[]): Promise<number> {
  if (!Array.isArray(outboxIds) || outboxIds.length > SETTLE_LIMIT) {
    throw new RangeError(`settleEvents: give a list of at most ${SETTLE_LIMIT} outbox ids`);
  }
  for (const id of outboxIds) uuidOf(id, 'settleEvents: an outbox id');
  if (outboxIds.length === 0) return 0;
  return runOutboxTransaction(db, async (tx) => (await settleOutboxRows(tx, outboxIds)).length);
}

/**
 * Sets the event's `attempts` to 10, in either outbox table: it failed for good, so a rebuild does
 * not start it again.
 */
export async function failEvent(db: TenantDb, outboxId: string): Promise<void> {
  const id = uuidOf(outboxId, 'failEvent: the outbox id');
  await runOutboxTransaction(db, async (tx) => {
    await updateOutboxRow(tx, id, { attempts: 10 });
  });
}

/**
 * Adds 1 to 500 page views to `tenant.site_beacons`, without an audit row and without an event
 * (docs/contracts/tenancy.md 5.1), and changes nothing else. A row whose visitor is gone, or is of
 * another site, is not written. The visitor's row is read under a lock, so a consent taken back a
 * moment ago holds whatever the caller believed: without advertising the `cut` source is stored, with
 * it the `whole` one, or `cut` when no whole one was given. Answers how many rows were written.
 */
export async function insertBeacon(db: TenantDb, rows: readonly BeaconRow[]): Promise<number> {
  const json = beaconRowsJson(rows);
  const written = await runWriteTransaction(db, (tx) =>
    tx.query(INSERT_BEACONS, [tx.tenantId, json]),
  );
  return written.length;
}
