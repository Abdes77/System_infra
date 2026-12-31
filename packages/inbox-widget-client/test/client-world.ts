// What the client's tests stand on: the fake server, pages that reach it through `browserFetch`,
// and a time that moves only when a test says so.

import type { WidgetClient, WidgetMessage, WidgetStatus } from '../src/index.ts';
import { type ClockPort, createWidgetClient, type StoragePort } from '../src/index.ts';
import type {
  FetchPort,
  PutPort,
  WidgetPutInit,
  WidgetRequestInit,
  WidgetResponse,
} from '../src/ports.ts';
import {
  browserFetch,
  browserPut,
  createFakeWidgetServer,
  type FakeWidgetServerOptions,
  type Handle,
  sha256Hex,
} from '../src/testing/index.ts';

export const SECOND = 1000;
export const HOUR = 60 * 60 * SECOND;

export function memoryStorage(entries = new Map<string, string>()): StoragePort & {
  entries: Map<string, string>;
} {
  return {
    entries,
    getItem: (k) => entries.get(k) ?? null,
    setItem: (k, v) => void entries.set(k, v),
    removeItem: (k) => void entries.delete(k),
  };
}

export interface Call {
  kind: 'session' | 'post' | 'list';
  /** Seconds since the world began. */
  at: number;
  token: string | undefined;
  body: Record<string, unknown> | undefined;
  after: string | null;
}

/** A `PUT` as the client made it. */
export interface Put {
  /** Seconds since the world began. */
  at: number;
  url: string;
  init: WidgetPutInit;
}

export interface PageOptions {
  storage?: StoragePort;
  origin?: string;
  address?: string;
  baseUrl?: string;
  key?: string;
  random?: () => number;
  nameRequired?: boolean;
  /** A page that cannot send files, as one that is not secure. */
  noUpload?: boolean;
  /** Stands between the page and the server. */
  through?: (handle: Handle) => Handle;
}

/** Lets the page read every answer: what a server with CORS headers on its refusals would be. */
export const readable =
  (handle: Handle): Handle =>
  async (request) => {
    const answer = await handle(request);
    const headers = new Headers(answer.headers);
    headers.set('access-control-allow-origin', request.headers.get('origin') ?? '*');
    return new Response(answer.body, { status: answer.status, headers });
  };

export const pathOf = (request: Request): Call['kind'] =>
  request.url.includes('/session') ? 'session' : request.method === 'GET' ? 'list' : 'post';

export function createWorld(serverOptions: Omit<FakeWidgetServerOptions, 'now'> = {}) {
  const began = Date.UTC(2026, 11, 22, 12);
  /** Time that timers feel, the time slept through, and what the visitor's clock is wrong by. */
  let awake = 0;
  let slept = 0;
  let wrong = 0;
  let nextId = 1;
  let activity = 0;
  /** Work of the server and hashes that are not done: they end by themselves. */
  let busy = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  const now = () => began + awake + slept;

  const clock: ClockPort = {
    now: () => now() + wrong,
    setTimeout: (run, ms) => {
      timers.set(nextId, { at: awake + ms, run });
      return nextId++;
    },
    clearTimeout: (handle) => void timers.delete(handle as number),
  };

  const working = async <T>(work: () => Promise<T>): Promise<T> => {
    busy++;
    try {
      return await work();
    } finally {
      busy--;
      activity++;
    }
  };

  /** Until nothing moves any more without time passing. */
  async function settle(): Promise<void> {
    let quiet = 0;
    let seen = activity;
    while (quiet < 4) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      quiet = seen === activity && busy === 0 ? quiet + 1 : 0;
      seen = activity;
    }
  }

  /** Time passes; each timer runs at its moment and what it starts is let come to rest. */
  async function advance(ms: number): Promise<void> {
    const until = awake + ms;
    await settle();
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= until);
      if (due.length === 0) break;
      const [id, timer] = due.reduce((a, b) => (b[1].at < a[1].at ? b : a));
      timers.delete(id);
      awake = Math.max(awake, timer.at);
      timer.run();
      await settle();
    }
    awake = until;
  }

  const server = createFakeWidgetServer({ ...serverOptions, now });
  const serve: Handle = (request) => working(() => server.handle(request));

  function page(options: PageOptions = {}) {
    const storage = options.storage ?? memoryStorage();
    const calls: Call[] = [];
    /** Every call as the client made it. */
    const requests: { url: string; init: WidgetRequestInit }[] = [];
    const handle = (options.through ?? ((h) => h))(serve);
    const visitor = {
      origin: options.origin ?? server.site,
      ...(options.address === undefined ? {} : { address: options.address }),
    };
    const net = browserFetch(handle, visitor);
    const putNet = browserPut(handle, visitor);
    const puts: Put[] = [];
    /** What happened in its order: `session`, `list`, `start`, `put`, `post` and `hash`. */
    const steps: string[] = [];
    const wire: {
      via: (
        kind: Call['kind'],
        go: () => Promise<WidgetResponse>,
        body: Record<string, unknown> | undefined,
      ) => Promise<WidgetResponse>;
      put: (go: () => ReturnType<PutPort>, init: WidgetPutInit) => ReturnType<PutPort>;
    } = {
      via: (_kind, go) => go(),
      put: (go) => go(),
    };
    const fetch: FetchPort = async (url, init) => {
      const kind = url.includes('/session') ? 'session' : init.method === 'GET' ? 'list' : 'post';
      const body = init.body === undefined ? undefined : JSON.parse(init.body);
      requests.push({ url, init });
      calls.push({
        kind,
        at: (awake + slept) / SECOND,
        token: kind === 'session' ? body.token : init.headers.authorization?.slice(7),
        body,
        after: new URL(url).searchParams.get('after'),
      });
      steps.push(body && 'uploadStart' in body ? 'start' : kind);
      activity++;
      try {
        return await wire.via(kind, () => net(url, init), body);
      } finally {
        activity++;
      }
    };
    const put: PutPort = async (url, init) => {
      puts.push({ at: (awake + slept) / SECOND, url, init });
      steps.push('put');
      activity++;
      try {
        return await wire.put(() => putNet(url, init), init);
      } finally {
        activity++;
      }
    };
    const sha256 = (bytes: Uint8Array) => {
      steps.push('hash');
      return working(() => sha256Hex(bytes));
    };
    const client: WidgetClient = createWidgetClient({
      baseUrl: options.baseUrl ?? server.base,
      key: options.key ?? server.key,
      storage,
      fetch,
      clock,
      ...(options.noUpload ? {} : { upload: { put, sha256 } }),
      ...(options.random ? { random: options.random } : {}),
      ...(options.nameRequired === undefined ? {} : { nameRequired: options.nameRequired }),
    });
    const told: { messages: readonly WidgetMessage[]; status: WidgetStatus }[] = [];
    client.onMessages((messages, status) => told.push({ messages, status }));
    const latest = () => told.at(-1) as (typeof told)[number];
    const of = (kind: Call['kind']) => calls.filter((c) => c.kind === kind);
    return {
      client,
      storage,
      calls,
      requests,
      puts,
      steps,
      told,
      wire,
      of,
      status: () => latest().status,
      messages: () => latest().messages,
      /** The list as a visitor reads it: the texts, with a mark on what is not sent. */
      texts: () =>
        latest().messages.map((m) => (m.state === 'sent' ? m.body : `${m.body} (${m.state})`)),
      /** The pauses between the calls of one kind, in seconds. */
      gaps: (kind: Call['kind'], from = 0) =>
        of(kind)
          .slice(from)
          .map((c, i, all) => c.at - (all[i - 1]?.at ?? c.at))
          .slice(1),
      token: () => {
        const values = (storage as ReturnType<typeof memoryStorage>).entries.values();
        return JSON.parse([...values][0] as string).token as string;
      },
      /** Started, and its first list came. */
      async open(profile?: Parameters<WidgetClient['start']>[0]) {
        const answer = await client.start(profile);
        await settle();
        return answer;
      },
      /** Sent and stored by the server, not listed yet. */
      async say(text: string) {
        const { messageId } = await client.send(text);
        await server.store(messageId);
        return messageId;
      },
    };
  }

  return {
    server,
    clock,
    timers,
    settle,
    advance,
    page,
    seconds: () => (awake + slept) / SECOND,
    /** The device sleeps: time passes for everyone and no timer runs. */
    sleep(ms: number) {
      slept += ms;
    },
    /** The visitor's clock is set to another time. */
    jump(ms: number) {
      wrong += ms;
    },
  };
}

export type World = ReturnType<typeof createWorld>;
export type Page = ReturnType<World['page']>;

/** The code a promise is rejected with, and its details; fails when it is fulfilled. */
export async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const { code, field, problem, retryAfterMs, localId, message } = error as Record<
      string,
      unknown
    >;
    // Of a file only, so that the other rejections read as before.
    const file = problem === undefined ? {} : { problem };
    return { code, field, ...file, retryAfterMs, localId, message };
  }
  throw new Error('the promise was fulfilled');
}
