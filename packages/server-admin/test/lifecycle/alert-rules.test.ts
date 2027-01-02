// T11FS11: the alert rules of the data lifecycle (design 2.21, Q11.86). Everything is the file's
// own: tenant ids that no other file has, database ids `t11f_<suffix>...`, a year no other file's
// lifecycle rows are in, its own cursor prefix. The parts of the tenant databases are not read:
// `datedPartsStatus` answers the rows of the test (the report and its thresholds are the real
// ones). Emails go to `alert.env` through a send seam, never `process.env`.
import type { DatedPartStatus } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type AlertDeps,
  type AlertRule,
  defineAlertRule,
  evaluateRules,
} from '../../src/fleet/alerts.ts';
import en from '../../src/fleet/locales/en.json' with { type: 'json' };
import { alertText } from '../../src/fleet/text.ts';
import { defaultFleetParts } from '../../src/fleet/tick.ts';
import {
  ARCHIVE_REFUSED_RULE,
  DEFAULT_ROWS_RULE,
  DELETION_DUE_RULE,
  DELETION_STUCK_RULE,
  DELETION_UNTOLD_RULE,
  DELETION_WITHHELD_RULE,
  LIFECYCLE_FAILED_RULE,
  LIFECYCLE_RULES,
  PARTITIONS_SHORT_RULE,
} from '../../src/lifecycle/alert-rules.ts';
import { giveBillingUser, setAutoDelete } from './delete-support.ts';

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

const parts = vi.hoisted(() => ({
  configured: [] as string[],
  rows: new Map<string, unknown[]>(),
}));
vi.mock('@erp/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/db')>()),
  datedPartsDatabaseIds: async () => parts.configured,
  // As the real one (T12H): a database that is not reached from here is an error, never an empty list.
  datedPartsStatus: async (id: string) => {
    const { TenantReachOffError } = await importOriginal<typeof import('@erp/db')>();
    if (!parts.configured.includes(id)) throw new TenantReachOffError(id, 'no credential');
    return parts.rows.get(id) ?? [];
  },
}));

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11f_alerts${SUFFIX}`;
const YEAR = 3000 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 700);
const NOW = new Date(`${YEAR}-05-07T12:00:00.000Z`);
const DAY = 86_400_000;
const at = (ms: number): string => new Date(NOW.getTime() + ms).toISOString();
const DB_A = `t11f_${SUFFIX}_a`;
const DB_B = `t11f_${SUFFIX}_b`;
const DB_NONE = `t11f_${SUFFIX}_none`;
parts.configured = [DB_A, DB_B];

const tenants: string[] = [];
const tenant = (): string => {
  const id = newId();
  tenants.push(id);
  return id;
};

interface Sent {
  to: string;
  subject: string;
}
const sent: Sent[] = [];
const ADDRESSES = [`one-${SUFFIX}@example.test`, `two-${SUFFIX}@example.test`];
const deps: AlertDeps = {
  env: { ALERT_EMAILS: ADDRESSES.join(',') },
  send: (async (message: Sent) => {
    sent.push(message);
  }) as unknown as NonNullable<AlertDeps['send']>,
};

const sql = <T>(text: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'platform', async (c) => (await c.query(text, params)) as T[]);

const operation = async (
  tenantId: string,
  kind: 'delete' | 'export',
  state: string,
  extra: {
    finishedAt?: string;
    errorCode?: string;
    notBefore?: string;
    requestedBy?: string;
    noticeSentAt?: string;
    cursor?: Record<string, unknown>;
  } = {},
): Promise<string> => {
  const id = newId();
  await sql(
    `insert into platform.tenant_operations
       (id, tenant_id, kind, state, error_code, finished_at, not_before, requested_by,
        notice_sent_at, cursor)
     values ($1, $2, $3, $4, $5, $6::timestamptz, coalesce($7::timestamptz, now()), $8,
             $9::timestamptz, coalesce($10::text::jsonb, '{}'))`,
    [
      id,
      tenantId,
      kind,
      state,
      extra.errorCode ?? null,
      extra.finishedAt ?? null,
      extra.notBefore ?? null,
      extra.requestedBy ?? null,
      extra.noticeSentAt ?? null,
      extra.cursor ? JSON.stringify(extra.cursor) : null,
    ],
  );
  return id;
};

const archiveRun = (databaseId: string, month: number, state: string, code: string | null) =>
  sql(
    `insert into platform.archive_runs (database_id, part, period_from, period_to, state, error_code)
     values ($1, $2, $3::timestamptz, $3::timestamptz + interval '1 month', $4, $5)`,
    [
      databaseId,
      `tenant_time.t11f_${SUFFIX}_${month}`,
      `${YEAR - 2}-0${month}-01T00:00:00Z`,
      state,
      code,
    ],
  );

/** The open alerts of `rule` whose key or tenant is one of this file's. */
const open = async (rule: string): Promise<{ key: string; severity: string }[]> =>
  sql(
    `select key, severity from platform.alerts
      where rule = $1 and resolved_at is null
        and (key like $2 or subject_id = any($3::text[]) or params->>'tenantId' = any($3::text[]))
      order by key`,
    [rule, `%t11f_${SUFFIX}%`, tenants],
  );

const evaluate = (rule: AlertRule, restriction: { databaseIds?: string[] } = {}) =>
  evaluateRules({ rules: [rule], now: NOW, deps, ...restriction });

/** The text of each condition: every placeholder filled, every param shown, only declared ones. */
function expectText(rule: AlertRule, params: Record<string, string | number>): void {
  const { title, body } = alertText(rule.code, params);
  expect(`${title} ${body}`, rule.code).not.toContain('{{');
  const source = (en.alerts as Record<string, { title: string; body: string }>)[rule.code];
  for (const m of `${source?.title} ${source?.body}`.matchAll(/\{\{(\w+)\}\}/g)) {
    expect(Object.keys(rule.params), rule.code).toContain(m[1]);
  }
  for (const value of Object.values(params)) {
    expect(`${title} ${body}`, `${rule.code}: ${value}`).toContain(String(value));
  }
}

afterAll(async () => {
  await sql(
    `delete from platform.alerts
      where rule = any($1::text[])
        and (key like $2 or subject_id = any($3::text[]) or params->>'tenantId' = any($3::text[]))`,
    [LIFECYCLE_RULES.map((r) => r.code), `%t11f_${SUFFIX}%`, tenants],
  );
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [tenants]);
  await sql('delete from platform.archive_runs where database_id = any($1::text[])', [
    [DB_A, DB_B],
  ]);
  await sql('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
});

describe('the rules of the data lifecycle', () => {
  it('have the codes, severities, subjects and intervals', () => {
    expect(LIFECYCLE_RULES.map((r) => [r.code, r.severity, r.subjectKind, r.everySeconds])).toEqual(
      [
        ['lifecycle_failed', 'warning', 'operation', 300],
        ['archive_refused', 'critical', 'database', 300],
        ['partitions_short', 'warning', 'database', 3600],
        ['default_rows', 'warning', 'database', 3600],
        ['deletion_due', 'info', 'tenant', 3600],
        ['deletion_untold', 'warning', 'tenant', 3600],
        ['deletion_withheld', 'warning', 'tenant', 3600],
        ['deletion_refunds', 'warning', 'tenant', 3600],
        ['deletion_advertising', 'warning', 'tenant', 3600],
        ['deletion_names', 'warning', 'tenant', 3600],
        ['deletion_subscription', 'warning', 'tenant', 3600],
        ['deletion_stuck', 'warning', 'tenant', 3600],
        ['deletion_undone', 'critical', 'tenant', 3600],
        ['restore_source_refused', 'critical', 'tenant', 300],
        ['billing_closed_charged', 'critical', 'tenant', 300],
        ['billing_end_left', 'warning', 'tenant', 3600],
      ],
    );
  });

  it('lifecycle_failed: a failure of 7 days with no later done one; emails; resolves', async () => {
    const [a, b, c, d] = [tenant(), tenant(), tenant(), tenant()];
    const edge = await operation(a, 'export', 'failed', {
      finishedAt: at(-7 * DAY),
      errorCode: 'no_store',
    });
    await operation(b, 'export', 'failed', { finishedAt: at(-7 * DAY - 1), errorCode: 'no_store' });
    // A later done export answers the failure; a done deletion or an earlier export does not.
    await operation(c, 'export', 'failed', { finishedAt: at(-3 * DAY), errorCode: 'no_store' });
    await operation(c, 'export', 'done', { finishedAt: at(-2 * DAY) });
    await operation(d, 'export', 'done', { finishedAt: at(-3 * DAY) });
    await operation(d, 'delete', 'done', { finishedAt: at(-DAY) });
    const odd = await operation(d, 'export', 'failed', {
      finishedAt: at(-2 * DAY),
      errorCode: '57014',
    });

    const conditions = await LIFECYCLE_FAILED_RULE.evaluate({ now: NOW, tenantIds: [a, b, c, d] });
    const expected = [
      {
        key: `lifecycle_failed:${edge}`,
        subjectId: edge,
        params: { kind: 'export', tenantId: a, code: 'no_store' },
      },
      {
        key: `lifecycle_failed:${odd}`,
        subjectId: odd,
        params: { kind: 'export', tenantId: d, code: 'other' },
      },
    ];
    expect(conditions).toEqual(expected);
    for (const x of conditions) expectText(LIFECYCLE_FAILED_RULE, x.params);
    // The code of a missing storage is explained in words, for an export and for a deletion.
    for (const kind of ['export', 'delete']) {
      const { body } = alertText('lifecycle_failed', { kind, tenantId: a, code: 'no_store' });
      expect(body).toMatch(/no_store: .*storage .*is not set up/);
    }

    // The engine reconciles an `operation` rule only without a restriction.
    const own = defineAlertRule({
      ...LIFECYCLE_FAILED_RULE,
      evaluate: (ctx) => LIFECYCLE_FAILED_RULE.evaluate({ ...ctx, tenantIds: [a, b, c, d] }),
    });
    sent.length = 0;
    await evaluate(own);
    expect(sent.map((m) => m.to).sort()).toEqual([...ADDRESSES, ...ADDRESSES].sort());
    await evaluate(own);
    expect(sent).toHaveLength(4);

    await operation(a, 'export', 'done', { finishedAt: at(-DAY) });
    await evaluate(own);
    expect((await open('lifecycle_failed')).map((r) => r.key)).toEqual([`lifecycle_failed:${odd}`]);
  });

  it('lifecycle_failed: names a deletion that could not ask for posted documents, and sends nobody to delete by hand', async () => {
    const t = tenant();
    const id = await operation(t, 'delete', 'failed', {
      finishedAt: at(-DAY),
      errorCode: 'posted_unreadable',
    });
    const conditions = await LIFECYCLE_FAILED_RULE.evaluate({ now: NOW, tenantIds: [t] });
    expect(conditions).toEqual([
      {
        key: `lifecycle_failed:${id}`,
        subjectId: id,
        params: { kind: 'delete', tenantId: t, code: 'posted_unreadable' },
      },
    ]);
    const { body } = alertText('lifecycle_failed', {
      kind: 'delete',
      tenantId: t,
      code: 'posted_unreadable',
    });
    expect(body).toMatch(/posted_unreadable: .*could not be asked for posted financial documents/);
    expect(body).toContain('Do not start a deletion again by hand when the system had started it');
    expect(body).toContain('is made after 24 hours');
    expect(body).not.toContain('start the operation again');
  });

  it.each([
    [
      'document_file_missing',
      /put the file back .* or, when it is lost for good, ask with a written reason and the number of lost files .* when all are missing, .* the wrong one/,
    ],
    [
      'document_file_altered',
      /put the file back .* or, when it is lost for good, ask with a written reason and the number of lost files .* when all are missing, .* the wrong one/,
    ],
    ['no_file_store', /no_file_store: the file storage is not set up; set it up and ask again/],
    ['documents_incomplete', /documents_incomplete: .*; ask again/],
  ])('lifecycle_failed: names %s as itself and says what to do', async (code, what) => {
    const t = tenant();
    const words = 'nobody has a copy of this file';
    const id = await operation(t, 'delete', 'failed', {
      finishedAt: at(-DAY),
      errorCode: code,
      requestedBy: newId(),
      cursor: { acceptLostFiles: { reason: words, files: 1, by: null } },
    });
    const conditions = await LIFECYCLE_FAILED_RULE.evaluate({ now: NOW, tenantIds: [t] });
    expect(conditions).toEqual([
      {
        key: `lifecycle_failed:${id}`,
        subjectId: id,
        params: { kind: 'delete', tenantId: t, code },
      },
    ]);
    expectText(LIFECYCLE_FAILED_RULE, conditions[0]?.params ?? {});
    const { body } = alertText('lifecycle_failed', { kind: 'delete', tenantId: t, code });
    expect(body).toContain(`failed with the code ${code} `);
    expect(body).toMatch(what);
    expect(body).toContain('"Posted documents of a deleted tenant"');
  });

  it('lifecycle_failed: names a tenant that its database does not let go, and where the steps are', async () => {
    const t = tenant();
    await operation(t, 'delete', 'failed', {
      finishedAt: at(-DAY),
      errorCode: 'not_closed_for_deletion',
      requestedBy: newId(),
    });
    const [condition] = await LIFECYCLE_FAILED_RULE.evaluate({ now: NOW, tenantIds: [t] });
    expect(condition?.params).toMatchObject({ code: 'not_closed_for_deletion' });
    expectText(LIFECYCLE_FAILED_RULE, condition?.params ?? {});
    const { body } = alertText('lifecycle_failed', {
      kind: 'delete',
      tenantId: t,
      code: 'not_closed_for_deletion',
    });
    expect(body).toMatch(/not_closed_for_deletion: .*no deletion closed the tenant there/);
    expect(body).toContain('"A tenant that its database does not let go"');
  });

  it('lifecycle_failed: a deletion that failed past its first removal stays until a later one is done', async () => {
    const [half, old, before, exported] = [tenant(), tenant(), tenant(), tenant()];
    const failed = { finishedAt: at(-90 * DAY), errorCode: 'store_failed' };
    const none = { phase: 'objects', removalStartedAt: null, filesRemoved: null };
    const marked = { ...none, removalStartedAt: at(-90 * DAY) };
    // Whoever asked for it.
    const first = await operation(half, 'delete', 'failed', { ...failed, cursor: marked });
    const second = await operation(old, 'delete', 'failed', {
      ...failed,
      requestedBy: newId(),
      cursor: { ...none, phase: 'purge' },
    });
    // Before the first removal, and an export: gone after 7 days, as ever.
    await operation(before, 'delete', 'failed', { ...failed, cursor: none });
    await operation(exported, 'export', 'failed', { ...failed, cursor: marked });
    const found = async () =>
      (
        await LIFECYCLE_FAILED_RULE.evaluate({
          now: NOW,
          tenantIds: [half, old, before, exported],
        })
      ).map((c) => c.subjectId);
    expect(await found()).toEqual([first, second].sort());
    // A later deletion that ended without deleting changes nothing; a done one ends it.
    await operation(half, 'delete', 'cancelled', { finishedAt: at(-80 * DAY) });
    await operation(half, 'delete', 'failed', {
      ...failed,
      finishedAt: at(-79 * DAY),
      cursor: none,
    });
    expect(await found()).toEqual([first, second].sort());
    await operation(half, 'delete', 'done', { finishedAt: at(-60 * DAY), requestedBy: newId() });
    expect(await found()).toEqual([second]);
    // The tick that failed it had a clock 5 minutes ahead; the done one has the database's.
    await operation(old, 'delete', 'done', { finishedAt: at(-90 * DAY - 300_000) });
    expect(await found()).toEqual([]);
  });

  it('archive_refused: a run failed for unexpected rows; emails; resolves', async () => {
    await archiveRun(DB_A, 1, 'failed', 'unexpected_rows');
    await archiveRun(DB_A, 2, 'failed', 'not_archive_part');
    await archiveRun(DB_B, 3, 'copied', null);
    const ctx = { now: NOW, databaseIds: [DB_A, DB_B] };
    const conditions = await ARCHIVE_REFUSED_RULE.evaluate(ctx);
    const month = `${YEAR - 2}-01`;
    expect(conditions).toEqual([
      {
        key: `archive_refused:${DB_A}:${month}`,
        subjectId: DB_A,
        params: { databaseId: DB_A, month },
      },
    ]);
    expectText(ARCHIVE_REFUSED_RULE, conditions[0]?.params ?? {});
    sent.length = 0;
    await evaluate(ARCHIVE_REFUSED_RULE, ctx);
    expect(sent.map((m) => m.to).sort()).toEqual([...ADDRESSES].sort());

    await sql(`update platform.archive_runs set state = 'queued' where database_id = $1`, [DB_A]);
    await evaluate(ARCHIVE_REFUSED_RULE, ctx);
    expect(await open('archive_refused')).toEqual([]);
  });

  it('partitions_short and default_rows: the report of the parts; emails; resolves', async () => {
    const row = (parent: string, upperAt: Date | null, estRows = 0): DatedPartStatus => ({
      parent,
      part: `${parent}_${upperAt ? 'p' : 'default'}`,
      lowerId: upperAt ? 'a' : null,
      upperId: upperAt ? 'b' : null,
      lowerAt: upperAt ? new Date(0) : null,
      upperAt,
      estRows,
    });
    const outboxEnd = new Date(NOW.getTime() + 14 * DAY);
    const auditEnd = new Date(NOW.getTime());
    auditEnd.setUTCMonth(auditEnd.getUTCMonth() + 3);
    const healthy = [
      row('tenant.outbox_v2', outboxEnd),
      row('tenant.audit_log_v2', auditEnd),
      row('tenant.outbox_v2', null, 0),
    ];
    const short = [
      row('tenant.outbox_v2', new Date(outboxEnd.getTime() - 1)),
      row('tenant.audit_log_v2', auditEnd),
      row('tenant.outbox_v2', null, 1),
    ];
    const ctx = { now: NOW, databaseIds: [DB_A, DB_B, DB_NONE] };
    parts.rows.set(DB_A, short);
    parts.rows.set(DB_B, healthy);
    parts.rows.set(DB_NONE, short);

    const shortFound = await PARTITIONS_SHORT_RULE.evaluate(ctx);
    expect(shortFound).toEqual([
      {
        key: `partitions_short:${DB_A}:outbox_v2`,
        subjectId: DB_A,
        params: { databaseId: DB_A, table: 'outbox_v2' },
      },
    ]);
    const rowsFound = await DEFAULT_ROWS_RULE.evaluate(ctx);
    expect(rowsFound).toEqual([
      {
        key: `default_rows:${DB_A}:outbox_v2`,
        subjectId: DB_A,
        params: { databaseId: DB_A, table: 'outbox_v2', rows: 1 },
      },
    ]);
    expectText(PARTITIONS_SHORT_RULE, shortFound[0]?.params ?? {});
    expectText(DEFAULT_ROWS_RULE, rowsFound[0]?.params ?? {});

    sent.length = 0;
    await evaluate(PARTITIONS_SHORT_RULE, ctx);
    await evaluate(DEFAULT_ROWS_RULE, ctx);
    expect(sent.map((m) => m.to).sort()).toEqual([...ADDRESSES, ...ADDRESSES].sort());

    parts.rows.set(DB_A, healthy);
    await evaluate(PARTITIONS_SHORT_RULE, ctx);
    await evaluate(DEFAULT_ROWS_RULE, ctx);
    expect(await open('partitions_short')).toEqual([]);
    expect(await open('default_rows')).toEqual([]);
  });

  it('deletion_due: a queued automatic deletion within 7 days, through the fleet tick', async () => {
    const [due, far, asked] = [tenant(), tenant(), tenant()];
    const notBefore = at(7 * DAY);
    // Told, as an automatic deletion has to be.
    const noticeSentAt = at(0);
    const op = await operation(due, 'delete', 'queued', { notBefore, noticeSentAt });
    await operation(far, 'delete', 'queued', { notBefore: at(7 * DAY + 1), noticeSentAt });
    await operation(asked, 'delete', 'queued', { notBefore, requestedBy: newId() });
    const tenantIds = [due, far, asked];
    const day = notBefore.slice(0, 10);
    const conditions = await DELETION_DUE_RULE.evaluate({ now: NOW, tenantIds });
    expect(conditions).toEqual([
      { key: `deletion_due:${due}`, subjectId: due, params: { tenantId: due, day } },
    ]);
    expectText(DELETION_DUE_RULE, conditions[0]?.params ?? {});

    // The default `rules` part of the fleet tick runs these sixteen rules after those of T11D (five),
    // `database_last_open` of track TS6C, the signup's plan of step TUI08S14, the canary of track
    // TLFC, the payment events of chain F's repairs 14, the refused client, the unlisted refusal and
    // the vendor away of a connector (repairs 7, 26), the unmet sign-in rules (J-3), the staff without
    // an authenticator (keeper repairs 16), the missing figures of track TAB2, the seven of track TAB3
    // about tests, the foreign advertising account of track TADH, the two of the advertising money
    // (track TADY), the three of the reach of the staff side (T12HS04b), and the eight of websites
    // (track TWS12): the main domain with a company that may not have it (`sites_main_domain`), websites
    // that wait for staff or could not be looked at (`sites_flagged_live`, `sites_flagged`,
    // `sites_look_failed`), reported ones (`sites_reported`) and the three of all websites together
    // (`sites_failing`, `sites_refusing`, `sites_entries_failing`). Five of these 52 have a claim per
    // database (T12HS04c) and none here: they are not about tenants, which this tick is limited to.
    const rules = defaultFleetParts().find((p) => p.name === 'rules');
    const report = await rules?.run({
      now: NOW,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds,
    });
    expect(report?.units).toBe(47);
    expect(await open('deletion_due')).toEqual([{ key: `deletion_due:${due}`, severity: 'info' }]);
    sent.length = 0;
    await evaluateRules({ rules: [DELETION_DUE_RULE], now: NOW, tenantIds, deps });
    expect(sent).toEqual([]);

    await sql(`update platform.tenant_operations set state = 'cancelled' where id = $1`, [op]);
    await evaluateRules({ rules: [DELETION_DUE_RULE], now: NOW, tenantIds, deps });
    expect(await open('deletion_due')).toEqual([]);
  });

  it('deletion_due: leaves out a paused deletion and one whose key is off', async () => {
    const own = async () => {
      const { tenantId } = await createTestTenant({ status: 'closed' });
      tenants.push(tenantId);
      await setAutoDelete(tenantId);
      return tenantId;
    };
    const [paused, taken] = [await own(), await own()];
    const told = { notBefore: at(DAY), noticeSentAt: at(-6 * DAY) };
    const ids = [
      await operation(paused, 'delete', 'queued', told),
      await operation(taken, 'delete', 'queued', told),
    ];
    const due = async () =>
      (await DELETION_DUE_RULE.evaluate({ now: NOW, tenantIds: [paused, taken] })).map(
        (c) => c.subjectId,
      );
    await sql(
      `update platform.tenant_operations set reason = 'automatic' where id = any($1::uuid[])`,
      [ids],
    );
    expect(await due()).toEqual([paused, taken].sort());
    await sql(
      `update platform.tenant_operations set progress = '{"paused":"switched_off"}' where id = $1`,
      [ids[0]],
    );
    expect(await due()).toEqual([taken]);
    // Off, before the hourly part marked it.
    await setAutoDelete(taken, false);
    expect(await due()).toEqual([]);
  });

  it('deletion_untold: a closed account past its day that nobody can be told about; emails; resolves with an address', async () => {
    const closed = async (days: number, key = true): Promise<string> => {
      const { tenantId } = await createTestTenant({ status: 'closed' });
      tenants.push(tenantId);
      await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
        tenantId,
        at(-days * DAY),
      ]);
      if (key) await setAutoDelete(tenantId);
      return tenantId;
    };
    const untold = await closed(90);
    const early = await closed(90);
    await sql(
      `update platform.tenants set closed_at = closed_at + interval '1 millisecond' where id = $1`,
      [early],
    );
    const noKey = await closed(100, false);
    const told = await closed(100);
    await giveBillingUser(told);
    // Kept 100 days on request: its day has not come.
    const longer = await closed(95);
    await sql(
      `insert into platform.tenant_retention (tenant_id, closed_keep_days, reason, updated_by)
       values ($1, 100, 'asked', $2)`,
      [longer, newId()],
    );
    const active = await closed(100);
    await sql(`update platform.tenants set status = 'active' where id = $1`, [active]);
    // Held by staff, asked for by staff, and one told before the address went away.
    const [held, asked, noticed, waiting] = [
      await closed(100),
      await closed(100),
      await closed(100),
      await closed(100),
    ];
    await sql(
      `update platform.tenant_operations set error_code = 'staff', created_at = $2 where id = $1`,
      [await operation(held, 'delete', 'cancelled'), at(-DAY)],
    );
    await operation(asked, 'delete', 'queued', { requestedBy: newId() });
    await sql(`update platform.tenant_operations set notice_sent_at = now() where id = $1`, [
      await operation(noticed, 'delete', 'queued'),
    ]);
    // A deletion made earlier that waits for a notice nobody can be sent.
    await operation(waiting, 'delete', 'queued');

    // One under way: an earlier notice went out, the address is gone since.
    const running = await closed(100);
    await operation(running, 'delete', 'running');

    // Served by another region: it gets no automatic deletion, whoever could be told (TS7B-F4).
    const far = await closed(100);
    await sql(`update platform.tenants set region = 'na' where id = $1`, [far]);

    const tenantIds = [
      ...[untold, early, noKey, told, longer, active],
      ...[held, asked, noticed, waiting, running, far],
    ];
    const conditions = await DELETION_UNTOLD_RULE.evaluate({ now: NOW, tenantIds });
    expect(conditions.map((c) => c.subjectId)).toEqual([untold, waiting].sort());
    expect(conditions.find((c) => c.subjectId === untold)).toEqual({
      key: `deletion_untold:${untold}`,
      subjectId: untold,
      params: { tenantId: untold, day: at(0).slice(0, 10) },
    });
    expectText(DELETION_UNTOLD_RULE, conditions[0]?.params ?? {});

    sent.length = 0;
    const only = { rules: [DELETION_UNTOLD_RULE], now: NOW, tenantIds: [untold], deps };
    await evaluateRules(only);
    expect(sent.map((m) => m.to).sort()).toEqual([...ADDRESSES].sort());
    expect(await open('deletion_untold')).toEqual([
      { key: `deletion_untold:${untold}`, severity: 'warning' },
    ]);
    await giveBillingUser(untold);
    await evaluateRules(only);
    expect(await open('deletion_untold')).toEqual([]);
  });

  it('deletion_untold: a notice that does not go out though there is an address; never open beside deletion_due', async () => {
    const make = async (daysAgo: number, address: boolean, sentAt: string | null) => {
      const { tenantId } = await createTestTenant({ status: 'closed' });
      tenants.push(tenantId);
      await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
        tenantId,
        at(-100 * DAY),
      ]);
      await setAutoDelete(tenantId);
      if (address) await giveBillingUser(tenantId);
      // Its check moved `not_before` on by an hour, as it does while the notice was not sent.
      const id = await operation(tenantId, 'delete', 'queued', {
        notBefore: at(3_600_000),
        ...(sentAt ? { noticeSentAt: sentAt } : {}),
      });
      await sql(
        `update platform.tenant_operations set reason = 'automatic', created_at = $2 where id = $1`,
        [id, at(-daysAgo * DAY)],
      );
      return tenantId;
    };
    const refused = await make(7, true, null);
    const early = await make(6, true, null);
    const told = await make(7, true, at(-7 * DAY));
    const gone = await make(6, false, null);
    const toldThenGone = await make(7, false, at(-7 * DAY));
    const off = await make(7, true, null);
    await setAutoDelete(off, false);
    const tenantIds = [refused, early, told, gone, toldThenGone, off];
    const of = async (rule: AlertRule) =>
      (await rule.evaluate({ now: NOW, tenantIds })).map((c) => c.subjectId);
    expect(await of(DELETION_UNTOLD_RULE)).toEqual([refused, gone].sort());
    expect(await of(DELETION_DUE_RULE)).toEqual([early, told, toldThenGone].sort());
  });

  it('deletion_withheld: a closed account kept for its posted documents; emails; ends with staff, the key or a new closing', async () => {
    const make = async (code: string | null, state = 'cancelled') => {
      const { tenantId } = await createTestTenant({ status: 'closed' });
      tenants.push(tenantId);
      await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
        tenantId,
        at(-90 * DAY),
      ]);
      await setAutoDelete(tenantId);
      const id = await operation(tenantId, 'delete', state, code ? { errorCode: code } : {});
      await sql(
        `update platform.tenant_operations set reason = 'automatic', created_at = $2 where id = $1`,
        [id, at(-7 * DAY)],
      );
      return tenantId;
    };
    const kept = await make('posted_documents');
    const again = await make('posted_documents');
    const asked = await make('posted_documents');
    const off = await make('posted_documents');
    const open_ = await make('posted_documents');
    const byStaff = await make('staff');
    const moved = await make('extended');
    const waiting = await make(null, 'queued');
    // Closed anew since, a deletion of staff under way, the key off, reopened.
    await sql('update platform.tenants set closed_at = $2 where id = $1', [again, at(-6 * DAY)]);
    await operation(asked, 'delete', 'queued', { requestedBy: newId() });
    await setAutoDelete(off, false);
    await sql(`update platform.tenants set status = 'active' where id = $1`, [open_]);
    const tenantIds = [kept, again, asked, off, open_, byStaff, moved, waiting];
    const conditions = await DELETION_WITHHELD_RULE.evaluate({ now: NOW, tenantIds });
    expect(conditions).toEqual([
      {
        key: `deletion_withheld:${kept}`,
        subjectId: kept,
        params: { tenantId: kept, day: at(0).slice(0, 10) },
      },
    ]);
    expectText(DELETION_WITHHELD_RULE, conditions[0]?.params ?? {});
    // Neither announced nor called untold, though nobody can be told: one alert speaks of it.
    for (const rule of [DELETION_DUE_RULE, DELETION_UNTOLD_RULE]) {
      expect(await rule.evaluate({ now: NOW, tenantIds: [kept] }), rule.code).toEqual([]);
    }

    sent.length = 0;
    const only = { rules: [DELETION_WITHHELD_RULE], now: NOW, tenantIds: [kept], deps };
    await evaluateRules(only);
    expect(sent.map((m) => m.to).sort()).toEqual([...ADDRESSES].sort());
    expect(await open('deletion_withheld')).toEqual([
      { key: `deletion_withheld:${kept}`, severity: 'warning' },
    ]);
    await setAutoDelete(kept, false);
    await evaluateRules(only);
    expect(await open('deletion_withheld')).toEqual([]);
  });

  /** A closed tenant with the key and an address, closed `days` ago: 90 is the last day of the hourly part. */
  const closedFor = async (days: number, ms = 0): Promise<string> => {
    const { tenantId } = await createTestTenant({ status: 'closed' });
    tenants.push(tenantId);
    await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
      tenantId,
      at(-days * DAY + ms),
    ]);
    await setAutoDelete(tenantId);
    await giveBillingUser(tenantId);
    return tenantId;
  };

  it('deletion_stuck: a deletion that was not made for a day; emails; ends once it is made', async () => {
    // Made 7 days before the 90th day after the closing: on the 83rd, so named from the 84th on.
    const owed = await closedFor(84);
    const tomorrow = await closedFor(84, 1);
    const [noKey, noAddress] = [await closedFor(120), await closedFor(120)];
    await setAutoDelete(noKey, false);
    await sql('delete from platform.tenant_billing where tenant_id = $1::uuid', [noAddress]);
    const open_ = await closedFor(120);
    await sql(`update platform.tenants set status = 'active' where id = $1`, [open_]);
    // The switch came on within the last day, and one before it.
    const [fresh, long] = [await closedFor(120), await closedFor(120)];
    for (const [id, ms] of [
      [fresh, -DAY],
      [long, -DAY - 1],
    ] as const) {
      await sql(
        `insert into platform.staff_audit (id, at, staff_id, action, target, detail)
         values ($1, $2::timestamptz, $3, 'overrides.setFeature', $4, $5::text::jsonb)`,
        [
          newId(),
          at(ms),
          newId(),
          `tenant:${id}`,
          JSON.stringify({ input: { tenantId: id, key: 'lifecycle.auto_delete', enabled: true } }),
        ],
      );
    }
    // Its days were changed within the last day, and one before it.
    const [shortened, before] = [await closedFor(120), await closedFor(120)];
    for (const [id, ms] of [
      [shortened, -DAY],
      [before, -DAY - 1],
    ] as const) {
      await sql(
        `insert into platform.tenant_retention
           (tenant_id, closed_keep_days, reason, updated_by, updated_at)
         values ($1, 30, 'asked', $2, $3::timestamptz)`,
        [id, newId(), at(ms)],
      );
    }
    // A deletion that ended: `failed` has its pause of a day and then a day to be made; `extended` a day.
    const ended = async (code: string, state: string, ms: number) => {
      const id = await closedFor(120);
      const op = await operation(id, 'delete', state, { errorCode: code, finishedAt: at(ms) });
      await sql(
        `update platform.tenant_operations set reason = 'automatic', created_at = $2 where id = $1`,
        [op, at(-20 * DAY)],
      );
      return id;
    };
    const failed = await ended('posted_unreadable', 'failed', -2 * DAY + 1);
    const failedLong = await ended('posted_unreadable', 'failed', -2 * DAY - 1);
    // Held for a posted document: `deletion_withheld` names that one.
    const held = await ended('posted_documents', 'cancelled', -10 * DAY);
    // One of staff waits: nothing is owed.
    const asked = await closedFor(120);
    await operation(asked, 'delete', 'queued', { requestedBy: newId() });

    const tenantIds = [
      ...[owed, tomorrow, noKey, noAddress, open_, fresh, long, shortened, before],
      ...[failed, failedLong, held, asked],
    ];
    const conditions = await DELETION_STUCK_RULE.evaluate({ now: NOW, tenantIds });
    expect(conditions.map((c) => c.subjectId)).toEqual([owed, long, before, failedLong].sort());
    expect(conditions.find((c) => c.subjectId === owed)).toEqual({
      key: `deletion_stuck:${owed}`,
      subjectId: owed,
      params: { tenantId: owed, day: at(6 * DAY).slice(0, 10) },
    });
    expectText(DELETION_STUCK_RULE, conditions[0]?.params ?? {});

    sent.length = 0;
    const only = { rules: [DELETION_STUCK_RULE], now: NOW, tenantIds: [owed], deps };
    await evaluateRules(only);
    expect(sent.map((m) => m.to).sort()).toEqual([...ADDRESSES].sort());
    expect(await open('deletion_stuck')).toEqual([
      { key: `deletion_stuck:${owed}`, severity: 'warning' },
    ]);
    await sql(`update platform.tenant_operations set reason = 'automatic' where id = $1`, [
      await operation(owed, 'delete', 'queued', { noticeSentAt: at(0) }),
    ]);
    await evaluateRules(only);
    expect(await open('deletion_stuck')).toEqual([]);
  });

  it('deletion_stuck: one that was told and is a day late, by its notice and by its day', async () => {
    const told = async (days: number, noticeMs: number | null, set = '') => {
      const id = await closedFor(days);
      const op = await operation(id, 'delete', 'queued', {
        ...(noticeMs === null ? {} : { noticeSentAt: at(noticeMs) }),
        notBefore: at(3_600_000),
      });
      await sql(
        `update platform.tenant_operations
            set reason = 'automatic', created_at = $2::timestamptz ${set} where id = $1`,
        [op, at(-20 * DAY)],
      );
      return id;
    };
    const late = await told(120, -8 * DAY);
    const notYet = await told(120, -8 * DAY + 1);
    // Told early enough, but its own day was less than a day ago.
    const itsDay = await told(90, -20 * DAY);
    const itsDayLate = await told(91, -20 * DAY);
    const untold = await told(120, null);
    // Paused with the key on: the hourly part should have replaced it.
    const paused = await told(120, -8 * DAY, `, progress = '{"paused":"switched_off"}'`);
    const taken = await told(120, -8 * DAY, `, requested_by = '${newId()}'`);
    const under = await told(120, -8 * DAY, `, state = 'running'`);
    // `deletion_refunds` speaks of one that waits for refunds.
    const waits = await told(120, -8 * DAY, `, progress = '{"waitingFor":"refunds"}'`);
    // At its line since a day, with nothing removed: it asks Stripe at each tick and gets no answer.
    const atLine = (ms: number, more = {}) =>
      `, state = 'running', cursor = '${JSON.stringify({ phase: 'objects', removalStartedAt: at(ms), ...more })}'`;
    const silent = await told(120, -8 * DAY, atLine(-DAY));
    const silentNotYet = await told(120, -8 * DAY, atLine(-DAY + 1));
    const removing = await told(120, -8 * DAY, atLine(-DAY, { filesRemoved: 0 }));
    const tenantIds = [late, notYet, itsDay, itsDayLate, untold, paused, taken, under, waits];
    tenantIds.push(silent, silentNotYet, removing);
    const conditions = await DELETION_STUCK_RULE.evaluate({ now: NOW, tenantIds });
    expect(conditions.map((c) => c.subjectId)).toEqual([late, itsDayLate, paused, silent].sort());
  });
});
