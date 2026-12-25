// `rollouts.*` of the staff API (docs/design/part-11.md 4.5, track T11E,
// autobuild/steps/T11E-contract.md section 7): thin handlers over `../fleet/rollouts`. All nine
// need `upgrades.run`. Every handler checks its input first: a malformed id or cursor answers
// `VALIDATION` with `issues: [{ path, code }]` before anything is looked up; an unknown rollout is
// `NOT_FOUND`; a refused state change is `CONFLICT` with the reason of its `ConfigConflictError`.
// The three reads change nothing (`READ_ONLY_PROCEDURES`); the six writes leave their
// `platform.staff_audit` row with target `rollout:<id>` (`create` names the new rollout). The lists
// page by keyset with the cursor scheme of `fleet/alerts.ts` (base64url JSON). Answers carry ids,
// names, subdomains, versions, counts and codes, never record data.
import { ConfigConflictError } from '@erp/config';
import { type Actor, authDb, ValidationError } from '@erp/db';
import { withNotices } from '../config/upgrade.ts';
import {
  cancelRollout,
  createRollout,
  pauseRollout,
  ROLLOUT_COLUMNS,
  type Rollout,
  type RolloutCursor,
  RolloutNotFoundError,
  type RolloutTargetSummary,
  resumeRollout,
  rollbackRollout,
  rolloutOf,
  type StoredTargetSummary,
  startRollout,
  type TargetState,
} from '../fleet/rollouts/index.ts';
import { staffProcessRole, staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';

type Issue = { path: string; code: string };
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The page size of `rollouts.list` and `rollouts.targets` when none is given. */
export const ROLLOUT_DEFAULT_LIMIT = 50;

const TARGET_STATES: readonly TargetState[] = [
  'pending',
  'planned',
  'blocked',
  'skipped',
  'applying',
  'applied',
  'failed',
  'rolled_back',
];

const actorOf = (context: AdminContext): Actor => ({
  userId: null,
  staffId: context.staff.staffId,
  requestId: context.requestId,
});

const refuse = (errors: unknown, issues: Issue[]): void => {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } }) as Error;
};
const checkId = (errors: unknown, value: string): void =>
  refuse(errors, UUID.test(value) ? [] : [{ path: 'rolloutId', code: 'invalid_id' }]);

/** Raises the contract error for what the rollout functions refused; anything else is a 500. */
function raised(errors: unknown, error: unknown): never {
  const raise = errors as Raise;
  if (error instanceof ConfigConflictError) {
    throw raise.CONFLICT?.({ data: { reason: error.reason } }) as Error;
  }
  if (error instanceof ValidationError) {
    throw raise.VALIDATION?.({ data: { issues: error.issues } }) as Error;
  }
  if (error instanceof RolloutNotFoundError) throw raise.NOT_FOUND?.() as Error;
  throw error;
}

async function guarded<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    return raised(errors, error);
  }
}

// ---- cursors (the scheme of `fleet/alerts.ts`: base64url JSON, refused when not ours) ----

const CREATED_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** True when the cursor's time exists (no month 13, no 30 February), so the query can read it. */
const timeExists = (key: string): boolean => {
  const ms = key.slice(0, 23);
  const at = new Date(`${ms}Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 23) === ms;
};

export const encodeCursor = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

export function decodeCursor(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The cursor of a list by time, as `rollouts.list` (`c` created_at to the microsecond, `i` id), or null. */
export function listCursor(text: string): { c: string; i: string } | null {
  const c = decodeCursor(text);
  if (
    c &&
    typeof c.c === 'string' &&
    CREATED_KEY.test(c.c) &&
    timeExists(c.c) &&
    typeof c.i === 'string' &&
    UUID.test(c.i)
  ) {
    return { c: c.c, i: c.i };
  }
  return null;
}

/** The cursor of `rollouts.targets` (`t` the last tenant id), or null. */
function targetCursor(text: string): { t: string } | null {
  const c = decodeCursor(text);
  return c && typeof c.t === 'string' && UUID.test(c.t) ? { t: c.t } : null;
}

// ---- reads ----

export const rolloutsList = impl.rollouts.list.handler(async ({ input, errors }) => {
  const cursor = input.cursor === undefined ? null : listCursor(input.cursor);
  if (input.cursor !== undefined && cursor === null) {
    refuse(errors, [{ path: 'cursor', code: 'invalid_cursor' }]);
  }
  const limit = input.limit ?? ROLLOUT_DEFAULT_LIMIT;
  const where: string[] = [];
  const params: unknown[] = [];
  if (input.state !== undefined) {
    params.push(input.state);
    where.push(`state = $${params.length}`);
  }
  if (cursor) {
    params.push(cursor.c, cursor.i);
    where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  params.push(limit + 1);
  const rows = await authDb('admin').query<Record<string, unknown>>(
    `select ${ROLLOUT_COLUMNS},
            to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_key
       from platform.rollouts
      ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
      order by created_at desc, id desc
      limit $${params.length}`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(rolloutOf),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ c: String(last.created_key), i: String(last.id) })
        : null,
  };
});

type WaveRow = {
  wave: number;
  size: string | number;
  applied: string | number;
  failed: string | number;
};

export const rolloutsGet = impl.rollouts.get.handler(async ({ input, errors }) => {
  checkId(errors, input.rolloutId);
  const db = authDb('admin');
  const [row] = await db.query<Record<string, unknown>>(
    `select ${ROLLOUT_COLUMNS}, cursor from platform.rollouts where id = $1::uuid`,
    [input.rolloutId],
  );
  if (!row) throw (errors as Raise).NOT_FOUND?.() as Error;
  const [states, waves] = await Promise.all([
    db.query<{ state: string; n: string | number }>(
      `select state, count(*) as n from platform.rollout_targets
        where rollout_id = $1::uuid group by state`,
      [input.rolloutId],
    ),
    db.query<WaveRow>(
      `select wave, count(*) as size,
              count(*) filter (where state = 'applied') as applied,
              count(*) filter (where state = 'failed') as failed
         from platform.rollout_targets
        where rollout_id = $1::uuid and wave is not null
        group by wave order by wave`,
      [input.rolloutId],
    ),
  ]);
  const counts = Object.fromEntries(TARGET_STATES.map((s) => [s, 0])) as Record<
    TargetState,
    number
  >;
  for (const s of states) {
    if ((TARGET_STATES as readonly string[]).includes(s.state)) {
      counts[s.state as TargetState] = Number(s.n);
    }
  }
  const raw = typeof row.cursor === 'string' ? JSON.parse(row.cursor) : row.cursor;
  const cursor = (raw ?? {}) as RolloutCursor;
  return {
    ...rolloutOf(row),
    counts,
    waves: waves.map((w) => {
      const kept = cursor.waves?.[String(w.wave)];
      return {
        wave: Number(w.wave),
        size: Number(w.size),
        applied: Number(w.applied),
        failed: Number(w.failed),
        doneAt: kept?.doneAt ?? null,
        gate: kept?.gate ? { ok: kept.gate.ok, reasons: kept.gate.reasons } : null,
      };
    }),
  };
});

type TargetRow = {
  tenant_id: string;
  name: string | null;
  subdomain: string | null;
  wave: number | null;
  state: TargetState;
  from_version: number | null;
  summary: StoredTargetSummary | string | null;
  issues: unknown[] | string | null;
  error_code: string | null;
  error_message: string | null;
  applied_at: string | null;
};

const jsonOf = <T>(value: T | string | null): T | null =>
  typeof value === 'string' ? (JSON.parse(value) as T) : value;

/**
 * The counts and the notices a target's `summary` holds. A `failed` target was not upgraded, so
 * those it was planned with say nothing of it.
 */
function summaryParts(r: TargetRow) {
  const { notices = [], ...counts } = jsonOf(r.summary) ?? {};
  return {
    summary: Object.keys(counts).length > 0 ? (counts as RolloutTargetSummary) : null,
    ...withNotices(r.state === 'failed' ? [] : notices),
  };
}

export const rolloutsTargets = impl.rollouts.targets.handler(async ({ input, errors }) => {
  const cursor = input.cursor === undefined ? null : targetCursor(input.cursor);
  refuse(errors, [
    ...(UUID.test(input.rolloutId) ? [] : [{ path: 'rolloutId', code: 'invalid_id' }]),
    ...(input.cursor !== undefined && cursor === null
      ? [{ path: 'cursor', code: 'invalid_cursor' }]
      : []),
  ]);
  const db = authDb('admin');
  const found = await db.query('select 1 from platform.rollouts where id = $1::uuid', [
    input.rolloutId,
  ]);
  if (found.length === 0) throw (errors as Raise).NOT_FOUND?.() as Error;
  const limit = input.limit ?? ROLLOUT_DEFAULT_LIMIT;
  const params: unknown[] = [
    input.rolloutId,
    input.state ?? null,
    input.wave ?? null,
    cursor?.t ?? null,
    limit + 1,
  ];
  // Platform tables only: the tenant's name and subdomain come from `platform.tenants`.
  const rows = await db.query<TargetRow>(
    `select r.tenant_id::text as tenant_id, t.name, t.subdomain, r.wave, r.state, r.from_version,
            r.summary, r.issues, r.error_code, r.error_message,
            to_char(r.applied_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as applied_at
       from platform.rollout_targets r
       left join platform.tenants t on t.id = r.tenant_id
      where r.rollout_id = $1::uuid
        and ($2::text is null or r.state = $2::text)
        and ($3::int is null or r.wave = $3::int)
        and ($4::uuid is null or r.tenant_id > $4::uuid)
      order by r.tenant_id
      limit $5::int`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((r) => ({
      tenantId: r.tenant_id,
      name: r.name,
      subdomain: r.subdomain,
      wave: r.wave === null ? null : Number(r.wave),
      state: r.state,
      fromVersion: r.from_version === null ? null : Number(r.from_version),
      ...summaryParts(r),
      issues: (jsonOf(r.issues) ?? []) as { path: string; code: string; message?: string }[],
      errorCode: r.error_code,
      errorMessage: r.error_message,
      appliedAt: r.applied_at,
    })),
    nextCursor: rows.length > limit && last ? encodeCursor({ t: last.tenant_id }) : null,
  };
});

// ---- writes (audited by the app with target `rollout:<id>`) ----

export const rolloutsCreate = impl.rollouts.create.handler(async ({ input, context, errors }) => {
  const rollout: Rollout = await guarded(errors, () => createRollout(input, actorOf(context)));
  await context.audit.record(undefined, { target: `rollout:${rollout.id}` });
  return rollout;
});

export const rolloutsStart = impl.rollouts.start.handler(async ({ input, context, errors }) => {
  checkId(errors, input.rolloutId);
  return guarded(errors, () => startRollout(input.rolloutId, actorOf(context)));
});

export const rolloutsPause = impl.rollouts.pause.handler(async ({ input, context, errors }) => {
  checkId(errors, input.rolloutId);
  return guarded(errors, () => pauseRollout(input.rolloutId, actorOf(context), input.reason));
});

export const rolloutsResume = impl.rollouts.resume.handler(async ({ input, context, errors }) => {
  checkId(errors, input.rolloutId);
  return guarded(errors, () => resumeRollout(input.rolloutId, actorOf(context)));
});

export const rolloutsCancel = impl.rollouts.cancel.handler(async ({ input, context, errors }) => {
  checkId(errors, input.rolloutId);
  return guarded(errors, () => cancelRollout(input.rolloutId, actorOf(context)));
});

export const rolloutsRollback = impl.rollouts.rollback.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.rolloutId);
    return guarded(errors, () =>
      rollbackRollout(input.rolloutId, actorOf(context), {
        ...(input.wave !== undefined ? { wave: input.wave } : {}),
        ...(input.tenantIds !== undefined ? { tenantIds: input.tenantIds } : {}),
        // Each tenant's own log names the staff member before its versions are read.
        open: (tenantId) => staffTenantDb(context, tenantId, 'upgrade', staffProcessRole()),
      }),
    );
  },
);
