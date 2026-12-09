// Reports of background errors (TOBS02). The runner and the worker hand an error to a reporter
// that the product sets through `configureJobs` (this package must not import `@erp/server`).
// The rule for every report: the error's own message never leaves. A job's error may hold a field
// value of its tenant, which is why failure messages are withheld (`scrubMessage`). A report
// carries the error's name, a message the code writes and the frame lines of the original stack.

/** What the product sets: `reportError` of the server, or a test's recorder. */
export type JobErrorReporter = (
  error: unknown,
  info: { requestId: string },
) => void | Promise<void>;

const NAME = /^[A-Za-z_$][\w$.]{0,63}$/;
const FRAME = /^\s+at /;
/** One report per key and process in this window, so an outage that fails every job is one event. */
const THROTTLE_MS = 10 * 60 * 1000;
const SETTLE_MAX_MS = 5000;
/** Keys older than the window are dropped once the map grows past this. */
const PRUNE_AT = 500;

const started = new Map<string, number>();
const pending = new Set<Promise<unknown>>();

function text(value: unknown): string {
  try {
    return typeof value === 'string'
      ? value
      : value === undefined || value === null
        ? ''
        : String(value);
  } catch {
    return '';
  }
}

/** The frame lines of `stack` after its header (`<name>: <message>` and any lines of a long message). */
function framesOf(error: unknown): string[] {
  let stack: unknown;
  let name: string;
  let message: string;
  try {
    const e = error as { stack?: unknown; name?: unknown; message?: unknown } | null | undefined;
    stack = e?.stack;
    name = text(e?.name) || 'Error';
    message = text(e?.message);
  } catch {
    return [];
  }
  if (typeof stack !== 'string') return [];
  const header = message ? `${name}: ${message}` : name;
  let body: string;
  if (stack.startsWith(header)) {
    body = stack.slice(header.length);
  } else {
    const lines = stack.split('\n');
    const messageLines = message.split('\n');
    const last = messageLines.at(-1) ?? '';
    // The header holds at least as many lines as the message.
    const at = lines.findIndex((line, i) => i >= messageLines.length - 1 && line.includes(last));
    if (at < 0) return [];
    body = lines.slice(at + 1).join('\n');
  }
  return body.split('\n').filter((line) => FRAME.test(line));
}

/**
 * A new `Error` holding `message` (written by the code, never the original's), the original's
 * name when it looks like one, and the frame lines of the original's stack. Nothing else of the
 * original is copied: no `cause`, no fields.
 */
export function reportableError(error: unknown, message: string): Error {
  let name = 'Error';
  try {
    const original = (error as { name?: unknown } | null | undefined)?.name;
    if (typeof original === 'string' && NAME.test(original)) name = original;
  } catch {
    // An error whose name throws keeps the plain name.
  }
  const out = new Error(message);
  Object.defineProperty(out, 'name', { value: name, writable: true, configurable: true });
  out.stack = [`${name}: ${message}`, ...framesOf(error)].join('\n');
  return out;
}

/**
 * Hands `error` to `report` unless there is no reporter or `key` was reported less than 10
 * minutes ago in this process. Neither a throw nor a rejection of the reporter escapes; the
 * promise is kept in a set of pending reports until it settles (`settleReports`).
 */
export function throttledReport(
  report: JobErrorReporter | undefined,
  key: string,
  error: Error,
  info: { requestId: string },
): void {
  if (!report) return;
  const now = Date.now();
  const last = started.get(key);
  if (last !== undefined && now - last < THROTTLE_MS && now >= last) return;
  if (started.size >= PRUNE_AT) {
    for (const [k, at] of started) if (now - at >= THROTTLE_MS) started.delete(k);
  }
  started.set(key, now);
  try {
    const result = report(error, info);
    if (result && typeof (result as Promise<void>).then === 'function') {
      const settled: Promise<unknown> = Promise.resolve(result)
        .catch(() => {})
        .finally(() => {
          pending.delete(settled);
        });
      pending.add(settled);
    }
  } catch {
    // A reporter that throws must not touch the job or the worker.
  }
}

/**
 * Resolves when every pending report has settled or after `min(maxMs, 5000)` ms; never rejects.
 * The cron routes await it so a serverless function does not freeze a report half sent.
 */
export async function settleReports(maxMs: number = SETTLE_MAX_MS): Promise<void> {
  if (pending.size === 0) return;
  const bound = Math.min(
    Number.isFinite(maxMs) ? Math.max(0, maxMs) : SETTLE_MAX_MS,
    SETTLE_MAX_MS,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled([...pending]),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, bound);
      }),
    ]);
  } catch {
    // Never rejects.
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Test seam (`@erp/jobs/testing`): forgets which keys were reported. */
export function clearReportThrottle(): void {
  started.clear();
}
