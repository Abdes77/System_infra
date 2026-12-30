// `fleet.*`, `alerts.*` and `isolation.*` of the staff API (docs/design/part-11.md 4.4, track T11D,
// autobuild/steps/T11D-contract.md section 7): thin handlers over `../fleet`. Owner and support read
// the fleet figures, a tenant's health, the alerts and the isolation checks (`fleet.read`), and
// acknowledge or close an alert and run the isolation check now (`alerts.manage`).
//
// Every handler checks its input first: a malformed id or cursor answers `VALIDATION` with
// `issues: [{ path, code }]` before anything is looked up. The figures count active tenants only,
// so a closed tenant's last snapshot never counts. The four reads change nothing
// (`READ_ONLY_PROCEDURES`); `alerts.acknowledge` (target `alert:<id>`) and `isolation.run` (target
// `isolation_check:<id>`) leave their `platform.staff_audit` row once they succeeded.
// `alerts.resolve` writes its row in the transaction that closes the alert, with the whole note
// (`detail.note`; the summary of the input cuts it), which stands nowhere else.
// No answer carries record data or a value of tenant data: health is numbers, codes and dates, and
// an alert's text comes from the server's catalog, filled with the parameters its rule declared.
import { ALERT_NOTE_MAX, ALERT_NOTE_MIN, type AlertEntry } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { staffNames } from '../auth/names.ts';
import {
  type Alert,
  AlertCursorError,
  acknowledgeAlert,
  listAlerts,
  resolveAlertByHand,
} from '../fleet/alerts.ts';
import { readTenantHealth } from '../fleet/health.ts';
import {
  type IsolationCheck,
  type IsolationCheckDatabase,
  IsolationRunningError,
  runIsolationCheck,
} from '../fleet/isolation.ts';
import { MICRO_TIME, microTimeExists } from '../keyset.ts';
import { impl } from './base.ts';
import { cleanReason } from './overrides.ts';
import { readUsageDays } from './usage.ts';

type Issue = { path: string; code: string };
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The page size of `alerts.list` and `isolation.checks` when none is given. */
export const FLEET_DEFAULT_LIMIT = 50;
/** The days of `fleet.health` when none is given. */
export const FLEET_DEFAULT_DAYS = 30;

const refuse = (errors: unknown, issues: Issue[]): void => {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } }) as Error;
};
export const idIssues = (value: string | undefined, path: string): Issue[] =>
  value === undefined || UUID.test(value) ? [] : [{ path, code: 'invalid_id' }];

const iso = (value: unknown): string => new Date(value as string | Date).toISOString();
const num = (value: unknown): number => Number(value ?? 0);

// ---- fleet ----

export const fleetOverview = impl.fleet.overview.handler(async () => {
  const db = authDb('admin');
  const [states, alerts, checks] = await Promise.all([
    db.query<{ state: string | null; n: string | number; oldest: string | Date | null }>(
      `select h.state, count(*) as n, min(h.refreshed_at) as oldest
         from platform.tenants t
         left join platform.tenant_health h on h.tenant_id = t.id
        where t.status = 'active'
        group by h.state`,
    ),
    db.query<{ severity: string; n: string | number }>(
      `select severity, count(*) as n from platform.alerts
        where resolved_at is null group by severity`,
    ),
    // A check may hold a part of the databases (T12HS04c), so `ok` is about the newest entry of each:
    // within two hours, without a defect and without an error.
    db.query<{ checked_at: string | Date | null; ok: boolean }>(
      `select (select max(checked_at) from platform.isolation_checks) as checked_at,
              not exists (
                select from platform.databases d
                 where not coalesce((
                   select not (e.value ? 'error')
                          and coalesce(jsonb_array_length(e.value->'defects'), 0) = 0
                     from platform.isolation_checks c
                    cross join lateral jsonb_array_elements(
                      case when jsonb_typeof(c.databases) = 'array' then c.databases else '[]'::jsonb end) e
                    where c.checked_at > now() - interval '2 hours' and e.value->>'id' = d.id
                    order by c.checked_at desc, c.id desc limit 1), false)) as ok`,
    ),
  ]);
  const counts = { ok: 0, watch: 0, bad: 0, unknown: 0 };
  let oldest: number | null = null;
  for (const row of states) {
    const state =
      row.state === 'ok' || row.state === 'watch' || row.state === 'bad' ? row.state : 'unknown';
    counts[state] += num(row.n);
    if (row.oldest !== null) {
      const at = new Date(row.oldest).getTime();
      if (oldest === null || at < oldest) oldest = at;
    }
  }
  const open = { critical: 0, warning: 0, info: 0 };
  for (const row of alerts) {
    if (row.severity === 'critical' || row.severity === 'warning' || row.severity === 'info') {
      open[row.severity] += num(row.n);
    }
  }
  const last = checks[0];
  const checkedAt = last?.checked_at ?? null;
  return {
    states: counts,
    oldestRefresh: oldest === null ? null : new Date(oldest).toISOString(),
    openAlerts: open,
    lastIsolationCheck:
      checkedAt === null ? null : { checkedAt: iso(checkedAt), ok: last?.ok === true },
  };
});

/** The day `days - 1` days before `today` (`YYYY-MM-DD`, UTC). */
const daysBefore = (today: string, days: number): string =>
  new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);

export const fleetHealth = impl.fleet.health.handler(async ({ input, errors }) => {
  refuse(errors, idIssues(input.tenantId, 'tenantId'));
  const days = input.days ?? FLEET_DEFAULT_DAYS;
  const [tenant] = await authDb('admin').query(
    'select 1 from platform.tenants where id = $1::uuid',
    [input.tenantId],
  );
  if (!tenant) throw (errors as Raise).NOT_FOUND?.() as Error;
  const today = new Date().toISOString().slice(0, 10);
  const [snapshot, series] = await Promise.all([
    readTenantHealth(input.tenantId),
    readUsageDays(input.tenantId, daysBefore(today, days), today),
  ]);
  return { snapshot, series: series.map((d) => ({ day: d.day, metrics: d.metrics })) };
});

// ---- alerts ----

/** `alerts` with who closed one by hand and the note, both of the audit row `alerts.resolve` wrote. */
async function withClosedBy(alerts: Alert[]): Promise<AlertEntry[]> {
  const targets = alerts.filter((a) => a.params.resolvedBy === 'staff').map((a) => `alert:${a.id}`);
  if (targets.length === 0) return alerts;
  const rows = await authDb('admin').query<{ target: string; staff: string; note: string | null }>(
    `select target, staff_id::text as staff, detail ->> 'note' as note from platform.staff_audit
      where action = 'alerts.resolve' and target = any($1::text[]) and staff_id is not null`,
    [targets],
  );
  const names = await staffNames(rows.map((r) => r.staff));
  const by = new Map(
    rows.map((r) => [
      r.target,
      { staffId: r.staff, name: names.get(r.staff) ?? null, note: r.note ?? '' },
    ]),
  );
  return alerts.map((a) => {
    const closedBy = by.get(`alert:${a.id}`);
    return closedBy ? { ...a, closedBy } : a;
  });
}

export const alertsList = impl.alerts.list.handler(async ({ input, errors, context }) => {
  refuse(errors, idIssues(input.tenantId, 'tenantId'));
  try {
    const page = await listAlerts({
      ...(input.state ? { state: input.state } : {}),
      ...(input.severity ? { severity: input.severity } : {}),
      ...(input.tenantId ? { tenantId: input.tenantId } : {}),
      cursor: input.cursor ?? null,
      limit: input.limit ?? FLEET_DEFAULT_LIMIT,
    });
    // The note stands in the audit log: whoever may not read that does not get it here either.
    if (!context.permissions.includes('audit.read')) return page;
    return { ...page, items: await withClosedBy(page.items) };
  } catch (error) {
    // The cursor is read before the alerts are: nothing was looked up.
    if (error instanceof AlertCursorError)
      refuse(errors, [{ path: 'cursor', code: 'invalid_cursor' }]);
    throw error;
  }
});

export const alertsAcknowledge = impl.alerts.acknowledge.handler(
  async ({ input, errors, context }) => {
    refuse(errors, idIssues(input.id, 'id'));
    const staffId = context.staff.staffId;
    // Only a staff id of the table can acknowledge; a session without one cannot exist.
    if (!UUID.test(staffId)) throw (errors as Raise).FORBIDDEN?.() as Error;
    const alert = await acknowledgeAlert(input.id, staffId, { now: new Date() });
    if (!alert) throw (errors as Raise).NOT_FOUND?.() as Error;
    if (alert.resolvedAt !== null) {
      throw (errors as Raise).CONFLICT?.({ data: { reason: 'alert_resolved' } }) as Error;
    }
    await context.audit.record(undefined, { target: `alert:${alert.id}` });
    return alert;
  },
);

/** The issues of a note (cleaned and trimmed). */
const noteIssues = (note: string): Issue[] => {
  if (note === '') return [{ path: 'note', code: 'required' }];
  if (note.length < ALERT_NOTE_MIN) return [{ path: 'note', code: 'too_short' }];
  return note.length > ALERT_NOTE_MAX ? [{ path: 'note', code: 'too_long' }] : [];
};

export const alertsResolve = impl.alerts.resolve.handler(async ({ input, errors, context }) => {
  const note = cleanReason(input.note);
  refuse(errors, [...idIssues(input.id, 'id'), ...noteIssues(note)]);
  // As `alerts.acknowledge`: only a staff id of the table closes an alert.
  if (!UUID.test(context.staff.staffId)) throw (errors as Raise).FORBIDDEN?.() as Error;
  const result = await resolveAlertByHand(input.id, {
    now: new Date(),
    audit: (tx, alert) =>
      context.audit.record(tx, { target: `alert:${alert.id}`, detail: { note } }),
  });
  if (result.outcome === 'resolved') return result.alert;
  if (result.outcome === 'not_found') throw (errors as Raise).NOT_FOUND?.() as Error;
  throw (errors as Raise).CONFLICT?.({ data: { reason: result.outcome } }) as Error;
});

// ---- isolation ----

type CheckRow = {
  id: string;
  checked_at: string | Date;
  checked_key: string;
  ok: boolean;
  duration_ms: string | number;
  databases: IsolationCheckDatabase[] | string;
};

interface CheckCursor {
  c: string;
  i: string;
}

const encodeCheckCursor = (c: CheckCursor): string =>
  Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');

/** The cursor of `isolation.checks`; null when it is not one this list wrote. */
function decodeCheckCursor(text: string): CheckCursor | null {
  try {
    const c = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as Partial<CheckCursor>;
    if (
      c &&
      typeof c === 'object' &&
      typeof c.c === 'string' &&
      MICRO_TIME.test(c.c) &&
      microTimeExists(c.c) &&
      typeof c.i === 'string' &&
      UUID.test(c.i)
    ) {
      return { c: c.c, i: c.i };
    }
  } catch {}
  return null;
}

const checkOf = (row: CheckRow): IsolationCheck => ({
  id: row.id,
  checkedAt: iso(row.checked_at),
  ok: row.ok,
  durationMs: num(row.duration_ms),
  databases: typeof row.databases === 'string' ? JSON.parse(row.databases) : row.databases,
});

export const isolationChecks = impl.isolation.checks.handler(async ({ input, errors }) => {
  const cursor = input.cursor === undefined ? null : decodeCheckCursor(input.cursor);
  if (input.cursor !== undefined && cursor === null) {
    refuse(errors, [{ path: 'cursor', code: 'invalid_cursor' }]);
  }
  const limit = input.limit ?? FLEET_DEFAULT_LIMIT;
  const params: unknown[] = [limit + 1];
  let where = '';
  if (cursor) {
    params.push(cursor.c, cursor.i);
    where = 'where (checked_at, id) < ($2::timestamptz, $3::uuid)';
  }
  const rows = await authDb('admin').query<CheckRow>(
    `select id::text as id, checked_at,
            to_char(checked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as checked_key,
            ok, duration_ms, databases
       from platform.isolation_checks
      ${where}
      order by checked_at desc, id desc
      limit $1`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(checkOf),
    nextCursor:
      rows.length > limit && last ? encodeCheckCursor({ c: last.checked_key, i: last.id }) : null,
  };
});

export const isolationRun = impl.isolation.run.handler(async ({ errors, context }) => {
  let check: IsolationCheck;
  try {
    check = await runIsolationCheck({ now: new Date() });
  } catch (error) {
    if (error instanceof IsolationRunningError) {
      throw (errors as Raise).CONFLICT?.({ data: { reason: 'isolation_running' } }) as Error;
    }
    throw error;
  }
  await context.audit.record(undefined, { target: `isolation_check:${check.id}` });
  return check;
});
