// What the tests of the page "Bring in data" share: a server of imports held in memory behind the
// app's own API client, made-up steps, a clock held in the hand, and the page drawn at an address with
// the real router, the real query client and the real English catalog. A test file mocks the client:
// `vi.mock('@orpc/client', async () => (await import('./data-imports-fakes')).orpc)`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, type ComponentType, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Clock } from '../src/views/settings/data-imports/active-run';
import type { ImportStep, StepProps } from '../src/views/settings/data-imports/steps';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Json = Record<string, unknown>;
export type FakeRun = Json & { id: string; kind: string; state: string };
export type FakeProject = Json & { id: string; name: string; state: string; runs: FakeRun[] };

const read = (lang: string) =>
  JSON.parse(readFileSync(join(process.cwd(), `packages/i18n/locales/${lang}.json`), 'utf8'));
export const en = read('en');
export const xb = read('ar-XB');
export const words = en.dataImports;
/** A text of the catalog with its values. */
export const said = (text: string, values: Record<string, string> = {}): string =>
  text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name] ?? '');

/** An id of its own form for the `n`th thing. */
export const idOf = (n: number): string =>
  `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

export const failure = (code: string, data?: unknown) =>
  Object.assign(new Error('words of the server'), { code, data });
export const invalid = (code: string, path = 'name') =>
  failure('VALIDATION', { issues: [{ path, code, message: 'words of the server' }] });
export const conflict = (reason: string) => failure('CONFLICT', { reason });

export const runOf = (n: number, over: Json = {}): FakeRun => ({
  id: idOf(n),
  kind: 'collect',
  state: 'done',
  phase: '',
  done: 0,
  total: 0,
  counts: { objects: {}, totals: [], noHome: { objects: [], columns: [], options: [] } },
  replaced: { count: 0, tables: [] },
  errorCode: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  startedAt: null,
  finishedAt: null,
  undoneByRunId: null,
  ...over,
});
export const projectOf = (n: number, over: Json = {}): FakeProject =>
  ({
    id: idOf(n),
    name: `Import ${n}`,
    state: 'open',
    sourceKind: 'files',
    options: { zone: 'Europe/Stockholm', setsOff: [], onChangedHere: 'skip' },
    planVersion: 0,
    createdAt: '2026-12-19T10:00:00.000Z',
    touchedAt: '2026-12-20T10:00:00.000Z',
    sources: [],
    objects: [],
    runs: [],
    ...over,
  }) as unknown as FakeProject;
export const tableOf = (state = 'ready', key = 'customers') => ({
  key,
  name: key,
  columns: ['Name'],
  rows: 3,
  state,
});

const noPlan = () => ({
  plan: null,
  planVersion: 0,
  tables: [],
  open: [],
  stillToAsk: [],
  checks: [],
  issues: [],
  targets: [],
  needs: { types: 0, fields: 0, options: 0 },
  settled: [],
});

export const meOf = (user = 'u1', over: Json = {}) => ({
  user: { id: user, email: `${user}@b.c`, name: user },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features: ['core', 'intake.core'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});

const NO_COMPANY = {
  entities: [],
  defaultEntityId: null,
  baseCurrency: 'USD',
  currencies: ['USD'],
};
export const COMPANY = {
  entities: [
    {
      id: 'e1',
      code: 'ACME',
      name: 'Acme AB',
      baseCurrency: 'SEK',
      timeZone: 'Asia/Tokyo',
      fiscalYearStartMonth: 1,
      isDefault: true,
      archived: false,
    },
  ],
  defaultEntityId: 'e1',
  baseCurrency: 'SEK',
  currencies: ['SEK'],
};

const fresh = () => ({
  me: meOf() as Json,
  /** The person's own imports, last touched first. */
  projects: [] as FakeProject[],
  /** Runs `projects.get` does not have any more, by the id of their import. */
  olderRuns: {} as Record<string, FakeRun[]>,
  plan: noPlan() as Json,
  money: NO_COMPANY as unknown,
  /** What the next call of a procedure fails with; taken once. */
  refusals: {} as Record<string, unknown>,
  /** What calls of a procedure wait for. */
  holds: {} as Record<string, Promise<void> | undefined>,
  calls: [] as { name: string; input: Json }[],
});
/** The server. `reset()` before each test. */
export const fake = fresh();
export const reset = () => Object.assign(fake, fresh());

export const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
/** The calls about imports and money, which nobody without the feature may cause. */
export const dataCalls = () => fake.calls.filter((c) => c.name !== 'me.get').map((c) => c.name);

/** Calls of a procedure wait until the returned function is called. */
export function hold(name: string): () => void {
  let release = () => {};
  fake.holds[name] = new Promise((resolve) => {
    release = () => {
      delete fake.holds[name];
      resolve();
    };
  });
  return () => release();
}

const isActive = (r: FakeRun) => ['queued', 'running', 'paused'].includes(r.state);

async function answer(name: string, input: Json): Promise<unknown> {
  fake.calls.push({ name, input });
  await new Promise((resolve) => setTimeout(resolve, 0));
  // Who calls has the answer of the server at that time, also when it arrives late.
  const refusal = fake.refusals[name];
  delete fake.refusals[name];
  await fake.holds[name];
  if (refusal) throw refusal;
  if (name === 'me.get') return structuredClone(fake.me);
  if (name === 'money.context') return structuredClone(fake.money);
  const mine = () => {
    const found = fake.projects.find((p) => p.id === input.projectId);
    if (!found) throw failure('NOT_FOUND');
    return found;
  };
  switch (name) {
    case 'intake.projects.list': {
      const listed = fake.projects.filter((p) => p.state !== 'removing');
      const from = Number(input.cursor ?? 0);
      const to = from + Number(input.limit ?? 25);
      return {
        projects: listed.slice(from, to).map((p) => ({
          id: p.id,
          name: p.name,
          state: p.state,
          createdAt: p.createdAt,
          touchedAt: p.touchedAt,
          activeRun: p.runs.find(isActive) ?? null,
          lastRun: p.runs.find((r) => !isActive(r)) ?? null,
        })),
        nextCursor: to < listed.length ? String(to) : null,
      };
    }
    case 'intake.projects.create': {
      const made = projectOf(900 + fake.projects.length, { name: input.name });
      Object.assign(made.options as Json, input.options);
      fake.projects.unshift(made);
      return { projectId: made.id };
    }
    case 'intake.projects.get':
      return structuredClone(mine());
    case 'intake.projects.update': {
      const p = mine();
      if ((input.options || input.state) && p.runs.some(isActive)) throw conflict('run_active');
      if (typeof input.name === 'string') p.name = input.name;
      if (input.state === 'closed') p.state = 'closed';
      Object.assign(p.options as Json, input.options);
      return structuredClone(p);
    }
    case 'intake.projects.remove': {
      const p = mine();
      if (p.runs.some(isActive)) throw conflict('run_active');
      p.state = 'removing';
      return { state: 'removing' };
    }
    case 'intake.plan.get':
      mine();
      return structuredClone(fake.plan);
    case 'intake.collect.start': {
      const run = mine().runs.find((r) => r.state === 'paused');
      if (!run) throw conflict('nothing_to_collect');
      run.state = 'queued';
      return { runId: run.id };
    }
    case 'intake.runs.get':
    case 'intake.runs.cancel': {
      const p = mine();
      const run = [...p.runs, ...(fake.olderRuns[p.id] ?? [])].find((r) => r.id === input.runId);
      if (!run) throw failure('NOT_FOUND');
      // A paused one ends at once, one at work at its next slice.
      if (name === 'intake.runs.cancel' && run.state === 'paused') run.state = 'cancelled';
      return structuredClone(run);
    }
    default:
      throw new Error(`no fake for ${name}`);
  }
}

const client = (path: string[]): unknown =>
  new Proxy(() => {}, {
    apply: (_target, _self, args) => answer(path.join('.'), (args[0] ?? {}) as Json),
    get: (_target, key) =>
      typeof key === 'string' && key !== 'then' ? client([...path, key]) : undefined,
  });
/** What the test file puts in the place of `@orpc/client`. */
export const orpc = { createORPCClient: () => client([]) };

// ---------- a clock and steps ----------

/** Time that moves only by `pass`, and a tab that is hidden and seen by hand. */
export function handClock() {
  let time = 0;
  let visible = true;
  const due = new Map<number, { at: number; run: () => void }>();
  const listeners = new Set<() => void>();
  let ids = 0;
  const clock: Clock = {
    now: () => time,
    after: (ms, run) => {
      const id = ++ids;
      due.set(id, { at: time + ms, run });
      return () => due.delete(id);
    },
    seen: () => visible,
    onSeen: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
  return {
    clock,
    /** How many things wait for their time. */
    waiting: () => due.size,
    listeners: () => listeners.size,
    /** Lets `ms` pass, second by second, with every answer that comes meanwhile. */
    async pass(ms: number) {
      for (const end = time + ms; time < end; ) {
        time += Math.min(1_000, end - time);
        for (const [id, { at, run }] of [...due]) {
          if (at > time) continue;
          due.delete(id);
          await act(async () => run());
        }
        await settle(3);
      }
    },
    async show(isVisible: boolean) {
      visible = isVisible;
      await act(async () => {
        for (const changed of [...listeners]) changed();
      });
      await settle();
    },
  };
}

/** A made-up step: it says what it was given, and keeps it for the test. */
export function stepOf(key: string, over: Partial<ImportStep> & { isReady?: boolean } = {}) {
  const given: StepProps[] = [];
  const Body: ComponentType<StepProps> = (props) => {
    given.push(props);
    return createElement('p', { 'data-body': key }, `body of ${key}, ${props.locked ?? 'free'}`);
  };
  const { isReady = true, ...rest } = over;
  const step: ImportStep = {
    key,
    labelKey: `dataImports:step.${key}`,
    load: async () => ({ default: Body }),
    ready: () => isReady,
    ...rest,
  };
  return { step, given, last: () => given.at(-1) as StepProps };
}

// ---------- the page ----------

let root: Root | undefined;
export let host: HTMLElement;

export async function settle(turns = 8) {
  for (let i = 0; i < turns; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

export async function modules() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const router = await import('@tanstack/react-router');
  const { queryClient, meQuery } = await import('../src/api');
  const { ownWork } = await import('../src/own-api');
  const page = await import('../src/views/settings/data-imports');
  const { Frame } = await import('../src/views/settings/data-imports/Frame');
  const { readAddress } = await import('../src/views/settings/data-imports/queries');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  return {
    ...{ I18nextProvider, i18n, QueryClient, QueryClientProvider, router, queryClient, meQuery },
    ...{ ownWork, page, Frame, readAddress },
  };
}

export const PATH = '/settings/data-imports';

/**
 * Draws the page at `search`. With `steps` or a `clock` the frame gets them, which the page itself
 * leaves at what the app has. `keep`: with what is in the cache already.
 */
export async function mount(
  search = '',
  given: { steps?: readonly ImportStep[]; clock?: Clock; keep?: boolean } = {},
) {
  const m = await modules();
  const { router: r } = m;
  await unmount();
  if (!given.keep) m.queryClient.clear();
  m.queryClient.setQueryData(m.meQuery().queryKey, structuredClone(fake.me) as never);
  window.history.replaceState(null, '', `${PATH}${search}`);
  const { steps, clock } = given;
  function WithSteps() {
    const address = m.readAddress(r.useSearch({ strict: false }));
    const [work] = useState(m.ownWork);
    return createElement(m.Frame, {
      key: address.project,
      projectId: address.project as string,
      address,
      work,
      ...(steps ? { steps } : {}),
      ...(clock ? { clock } : {}),
    });
  }
  const rootRoute = r.createRootRoute({ component: r.Outlet });
  const route = r.createRoute({
    getParentRoute: () => rootRoute,
    path: PATH,
    component: steps || clock ? WithSteps : m.page.DataImportsPage,
  });
  const router = r.createRouter({ routeTree: rootRoute.addChildren([route]) });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      createElement(
        m.I18nextProvider,
        { i18n: m.i18n },
        createElement(
          m.QueryClientProvider,
          { client: new m.QueryClient() },
          createElement(r.RouterProvider, { router: router as never }),
        ),
      ),
    ),
  );
  await settle();
  return { ...m, router };
}

export async function unmount() {
  const old = root;
  root = undefined;
  if (old) await act(async () => old.unmount());
  document.body.innerHTML = '';
}

export const text = () => document.body.textContent ?? '';
export const dialog = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? null;
export function findButton(name: string, within: ParentNode | null = document) {
  return [...(within?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
}
export function button(name: string, within: ParentNode | null = document): HTMLButtonElement {
  const found = findButton(name, within);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
export async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}
export async function type(
  element: HTMLInputElement | HTMLSelectElement | null | undefined,
  value: string,
) {
  if (!element) throw new Error('no field to type into');
  const isSelect = element instanceof HTMLSelectElement;
  const proto = isSelect ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, value);
    element.dispatchEvent(new Event(isSelect ? 'change' : 'input', { bubbles: true }));
  });
}
export const select = (field: string) =>
  document.querySelector<HTMLSelectElement>(`select[data-field="${field}"]`);
export const nameField = () =>
  document.querySelector<HTMLInputElement>('input[name="import-name"]');
export const search = () => Object.fromEntries(new URLSearchParams(window.location.search));
export const pageState = () =>
  host.querySelector('[data-slot="page-state"]')?.getAttribute('data-state');
