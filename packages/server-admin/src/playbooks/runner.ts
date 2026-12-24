// The playbook runner of the staff worker (TKNW2S05b, autobuild/SPEC.md Q37.23): a loop of its own,
// beside the fleet tick's and the rollout tick's, that turns a row `generating` into a draft or a
// failed one. A research call takes minutes, so it fits neither a T02A job (cut at 20 s, and only
// inside an active tenant) nor the budget of those ticks (docs/design/part-11.md 2.9). Each pass
// claims one row and makes one model call for it, under a lease longer than the call may take; a
// process that dies in the call leaves the lease to run out, and the generation starts again.
//
// It works for no tenant and touches no tenant table. A log line holds codes and counts only,
// and of a failed call the error's class and status.
import { stepsModelReady } from '@erp/server/adapters';
import { startFleetTicks, type TickLoop } from '../fleet/tick.ts';
import {
  type GeneratePlaybookOptions,
  generatePlaybook,
  type PlaybookFailureCause,
  type PlaybookFailureCode,
} from './generate.ts';
import {
  claimGeneration,
  failGeneration,
  failLostGenerations,
  finishDraft,
  type HeldGeneration,
  MAX_GENERATION_ATTEMPTS,
  PlaybookStoreError,
  releaseGeneration,
} from './store.ts';

export const PLAYBOOK_RUNNER_EVERY_MS = 30_000;
/** The longest one generation may take. */
export const PLAYBOOK_CALL_TIMEOUT_MS = 480_000;
export const PLAYBOOK_LEASE_MS = 600_000;
/** A lease lasts at least this much longer than the call it covers. */
export const PLAYBOOK_LEASE_EXTRA_MS = 60_000;

export interface PlaybookTickOptions {
  callTimeoutMs?: number;
  leaseMs?: number;
  /** Ends the running call; a pass that starts after it claims nothing. */
  signal?: AbortSignal;
}

export type PlaybookTickResult =
  /** No row waits, or the runner is stopping. */
  | { readonly kind: 'idle' }
  | { readonly kind: 'draft'; readonly tokens: number }
  | { readonly kind: 'failed'; readonly code: PlaybookFailureCode; readonly tokens: number }
  /** The lease was given back; a later pass tries again. */
  | { readonly kind: 'retry'; readonly code: PlaybookFailureCode; readonly tokens: number }
  /** Another process holds the row now; nothing was written. */
  | { readonly kind: 'lost'; readonly tokens: number };

/** The two times of a pass. A lease that could end before its call is a programming error. */
function timesOf({ callTimeoutMs, leaseMs }: PlaybookTickOptions) {
  const times = {
    callTimeoutMs: callTimeoutMs ?? PLAYBOOK_CALL_TIMEOUT_MS,
    leaseMs: leaseMs ?? PLAYBOOK_LEASE_MS,
  };
  if (!(times.leaseMs >= times.callTimeoutMs + PLAYBOOK_LEASE_EXTRA_MS)) {
    throw new Error(
      `playbook runner: leaseMs must be at least callTimeoutMs + ${PLAYBOOK_LEASE_EXTRA_MS}`,
    );
  }
  return times;
}

/** Researches and writes the playbook of a claimed row, and ends the row or gives it back. */
async function generateHeld(
  held: HeldGeneration,
  options: GeneratePlaybookOptions,
): Promise<PlaybookTickResult> {
  const result = await generatePlaybook(held.brief, options);
  const { tokens } = result;
  const lost: PlaybookTickResult = { kind: 'lost', tokens };
  const fail = async (code: PlaybookFailureCode): Promise<PlaybookTickResult> =>
    (await failGeneration(held, code, tokens)) ? { kind: 'failed', code, tokens } : lost;
  if (result.kind === 'done') {
    try {
      return (await finishDraft(held, result)) ? { kind: 'draft', tokens } : lost;
    } catch (error) {
      // A document no column holds would be refused after every other call too.
      if (error instanceof PlaybookStoreError) return fail('playbook_invalid_document');
      throw error;
    }
  }
  // Only a call that failed, ran out of time or was aborted may go better another time.
  if (result.code !== 'playbook_model_failed' || held.attempts >= MAX_GENERATION_ATTEMPTS) {
    return fail(result.code);
  }
  return (await releaseGeneration(held, tokens))
    ? { kind: 'retry', code: result.code, tokens }
    : lost;
}

/** Why the model's call failed, as the end of the pass's log line. */
const causeText = (cause: PlaybookFailureCause | undefined): string => {
  if (cause === undefined) return '';
  return ` error=${cause.error}${cause.status === undefined ? '' : ` status=${cause.status}`}`;
};

/**
 * One pass: fails the rows whose last attempt was lost, then claims one row and generates its
 * playbook. Without a model, `generatePlaybook` asks nobody and the row ends
 * `playbook_search_unavailable`, so none waits for ever.
 */
export async function runPlaybookTick(
  options: PlaybookTickOptions = {},
): Promise<PlaybookTickResult> {
  const { callTimeoutMs, leaseMs } = timesOf(options);
  const { signal } = options;
  if (signal?.aborted) return { kind: 'idle' };
  const now = new Date();
  const ended = await failLostGenerations({ now });
  if (ended > 0) console.log(`playbook research: failed playbook_model_failed rows=${ended}`);
  const held = await claimGeneration({ now, leaseMs });
  if (!held) return { kind: 'idle' };
  let cause: PlaybookFailureCause | undefined;
  const result = await generateHeld(held, {
    timeoutMs: callTimeoutMs,
    ...(signal ? { signal } : {}),
    onFailure: (why) => {
      cause = why;
    },
  });
  const code = 'code' in result ? ` ${result.code}` : '';
  const tokens = 'tokens' in result ? result.tokens : 0;
  console.log(
    `playbook research: ${result.kind}${code} attempt=${held.attempts} tokens=${tokens}${causeText(cause)}`,
  );
  return result;
}

/**
 * Starts the runner: a pass every `everyMs`, never two at once in this process. `stop()` first
 * aborts the running call, whose row is then given back, and waits for the pass to end.
 */
export function startPlaybookRunner(
  options: { everyMs?: number; callTimeoutMs?: number; leaseMs?: number } = {},
): TickLoop {
  const times = timesOf(options);
  if (!stepsModelReady()) {
    console.log('playbook research is off: ANTHROPIC_API_KEY or AI_MODEL is not set');
  }
  const stopping = new AbortController();
  const loop = startFleetTicks({
    tick: () => runPlaybookTick({ ...times, signal: stopping.signal }),
    everyMs: options.everyMs ?? PLAYBOOK_RUNNER_EVERY_MS,
    // What `startFleetTicks` hands a tick; the bound of a pass is its call timeout.
    budgetMs: times.callTimeoutMs,
  });
  return {
    async stop() {
      stopping.abort();
      await loop.stop();
    },
  };
}
