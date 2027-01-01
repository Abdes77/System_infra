// Whether the action of a stored proposal was carried out, by what it left behind
// (docs/design/part-13.md §4.5; tracks T13B and TAS1). Asked after a crash, a lost answer or a
// refused repeat, always with the person's own user id: what a colleague did is never theirs.
//
// - A create or an update: the version of the record with the proposal's command id. It outlives the
//   14 days of the command log.
// - The start of a workflow: the run the command id started for this person.
// - Any other action (TAS1S06b): only one whose rule says `repeat: 'command'` leaves something, and
//   `EVIDENCE` names where. That every such rule has its place there is checked by
//   `test/assistant/action-confirm.test.ts`. Of `safe` and `once` nothing can be found.
import { COMMAND_LOG_DAYS, type SqlRunner, type TenantReadTx } from '@erp/db';
import { versionOfCommand } from '@erp/records';
import { ruleOf } from '../assistant/rules/index.ts';
import { triggerKeyOf } from '../workflows/runs.ts';
import type { ProposalResult } from './actions.ts';
import type { ProposalRow } from './proposals.ts';

export type TenantRunner = SqlRunner & Pick<TenantReadTx, 'tenantId'>;

/** What an action other than the three kinds of their own gave: that it was done, and no more. */
export const DONE: ProposalResult = Object.freeze({ done: true });

// ---------- what a begun action allows ----------

/** How long a press waits for the call that began the action before it runs it once more. */
export const PRESS_WAIT_S = 40;
/** After this time nobody can say any more what became of an action that may run only once. */
const ONCE_UNKNOWN_S = 120;
/** The command log forgets a command after `COMMAND_LOG_DAYS`; one day is kept free. */
const COMMAND_UNKNOWN_S = (COMMAND_LOG_DAYS - 1) * 24 * 60 * 60;

/** Whether an action may run again. One the rules no longer have, or never offer, may not. */
export function repeatOf({ procedure }: ProposalRow): 'command' | 'safe' | 'once' {
  const rule = procedure === null ? undefined : ruleOf(procedure);
  return rule && 'repeat' in rule ? rule.repeat : 'once';
}

/**
 * Whether a row that is stored as `running` is shown as `unknown` and is never run again: a `once`
 * action after two minutes, and a `command` whose id the command log may have forgotten.
 */
export function isUnknownNow(row: ProposalRow): boolean {
  if (row.kind !== 'action' || row.state !== 'running') return false;
  const repeat = repeatOf(row);
  if (repeat === 'safe') return false;
  return (row.begunFor ?? 0) > (repeat === 'once' ? ONCE_UNKNOWN_S : COMMAND_UNKNOWN_S);
}

// ---------- the evidence ----------

/** One action to look for; `bookingId` as the input names it, null when it is no id. */
interface Asked {
  id: string;
  commandId: string;
  userId: string;
  bookingId: string | null;
}
type Lookup = (runner: TenantRunner, asked: readonly Asked[]) => Promise<string[]>;

/** A lookup of one statement: `a` are the asked actions, `$1` the tenant. */
const lookup =
  (fromAndWhere: string): Lookup =>
  async (runner, asked) => {
    const rows = await runner.query<{ id: string }>(
      `select distinct a.id::text as id
         from jsonb_to_recordset($2::jsonb)
                as a(id uuid, "commandId" uuid, "userId" uuid, "bookingId" uuid)
         ${fromAndWhere}`,
      [runner.tenantId, JSON.stringify(asked)],
    );
    return rows.map(({ id }) => id);
  };

const LOGGED = `join tenant.command_log l
           on l.tenant_id = $1::uuid and l.command_id = a."commandId"
          and l.actor_user_id = a."userId"`;

/** The write claimed its command id in its own transaction. */
const inCommandLog = lookup(LOGGED);
/**
 * The hold of the booking keeps the command id, the booking's record claims it. A hold without its
 * record is a booking that was not saved; one that was given up is a booking that was refused, or
 * cancelled since: that is not told apart here, so it is not said to be done.
 */
const inHolds = lookup(`join tenant.schedule_holds h
           on h.tenant_id = $1::uuid and h.command_id = a."commandId"
          and h.created_by = a."userId" and h.state <> 'cancelled'
         ${LOGGED}`);
/**
 * The booking's record claimed the command id. A booking that was cancelled before the action began
 * is left as it is and claims nothing: it is found by its state.
 */
const asCancelled = lookup(`where exists (
            select 1 from tenant.command_log l
             where l.tenant_id = $1::uuid and l.command_id = a."commandId"
               and l.actor_user_id = a."userId")
          or exists (
            select 1 from tenant.schedule_holds h
              join tenant.ai_proposals p on p.tenant_id = h.tenant_id and p.id = a.id
             where h.tenant_id = $1::uuid and h.booking_id = a."bookingId"
               and h.state = 'cancelled' and h.updated_at <= p.decided_at)`);
/**
 * The message keeps the command id, its record claims it. A message without its record was not
 * queued: the sweeper removes it.
 */
const inMessages = lookup(`join tenant.inbox_messages m
           on m.tenant_id = $1::uuid and m.command_id = a."commandId" and m.direction = 'out'
         ${LOGGED}`);

/** Where each action with `repeat: 'command'` is found; the start of a workflow has a run. */
const EVIDENCE: Readonly<Record<string, Lookup>> = {
  'approvals.decide': inCommandLog,
  'comments.create': inCommandLog,
  'inbox.messages.send': inMessages,
  'invoicing.documents.credit': inCommandLog,
  'invoicing.documents.post': inCommandLog,
  'invoicing.payments.record': inCommandLog,
  'print.render': inCommandLog,
  'records.create': inCommandLog,
  'records.remove': inCommandLog,
  'records.update': inCommandLog,
  'reports.export': inCommandLog,
  'schedule.book': inHolds,
  'schedule.cancel': asCancelled,
  'screens.share': inCommandLog,
};
const START = 'workflows.start';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The id in member `name` of the input of an action; null when it holds none. */
export function idIn(input: unknown, name: string): string | null {
  const value = (input as Record<string, unknown> | null)?.[name];
  return typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null;
}

/** The ids of the actions among `rows` that were done. */
async function actionsDone(runner: TenantRunner, rows: readonly ProposalRow[]): Promise<string[]> {
  const byLookup = new Map<Lookup, Asked[]>();
  for (const { id, kind, procedure, input, commandId, userId } of rows) {
    if (kind !== 'action' || procedure === null || !Object.hasOwn(EVIDENCE, procedure)) continue;
    const find = EVIDENCE[procedure] as Lookup;
    const asked = { id, commandId, userId, bookingId: idIn(input, 'bookingId') };
    byLookup.set(find, [...(byLookup.get(find) ?? []), asked]);
  }
  const done: string[] = [];
  for (const [find, asked] of byLookup) done.push(...(await find(runner, asked)));
  return done;
}

/** The workflow a proposal starts; null when it starts none. */
function startedBy({ kind, workflowId, procedure, input }: ProposalRow): string | null {
  if (kind === 'workflow') return workflowId;
  return kind === 'action' && procedure === START ? idIn(input, 'workflowId') : null;
}

/** The runs that the command ids of `rows` started for their persons, by proposal id. */
async function runsStarted(
  runner: TenantRunner,
  rows: readonly ProposalRow[],
): Promise<Map<string, string>> {
  const starts = rows.flatMap((row) => {
    const workflowId = startedBy(row);
    if (workflowId === null) return [];
    const { id, commandId, userId } = row;
    return [{ id, workflowId, triggerKey: triggerKeyOf({ kind: 'button', commandId }), userId }];
  });
  if (starts.length === 0) return new Map();
  const runs = await runner.query<{ id: string; run_id: string }>(
    `select s.id::text as id, r.id::text as run_id
       from jsonb_to_recordset($2::jsonb)
              as s(id uuid, "workflowId" uuid, "triggerKey" text, "userId" uuid)
       join tenant.workflow_runs r
         on r.tenant_id = $1::uuid and r.workflow_id = s."workflowId"
        and r.trigger_key = s."triggerKey" and r.started_by = s."userId"`,
    [runner.tenantId, JSON.stringify(starts)],
  );
  return new Map(runs.map((r) => [r.id, r.run_id]));
}

/** What the actions of `rows` gave, by proposal id; one that was not carried out is not in it. */
export async function allCarriedOut(
  runner: TenantRunner,
  rows: readonly ProposalRow[],
): Promise<Map<string, ProposalResult>> {
  const writes = rows.flatMap(({ commandId, typeId, recordId, userId }) =>
    typeId === null || recordId === null ? [] : [{ commandId, typeId, recordId, userId }],
  );
  const versions = await versionOfCommand(runner, writes);
  const done = new Map<string, ProposalResult>();
  for (const { id, commandId, recordId } of rows) {
    const version = versions.get(commandId);
    if (version !== undefined && recordId !== null) done.set(id, { recordId, version });
  }
  const runs = await runsStarted(runner, rows);
  for (const { id, kind } of rows) {
    const runId = runs.get(id);
    if (runId !== undefined) done.set(id, kind === 'action' ? DONE : { runId });
  }
  for (const id of await actionsDone(runner, rows)) done.set(id, DONE);
  return done;
}

/**
 * The evidence that the proposal's action was carried out: the version of the record its command
 * wrote, the run it started, or `DONE` for the kind `action`; null when there is none.
 */
export async function evidenceOf(
  runner: TenantRunner,
  row: ProposalRow,
): Promise<ProposalResult | null> {
  return (await allCarriedOut(runner, [row])).get(row.id) ?? null;
}
