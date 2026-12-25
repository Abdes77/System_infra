// The assistant's stop for everyone (docs/design/part-46.md section 3): staff set one mode in
// `platform.assistant_switch`, and every process reads it through `platform_api.assistant_mode()`
// when it is asked, at most every 5 s. A change therefore reaches every process within 10 s: 5 s
// of cache and at most 4 s for one read. Nothing is read when the file is loaded, so no app needs
// the database or a variable for this to start. What cannot be read stops: a failed read answers
// the last value read for less than 5 minutes, then `off`; it is reported, once a minute at most.
import { platformApi } from '@erp/db';
import { type ErrorReporter, reportError } from '../middleware/report.ts';

const MODES = ['on', 'ask_always', 'read_only', 'off'] as const;
/**
 * `on`: as each user chose; `ask_always`: every save is asked; `read_only`: the assistant changes
 * nothing; `off`: it does nothing.
 */
export type AssistantMode = (typeof MODES)[number];

/** How long a value read is answered without reading again. */
const CACHE_MS = 5_000;
/** How long a value read stands in for reads that fail, counted from when it was read. */
const LAST_KNOWN_MS = 5 * 60_000;
/**
 * A read that takes longer has failed; the next call starts a new one. `assistant_mode` gives up
 * after the same time and cancels its query, so reads that hang keep no connection of the pool
 * the rest of the server uses.
 */
const READ_TIMEOUT_MS = 4_000;
/** The shortest time between two reports of failed reads. */
const REPORT_MS = 60_000;
/** What a report of a failed read is filed under: it belongs to no one request. */
const REPORTED_AS = 'assistant-mode';

export interface AssistantModeOptions {
  /** Reads the stored word; default `platformApi().assistant_mode()`. */
  read?: () => Promise<string>;
  readTimeoutMs?: number;
  /** Receives a failed read, at most one a minute; default `reportError`. */
  report?: ErrorReporter;
}

/** The word as a mode; a word nobody knows is `off`. */
const modeOf = (word: unknown): AssistantMode => MODES.find((mode) => mode === word) ?? 'off';

/** What `read` answers, or a throw when it takes longer than `ms`. */
async function within<T>(read: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('the assistant mode was not read in time')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** A reader with a memory of its own; `now` is the time in milliseconds. It never throws. */
export function assistantModeReader(
  options: AssistantModeOptions = {},
): (now?: number) => Promise<AssistantMode> {
  const read = options.read ?? (async () => platformApi().assistant_mode());
  const timeout = options.readTimeoutMs ?? READ_TIMEOUT_MS;
  const report = options.report ?? reportError;
  /** The last value read, and when its read began (the value may be as old as that). */
  let known: { mode: AssistantMode; at: number } | null = null;
  let reading: Promise<AssistantMode | null> | null = null;
  let reportedAt: number | null = null;

  /** The last value while it is younger than `ms`; a clock that went back makes it too old. */
  const knownWithin = (now: number, ms: number): AssistantMode | null => {
    if (known === null) return null;
    const age = now - known.at;
    return age >= 0 && age < ms ? known.mode : null;
  };
  /** Says that a read failed and why; a reporter that fails changes no answer. */
  const failed = async (cause: unknown, at: number): Promise<void> => {
    if (reportedAt !== null && Math.abs(at - reportedAt) < REPORT_MS) return;
    reportedAt = at;
    try {
      const answered = knownWithin(at, LAST_KNOWN_MS) ?? 'off';
      const why = cause instanceof Error ? cause.message : String(cause);
      const message = `the assistant mode was not read, "${answered}" is answered: ${why}`;
      await report(new Error(message, { cause }), { requestId: REPORTED_AS });
    } catch {
      // Nobody is left to tell.
    }
  };
  /** One read; null when it failed. */
  const readOnce = async (at: number): Promise<AssistantMode | null> => {
    try {
      const mode = modeOf(await within(read, timeout));
      known = { mode, at };
      return mode;
    } catch (error) {
      void failed(error, at);
      return null;
    } finally {
      reading = null;
    }
  };

  return async (now = Date.now()) => {
    const cached = knownWithin(now, CACHE_MS);
    if (cached !== null) return cached;
    const asked = Date.now();
    reading ??= readOnce(now);
    const mode = await reading;
    if (mode !== null) return mode;
    // The wait for the failed read counts too: the last value may have become too old meanwhile.
    const waited = Math.max(0, Date.now() - asked);
    return knownWithin(now + waited, LAST_KNOWN_MS) ?? 'off';
  };
}

/** The mode staff set for everyone, as this process knows it. */
export const assistantMode: (now?: number) => Promise<AssistantMode> = assistantModeReader();
