// What the client takes from its surroundings. Nothing here is read from the browser: the caller
// passes it in (src/browser.ts for the script, a test for a test).

export interface StoragePort {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

// Written as properties so that no line here reads like a call of the platform's own functions.
export interface ClockPort {
  now: () => number;
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

/** The members of a request the client sets. */
export interface WidgetRequestInit {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  credentials: 'omit';
  mode: 'cors';
  redirect: 'error';
  cache: 'no-store';
  signal: AbortSignal;
}

/** The members of an answer the client reads. */
export interface WidgetResponse {
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

export type FetchPort = (url: string, init: WidgetRequestInit) => Promise<WidgetResponse>;

export interface WidgetPutInit {
  /** To be sent exactly as given, and nothing of the visitor beside them. */
  headers: Record<string, string>;
  body: Uint8Array;
  signal: AbortSignal;
}

/** Puts a file to a signed address, which need not be the API's. */
export type PutPort = (url: string, init: WidgetPutInit) => Promise<{ status: number }>;
