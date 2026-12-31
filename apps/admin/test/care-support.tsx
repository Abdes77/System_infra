// The faked staff API of the care pages, and a page of the console by its address, on top of
// `staff-page.tsx`, whose helpers it passes on. A test file fakes the oRPC client with the line
//
//   vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);
//
// then names its answers with `staffApi` and draws the page with `renderStaff`. A view alone needs
// no API: `mount` draws it. `renderStaffOverFetch` draws a page on the real client instead, for
// the proof that an action really sends its request.
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { vi } from 'vitest';
import { mount, settle, click as staffClick, step } from './staff-page';

export * from './staff-page';

/** A click, and the turns for two calls one after the other: a change first asks who is signed in. */
export async function click(el: HTMLElement): Promise<void> {
  await staffClick(el);
  await settle();
}

/** A value, an `Error` that the call fails with (`refusal`), or a function of the call's input. */
export type Answers = Record<string, unknown>;

type Fake = {
  answers: Answers;
  inputs: Map<string, unknown[]>;
  /** The "session ended" event of the app that `renderStaff` loaded. */
  ended: () => void;
};

// On `globalThis`: `renderStaff` loads the modules afresh, also this one.
const HOLD = Symbol.for('erp.care.staff-api');
const held = globalThis as { [HOLD]?: Fake; __APP_ENV__?: string };

async function call(name: string, input: unknown): Promise<unknown> {
  const fake = held[HOLD];
  if (!fake) throw new Error(`${name} was called before staffApi()`);
  fake.inputs.set(name, [...(fake.inputs.get(name) ?? []), input]);
  // An answer comes from the network: never in the same task as the call.
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (!(name in fake.answers)) throw new Error(`staffApi has no answer for ${name}`);
  const given = fake.answers[name];
  try {
    const answer = typeof given === 'function' ? await given(input) : await given;
    if (answer instanceof Error) throw answer;
    return answer;
  } catch (error) {
    // As the API link does it.
    if ((error as { code?: unknown }).code === 'UNAUTHENTICATED') fake.ended();
    throw error;
  }
}

/** `client.<group>.<procedure>(input)`, whatever the names are. */
function client(path: string[]): unknown {
  return new Proxy(() => {}, {
    get: (_, key) =>
      typeof key !== 'string' || key === 'then' ? undefined : client([...path, key]),
    apply: (_, __, [input]) => call(path.join('.'), input),
  });
}

/** What stands for `@orpc/client` in a test file. */
export const orpcMock = { createORPCClient: () => client([]) };

/**
 * A new fake: `answers` by `group.procedure`, and `staff.me` with these permissions. A call without
 * an answer fails. `answers` may be changed while the page stands.
 */
export function staffApi(answers: Answers = {}, permissions: string[] = ['tenants.read']) {
  const me = {
    staffId: 'staff-1',
    name: 'Ada Staff',
    email: 'ada@staff.test',
    roleKey: 'custom',
    permissions,
  };
  const fake: Fake = {
    answers: { 'staff.me': me, ...answers },
    inputs: new Map(),
    ended: () => {},
  };
  held[HOLD] = fake;
  return {
    answers: fake.answers,
    /** The inputs of the calls of `name`, in their order. */
    inputs: (name: string): unknown[] => fake.inputs.get(name) ?? [],
    count: (name: string): number => fake.inputs.get(name)?.length ?? 0,
    /** Somebody else signs in, in another tab; the page hears it from its next `staff.me`. */
    somebodyElse: () => {
      fake.answers['staff.me'] = { ...me, staffId: 'staff-9', name: 'Eve Else' };
    },
  };
}

/** A gate: an answer of `after(gate, answer)` waits until `open()`. */
export function gate() {
  let release = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    opened,
    open: async () => {
      await act(async () => release());
      await settle();
    },
  };
}

/**
 * Waits until `check` no longer throws, at most a second, one turn after the other. `vi.waitFor`
 * would leave its turn running at the limit, and an `act` that overlaps the next one spoils every
 * later test of the file.
 */
export async function until(check: () => void): Promise<void> {
  const end = performance.now() + 1_000;
  for (;;) {
    await settle(1);
    try {
      return check();
    } catch (error) {
      if (performance.now() > end) throw error;
    }
  }
}

/** From now on time stands still for the timers of the queries alone; call it before the page is drawn. */
export const slowly = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

/** That time passes, at once: what a page reads again after seconds costs a case none of them. */
export const later = step(async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
});

/** `answer`, given once the gate is open. */
export const after =
  (held: { opened: Promise<void> }, answer: unknown) =>
  async (input: unknown): Promise<unknown> => {
    await held.opened;
    return typeof answer === 'function' ? answer(input) : answer;
  };

/** The chunks of `careTenantTabs`, by the key of the tab. */
const TAB_CHUNKS = {
  health: () => import('../src/views/care/health/tab'),
  restore: () => import('../src/views/care/restore/tab'),
};

/** The console's modules with the page at `address`, and what that page is drawn from. */
async function pageAt(address: string) {
  held.__APP_ENV__ = 'production';
  window.history.pushState({}, '', address);
  const { router } = await import('../src/router');
  const { emitUnauthenticated, queryClient } = await import('../src/api');
  // The page is a chunk of its own: loading it is not counted against what a test then waits for.
  for (const { routeId } of router.matchRoutes(router.latestLocation)) {
    await router.loadRouteChunk(router.routesById[routeId]);
  }
  // So is the tab of a customer that the address names, which React asks for only once it is drawn.
  const tab = new URLSearchParams(window.location.search).get('tab');
  if (tab && Object.hasOwn(TAB_CHUNKS, tab)) await TAB_CHUNKS[tab as keyof typeof TAB_CHUNKS]();
  return { router, emitUnauthenticated, queryClient };
}

/**
 * Loads the console with the page at `address` and draws nothing. A test file awaits it before its
 * first case: with nothing kept from an earlier run the modules take seconds, which are not the
 * first case's. A case over its limit there would leave its page beside those of all later cases.
 */
export async function loadStaff(address: string): Promise<void> {
  await pageAt(address);
}

/**
 * The console at `address`: the real router with the app's own `queryClient`, each time loaded
 * afresh, so the cache and the router start empty. Call `staffApi` first.
 */
export const renderStaff = step(async (address: string, fetcher?: typeof fetch) => {
  vi.resetModules();
  // The platform's design is read without the oRPC client; there is no server to ask.
  vi.stubGlobal('fetch', fetcher ?? (async () => new Response(null, { status: 404 })));
  const { router, emitUnauthenticated, queryClient } = await pageAt(address);
  if (held[HOLD]) held[HOLD].ended = emitUnauthenticated;
  const page = await mount(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
    () => {
      queryClient.clear();
      vi.unstubAllGlobals();
    },
  );
  await settle();
  return { ...page, client: queryClient, router };
});

/** One request that the real client sent: its method, the procedure's path and the input. */
export type SentRequest = { method: string; path: string; input: unknown };

/**
 * The console at `address` on the REAL client of `src/api.ts`, with `fetch` faked under its link
 * (board order 160: a client that is faked as a whole does not see that nothing was sent). A test
 * file of this kind does not fake `@orpc/client`. `answers` and `permissions` as for `staffApi`;
 * an answer that is an `Error` with a `code` is sent as that refusal. `requests` are the calls of
 * the staff API as they were sent, in their order.
 */
export async function renderStaffOverFetch(
  address: string,
  answers: Answers = {},
  permissions?: string[],
) {
  const staff = staffApi(answers, permissions);
  const requests: SentRequest[] = [];
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const path = /\/api\/rpc\/(.+)$/.exec(new URL(request.url).pathname)?.[1];
    if (!path) return new Response(null, { status: 404 });
    const body = await request.text();
    const sent = body === '' ? undefined : (JSON.parse(body) as { json?: unknown }).json;
    requests.push({ method: request.method, path, input: sent });
    const json = (value: unknown, status = 200) =>
      new Response(JSON.stringify({ json: value }), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    try {
      return json(await call(path.replaceAll('/', '.'), sent));
    } catch (error) {
      const { code, data } = error as { code?: unknown; data?: unknown };
      if (typeof code !== 'string') throw error;
      const status = code === 'UNAUTHENTICATED' ? 401 : code === 'FORBIDDEN' ? 403 : 409;
      return json({ defined: true, code, status, message: code, data }, status);
    }
  };
  const page = await renderStaff(address, fetcher as typeof fetch);
  return {
    ...page,
    staff,
    requests,
    /** The requests of one procedure, `group/procedure`. */
    sent: (path: string): SentRequest[] => requests.filter((r) => r.path === path),
  };
}
