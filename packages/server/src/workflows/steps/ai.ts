// The runner of `ai` (design part 13, 2.33, 4.6; T13FS02b): one model answer turned into a value
// for the steps below, asked as the run's principal and counted like a chat question.
//   1. The instruction rendered as the principal (`renderTemplate`): the model sees only what the
//      principal may read. A placeholder that no longer plans for the principal (a field hidden
//      from them) throws `RunFailure('definition_stale')`: the step fails before any model call.
//   2. No model on the tenant's route (`routeOf` of its features; `aiStepHooks.ready`) →
//      `ai_unavailable_route`; the rendered text over `AI_STEP_LIMITS.inputChars` → `too_large`;
//      the tenant's AI allowance (`refuseAiCall`, the one question of every job that asks a model):
//      the tokens of the month used up → `ai_monthly_limit`, the requests of the day (the counter of
//      `ai.ask` and the inbox) → `ai_daily_limit`. None of them calls the model or writes usage, and
//      none is retried.
//   3. `askAiStep` (T13FS02a) once, cancelled with the job; on the last attempt also after
//      `LAST_ATTEMPT_MS`, so the call ends when the job stops waiting for the runner.
//   4. Each attempt that called the model writes its usage once (`ai_requests` 1, its tokens by
//      `countModelUsage` with task `workflow.step`), also when the call failed: a retried attempt
//      counts again against the daily allowance and writes its own `ai_requests`.
//   5. An answer → done with `vars[saveAs] = { answer }` and `output: { answer, model, tokens }`;
//      a failure of `askAiStep` → its code; `ModelUnavailableError('route')` →
//      `ai_unavailable_route`; any other error is thrown (the job retries; the last attempt ends
//      `retries_exhausted`).
// The step writes nothing itself: what it produces goes on through the steps that check rights.
import { AI_STEP_LIMITS, type Step } from '@erp/workflow';
import { ModelUnavailableError } from '../../adapters/model.ts';
import { refuseAiCall, writeAiUsage } from '../../ai/allowance.ts';
import { routeOf } from '../../ai/route.ts';
import { countFailedAsk, countModelUsage } from '../../ai/usage.ts';
import { UsageCounters } from '../../usage.ts';
import { type AiStepResult, aiStepHooks, askAiStep } from '../ai-step.ts';
import { renderTemplate } from '../render.ts';
import type { StepContext } from './index.ts';
import { defineStepRunner } from './registry.ts';

type AiStep = Extract<Step, { type: 'ai' }>;

const TASK = 'workflow.step' as const;

/**
 * How long the model call may take on the job's last attempt: the step job's
 * `LAST_ATTEMPT_RUNNER_MS` (jobs/workflows-step.ts), kept here because importing it would close an
 * import cycle (the job imports the runners); a test holds the two equal.
 */
export const LAST_ATTEMPT_MS = 15_000;

/** The characters of a text, counted as code points (as `askAiStep` counts its cap). */
const charCount = (text: string): number => [...text].length;

/** The signal of the call: the job's, and on the last attempt also its time limit. */
function signalOf(ctx: StepContext): AbortSignal {
  const { signal, lastAttempt } = ctx.job;
  return lastAttempt ? AbortSignal.any([signal, AbortSignal.timeout(LAST_ATTEMPT_MS)]) : signal;
}

defineStepRunner('ai', async (ctx) => {
  const step = ctx.step as AiStep;
  const instruction = await renderTemplate(ctx, step.instruction);
  const route = routeOf(ctx.features);
  if (!aiStepHooks.ready(route, TASK)) return { kind: 'fail', code: 'ai_unavailable_route' };
  if (charCount(instruction) > AI_STEP_LIMITS.inputChars) {
    return { kind: 'fail', code: 'too_large' };
  }

  const tenantId = ctx.job.tenantId;
  const at = aiStepHooks.now();
  const counters = new UsageCounters();
  const refused = await refuseAiCall({
    tenantId,
    limits: ctx.limits,
    billing: ctx.billing,
    at,
    counters,
  });
  if (refused) {
    const code = refused.period === 'month' ? 'ai_monthly_limit' : 'ai_daily_limit';
    return { kind: 'fail', code };
  }

  counters.add('ai_requests', 1);
  const signal = signalOf(ctx);
  let result: AiStepResult;
  try {
    result = await askAiStep({
      instruction,
      output: step.output,
      route,
      abortSignal: signal,
    });
    countModelUsage(counters, TASK, result);
  } catch (error) {
    countFailedAsk(counters, TASK, error, signal);
    if (error instanceof ModelUnavailableError && error.reason === 'route') {
      return { kind: 'fail', code: 'ai_unavailable_route' };
    }
    throw error;
  } finally {
    await writeAiUsage(aiStepHooks.writeUsage, tenantId, counters, at);
  }

  if (!result.ok) return { kind: 'fail', code: result.code };
  const { answer, model, tokens } = result;
  return {
    kind: 'done',
    vars: { [step.saveAs]: { answer } },
    output: { answer, model, tokens },
  };
});
