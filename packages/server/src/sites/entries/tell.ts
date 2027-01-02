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
// A notification holds ids and numbers alone. Who is responsible is read with the rights of an
// administrator, not with the system's. The parts are changes of their own (`commitChange`, not
// `ctx.commit`, which would end the event after the first), and a part with nothing to do writes
// nothing.
import { siteLimitsOf } from '@erp/config';
import {
  commitChange,
  type Json,
  platformApi,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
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
import { ask, SITES_TELL_JOB } from './store.ts';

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

/** Nothing was to be told: thrown inside a change, which then writes nothing. */
class NothingToTell extends Error {}

/** One telling as a change of its own; null: there was nothing to tell. */
async function change<T>(
  ctx: JobContext,
  kind: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  detail: (result: T) => { [key: string]: Json },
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
        await ask(tx, 'select pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `site-entries.tell:${ctx.tenantId}`,
        ]);
        return apply(tx);
      },
      audit: (result) => ({ kind, ...detail(result) }),
      events: () => [{ topic: 'site.entries.told', payload: { kind } }],
    });
  } catch (error) {
    if (error instanceof NothingToTell) return null;
    throw error;
  }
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
 * keep the entry they share untold for ever.
 */
function tellable(
  entries: readonly NewEntry[],
  to: ReadonlyMap<string, readonly string[]>,
  busy: ReadonlySet<string>,
): NewEntry[] {
  const waits = new Set(busy);
  let rest = [...entries];
  for (;;) {
    const held = rest.filter(({ id }) => (to.get(id) ?? []).some((userId) => waits.has(userId)));
    if (held.length === 0) return rest;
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

/**
 * Tells of `found`, what became a lead; the seconds after which the rest can be told, or null.
 * `isOver`: the day of `now` is over its limit.
 */
async function tellNew(
  ctx: JobContext,
  now: Date,
  isOver: boolean,
  found: readonly NewEntry[],
  admins: readonly string[],
  features: readonly string[],
  memberOf: MemberOf,
): Promise<number | null> {
  const to = await recipientsOf(ctx, found, admins, memberOf);
  const reachable = found.filter(({ id }) => (to.get(id) ?? []).length > 0);
  if (reachable.length === 0) return null;

  let wait: number | null = found.length === SLICE ? 1 : null;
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
      if (quiet.length > 0) {
        // The first of them: with the last one a person would wait for somebody else's time too.
        const first = Math.min(...quiet.map(({ until }) => until));
        wait = Math.max(1, Math.ceil((first - now.getTime()) / 1000));
      }
      const open = tellable(entries, to, new Set(quiet.map(({ userId }) => userId)));
      if (open.length === 0) throw new NothingToTell();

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
      return open.length;
    },
    (entries) => ({ entries }),
  );
  return wait;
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

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The day an event says is over its limit; null for anything else. */
function overDay(payload: unknown): string | null {
  const day = (payload as { over?: unknown } | null | undefined)?.over;
  if (typeof day !== 'string' || !DAY.test(day)) return null;
  const at = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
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

/** Today's figures for staff; a zero only where the newest one was none, to end an alarm. */
async function measure(ctx: JobContext, day: string, now: Waiting): Promise<void> {
  const before = await platformApi().usage_now(ctx.tenantId);
  const figures = { [WAITING_METRIC]: now.count, [STUCK_METRIC]: now.stuck };
  const items = Object.entries(figures)
    .filter(
      ([metric, value]) =>
        value > 0 || Number(before.find((one) => one.metric === metric)?.latest ?? 0) > 0,
    )
    .map(([metric, value]) => ({ tenantId: ctx.tenantId, day, metric, value, set: true }));
  if (items.length > 0) await platformApi().usage_add(items);
}

/** One run of `sites.entries.tell` at `now` (default: the current time). */
export async function tellEntries(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const now = options.now ?? new Date();
  const day = now.toISOString().slice(0, 10);
  const over = overDay(ctx.event?.payload);
  const stand = await ctx.db.read(waiting);
  await measure(ctx, day, stand);

  const some = await ctx.db.read(untold);
  if (some.length === 0 && stand.count === 0 && over === null) return;
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  const features = runtime?.features ?? [];
  const admins = (await tenantAdmins(ctx.tenantId)).map(({ userId }) => userId.toLowerCase());

  let wait: number | null = null;
  if (some.length > 0) {
    const max = siteLimitsOf(runtime?.limits ?? {}).entriesDay;
    const isOver = await isOverLimit(ctx, day, max, admins);
    wait = await tellNew(ctx, now, isOver, some, admins, features, members(ctx));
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
  if (wait !== null) return { again: { afterSeconds: wait } };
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
  });
  defineSchedule({ name: SITES_TELL_JOB, job: tell, everySeconds: 86_400 });
}
