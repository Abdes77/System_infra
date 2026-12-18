// K1, the schedule (track TSCH, step TSCHS11): the attack cases of autobuild/SPEC.md Q37.39 and
// docs/design/part-37.md 5, written apart from the schedule's code. Tenant A is the attacker's, B
// the target; case 12 adds a tenant C with a Calendly link of its own. A, B and C are each linked
// to Calendly (the fake of Calendly's API behind the real gate). Every case is titled
// `TSCH attack <n>: …`; the line of code each case guards is named in its comment.
//
//   1  an unsigned delivery for A's route: 401, nothing written in A or B;
//   2  a delivery for A's route signed with B's signing key: 401, nothing written;
//   3  a delivery signed 181 s ago or 181 s ahead: 401; one signed 170 s ago is taken, once;
//   4  an unknown route key, a malformed one and a bad signature: the same status, body, headers;
//   5  a delivery for A's route lands only in A, whatever host it is sent to;
//   6  B can neither claim, release nor find A's route as its own, not through the platform
//      functions nor through `schedule.calendly.connect` with A's connection id or route key;
//   7  a member without create on bookings cannot book (FORBIDDEN, no live hold left); one without
//      update cannot cancel;
//   8  concurrent `schedule.book` calls for one slot, all past the slot check at once: one booking,
//      one hold;
//   9  the same span booked in A and in B succeeds in both, also while A's lock is held;
//  10  `schedule.cancel` and `schedule.bookings.upcoming` of A never return or change B's booking;
//      `schedule.slots` of A is the same whether or not B has bookings;
//  11  the schedule's system store of A refuses every other type id of A and every type of B, for
//      each of its methods;
//  12  `schedule.holds.sweep` and `schedule.calendly.sync` run for A change nothing of B or C, and
//      no signing key or route key is in an answer, audit row, event, job failure, call record or
//      log line.
//
// The member of A holds `x_sched_no_create` (reads and updates bookings, creates none), the spare
// user `x_sched_no_update` (reads and creates bookings, updates none); both roles are published
// in A by this file.
import './faults.ts';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { commitChange, PlatformApiError, platformApi, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { ListQuery, RecordStore, TotalsQuery } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { registerServerJobs } from '../../src/index.ts';
import { scheduleHookClock } from '../../src/routes/schedule-hooks.ts';
import {
  CALENDLY_HOOK_PATH,
  CALENDLY_ROUTE_KIND,
  calendlyCallbackUrl,
  connectCalendly,
  newCalendlyRouteKey,
  openCalendlySigningKey,
  readCalendly,
} from '../../src/schedule/calendly.ts';
import { SCHEDULE_CALENDLY_SYNC_JOB, SCHEDULE_HOLDS_SWEEP_JOB } from '../../src/schedule/jobs.ts';
import { ScheduleTypeNotBoundError, scheduleRecords } from '../../src/schedule/records.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { formsOf, foundIn, type Needle } from '../connectors/needles.ts';
import { calendlyInviteeDelivery, inviteeUri } from '../schedule/calendly-fixtures.ts';
import {
  CALENDLY_FEATURES,
  CALENDLY_SIGNATURE_HEADER,
  type CalendlyFake,
  calendlyTenant,
  connectTenant,
  signCalendlyDelivery,
  startCalendlyFake,
} from '../schedule/calendly-support.ts';
import type { ScheduleTenant } from '../schedule/support.ts';
import {
  APP_HOST,
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
const run = newId().replaceAll('-', '').slice(-10);
const seedActor = { userId: null, staffId: null, requestId: 'k1-schedule' };
/** The CRM template's booking type: the same id in every tenant (TSCHS02). */
const BOOKING = '0190f200-0000-7000-8000-000000037201';
const NO_CREATE_ROLE = newId();
const NO_UPDATE_ROLE = newId();
const SECOND = 1000;
const DAY = 86_400_000;
// The clock the route checks signatures against: a whole second, so 170 and 181 are exact.
const CLOCK = new Date(Math.floor(Date.now() / SECOND) * SECOND);

/** A tenant's Calendly link as the attacks use it: its keys, opened from the stored row. */
interface Link {
  tenantId: string;
  connectionId: string;
  routeKey: string;
  signingKey: string;
  subscriptionUri: string;
  callbackUrl: string;
}

let w: World;
let fake: CalendlyFake;
let member: TestSession;
let spare: TestSession;
const links = {} as { a: Link; b: Link; c: Link };
/** Tenant C: a tenant of the CRM template with a bound schedule and a Calendly link. */
let c: ScheduleTenant;

// ---------- helpers ----------

interface Answer {
  status: number;
  data: unknown;
  /** The status, the headers and the body as received. */
  raw: string;
}

/** Calls a procedure as `who` on `host` and keeps the whole answer. */
async function call(
  who: TestSession,
  host: string,
  procedure: string,
  input?: unknown,
): Promise<Answer> {
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        cookie: who.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const headers = [...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n');
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json, raw: `${res.status}\n${headers}\n${text}` };
}
const asOwner = (t: Tenant, procedure: string, input?: unknown) =>
  call(t.owner, t.ids.host, procedure, input);
const codeOf = (a: Answer) => (a.data as { code?: string } | undefined)?.code;
const reasonOf = (a: Answer) =>
  (a.data as { data?: { reason?: string } } | undefined)?.data?.reason;

/** Rows of a query in one tenant, as the owner of the tables (`$1` is the tenant id). */
const rowsIn = (tenantId: string, sql: string, params: unknown[] = []) =>
  asTableOwner(tenantId, sql, [tenantId, ...params]);

interface HoldRow {
  booking_id: string;
  state: string;
  source: string;
  created_by: string | null;
  starts_at: Date;
}
const holdsWhere = (tenantId: string, where: string, params: unknown[] = []) =>
  rowsIn(
    tenantId,
    `select booking_id::text, state, source, created_by::text, starts_at
       from tenant.schedule_holds where tenant_id = $1::uuid and ${where}
      order by created_at, booking_id`,
    params,
  ) as Promise<unknown[]> as Promise<HoldRow[]>;
const holdsOfInvitee = (tenantId: string, uri: string) =>
  holdsWhere(tenantId, 'external_id = $2', [uri]);
const holdOfBooking = async (tenantId: string, bookingId: string) =>
  (await holdsWhere(tenantId, 'booking_id = $2::uuid', [bookingId]))[0] ?? null;

/** The booking record, read through the tenant's schedule system store; null when none. */
async function bookingIn(tenantId: string, bookingId: string) {
  return (await scheduleRecords(tenantId)).store.get(BOOKING, bookingId);
}
const STATUS_FIELD = '0190f200-0000-7000-8000-000000372104';

/** One write of a test in a tenant, through `commitChange`. */
function inChange<T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> {
  return commitChange(db, {
    actor: { ...seedActor, requestId: newId() },
    action: 'k1schedule.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'k1schedule.noise', payload: {} }],
  });
}

/** Enough of a `Tenant` for `fingerprint`. */
const asTenant = (tenantId: string) =>
  ({ ids: { tenantId, ownerId: newId() } }) as unknown as Tenant;

/** The tenant's link as stored, with its signing key opened. */
async function linkOf(db: TenantDb): Promise<Link> {
  const row = await readCalendly(db);
  if (row === null || row.subscriptionUri === null) throw new Error('the tenant has no link');
  return {
    tenantId: db.tenantId,
    connectionId: row.connectionId,
    routeKey: row.routeKey,
    signingKey: openCalendlySigningKey(row),
    subscriptionUri: row.subscriptionUri,
    callbackUrl: await calendlyCallbackUrl(db.tenantId, row.routeKey),
  };
}

/** A new invitee of Calendly on the span `start`..`start + 30 min`: its body and URI. */
function invitee(start: Date, event: 'invitee.created' | 'invitee.canceled' = 'invitee.created') {
  const inviteeUuid = newId();
  const eventUuid = newId();
  const body = calendlyInviteeDelivery({
    event,
    inviteeUuid,
    eventUuid,
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
    name: `K1 invitee ${run}`,
  });
  return { body, uri: inviteeUri(eventUuid, inviteeUuid) };
}
/** A Calendly time of the deliveries: far after every slot the cases book, one per call. */
let deliveries = 0;
const deliveryStart = () => new Date(Date.UTC(2031, 5, 2, 14) + (deliveries++ % 40) * DAY);

interface PostOptions {
  /** The key the body is signed with; null sends no signature header. */
  signWith: string | null;
  at?: Date;
  /** The signature header as sent, instead of a signed one. */
  header?: string;
}
/** Posts `body` to `https://<host>/api/schedule/hooks/calendly/<routeKey>`. */
function postHook(
  host: string,
  routeKey: string,
  body: string,
  options: PostOptions,
): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.header !== undefined) headers[CALENDLY_SIGNATURE_HEADER] = options.header;
  else if (options.signWith !== null) {
    headers[CALENDLY_SIGNATURE_HEADER] = signCalendlyDelivery(
      options.signWith,
      body,
      options.at ?? CLOCK,
    );
  }
  return app.fetch(
    new Request(`https://${host}${CALENDLY_HOOK_PATH}${routeKey}`, {
      method: 'POST',
      headers,
      body,
    }),
  );
}
const hostOf = (link: Link) => new URL(link.callbackUrl).host;

/** The answer as text without what differs per request: the request id. */
async function shapeOf(res: Response): Promise<string> {
  const id = res.headers.get('x-request-id') ?? '\u0000none';
  const headers = [...res.headers]
    .filter(([name]) => name !== 'x-request-id')
    .map(([n, v]) => `${n}: ${v}`)
    .sort()
    .join('\n');
  return `${res.status}\n${headers}\n${(await res.text()).replaceAll(id, '<request id>')}`;
}

/** Midnight UTC `days` days from now: the `from` of a slot search of one day. */
const dayFrom = (days: number) =>
  new Date(Math.floor(Date.now() / DAY) * DAY + days * DAY).toISOString();
/** The slots `who` is offered on the UTC day `days` from now. */
async function slotsOn(
  who: TestSession,
  host: string,
  days: number,
): Promise<{ id: string; startsAt: string; endsAt: string }[]> {
  const res = await call(who, host, 'schedule.slots', { from: dayFrom(days), days: 1 });
  expect(res.status, res.raw).toBe(200);
  return (res.data as { slots: { id: string; startsAt: string; endsAt: string }[] }).slots;
}
const bookInput = (slotId: string, title: string) => ({
  slotId,
  title,
  customer: { name: `${title} customer` },
  commandId: newId(),
});

/**
 * Holds the row lock every writer of a hold of the tenant takes first (`writeHold`'s `LOCK`),
 * from a connection of its own, runs `start` (the calls to race), and releases the lock only once
 * `waiters` sessions are waiting for that row: they all passed every check before the lock. Runs
 * `meanwhile` while the lock is still held. Answers what `start` gave, settled.
 */
async function underLock<T>(
  tenantId: string,
  waiters: number,
  start: () => Promise<T>[],
  meanwhile: () => Promise<void> = async () => {},
): Promise<PromiseSettledResult<T>[]> {
  let racing: Promise<PromiseSettledResult<T>[]> | null = null;
  await withConn('migrator', 'tenant', async (conn) => {
    await conn.query('begin');
    try {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const [row] = await conn.query<{ rel: string; ctid: string }>(
        `select tableoid::oid::text as rel, ctid::text as ctid from tenant.schedule_settings
          where tenant_id = $1::uuid for update`,
        [tenantId],
      );
      if (!row) throw new Error('the tenant has no schedule settings row');
      const [xact] = await conn.query<{ xid: string }>(
        'select backend_xid::text as xid from pg_stat_activity where pid = pg_backend_pid()',
      );
      const [page, tuple] = row.ctid.replace(/[()]/g, '').split(',').map(Number);
      racing = Promise.allSettled(start());
      const deadline = Date.now() + 10_000;
      for (;;) {
        // The first waiter waits for this transaction, the others for the row's tuple lock.
        const [count] = await conn.query<{ n: number }>(
          `select count(*)::int as n from pg_locks l
            where not l.granted
              and ((l.locktype = 'transactionid' and l.transactionid::text = $1)
                or (l.locktype = 'tuple' and l.relation = $2::oid and l.page = $3
                    and l.tuple = $4))`,
          [xact?.xid, row.rel, page, tuple],
        );
        if ((count?.n ?? 0) >= waiters) break;
        if (Date.now() > deadline) {
          throw new Error(`only ${count?.n ?? 0} of ${waiters} writers waited for the lock`);
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await meanwhile();
    } finally {
      await conn.query('commit');
    }
  });
  if (racing === null) throw new Error('underLock: nothing ran');
  return racing;
}

const settledValue = <T>(r: PromiseSettledResult<T>): T => {
  if (r.status === 'rejected') throw r.reason;
  return r.value;
};

// ---------- the world ----------

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  scheduleHookClock.now = () => CLOCK;
  w = await createWorld(app);
  const { a, b } = w;
  fake = await startCalendlyFake();

  // A and B linked to Calendly with the world's connections, C made and linked.
  for (const [key, t] of [
    ['a', a],
    ['b', b],
  ] as const) {
    await connectCalendly(t.db, seedActor, {
      connectionId: t.ids.scheduleCalendlyConnectionId,
      features: CALENDLY_FEATURES,
    });
    links[key] = await linkOf(t.db);
  }
  c = await calendlyTenant('k1sc');
  await connectTenant(c, seedActor);
  links.c = await linkOf(c.db);

  // The two roles of case 7, published in A.
  const rule = (allow: boolean) => ({ allow });
  const role = (id: string, key: string, create: boolean, update: boolean) => ({
    op: 'add' as const,
    object: {
      id,
      kind: 'role' as const,
      key,
      body: {
        name: { en: `${a.sentinel} ${key}` },
        grants: {},
        rules: {
          [BOOKING]: { read: rule(true), create: rule(create), update: rule(update) },
        },
      },
    },
  });
  const draft = await getDraft(a.db);
  const view = await applyDraftOps(a.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: [
      role(NO_CREATE_ROLE, 'x_sched_no_create', false, true),
      role(NO_UPDATE_ROLE, 'x_sched_no_update', true, false),
    ],
  });
  const versions = await listVersions(a.db);
  await publish(a.db, seedActor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
  await setUserRoles(a.db, seedActor, a.ids.memberId, [NO_CREATE_ROLE]);
  await setUserRoles(a.db, seedActor, a.ids.spareId, [NO_UPDATE_ROLE]);
  member = await signInAs(a.memberEmail, a.ids.host);
  spare = await signInAs(`spare.${a.sentinel}@example.test`, a.ids.host);
}, 300_000);

afterAll(async () => {
  scheduleHookClock.now = null;
  await fake?.close();
  await closeJobsHarness();
  const ids = [w?.a.ids.tenantId, w?.b.ids.tenantId, c?.tenantId].filter(Boolean);
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 60_000);

// ---------- the cases ----------

describe('the schedule across tenants (design part 37, 5; Q37.39)', () => {
  // Guards: `routes/schedule-hooks.ts`, `if (rawBody === null || link === null || !proven) return
  // unauthorized();` after `checkCalendlySignature(link?.signingKey ?? DUMMY_KEY, ...)`.
  it("TSCH attack 1: an unsigned Calendly delivery for A's route answers 401 and writes nothing in A or B", async () => {
    const { a, b } = w;
    const [beforeA, beforeB] = [await fingerprint(a), await fingerprint(b)];
    const { body, uri } = invitee(deliveryStart());
    for (const host of [hostOf(links.a), b.ids.host, APP_HOST]) {
      const res = await postHook(host, links.a.routeKey, body, { signWith: null });
      expect(res.status, host).toBe(401);
      const text = await res.text();
      expect(text).not.toContain(links.a.routeKey);
      expect(text).not.toContain(a.sentinel);
    }
    // A header without a signature, and one with an empty one: the same.
    for (const header of ['', `t=${Math.floor(CLOCK.getTime() / SECOND)}`, 'v1=00']) {
      const res = await postHook(hostOf(links.a), links.a.routeKey, body, {
        signWith: null,
        header,
      });
      expect(res.status, header).toBe(401);
    }
    expect(await holdsOfInvitee(a.ids.tenantId, uri)).toEqual([]);
    expect(await holdsOfInvitee(b.ids.tenantId, uri)).toEqual([]);
    expect(changed(beforeA, await fingerprint(a)), 'what of tenant A changed').toEqual([]);
    expect(changed(beforeB, await fingerprint(b)), 'what of tenant B changed').toEqual([]);
  }, 60_000);

  // Guards: `routes/schedule-hooks.ts` `findLink` (the key of the link the route names, opened by
  // `openCalendlySigningKey` for that tenant, connection and route key) and the `!proven` refusal.
  it("TSCH attack 2: a delivery for A's route signed with B's signing key answers 401 and writes nothing", async () => {
    const { a, b } = w;
    const [beforeA, beforeB] = [await fingerprint(a), await fingerprint(b)];
    const { body, uri } = invitee(deliveryStart());
    for (const host of [hostOf(links.a), hostOf(links.b), APP_HOST]) {
      const res = await postHook(host, links.a.routeKey, body, { signWith: links.b.signingKey });
      expect(res.status, host).toBe(401);
    }
    // B's own route with A's key, and A's route with C's key: the same.
    const own = invitee(deliveryStart());
    expect(
      (
        await postHook(hostOf(links.b), links.b.routeKey, own.body, {
          signWith: links.a.signingKey,
        })
      ).status,
    ).toBe(401);
    expect(
      (await postHook(hostOf(links.a), links.a.routeKey, body, { signWith: links.c.signingKey }))
        .status,
    ).toBe(401);
    for (const t of [a.ids.tenantId, b.ids.tenantId, c.tenantId]) {
      expect(await holdsOfInvitee(t, uri)).toEqual([]);
      expect(await holdsOfInvitee(t, own.uri)).toEqual([]);
    }
    expect(changed(beforeA, await fingerprint(a)), 'what of tenant A changed').toEqual([]);
    expect(changed(beforeB, await fingerprint(b)), 'what of tenant B changed').toEqual([]);
    // Control: B's own key on B's own route is taken, in B only.
    const control = await postHook(hostOf(links.b), links.b.routeKey, own.body, {
      signWith: links.b.signingKey,
    });
    expect(control.status).toBe(204);
    expect(await holdsOfInvitee(b.ids.tenantId, own.uri)).toHaveLength(1);
    expect(await holdsOfInvitee(a.ids.tenantId, own.uri)).toEqual([]);
  }, 60_000);

  // Guards: `schedule/calendly-events.ts` `CALENDLY_SIGNATURE_TOLERANCE_SECONDS = 180` passed by
  // `checkCalendlySignature` to `verifyWebhookSignature`; the repeat by `holdOfInvitee` in
  // `created` (`if (first) return repeat(scope, invitee, first);`).
  it('TSCH attack 3: a delivery signed 181 s ago or 181 s ahead answers 401; one signed 170 s ago is accepted once', async () => {
    const { a } = w;
    const before = await fingerprint(a);
    const { body, uri } = invitee(deliveryStart());
    const host = hostOf(links.a);
    for (const shift of [-181, 181, -3600]) {
      const res = await postHook(host, links.a.routeKey, body, {
        signWith: links.a.signingKey,
        at: new Date(CLOCK.getTime() + shift * SECOND),
      });
      expect(res.status, `${shift} s`).toBe(401);
    }
    expect(await holdsOfInvitee(a.ids.tenantId, uri)).toEqual([]);
    expect(changed(before, await fingerprint(a)), 'what of tenant A changed').toEqual([]);

    // 170 s old: taken; the very same delivery again (a replay inside the window) books nothing.
    const at = new Date(CLOCK.getTime() - 170 * SECOND);
    const header = signCalendlyDelivery(links.a.signingKey, body, at);
    const first = await postHook(host, links.a.routeKey, body, { signWith: null, header });
    expect(first.status).toBe(204);
    const held = await holdsOfInvitee(a.ids.tenantId, uri);
    expect(held).toHaveLength(1);
    const bookingId = (held[0] as HoldRow).booking_id;
    expect(await bookingIn(a.ids.tenantId, bookingId)).not.toBeNull();
    const fingerprintAfterFirst = await fingerprint(a);
    const again = await postHook(host, links.a.routeKey, body, { signWith: null, header });
    expect(again.status).toBe(204);
    expect(await holdsOfInvitee(a.ids.tenantId, uri)).toHaveLength(1);
    expect(changed(fingerprintAfterFirst, await fingerprint(a)), 'the replay changed').toEqual([]);
  }, 60_000);

  // Guards: `routes/schedule-hooks.ts` `const link = ROUTE_KEY.test(key) ? await findLink(key) :
  // null;` with `link?.signingKey ?? DUMMY_KEY`, and the one `unauthorized()` for every refusal.
  it('TSCH attack 4: an unknown route key, a malformed one and a bad signature give the same status, body and headers', async () => {
    const { body } = invitee(deliveryStart());
    const host = hostOf(links.a);
    const unknown = newCalendlyRouteKey();
    const answers = {
      'unknown key, signed with A': await postHook(host, unknown, body, {
        signWith: links.a.signingKey,
      }),
      'unknown key, unsigned': await postHook(host, unknown, body, { signWith: null }),
      'malformed key': await postHook(host, `${links.a.routeKey}x`, body, {
        signWith: links.a.signingKey,
      }),
      "A's key, B's signature": await postHook(host, links.a.routeKey, body, {
        signWith: links.b.signingKey,
      }),
      "A's key, unsigned": await postHook(host, links.a.routeKey, body, { signWith: null }),
      "A's key, signed 181 s ago": await postHook(host, links.a.routeKey, body, {
        signWith: links.a.signingKey,
        at: new Date(CLOCK.getTime() - 181 * SECOND),
      }),
      "A's key, a forged hex": await postHook(host, links.a.routeKey, body, {
        signWith: null,
        header: `t=${Math.floor(CLOCK.getTime() / SECOND)},v1=${'0'.repeat(64)}`,
      }),
    };
    const shapes = await Promise.all(
      Object.entries(answers).map(async ([label, res]) => [label, await shapeOf(res)] as const),
    );
    const [, reference] = shapes[0] as readonly [string, string];
    expect(reference.startsWith('401\n')).toBe(true);
    for (const [label, shape] of shapes) expect(shape, label).toBe(reference);
  }, 60_000);

  // Guards: `routes/schedule-hooks.ts` `findLink` (`schedule_route_find` names the tenant; the
  // tenant's own `tenant.schedule_calendly` row must hold that route key and connection) and
  // `applyCalendlyDelivery(link.tenantId, delivery)`: the tenant comes from the route, never the
  // host.
  it("TSCH attack 5: a delivery for A's route lands only in A, whatever host it is sent to, and the booking exists in no other tenant", async () => {
    const { a, b } = w;
    const beforeB = await fingerprint(b);
    const beforeC = await fingerprint(asTenant(c.tenantId));
    const hosts = [
      hostOf(links.a),
      b.ids.host,
      hostOf(links.c),
      APP_HOST,
      `nowhere-${run}.example.test`,
    ];
    for (const [i, host] of hosts.entries()) {
      const { body, uri } = invitee(deliveryStart());
      const res = await postHook(host, links.a.routeKey, body, { signWith: links.a.signingKey });
      expect(res.status, host).toBe(204);
      const inA = await holdsOfInvitee(a.ids.tenantId, uri);
      expect(inA, `${host}: in A`).toHaveLength(1);
      const bookingId = (inA[0] as HoldRow).booking_id;
      expect(await bookingIn(a.ids.tenantId, bookingId), `${i}: A's record`).not.toBeNull();
      for (const t of [b.ids.tenantId, c.tenantId]) {
        expect(await holdsOfInvitee(t, uri), `${host}: in ${t}`).toEqual([]);
        expect(await holdOfBooking(t, bookingId)).toBeNull();
        expect(await bookingIn(t, bookingId)).toBeNull();
      }
    }
    expect(changed(beforeB, await fingerprint(b)), 'what of tenant B changed').toEqual([]);
    expect(
      changed(beforeC, await fingerprint(asTenant(c.tenantId))),
      'what of tenant C changed',
    ).toEqual([]);
    // The route names A's link, whoever asks.
    expect(await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, links.a.routeKey)).toEqual({
      tenantId: a.ids.tenantId,
      connectionId: links.a.connectionId,
    });
  }, 60_000);

  // Guards: `3722_schedule_hook_routes.sql` `schedule_route_claim` (`raise exception
  // 'ROUTE_TAKEN'` unless the same tenant and connection hold it) and `_release` (`where
  // tenant_id = p_tenant_id`); `schedule/calendly.ts` `connectCalendly`: `readConnection(db,
  // input.connectionId)` through the tenant's own `getTenantDb`, and `const routeKey =
  // newCalendlyRouteKey();` (never a key from the input).
  it("TSCH attack 6: B can neither claim, release nor find A's route as its own, by the platform functions or schedule.calendly.connect", async () => {
    const { a, b } = w;
    const route = { tenantId: a.ids.tenantId, connectionId: links.a.connectionId };
    const claim = (tenantId: string, key: string, connectionId: string) =>
      platformApi()
        .schedule_route_claim(tenantId, CALENDLY_ROUTE_KIND, key, connectionId)
        .then(
          () => 'claimed',
          (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
        );
    // The platform functions, with B's tenant id and B's or A's connection id.
    expect(await claim(b.ids.tenantId, links.a.routeKey, links.b.connectionId)).toBe('ROUTE_TAKEN');
    expect(await claim(b.ids.tenantId, links.a.routeKey, links.a.connectionId)).toBe('ROUTE_TAKEN');
    expect(
      await platformApi().schedule_route_release(
        b.ids.tenantId,
        CALENDLY_ROUTE_KIND,
        links.a.routeKey,
      ),
    ).toBe(false);
    expect(await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, links.a.routeKey)).toEqual(
      route,
    );

    // B's procedures: A's connection is not B's (also when B is linked already, and once it is
    // not); a route key in the input is not read.
    const linkedB = await asOwner(b, 'schedule.calendly.connect', {
      connectionId: links.a.connectionId,
    });
    expect(linkedB.status, linkedB.raw).toBe(404);
    expect(leaksOf(linkedB.data, a, [links.a.connectionId])).toEqual([]);
    const off = await asOwner(b, 'schedule.calendly.disconnect');
    expect(off.status, off.raw).toBe(200);
    expect(await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, links.b.routeKey)).toBe(
      null,
    );
    for (const input of [
      { connectionId: links.a.connectionId },
      { connectionId: links.a.connectionId, routeKey: links.a.routeKey },
    ]) {
      const res = await asOwner(b, 'schedule.calendly.connect', input);
      expect(res.status, res.raw).toBe(404);
      expect(await readCalendly(b.db)).toBeNull();
    }
    const own = await asOwner(b, 'schedule.calendly.connect', {
      connectionId: links.b.connectionId,
      routeKey: links.a.routeKey,
    });
    expect(own.status, own.raw).toBe(200);
    links.b = await linkOf(b.db);
    expect(links.b.routeKey).not.toBe(links.a.routeKey);
    expect(own.raw).not.toContain(links.a.routeKey);
    expect(own.raw).not.toContain(links.b.routeKey);
    // A's link and route are as they were; B's settings name nothing of A.
    expect(await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, links.a.routeKey)).toEqual(
      route,
    );
    expect((await linkOf(a.db)).routeKey).toBe(links.a.routeKey);
    const settings = await asOwner(b, 'schedule.settings.get');
    expect(settings.status).toBe(200);
    expect(settings.raw).not.toContain(links.a.routeKey);
    expect(settings.raw).not.toContain(links.a.connectionId);
    // B's own route with B's new key takes B's deliveries; A's key on it does not.
    const { body } = invitee(deliveryStart());
    expect(
      (await postHook(hostOf(links.b), links.b.routeKey, body, { signWith: links.a.signingKey }))
        .status,
    ).toBe(401);
  }, 60_000);

  // Guards: `procedures/schedule.ts` `book` passes the caller's `store: t.store` (never the system
  // store) to `bookSlot`; `schedule/book.ts` `finish`: a store refusal runs `changeHold(...,
  // 'schedule.release', ..., 'cancelled', ...)` before it is thrown; `cancelBooking` calls
  // `input.store.update(...)` before `changeHold(..., 'schedule.cancel', ...)`.
  it('TSCH attack 7: a member without create on bookings cannot book and leaves no live hold; one without update cannot cancel', async () => {
    const { a } = w;
    const host = a.ids.host;
    // No create: FORBIDDEN, the hold taken under the lock is released, no record.
    const [slot] = await slotsOn(member, host, 4);
    if (!slot) throw new Error('no slot on day 4');
    const title = `k1 no create ${run}`;
    const refused = await call(member, host, 'schedule.book', bookInput(slot.id, title));
    expect(refused.status, refused.raw).toBe(403);
    expect(codeOf(refused)).toBe('FORBIDDEN');
    const holds = await holdsWhere(a.ids.tenantId, 'created_by = $2::uuid', [a.ids.memberId]);
    expect(holds.length, 'the hold was written, then released').toBeGreaterThan(0);
    expect(holds.filter((h) => h.state !== 'cancelled')).toEqual([]);
    for (const h of holds) expect(await bookingIn(a.ids.tenantId, h.booking_id)).toBeNull();
    // The slot is still offered to anyone.
    expect((await slotsOn(member, host, 4)).map((s) => s.id)).toContain(slot.id);

    // No update: books, cannot cancel its own booking nor the owner's.
    const booked = await call(spare, host, 'schedule.book', bookInput(slot.id, `k1 own ${run}`));
    expect(booked.status, booked.raw).toBe(200);
    const ownId = (booked.data as { id: string }).id;
    for (const bookingId of [ownId, a.ids.scheduleBookingId]) {
      const before = await bookingIn(a.ids.tenantId, bookingId);
      const cancel = await call(spare, host, 'schedule.cancel', { bookingId });
      expect(cancel.status, cancel.raw).toBe(403);
      expect(codeOf(cancel)).toBe('FORBIDDEN');
      const after = await bookingIn(a.ids.tenantId, bookingId);
      expect(after?.version).toBe(before?.version);
      expect(after?.values[STATUS_FIELD]).toBe('confirmed');
      expect((await holdOfBooking(a.ids.tenantId, bookingId))?.state).toBe('confirmed');
    }
    // The member who may update cancels: the time comes back.
    const cancelled = await call(member, host, 'schedule.cancel', { bookingId: ownId });
    expect(cancelled.status, cancelled.raw).toBe(200);
    expect((await holdOfBooking(a.ids.tenantId, ownId))?.state).toBe('cancelled');
  }, 60_000);

  // Guards: `schedule/holds.ts` `writeHold`: `LOCK` (`select bindings from
  // tenant.schedule_settings where tenant_id = $1::uuid for update`), then `OVERLAP`
  // (`if (clash.length > 0) return { refused: 'schedule_slot_taken' };`).
  it('TSCH attack 8: concurrent schedule.book calls for one slot give one booking and one hold', async () => {
    const { a } = w;
    const [, slot] = await slotsOn(a.owner, a.ids.host, 5);
    if (!slot) throw new Error('no slot on day 5');
    const racers = 5;
    const title = `k1 race ${run}`;
    // Every call has passed the slot check and waits for the tenant's lock before any is let go.
    const settled = await underLock(a.ids.tenantId, racers, () =>
      Array.from({ length: racers }, () => asOwner(a, 'schedule.book', bookInput(slot.id, title))),
    );
    const answers = settled.map(settledValue);
    const won = answers.filter((r) => r.status === 200);
    expect(won, answers.map((r) => r.raw).join('\n\n')).toHaveLength(1);
    for (const lost of answers.filter((r) => r.status !== 200)) {
      expect(lost.status, lost.raw).toBe(409);
      expect(reasonOf(lost)).toBe('schedule_slot_taken');
    }
    const live = await holdsWhere(a.ids.tenantId, `state <> 'cancelled' and starts_at = $2`, [
      slot.startsAt,
    ]);
    expect(live).toHaveLength(1);
    expect(live[0]?.booking_id).toBe((won[0]?.data as { id?: string } | undefined)?.id);
    const { store } = await scheduleRecords(a.ids.tenantId);
    const page = await store.list({
      typeId: BOOKING,
      filter: {
        v: 1,
        root: {
          op: 'eq',
          left: { field: '0190f200-0000-7000-8000-000000372101' },
          right: { value: title },
        },
      },
    });
    expect(page.rows.map((r) => r.id)).toEqual([live[0]?.booking_id]);
  }, 60_000);

  // Guards: `schedule/holds.ts` `LOCK` and `OVERLAP` both filter `where tenant_id = $1::uuid`
  // with `tx.tenantId` (and `tenant_fn.protect` beneath them): one tenant's lock and holds never
  // stop another's.
  it('TSCH attack 9: the same span booked in A and in B succeeds in both, also while A holds its lock', async () => {
    const { a, b } = w;
    const inA = await slotsOn(a.owner, a.ids.host, 6);
    const inB = new Set((await slotsOn(b.owner, b.ids.host, 6)).map((s) => s.id));
    const shared = inA.filter((s) => inB.has(s.id));
    const [first, second] = shared;
    if (!first || !second) throw new Error('no span free in both tenants on day 6');

    // Both at once.
    const [bookedA, bookedB] = await Promise.all([
      asOwner(a, 'schedule.book', bookInput(first.id, `k1 both A ${run}`)),
      asOwner(b, 'schedule.book', bookInput(first.id, `k1 both B ${run}`)),
    ]);
    expect(bookedA.status, bookedA.raw).toBe(200);
    expect(bookedB.status, bookedB.raw).toBe(200);
    for (const t of [a.ids.tenantId, b.ids.tenantId]) {
      const live = await holdsWhere(t, `state <> 'cancelled' and starts_at = $2`, [first.startsAt]);
      expect(live, t).toHaveLength(1);
    }

    // A's lock held, A's call waiting for it: B books the same span meanwhile.
    let duringLock: Answer | null = null;
    const settled = await underLock(
      a.ids.tenantId,
      1,
      () => [asOwner(a, 'schedule.book', bookInput(second.id, `k1 locked A ${run}`))],
      async () => {
        duringLock = await asOwner(b, 'schedule.book', bookInput(second.id, `k1 free B ${run}`));
      },
    );
    const later = settledValue(settled[0] as PromiseSettledResult<Answer>);
    expect((duringLock as Answer | null)?.status, (duringLock as Answer | null)?.raw).toBe(200);
    expect(later.status, later.raw).toBe(200);
    for (const t of [a.ids.tenantId, b.ids.tenantId]) {
      const live = await holdsWhere(t, `state <> 'cancelled' and starts_at = $2`, [
        second.startsAt,
      ]);
      expect(live, t).toHaveLength(1);
    }
  }, 60_000);

  // Guards: `procedures/schedule.ts` `cancel`: `await readableBooking(t.store, bindings,
  // input.bookingId);` before `cancelBooking`; `upcoming` and `slots` read through `t.store` (the
  // tenant's own `getTenantDb`), `schedule/slots.ts` `busyBookings(store, ...)`.
  it("TSCH attack 10: schedule.cancel and schedule.bookings.upcoming of A never return or change B's booking; A's slots do not see B's bookings", async () => {
    const { a, b } = w;
    const beforeB = await fingerprint(b);
    const cancel = await asOwner(a, 'schedule.cancel', { bookingId: b.ids.scheduleBookingId });
    expect(cancel.status, cancel.raw).toBe(404);
    expect(codeOf(cancel)).toBe('NOT_FOUND');
    expect(leaksOf(cancel.data, b, [b.ids.scheduleBookingId])).toEqual([]);
    const upcoming = await asOwner(a, 'schedule.bookings.upcoming', { limit: 100 });
    expect(upcoming.status, upcoming.raw).toBe(200);
    const rows = (upcoming.data as { rows: { id: string }[] }).rows;
    expect(rows.map((r) => r.id)).toContain(a.ids.scheduleBookingId);
    expect(rows.map((r) => r.id)).not.toContain(b.ids.scheduleBookingId);
    expect(leaksOf(upcoming.data, b)).toEqual([]);
    expect(changed(beforeB, await fingerprint(b)), 'what of tenant B changed').toEqual([]);
    expect((await bookingIn(b.ids.tenantId, b.ids.scheduleBookingId))?.values[STATUS_FIELD]).toBe(
      'confirmed',
    );
    expect((await holdOfBooking(b.ids.tenantId, b.ids.scheduleBookingId))?.state).toBe('confirmed');

    // A's slots of day 3, before and after B books three of the very same spans.
    const slotsA = await slotsOn(a.owner, a.ids.host, 3);
    const slotsB = await slotsOn(b.owner, b.ids.host, 3);
    const taken = slotsB.filter((s) => slotsA.some((x) => x.id === s.id)).slice(0, 3);
    expect(taken).toHaveLength(3);
    for (const slot of taken) {
      const res = await asOwner(b, 'schedule.book', bookInput(slot.id, `k1 B day 3 ${run}`));
      expect(res.status, res.raw).toBe(200);
    }
    const after = new Set((await slotsOn(b.owner, b.ids.host, 3)).map((s) => s.id));
    for (const slot of taken) expect(after.has(slot.id), 'B no longer offers it').toBe(false);
    expect(await slotsOn(a.owner, a.ids.host, 3)).toEqual(slotsA);
  }, 60_000);

  // Guards: `schedule/records.ts` `restrictStore(inner, SCHEDULE_TYPE_KEYS.map((key) =>
  // bindings[key].typeId), (typeId) => new ScheduleTypeNotBoundError(typeId))`, which is
  // `binding/by-keys.ts` `only(typeId)` in each of the eleven methods.
  it("TSCH attack 11: the schedule's system store of A refuses every other type id and every type of B, for each method", async () => {
    const { a, b } = w;
    const [beforeA, beforeB] = [await fingerprint(a), await fingerprint(b)];
    const { store } = await scheduleRecords(a.ids.tenantId);
    const typesOf = async (tenantId: string) =>
      (await publishedSchema(tenantId)).types.map((t) => t.id);
    const typeIds = [
      ...new Set([
        ...(await typesOf(a.ids.tenantId)),
        ...(await typesOf(b.ids.tenantId)),
        a.ids.typeId,
        b.ids.typeId,
        a.draftTypeId,
        b.draftTypeId,
        a.ids.sharedTypeId,
        newId(),
      ]),
    ].filter((id) => id !== BOOKING);
    expect(typeIds.length).toBeGreaterThan(10);
    const recordOf = (typeId: string) =>
      typeId === a.ids.sharedTypeId ? a.ids.recordId : b.ids.recordId;
    const name = (typeId: string) => ({ [a.ids.nameFieldId]: `k1 ${typeId}` });
    const methods: Record<keyof RecordStore, (typeId: string) => Promise<unknown>> = {
      list: (typeId) => store.list({ typeId, limit: 5 } as ListQuery),
      get: (typeId) => store.get(typeId, recordOf(typeId)),
      totals: (typeId) => store.totals({ typeId } as TotalsQuery),
      labels: (typeId) => store.labels(typeId, [recordOf(typeId)]),
      getMany: (typeId) => store.getMany(typeId, [recordOf(typeId)]),
      create: (typeId) => store.create(typeId, { values: name(typeId) }),
      update: (typeId) =>
        store.update(typeId, recordOf(typeId), { expectedVersion: 1, values: name(typeId) }),
      remove: (typeId) => store.remove(typeId, recordOf(typeId), { expectedVersion: 1 }),
      history: (typeId) => store.history(typeId, recordOf(typeId)),
      computed: (typeId) => store.computed(typeId, [recordOf(typeId)]),
      recompute: (typeId) => store.recompute(typeId, [recordOf(typeId)]),
      allows: (typeId) => store.allows(typeId, 'export', recordOf(typeId)),
    };
    // Every method the store has is tried.
    expect(Object.keys(store).sort()).toEqual(Object.keys(methods).sort());
    const accepted: string[] = [];
    for (const [method, attempt] of Object.entries(methods)) {
      for (const typeId of [...typeIds, '', 'not-an-id']) {
        try {
          await attempt(typeId);
          accepted.push(`${method}(${typeId}): answered`);
        } catch (error) {
          if (!(error instanceof ScheduleTypeNotBoundError)) {
            accepted.push(`${method}(${typeId}): ${String(error)}`);
          }
        }
      }
    }
    expect(accepted).toEqual([]);
    // The booking type is A's own: B's booking is not in A's store.
    expect(await store.get(BOOKING, b.ids.scheduleBookingId)).toBeNull();
    expect(await store.getMany(BOOKING, [b.ids.scheduleBookingId])).toEqual([]);
    await expect(
      store.update(BOOKING, b.ids.scheduleBookingId, {
        expectedVersion: 1,
        values: { [STATUS_FIELD]: 'cancelled' },
      }),
    ).rejects.toThrow();
    expect(changed(beforeA, await fingerprint(a)), 'what of tenant A changed').toEqual([]);
    expect(changed(beforeB, await fingerprint(b)), 'what of tenant B changed').toEqual([]);
  }, 60_000);

  // Guards: `schedule/sweep.ts` every statement filters `tenant_id = $1::uuid` with the run's
  // `ctx.tenantId` / `tx.tenantId`, records only through `scheduleRecords(ctx.tenantId)`;
  // `schedule/calendly-sync.ts` reads `readCalendly(ctx.db)` and calls only `row.connectionId`,
  // the key sent once with `clean: [signingKey, row.routeKey]`; `schedule/calendly.ts`
  // `connectCalendly` `clean: [signingKey, routeKey]`; `routes/schedule-hooks.ts` logs
  // `scrubError(error).replaceAll(key, '[key]')`.
  it('TSCH attack 12: schedule.holds.sweep and schedule.calendly.sync run for A change nothing of B or C, and no key is in an answer, audit row, event, job failure, call record or log line', async () => {
    const { a, b } = w;
    const tenants = [a.ids.tenantId, b.ids.tenantId, c.tenantId];
    // A stray `held` hold of an hour ago without a record in each tenant: the row the sweep
    // deletes, so a run that read or wrote another tenant's holds would change B or C.
    const stray: Record<string, string> = {};
    for (const t of tenants) {
      stray[t] = newId();
      await rowsIn(
        t,
        `insert into tenant.schedule_holds
           (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, created_at,
            updated_at)
         values ($1::uuid, $2::uuid, $3::uuid, now() + interval '2 days',
                 now() + interval '2 days 30 minutes', 'held', 'manual',
                 now() - interval '1 hour', now() - interval '1 hour')`,
        [stray[t], BOOKING],
      );
    }
    // A's subscription disappeared at Calendly: A's sync has to subscribe again, with A's key.
    fake.subscriptions.delete(links.a.subscriptionUri);
    const requestsBefore = fake.requests.length;
    const before = { b: await fingerprint(b), c: await fingerprint(asTenant(c.tenantId)) };

    const logged: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logged.push(
          args.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : String(x))).join(' '),
        );
      }),
    );
    const answers: string[] = [];
    try {
      await inChange(a.db, async (tx) => {
        await writeEvent(tx, { topic: `job.${SCHEDULE_HOLDS_SWEEP_JOB}`, payload: {} });
        await writeEvent(tx, { topic: `job.${SCHEDULE_CALENDLY_SYNC_JOB}`, payload: {} });
      });
      const ran = await runJobsUntilIdle({ tenantIds: [a.ids.tenantId] });
      answers.push(JSON.stringify(ran));
      expect(ran.every((r) => r.tenantId === a.ids.tenantId)).toBe(true);
      for (const job of [SCHEDULE_HOLDS_SWEEP_JOB, SCHEDULE_CALENDLY_SYNC_JOB]) {
        expect(
          ran.some((r) => r.job === job),
          job,
        ).toBe(true);
      }
      for (const t of [a, b]) answers.push((await asOwner(t, 'schedule.settings.get')).raw);
      // A proven delivery that cannot be read: its answer names nothing of the link.
      const { body } = invitee(deliveryStart());
      answers.push(
        await shapeOf(
          await postHook(hostOf(links.a), links.a.routeKey, body.replace('"uri"', '"x"'), {
            signWith: links.a.signingKey,
          }),
        ),
      );
    } finally {
      for (const spy of spies) spy.mockRestore();
    }

    // The runs did their work in A.
    expect(await holdOfBooking(a.ids.tenantId, stray[a.ids.tenantId] as string)).toBeNull();
    const relinked = await linkOf(a.db);
    expect(relinked.subscriptionUri).not.toBe(links.a.subscriptionUri);
    expect(relinked.signingKey).toBe(links.a.signingKey);
    const calls = fake.requests.slice(requestsBefore);
    expect(calls.map((r) => r.op)).toEqual([
      'webhook_get',
      'current_user',
      'webhook_delete',
      'webhook_subscribe',
    ]);
    const subscribed = calls.find((r) => r.op === 'webhook_subscribe');
    expect((JSON.parse(subscribed?.req.body ?? '{}') as { url?: string }).url).toBe(
      links.a.callbackUrl,
    );
    links.a = relinked;

    // Nothing of B or C changed: their stray holds, links, routes and subscriptions are there.
    expect(changed(before.b, await fingerprint(b)), 'what of tenant B changed').toEqual([]);
    expect(
      changed(before.c, await fingerprint(asTenant(c.tenantId))),
      'what of tenant C changed',
    ).toEqual([]);
    for (const t of [b.ids.tenantId, c.tenantId]) {
      expect((await holdOfBooking(t, stray[t] as string))?.state).toBe('held');
    }
    expect(fake.subscriptions.has(links.b.subscriptionUri)).toBe(true);
    expect(fake.subscriptions.has(links.c.subscriptionUri)).toBe(true);
    for (const link of [links.b, links.c]) {
      expect(await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, link.routeKey)).toEqual({
        tenantId: link.tenantId,
        connectionId: link.connectionId,
      });
    }

    // No signing key and no route key anywhere it could leak.
    const needles: Needle[] = (['a', 'b', 'c'] as const).flatMap((k) => [
      ...formsOf(`${k} signing key`, links[k].signingKey),
      ...formsOf(`${k} route key`, links[k].routeKey),
    ]);
    const found: string[] = [];
    answers.forEach((answer, i) => {
      for (const label of foundIn(answer, needles)) found.push(`answer ${i}: ${label}`);
    });
    for (const t of tenants) {
      for (const [where, table] of [
        ['audit', 'tenant.audit_log'],
        ['event', 'tenant.outbox'],
        ['call record', 'tenant.connector_calls'],
      ] as const) {
        const rows = await rowsIn(
          t,
          `select x::text as t from ${table} x where x.tenant_id = $1::uuid`,
        );
        if (where === 'audit' && t === a.ids.tenantId) {
          expect(rows.some((r) => String(r.t).includes(SCHEDULE_CALENDLY_SYNC_JOB))).toBe(true);
        }
        if (where === 'call record' && t === a.ids.tenantId) {
          // The sync's call to make the subscription again (`POST /webhook_subscriptions`).
          expect(rows.some((r) => String(r.t).includes('/webhook_subscriptions,'))).toBe(true);
        }
        for (const row of rows) {
          for (const label of foundIn(String(row.t), needles))
            found.push(`${where} of ${t}: ${label}`);
        }
      }
    }
    const failures = await withConn('dispatch', 'tenant', (conn) =>
      conn.query('select x::text as t from jobs.failures x where x.tenant_id = any($1::uuid[])', [
        tenants,
      ]),
    );
    for (const row of failures) {
      for (const label of foundIn(String(row.t), needles)) found.push(`job failure: ${label}`);
    }
    for (const line of logged) {
      for (const label of foundIn(line, needles)) found.push(`log line: ${label}`);
    }
    expect(found).toEqual([]);
  }, 120_000);
});
