// One-off upgrades (track T12H, docs/design/part-12.md 2.30): `upgrades.apply` makes a rollout of the tenants it
// names (`platform.rollouts.one_off`), already running, with one wave and its targets `planned`, and waits for it.
// The rollout tick upgrades them, and so does every pass of the staff tasks (`runOneOffs`, `tick.ts`), whatever
// FLEET_TICKS says: somebody is waiting.
//
// What is the same as in a wave: the lease, the marks that only its holder writes, `applyUpgrade` for one tenant
// at a time and four at once. What is not:
//   - nothing pauses it, raises an alert or stops the other targets: a failure is that tenant's answer;
//   - before each target the tick looks whether who asked is still staff and may run upgrades (`forbidden`), and a
//     target nobody began within 10 minutes is `expired`; neither opens the tenant;
//   - the tenant's own log gets `staff_access.upgrade` before anything of it is read, once for the rollout, also
//     when a process died in between. `applying` is written after that row, so a target found `applying` has it;
//   - a target that was begun and left (a process died, its database went away) is looked at by the next pass: the
//     tenant's log says whether this rollout upgraded it. When nobody could look for 30 minutes, nothing was
//     written within 10, or nobody may begin it again, it is `interrupted`; when the tenant is gone, it ends at
//     once. So every one-off ends;
//   - what is done in one tenant has a time limit, and a database that gave no answer is left alone for the rest of
//     the pass, so that it holds up no other customer;
//   - with the end of a target its `outcome` is written: what `applyUpgrade` answered, for the waiting request. It
//     and `choices` may hold words of the tenant, and a pass clears them 10 minutes after the rollout ended.
//
// A wave and a one-off never upgrade the same tenant twice: `commitVersion` refuses the slower one `stale_base`,
// and it finds the upgrade written.
import type { Pin, UpgradeChoices } from '@erp/config';
import { listVersions } from '@erp/config/server';
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  authDb,
  getTenantDb,
  type SqlRunner,
  TenantReachOffError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { answersWithin, reportableError, throttledReport } from '@erp/jobs';
import { logDatabaseMismatch, reportError } from '@erp/server';
import { editorRights } from '../../auth/managers.ts';
import {
  applyUpgrade,
  BEING_MOVED,
  causeOf,
  failed,
  foreseen,
  type UpgradeFailure,
  withNotices,
} from '../../config/upgrade.ts';
import type { RoleConditionNotice } from '../../config/upgrade-check.ts';
import { accessOpened, refuseDeletion, writeAccessRow } from '../../staff-tasks/access-log.ts';
import { storedError } from '../../staff-tasks/errors.ts';
import { fleetErrorCode } from '../budget.ts';
import { mapLimit } from '../health.ts';
import { unreachedOf } from '../unreached.ts';
import { ROLLOUT_COLUMNS, ROLLOUT_CONCURRENCY } from './plan.ts';
import {
  type Aim,
  actorOf,
  currentOf,
  HELD,
  markApplied,
  markFailed,
  TARGET_COLUMNS,
  type Target,
  targetOf,
  type WaveContext,
  type WaveReport,
} from './waves.ts';

/** The procedure a one-off is made by: who asked must still hold its permission, and the tenant's log names it. */
const PROCEDURE = 'upgrades.apply';
/** How long a target may wait to be begun, and how long an answer is kept after the end. */
const TEN_MINUTES = `interval '10 minutes'`;
/** How long a target that was begun may wait for somebody who can look at its tenant. */
const LEFT_MINUTES = 30;
/** How long a look at one tenant may take, its log row among them, and how long its upgrade. */
const LOOK_MS = 5_000;
const UPGRADE_MS = 15_000;
/** How far the clocks of two databases may be apart. */
const CLOCKS_APART = `interval '1 hour'`;

const db = (): SqlRunner => authDb('admin');

/** What the target of a tenant ended with, as `rollout_targets.outcome` holds it. */
export type OneOffOutcome =
  | { version: number; from: Pin; to: Pin; items: unknown[]; notices?: RoleConditionNotice[] }
  | Omit<UpgradeFailure, 'tenantId' | 'ok'>;

/** Also of a change list: who asks may not run upgrades any more when it comes to the tenant. */
export const FORBIDDEN = {
  code: 'forbidden',
  message: 'Who asked for this may not run upgrades any more.',
};
const EXPIRED = { code: 'expired', message: 'Nobody began this upgrade within 10 minutes.' };
/** Begun, and never heard of again. */
const INTERRUPTED = {
  code: 'interrupted',
  message:
    'This upgrade was begun and not finished, and nobody can say whether it was written: look at the versions of the workspace before you ask again.',
};

// ---- the request's side: platform rows only ----

export interface OneOffAsk {
  /** Tenants the platform knows, each once, in small letters. */
  tenantIds: readonly string[];
  target: Pin;
  /** By tenant id, in small letters. */
  choices?: Record<string, UpgradeChoices> | undefined;
  /** The hash of what the request asked: a repeated call is known by it. */
  asked: string;
}

/** Makes the rollout, running, with its targets; `beside` writes in the same transaction. Answers its id. */
export async function createOneOff(
  { tenantIds, target, choices, asked }: OneOffAsk,
  staffId: string,
  beside: (tx: SqlRunner, rolloutId: string) => Promise<void>,
): Promise<string> {
  const id = newId();
  await authDb('admin').transaction(async (tx) => {
    await tx.query(
      `insert into platform.rollouts
         (id, template_id, target_version, state, one_off, selector, choices, wave_sizes, observe_minutes,
          current_wave, cursor, created_by, planned_at, started_at)
       values ($1::uuid, $2::uuid, $3::int, 'running', true, $4::text::jsonb, $5::text::jsonb,
               array[$6::int], 0, 1, $7::text::jsonb, $8::uuid, now(), now())`,
      [
        id,
        target.templateId,
        target.version,
        JSON.stringify({ tenantIds }),
        choices === undefined ? null : JSON.stringify(choices),
        tenantIds.length,
        JSON.stringify({ actor: staffId, asked }),
        staffId,
      ],
    );
    await tx.query(
      `insert into platform.rollout_targets (rollout_id, tenant_id, wave, state, planned_at)
       select $1::uuid, t.id, 1, 'planned', now() from unnest($2::uuid[]) as t(id)`,
      [id, [...tenantIds]],
    );
    await beside(tx, id);
  });
  return id;
}

/**
 * Whether the one-off `rolloutId` is what the staff member `staffId` asked with `asked`, and its answers are
 * kept: until 10 minutes after its end.
 */
export async function isOneOffOf(
  rolloutId: string,
  staffId: string,
  asked: string,
): Promise<boolean> {
  const rows = await db().query(
    `select 1 as one from platform.rollouts
      where id = $1::uuid and one_off and created_by = $2::uuid and cursor ->> 'asked' = $3
        and (finished_at is null or finished_at >= now() - ${TEN_MINUTES})`,
    [rolloutId, staffId, asked],
  );
  return rows.length > 0;
}

/** Whether the rollout has ended. */
export async function oneOffEnded(rolloutId: string): Promise<boolean> {
  const rows = await db().query(
    `select 1 as one from platform.rollouts where id = $1::uuid and state <> 'running'`,
    [rolloutId],
  );
  return rows.length > 0;
}

/** What each target ended with, by tenant id; null for one whose answer is gone. */
export async function oneOffOutcomes(
  rolloutId: string,
): Promise<Map<string, OneOffOutcome | null>> {
  const rows = await db().query<{ id: string; outcome: OneOffOutcome | null }>(
    `select tenant_id::text as id, outcome from platform.rollout_targets where rollout_id = $1::uuid`,
    [rolloutId],
  );
  return new Map(rows.map(({ id, outcome }) => [id, outcome]));
}

/** Clears what one-offs that ended 10 minutes ago answered and were told. */
export async function clearOneOffs(): Promise<void> {
  await db().query(
    `with old as (
       update platform.rollouts set choices = null, cursor = cursor - 'asked'
        where one_off and finished_at < now() - ${TEN_MINUTES}
          and (choices is not null or cursor ->> 'asked' is not null)
       returning id
     )
     update platform.rollout_targets t set outcome = null
       from old where t.rollout_id = old.id and t.outcome is not null`,
  );
}

// ---- the tick's side ----

/** The open targets, with the database of each. Those whose tenant is gone have ended by then. */
const OPEN_SQL = `
select ${TARGET_COLUMNS}, t.state, lower(own.database_id) as database
  from platform.rollout_targets t join platform.tenants own on own.id = t.tenant_id
 where t.rollout_id = $1::uuid and t.state in ('planned', 'applying')
 order by t.tenant_id`;

/** Ends the targets in state `$5` that are older than `$6` minutes, of the tenants `$7` or (null) of all. */
const END_OLD_SQL = `
update platform.rollout_targets t
   set state = 'failed', error_code = $3::text, outcome = $4::text::jsonb
 where t.rollout_id = $1::uuid and t.state = $5::text
   and t.planned_at < now() - make_interval(mins => $6::int)
   and ($7::uuid[] is null or t.tenant_id = any($7::uuid[])) and ${HELD}
returning 1`;

/** Ends the open targets whose tenant is gone, in the words of `TenantNotFoundError`. */
const END_GONE_SQL = `
update platform.rollout_targets t
   set state = 'failed', error_code = 'TENANT_NOT_FOUND',
       error_message = 'tenant ' || t.tenant_id || ' not found',
       outcome = jsonb_build_object('code', 'TENANT_NOT_FOUND',
                                    'message', 'tenant ' || t.tenant_id || ' not found')
 where t.rollout_id = $1::uuid and t.state in ('planned', 'applying') and ${HELD}
   and not exists (select 1 from platform.tenants own where own.id = t.tenant_id)
returning 1`;

/** Also for one that was begun before: it answers whether this pass still holds the rollout. */
const BEGIN_SQL = `
update platform.rollout_targets t set state = 'applying'
 where t.rollout_id = $1::uuid and t.tenant_id = $3::uuid and t.state in ('planned', 'applying')
   and ${HELD}
returning 1`;

/** The end, once no target is open, the wave's and the lease's with it. */
const END_SQL = `
update platform.rollouts r
   set state = 'done', finished_at = now(), wave_done_at = now(), lease_until = null,
       cursor = (r.cursor - 'holder') || jsonb_build_object('waves', jsonb_build_object('1', jsonb_build_object(
         'doneAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))))
 where r.id = $1::uuid and r.one_off and r.state = 'running' and r.cursor ->> 'holder' = $2::text
   and not exists (select 1 from platform.rollout_targets t
                    where t.rollout_id = r.id and t.state in ('planned', 'applying'))
returning 1`;

const isTimeout = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === 'TIMEOUT';

/** One report of a failure nobody foresaw, without its words. */
function tell(rolloutId: string, error: unknown): void {
  const what = 'one-off upgrade failed';
  logDatabaseMismatch(error);
  console.error(`${what}: ${fleetErrorCode(error)}`);
  throttledReport(
    (e, info) => Promise.resolve(reportError(e, info)).then(() => undefined),
    `rollouts:one-off:${rolloutId}`,
    reportableError(error, what),
    { requestId: `rollout:${rolloutId}` },
  );
}

/** What one run of the unit works with. */
interface Run {
  aim: Aim;
  staffId: string | null;
  actor: Actor;
  choices: Record<string, UpgradeChoices>;
  ctx: WaveContext;
  report: WaveReport;
}

/** Ends the target with a failure, in the words `instead` where given; what nobody foresaw is reported. */
async function fail(
  { aim, ctx, report }: Run,
  tenantId: string,
  failure: UpgradeFailure,
  from: 'planned' | 'applying',
  instead?: { code: string; message: string },
): Promise<void> {
  const outcome = foreseen(failure);
  if (outcome.code === 'ERROR') {
    const cause = causeOf(failure);
    if (storedError(cause).stored.type === 'hosting') outcome.message = BEING_MOVED;
    else tell(aim.rolloutId, cause);
  }
  const end = instead ?? outcome;
  if (await markFailed(aim, tenantId, ctx, { ...end, outcome: end }, [from])) report.failed++;
}

/** Ends what is too old in this state, of these tenants or of all; how many. */
async function endOld(
  { aim, ctx, report }: Run,
  what: { code: string; message: string },
  state: 'planned' | 'applying',
  minutes: number,
  tenantIds: string[] | null = null,
): Promise<number> {
  const words = [what.code, JSON.stringify(what)];
  const of = [aim.rolloutId, ctx.holder, ...words, state, minutes, tenantIds];
  const { length } = await db().query(END_OLD_SQL, of);
  report.failed += length;
  return length;
}

/**
 * The version this rollout wrote in the tenant, or null: the row of the change in the tenant's own log, which was
 * written in the same transaction, has the request id of the rollout. So no clock decides, and no older upgrade
 * to the same version is taken for it.
 */
async function ownUpgrade({ actor }: Run, { tenantId, plannedAt }: Target): Promise<number | null> {
  const own = getTenantDb(tenantId);
  const [row] = await own.read((tx) =>
    tx.query<{ version: number | null }>(
      `select (a.detail ->> 'version')::int as version from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'config.upgrade' and a.request_id = $2
          and ($3::timestamptz is null or a.at >= $3::timestamptz - ${CLOCKS_APART})
        limit 1`,
      [tx.tenantId, actor.requestId, plannedAt],
    ),
  );
  return row?.version ?? null;
}

/** The configuration versions of a tenant, the newest first. */
const versionsOf = (tenantId: string) => listVersions(getTenantDb(tenantId));

/**
 * Ends a target whose tenant was upgraded since it was asked for; whether it was. By this rollout, in a process
 * that died, or by another writer, a wave of a rollout: a version made after `seen`, the newest one this pass had
 * read before it began, whatever the clocks say and whenever its transaction began; else one that is younger than
 * the request. A tenant that was there before the request is none.
 */
async function endWritten(run: Run, target: Target, seen?: number): Promise<boolean> {
  const { aim, ctx, report } = run;
  const { tenantId, plannedAt } = target;
  const pinOf = (pins: readonly Pin[]) => pins.find((p) => p.templateId === aim.templateId);
  const since = plannedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(plannedAt);
  const look = async () => {
    const own = await ownUpgrade(run, target);
    const versions = await versionsOf(tenantId);
    const others = versions.find(
      (v) =>
        v.source === 'upgrade' &&
        pinOf(v.pins)?.version === aim.targetVersion &&
        ((seen !== undefined && v.version > seen) || Date.parse(v.createdAt) >= since),
    );
    return { version: own ?? others?.version ?? null, versions };
  };
  const { version, versions } = await answersWithin(LOOK_MS, look());
  if (version === null) return false;
  const to: Pin = { templateId: aim.templateId, version: aim.targetVersion };
  const from = pinOf(versions.find((v) => v.version < version)?.pins ?? []) ?? to;
  const outcome: OneOffOutcome = { version, from, to, items: [] };
  if (await markApplied(aim, tenantId, version, ctx, undefined, outcome)) report.applied++;
  return true;
}

/** The row in the tenant's own log; no deletion of it runs then, and nothing of it was read. */
async function enter({ aim, staffId }: Run, { tenantId, plannedAt }: Target): Promise<void> {
  const entry = {
    tenantId,
    access: 'upgrade',
    role: 'reach',
    procedure: PROCEDURE,
    staffId: String(staffId),
    requestId: `rollout:${aim.rolloutId}`,
  } as const;
  await refuseDeletion(tenantId);
  const db = getTenantDb(tenantId);
  await writeAccessRow(db, entry, plannedAt === null ? {} : { onceSince: plannedAt });
  // A deletion claimed since the look above may have kept the log's tail before the row was there.
  await refuseDeletion(tenantId);
  accessOpened(entry);
}

/** One open target. It throws what says nothing of the tenant: the target stays for the next pass. */
async function upgradeTarget(run: Run, target: Target & { applying: boolean }): Promise<void> {
  const { aim, staffId, actor, choices, ctx, report } = run;
  const { tenantId, applying } = target;
  const state = applying ? 'applying' : 'planned';
  // Whoever began it is gone: nobody else holds the rollout.
  if (applying && (await endWritten(run, target))) return;
  if ((await endOld(run, applying ? INTERRUPTED : EXPIRED, state, 10, [tenantId])) > 0) return;
  // Read anew each time, never from the cache of the gate.
  const rights = staffId === null ? null : await editorRights(db(), staffId);
  if (!rights?.includes('upgrades.run')) {
    // One that was begun is not "unopened", and what was begun may still be written.
    const why = applying ? INTERRUPTED : FORBIDDEN;
    if (await markFailed(aim, tenantId, ctx, { code: why.code, outcome: why }, [state])) {
      report.failed++;
    }
    return;
  }
  try {
    await answersWithin(LOOK_MS, enter(run, target));
  } catch (error) {
    if (error instanceof TenantReachOffError || isTimeout(error)) throw error;
    const failure = failed(tenantId, error);
    // The same of one that was begun; the code of a deletion stays.
    const interrupted = applying && failure.code !== 'CONFLICT';
    return fail(run, tenantId, failure, state, interrupted ? INTERRUPTED : undefined);
  }
  // Another pass holds the rollout by now: the target is its.
  if ((await db().query(BEGIN_SQL, [aim.rolloutId, ctx.holder, tenantId])).length === 0) return;
  const [newest] = await answersWithin(LOOK_MS, versionsOf(tenantId));
  const to = { templateId: aim.templateId, version: aim.targetVersion };
  const mine = Object.hasOwn(choices, tenantId) ? choices[tenantId] : undefined;
  // One that takes longer may still be written: then the next pass finds it, by its row in the log.
  const [outcome] = await answersWithin(
    UPGRADE_MS,
    (ctx.deps.apply ?? applyUpgrade)(
      [tenantId],
      to,
      actor,
      mine === undefined ? undefined : { [tenantId]: mine },
    ),
  );
  if (!outcome) throw new Error('rollout: the upgrade gave no outcome');
  if (outcome.ok) {
    const { version, plan, notices = [] } = outcome;
    const answer = { version, from: plan.from, to: plan.to, items: plan.items };
    const kept: OneOffOutcome = { ...answer, ...withNotices(notices) };
    if (await markApplied(aim, tenantId, version, ctx, notices, kept)) report.applied++;
    return;
  }
  if (await endWritten(run, target, newest?.version ?? 0)) return;
  await fail(run, tenantId, outcome, 'applying');
}

/**
 * The unit of a one-off rollout, under its lease: every open target of a database this process reaches, while at
 * least `ctx.minLeftMs` is left, and the end once none is open. Answers whether it ended. First, before any tenant
 * is opened, what nobody will begin any more ends; what was begun and left ends once it is old and nobody can look,
 * also where no process reaches the database: its request is answered, and the other tenants can be rolled back.
 */
export async function applyOneOff(
  rolloutId: string,
  ctx: WaveContext,
  report: WaveReport,
): Promise<boolean> {
  const [row] = await db().query<Record<string, unknown>>(
    `select ${ROLLOUT_COLUMNS}, cursor, choices from platform.rollouts where id = $1::uuid`,
    [rolloutId],
  );
  if (!row) return false;
  const current = currentOf(row);
  if (current.cursor.holder !== ctx.holder) return false;
  const { templateId, targetVersion } = current.rollout;
  const staffId = actorOf(current);
  const run: Run = {
    aim: { rolloutId, templateId, targetVersion },
    staffId,
    actor: { userId: null, staffId, requestId: `rollout:${rolloutId}` },
    choices: (row.choices ?? {}) as Run['choices'],
    ctx,
    report,
  };
  const held = [rolloutId, ctx.holder];
  report.failed += (await db().query(END_GONE_SQL, held)).length;
  await endOld(run, EXPIRED, 'planned', 10);
  const open = await db().query<Record<string, unknown>>(OPEN_SQL, [rolloutId]);
  // A database that gave no answer in this pass is asked nothing more in it, by any one-off.
  const silent = ctx.silent ?? new Set<string>();
  const databases = open.map(({ database }) => String(database)).filter((id) => !silent.has(id));
  const off = new Set(await unreachedOf(databases, ctx.deps.reachOf));
  for (const databaseId of off) ctx.leftOut?.(databaseId);
  /** The tenants this pass could not look at, or not to the end. */
  const unseen: string[] = [];
  const errors = await mapLimit(open, ROLLOUT_CONCURRENCY, async (of) => {
    if (ctx.left() < ctx.minLeftMs) {
      report.stoppedForBudget = true;
      return null;
    }
    const database = String(of.database);
    const target = targetOf(of);
    if (off.has(database) || silent.has(database)) {
      unseen.push(target.tenantId);
      return null;
    }
    try {
      await upgradeTarget(run, { ...target, applying: of.state === 'applying' });
      return null;
    } catch (error) {
      if (isTimeout(error)) silent.add(database);
      unseen.push(target.tenantId);
      // Not reached any more since it was asked: another host goes on.
      if (!(error instanceof TenantReachOffError)) return { error };
      ctx.leftOut?.(error.databaseId);
      return null;
    }
  });
  if (unseen.length > 0) await endOld(run, INTERRUPTED, 'applying', LEFT_MINUTES, unseen);
  const ended = await db().query(END_SQL, held);
  const first = errors.find((e) => e !== null);
  if (first) throw first.error;
  return ended.length > 0;
}
