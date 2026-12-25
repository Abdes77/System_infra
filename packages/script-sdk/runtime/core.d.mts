// Types of `core.mjs` for the TypeScript tests of `@erp/script-sandbox` (the runtime file itself
// stays plain JavaScript; this file is not uploaded with it).
export declare class ScriptBlockedError extends Error {
  readonly code: 'blocked';
}
export declare class ScriptLimitError extends Error {
  readonly code: string;
  readonly limit: string;
}
export declare class ScriptApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly issues?: { path: string; code: string }[];
}
/** A UUID version 7, the same algorithm as `newId` of `@erp/db/id`. */
export declare function newId(): string;
/** The tenant id a run token names, or `''` when the token is not one. */
export declare function tenantIdFromToken(token: unknown): string;
/** Every global a script may see, by name. */
export declare const SCRIPT_GLOBALS: readonly string[];
/** Takes every other global away, for good; called by the entries, never by a test in process. */
export declare function closeGlobals(keep?: readonly string[]): void;
export interface RunAnswer {
  status: 'ok' | 'error' | 'limit';
  output?: unknown;
  logs: string[];
  calls: number;
  hosts: string[];
  errorCode?: string;
  errorMessage?: string;
}
/** The answer of a run without one of its own, as JSON text. */
export declare function failureText(errorCode: string, errorMessage?: string): string;
/** Calls `deliver` once with the answer as JSON text; asks no built-in a script may have replaced. */
export declare function runText(
  request: unknown,
  deliver: (text: string) => void,
  opts?: { load?: () => Promise<{ default?: unknown }>; started?: (end: () => void) => void },
): Promise<void>;
/** `promise`, safe to `await` whatever a script did to `Promise.prototype`. */
export declare function own<T>(promise: Promise<T>): Promise<T>;
/** The text of a request, read with nothing a script could have replaced. */
export declare function textOfRequest(request: Request): Promise<string>;
export declare function runOnce(
  request: unknown,
  opts?: { load?: () => Promise<{ default?: unknown }> },
): Promise<RunAnswer>;
