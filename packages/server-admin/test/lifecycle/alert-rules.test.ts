// T11FS11: the alert rules of the data lifecycle (design 2.21, Q11.86). Everything is the file's
// own: tenant ids that no other file has, database ids `t11f_<suffix>...`, a year no other file's
// lifecycle rows are in, its own cursor prefix. The parts of the tenant databases are not read:
// `datedPartsStatus` answers the rows of the test (the report and its thresholds are the real
// ones). Emails go to `alert.env` through a send seam, never `process.env`.
import type { DatedPartStatus } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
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
  LIFECYCLE_FAILED_RULE,
  LIFECYCLE_RULES,
  PARTITIONS_SHORT_RULE,
} from '../../src/lifecycle/alert-rules.ts';

const parts = vi.hoisted(() => ({
  configured: [] as string[],
  rows: new Map<string, unknown[]>(),
}));
vi.mock('@erp/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/db')>()),
  datedPartsDatabaseIds: () => parts.configured,
  datedPartsStatus: async (id: string) => parts.rows.get(id) ?? [],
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
  extra: { finishedAt?: string; errorCode?: string; notBefore?: string; requestedBy?: string } = {},
): Promise<string> => {
  const id = newId();
  await sql(
    `insert into platform.tenant_operations
       (id, tenant_id, kind, state, error_code, finished_at, not_before, requested_by)
     values ($1, $2, $3, $4, $5, $6::timestamptz, coalesce($7::timestamptz, now()), $8)`,
    [
      id,
      tenantId,
      kind,
      state,
      extra.errorCode ?? null,
      extra.finishedAt ?? null,
      extra.notBefore ?? null,
      extra.requestedBy ?? null,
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
    const op = await operation(due, 'delete', 'queued', { notBefore });
    await operation(far, 'delete', 'queued', { notBefore: at(7 * DAY + 1) });
    await operation(asked, 'delete', 'queued', { notBefore, requestedBy: newId() });
    const tenantIds = [due, far, asked];
    const day = notBefore.slice(0, 10);
    const conditions = await DELETION_DUE_RULE.evaluate({ now: NOW, tenantIds });
    expect(conditions).toEqual([
      { key: `deletion_due:${due}`, subjectId: due, params: { tenantId: due, day } },
    ]);
    expectText(DELETION_DUE_RULE, conditions[0]?.params ?? {});

    // The default `rules` part of the fleet tick runs these five rules after those of T11D (five),
    // `database_last_open` of track TS6C, the canary of track TLFC, the two of track TAB4 about what
    // the AI proposes and the foreign advertising account of track TADH.
    const rules = defaultFleetParts().find((p) => p.name === 'rules');
    const report = await rules?.run({
      now: NOW,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds,
    });
    expect(report?.units).toBe(15);
    expect(await open('deletion_due')).toEqual([{ key: `deletion_due:${due}`, severity: 'info' }]);
    sent.length = 0;
    await evaluateRules({ rules: [DELETION_DUE_RULE], now: NOW, tenantIds, deps });
    expect(sent).toEqual([]);

    await sql(`update platform.tenant_operations set state = 'cancelled' where id = $1`, [op]);
    await evaluateRules({ rules: [DELETION_DUE_RULE], now: NOW, tenantIds, deps });
    expect(await open('deletion_due')).toEqual([]);
  });
});
