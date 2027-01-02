// The job `sites.entries.tell` (track TWS8, autobuild/SPEC.md Q45.806, Q45.808): it tells people what
// came in and what waits, and staff how much waits. It is queued in the change that ends an entry,
// that stores a doubtful one, that writes a code or that deletes one, by the first sending over the
// day's limit, and once a day. Whatever queued it, it looks for itself at what there is to tell, so a
// run that comes twice, or too late, tells nothing twice and forgets nothing:
//
//   sites.entry_new       what became a lead: who is responsible for the lead, else the administrators;
//                         each at most once in `TELL_EVERY_MS`, what came meanwhile in one notice after
//                         it; on a day over its limit at most once in `TELL_EVERY_OVER_MS` until it ends
//   sites.entries_waiting what waits for a person: the administrators, once a UTC day
//   sites.entries_over    the day's limit was passed: the administrators, once for that day
//
// One waiting run stands for all. Who was told a short while ago hears the rest when that time is
// over, and one run waits for it: an event of this job whose time has not come. It says who waits
// (`waits`) and under which limit and administrators that was so (`seen`). A run that finds it there
// looks at its own entry alone and ends, unless its entry is for people who wait for nothing, or limit
// or administrators are others now: then the next moment may be an earlier one, and it reads
// everything. So does the first one five minutes after everything was read (`read`): on a day over
// its limit a lead that waits may be given to somebody who was told nothing yet, and no run that
// looks at its own entry sees that. Nothing is lost by ending: times are those of the database, so the waiting run reads
// after its time has come, and by then every entry of a run that saw it wait is stored. Once its time
// has come it stands for nobody, whatever becomes of it: who comes then reads for itself. The
// waiting run is written in the change that tells, under the same lock, and takes the place of the
// one before it. When a run fails for good another one is queued (`tellLater`), and every daily run
// reads everything.
//
// The figures are read and written under a lock of their own, so the last reading is the one that stays.
//
// A notification holds ids and numbers alone. Who is responsible is read with the rights of an
// administrator, not with the system's. The parts are changes of their own (`commitChange`, not
// `ctx.commit`, which would end the event after the first), and a part with nothing to do writes
// nothing.
import { createHash } from 'node:crypto';
import { siteLimitsOf } from '@erp/config';
import {
  commitChange,
  type Json,
  OUTBOX_SOURCE,
  type OutboxEvent,
  platformApi,
  settleOutboxRows,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type FailedContext,
  type JobContext,
  jobByName,
  jobEvent,
} from '@erp/jobs';
import { GET_MANY_IDS_MAX, NotFoundError } from '@erp/records';
import {
  SITES_ENTRIES_OVER,
  SITES_ENTRIES_WAITING,
  SITES_ENTRY_NEW,
} from '../../notifications/kinds.ts';
import { notifyAll } from '../../notifications/notify.ts';
import { type Recipient, recipientAccess } from '../../notifications/recipient.ts';
import { tenantAdmins } from '../../tenant-admins.ts';
import { readEntryBinding } from './binding.ts';
import { WAITS } from './notice.ts';
import { ask, SITES_TELL_JOB, UUID } from './store.ts';

/** A person hears of new entries at most once in this time. */
export const TELL_EVERY_MS = 5 * 60_000;
/** The same on a UTC day that is over the limit of the workspace's forms, until that day ends. */
export const TELL_EVERY_OVER_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
/**
 * The most new entries one run tells of: what the door takes in an hour from three sites before all
 * is suspect, so that the one notice of an hour has the whole number.
 */
const SLICE = 6_000;
/** The most administrators whose rights are tried for reading who is responsible. */
const READERS_MAX = 5;

/** What of a workspace waits for a person, in all and with a code, for staff. */
export const WAITING_METRIC = 'site_entries_waiting';
export const STUCK_METRIC = 'site_entries_stuck';

/**
 * Test seam: the figures are read and not written; everything is read and nothing told; told and not
 * committed; all is done and the run not recorded as done. Empty in the product.
 */
export const tellHooks: {
  at?: (seam: 'figures' | 'read' | 'told' | 'end') => void | Promise<void>;
} = {};

/** Nothing was to be told: thrown inside a change, which then writes nothing. */
class NothingToTell extends Error {}

/** Only one run at a time does `what` for the workspace, until its transaction ends. */
const alone = (tx: TenantReadTx, what: 'tell' | 'figures') =>
  ask(tx, 'select pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `site-entries.${what}:${tx.tenantId}`,
  ]);

/**
 * One telling as a change of its own; null: there was nothing to tell. `events`: what it queues, and
 * that somebody was told.
 */
async function change<T>(
  ctx: Pick<JobContext, 'db' | 'actor' | 'tenantId'>,
  kind: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  detail: (result: T) => { [key: string]: Json },
  events: (result: T, told: OutboxEvent) => OutboxEvent[] = (_result, told) => [told],
): Promise<T | null> {
  try {
    return await commitChange<T>(ctx.db, {
      actor: ctx.actor,
      action: 'site.entries.tell',
      object: { kind: 'tenant', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // Two runs at the same moment would both find a person they have told nothing yet.
        await alone(tx, 'tell');
        return apply(tx);
      },
      audit: (result) => ({ kind, ...detail(result) }),
      events: (result) => events(result, { topic: 'site.entries.told', payload: { kind } }),
    });
  } catch (error) {
    if (error instanceof NothingToTell) return null;
    throw error;
  }
}

// ---------- the one run that waits ----------

interface Plan {
  /** When somebody can be told again, in milliseconds. */
  until: number;
  /** Whose entries wait for it. */
  waits: readonly string[];
  /** `seenOf` when it was written; '' for one that stands for nobody else. */
  seen: string;
  /** When everything was read for it, in milliseconds; 0: it was not. */
  read: number;
  /** The day over its limit this run still has to tell. */
  over: string | null;
  /** It follows a run that failed for good. */
  again: boolean;
}
type WaitingRun = Plan & { id: string };

/** What decides, beside the entries, who can be told when. */
const seenOf = (max: number, admins: readonly string[]): string =>
  createHash('sha256')
    .update(JSON.stringify([max, admins]))
    .digest('hex')
    .slice(0, 32);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The day an event says is over its limit; null for anything else. */
function overDay(payload: unknown): string | null {
  const day = (payload as { over?: unknown } | null | undefined)?.over;
  if (typeof day !== 'string' || !DAY.test(day)) return null;
  const at = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
}
/** The entry an event is of; null for anything else. */
function entryIdOf(payload: unknown): string | null {
  const id = (payload as { entryId?: unknown } | null | undefined)?.entryId;
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;
}

/**
 * The runs of this job whose time has not come at `now`, the earliest first: one at most, but for a
 * moment. Found by the index of what is not delivered, behind everything that is due. Never the run
 * of `ctx` itself: one that came before its time, for the clock of the database was set back, would
 * else leave everything to itself and end.
 */
async function waitingRuns(
  ctx: Pick<JobContext, 'event'>,
  tx: TenantReadTx,
  now: Date,
): Promise<WaitingRun[]> {
  const rows = await ask<{ id: string; at: Date; payload: Json }>(
    tx,
    `select o.id::text as id, o.available_at as at, o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = $2 and o.processed_at is null
        and o.available_at > $3::timestamptz
      order by o.available_at, o.id`,
    [tx.tenantId, `job.${SITES_TELL_JOB}`, now.toISOString()],
  );
  const others = rows.filter(({ id }) => id !== ctx.event?.id);
  return others.map(({ id, at, payload }) => {
    const { waits, seen, read, again } = (payload ?? {}) as Record<string, unknown>;
    return {
      id,
      until: new Date(at).getTime(),
      waits: Array.isArray(waits) ? waits.filter((one) => typeof one === 'string') : [],
      seen: typeof seen === 'string' ? seen : '',
      read: typeof read === 'number' ? read : 0,
      over: overDay(payload),
      again: again === true,
    };
  });
}

/**
 * The event of the run that waits from now on, in place of those of `there`, which end here; never
 * later than one of them, for it may know of an entry this run has not read. Null: the one that is
 * there says the same. The caller holds the lock `tell`.
 */
async function waitInPlaceOf(
  tx: TenantWriteTx,
  there: readonly WaitingRun[],
  plan: Plan,
): Promise<OutboxEvent | null> {
  const until = Math.min(plan.until, ...there.map((run) => run.until));
  const payload = ({ waits, seen, read, over, again }: Plan) => ({
    waits: [...waits].sort(),
    seen,
    read,
    ...(over === null ? {} : { over }),
    ...(again ? { again } : {}),
  });
  const next = payload({ ...plan, over: plan.over ?? there.find((run) => run.over)?.over ?? null });
  const [first, ...more] = there;
  if (first && more.length === 0 && first.until === until) {
    if (JSON.stringify(payload(first)) === JSON.stringify(next)) return null;
  }
  await settleOutboxRows(
    tx,
    there.map(({ id }) => id),
  );
  return jobEvent(SITES_TELL_JOB, next, { runAt: new Date(until) });
}

/**
 * A run failed for good: another one comes after it, in five minutes and, when that fails too, every
 * hour, so that what was left to tell does not wait for the next enquiry. Where one waits already,
 * that one does it, and comes as early: what failed may have been for somebody else.
 */
export async function tellLater(ctx: FailedContext): Promise<void> {
  const payload = ctx.event?.payload;
  const over = overDay(payload);
  const after = (payload as { again?: unknown } | undefined)?.again === true;
  await change(
    ctx,
    'failed',
    async (tx) => {
      const [clock] = await ask<{ now: Date }>(tx, 'select clock_timestamp() as now', []);
      const now = new Date((clock as { now: Date }).now);
      const there = await waitingRuns(ctx, tx, now);
      const [first] = there;
      const next = await waitInPlaceOf(tx, there, {
        until: now.getTime() + (after ? TELL_EVERY_OVER_MS : TELL_EVERY_MS),
        waits: first?.waits ?? [],
        seen: first?.seen ?? '',
        read: first?.read ?? 0,
        over,
        again: first?.again ?? true,
      });
      if (next === null) throw new NothingToTell();
      return next;
    },
    () => ({}),
    (next) => [next],
  );
}

// ---------- what became a lead ----------

type NewEntry = { id: string; typeId: string; recordId: string };

const UNTOLD = `e.tenant_id = $1::uuid and e.state = 'done' and e.told_at is null
  and e.type_id is not null and e.record_id is not null`;
const NEW_COLUMNS =
  'e.id::text as id, e.type_id::text as "typeId", e.record_id::text as "recordId"';

const untold = (tx: TenantReadTx): Promise<NewEntry[]> =>
  ask<NewEntry>(
    tx,
    `select ${NEW_COLUMNS} from tenant.site_entries e where ${UNTOLD}
      order by e.created_at, e.id limit ${SLICE}`,
    [tx.tenantId],
  );

/** The entry `entryId`, when it is one that is still to be told. */
const untoldOne = async (tx: TenantReadTx, entryId: string): Promise<NewEntry | null> => {
  const [entry] = await ask<NewEntry>(
    tx,
    `select ${NEW_COLUMNS} from tenant.site_entries e where ${UNTOLD} and e.id = $2::uuid`,
    [tx.tenantId, entryId],
  );
  return entry ?? null;
};

/** The members of this run, each with the rights they have now; null for who is none any more. */
function members(ctx: JobContext): (userId: string) => Promise<Recipient | null> {
  const known = new Map<string, Promise<Recipient | null>>();
  return (userId) => {
    let access = known.get(userId);
    if (!access) {
      access = recipientAccess(ctx.db, ctx.tenantId, userId, ctx.actor.requestId);
      known.set(userId, access);
    }
    return access;
  };
}
type MemberOf = ReturnType<typeof members>;

/** The values of these records as the member reads them, by record id. */
async function readAs(
  member: Recipient,
  typeId: string,
  recordIds: readonly string[],
): Promise<Map<string, Record<string, unknown>>> {
  const found = new Map<string, Record<string, unknown>>();
  for (let at = 0; at < recordIds.length; at += GET_MANY_IDS_MAX) {
    try {
      const rows = await member.store.getMany(typeId, recordIds.slice(at, at + GET_MANY_IDS_MAX));
      for (const { id, values } of rows) found.set(id, values);
    } catch (error) {
      // A type the published configuration no longer has.
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return found;
}

/**
 * Whom each entry is told: the responsible person of its lead, when that is a member who may read the
 * lead; else the administrators, so that an entry is not told to somebody who cannot open it.
 */
async function recipientsOf(
  ctx: JobContext,
  entries: readonly NewEntry[],
  admins: readonly string[],
  memberOf: MemberOf,
): Promise<Map<string, readonly string[]>> {
  const to = new Map<string, readonly string[]>(entries.map(({ id }) => [id, admins]));
  const responsible = new Map<string, string>();
  let left = entries;
  for (const userId of admins.slice(0, READERS_MAX)) {
    if (left.length === 0) break;
    const reader = await memberOf(userId);
    if (reader === null) continue;
    const binding = await readEntryBinding(ctx.db, reader.access.schema);
    const assignee = binding?.assignee;
    if (!binding || !assignee) break;
    // To this one the field is not shown: that nobody stands there says nothing. The next may see it.
    const rule = reader.access.policy.types[binding.typeId] ?? reader.access.policy.all;
    if (rule?.hidden.includes(assignee)) continue;
    left = left.filter(({ typeId }) => typeId === binding.typeId);
    const values = await readAs(reader, binding.typeId, [
      ...new Set(left.map(({ recordId }) => recordId)),
    ]);
    for (const { recordId } of left) {
      const person = values.get(recordId)?.[assignee];
      if (typeof person === 'string' && person !== '') responsible.set(recordId, person);
    }
    // One that is there without a responsible person needs no second reader.
    left = left.filter(({ recordId }) => !values.has(recordId));
  }

  for (const userId of new Set(responsible.values())) {
    const own = entries.filter(({ recordId }) => responsible.get(recordId) === userId);
    const member = await memberOf(userId);
    if (member === null) continue;
    for (const typeId of new Set(own.map((entry) => entry.typeId))) {
      const of = own.filter((entry) => entry.typeId === typeId);
      const readable = await readAs(member, typeId, [
        ...new Set(of.map(({ recordId }) => recordId)),
      ]);
      for (const { id, recordId } of of) if (readable.has(recordId)) to.set(id, [userId]);
    }
  }
  return to;
}

/**
 * The entries that can be told now: none of whose recipients was told within the time. Who shares an
 * entry with somebody who waits, waits too, also over a third: told alone in turns, two people would
 * keep the entry they share untold for ever. `waits`: everybody who waits.
 */
function tellable(
  entries: readonly NewEntry[],
  to: ReadonlyMap<string, readonly string[]>,
  busy: ReadonlySet<string>,
): { open: NewEntry[]; waits: string[] } {
  const waits = new Set(busy);
  let rest = [...entries];
  for (;;) {
    const held = rest.filter(({ id }) => (to.get(id) ?? []).some((userId) => waits.has(userId)));
    if (held.length === 0) return { open: rest, waits: [...waits] };
    for (const { id } of held) for (const userId of to.get(id) ?? []) waits.add(userId);
    const gone = new Set(held.map(({ id }) => id));
    rest = rest.filter(({ id }) => !gone.has(id));
  }
}

/**
 * Until when somebody who was told at `told` is told nothing more. On a day that is over its limit
 * that is an hour, but not past the day's end: from then on the five minutes hold again.
 */
function quietUntil(told: number, now: Date, isOver: boolean): number {
  if (!isOver) return told + TELL_EVERY_MS;
  const nextDay = (Math.floor(now.getTime() / DAY_MS) + 1) * DAY_MS;
  return Math.min(told + TELL_EVERY_OVER_MS, Math.max(nextDay, told + TELL_EVERY_MS));
}

/** What a run knows of the workspace at its moment. */
interface Moment {
  now: Date;
  admins: readonly string[];
  features: readonly string[];
  memberOf: MemberOf;
  /** `seenOf` of now. */
  seen: string;
}

/**
 * Whom this run's own entry is for, when somebody might be told sooner than the waiting run comes;
 * null: `run` does all there is to do. What it reads is the same however many entries wait. None, when
 * everything is to be read for another reason.
 */
async function mayBeSooner(
  ctx: JobContext,
  run: WaitingRun,
  { now, admins, memberOf, seen }: Moment,
): Promise<readonly string[] | null> {
  // The daily run leans on nobody.
  if (ctx.event === undefined || run.seen !== seen) return [];
  // Whom the others wait for may have changed since: seen after five minutes, not after the hour.
  if (now.getTime() - run.read >= TELL_EVERY_MS) return [];
  const entryId = entryIdOf(ctx.event.payload);
  const entry = entryId === null ? null : await ctx.db.read((tx) => untoldOne(tx, entryId));
  if (entry === null) return null;
  const to = (await recipientsOf(ctx, [entry], admins, memberOf)).get(entry.id) ?? [];
  return to.length === 0 || to.some((userId) => run.waits.includes(userId)) ? null : to;
}

/**
 * Tells of `found`, what became a lead, and leaves the rest to the one run that waits. `isOver`: the
 * day of `now` is over its limit. `asked`: whom the entry is for that had this run read everything.
 */
async function tellNew(
  ctx: JobContext,
  { now, admins, features, memberOf, seen }: Moment,
  isOver: boolean,
  found: readonly NewEntry[],
  asked: readonly string[],
): Promise<void> {
  const to = await recipientsOf(ctx, found, admins, memberOf);
  const reachable = found.filter(({ id }) => (to.get(id) ?? []).length > 0);
  await tellHooks.at?.('read');
  if (reachable.length === 0) return;

  await change(
    ctx,
    SITES_ENTRY_NEW.key,
    async (tx) => {
      const entries = await ask<NewEntry>(
        tx,
        `select ${NEW_COLUMNS} from tenant.site_entries e
          where ${UNTOLD} and e.id = any($2::uuid[]) order by e.id for update`,
        [tx.tenantId, reachable.map(({ id }) => id)],
      );
      const people = [...new Set(entries.flatMap(({ id }) => to.get(id) ?? []))];
      const since = new Date(now.getTime() - TELL_EVERY_OVER_MS).toISOString();
      const told = await ask<{ userId: string; at: string }>(
        tx,
        `select n.user_id::text as "userId", max(n.created_at)::text as at
           from tenant.notifications n
          where n.tenant_id = $1::uuid and n.user_id = any($2::uuid[]) and n.kind = $3
            and n.created_at > $4::timestamptz
          group by n.user_id`,
        [tx.tenantId, people, SITES_ENTRY_NEW.key, since],
      );
      const quiet = told
        .map(({ userId, at }) => ({
          userId,
          until: quietUntil(new Date(at).getTime(), now, isOver),
        }))
        .filter(({ until }) => until > now.getTime());
      const { open, waits } = tellable(entries, to, new Set(quiet.map(({ userId }) => userId)));
      // The first of them: with the last one a person would wait for somebody else's time too.
      let until = quiet.length > 0 ? Math.min(...quiet.map((one) => one.until)) : null;
      if (found.length === SLICE) {
        // There are more than one run reads: at once when nobody waits. Else who was asked about and
        // has nothing among these waits too, for no run reads further before these are told.
        until ??= now.getTime() + 1_000;
        const people = new Set([...to.values()].flat());
        waits.push(...asked.filter((userId) => !people.has(userId)));
      }
      const read = now.getTime();
      const plan = until === null ? null : { until, waits, seen, read, over: null, again: false };
      const next = plan && (await waitInPlaceOf(tx, await waitingRuns(ctx, tx, now), plan));
      if (open.length === 0) {
        if (next === null) throw new NothingToTell();
        return { entries: 0, next };
      }

      // Those with the same entries get the same notice.
      const notices = new Map<string, { userIds: string[]; entries: NewEntry[] }>();
      for (const userId of people) {
        const own = open.filter(({ id }) => to.get(id)?.includes(userId));
        if (own.length === 0) continue;
        const key = own.map(({ id }) => id).join();
        const notice = notices.get(key) ?? { userIds: [], entries: own };
        notice.userIds.push(userId);
        notices.set(key, notice);
      }
      for (const { userIds, entries: own } of notices.values()) {
        // Ids are made in the order of time.
        const newest = own.at(-1) as NewEntry;
        await notifyAll(
          tx,
          {
            kind: SITES_ENTRY_NEW.key,
            userIds,
            typeId: newest.typeId,
            recordId: newest.recordId,
            subject: { count: own.length },
          },
          { features },
        );
      }
      // Told also when nobody wants such notices: the entry is not kept for a day they do.
      await ask(
        tx,
        `update tenant.site_entries set told_at = now()
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [tx.tenantId, open.map(({ id }) => id)],
      );
      await tellHooks.at?.('told');
      return { entries: open.length, next };
    },
    ({ entries }) => ({ entries }),
    ({ entries, next }, told) => [...(entries > 0 ? [told] : []), ...(next ? [next] : [])],
  );
}

// ---------- what waits, and a day over its limit ----------

/** One notice to the administrators with a key for the day; nothing when one of them has it. */
async function tellAdminsOnce(
  ctx: JobContext,
  notice: { kind: string; day: string; subject: { [key: string]: Json } },
  admins: readonly string[],
  features: readonly string[],
): Promise<void> {
  const dedupeKey = `${notice.kind}:${notice.day}`;
  const told = (tx: TenantReadTx) =>
    ask(
      tx,
      `select 1 from tenant.notifications n
        where n.tenant_id = $1::uuid and n.user_id = any($2::uuid[]) and n.dedupe_key = $3 limit 1`,
      [tx.tenantId, admins, dedupeKey],
    );
  if (admins.length === 0 || (await ctx.db.read(told)).length > 0) return;
  await change(
    ctx,
    notice.kind,
    async (tx) => {
      if ((await told(tx)).length > 0) throw new NothingToTell();
      const given = { kind: notice.kind, userIds: [...admins], subject: notice.subject, dedupeKey };
      const { created } = await notifyAll(tx, given, { features });
      if (created === 0) throw new NothingToTell();
      return created;
    },
    (created) => ({ day: notice.day, created }),
  );
}

interface Waiting {
  count: number;
  suspect: number;
  unbound: number;
  refused: number;
  stuck: number;
}
async function waiting(tx: TenantReadTx): Promise<Waiting> {
  const [row] = await ask<Waiting & Record<string, unknown>>(
    tx,
    `select count(*)::int as count,
            count(*) filter (where e.suspect)::int as suspect,
            count(*) filter (where e.error_code = 'no_binding')::int as unbound,
            count(*) filter (where e.error_code = 'lead_refused')::int as refused,
            count(*) filter (where e.error_code is not null)::int as stuck
       from tenant.site_entries e where ${WAITS}`,
    [tx.tenantId],
  );
  return row as Waiting;
}

/** How many entries came on a UTC day, those of every kind and state. */
async function cameOn(tx: TenantReadTx, day: string): Promise<number> {
  const [row] = await ask<{ n: number }>(
    tx,
    `select count(*)::int as n from tenant.site_entries e
      where e.tenant_id = $1::uuid and e.created_at >= ($2::date)::timestamp at time zone 'UTC'
        and e.created_at < ($2::date + 1)::timestamp at time zone 'UTC'`,
    [tx.tenantId, day],
  );
  return row?.n ?? 0;
}

/**
 * Whether the UTC day `day` is over the limit of the workspace's forms, as the database has it: more
 * of their entries than the limit are there, or the administrators were told so. What a process
 * of the websites remembers (`day.ts`) is not asked; and the notice keeps the day over its limit when
 * entries of it are discarded.
 */
async function isOverLimit(
  ctx: JobContext,
  day: string,
  max: number,
  admins: readonly string[],
): Promise<boolean> {
  if (max <= 0) return true;
  const [row] = await ctx.db.read((tx) =>
    ask<{ over: boolean }>(
      tx,
      `select (select count(*) from tenant.site_entries e
                where e.tenant_id = $1::uuid and e.kind = 'form'
                  and e.created_at >= ($2::date)::timestamp at time zone 'UTC'
                  and e.created_at < ($2::date + 1)::timestamp at time zone 'UTC') > $3::bigint
              or exists (select 1 from tenant.notifications n
                where n.tenant_id = $1::uuid and n.user_id = any($4::uuid[])
                  and n.dedupe_key = $5) as over`,
      [tx.tenantId, day, max, admins, `${SITES_ENTRIES_OVER.key}:${day}`],
    ),
  );
  return row?.over === true;
}

/**
 * What waits, and today's figures of it for staff; a zero only where the newest one was none, to end
 * an alarm. Whoever reads later writes later: the lock is held from the reading to the end of the
 * writing, and a run that lost it meanwhile with its connection fails and comes again. `now` is the
 * time of the database, unless one is given.
 */
const measure = (ctx: JobContext, given?: Date): Promise<{ stand: Waiting; now: Date }> =>
  ctx.db.read(async (tx) => {
    await alone(tx, 'figures');
    const [clock] = await ask<{ now: Date }>(tx, 'select clock_timestamp() as now', []);
    const now = given ?? new Date((clock as { now: Date }).now);
    const stand = await waiting(tx);
    await tellHooks.at?.('figures');
    const before = await platformApi().usage_now(ctx.tenantId);
    const figures = { [WAITING_METRIC]: stand.count, [STUCK_METRIC]: stand.stuck };
    const day = dayOf(now);
    const items = Object.entries(figures)
      .filter(
        ([metric, value]) =>
          value > 0 || Number(before.find((one) => one.metric === metric)?.latest ?? 0) > 0,
      )
      .map(([metric, value]) => ({ tenantId: ctx.tenantId, day, metric, value, set: true }));
    if (items.length > 0) await platformApi().usage_add(items);
    return { stand, now };
  });

const dayOf = (now: Date): string => now.toISOString().slice(0, 10);

/** One run of `sites.entries.tell` at `now` (default: the current time of the database). */
export async function tellEntries(ctx: JobContext, options: { now?: Date } = {}): Promise<void> {
  const over = overDay(ctx.event?.payload);
  const { stand, now } = await measure(ctx, options.now);
  const day = dayOf(now);

  const [run] = await ctx.db.read((tx) => waitingRuns(ctx, tx, now));
  let some = run ? [] : await ctx.db.read(untold);
  if (!run && some.length === 0 && stand.count === 0 && over === null) return;
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  const features = runtime?.features ?? [];
  const admins = (await tenantAdmins(ctx.tenantId)).map(({ userId }) => userId.toLowerCase());
  const max = siteLimitsOf(runtime?.limits ?? {}).entriesDay;
  const seen = seenOf(max, admins);
  const moment: Moment = { now, admins, features, memberOf: members(ctx), seen };

  const asked = run ? await mayBeSooner(ctx, run, moment) : [];
  if (run && asked !== null) some = await ctx.db.read(untold);
  if (some.length > 0) {
    const isOver = await isOverLimit(ctx, day, max, admins);
    await tellNew(ctx, moment, isOver, some, asked ?? []);
  }
  if (stand.count > 0) {
    const { stuck: _stuck, ...subject } = stand;
    await tellAdminsOnce(ctx, { kind: SITES_ENTRIES_WAITING.key, day, subject }, admins, features);
  }
  if (over !== null) {
    const count = await ctx.db.read((tx) => cameOn(tx, over));
    await tellAdminsOnce(
      ctx,
      { kind: SITES_ENTRIES_OVER.key, day: over, subject: { count } },
      admins,
      features,
    );
  }
  await tellHooks.at?.('end');
}

/**
 * Defines the job and its daily run, unless this process knows them already. It runs under `core`:
 * what was sent before the websites were switched off is still told.
 */
export function registerSiteEntryTellJob(): void {
  if (jobByName(SITES_TELL_JOB)) return;
  const tell = defineJob({
    name: SITES_TELL_JOB,
    queue: 'automation',
    feature: 'core',
    // An enquiry must not be lost over a bill.
    account: 'records',
    handler: (ctx) => tellEntries(ctx),
    failed: tellLater,
  });
  defineSchedule({ name: SITES_TELL_JOB, job: tell, everySeconds: 86_400 });
}
