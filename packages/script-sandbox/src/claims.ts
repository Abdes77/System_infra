// What a run says of itself, held to the platform's own limits (design part 19, 2.9). The answer
// comes out of the process the script runs in: the runtime around it keeps the limits, but a script
// can write an answer of its own (finding F1 of chain F's review of scripts). So the adapters believe
// a finished answer only within these bounds. Inside them `status`, `output`, `logs` and `calls` stay
// the script's word; what must be true of a run (time, memory, calls let through) is measured or
// refused outside it.
import type { Json } from '@erp/script-sdk';
import { FIXED_LIMITS, type ScriptLimits } from './limits.ts';
import type { RunResult } from './types.ts';

/** An answer whose parts have the right types. */
export interface RunClaim {
  status: RunResult['status'];
  output?: Json;
  logs: readonly string[];
  calls: number;
  errorCode?: string | undefined;
  errorMessage?: string | undefined;
}

const LOG_TRUNCATED = '[log truncated]';
const MESSAGE_CHARS = 500;
const ERROR_CODE = /^[a-z][a-z0-9_]{0,63}$/;

const encoder = new TextEncoder();
const line = new Uint8Array(FIXED_LIMITS.logLineBytes);

/** The lines as the runtime cuts them, so the log of an honest run comes through unchanged. */
function cutLogs(claimed: readonly string[]): string[] {
  const logs: string[] = [];
  let bytes = 0;
  for (const text of claimed) {
    // Stops at the last whole character that fits.
    const { read, written } = encoder.encodeInto(text, line);
    if (logs.length >= FIXED_LIMITS.logLines || bytes + written > FIXED_LIMITS.logBytes) {
      logs.push(LOG_TRUNCATED);
      break;
    }
    logs.push(text.slice(0, read));
    bytes += written;
  }
  return logs;
}

/** The first `MESSAGE_CHARS` characters (code points) of `text`. */
function cutMessage(text: string): string {
  // A character is at most two code units: no more of a long text is walked.
  return Array.from(text.slice(0, MESSAGE_CHARS * 2))
    .slice(0, MESSAGE_CHARS)
    .join('');
}

/** Why an output cannot be taken, or null. */
function refusedOutput(
  output: Json,
): Pick<RunResult, 'status' | 'errorCode' | 'errorMessage'> | null {
  let size: number;
  try {
    size = Buffer.byteLength(JSON.stringify(output), 'utf8');
  } catch {
    // Nested so deep that nothing could write it again.
    return { status: 'error', errorCode: 'output_invalid', errorMessage: 'the output is not JSON' };
  }
  if (size <= FIXED_LIMITS.ioBytes) return null;
  return {
    status: 'limit',
    errorCode: 'output_too_large',
    errorMessage: `the output is over ${FIXED_LIMITS.ioBytes} bytes`,
  };
}

/** `claim` as a RunResult: no more logs, calls, output or text than a run may have. */
export function boundedResult(
  claim: RunClaim,
  limits: Pick<ScriptLimits, 'calls'>,
  measured: Pick<RunResult, 'cpuMs' | 'wallMs'>,
): RunResult {
  const result: RunResult = {
    status: claim.status,
    logs: cutLogs(claim.logs),
    calls: Math.min(claim.calls, limits.calls),
    ...measured,
  };
  // A run that went well has an output and no error, any other an error and no output.
  if (claim.status === 'ok') {
    if (claim.output === undefined) return result;
    const refused = refusedOutput(claim.output);
    return refused ? { ...result, ...refused } : { ...result, output: claim.output };
  }
  if (claim.errorCode !== undefined) {
    result.errorCode = ERROR_CODE.test(claim.errorCode) ? claim.errorCode : 'script_error';
  }
  if (claim.errorMessage !== undefined) result.errorMessage = cutMessage(claim.errorMessage);
  return result;
}
