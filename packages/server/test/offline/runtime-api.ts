// The tenant API as the browser's runtime calls it (T21CS12a): the parts `me`, `records`, `offline`
// and `changes` over `app.fetch` in the oRPC wire format (`rpc` of support.ts). A refusal is thrown
// as `{ code, status, message, data }`, as the real client throws it, so the runtime's `classify`
// reads the server's own errors. The browser has one cookie for all its tabs: `browser` says where it
// is and who is signed in, at each call. Every call is noted, and a test may lose an answer.

import type { FeedApi } from '../../../runtime/src/data/feed.ts';
import type { RuntimeApi } from '../../../runtime/src/data/RuntimeDataProvider.tsx';
import type { OfflineApi } from '../../../runtime/src/offline-app/binding.ts';
import type { OfflineEnrollApi } from '../../../runtime/src/offline-app/grant.ts';
import type { WorkingSetApi, WorkingSetPolicy } from '../../../runtime/src/offline-app/workset.ts';
import type { TestApp } from '../../src/testing.ts';
import { rpc } from './support.ts';

export type BrowserApi = Omit<OfflineApi, 'offline'> &
  RuntimeApi &
  WorkingSetApi &
  FeedApi & {
    offline: Required<OfflineApi>['offline'] &
      OfflineEnrollApi['offline'] & { policy(): Promise<WorkingSetPolicy> };
  };

export interface Browser {
  /** The tenant's address the page is on. */
  host: string;
  /** Whose cookie the browser holds; null without one. */
  session: { cookie: string } | null;
}

/** One call that reached the server. */
export interface Call {
  procedure: string;
  input: Record<string, unknown>;
  status: number;
}

const PROCEDURES = {
  me: ['get'],
  records: ['list', 'get', 'labels', 'totals', 'create', 'update', 'remove'],
  offline: ['policy', 'enroll', 'check'],
  changes: ['since'],
};

export function runtimeApi(app: TestApp, browser: Browser) {
  const calls: Call[] = [];
  /** The procedures whose next answer gets lost on its way back. */
  const losing: string[] = [];

  async function call(procedure: string, input: unknown, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted();
    const { host, session } = browser;
    const { status, data } = await rpc(app, session, host, procedure, input);
    calls.push({ procedure, input: structuredClone(input ?? {}) as Call['input'], status });
    signal?.throwIfAborted();
    const at = losing.indexOf(procedure);
    if (at >= 0) {
      losing.splice(at, 1);
      // What `fetch` rejects with when the connection goes.
      throw new TypeError('Failed to fetch');
    }
    if (status === 200) return data;
    const refusal = data as { code: string; message: string; data?: unknown };
    const { code, message } = refusal;
    throw Object.assign(new Error(message), { code, status, data: refusal.data });
  }

  const api = Object.fromEntries(
    Object.entries(PROCEDURES).map(([part, names]) => [
      part,
      Object.fromEntries(
        names.map((name) => [
          name,
          (input?: unknown, options?: { signal?: AbortSignal }) =>
            call(`${part}.${name}`, input, options?.signal),
        ]),
      ),
    ]),
  ) as unknown as BrowserApi;

  return {
    api,
    calls,
    /** The calls that would change a record, or read one for the replay. */
    recordCalls: () =>
      calls.filter(({ procedure }) => /^records\.(create|update|remove|get)$/.test(procedure)),
    /** The server carries out the next call of `procedure`; its answer never arrives. */
    loseAnswerOf: (procedure: string) => void losing.push(procedure),
  };
}
