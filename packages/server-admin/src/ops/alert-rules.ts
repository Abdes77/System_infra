// The three alert rules about the reach of the staff side (track T12H, T12HS04b):
//
//   staff_rights_held       warning, database   60 s   `erp_admin` still holds its rights (state A)
//   staff_rights_held_late  critical, database  60 s   the same, although for 48 hours a host has
//                                                      worked as `erp_ops` and none said `erp_admin`
//   database_unreached      critical, database  60 s   no host has said lately that it reaches it
//
// The first two go by the state a database names itself, and only state B closes them. The third goes
// by the rows of `platform.staff_reach_use`, not by what this host reaches, so two hosts of which one
// has no address do not open and close it in turn. Each speaks only for the databases this process
// has looked at (`speaksFor`): whoever could not read a state opens and closes nothing by it. The first
// two have a claim per database, of a host that reaches it (T12HS04c), so that one which cannot tell
// never takes the minute from one that can.
//
// The evidence is what hosts say of themselves, and a host on an older build says nothing: no text
// claims that nobody uses `erp_admin`.
import { authDb } from '@erp/db';
import {
  type Alert,
  type AlertCondition,
  type AlertRule,
  type AlertRuleContext,
  defineAlertRule,
  fitsParamKind,
} from '../fleet/alerts.ts';
import {
  type DatabaseLook,
  databaseSleeps,
  EVIDENCE_MS,
  endedLooks,
  evidenceFresh,
  LOOK_COUNTS_MS,
  REACH_RULE_CODES,
} from './look.ts';

const [HELD, HELD_LATE, UNREACHED] = REACH_RULE_CODES;
/** `erp_ops` has worked, and `erp_admin` has not, for this long. */
export const HELD_LATE_MS = 48 * 60 * 60_000;

/** The reasons as codes: those of a look, `none`, and evidence that could not be written. */
export const REACH_REASONS = [
  'none',
  'missing',
  'unsafe',
  'incomplete',
  'no_credential',
  'other_database',
  'no_answer',
  'asleep',
  'not_noted',
] as const;
const ROLE_NAMES = { ops: 'erp_ops', admin: 'erp_admin', off: 'none' } as const;

const reasonOf = (look: DatabaseLook | undefined): string =>
  look?.why?.replaceAll(' ', '_') ?? 'none';

/** The looks of this process that still count at `now`, by database. */
function looksAt(now: Date): Map<string, DatabaseLook> {
  const counting = endedLooks().filter(
    (look) =>
      Math.abs(now.getTime() - look.at) < LOOK_COUNTS_MS &&
      fitsParamKind('databaseId', look.databaseId),
  );
  return new Map(counting.map((look) => [look.databaseId, look]));
}

/** The databases whose state this process read. */
const stateRead = ({ now }: AlertRuleContext): string[] =>
  [...looksAt(now).values()].filter((l) => l.state !== 'unknown').map((l) => l.databaseId);

/** The databases of `ctx` that said A, with their look. */
function inStateA(ctx: AlertRuleContext): DatabaseLook[] {
  const looks = [...looksAt(ctx.now).values()].filter((look) => look.state === 'A');
  return ctx.databaseIds ? looks.filter((l) => ctx.databaseIds?.includes(l.databaseId)) : looks;
}

interface Use {
  firstAt: Date;
  lastAt: Date;
}
type Uses = Partial<Record<'erp_ops' | 'erp_admin', Use>>;

/** The evidence of the hosts about `ids`, by database and role. */
async function usesOf(ids: readonly string[]): Promise<Map<string, Uses>> {
  const rows = await authDb('admin').query<{
    database_id: string;
    role: 'erp_ops' | 'erp_admin';
    first_at: Date | string;
    last_at: Date | string;
  }>(
    `select database_id, role, first_at, last_at from platform.staff_reach_use
      where database_id = any($1::text[]) and role in ('erp_ops', 'erp_admin')`,
    [[...ids]],
  );
  const uses = new Map<string, Uses>();
  for (const row of rows) {
    const use = { firstAt: new Date(row.first_at), lastAt: new Date(row.last_at) };
    uses.set(row.database_id, { ...uses.get(row.database_id), [row.role]: use });
  }
  return uses;
}

/**
 * Whether a database that this process found asleep still counts as such. It may have woken since, and
 * the host that reaches it may not have looked yet: so until the next look, and for as long after it
 * was last found asleep as evidence of one that is awake counts. Else a host without an address would
 * raise the alarm at every waking.
 */
const sleptLately = (look: DatabaseLook, now: Date): boolean =>
  look.asleep || (look.asleepAt !== undefined && now.getTime() - look.asleepAt < EVIDENCE_MS);

/** Whether the evidence still counts. */
async function counts(use: Use | undefined, look: DatabaseLook, now: Date): Promise<boolean> {
  if (evidenceFresh(use?.lastAt, false, now)) return true;
  if (!evidenceFresh(use?.lastAt, true, now)) return false;
  return sleptLately(look, now) || (await databaseSleeps(look.databaseId, now.getTime()));
}

export const STAFF_RIGHTS_HELD_RULE: AlertRule = defineAlertRule({
  code: HELD,
  severity: 'warning',
  subjectKind: 'database',
  everySeconds: 60,
  params: { databaseId: 'databaseId', role: Object.values(ROLE_NAMES), reason: REACH_REASONS },
  speaksFor: stateRead,
  databases: stateRead,
  async evaluate(ctx) {
    return inStateA(ctx).map((look) => ({
      key: `${HELD}:${look.databaseId}`,
      subjectId: look.databaseId,
      params: {
        databaseId: look.databaseId,
        role: ROLE_NAMES[look.role],
        reason: reasonOf(look),
      },
    }));
  },
});

export const STAFF_RIGHTS_HELD_LATE_RULE: AlertRule = defineAlertRule({
  code: HELD_LATE,
  severity: 'critical',
  subjectKind: 'database',
  everySeconds: 60,
  params: { databaseId: 'databaseId', since: 'time' },
  speaksFor: stateRead,
  databases: stateRead,
  async evaluate(ctx) {
    const looks = inStateA(ctx);
    if (looks.length === 0) return [];
    const ids = looks.map((look) => look.databaseId);
    const open = await authDb('admin').query<Pick<Alert, 'key' | 'params'>>(
      `select key, params from platform.alerts
        where rule = $1 and resolved_at is null and subject_id = any($2::text[])`,
      [HELD_LATE, ids],
    );
    const uses = await usesOf(ids);
    const before = ctx.now.getTime() - HELD_LATE_MS;
    const out: AlertCondition[] = [];
    for (const look of looks) {
      const { databaseId } = look;
      const key = `${HELD_LATE}:${databaseId}`;
      // Only state B closes it: neither a host that falls silent nor `erp_admin` seen again.
      const opened = open.find((alert) => alert.key === key);
      if (opened) {
        out.push({ key, subjectId: databaseId, params: opened.params });
        continue;
      }
      const { erp_ops: ops, erp_admin: admin } = uses.get(databaseId) ?? {};
      if (!ops || ops.firstAt.getTime() > before) continue;
      if (admin && admin.lastAt.getTime() > before) continue;
      if (!(await counts(ops, look, ctx.now))) continue;
      const params = { databaseId, since: ops.firstAt.toISOString() };
      out.push({ key, subjectId: databaseId, params });
    }
    return out;
  },
});

export const DATABASE_UNREACHED_RULE: AlertRule = defineAlertRule({
  code: UNREACHED,
  severity: 'critical',
  subjectKind: 'database',
  everySeconds: 60,
  params: { databaseId: 'databaseId', reason: REACH_REASONS },
  // One that sleeps, or did a moment ago, and has no row at all: nobody could look yet.
  async speaksFor({ now }) {
    const looks = [...looksAt(now).values()];
    const uses = await usesOf(looks.map((look) => look.databaseId));
    return looks
      .filter((l) => !sleptLately(l, now) || uses.has(l.databaseId))
      .map((l) => l.databaseId);
  },
  async evaluate(ctx) {
    const looks = looksAt(ctx.now);
    const ids = ctx.databaseIds ?? [...looks.keys()];
    const uses = await usesOf(ids);
    const out: AlertCondition[] = [];
    for (const databaseId of ids) {
      const look = looks.get(databaseId);
      if (!look) continue;
      const { erp_ops: ops, erp_admin: admin } = uses.get(databaseId) ?? {};
      if ((await counts(ops, look, ctx.now)) || (await counts(admin, look, ctx.now))) continue;
      // This host reaches it, but the platform has no row of it.
      const reason = look.role === 'off' || look.asleep ? reasonOf(look) : 'not_noted';
      out.push({
        key: `${UNREACHED}:${databaseId}`,
        subjectId: databaseId,
        params: { databaseId, reason },
      });
    }
    return out;
  },
});

/**
 * The rules. In the `rules` part they stand before those of the lifecycle, two of which open every
 * tenant database: one that hangs must not keep these from being heard.
 */
export const REACH_RULES: readonly AlertRule[] = Object.freeze([
  STAFF_RIGHTS_HELD_RULE,
  STAFF_RIGHTS_HELD_LATE_RULE,
  DATABASE_UNREACHED_RULE,
]);
