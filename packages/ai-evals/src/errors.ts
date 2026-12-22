// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/run/retry.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// `withRetries` is not ported: retries happen inside `askModel` (the AI SDK's `maxRetries`). The
// errors of the AI SDK are classified with their own `isInstance` checks.
import { APICallError, LoadAPIKeyError, NoObjectGeneratedError, RetryError } from 'ai';

/**
 * Why an attempt produced nothing to grade. These never count as a score: a conversation
 * that could not be played or judged is reported next to the results, not inside them.
 */
export type FailureClass =
  /** A key, a model name or an evaluation setting is missing or wrong: no later attempt can work. */
  | 'config'
  /** The judge model gave no usable verdict (declined, or an answer outside its schema). */
  | 'judge'
  /** The model API failed after every retry (rate limit, overload, timeout, 5xx). */
  | 'serving'
  /** The conversation ran into its wall-clock ceiling. */
  | 'timeout'
  /** A bug in the harness, or anything else that is not the bot's doing. */
  | 'harness';

export class EvalAbortError extends Error {
  constructor(message = 'The evaluation of this conversation was stopped at its time limit.') {
    super(message);
    this.name = 'EvalAbortError';
  }
}

/** The judge could not produce a usable verdict. Never a score: reported next to the results. */
export class JudgeError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message);
    this.name = 'JudgeError';
    this.retryable = retryable;
  }
}

/** The evaluation is set up wrongly (an unknown suite, a missing model, a bad rubric). */
export class EvalConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EvalConfigError';
  }
}

const isAbort = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

export function failureClass(error: unknown): FailureClass {
  if (error instanceof EvalAbortError || isAbort(error)) return 'timeout';
  if (error instanceof JudgeError || NoObjectGeneratedError.isInstance(error)) return 'judge';
  if (error instanceof EvalConfigError || LoadAPIKeyError.isInstance(error)) return 'config';
  if (APICallError.isInstance(error) || RetryError.isInstance(error)) return 'serving';
  return 'harness';
}

/**
 * A message that is safe to store. It never carries request content: of an API error only the
 * status and the provider's message are kept (not its request body, response body or headers),
 * and of a structured-output failure not the text the model wrote.
 */
export function failureMessage(error: unknown): string {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode === undefined ? '' : ` (status ${error.statusCode})`;
    return `${error.name}${status}: ${error.message}`;
  }
  if (
    error instanceof EvalAbortError ||
    error instanceof JudgeError ||
    error instanceof EvalConfigError
  ) {
    return error.message;
  }
  return error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown error.';
}
