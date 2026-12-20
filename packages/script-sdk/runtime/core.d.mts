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
export interface RunAnswer {
  status: 'ok' | 'error' | 'limit';
  output?: unknown;
  logs: string[];
  calls: number;
  hosts: string[];
  errorCode?: string;
  errorMessage?: string;
}
export declare function runOnce(
  request: unknown,
  opts?: { load?: () => Promise<{ default?: unknown }> },
): Promise<RunAnswer>;
