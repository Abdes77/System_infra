// What the tests of the inbox's setup pages share: answers a test gives in place of the network
// (`src/api.ts` and oRPC's client are the real ones: a fake client once hid that `.bind()` on it
// calls nothing), the real English catalog, and mounting inside a query client of its own, as the
// shell's page runtime has one. A test file mocks the link:
// `vi.mock('@orpc/client/fetch', () => import('./harness'))`.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import { type ReactNode, act as reactAct } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { vi } from 'vitest';
import { withShell } from '../shell-of';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Answer = (input: unknown) => unknown;

/** The answers by `group.procedure`, and every call made with its input. */
export const fake = {
  answers: {} as Record<string, Answer>,
  calls: [] as { name: string; input: unknown }[],
  /**
   * Each call passes the interceptors `src/api.ts` gave its link, as it does in the real one: a
   * refusal then raises the app's events. Off until a test asks for it; `unmount` puts it back.
   */
  intercepted: false,
};
export const callsOf = (name: string) => fake.calls.filter((c) => c.name === name);

/** A refusal of the API as the client sees it; without a code, a call that got no answer. */
export function refusal(code?: string, data?: unknown): Error {
  return Object.assign(new Error('server text nobody may read'), code ? { code, data } : {});
}
export const invalid = (...issues: { path: string; code: string }[]) =>
  refusal('VALIDATION', {
    issues: issues.map((i) => ({ ...i, message: 'server text nobody may read' })),
  });

async function answer(name: string, input: unknown): Promise<unknown> {
  fake.calls.push({ name, input });
  // An answer comes from the network: never in the same task as the call.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const given = fake.answers[name];
  if (!given) throw refusal('NOT_FOUND');
  return structuredClone(await given(input));
}

/** One call as oRPC's link hands it to an interceptor of `src/api.ts`. */
type Interceptor = (call: {
  path: readonly string[];
  input: unknown;
  next: () => Promise<unknown>;
}) => Promise<unknown>;

/** Stands in for oRPC's link; the client above it is the real one, with all its reserved names. */
export class RPCLink {
  readonly #interceptors: readonly Interceptor[];

  constructor(options?: { interceptors?: readonly Interceptor[] }) {
    this.#interceptors = options?.interceptors ?? [];
  }

  call(path: readonly string[], input: unknown): Promise<unknown> {
    const send = () => answer(path.join('.'), input);
    if (!fake.intercepted) return send();
    // The first one is the outermost, and each is entered in the tick of the call, as in the link.
    return this.#interceptors.reduceRight<() => Promise<unknown>>(
      (next, interceptor) => () => interceptor({ path, input, next }),
      send,
    )();
  }
}

/** A promise a test settles by hand. */
export function held<T>() {
  let release: (value: T) => void = () => {};
  let fail: (error: unknown) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  return { promise, release, fail };
}

export const FEATURES = ['core', 'inbox.core', 'inbox.ai.reply', 'knowledge.core'];
/** The `me` of a member as the server answers it, with the shell's entries it has; `over` wins. */
export const meOf = (over: Record<string, unknown> = {}) => {
  const me = {
    user: { id: 'u1', email: 'admin@acme.test', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: { customize: true },
    features: FEATURES,
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    stage: 'ok',
    ...over,
  };
  return { ...withShell(me), ...over };
};

export const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
export const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

let mounted: { root: Root; host: HTMLElement } | null = null;

/** The last `act` a case began, settled when it ended either way, and whether its page is going. */
let doing: Promise<unknown> = Promise.resolve();
let closing = false;

/**
 * React's `act`, known to `unmount`. A case over its time is left by the runner in the middle of
 * one: two that overlap leave React's queue behind, and no later case of the file draws anything.
 */
export async function act(run: () => Promise<unknown>): Promise<void> {
  if (closing) throw new Error('the page of this case is taken away: the case is over its time');
  const now = (async () => {
    await reactAct(run);
  })();
  doing = now.catch(() => undefined);
  await now;
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Every page of the app is drawn inside a router: the links between the setup pages need one. */
const anyRouter = () =>
  createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

/**
 * Draws `node` as a page of the shell is drawn; `runtime` stands for the page runtime's client. Its
 * saves have the app's own defaults (without a connection they fail at once), taken when a page is
 * drawn: `src/api.ts` itself imports this file as its link.
 */
export async function mount(
  node: ReactNode,
  runtime?: QueryClient,
): Promise<{ host: HTMLElement; runtime: QueryClient }> {
  const { queryClient } = await import('../../src/api');
  const { mutations } = queryClient.getDefaultOptions();
  runtime ??= new QueryClient({ defaultOptions: { queries: { retry: false }, mutations } });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const router = anyRouter();
  mounted = { root, host };
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <RouterContextProvider router={router as never}>
          <QueryClientProvider client={runtime}>{node}</QueryClientProvider>
        </RouterContextProvider>
      </I18nextProvider>,
    ),
  );
  await settle();
  return { host, runtime };
}

/** Takes the page away and forgets the answers and calls. */
export async function unmount(): Promise<void> {
  closing = true;
  try {
    await doing;
    await takeAway();
  } finally {
    closing = false;
  }
  fake.answers = {};
  fake.calls = [];
  fake.intercepted = false;
}

async function takeAway(): Promise<void> {
  if (mounted) {
    const { root, host } = mounted;
    await reactAct(async () => root.unmount());
    host.remove();
    mounted = null;
  }
}

/** The button with this text or name, anywhere on the screen (a drawer is not inside the page). */
export function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].filter(
    (b) => b.textContent === label || b.getAttribute('aria-label') === label,
  );
  if (found.length !== 1) throw new Error(`${found.length} buttons "${label}"`);
  return found[0] as HTMLButtonElement;
}
export const hasButton = (label: string) =>
  [...document.querySelectorAll('button')].some((b) => b.textContent === label);

/** Presses as a person does: the button takes the focus, then the click; twice in one go. */
export async function press(target: HTMLButtonElement, times = 1): Promise<void> {
  await act(async () => {
    target.focus();
    for (let i = 0; i < times; i++) target.click();
  });
}

export async function type(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** The text of the elements an element names as its description. */
export const describedBy = (element: Element): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => (id === '' ? '' : document.getElementById(id)?.textContent))
    .join(' ');

/** The build's constants `src/api.ts` and the shell read. */
export function stubBuild(): void {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
}
