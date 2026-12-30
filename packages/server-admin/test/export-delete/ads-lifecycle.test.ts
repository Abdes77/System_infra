// The automatic deletion of a tenant with managed advertising accounts (track TADM, migrations
// tenant/4120 and platform/4121 to 4123), by the lifecycle runner in all its phases: stopped after
// each one, in the last one by a failure at the end of its transaction, and run again to the end. The tenant's own rows
// go in the batches of the phase `purge` (the deposits too, which no app role may delete), its
// places, tasks and invoice lines in the phase `platform`, all of them or none; the ids of its
// accounts stay blocked and watched, and nothing of a second tenant changes. The accounts are at
// meta, where no other file looks over a whole platform. Then TADMS05e: money that may lie at TikTok
// holds the deletion up (staff who ask for one: ../lifecycle/delete.test.ts), an account counts as
// closed since the tenant was, and no file that is kept holds a note of staff. The review of the merge
// of main: a deletion that stops at such money has asked Stripe for nothing, and one that waits for it
// is named by the alert that is sent (`deletion_stuck`).
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { fingerprint, rowCounts, tenantTables } from '../../../db/test/lifecycle/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import {
  DELETION_DUE_RULE,
  DELETION_STUCK_RULE,
  LIFECYCLE_FAILED_RULE,
} from '../../src/lifecycle/alert-rules.ts';
import { autoDeletions } from '../../src/lifecycle/auto.ts';
import {
  ADS_MONEY_WAIT_MS,
  AUTOMATIC_REASON,
  createDeleteRunner,
  DELETE_EXPORT_WAIT_MS,
  type DeletePhase,
  type DeleteRunnerOptions,
  removalBegun,
} from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import {
  giveBillingUser,
  inTenant,
  newTenant,
  operationRow,
  plantAudit,
  registered,
  retainedLines,
  runToEnd,
  setAutoDelete,
  setStatus,
  stubStores,
} from '../lifecycle/delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const RUN = newId().slice(-12);
/** Long ago, so that no file that counts who waits or what was charged meets these rows. */
const T0 = '2020-02-01T10:00:00.000Z';
const ADS_ROWS = {
  ads_account_requests: 3,
  ads_advertisers: 1,
  ads_balances: 2,
  ads_deposits: 5,
};
const ADS_TABLES = Object.keys(ADS_ROWS);

const made: string[] = [];
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(() => {
  stubStores();
});
// Before the one above, which closes the connections: hooks run last to first.
afterAll(async () => {
  // A slot with an account id is never deleted, and the test database lives on.
  await sql(
    `with s as (delete from platform.ads_slots
                 where external_id like '%-' || $1 or tenant_id = any($2::uuid[])),
          t as (delete from platform.ads_tasks where subject like '%-' || $1)
     delete from platform.ads_invoice_lines where external_id like '%-' || $1`,
    [RUN, made],
  );
});

interface Customer {
  tenantId: string;
  /** The platform's ids of the account it has and of the one it gave back. */
  used: string;
  freed: string;
}

/** Puts the closing of a tenant 40 days back: nothing but its key keeps it from being deleted by itself. */
const closedLongAgo = (tenantId: string) =>
  sql(`update platform.tenants set closed_at = now() - interval '40 days' where id = $1::uuid`, [
    tenantId,
  ]);

/** A closed tenant with rows in every table of managed advertising. */
async function customer(label: string): Promise<Customer> {
  const { tenantId } = await newTenant(`adl${label}`);
  made.push(tenantId);
  await inTenant(tenantId, async (q) => {
    for (const [table, n] of Object.entries(ADS_ROWS)) {
      for (let i = 0; i < n; i++) {
        const row = tenantRows[table]?.(tenantId).row ?? {};
        if ('platform' in row) row.platform = ['google', 'meta', 'tiktok'][i] ?? null;
        const { text, params } = insertSql(table, row);
        await q(text, params);
      }
    }
  });
  const c = { tenantId, used: `used${label}-${RUN}`, freed: `freed${label}-${RUN}` };
  await sql(
    `insert into platform.ads_slots
       (id, platform, tenant_id, state, asked_at, seen_at, taken_at, freed_at, closed_at, external_id)
     values ($2::uuid, 'microsoft', $1::uuid, 'waiting', $6, $6, null, null, null, null),
            ($3::uuid, 'google', $1::uuid, 'held', $6, $6, $6, null, null, null),
            ($4::uuid, 'meta', $1::uuid, 'used', $6, $6, $6, null, null, $7),
            ($5::uuid, 'meta', $1::uuid, 'freed', $6, $6, $6, $6, $6, $8)`,
    [tenantId, newId(), newId(), newId(), newId(), T0, c.used, c.freed],
  );
  await sql(
    `insert into platform.ads_tasks
       (id, tenant_id, platform, "for", code, subject, state, opened_at, last_at, done_at)
     values ($2::uuid, $1::uuid, 'meta', 'staff', 'close_by_hand', $4, 'open', $5, $5, null),
            ($3::uuid, $1::uuid, 'meta', 'tenant', 'verification', $4, 'done', $5, $5, $5)`,
    [tenantId, newId(), newId(), c.used, T0],
  );
  await sql(
    `insert into platform.ads_invoice_lines
       (platform, month, external_id, tenant_id, invoiced_minor, tax_minor, currency, set_by)
     values ('meta', '2020-02', $2, $1::uuid, 100, 20, 'EUR', $3::uuid)`,
    [tenantId, c.used, newId()],
  );
  return c;
}

/**
 * An automatic deletion of the tenant that may run now: closed 40 days ago, its key on, made 10 days
 * ago and told 8 days ago. Nobody can be told of it before it stands, so that the hourly part, run for
 * every tenant by whoever runs beside this file, does not open one of its own first.
 */
async function automatic(tenantId: string) {
  await closedLongAgo(tenantId);
  await setAutoDelete(tenantId);
  const op = await createOperation(tenantId, 'delete', { reason: AUTOMATIC_REASON });
  await sql(
    `update platform.tenant_operations
        set created_at = now() - interval '10 days', notice_sent_at = now() - interval '8 days',
            not_before = now() - interval '1 day'
      where id = $1::uuid`,
    [op.id],
  );
  await giveBillingUser(tenantId);
  return op;
}

/** The platform's rows about the customer, by its tenant id and by its accounts. */
const platformRows = async (c: Customer) =>
  Object.fromEntries(
    await Promise.all(
      [
        ['slots', 'ads_slots', 'external_id'],
        ['tasks', 'ads_tasks', 'subject'],
        ['lines', 'ads_invoice_lines', 'external_id'],
      ].map(async ([name, table, id]) => [
        name,
        (
          await sql(
            `select x::text as r from platform.${table} x
              where x.tenant_id = $1::uuid or x.${id} = any($2::text[]) order by 1`,
            [c.tenantId, [c.used, c.freed]],
          )
        ).map((r) => String(r.r)),
      ]),
    ),
  ) as Record<'slots' | 'tasks' | 'lines', string[]>;

it('an automatic deletion, stopped after every phase and inside the last transaction, removes the rows of managed advertising and keeps only the ids of the accounts', async () => {
  const [a, b] = [await customer('a'), await customer('b')];
  await closedLongAgo(b.tenantId);
  const tables = (await tenantTables('tenant')).filter((t) => ADS_TABLES.includes(t.name));
  expect(tables).toHaveLength(ADS_TABLES.length);
  const ofB = async () => [await fingerprint('tenant', b.tenantId, tables), await platformRows(b)];
  const [bBefore, aBefore] = [await ofB(), await platformRows(a)];
  expect([aBefore.slots.length, aBefore.tasks.length, aBefore.lines.length]).toEqual([4, 2, 1]);

  const op = await automatic(a.tenantId);
  const stops: DeletePhase[] = [];
  const seen: { phase: unknown; rows: number; platform: unknown }[] = [];
  const runner = createDeleteRunner({
    batchSize: 2,
    onlyTables: ADS_TABLES,
    async afterPhase(next) {
      if (stops.includes(next)) return;
      stops.push(next);
      // The last stop is inside the last transaction: the certificate cannot be written, at its end.
      if (next === 'platform') {
        await sql(
          `insert into platform.deletion_certificates
             (tenant_id, operation_id, name, subdomain, deleted_at, rows, files_removed, retained)
           values ($1::uuid, $2::uuid, 'planted', 'planted', now(), '{}', 0, '[]')`,
          [a.tenantId, op.id],
        );
        return;
      }
      throw new Error(`test stop before ${next}`);
    },
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { state } = await runToEnd(op.id, {
    runner,
    async between() {
      const counts = await rowCounts('tenant', a.tenantId, ADS_TABLES);
      const phase = (await operationRow(op.id))?.progress.phase;
      seen.push({
        phase,
        rows: Object.values(counts).reduce((x, y) => x + y, 0),
        platform: await platformRows(a),
      });
      // Five throws in a row end a deletion as failed; as after a slice that ran out of time.
      if (phase === 'documents') {
        await sql('update platform.tenant_operations set attempts = 0 where id = $1::uuid', [
          op.id,
        ]);
      }
      if (phase === 'platform') {
        await sql('delete from platform.deletion_certificates where tenant_id = $1::uuid', [
          a.tenantId,
        ]);
      }
    },
  });
  vi.mocked(console.error).mockRestore();
  expect(state).toBe('done');
  expect(stops).toEqual(['retain', 'documents', 'objects', 'purge', 'platform']);
  // Nothing goes before `purge`, only the tenant's own rows in it, and what the platform holds goes
  // with the last transaction or not at all.
  expect(seen).toEqual(
    [
      ['retain', 11],
      ['documents', 11],
      ['objects', 11],
      ['purge', 11],
      ['platform', 0],
    ].map(([phase, rows]) => ({ phase, rows, platform: aBefore })),
  );

  const [certificate] = await sql(
    'select rows from platform.deletion_certificates where tenant_id = $1::uuid',
    [a.tenantId],
  );
  expect(certificate?.rows).toMatchObject(ADS_ROWS);
  expect(await sql('select 1 from platform.tenants where id = $1::uuid', [a.tenantId])).toEqual([]);
  const left = await platformRows(a);
  expect([left.tasks, left.lines]).toEqual([[], []]);
  expect(
    await sql(
      `select s.external_id, s.tenant_id, s.state, s.closed_at is not null as closed,
              exists (select 1 from platform.ads_slots_watched w where w.slot_id = s.id) as watched
         from platform.ads_slots s
        where s.tenant_id = $1::uuid or s.external_id = any($2::text[]) order by 1`,
      [a.tenantId, [a.used, a.freed]],
    ),
  ).toEqual([
    { external_id: a.freed, tenant_id: null, state: 'freed', closed: true, watched: true },
    { external_id: a.used, tenant_id: null, state: 'used', closed: true, watched: true },
  ]);
  expect(await ofB()).toEqual(bBefore);
}, 30_000);

const DAY = 86_400_000;
const NOTHING = { state: 'failed', failed_how: 'answer', ended_at: T0 };
const SENT = { failed_how: null, ended_at: null, request_id: '1', sent_at: T0, balance_minor: 0 };
const TIKTOK = `tenant_id = $1::uuid and account_id = $2::uuid`;

/**
 * A closed tenant with one account at TikTok: a deposit of 500.00 and a balance. `place`: whether it
 * has a place at a platform, without which its database is asked only at the line.
 */
async function atTiktok(label: string, deposit: object, balance: number | null, place = true) {
  const { tenantId } = await newTenant(`adm${label}`);
  made.push(tenantId);
  if (place) {
    // At Google, held long ago and without an account: no file that counts places meets it.
    await sql(
      `insert into platform.ads_slots (id, platform, tenant_id, state, asked_at, seen_at, taken_at)
       values ($2::uuid, 'google', $1::uuid, 'held', $3, $3, $3)`,
      [tenantId, newId(), T0],
    );
  }
  const accountId = newId();
  const set = async (over: object, minor: number | null) => {
    await inTenant(tenantId, async (q) => {
      // As the migrator: no app role may delete a deposit.
      await q(`delete from tenant.ads_deposits where ${TIKTOK}`, [tenantId, accountId]);
      await q(`delete from tenant.ads_balances where ${TIKTOK}`, [tenantId, accountId]);
      for (const [table, row] of [
        ['ads_deposits', { delta_minor: 50_000, note: `note-${RUN}`, ...over }],
        ['ads_balances', { balance_minor: minor, balance_read_at: minor === null ? null : T0 }],
      ] as const) {
        const base = tenantRows[table]?.(tenantId).row ?? {};
        const { text, params } = insertSql(table, { ...base, account_id: accountId, ...row });
        await q(text, params);
      }
    });
  };
  await set(deposit, balance);
  const rows = () => rowCounts('tenant', tenantId, ['ads_deposits', 'ads_balances']);
  return { tenantId, set, rows };
}
const HELD = { ads_deposits: 1, ads_balances: 1 };
const small = (options: DeleteRunnerOptions = {}) =>
  createDeleteRunner({ onlyTables: ADS_TABLES, ...options });
/** One slice at `now`, on both clocks of the deletion. */
const slice = (id: string, now: Date, runner = small()) =>
  runOperationInline(id, 60_000, {
    now,
    clock: () => 0,
    seams: { runners: { delete: runner }, databaseNow: async () => now },
  });
/** A minute from now, so that an operation made in the meantime is due. */
const soon = () => Date.now() + 60_000;
/** One slice at `now` that has to stop at the money: when it looks again, and what staff see. */
async function waits(id: string, now: Date, phase: DeletePhase, runner = small()) {
  expect(await slice(id, now, runner)).toBe('queued');
  const row = await operationRow(id);
  expect(row).toMatchObject({ error_code: null, progress: { phase, waitingFor: 'ads_money' } });
  expect(typeof row?.progress.waitingSince).toBe('string');
  // It never came to the line, as far as anybody can see: the tenant may be opened again.
  expect(row?.progress).not.toHaveProperty('removalStartedAt');
  expect(row?.cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
  expect(row?.not_before.getTime()).toBe(now.getTime() + ADS_MONEY_WAIT_MS);
}

/**
 * Staff are told as long as it waits: the alert `deletion_due` stays open, its day moving on. That one
 * sends nothing, so `late`, a day past the day the customer was told, `deletion_stuck` names it too.
 */
async function toldDue(tenantId: string, now: Date, late = false) {
  const day = new Date(now.getTime() + ADS_MONEY_WAIT_MS).toISOString().slice(0, 10);
  expect(await DELETION_DUE_RULE.evaluate({ now, tenantIds: [tenantId] })).toEqual([
    expect.objectContaining({ params: { tenantId, day } }),
  ]);
  if (!late) return;
  expect(DELETION_STUCK_RULE.severity).toBe('warning');
  expect(await DELETION_STUCK_RULE.evaluate({ now, tenantIds: [tenantId] })).toEqual([
    expect.objectContaining({ key: `deletion_stuck:${tenantId}`, subjectId: tenantId }),
  ]);
}

it('an automatic deletion does not pass money: it waits a day at a time with nothing gone, and ends once the money is gone', async () => {
  const start = soon();
  const [a, b] = [
    await atTiktok('a', { ...SENT, state: 'unknown' }, 48_000),
    await atTiktok('b', { ...SENT, state: 'unknown' }, 48_000),
  ];
  await closedLongAgo(b.tenantId);
  const op = await automatic(a.tenantId);
  // More looks than an operation has attempts, each a day later.
  const since = new Set<unknown>();
  for (let day = 0; day < 6; day++) {
    const now = new Date(start + day * DAY);
    await waits(op.id, now, 'check');
    since.add((await operationRow(op.id))?.progress.waitingSince);
    await toldDue(a.tenantId, now, day > 0);
  }
  expect([...since]).toEqual([new Date(start).toISOString()]);
  expect(await a.rows()).toEqual(HELD);
  expect(await registered(a.tenantId)).toEqual([]);

  // The money of another tenant holds up nobody.
  await a.set(NOTHING, 0);
  expect(await slice(op.id, new Date(start + 6 * DAY))).toBe('done');
  expect((await operationRow(op.id))?.progress).not.toHaveProperty('waitingFor');
  expect(await a.rows()).toEqual({ ads_deposits: 0, ads_balances: 0 });
  expect(await sql('select 1 from platform.tenants where id = $1::uuid', [a.tenantId])).toEqual([]);
  expect(await b.rows()).toEqual(HELD);
});

it('an automatic deletion does not pass money of any kind: a deposit that was not refused for certain, a balance below 0 or never read', async () => {
  const start = soon();
  const t = await atTiktok('k', NOTHING, 0);
  const op = await automatic(t.tenantId);
  const kinds: [object, number | null][] = [
    [{ ...SENT, state: 'ready' }, 0],
    [{ ...SENT, state: 'sending' }, 0],
    [{ ...SENT, state: 'unknown' }, 0],
    [{ ...SENT, state: 'done', ended_at: T0 }, 0],
    [{ ...SENT, ...NOTHING, failed_how: 'silence' }, 0],
    [{ ...SENT, ...NOTHING, failed_how: 'staff' }, 0],
    [NOTHING, 1],
    [NOTHING, -1],
    [NOTHING, null],
  ];
  for (const [i, [deposit, balance]] of kinds.entries()) {
    await t.set(deposit, balance);
    // Each look says when the next one is: a kind that is passed shows here.
    await waits(op.id, new Date(start + i * DAY), 'check');
  }
  expect(await t.rows()).toEqual(HELD);
});

it('money of a tenant that lost its places holds an automatic deletion before anything is done, and staff are told', async () => {
  const start = soon();
  const t = await atTiktok('p', { ...SENT, state: 'unknown' }, 0, false);
  const op = await automatic(t.tenantId);
  for (const day of [0, 1]) {
    const now = new Date(start + day * DAY);
    await waits(op.id, now, 'check');
    await toldDue(t.tenantId, now);
  }
  expect(await t.rows()).toEqual(HELD);
  expect(await registered(t.tenantId)).toEqual([]);
  await t.set(NOTHING, 0);
  expect(await slice(op.id, new Date(start + 2 * DAY))).toBe('done');
});

it('money of a tenant that lost its places ends a deletion of staff at the line, with nothing removed, and staff are told why', async () => {
  const start = soon();
  const t = await atTiktok('w', { ...SENT, state: 'unknown' }, 0, false);
  await closedLongAgo(t.tenantId);
  // As often as staff ask, each ends the same way.
  for (const day of [0, 1]) {
    const now = new Date(start + day * DAY);
    const op = await createOperation(t.tenantId, 'delete', { requestedBy: newId() });
    expect(await slice(op.id, now)).toBe('failed');
    expect(await operationRow(op.id)).toMatchObject({
      error_code: 'ads_money',
      progress: { phase: 'objects' },
    });
    expect(await removalBegun(t.tenantId, authDb('admin'))).toBe(false);
    expect(await LIFECYCLE_FAILED_RULE.evaluate({ now, tenantIds: [t.tenantId] })).toContainEqual(
      expect.objectContaining({
        subjectId: op.id,
        params: { kind: 'delete', tenantId: t.tenantId, code: 'ads_money' },
      }),
    );
  }
  expect(await t.rows()).toEqual(HELD);
  await t.set(NOTHING, 0);
  const last = await createOperation(t.tenantId, 'delete', { requestedBy: newId() });
  expect(await slice(last.id, new Date(start + 2 * DAY))).toBe('done');
});

it('money is found before Stripe is asked: a deletion that stops at it has cancelled nothing', async () => {
  // A Stripe that counts what reaches it and cancels nothing.
  let reached = 0;
  const stripe = createServer((_req, res) => {
    reached += 1;
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { type: 'api_error', message: 'stand-in failure' } }));
  });
  await new Promise<void>((done) => stripe.listen(0, '127.0.0.1', done));
  const before = [process.env.STRIPE_SECRET_KEY ?? '', process.env.STRIPE_MOCK_URL ?? ''];
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`);
  const subscribed: string[] = [];
  onTestFinished(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', before[0] ?? '');
    vi.stubEnv('STRIPE_MOCK_URL', before[1] ?? '');
    await new Promise((done) => stripe.close(done));
    // No later run of anybody asks a Stripe for them.
    await sql('delete from auth.subscription where reference_id = any($1::uuid[])', [subscribed]);
  });
  /** A subscription that Stripe would be asked to cancel. */
  const subscribe = async (tenantId: string) => {
    subscribed.push(tenantId);
    await sql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats)
       values ($1, 'standard', $2, $3, $4, 'active', 2)`,
      [newId(), tenantId, `cus_adl${newId().slice(-12)}`, `sub_adl${newId().slice(-12)}`],
    );
  };
  const active = async (tenantId: string) =>
    (
      await sql('select status from auth.subscription where reference_id = $1::uuid', [tenantId])
    ).map((r) => r.status);
  const start = soon();
  // By itself, of a tenant whose closed accounts lost their places; by staff, of one with a place.
  const alone = await atTiktok('q', { ...SENT, state: 'unknown' }, 0, false);
  await subscribe(alone.tenantId);
  const op = await automatic(alone.tenantId);
  await waits(op.id, new Date(start), 'check');
  const asked = await atTiktok('u', { ...SENT, state: 'unknown' }, 0);
  await subscribe(asked.tenantId);
  const byStaff = await createOperation(asked.tenantId, 'delete', { requestedBy: newId() });
  expect(await slice(byStaff.id, new Date(start))).toBe('failed');
  expect(await operationRow(byStaff.id)).toMatchObject({
    error_code: 'ads_money',
    progress: { phase: 'check' },
  });
  expect(reached).toBe(0);
  expect([await active(alone.tenantId), await active(asked.tenantId)]).toEqual([
    ['active'],
    ['active'],
  ]);

  // The money gone, the same deletion goes on to Stripe: this stand-in is the one it would have asked.
  await alone.set(NOTHING, 0);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await slice(op.id, new Date(start + DAY))).toBe('failed');
  vi.mocked(console.error).mockRestore();
  expect(await operationRow(op.id)).toMatchObject({
    error_code: 'stripe_cancel_failed',
    progress: { phase: 'check' },
  });
  expect(reached).toBeGreaterThan(0);
  expect(await alone.rows()).toEqual(HELD);
}, 30_000);

it('money that arrives while the audit log is written stops the deletion before anything is removed, day after day', async () => {
  const start = soon();
  const t = await atTiktok('l', NOTHING, 0);
  const op = await automatic(t.tenantId);
  const late = small({
    async afterPhase(next) {
      if (next === 'objects') await t.set({ ...SENT, state: 'sending' }, 0);
    },
  });
  await waits(op.id, new Date(start), 'objects', late);
  const files = (await registered(t.tenantId)).map((f) => f.object_key).sort();
  // More looks than an operation has attempts: it neither fails nor writes the kept files again.
  for (let day = 1; day < 7; day++) {
    const now = new Date(start + day * DAY);
    await waits(op.id, now, 'objects');
    await toldDue(t.tenantId, now, true);
  }
  expect((await registered(t.tenantId)).map((f) => f.object_key).sort()).toEqual(files);
  expect(await t.rows()).toEqual(HELD);
  await t.set(NOTHING, 0);
  expect(await slice(op.id, new Date(start + 7 * DAY))).toBe('done');
});

it.each(['automatic', 'staff'] as const)(
  'money that arrives after the mark of the removal undoes it, and the tenant takes writes again: %s',
  async (kind) => {
    const start = soon();
    const t = await atTiktok('m', NOTHING, 0);
    const op =
      kind === 'automatic'
        ? await automatic(t.tenantId)
        : await createOperation(t.tenantId, 'delete', { requestedBy: newId() });
    let marks = 0;
    const late = small({
      async afterLine() {
        marks += 1;
        expect((await operationRow(op.id))?.cursor.removalStartedAt).not.toBeNull();
        await t.set({ ...SENT, state: 'sending' }, 0);
      },
    });
    if (kind === 'automatic') await waits(op.id, new Date(start), 'objects', late);
    else {
      expect(await slice(op.id, new Date(start), late)).toBe('failed');
      const row = await operationRow(op.id);
      expect(row).toMatchObject({ error_code: 'ads_money', progress: { phase: 'objects' } });
      expect(row?.progress).not.toHaveProperty('waitingFor');
      expect(row?.progress).not.toHaveProperty('removalStartedAt');
      expect(await removalBegun(t.tenantId, authDb('admin'))).toBe(false);
    }
    expect(marks).toBe(1);
    expect(await t.rows()).toEqual(HELD);
    const [hosted] = await inTenant(t.tenantId, (q) =>
      q('select state from hosting.tenants where tenant_id = $1::uuid', [t.tenantId]),
    );
    expect(hosted?.state).not.toBe('read_only');

    await t.set(NOTHING, 0);
    const again =
      kind === 'automatic'
        ? op
        : await createOperation(t.tenantId, 'delete', { requestedBy: newId() });
    expect(await slice(again.id, new Date(start + DAY))).toBe('done');
    expect(await t.rows()).toEqual({ ads_deposits: 0, ads_balances: 0 });
  },
);

it('an export that staff start while the deletion waits before the first removal is waited for: nothing goes under it', async () => {
  const start = soon();
  const t = await atTiktok('e', NOTHING, 0);
  const op = await automatic(t.tenantId);
  const late = small({
    async afterPhase(next) {
      if (next === 'objects') await t.set({ ...SENT, state: 'sending' }, 0);
    },
  });
  await waits(op.id, new Date(start), 'objects', late);
  await t.set(NOTHING, 0);
  const exp = await createOperation(t.tenantId, 'export');
  const exporting = (state: string) =>
    sql(
      `update platform.tenant_operations set state = $2, lease_until = null where id = $1::uuid`,
      [exp.id, state],
    );
  await exporting('running');
  const now = new Date(start + DAY);
  expect(await slice(op.id, now)).toBe('queued');
  expect((await operationRow(op.id))?.not_before.getTime()).toBe(
    now.getTime() + DELETE_EXPORT_WAIT_MS,
  );
  expect(await t.rows()).toEqual(HELD);
  await exporting('cancelled');
  expect(await slice(op.id, new Date(now.getTime() + DELETE_EXPORT_WAIT_MS))).toBe('done');
});

it('a tenant that is reopened while its deletion waits for money is kept, whoever looks first', async () => {
  const start = soon();
  for (const first of ['slice', 'hourly', 'closed again'] as const) {
    const t = await atTiktok('r', { ...SENT, state: 'unknown' }, 48_000);
    const op = await automatic(t.tenantId);
    await waits(op.id, new Date(start), 'check');
    await setStatus(t.tenantId, 'active');
    if (first === 'closed again') await setStatus(t.tenantId, 'closed');
    // The money is gone too: nothing but the tenant's own state holds the deletion back.
    await t.set(NOTHING, 0);
    if (first === 'hourly') {
      const now = new Date(start + DAY);
      await autoDeletions({
        now,
        databaseNow: async () => now,
        left: () => 60_000,
        cursorPrefix: `adl-${RUN}`,
        tenantIds: [t.tenantId],
      });
    } else {
      expect(await slice(op.id, new Date(start + DAY)), first).toBe('cancelled');
    }
    expect(await operationRow(op.id), first).toMatchObject({
      state: 'cancelled',
      error_code: 'not_closed',
    });
    expect(await t.rows(), first).toEqual(HELD);
  }
});

it('closed since the closing, not since the deletion: the accounts of a deleted tenant are read from the day after they were closed', async () => {
  const c = await customer('s');
  const day = (at: unknown, plus = 0) =>
    new Date(new Date(String(at)).getTime() + plus * DAY).toISOString().slice(0, 10);
  const op = await automatic(c.tenantId);
  const [closed] = await sql(
    `select to_char(closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
       from platform.tenants where id = $1::uuid`,
    [c.tenantId],
  );
  expect((await runToEnd(op.id, { runner: small() })).state).toBe('done');

  const since = await sql(
    `select external_id, tenant_id,
            to_char(since at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as since
       from platform_api.ads_closed_accounts() where external_id = any($1::text[]) order by 1`,
    [[c.freed, c.used]],
  );
  // The one that was closed before the tenant keeps its own day.
  expect(since).toEqual([
    { external_id: c.freed, tenant_id: null, since: T0.replace('.000Z', '.000000Z') },
    { external_id: c.used, tenant_id: null, since: closed?.at },
  ]);
  // What the job is told, in a transaction that is taken back: it leases the accounts it is given.
  const from: Record<string, unknown> = {};
  await withConn('migrator', 'platform', async (q) => {
    await q.query('begin');
    for (let i = 0; i < 100 && !(c.used in from && c.freed in from); i++) {
      const [next] = await q.query(
        `select external_id, watch_from::text as watch_from
           from platform_api.ads_watch_next('meta', now())`,
      );
      if (!next) break;
      from[String(next.external_id)] = next.watch_from;
    }
    await q.query('rollback');
  });
  expect(from).toMatchObject({ [c.used]: day(closed?.at, 1), [c.freed]: day(T0, 1) });
});

it('a note of staff is in no export, nor in a file that a deletion keeps', async () => {
  const t = await atTiktok('n', NOTHING, 0);
  await plantAudit(t.tenantId, [{ table: 'audit_log', id: newId(), at: '2026-01-01T00:00:00Z' }]);
  const op = await automatic(t.tenantId);
  expect((await runToEnd(op.id, { runner: small() })).state).toBe('done');
  const kept = [];
  for (const { object_key } of await registered(t.tenantId)) {
    kept.push(...(await retainedLines(object_key)));
  }
  expect(kept.length).toBeGreaterThan(0);
  const [certificate] = await sql(
    'select x::text as r from platform.deletion_certificates x where tenant_id = $1::uuid',
    [t.tenantId],
  );
  const all = JSON.stringify([kept, certificate, await operationRow(op.id)]);
  expect(all).toContain(t.tenantId);
  expect(all).not.toContain(`note-${RUN}`);
});
