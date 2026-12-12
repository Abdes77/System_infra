// The runner of `notify` (docs/design/part-08.md 2.38, 4.5 "Step runners"): the people of `to`
// are resolved (named `users`; the holders of `roles` that are in the published configuration;
// the values of `userFields`, each a user id or a list of them, evaluated as the principal) and
// kept only when they are members of the tenant now (asked of the sign-in library, never a
// cache), each once; more than 200 fails `too_many_recipients`. In the step's commit (`inCommit`)
// part 7's `notify` creates one notification of kind `workflow.notify` per person, with the step
// run id as `dedupeKey`, so a repeated job creates none twice. The title and body are the
// author's text (`{record}`, `{actor}`, `{count}` only), drawn later for each recipient with
// their own rights: nothing is rendered here.
import { rolesOf } from '@erp/config';
import { type Step, scopeAt } from '@erp/workflow';
import { listTenantMembers } from '../../auth/members.ts';
import { MAX_RECIPIENTS, type NotifyInput, notify } from '../../notifications/notify.ts';
import { evaluatorOf } from '../plans.ts';
import type { StepContext } from './index.ts';
import { defineStepRunner } from './registry.ts';

type NotifyStep = Extract<Step, { type: 'notify' }>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The user ids a value of a user formula gives: an id, a list of ids, or none. */
function idsOf(value: unknown): string[] {
  if (typeof value === 'string') return value === '' ? [] : [value];
  if (Array.isArray(value)) return value.flatMap(idsOf);
  return [];
}

/** The holders of `roleIds` that the published configuration still has. */
async function holdersOf(ctx: StepContext, roleIds: readonly string[]): Promise<string[]> {
  if (roleIds.length === 0) return [];
  const { effective } = await evaluatorOf(ctx).published();
  const live = rolesOf(effective, roleIds).map((r) => r.id);
  if (live.length === 0) return [];
  const rows = await ctx.job.db.read((tx) =>
    tx.query<{ user_id: string }>(
      `select distinct user_id::text as user_id from tenant.user_roles
        where tenant_id = $1::uuid and role_id = any($2::uuid[]) order by user_id`,
      [tx.tenantId, live],
    ),
  );
  return rows.map((r) => r.user_id);
}

/**
 * The people `step.to` names who are members of the tenant now, each once, in the order users,
 * role holders, user formulas.
 */
export async function recipientsOf(ctx: StepContext, to: NotifyStep['to']): Promise<string[]> {
  const named: string[] = [...(to.users ?? [])];
  named.push(...(await holdersOf(ctx, to.roles ?? [])));
  for (const f of to.userFields ?? []) {
    named.push(...idsOf(await ctx.evaluate(f.formula, 'value', 'user')));
  }
  if (named.length === 0) return [];
  const members = new Set(
    (await listTenantMembers(ctx.job.tenantId)).map((m) => m.userId.toLowerCase()),
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of named) {
    const key = id.toLowerCase();
    if (seen.has(key) || !members.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/** The record the notification is about: the trigger record, a saved record, or none. */
function recordOf(ctx: StepContext, step: NotifyStep): { typeId: string; recordId: string } | null {
  if (step.record === undefined) return null;
  if (step.record === 'trigger') {
    const { typeId, recordId } = ctx.run;
    return typeId !== null && recordId !== null ? { typeId, recordId } : null;
  }
  const name = step.record.var;
  const entry = scopeAt(ctx.body, step.id).find(
    (e) => e.kind === 'record' && e.name === name && 'from' in e,
  );
  const saved = ctx.run.vars[name];
  const id = isObject(saved) ? saved.id : undefined;
  return entry?.kind === 'record' && typeof id === 'string'
    ? { typeId: entry.typeId, recordId: id }
    : null;
}

defineStepRunner('notify', async (ctx) => {
  const step = ctx.step as NotifyStep;
  const userIds = await recipientsOf(ctx, step.to);
  if (userIds.length > MAX_RECIPIENTS) {
    return { kind: 'fail', code: 'too_many_recipients', detail: String(userIds.length) };
  }
  const record = recordOf(ctx, step);
  const input: NotifyInput = {
    kind: 'workflow.notify',
    userIds,
    actorUserId: ctx.principal.userId,
    ...(record ?? {}),
    text: { title: step.title, ...(step.body === undefined ? {} : { body: step.body }) },
    dedupeKey: ctx.stepRun.id,
  };
  return {
    kind: 'done',
    output: { recipients: userIds.length },
    async inCommit(tx) {
      const { created } = await notify(tx, input, { features: ctx.features });
      return { notified: created };
    },
  };
});
