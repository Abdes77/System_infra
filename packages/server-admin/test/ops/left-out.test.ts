// What a tick does with a database that this process does not reach, where more is asked of it than to
// leave the claim out (T12HS04a; the claims per database of two hosts are in two-hosts.test.ts): the look
// at the parts goes on behind it, the check of the isolation finds a defect in state B, a deletion that loses its database after the claim keeps its attempts and
// is not past its line, the question about posted documents is asked once for all of its tenants, the
// sign-in rule says nothing about workspaces that nobody looked at, a deletion that has to ask for open
// refunds or for advertising money goes to the host that can ask, and a restore run waits. Beside
// them: a run whose "copy" is a live database ends with the code that says so.
//
// Two scratch databases (`packages/db/test/ops-role/world.ts`): `main`, always reached here, and `b`,
// which stands in state A or B as the case needs it. The one host has no address of `erp_ops`, so `b` in
// state B is `off`.
import { TenantReachOffError, withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetReach } from '../../../db/src/reach.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { rulesPart } from '../../src/fleet/alert-rules.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { isolationPart } from '../../src/fleet/isolation.ts';
import { type SigninRuleSeams, signinRuleUnmetRule } from '../../src/fleet/signin-rules.ts';
import { type FleetPart, runFleetTick } from '../../src/fleet/tick.ts';
import { LIFECYCLE_ERROR_CODES, PARTITIONS_SHORT_RULE } from '../../src/lifecycle/alert-rules.ts';
import { createArchiveSlice } from '../../src/lifecycle/archive.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { advanceRun } from '../../src/restore/engine.ts';
import { explainStop } from '../../src/restore/explain.ts';
import type { RestoreSource } from '../../src/restore/source.ts';
import {
  giveBillingUser,
  setAutoDelete,
  stubStores,
  useFakeInbox,
} from '../lifecycle/delete-support.ts';

const DAY = 86_400_000;
const iso = (ms: number): string => new Date(Date.now() + ms).toISOString();

let world: World;
let logged: string[] = [];
const sql = (text: string, params: unknown[] = []) => world.owner('main', text, params);

const operation = async (id: string) =>
  (
    await sql(
      `select state, attempts, lease_until, error_code, cursor->>'phase' as phase,
              cursor->>'removalStartedAt' as mark
         from platform.tenant_operations where id = $1::uuid`,
      [id],
    )
  )[0];

/** A tick of the fleet of these parts only. */
const fleet = (parts: FleetPart[], now = new Date()) =>
  runFleetTick({ budgetMs: 60_000, cursorPrefix: newId(), now, parts });

beforeAll(async () => {
  useFakeInbox();
  world = await makeWorld('B');
  stubStores();
}, WORLD_MS);

beforeEach(async () => {
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
  await world.bInState('B');
  world.host(false);
});

afterAll(async () => {
  vi.restoreAllMocks();
  await world?.drop();
}, WORLD_MS);

describe('the parts and the isolation', () => {
  it('warns of the parts of a database that stands behind one that is off', async () => {
    // Two years on, the last part of either database ends too soon.
    const p = await fleet(
      [rulesPart([PARTITIONS_SHORT_RULE], { databaseIds: ['b', 'main'], alert: { env: {} } })],
      new Date(Date.now() + 730 * DAY),
    );
    expect(p.errors).toEqual([]);
    expect(p.unreached).toEqual(['b']);
    const open = await sql(
      `select key from platform.alerts where rule = 'partitions_short' and resolved_at is null
        order by key`,
    );
    expect(open.map((a) => a.key)).toEqual([
      'partitions_short:main:audit_log_v2',
      'partitions_short:main:outbox_v2',
    ]);
  });

  it('finds a defect planted in a database in state B, and leaves one out that it does not reach', async () => {
    const check = () => fleet([isolationPart({ databaseIds: ['b', 'main'], alert: { env: {} } })]);
    const newest = async () =>
      (
        await sql(
          'select ok, databases from platform.isolation_checks order by checked_at desc limit 1',
        )
      )[0] as { ok: boolean; databases: { id: string; error?: string; defects: unknown[] }[] };
    await world.owner(
      'b',
      `create table tenant.zz_open
         (tenant_id uuid not null, id uuid not null, primary key (tenant_id, id))`,
    );
    try {
      world.host(true);
      expect(await check()).not.toHaveProperty('unreached');
      const row = await newest();
      expect(row.ok).toBe(false);
      expect(row.databases.map((d) => [d.id, d.defects.length > 0])).toEqual([
        ['b', true],
        ['main', false],
      ]);
      expect(JSON.stringify(row.databases[0]?.defects)).toContain('tenant.zz_open');
    } finally {
      await world.owner('b', 'drop table tenant.zz_open');
    }
    world.host(false);
    expect((await check()).unreached).toEqual(['b']);
    // Nobody looked at it, so the row does not speak of it.
    expect((await newest()).databases.map((d) => d.id)).toEqual(['main']);
  });
});

describe('a deletion whose database turns off after the claim', () => {
  /** A closed tenant of `b` with its deletion, due now. */
  async function due(kind: 'of staff' | 'automatic'): Promise<{ id: string; tenantId: string }> {
    world.prepare();
    const { tenantId } = await createTestTenant({ database: 'b', status: 'closed' });
    await sql(`update platform.tenants set closed_at = $2 where id = $1::uuid`, [
      tenantId,
      iso(-100 * DAY),
    ]);
    if (kind === 'automatic') await setAutoDelete(tenantId);
    const op = await createOperation(
      tenantId,
      'delete',
      kind === 'automatic' ? { reason: 'automatic' } : { requestedBy: newId() },
    );
    if (kind === 'automatic') {
      await sql(
        `update platform.tenant_operations
            set created_at = $2, notice_sent_at = $3, not_before = $4 where id = $1::uuid`,
        [op.id, iso(-10 * DAY), iso(-8 * DAY), iso(-DAY)],
      );
    }
    return { id: op.id, tenantId };
  }

  it.each(['of staff', 'automatic'] as const)(
    'one %s keeps its attempts and has no mark, and goes on when the database is reached',
    async (kind) => {
      await world.bInState('A');
      const { id, tenantId } = await due(kind);
      world.host(false);
      const tick = (afterPhase?: (next: string) => Promise<void>) =>
        runLifecycleTick({
          budgetMs: 60_000,
          seams: {
            cursorPrefix: newId(),
            tenantIds: [tenantId],
            runners: { delete: createDeleteRunner(afterPhase ? { afterPhase } : {}) },
            hourly: {},
            perTick: [],
          },
        });
      // The database changes its state right before the line, while its reach `admin` is kept.
      const p = await tick(async (next) => {
        if (next === 'objects') await world.bInState('B');
      });
      expect(p.operation).toEqual({ kind: 'delete', outcome: 'unreached' });
      expect(p.unreached).toEqual(['b']);
      expect(p.errors).toEqual({});
      const left = { state: 'running', attempts: 0, lease_until: null, error_code: null };
      expect(await operation(id)).toMatchObject({ ...left, phase: 'objects', mark: null });
      // Nothing closed the tenant to writes.
      expect(
        await world.owner('b', 'select state from hosting.tenants where tenant_id = $1::uuid', [
          tenantId,
        ]),
      ).not.toContainEqual({ state: 'read_only' });

      // And however often it is due: it is not claimed.
      for (let i = 0; i < 7; i++) {
        expect(await tick()).toMatchObject({ operation: null, unreached: ['b'] });
      }
      expect(await operation(id)).toMatchObject(left);

      world.host(true);
      expect((await tick()).operation).toEqual({ kind: 'delete', outcome: 'done' });
      expect(await sql('select id from platform.tenants where id = $1::uuid', [tenantId])).toEqual(
        [],
      );
    },
    60_000,
  );
});

describe('a deletion that asks for prepaid advertising money', () => {
  it('that this process cannot ask is left to another host at once, its attempts kept; there it ends', async () => {
    world.prepare();
    const { tenantId } = await createTestTenant({ database: 'b', status: 'closed' });
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: newId() });
    const tick = (reaches = false) =>
      runLifecycleTick({
        budgetMs: 60_000,
        seams: {
          cursorPrefix: newId(),
          tenantIds: [tenantId],
          runners: { delete: createDeleteRunner() },
          hourly: {},
          perTick: [],
          // The claim is told that the database is reached.
          ...(reaches ? { reachOf: async () => ({ role: 'ops' as const }) } : {}),
        },
      });
    world.host(false);
    const p = await tick(true);
    expect(p.operation).toEqual({ kind: 'delete', outcome: 'unreached' });
    expect([p.unreached, p.errors]).toEqual([['b'], {}]);
    // Not `queued` for an hour, as one whose money is not settled.
    const left = { state: 'running', attempts: 0, lease_until: null, error_code: null };
    expect(await operation(id)).toMatchObject({ ...left, phase: null, mark: null });
    expect(logged.filter((l) => l.includes('lifecycle: funds.'))).toEqual([]);

    world.host(true);
    expect((await tick()).operation).toEqual({ kind: 'delete', outcome: 'done' });
  }, 60_000);
});

describe('a deletion that asks for refunds nobody knows the end of', () => {
  /** A closed tenant of `b` with one refund that was asked for, and its deletion of staff. */
  async function withRefund() {
    world.prepare();
    const { tenantId } = await createTestTenant({ database: 'b', status: 'closed' });
    const [account, payment, refund] = [`acct_${newId().slice(-12)}`, newId(), newId()];
    await sql(
      `insert into platform.payment_accounts (account_id, tenant_id, provider, state, checked_at)
       values ($1, $2::uuid, 'stripe', 'ready', now())`,
      [account, tenantId],
    );
    await world.owner(
      'b',
      `insert into tenant.payments
         (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
          automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until, state)
       values ($1::uuid, $2::uuid, 'test', 'order-1', $3::uuid, 1000, 'EUR',
               '[{"name":"A thing","quantity":1,"unitMinor":1000}]', false,
               'https://shop.example.test/ok', 'https://shop.example.test/no', $4, repeat('a', 64),
               now() + interval '1 day', 'started')`,
      [tenantId, payment, newId(), account],
      tenantId,
    );
    await world.owner(
      'b',
      `update tenant.payments set received_minor = 1000, received_currency = 'EUR', paid_at = now(),
              state = 'paid'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenantId, payment],
      tenantId,
    );
    await world.owner(
      'b',
      `insert into tenant.payment_refunds
         (tenant_id, id, payment_id, command_id, amount_minor, state)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 100, 'asked')`,
      [tenantId, refund, payment, newId()],
      tenantId,
    );
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: newId() });
    const tick = (reaches = false) =>
      runLifecycleTick({
        budgetMs: 60_000,
        seams: {
          cursorPrefix: newId(),
          tenantIds: [tenantId],
          runners: { delete: createDeleteRunner({ cancelSubscriptions: false }) },
          hourly: {},
          perTick: [],
          // The claim is told that the database is reached.
          ...(reaches ? { reachOf: async () => ({ role: 'ops' as const }) } : {}),
        },
      });
    return { tenantId, id, refund, tick };
  }

  it('that this process cannot ask is left to another host, its attempts kept; there it waits, then ends', async () => {
    const { tenantId, id, refund, tick } = await withRefund();
    world.host(false);
    const p = await tick(true);
    expect(p.operation).toEqual({ kind: 'delete', outcome: 'unreached' });
    expect([p.unreached, p.errors]).toEqual([['b'], {}]);
    const left = { state: 'running', attempts: 0, lease_until: null, error_code: null };
    expect(await operation(id)).toMatchObject({ ...left, phase: null, mark: null });
    expect(logged.filter((l) => l.includes('refunds.unreadable'))).toEqual([]);

    // The host that reaches it asks as `erp_ops`, in state B: one refund is open.
    world.host(true);
    expect((await tick()).operation).toEqual({ kind: 'delete', outcome: 'waiting' });
    const [waits] = await sql(
      `select state, progress->>'waitingFor' as waits, progress->>'refunds' as refunds
         from platform.tenant_operations where id = $1::uuid`,
      [id],
    );
    expect(waits).toEqual({ state: 'queued', waits: 'refunds', refunds: '1' });

    // Settled: the deletion closes the tenant, with the question asked once more in that change.
    await world.owner(
      'b',
      `update tenant.payment_refunds set state = 'failed', error_code = 'test'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenantId, refund],
      tenantId,
    );
    await sql('update platform.tenant_operations set not_before = now() where id = $1::uuid', [id]);
    expect((await tick()).operation).toEqual({ kind: 'delete', outcome: 'done' });
    expect(await sql('select id from platform.tenants where id = $1::uuid', [tenantId])).toEqual(
      [],
    );
  }, 60_000);
});

describe('an archive run whose database turns off after the claim', () => {
  it('is free again at once, from where it stood', async () => {
    await sql(
      `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
       values ('b', 'tenant_time.gone', '2020-01-01Z', '2020-02-01Z', 'queued')`,
    );
    const p = await runLifecycleTick({
      budgetMs: 60_000,
      seams: {
        cursorPrefix: newId(),
        runners: {},
        hourly: {},
        // The claim is told that the database is reached.
        perTick: [
          {
            name: 'archiveSlice',
            run: createArchiveSlice({ reachOf: async () => ({ role: 'ops' }) }),
          },
        ],
      },
    });
    expect([p.errors, p.unreached]).toEqual([{}, ['b']]);
    expect(p.perTick.archiveSlice).toMatchObject({ ran: true, detail: { stopped: 'unreached' } });
    expect(
      await sql(
        `select state, lease_until, error_code from platform.archive_runs where database_id = 'b'`,
      ),
    ).toEqual([{ state: 'running', lease_until: null, error_code: null }]);
  });
});

describe('the question about posted documents', () => {
  it('is asked once for two tenants of a database that turned off after its claim; the others get their deletion', async () => {
    world.prepare();
    const made: Record<string, string> = {};
    for (const [name, database] of [
      ['first', 'b'],
      ['second', 'b'],
      ['other', 'main'],
    ] as const) {
      const { tenantId } = await createTestTenant({ database, status: 'closed' });
      made[name] = tenantId;
      await sql(`update platform.tenants set closed_at = $2 where id = $1::uuid`, [
        tenantId,
        iso(-400 * DAY),
      ]);
      await setAutoDelete(tenantId);
      await giveBillingUser(tenantId);
    }
    world.host(false);
    const p = await runLifecycleTick({
      budgetMs: 60_000,
      seams: {
        cursorPrefix: newId(),
        tenantIds: Object.values(made),
        runners: {},
        // The claim is told that both are reached.
        hourly: { autoDeletions: createAutoDeletions({ reachOf: async () => ({ role: 'ops' }) }) },
        perTick: [],
      },
    });
    expect(p.unreached).toEqual(['b']);
    expect(p.hourly.autoDeletions?.detail).toMatchObject({
      created: 1,
      createFailed: 1,
      databaseSkipped: 1,
    });
    // One question: one tenant is reported, the database is named once.
    expect(logged.filter((l) => l.includes('auto_deletion.create_failed'))).toHaveLength(1);
    expect(logged.filter((l) => l.includes('posted_documents.database_failed b'))).toHaveLength(1);
    const ops = await sql(
      `select tenant_id::text as id from platform.tenant_operations
        where kind = 'delete' and tenant_id = any($1::uuid[])`,
      [Object.values(made)],
    );
    expect(ops.map((o) => o.id)).toEqual([made.other]);
  });
});

describe('the alert signin_rule_unmet', () => {
  it('stays open while a database has no credential here: the rule throws and says nothing', async () => {
    world.prepare();
    await createTestTenant({ database: 'b' });
    const rule = (over: SigninRuleSeams = {}) =>
      signinRuleUnmetRule({ deployed: async () => ['password'], cursor: newId(), ...over });
    const evaluate = (one = rule()) =>
      evaluateRules({ rules: [one], now: new Date(), deps: { env: {} } });
    const open = async () =>
      (
        await sql(
          `select count(*)::int as n from platform.alerts
            where rule = 'signin_rule_unmet' and resolved_at is null`,
        )
      )[0]?.n;
    // An alert opened by an earlier look.
    expect((await evaluate(rule({ unmet: async () => true }))).opened).toBe(1);

    // Neither an address nor a credential of the registry: the list of one role would not name `b`.
    world.host('main alone');
    const unreached: string[] = [];
    await expect(
      withTickReach(() =>
        rule().evaluate({ now: new Date(), leftOut: (id) => unreached.push(id) }),
      ),
    ).rejects.toThrow('not every workspace');
    expect(unreached).toEqual(['b']);
    expect((await fleet([rulesPart([rule()], { alert: { env: {} } })])).unreached).toEqual(['b']);
    expect(await open()).toBe(1);

    // A host that reaches both looks at every workspace, and closes it.
    world.host(true);
    await fleet([rulesPart([rule()], { alert: { env: {} } })]);
    expect(await open()).toBe(0);
  });
});

describe('a restore run', () => {
  /** A requested dry run of a new tenant of `database`. */
  async function requested(database: 'main' | 'b'): Promise<string> {
    world.prepare();
    const { tenantId } = await createTestTenant({ database });
    const run = newId();
    await sql(
      `insert into platform.tenant_restore_runs
         (id, tenant_id, at, dry_run, reason, options, requested_by, via)
       values ($1::uuid, $2::uuid, now(), true, 'left out', '{}', $3::uuid, 'api')`,
      [run, tenantId, newId()],
    );
    return run;
  }
  const runRow = async (id: string) =>
    (
      await sql(
        `select state, error_code, lease_owner, started_at from platform.tenant_restore_runs
          where id = $1::uuid`,
        [id],
      )
    )[0];
  /** A source whose "copy" of the tenant database is the live one. */
  const liveSource = (): RestoreSource => {
    const overrides = {
      main: { database: world.names.main },
      platform: { database: world.names.main },
    };
    return {
      kind: 'fake',
      window: async () => new Date(0),
      open: async ({ runId }) => ({
        ref: { kind: 'fake', runId, at: iso(0), databases: {}, ids: {} } as never,
        overrides,
      }),
      reopen: async () => overrides,
      close: async () => {},
      sweep: async () => 0,
    };
  };

  it('of a database that is off is not claimed and stays as it is', async () => {
    const run = await requested('b');
    world.host(false);
    const before = await runRow(run);
    await expect(
      advanceRun(run, { leaseOwner: newId(), source: liveSource() }),
    ).rejects.toBeInstanceOf(TenantReachOffError);
    expect(await runRow(run)).toEqual(before);
    expect(before).toMatchObject({ state: 'requested', lease_owner: null });
  });

  it('that meets a live host ends with snapshot_live_refused', async () => {
    const run = await requested('main');
    // Without its grant `erp_ops` cannot read the "copy", and nobody else may read a live database.
    await world.owner('main', 'revoke usage on schema tenant from erp_ops');
    try {
      world.host(true);
      const end = await advanceRun(run, { leaseOwner: newId(), source: liveSource() });
      expect(end).toEqual({ state: 'failed', done: true });
      expect(await runRow(run)).toMatchObject({ error_code: 'snapshot_live_refused' });
    } finally {
      await world.owner('main', 'grant usage on schema tenant to erp_ops');
      forgetReach('main');
    }
    // An export that ends so is told by its code too, and the command has words for it.
    expect(LIFECYCLE_ERROR_CODES).toContain('snapshot_live_refused');
    expect(explainStop('snapshot_live_refused')).toContain('live database');
  });
});
