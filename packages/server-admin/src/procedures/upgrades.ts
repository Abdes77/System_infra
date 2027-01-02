// `upgrades.*` (docs/contracts/configuration.md §10, R17): staff move tenants to a newer version of
// a template. None opens a tenant (track T12H, docs/design/part-12.md 2.30). `plan` shows the change list of each
// tenant and writes nothing (a patch override the template changed is `merged`, with its units): a staff task for
// each. `apply` makes a one-off rollout of the tenants it names, with staff's optional `choices` per tenant, and
// waits for it (`../fleet/rollouts/one-off.ts`): each is upgraded by `applyUpgrade`, and a failing tenant stops
// nobody. `rollback` undoes the newest upgrade of one tenant with the ordinary `rollback` of the tenant store
// (§7.15), checked under the store's lock by `workflowUpgradeIssues` (T08ES18b, F-21: the restored workflows run
// as no more than they did in the upgraded version): a staff task with the rule `rollbackUpgrade` of
// `config/upgrade.ts`, shared with the rollback of a rollout. Each answers `notices` when the write
// makes a role's own condition pick records by a value hidden from the role, for each workflow, API
// key and outgoing webhook that acts as it (TUI04S01e, TUI04S01f, `roleConditionNotices`): nothing is
// refused for it. All need `upgrades.run`; `apply` and `rollback` are audited (target `tenants:<ids>`/`tenant:<id>`).
//
// Not done in 8 seconds, each answers `CONFLICT` `task_pending`, whose `fields` name the task or, for `apply`, the
// rollout: the same call with the header `x-staff-task` goes on waiting for it and makes nothing.
import { type ConfigIssue, ID_PATTERN, type Pin, type UpgradeChoices } from '@erp/config';
import { authDb, TenantNotFoundError } from '@erp/db';
import { hostingRefusal } from '@erp/server';
import {
  BEING_MOVED,
  KNOWN_CODES,
  layerOf,
  tenantsPinning,
  UNFORESEEN,
  UPGRADE_TENANTS_MAX,
  type UpgradeFailure,
} from '../config/index.ts';
import {
  createOneOff,
  FORBIDDEN,
  isOneOffOf,
  oneOffEnded,
  oneOffOutcomes,
  TENANT_GONE,
} from '../fleet/rollouts/index.ts';
import { conflict } from '../staff-tasks/access-log.ts';
import { contractError } from '../staff-tasks/errors.ts';
import { knownTenant } from '../staff-tasks/kinds/tenant.ts';
import {
  needBackground,
  runStaffTask,
  runStaffTasksOf,
  seenWithin,
} from '../staff-tasks/request.ts';
import { startPass } from '../staff-tasks/start.ts';
import { inputHash } from '../staff-tasks/store.ts';
import { type AdminContext, impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
/** A failed tenant as the contract answers it. */
type Failure = UpgradeFailure & { issues?: ConfigIssue[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const invalid = (errors: unknown, path: string, code: string): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues: [{ path, code }] } });
};

const failure = (tenantId: string, code: string, message: string): Failure => ({
  tenantId,
  ok: false,
  code,
  message,
});
const noUuid = (tenantId: string): Failure =>
  failure(tenantId, 'ERROR', `tenant id ${tenantId} is no UUID`);
const unknown = (tenantId: string): Failure => {
  const { code, message } = new TenantNotFoundError(tenantId);
  return failure(tenantId, code, message);
};

/** The checks of the whole call: a list of one to 100 tenants and a published target. */
async function checkCall(
  errors: unknown,
  tenantIds: readonly string[],
  target: Pin,
): Promise<void> {
  if (tenantIds.length === 0 || tenantIds.length > UPGRADE_TENANTS_MAX) {
    invalid(errors, 'tenantIds', 'out_of_range');
  }
  if (!(await layerOf(target))) invalid(errors, 'target', 'unknown_template_version');
}

/** The tenants of a call, each once by its id, in the order and the letters they were first given in. */
function tenantsOf(tenantIds: readonly string[]): { given: string; id: string | null }[] {
  const seen = new Map<string, { given: string; id: string | null }>();
  for (const given of tenantIds) {
    const id = UUID.test(given) ? given.toLowerCase() : null;
    const key = id ?? given;
    if (!seen.has(key)) seen.set(key, { given, id });
  }
  return [...seen.values()];
}

/** The entry of a tenant whose task ended without an answer. */
function planFailure(tenantId: string, error: unknown): Failure {
  const { code, message, data } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    data?: { reason?: unknown };
  };
  if (data?.reason === TENANT_GONE) return unknown(tenantId);
  if (data?.reason === 'task_expired' || data?.reason === 'task_interrupted') {
    return failure(tenantId, 'ERROR', 'The change list was not made in time; ask for it again.');
  }
  if (code === 'FORBIDDEN') return failure(tenantId, FORBIDDEN.code, FORBIDDEN.message);
  if (hostingRefusal(error)) return failure(tenantId, 'ERROR', BEING_MOVED);
  const known = typeof code === 'string' && KNOWN_CODES.has(code);
  return failure(tenantId, known ? code : 'ERROR', known ? String(message) : UNFORESEEN);
}

export const upgradesPlan = impl.upgrades.plan.handler(async ({ input, context, errors }) => {
  const { target } = input;
  if (context.staffTask === undefined) await checkCall(errors, input.tenantIds, target);
  const tenants = tenantsOf(input.tenantIds);
  const ids = tenants.flatMap(({ id }) => (id === null ? [] : [id]));
  // `asked` is the whole call, so a repeat names every tenant of it or none of its tasks.
  const asked = { tenantIds: ids, target };
  const ends = await runStaffTasksOf<object>(
    context,
    'upgrades.plan',
    ids.map((tenantId) => ({ tenantId, input: { tenantIds: [tenantId], target }, asked })),
    { each: true },
  );
  const byId = new Map(ids.map((id, i) => [id, ends[i]]));
  const results = tenants.map(({ given, id }) => {
    const end = id === null ? undefined : byId.get(id);
    if (!end) return noUuid(given);
    return end.ok ? { ...end.output, tenantId: given } : planFailure(given, end.error);
  });
  return { results: results as never };
});

/** `choices` by tenant id in small letters; a key that is no tenant of the call refuses it (§10.7). */
function choicesOf(
  errors: unknown,
  tenantIds: readonly string[],
  choices: Record<string, UpgradeChoices> | undefined,
): Record<string, UpgradeChoices> | undefined {
  if (choices === undefined) return undefined;
  const called = new Set(tenantIds);
  const given = Object.entries(choices);
  if (given.some(([id]) => !called.has(id))) invalid(errors, 'choices', 'invalid_shape');
  return Object.fromEntries(given.map(([id, mine]) => [id.toLowerCase(), mine]));
}

/** Makes the one-off rollout of the tenants of the call that exist, and starts a pass; null when none does. */
async function startOneOff(
  context: AdminContext,
  tenants: ReturnType<typeof tenantsOf>,
  target: Pin,
  choices: Record<string, UpgradeChoices> | undefined,
  asked: string,
): Promise<string | null> {
  const rows = await authDb('admin').query<{ id: string; database: string }>(
    'select id::text as id, database_id as database from platform.tenants where id = any($1::uuid[])',
    [tenants.flatMap(({ id }) => (id === null ? [] : [id]))],
  );
  if (rows.length === 0) return null;
  await needBackground([...new Set(rows.map(({ database }) => database.toLowerCase()))]);
  const known = new Set(rows.map(({ id }) => id));
  const tenantIds = tenants.flatMap(({ id }) => (id !== null && known.has(id) ? [id] : []));
  const rolloutId = await createOneOff(
    { tenantIds, target, choices, asked },
    context.staff.staffId,
    // With the change itself: the call may be answered `task_pending` and never be repeated.
    (tx, id) => context.audit.record(tx, { detail: { rolloutId: id } }),
  );
  startPass();
  return rolloutId;
}

export const upgradesApply = impl.upgrades.apply.handler(async ({ input, context, errors }) => {
  const { target } = input;
  const { staffTask } = context;
  const tenants = tenantsOf(input.tenantIds);
  const asked = inputHash(JSON.stringify(input));
  let rolloutId: string | null;
  if (staffTask === undefined) {
    await checkCall(errors, input.tenantIds, target);
    const choices = choicesOf(errors, input.tenantIds, input.choices);
    rolloutId = await startOneOff(context, tenants, target, choices, asked);
  } else {
    rolloutId = staffTask.toLowerCase();
    if (!UUID.test(rolloutId) || !(await isOneOffOf(rolloutId, context.staff.staffId, asked))) {
      throw contractError('NOT_FOUND');
    }
    if (!(await oneOffEnded(rolloutId))) startPass();
  }
  if (rolloutId === null) {
    return { results: tenants.map(({ given, id }) => (id === null ? noUuid : unknown)(given)) };
  }
  const ofCall = rolloutId;
  const ended = await seenWithin(
    () => oneOffEnded(ofCall),
    (over) => over,
  );
  if (!ended) throw conflict('task_pending', [ofCall]);
  const outcomes = await oneOffOutcomes(ofCall);
  const results = tenants.map(({ given, id }) => {
    if (id === null) return noUuid(given);
    const outcome = outcomes.get(id);
    if (outcome === undefined) return unknown(given);
    // Cleared since the look above: 10 minutes are over.
    if (outcome === null) throw contractError('NOT_FOUND');
    return { tenantId: given, ok: !('code' in outcome), ...outcome };
  });
  // The call that made the rollout left this row with it; a repeat leaves one of its own.
  await context.audit.record(undefined, { detail: { rolloutId: ofCall } });
  return { rolloutId: ofCall, results: results as never };
});

export const upgradesRollback = impl.upgrades.rollback.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.tenantId)) invalid(errors, 'tenantId', 'invalid_id');
    const tenantId = input.tenantId.toLowerCase();
    // A repeated call gets the answer of its task, also once the tenant is gone.
    if (context.staffTask === undefined) await knownTenant({ tenantId });
    const answer = await runStaffTask<object>(context, 'upgrades.rollback', tenantId, { tenantId });
    return { ...answer, tenantId: input.tenantId } as never;
  },
);

/**
 * Active tenants that run an older version of the template than `version`, by name, as they last
 * reported it (`../config/reported.ts`): no tenant database is opened.
 */
export const upgradesCandidates = impl.upgrades.candidates.handler(async ({ input, errors }) => {
  if (!ID_PATTERN.test(input.templateId)) invalid(errors, 'templateId', 'invalid_id');
  const pinning = await tenantsPinning(authDb('admin'), input.templateId);
  return { tenants: pinning.filter((t) => t.version < input.version) };
});
