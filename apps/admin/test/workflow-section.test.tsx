// The section "Workflows" of the builder in the two staff editors (track TUI04, S15): a template
// (`/templates/<id>/edit`) and a customer's configuration tab. Staff have no `workflows.check`, no
// `connections` and no other call of a customer's API: the browser checks, and what is stored of a
// connection stays. The pages and the app's own API client are real; only the part that sends is a
// fake, which keeps the draft with the real `applyOps` and answers nothing outside the staff API.
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  FEATURE_KEYS,
} from '@erp/config';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessProblems,
  button,
  click,
  dialog,
  field,
  i18n,
  mount,
  press,
  type,
} from './staff-page';

const link = vi.hoisted(() => ({
  /** Every request, in order. */
  sent: [] as { path: string; input: unknown }[],
  answer: null as ((path: string, input: unknown) => unknown) | null,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown): Promise<unknown> {
      const name = path.join('.');
      link.sent.push({ path: name, input });
      return structuredClone(link.answer?.(name, input));
    }
  },
}));

// Compiled before the first case, each in the time of a hook and not in that of a case.
const parts: (() => Promise<unknown>)[] = [
  () => import('@erp/builder'),
  () => import('../../../packages/builder/src/workflow-editor/Workflows.tsx'),
  () => import('../../../packages/builder/src/workflow-editor/browser-check.ts'),
  () => import('../../../packages/builder/src/workflow-editor/steps/CallConnector.tsx'),
  () => import('../src/routes/templates/edit'),
  () => import('../src/views/tenants/configuration'),
];
for (const part of parts) {
  beforeAll(async () => {
    await part();
  });
}

const id = (n: number) => `0190f400-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const TENANT = id(2);
const DEAL = id(10);
const TITLE = id(11);
const STAGE = id(12);
const SALES = id(20);
const TELL = id(31);
const CALL = id(32);
const IF = id(41);
const WAIT = id(42);
const ASK = id(43);
const CONNECTION = id(50);

const object = (oid: string, kind: string, key: string, body: object) => ({
  id: oid,
  kind,
  key,
  rev: 1,
  body,
});
const en = (value: string) => ({ en: value });
const textField = (fid: string, key: string, name: string, order: number) =>
  object(fid, 'field', key, { typeId: DEAL, type: 'text', name: en(name), order });
const asSales = { kind: 'role', roleId: SALES };

const DOC = {
  schemaVersion: 1,
  objects: [
    object(DEAL, 'record_type', 'deal', {
      name: en('Deal'),
      pluralName: en('Deals'),
      storage: 'json',
      labelFieldId: TITLE,
    }),
    textField(TITLE, 'title', 'Title', 10),
    textField(STAGE, 'stage', 'Stage', 20),
    object(SALES, 'role', 'sales', { name: en('Sales'), grants: {}, rules: {} }),
    object(TELL, 'workflow', 'tell', {
      name: en('Tell sales'),
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE] },
      runAs: asSales,
      start: IF,
      steps: [
        // biome-ignore lint/suspicious/noThenProperty: `then` is the condition's lane member of the format
        { id: IF, type: 'condition', when: { formula: 'nothing = "won"' }, then: WAIT },
        { id: WAIT, type: 'wait', hours: 2 },
      ],
    }),
    object(CALL, 'workflow', 'call', {
      name: en('Ask the shop'),
      enabled: false,
      trigger: { kind: 'button', typeId: DEAL },
      runAs: { kind: 'trigger' },
      start: ASK,
      steps: [
        {
          id: ASK,
          type: 'callConnector',
          connectionId: CONNECTION,
          operation: 'request',
          input: { method: en('GET') },
        },
      ],
    }),
  ],
} as unknown as ConfigDoc;
const NOTHING: ConfigDoc = { schemaVersion: 1, objects: [] };
const LAYERS: ConfigLayer[] = [{ templateId: TEMPLATE, version: 1, doc: DOC }];

/** The draft as the staff API holds it, and the operations it was given. */
let draft: { open: boolean; rev: number; doc: ConfigDoc };
let given: DraftOp[][];

const STAFF = { staffId: 's1', roleKey: 'owner', permissions: ['templates.write', 'config.edit'] };

/** What both apis answer alike; anything that is not of the staff API has no answer. */
function shared(path: string): unknown {
  if (path === 'staff.me') return STAFF;
  throw new Error(`not asked for: ${path}`);
}

const EDITORS = [
  {
    name: 'a template',
    api: ['staff', 'templates'],
    apply: 'templates.draftApply',
    /** What a key made here begins with. */
    prefix: '',
    start: { open: false, rev: 0, doc: DOC },
    answer(path: string, input: unknown): unknown {
      const state = () => ({
        templateId: TEMPLATE,
        version: 2,
        baseVersion: 1,
        open: draft.open,
        doc: draft.doc,
        issues: [],
      });
      if (path === 'templates.get') return { id: TEMPLATE, key: 'crm', name: 'CRM' };
      if (path === 'templates.draftGet') return state();
      if (path === 'templates.draftApply') {
        const { ops } = input as { ops: DraftOp[] };
        given.push(ops);
        const doc = applyOps({ owner: 'template', layers: [], base: DOC, doc: draft.doc }, ops);
        draft = { open: true, rev: 0, doc };
        return state();
      }
      return shared(path);
    },
    async page() {
      const { EditPage } = await import('../src/routes/templates/edit');
      const router = createRouter({
        routeTree: createRootRoute({ component: () => <EditPage templateId={TEMPLATE} /> }),
        history: createMemoryHistory({ initialEntries: ['/'] }),
      });
      return <RouterProvider router={router as never} />;
    },
  },
  {
    name: "a customer's configuration",
    api: ['staff', 'tenantConfig', 'overrides', 'tenants'],
    apply: 'tenantConfig.draftApply',
    prefix: 'x_',
    start: { open: false, rev: 0, doc: NOTHING },
    answer(path: string, input: unknown): unknown {
      const state = () => ({ ...draft, baseVersion: 1, issues: [] });
      if (path === 'tenantConfig.draftGet') return { draft: state(), layers: LAYERS };
      if (path === 'tenantConfig.draftApply') {
        const { ops, expectedRev } = input as { ops: DraftOp[]; expectedRev: number };
        expect(expectedRev).toBe(draft.rev);
        given.push(ops);
        const doc = applyOps(
          { owner: 'tenant', layers: LAYERS, base: NOTHING, doc: draft.doc },
          ops,
        );
        draft = { open: true, rev: draft.rev + 1, doc };
        return state();
      }
      if (path === 'overrides.get') {
        return { features: FEATURE_KEYS.map((key) => ({ key, enabled: true })) };
      }
      if (path === 'tenants.get') return { id: TENANT, name: 'Globex', subdomain: 'globex' };
      return shared(path);
    },
    async page() {
      const { ConfigurationTab } = await import('../src/views/tenants/configuration');
      return <ConfigurationTab tenantId={TENANT} canEdit canUpgrade={false} />;
    },
  },
];

let page: Awaited<ReturnType<typeof mount>> | null = null;
const fetched = vi.fn();
beforeEach(() => {
  link.sent = [];
  given = [];
  fetched.mockReset();
  vi.stubGlobal('fetch', fetched);
});
afterEach(async () => {
  await page?.unmount();
  page = null;
  link.answer = null;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

/** What `find` finds, once it is there; each look has an `act` of its own. */
async function appears<T>(find: () => T | null | undefined | false, what: string): Promise<T> {
  return vi.waitFor(
    async () => {
      await act(() => new Promise((r) => setTimeout(r, 5)));
      const found = find();
      if (!found) throw new Error(what);
      return found;
    },
    { timeout: 4_000 },
  );
}
const slot = (name: string, root: ParentNode = document) =>
  root.querySelector<HTMLElement>(`[data-slot="${name}"]`);
const rowOf = (key: string) =>
  document.querySelector<HTMLElement>(`tr[data-workflow-key="${key}"]`);
const words = (key: string) => i18n.t(`workflowEditor:${key}` as never) as string;

describe.each(EDITORS)('the section "Workflows" in $name', (editor) => {
  beforeEach(() => {
    draft = { ...editor.start };
    link.answer = (path, input) => editor.answer(path, input);
  });

  /** The page with the section open. */
  async function open(): Promise<HTMLElement> {
    page = await mount(await editor.page());
    const { host } = page;
    const tab = await appears(
      () => [...host.querySelectorAll('nav button')].find((b) => b.textContent === 'Workflows'),
      'no section Workflows',
    );
    await click(tab as HTMLElement);
    return appears(() => slot('workflows', host), 'no list of workflows');
  }

  /** The page of a workflow, from its row's menu. */
  async function openWorkflow(key: string): Promise<HTMLElement> {
    await open();
    const row = await appears(() => rowOf(key), `no row ${key}`);
    slot('workflow-menu', row)?.focus();
    await press('Enter');
    const item = await appears(
      () =>
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
          (el) => el.textContent === words('list.open'),
        ),
      'no menu',
    );
    await click(item);
    return appears(() => slot('workflow-tree'), 'no steps');
  }

  /** Only the staff API was called, and nothing past its client. */
  function onlyStaffApi(): void {
    const groups = new Set(link.sent.map(({ path }) => path.split('.')[0]));
    expect([...groups].filter((group) => !editor.api.includes(group as string))).toEqual([]);
    expect(link.sent.length).toBeGreaterThan(0);
    expect(fetched).not.toHaveBeenCalled();
  }

  it('lists the workflows with what starts them, their steps and their state', async () => {
    const list = await open();
    const cells = (key: string) =>
      [...(rowOf(key)?.querySelectorAll('td') ?? [])].slice(0, 4).map((c) => c.textContent);
    await appears(() => rowOf('tell'), 'no rows');
    // Nothing is hidden from staff: the record type and the field have their names.
    expect(cells('tell')).toEqual([
      'Tell sales',
      'When any Deal is changed (Stage)',
      '2',
      words('list.on'),
    ]);
    expect(cells('call')).toEqual(['Ask the shop', 'Button on Deal', '1', words('list.off')]);
    expect(slot('workflows-read-only')).toBeNull();
    expect(accessProblems(list)).toEqual([]);
    onlyStaffApi();
  });

  it(`makes a workflow whose key begins with "${editor.prefix}"`, async () => {
    const list = await open();
    await click(button(list, words('new.button')));
    const form = await appears(() => slot('workflow-form'), 'no form');
    await click(form.querySelector<HTMLElement>('input[value="button"]') as HTMLElement);
    const name = form.querySelector<HTMLInputElement>('[data-slot="localized-row"] input');
    await type(name as HTMLInputElement, 'Check a deal');
    await click(button(dialog(), words('new.create')));
    await appears(() => slot('workflow-page')?.dataset.workflowKey, 'the page did not open');
    const key = `${editor.prefix}check_a_deal`;
    expect(slot('workflow-page')?.dataset.workflowKey).toBe(key);
    expect(given).toEqual([
      [
        expect.objectContaining({
          op: 'add',
          object: expect.objectContaining({
            kind: 'workflow',
            key,
            body: expect.objectContaining({ enabled: false, steps: [] }),
          }),
        }),
      ],
    ]);
    expect(link.sent.filter(({ path }) => path === editor.apply)).toHaveLength(1);
    expect(draft.doc.objects.some((o) => o.key === key)).toBe(true);
    onlyStaffApi();
  });

  it('draws the steps with a problem that the check in the browser found', async () => {
    const tree = await openWorkflow('tell');
    const problem = await appears(() => slot('step-issues', tree), 'no problem at a step');
    expect(problem.closest('li[data-step]')?.getAttribute('data-step')).toBe(IF);
    expect([...problem.querySelectorAll('li')].map((li) => li.dataset.code)).toEqual([
      'unknown_name',
    ]);
    expect(problem.textContent).toContain('nothing');
    // The step under "If true" is there and has none.
    const wait = tree.querySelector<HTMLElement>(`li[data-step="${WAIT}"]`) as HTMLElement;
    expect(slot('step-lane', tree)?.textContent).toContain(words('tree.lane.then'));
    expect(slot('step-issues', wait)).toBeNull();
    expect(slot('check-failed')).toBeNull();
    expect(given).toEqual([]);
    onlyStaffApi();
  });

  it('keeps the call of a connected system, says why nothing can be chosen, and asks nobody', async () => {
    const tree = await openWorkflow('call');
    await click(slot('step-open', tree) as HTMLElement);
    const off = await appears(() => slot('connections-off'), 'nothing is said of the connections');
    // True of a template and of a customer's workspace alike.
    expect(off.textContent).toBe(words('steps.callConnector.off.template'));
    expect(off.textContent).not.toMatch(/template/i);
    expect(slot('stored-call')?.textContent).toContain(CONNECTION);
    expect(slot('stored-call')?.textContent).toContain('request');
    // Nothing was changed: the drawer closes without a question and nothing was sent.
    await click(slot('drawer-cancel') as HTMLElement);
    await appears(() => !slot('editor-drawer'), 'the drawer stays');
    expect(given).toEqual([]);
    onlyStaffApi();
  });
});
