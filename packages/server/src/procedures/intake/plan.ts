// `intake.plan.*` (docs/design/part-40-core.md sections 4.3 and 5.2; autobuild/SPEC.md Q40.107 to Q40.109).
// Whose the project is, and every read and write, is `../../intake/store.ts`; what a person may
// import into `../../intake/targets.ts`; whether a plan holds `../../intake/plan.ts`.
import { type Json, ValidationError } from '@erp/db';
import type { IntakePlan } from '@erp/intake';
import { type ProposeResult, proposeWithModel } from '../../intake/ai-map.ts';
import type { MapSamples } from '../../intake/ai-map-request.ts';
import {
  checkPlan,
  checksOf,
  keepSettled,
  needsOf,
  samplesOf,
  TURN_BYTES_MAX,
  type TurnDropped,
  targetsOfTables,
  turnInput,
  turnRowsOf,
  wasNobodyAsked,
} from '../../intake/plan.ts';
import { AI_SENDS_KEY, type AiSends, INTAKE_MODULE } from '../../intake/settings.ts';
import {
  IntakeConflictError,
  isProposed,
  ownPlan,
  type PlanState,
  refusePlanChange,
  savePlan,
  saveToAsk,
  settledWithTable,
  startPropose,
  tablesToAsk,
} from '../../intake/store.ts';
import { suggest } from '../../intake/suggest.ts';
import { targetsFor } from '../../intake/targets.ts';
import { type TenantContext, tenantContext } from '../../middleware/context.ts';
import { moduleSettingsFor } from '../../settings-module/resolver.ts';
import { impl } from '../base.ts';
import { answered, changing } from './projects.ts';

/** What a person settled, without who and when. `withType`: by the same save as the type of its table. */
function settledOut(settled: PlanState['settled']) {
  const isWithType = settledWithTable(settled);
  return settled.map((one) => ({
    table: one.table,
    column: one.column,
    withType: isWithType(one),
  }));
}

/** The plan of a project of the caller, held against its tables and the caller's rights of now. */
async function planOut(t: TenantContext, projectId: string) {
  const state = await ownPlan(t.db, t.user.id, projectId);
  const targets = targetsFor(t);
  const checked =
    state.plan === null
      ? { plan: null, issues: [] }
      : checkPlan({ plan: state.plan, objects: state.ready, targets });
  return {
    plan: state.plan,
    planVersion: state.project.planVersion,
    tables: targetsOfTables(checked.plan, state.ready),
    open: state.open,
    stillToAsk: state.toAsk,
    checks: state.checks,
    issues: checked.issues,
    targets,
    needs: needsOf(checked.plan),
    settled: settledOut(state.settled),
  };
}

// ---------- one turn of the model ----------

type Dropped = ProposeResult['dropped'];
type Turn = Pick<ProposeResult, 'source' | 'stillToAsk' | 'taken'> & { dropped: TurnDropped[] };
const NOTHING: Omit<Turn, 'dropped'> & { dropped: Dropped } = {
  source: 'rules',
  stillToAsk: [],
  taken: [],
  dropped: [],
};

/** Each table once as a whole, with why nothing came of it. */
const allDropped = (tables: Iterable<string>, code: 'not_asked' | 'not_finished'): Dropped =>
  [...new Set(tables)].map((table) => ({ table, column: null, code }));

const hasError = (issues: ReturnType<typeof checkPlan>['issues']): boolean =>
  issues.some(({ level }) => level === 'error');

/** What may leave in this call; null: the model is not asked. Decided here and nowhere else. */
async function samplesFor(t: TenantContext, useAi: boolean): Promise<MapSamples | null> {
  if (!useAi || !t.features.includes('intake.ai')) return null;
  return samplesOf(await moduleSettingsFor(t).value<AiSends>(INTAKE_MODULE, AI_SENDS_KEY));
}

/** Asks the model once; null when no time is left for it. No transaction is open meanwhile. */
async function ask(
  t: TenantContext,
  state: PlanState & { plan: IntakePlan },
  samples: MapSamples,
  started: number,
): Promise<ProposeResult | null> {
  const tables = await tablesToAsk(t.db, state.project.id, turnRowsOf, TURN_BYTES_MAX);
  const input = turnInput({
    tenantId: t.tenant.id,
    userId: t.user.id,
    state,
    tables,
    targets: targetsFor(t),
    config: t.config,
    samples,
    spentMs: performance.now() - started,
  });
  if ((input.timeLimitMs ?? 0) <= 0) return null;
  try {
    return await proposeWithModel({ ...input, ...(t.usage && { counters: t.usage }) });
  } catch {
    // It answers for every failure it knows. Of any other nothing is logged but that it was one: its
    // text may quote the file. All it could have asked counts as asked.
    console.warn(JSON.stringify({ msg: 'intake.plan.turn_failed', tenantId: t.tenant.id }));
    return {
      ...NOTHING,
      plan: state.plan,
      open: state.open,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      dropped: allDropped(
        tables.map(({ table }) => table.name),
        'not_finished',
      ),
    };
  }
}

/** Saves what a turn brought, but nothing a person settled, and answers what of it stands. */
async function keep(
  t: TenantContext,
  state: PlanState & { plan: IntakePlan },
  result: ProposeResult,
): Promise<Turn> {
  const { taken, dropped, stillToAsk, source } = result;
  const projectId = state.project.id;
  const expectedVersion = state.project.planVersion;
  const toAsk = stillToAsk as unknown as Json[];
  const onlyAsked = () =>
    saveToAsk(t.db, t.actor, t.user.id, { projectId, expectedVersion, asked: state.toAsk, toAsk });
  if (taken.length === 0 && result.plan === state.plan) {
    await onlyAsked();
    return { source, stillToAsk, taken, dropped };
  }
  // A file may have gone while the model was asked, and its tables with it.
  const now = await ownPlan(t.db, t.user.id, projectId);
  refusePlanChange(now, expectedVersion);
  const judged = checkPlan({ plan: result.plan, objects: now.ready, targets: targetsFor(t) });
  if (judged.plan === null || hasError(judged.issues)) {
    await onlyAsked();
    const lost = allDropped(
      taken.map(({ table }) => table),
      'not_finished',
    );
    return { source: 'rules', stillToAsk, taken: [], dropped: [...dropped, ...lost] };
  }
  const kept = keepSettled({
    before: state.plan,
    after: judged.plan,
    settled: now.settled,
    open: state.open,
    result,
    tables: now.ready,
    targets: targetsFor(t),
  });
  if (kept.taken.length === 0) {
    await onlyAsked();
    return { source: 'rules', stillToAsk, taken: [], dropped: kept.dropped };
  }
  await savePlan(t.db, t.actor, {
    projectId,
    expectedVersion,
    plan: kept.plan,
    open: kept.open,
    toAsk,
    turn: { asked: state.toAsk, checks: checksOf(kept.taken) },
  });
  return { source, stillToAsk, taken: kept.taken, dropped: kept.dropped };
}

/**
 * One turn of the model about what the rules left open. Plan and list come from the project. A list
 * that is empty means that all was asked, and nobody looks at more of it here than that.
 */
async function turnOf(
  t: TenantContext,
  {
    projectId,
    expectedVersion,
    useAi,
  }: Record<'projectId', string> & {
    expectedVersion: number;
    useAi: boolean;
  },
): Promise<Turn> {
  const started = performance.now();
  const state = await ownPlan(t.db, t.user.id, projectId);
  refusePlanChange(state, expectedVersion);
  if (state.ready.length === 0) throw new IntakeConflictError('nothing_staged');
  const { plan } = state;
  if (plan === null || !(await isProposed(t.db, state.project.id))) {
    throw new IntakeConflictError('no_plan');
  }
  if (state.toAsk.length === 0) return NOTHING;
  const samples = await samplesFor(t, useAi);
  if (samples === null) return NOTHING;
  const nobody = {
    ...NOTHING,
    dropped: allDropped(
      state.ready.map(({ key }) => key),
      'not_asked',
    ),
  };
  // A plan that is wrong already, as when a file was removed since, could not be saved with an answer
  // in it: it is not worth a turn before the person has put it right.
  if (hasError(checkPlan({ plan, objects: state.ready, targets: targetsFor(t) }).issues)) {
    return nobody;
  }
  const result = await ask(t, { ...state, plan }, samples, started);
  if (result === null) return nobody;
  // The list stays as it was, so that a later call asks.
  if (wasNobodyAsked(result)) return { ...NOTHING, source: result.source, dropped: result.dropped };
  return keep(t, { ...state, plan }, result);
}

export const plan = {
  get: impl.intake.plan.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => planOut(t, input.projectId));
  }),

  // The rules run in the job `../../jobs/intake-propose.ts`, never in a request: nothing can stop
  // them half-way. The model is asked in the request, one turn a call (`goOn`).
  propose: impl.intake.plan.propose.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      const { projectId, expectedVersion } = input;
      if (!input.goOn) {
        return { runId: await startPropose(t.db, t.actor, t.user.id, projectId, expectedVersion) };
      }
      const turn = await turnOf(t, input);
      return { ...(await planOut(t, projectId)), ...turn };
    });
  }),

  save: impl.intake.plan.save.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      const { projectId, expectedVersion, checked = [] } = input;
      const state = await ownPlan(t.db, t.user.id, projectId);
      refusePlanChange(state, expectedVersion);
      const { plan, issues } = checkPlan({
        plan: input.plan,
        objects: state.ready,
        targets: targetsFor(t),
      });
      const wrong = issues.filter(({ level }) => level === 'error');
      if (wrong.length > 0) {
        throw new ValidationError(wrong.map(({ path, code }) => ({ path, code })));
      }
      await savePlan(t.db, t.actor, {
        projectId,
        expectedVersion,
        plan: plan as IntakePlan,
        checked,
        ...(input.open && { leavesOpen: input.open }),
      });
      return planOut(t, projectId);
    });
  }),

  // It only reads: a preview may ask it too, with the rights that are previewed.
  suggest: impl.intake.plan.suggest.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () =>
      suggest({ db: t.db, userId: t.user.id, targets: targetsFor(t), config: t.config }, input),
    );
  }),
};
