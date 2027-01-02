// The table of rights of the workflows on the screens (autobuild/archive/TUI04/steps/TUI04S17.md, QU04.12): for
// every kind of member of `packages/server/test/workflows/rights-table.ts` which entries the menu
// has, which pages open by their address and what each button does, with a fake API that answers
// what the table says the server answers. Then what is tried around them: a second person in the
// same browser, an address of somebody else, texts with markup, and the slow answer of a workspace
// that was left. The real router and the real shell; each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIONS,
  type ActionKey,
  type Elsewhere,
  MEMBERS,
  type MemberKey,
  TABLE,
} from '../../../packages/server/test/workflows/rights-table.ts';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  /** What each call answers, by `group.procedure`; throws to refuse. */
  answers: {} as Record<string, (input: never) => unknown>,
  /** Calls held until the test lets them go, by name. */
  held: {} as Record<string, Promise<void> | undefined>,
  calls: [] as { name: string; input: unknown }[],
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.calls.push({ name, input });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fake.held[name];
    if (name === 'me.get') return structuredClone(fake.me);
    if (name === 'config.resolved') {
      const config = { recordTypes: [], navigation: [], roles: [], heldRoleIds: [], grants: {} };
      return { version: 1, config: { ...config, pages: [] } };
    }
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (name === 'tenants.mine') return [];
    const found = fake.answers[name];
    if (!found) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    return structuredClone(found(input as never));
  };
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      apply: (_t, _this, args) => answer(path.join('.'), args[0]),
      get: (_t, key) =>
        typeof key === 'string' && key !== 'then' ? at([...path, key]) : undefined,
    });
  return at([]);
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const words = en.workflows;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FLOW = uuid(1);
const OPEN_RUN = uuid(101);
const FAILED_RUN = uuid(102);
const HOOK = uuid(201);
const APPROVAL = uuid(301);
const NAME = 'Orders in';
const LEAD = 'Quiet Falcon';
const TITLE = 'Approve the order';
const SECRET = 'whsec_only_once';

// ---------- the members ----------

/** What the table has no screen of the app for: where its screen, or that there is none, is shown. */
const SEEN_ELSEWHERE: Partial<Record<ActionKey, Elsewhere | 'no screen'>> = {
  open: {
    file: 'packages/builder/test/access/access.test.tsx',
    title: 'shows only with the grant config.edit.workflows and the feature workflows.core',
  },
  checkMoved: {
    file: 'packages/builder/test/workflow-editor/hidden-notice.test.tsx',
    title: 'says what the server answers for a body that names something hidden',
  },
  checkRewritten: {
    file: 'packages/builder/test/workflow-editor/hidden-notice.test.tsx',
    title: 'says what the server answers for a body that names something hidden',
  },
  publishCovered: {
    file: 'packages/builder/test/workflow-editor/publish-refusal.test.tsx',
    title: 'is kept by a reload and goes with the next success',
  },
  publishBeyond: {
    file: 'packages/builder/test/workflow-editor/publish-refusal.test.tsx',
    title:
      'says "something you may not see" for the field that is hidden from him, and names the others',
  },
  publishPerson: {
    file: 'packages/builder/test/workflow-editor/publish-refusal.test.tsx',
    title: 'says each missing right in words, by name, and no path, code or id',
  },
  startListed: {
    file: 'packages/runtime/test/render/actions.test.tsx',
    title: 'runWorkflow calls workflows.start with the workflow, the record and a fresh command id',
  },
  startNotListed: {
    file: 'packages/runtime/test/render/actions.test.tsx',
    title: 'runWorkflow shows the error toast for %s',
  },
  startUnreadable: {
    file: 'packages/runtime/test/render/actions.test.tsx',
    title: 'runWorkflow shows the error toast for %s',
  },
  // Notices go by push and by the assistant; the app has no list of them.
  notices: 'no screen',
  propose: {
    file: 'packages/blocks/test/chat/card.test.tsx',
    title: 'names the workflow',
  },
  confirm: {
    file: 'packages/blocks/test/chat/card.test.tsx',
    title: 'has no Confirm for the part of one of which the server left something out',
  },
};
/** Staff have the section "Workflows" of the console's editors, and no page of the workspace. */
const STAFF: Elsewhere = {
  file: 'apps/admin/test/workflow-section.test.tsx',
  title: 'lists the workflows with what starts them, their steps and their state',
};

const KEYS = ['workflows.core', 'workflows.approvals', 'workflows.incoming'] as const;
const EDITS = { 'config.edit.workflows': true };
const PUBLISHES = { ...EDITS, 'config.publish': true };
const ALL = { ...PUBLISHES, customize: true, manageMembers: true };
interface Holds {
  grants: Record<string, boolean>;
  without?: (typeof KEYS)[number];
  support?: true;
}
/** What `me.get` says of each member of the workspace. A preview is a header, so not said there. */
const HOLDS: Partial<Record<MemberKey, Holds>> = {
  admin: { grants: ALL },
  editor: { grants: EDITS },
  publisher: { grants: PUBLISHES },
  conditional: { grants: PUBLISHES },
  asked: { grants: {} },
  plain: { grants: {} },
  other: { grants: ALL },
  support: { grants: PUBLISHES, support: true },
  previewReadOnly: { grants: ALL },
  previewRole: { grants: ALL },
  readOnly: { grants: ALL },
  coreOff: { grants: ALL, without: 'workflows.core' },
  approvalsOff: { grants: ALL, without: 'workflows.approvals' },
  incomingOff: { grants: ALL, without: 'workflows.incoming' },
};
const IN_APP = Object.keys(HOLDS) as MemberKey[];

/** The entries and the number of the table's `me.get`, as the three words after their names. */
function shellOf(member: MemberKey) {
  const { is } = TABLE.me[member] as { is: string };
  const [approvals, workflows, number] = is.split(', ').map((part) => part.split(' ')[1]);
  return { approvals, workflows, number };
}

const LOCKED = {
  key: 'workflows',
  labelKey: 'workflows:menu',
  to: '/module/workflows',
  locked: 'plan',
};
const base = {
  user: { id: 'u1', email: 'a@b.c', name: 'Ada' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null as unknown,
};
function meOf(member: MemberKey, over: Record<string, unknown> = {}) {
  const { grants, without, support } = HOLDS[member] as Holds;
  const { workflows, number } = shellOf(member);
  const me = withShell({
    ...base,
    grants,
    features: ['core', ...KEYS.filter((key) => key !== without)],
    approvals: { open: number === 'none' ? 0 : Number(number) },
    ...(support ? { support: { staffId: 's1', expiresAt: '2027-01-01T00:00:00.000Z' } } : {}),
    ...over,
  });
  if (workflows === 'locked') me.shell.settings.push(LOCKED as never);
  return me;
}
const secondPerson = (member: MemberKey = 'admin') =>
  meOf(member, { user: { id: 'u2', email: 'b@b.c', name: 'Bo' } });

// ---------- what the fake server answers ----------

const refusal = (answer: string) => {
  const [code = '', ...issues] = answer.split(' ');
  return Object.assign(new Error('server words'), {
    code,
    ...(issues.length ? { data: { issues: issues.map((c) => ({ path: 'id', code: c })) } } : {}),
  });
};
const answerIn = (action: ActionKey, member: MemberKey): string => {
  const cell = TABLE[action][member];
  if (!('answer' in cell)) throw new Error(`${action} of ${member} is proven elsewhere`);
  return cell.answer;
};

const server = {
  name: NAME,
  title: TITLE,
  comment: null as string | null,
  /** The runs and the approval name the record. */
  lead: true,
  hooks: [] as { id: string; url: string; createdAt: string; rotatedAt: null; disabled: boolean }[],
};
const urlOf = (id: string) => `https://acme.example.test/api/hooks/${id}`;
const run = (id: string, status: string) => ({
  id,
  workflowId: FLOW,
  workflowName: server.name,
  triggerKind: 'record',
  status,
  depth: 0,
  startedAt: '2026-12-20T10:00:00.000Z',
  finishedAt: status === 'failed' ? '2026-12-20T10:01:00.000Z' : null,
  errorCode: status === 'failed' ? 'forbidden' : null,
  errorStep: null,
  record: server.lead ? { typeId: uuid(50), recordId: uuid(60), label: LEAD } : null,
  startedBy: server.lead ? { id: 'u9', name: 'Grace Saver' } : null,
});
const approval = () => ({
  id: APPROVAL,
  title: server.title,
  createdAt: '2026-12-01T10:00:00.000Z',
  dueAt: null,
  state: 'open',
  workflowName: server.name,
  record: null,
  myDecision: null,
});

/** Whether the table lets the member make an address and renew a secret (`workflowHooks.list`). */
const mayIssueOf = (member: MemberKey): boolean =>
  (TABLE.hooksList[member] as { is?: { mayIssue: boolean } }).is?.mayIssue === true;
/** What gives a secret: its button is there for who may have one. */
const ISSUES: readonly string[] = ['hooksCreate', 'hooksRotate'];

/** The answers as the table has them for `member`: refused with its code, or done. */
function serve(member: MemberKey = 'admin'): void {
  const told = (action: ActionKey) =>
    (TABLE[action][member] as { tells?: readonly string[] }).tells ?? [];
  server.lead = told('runs').includes('lead');
  const as =
    <T,>(action: ActionKey, done: (input: T) => unknown) =>
    (input: T) => {
      const answer = answerIn(action, member);
      if (answer !== 'ok') throw refusal(answer);
      return done(input);
    };
  const runs = () => [run(OPEN_RUN, 'running'), run(FAILED_RUN, 'failed')];
  fake.answers = {
    'workflows.list': as('list', () => ({
      items: told('list').length
        ? [
            {
              id: FLOW,
              key: 'orders',
              name: server.name,
              triggerKind: 'webhook',
              enabled: true,
              runs7d: 2,
              failed7d: 1,
              open: 1,
            },
          ]
        : [],
      usage: {
        month: { runs: 0, calls: 0, skippedLimit: 0, skippedChain: 0 },
        today: { emails: 0 },
        limits: { runsPerMonth: 2000, callsPerMonth: 5000, emailsPerDay: 200, active: 50 },
      },
    })),
    'workflows.runs': as('runs', () => ({
      items: told('runs').length ? runs() : [],
      nextCursor: null,
    })),
    'workflows.runGet': as('runGet', ({ runId }: { runId: string }) => {
      const found = runs().find((r) => r.id === runId);
      if (!found) throw refusal('NOT_FOUND');
      return { run: found, steps: [] };
    }),
    'workflows.cancel': (input: { runId?: string }) =>
      as(input.runId ? 'cancelOne' : 'cancelAll', () => ({ cancelled: 1 }))(input),
    'workflows.retry': as('retry', () => ({ ok: true })),
    'workflowHooks.list': as('hooksList', () => ({
      items: server.hooks,
      mayIssue: mayIssueOf(member),
    })),
    'workflowHooks.create': as('hooksCreate', ({ id }: { id: string }) => ({
      id,
      url: urlOf(id),
      secret: SECRET,
    })),
    'workflowHooks.rotate': as('hooksRotate', () => ({ secret: SECRET })),
    'workflowHooks.remove': as('hooksRemove', () => ({ ok: true })),
    'approvals.list': as('approvalsList', () => {
      const { number } = shellOf(member);
      const items = number === 'none' ? [] : [approval()];
      return { items, nextCursor: null, open: items.length };
    }),
    'approvals.get': as('approvalsGet', ({ id }: { id: string }) => {
      if (id !== APPROVAL) throw refusal('NOT_FOUND');
      const { comment } = server;
      const other = { id: 'u7', name: 'Cy', decidedAt: '2026-12-02T10:00:00.000Z', comment };
      return {
        ...approval(),
        assignees: [
          { id: 'u1', name: 'Ada', decision: null, decidedAt: null, comment: null },
          ...(comment === null ? [] : [{ ...other, decision: 'approve' }]),
        ],
      };
    }),
    'approvals.decide': as('approvalsDecide', () => ({ state: 'approved' })),
    'shell.module': () => ({
      key: 'workflows',
      labelKey: 'workflows:menu',
      aboutKey: 'workflows:about',
      reason: 'plan',
      plans: [],
    }),
  };
}

// ---------- the app ----------

compileAppFirst(
  () => import('../src/screens/settings.workflows.tsx'),
  () => import('../src/screens/settings.workflows.runs.tsx'),
  () => import('../src/screens/approvals.tsx'),
  () => import('../src/screens/approvals.$id.tsx'),
);

let mounted: { root: Root; host: HTMLElement } | null = null;
let host: HTMLElement;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
  server.name = NAME;
  server.title = TITLE;
  server.comment = null;
  server.hooks = [
    {
      id: HOOK,
      url: urlOf(HOOK),
      createdAt: '2026-12-01T10:00:00.000Z',
      rotatedAt: null,
      disabled: false,
    },
  ];
  fake.me = meOf('admin');
  fake.held = {};
  fake.calls = [];
  serve();
});

async function unmount() {
  if (mounted) {
    const { root, host: at } = mounted;
    await act(async () => root.unmount());
    at.remove();
    mounted = null;
  }
  document.body.innerHTML = '';
}
afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** What `find` finds, once it is there; each look has an `act` of its own. */
async function appears<T>(find: () => T | null | undefined | false, what: string): Promise<T> {
  return vi.waitFor(
    async () => {
      await act(() => new Promise((r) => setTimeout(r, 5)));
      const found = find();
      if (found === null || found === undefined || found === false) throw new Error(what);
      return found;
    },
    { timeout: 4_000 },
  );
}
/** Lets what was started go on, where a test then asks that nothing has happened. */
async function settle(n = 10): Promise<void> {
  for (let i = 0; i < n; i++) await act(() => new Promise((r) => setTimeout(r, 5)));
}

async function mountApp(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  queryClient.setDefaultOptions({
    ...queryClient.getDefaultOptions(),
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  return { queryClient, router };
}

const q = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
const action = (name: string) => q<HTMLButtonElement>(`[data-action="${name}"]`);
const said = (text: string) => document.body.textContent?.includes(text) === true;
const notFound = () => host.textContent?.includes(en.shell.notFoundTitle) === true;
const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const ofWorkflows = () => fake.calls.filter((c) => /^(workflow|approvals)/.test(c.name));
const CHANGES = /\.(cancel|retry|create|rotate|remove|decide)$/;
const changes = () => fake.calls.filter((c) => CHANGES.test(c.name));

async function click(element: HTMLElement | null | undefined) {
  if (!element) throw new Error('nothing to click');
  element.focus();
  await act(async () => element.click());
}
async function press(element: Element | null | undefined, key: string) {
  if (!element) throw new Error('nothing to press a key on');
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}
function gate(name: string): () => void {
  let release: () => void = () => {};
  fake.held[name] = new Promise<void>((resolve) => {
    release = resolve;
  });
  return () => release();
}
const signedInHere = (queryClient: Awaited<ReturnType<typeof mountApp>>['queryClient']) =>
  act(async () => {
    queryClient.setQueryData(['me'], fake.me);
  });

/** Each change of the track: its page, what is there first, how it is pressed, what it says. */
interface Change {
  path: string;
  ready: () => unknown;
  go: () => Promise<void>;
  sends: string;
  done: () => unknown;
}
const RUNS = '/settings/workflows/runs';
const ADDRESSES = `/settings/workflows?addresses=${FLOW}`;
const CHANGE = {
  cancelAll: {
    path: '/settings/workflows',
    ready: () => q('[data-slot="workflow-menu"]'),
    go: async () => {
      const menu = q('[data-slot="workflow-menu"]');
      menu?.focus();
      await press(menu, 'Enter');
      await click(await appears(() => action('cancel-all'), 'no menu'));
      await click(await appears(() => action('confirm-cancel'), 'no question'));
    },
    sends: 'workflows.cancel',
    done: () => said(`1 run of ${NAME} cancelled.`),
  },
  cancelOne: {
    path: `${RUNS}?run=${OPEN_RUN}`,
    ready: () => action('cancel-run'),
    go: async () => {
      await click(action('cancel-run'));
      await click(await appears(() => action('confirm-cancel'), 'no question'));
    },
    sends: 'workflows.cancel',
    done: () => said(words.runs.said.done),
  },
  retry: {
    path: `${RUNS}?run=${FAILED_RUN}`,
    ready: () => action('retry'),
    go: () => click(action('retry')),
    sends: 'workflows.retry',
    done: () => said(words.runs.said.again),
  },
  hooksCreate: {
    path: ADDRESSES,
    ready: () => q(`[data-hook="${HOOK}"]`),
    go: () => click(action('new-address')),
    sends: 'workflowHooks.create',
    done: () => q('[data-secret-dialog]'),
  },
  hooksRotate: {
    path: ADDRESSES,
    ready: () => action('rotate'),
    go: async () => {
      await click(action('rotate'));
      await click(await appears(() => action('confirm'), 'no question'));
    },
    sends: 'workflowHooks.rotate',
    done: () => q('[data-secret-dialog]'),
  },
  hooksRemove: {
    path: ADDRESSES,
    ready: () => action('remove'),
    go: async () => {
      await click(action('remove'));
      await click(await appears(() => action('confirm'), 'no question'));
    },
    sends: 'workflowHooks.remove',
    done: () => said(words.addresses.removed),
  },
  approvalsDecide: {
    path: `/approvals/${APPROVAL}`,
    ready: () => action('approve'),
    go: () => click(action('approve')),
    sends: 'approvals.decide',
    done: () => said(words.approvals.done.approve),
  },
} satisfies Partial<Record<ActionKey, Change>>;
type ChangeKey = keyof typeof CHANGE;
const CHANGE_KEYS = Object.keys(CHANGE) as ChangeKey[];
const change = (key: ChangeKey): Change => CHANGE[key];
/** What the page has to show before a button of it can be pressed. */
const readsOf = (key: ChangeKey): ActionKey[] =>
  key === 'approvalsDecide'
    ? ['approvalsGet']
    : key === 'cancelAll'
      ? ['list']
      : key.startsWith('hooks')
        ? ['list', 'hooksList']
        : ['runs', 'runGet'];

/** The text of the catalog for a refusal of the table. */
const TEXT: Record<string, string> = {
  FORBIDDEN: words.callErrors.forbidden,
  NOT_FOUND: words.callErrors.not_found,
  TENANT_READ_ONLY: words.callErrors.tenant_read_only,
};

describe('the table on the screens', () => {
  it('has every member and every action, here or where its screen is tested', () => {
    expect([...IN_APP, 'staffTenant', 'staffTemplate'].sort()).toEqual(Object.keys(MEMBERS).sort());
    // `me` and the reads are what "the menu and the pages" below shows of each member.
    const here = [...CHANGE_KEYS, 'me', 'list', 'runs', 'runGet', 'hooksList'];
    const pages = [...here, 'approvalsList', 'approvalsGet'];
    expect([...pages, ...Object.keys(SEEN_ELSEWHERE)].sort()).toEqual(Object.keys(ACTIONS).sort());
    for (const proof of [STAFF, ...Object.values(SEEN_ELSEWHERE)]) {
      if (proof === 'no screen') continue;
      expect(readFileSync(proof.file, 'utf8')).toContain(`'${proof.title}'`);
    }
  });

  it.each(IN_APP)(
    '%s: the menu and the pages',
    async (member) => {
      fake.me = meOf(member);
      serve(member);
      const shell = shellOf(member);
      const { router } = await mountApp('/settings');
      // Every member has the menu; the list of the settings is there for who has one.
      await appears(() => host.querySelector('main')?.textContent, 'no page');
      await settle(20);
      const approvals = host.querySelector('a[href="/approvals"]');
      expect(approvals !== null, 'the entry "Approvals"').toBe(shell.approvals === 'open');
      const count = shell.number === 'none' ? null : `${shell.number} approvals waiting`;
      if (count) expect(approvals?.closest('li')?.textContent).toContain(count);
      else expect(said('waiting')).toBe(false);
      const settings = host.querySelector('a[href="/settings/workflows"]');
      expect(settings !== null, 'the entry "Workflows"').toBe(shell.workflows === 'open');
      const locked = host.querySelector('a[href="/module/workflows"]');
      expect(locked !== null, 'the locked entry').toBe(shell.workflows === 'locked');
      expect(ofWorkflows(), 'asked before a page of them is open').toEqual([]);

      const go = async (path: string) => {
        fake.calls = [];
        await act(async () => router.history.push(path));
      };
      const names = [NAME, LEAD, 'Grace Saver', TITLE, '/api/hooks/'];
      const nothing = () => {
        for (const name of names) expect(said(name), name).toBe(false);
      };

      // The settings page, the runs and one run, the addresses.
      const page = shell.workflows === 'open';
      for (const path of ['/settings/workflows', RUNS, `${RUNS}?run=${OPEN_RUN}`, ADDRESSES]) {
        await go(path);
        if (page) continue;
        if (shell.workflows === 'locked' && path === '/settings/workflows') {
          // It names what the module is, never what is in it.
          await appears(() => q('[data-slot="module-page"]'), 'no page of the module');
        } else if (shell.workflows === 'none') await appears(notFound, `${path} is there`);
        await settle();
        nothing();
        expect(ofWorkflows(), path).toEqual([]);
      }
      if (page) {
        await go('/settings/workflows');
        await appears(() => q('[data-slot="workflows-page"]'), 'no page');
        const named = member !== 'other';
        await appears(() => said(named ? NAME : words.settings.list.empty), 'no list');
        expect(q('[data-slot="workflow-menu"]') !== null).toBe(named);

        await go(RUNS);
        await appears(() => (named ? q('[data-run]') : said(words.runs.none)), 'no runs');
        expect([said(LEAD), said('Grace Saver')]).toEqual([server.lead, server.lead]);

        await go(`${RUNS}?run=${OPEN_RUN}`);
        if (named) await appears(() => action('cancel-run'), 'no button to cancel');
        else await appears(() => said(words.runs.gone), 'does not say that it is gone');
        expect(action('cancel-run') !== null).toBe(named);

        await go(ADDRESSES);
        if (!named) await appears(() => said(words.addresses.gone), 'not gone');
        else if (member === 'incomingOff') {
          await appears(() => said(words.addresses.off), 'does not say that it is off');
          expect(made('workflowHooks.list')).toEqual([]);
          expect(action('new-address')).toBeNull();
        } else {
          await appears(() => q(`[data-hook="${HOOK}"]`), 'no address');
          const may = mayIssueOf(member);
          expect([action('new-address') !== null, action('rotate') !== null]).toEqual([may, may]);
          expect(said(words.addresses.notYours)).toBe(!may);
          expect(action('remove')).not.toBeNull();
        }
        if (!named) nothing();
      }

      // The approvals and one of them.
      await go('/approvals');
      if (shell.approvals === 'none') await appears(notFound, 'the page is there');
      else {
        const asked = shell.number !== 'none';
        await appears(() => said(asked ? TITLE : words.approvals.empty.open), 'no list of them');
        expect(q('[data-approval]') !== null).toBe(asked);
      }
      await go(`/approvals/${APPROVAL}`);
      if (answerIn('approvalsGet', member) === 'ok') {
        await appears(() => action('approve'), 'no buttons');
        expect(action('reject')).not.toBeNull();
      } else {
        await appears(notFound, 'the approval is there');
        await settle();
        expect([action('approve'), action('reject')]).toEqual([null, null]);
        expect(said(TITLE)).toBe(false);
      }
      expect(changes()).toEqual([]);
    },
    20_000,
  );

  // Each button for each member that has it on his page: done, or refused with a text.
  const pressed = CHANGE_KEYS.flatMap((key) =>
    IN_APP.filter(
      (member) =>
        readsOf(key).every((read) => answerIn(read, member) === 'ok') &&
        member !== 'other' &&
        (!ISSUES.includes(key) || mayIssueOf(member)),
    ).map((member) => [key, member] as const),
  );
  it.each(pressed)('%s: %s', async (key, member) => {
    fake.me = meOf(member);
    serve(member);
    const { path, ready, go, sends, done } = change(key);
    await mountApp(path);
    await appears(ready, 'no button');
    await go();
    const answer = answerIn(key, member);
    if (answer === 'ok') await appears(done, 'does not say that it is done');
    else {
      await appears(() => said(TEXT[answer] as string), 'the refusal is not said');
      expect(done()).toBeFalsy();
    }
    expect(said('server words')).toBe(false);
    expect(made(sends)).toHaveLength(1);
  });

  // A button that stands there by mistake, because the right went or the thing is not theirs.
  const mistaken = CHANGE_KEYS.flatMap((key) => {
    const answers = IN_APP.map((member) => answerIn(key, member)).filter((a) => a !== 'ok');
    return [...new Set(answers)].map((answer) => [key, answer] as const);
  });
  it.each(mistaken)('%s pressed by mistake is refused in words: %s', async (key, answer) => {
    if (key === 'approvalsDecide') {
      fake.me = meOf('asked');
      serve('asked');
    }
    const { path, ready, go, sends, done } = change(key);
    fake.answers[sends] = () => {
      throw refusal(answer);
    };
    await mountApp(path);
    await appears(ready, 'no button');
    await go();
    // An approval that is not his is a page that is not there.
    if (key === 'approvalsDecide' && answer === 'NOT_FOUND') await appears(notFound, 'still there');
    else await appears(() => said(TEXT[answer] as string), 'the refusal is not said');
    expect(said('server words')).toBe(false);
    expect(done()).toBeFalsy();
  });
});

describe('a second person signs in in the same browser', () => {
  const open = async (key: ChangeKey) => {
    const member = key === 'approvalsDecide' ? 'asked' : 'admin';
    fake.me = meOf(member);
    serve(member);
    const app = await mountApp(change(key).path);
    await appears(change(key).ready, 'no button');
    return { ...app, second: secondPerson(member) };
  };

  it.each(CHANGE_KEYS)('%s: in another tab before the press, so nothing is sent', async (key) => {
    const { second } = await open(key);
    // Nothing has told this page yet: it hears of him by asking.
    fake.me = second;
    fake.calls = [];
    await change(key).go();
    await appears(() => made('me.get').length > 0, 'does not ask who is signed in');
    await settle(20);
    expect(changes()).toEqual([]);
    expect(change(key).done()).toBeFalsy();
    for (const text of Object.values(TEXT)) expect(said(text)).toBe(false);
    expect(said(words.callErrors.generic)).toBe(false);
  });

  it.each(CHANGE_KEYS)('%s: before the answer, so nothing is said to him', async (key) => {
    const { queryClient, second } = await open(key);
    const release = gate(change(key).sends);
    await change(key).go();
    await appears(() => changes().length === 1, 'not sent');
    fake.me = second;
    await signedInHere(queryClient);
    await settle(20);
    const before = fake.calls.length;
    release();
    await settle(20);
    expect(fake.calls.slice(before)).toEqual([]);
    expect(change(key).done()).toBeFalsy();
    expect(said(SECRET)).toBe(false);
    expect(said(words.callErrors.generic)).toBe(false);
  });

  it('does not send again for him what got no answer', async () => {
    const { second } = await open('approvalsDecide');
    fake.answers['approvals.decide'] = () => {
      throw new TypeError('Failed to fetch');
    };
    await click(action('approve'));
    await appears(() => said(words.callErrors.generic), 'the failure is not said');
    fake.me = second;
    fake.calls = [];
    await click(action('approve'));
    await settle(20);
    expect(made('approvals.decide')).toEqual([]);
  });

  it('sends the same command when only the question who it is got no answer', async () => {
    await open('approvalsDecide');
    const me = fake.me;
    fake.held['me.get'] = Promise.reject(new TypeError('Failed to fetch'));
    fake.held['me.get'].catch(() => {});
    await click(action('approve'));
    await appears(() => said(words.callErrors.generic), 'the failure is not said');
    expect(made('approvals.decide')).toEqual([]);
    fake.held = {};
    fake.me = me;
    await click(action('approve'));
    await appears(change('approvalsDecide').done, 'not decided');
    expect(made('approvals.decide')).toHaveLength(1);
  });
});

describe('an address of somebody else', () => {
  it.each([
    [`${RUNS}?run=${uuid(999)}`, words.runs.gone],
    [`/settings/workflows?addresses=${uuid(999)}`, words.addresses.gone],
  ])('%s says that it is not there, and names nothing of it', async (path, text) => {
    await mountApp(path);
    await appears(() => said(text), 'does not say so');
    await settle();
    expect(made('workflowHooks.list')).toEqual([]);
    expect([action('cancel-run'), action('retry'), action('new-address')]).toEqual([
      null,
      null,
      null,
    ]);
    expect(said(uuid(999))).toBe(false);
  });

  it('is the not-found page, and asks nothing, for a member without the right', async () => {
    fake.me = meOf('plain');
    serve('plain');
    for (const path of [`${RUNS}?run=${OPEN_RUN}`, ADDRESSES]) {
      await mountApp(path);
      await appears(notFound, 'the page is there');
      await settle();
      expect(ofWorkflows()).toEqual([]);
      await unmount();
      vi.resetModules();
    }
  });
});

describe('texts of other people', () => {
  const MARKUP = '<img src=x onerror="window.hit=1"><b>bold</b> {{name}} $t(common:close)';

  it('stay texts: the name of a workflow, on every page of the app', async () => {
    server.name = MARKUP;
    server.title = MARKUP;
    server.comment = MARKUP;
    fake.me = meOf('admin', { approvals: { open: 1 } });
    // One who was asked and may see the runs as well.
    fake.answers['approvals.get'] = () => ({
      ...approval(),
      assignees: [
        { id: 'u1', name: 'Ada', decision: null, decidedAt: null, comment: null },
        {
          id: 'u7',
          name: MARKUP,
          decision: 'approve',
          decidedAt: '2026-12-02T10:00:00.000Z',
          comment: MARKUP,
        },
      ],
    });
    fake.answers['approvals.list'] = () => ({ items: [approval()], nextCursor: null, open: 1 });
    const { router } = await mountApp('/settings/workflows');
    for (const path of [
      '/settings/workflows',
      ADDRESSES,
      RUNS,
      `${RUNS}?run=${OPEN_RUN}`,
      '/approvals',
      `/approvals/${APPROVAL}`,
    ]) {
      await act(async () => router.history.push(path));
      await appears(() => said(MARKUP), `${path} does not show it as it is`);
      expect(q('img[src="x"]'), path).toBeNull();
      expect([...document.querySelectorAll('b')].map((b) => b.textContent)).not.toContain('bold');
    }
    expect((window as { hit?: number }).hit).toBeUndefined();
  });

  it('takes a comment of 1,000 characters outside the BMP whole, and one more not', async () => {
    fake.me = meOf('asked');
    serve('asked');
    await mountApp(`/approvals/${APPROVAL}`);
    const field = await appears(
      () => q<HTMLTextAreaElement>('textarea[name="comment"]'),
      'no comment field',
    );
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    const type = (value: string) =>
      act(async () => {
        set?.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const comment = `<b>${'𐐷'.repeat(996)}`;
    expect([...comment]).toHaveLength(999);
    await type(`${comment}𐐷𐐷`);
    await click(action('approve'));
    await settle();
    expect(made('approvals.decide')).toEqual([]);
    await type(`${comment}𐐷`);
    await click(action('approve'));
    await appears(change('approvalsDecide').done, 'not decided');
    expect(made('approvals.decide')).toMatchObject([{ comment: `${comment}𐐷` }]);
  });
});

describe('what is asked beside them', () => {
  it('another page of the app asks nothing of the workflows and the approvals', async () => {
    fake.me = meOf('admin', { approvals: { open: 2 } });
    await mountApp('/settings');
    await appears(() => said('2 approvals waiting'), 'no number at the entry');
    await settle(20);
    expect(ofWorkflows()).toEqual([]);
    const names = fake.calls.map((c) => c.name).sort();
    await unmount();
    vi.resetModules();
    // The same requests as in a workspace that has none of it.
    fake.calls = [];
    fake.me = withShell({ ...base, grants: ALL, features: ['core'] });
    await mountApp('/settings');
    await appears(() => host.querySelector('a[href="/settings/members"]'), 'no settings');
    await settle(20);
    expect(fake.calls.map((c) => c.name).sort()).toEqual(names);
  });

  it.each([
    ['workflows.list', '/settings/workflows'],
    ['workflows.runs', RUNS],
    ['approvals.list', '/approvals'],
  ])('a slow %s of the workspace that was left draws nothing in the next', async (name, path) => {
    fake.me = meOf('admin', { approvals: { open: 1 } });
    fake.answers['approvals.list'] = () => ({ items: [approval()], nextCursor: null, open: 1 });
    const release = gate(name);
    const { queryClient } = await mountApp(path);
    await appears(() => made(name).length > 0, 'not asked');
    // The same person in the next workspace, where none of it is.
    fake.me = withShell({
      ...base,
      tenant: { id: 't2', name: 'Next', subdomain: 'next' },
      grants: {},
      features: ['core'],
    });
    await signedInHere(queryClient);
    await settle(20);
    release();
    await settle(20);
    for (const text of [NAME, LEAD, TITLE]) expect(said(text), text).toBe(false);
  });
});
