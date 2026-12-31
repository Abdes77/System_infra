// The proposed page in the preview and the one way a proposal reaches the draft: the person's own
// press on "Apply to the draft". The builder is mounted whole. Its client and the preview's are the
// app's real oRPC clients with only their link faked; behind the link stands one stored draft with
// revisions, changed by the real `applyOps`. Every write of every test is counted.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  resolveConfig,
} from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftState,
  type PreviewApi,
  tenantSource,
} from '../../src';
import { raiseOps } from '../../src/assist/raise-ops.ts';
import { i18n as english } from '../forms/helpers.tsx';

const arabic = await initI18n({
  lang: 'ar-XB',
  fetcher: async () => ({
    ok: true,
    json: async () => JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8')),
  }),
});
type I18n = typeof english;

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [DEALS, HOME, NEW_PAGE, NEW_PAGE_2] = [id(1), id(2), id(3), id(4)];
const [NAV, NAV_HOME, TYPE, NAME, AMOUNT, NEW_FIELD] = [id(5), id(6), id(7), id(8), id(9), id(10)];
const [SALES, OFFICE, VIEW, THEME, TOTAL] = [id(11), id(12), id(13), id(14), id(15)];
const [ROOT, HELLO, TABLE] = [id(20), id(21), id(22)];
const FEATURES = [
  'core',
  'builder',
  'ai.builder',
  'views.core',
  'workflows.core',
  'builder.theme',
  'builder.role_preview',
];

const words = (nodeId: string, value: string, more: object = {}) => ({
  id: nodeId,
  type: 'text',
  v: 1,
  settings: { text: { en: value } },
  ...more,
});
const list = (nodeId: string, settings: object, v = 1) => ({
  id: nodeId,
  type: 'list',
  v,
  settings: { typeId: TYPE, ...settings },
});
const TABS = { variable: 'tab', tabs: [{ id: 'a', label: { en: 'A' } }] };
/** Blocks one under the other, in the slot of a tab. */
const stack = (nodeId: string, ...children: object[]) => ({
  id: nodeId,
  type: 'tabs',
  v: 1,
  settings: TABS,
  slots: { a: children },
});
const pageOf = (title: string, root: object, more: object = {}) => ({
  title: { en: title },
  params: [],
  vars: [{ name: 'tab', type: 'text', initial: 'a' }],
  root,
  ...more,
});
const object = (objectId: string, kind: string, key: string, body: object) => ({
  id: objectId,
  kind,
  key,
  rev: 1,
  body,
});
const allow = { allow: true };
const rules = { [TYPE]: { read: allow, create: allow, update: allow, delete: allow } };
const grants = Object.fromEntries(Object.keys(allGrants()).map((key) => [key, true]));
const dealsBody = pageOf(
  'Deals',
  stack(ROOT, words(HELLO, 'All deals'), list(TABLE, { columns: [{ field: NAME }] })),
  { roles: [SALES] },
);
const nameField = { typeId: TYPE, type: 'text', name: { en: 'Name' }, order: 1 };

interface Role {
  publishes?: boolean;
  /** The amount is hidden from the person. */
  hides?: boolean;
}
const layerOf = ({ publishes = true, hides = false }: Role): ConfigLayer =>
  ({
    templateId: id(90),
    version: 1,
    doc: {
      schemaVersion: 1,
      objects: [
        object(TYPE, 'record_type', 'deal', {
          name: { en: 'Deal' },
          pluralName: { en: 'Deals' },
          storage: 'json',
        }),
        object(NAME, 'field', 'name', nameField),
        object(AMOUNT, 'field', 'amount', {
          ...nameField,
          type: 'number',
          name: { en: 'Amount' },
          tags: ['secret'],
        }),
        object(DEALS, 'page', 'deals', dealsBody),
        object(HOME, 'page', 'home', pageOf('Welcome', words(id(30), 'Good morning'))),
        object(NAV_HOME, 'nav_item', 'home_item', {
          label: { en: 'Home' },
          order: 1,
          pageId: HOME,
        }),
        object(NAV, 'nav_item', 'deals_item', { label: { en: 'Deals' }, order: 2, pageId: DEALS }),
        object(SALES, 'role', 'sales', {
          name: { en: 'Sales people' },
          // `customize` implies `config.publish`.
          grants: { ...grants, customize: publishes, 'config.publish': publishes },
          rules: hides ? { [TYPE]: { ...rules[TYPE], fields: { [AMOUNT]: 'hidden' } } } : rules,
        }),
        object(OFFICE, 'role', 'office', { name: { en: 'Office' }, grants: {}, rules: {} }),
      ],
    },
  }) as unknown as ConfigLayer;

const registry = createRegistry();
registerStandardBlocks(registry);

const empty: ConfigDoc = { schemaVersion: 1, objects: [] };
const after = (layer: ConfigLayer, doc: ConfigDoc, ops: unknown[]): ConfigDoc =>
  applyOps({ owner: 'tenant', layers: [layer], base: empty, doc }, ops as DraftOp[]);

const refusal = (code: string, data: object = {}) =>
  Object.assign(new Error(code), { code, status: 400, defined: true, data });

interface Call {
  name: string;
  input: Record<string, unknown>;
}

/** One stored draft behind both clients, and what each client asked. */
function server(role: Role = {}) {
  const layer = layerOf(role);
  const s = {
    layer,
    rev: 1,
    doc: empty,
    features: FEATURES,
    me: { id: 'user-a', down: false },
    calls: [] as Call[],
    preview: [] as Call[],
    /** What the next `propose` answers beside the operations. */
    next: { ops: [] as unknown[], summary: 'I did it.', issues: [] as unknown[] },
    /** Runs before a write does anything. */
    beforeApply: async () => {},
    /** Runs after a write is stored, before its answer. */
    afterApply: async () => {},
    /** Runs before the draft is read. */
    beforeLoad: async () => {},
    /** Runs before `me.get` answers. */
    beforeMe: async () => {},
    /** Another window or another person changes the draft. */
    elsewhere(title = 'Elsewhere') {
      const body = { ...dealsBody, title: { en: title } };
      s.doc = after(layer, s.doc, [{ op: 'update', id: DEALS, body }]);
      s.rev += 1;
    },
    writes: () => s.calls.filter((c) => c.name === 'builder.draftApply'),
    asked: () => s.calls.filter((c) => c.name === 'aiBuilder.propose'),
  };
  const draft = () => ({
    open: s.rev > 1,
    baseVersion: 1,
    rev: s.rev,
    doc: structuredClone(s.doc),
    issues: [],
  });
  const whoAmI = async () => {
    await s.beforeMe();
    if (s.me.down) throw new TypeError('Failed to fetch');
    return {
      user: { id: s.me.id, name: s.me.id, email: `${s.me.id}@example.test` },
      tenant: { id: 't', name: 'T', subdomain: 't' },
      roles: [],
      grants: { ...allGrants(), 'config.publish': role.publishes ?? true },
      features: s.features,
      permissionsVersion: 1,
      configVersion: 1,
      billingAlert: null,
      locked: false,
      support: null,
    };
  };
  const answer = async (name: string, input: Record<string, unknown>): Promise<unknown> => {
    s.calls.push({ name, input: structuredClone(input) });
    if (name === 'me.get') return whoAmI();
    if (name === 'builder.draftGet') {
      await s.beforeLoad();
      return { draft: draft(), layers: [layer] };
    }
    if (name === 'builder.draftApply') {
      await s.beforeApply();
      if (input.expectedRev !== s.rev) throw refusal('CONFLICT', { reason: 'draft_rev' });
      s.doc = after(layer, s.doc, input.ops as unknown[]);
      s.rev += 1;
      await s.afterApply();
      return draft();
    }
    if (name === 'aiBuilder.propose') {
      if (input.draftRev !== s.rev) throw refusal('CONFLICT', { reason: 'draft_rev' });
      return structuredClone({
        ...s.next,
        doc: s.next.ops.length > 0 ? after(layer, s.doc, s.next.ops) : s.doc,
      });
    }
    if (name === 'builder.draftDiscard') {
      s.doc = empty;
      return { ...draft(), open: false };
    }
    if (name === 'members.list') return { members: [] };
    throw new Error(`unexpected call ${name}`);
  };
  const at = '2030-01-01T00:00:00.000Z';
  const row = {
    id: id(80),
    typeId: TYPE,
    ownerId: null,
    createdAt: at,
    createdBy: 'u1',
    updatedAt: at,
    updatedBy: 'u1',
    version: 1,
    values: { [NAME]: 'Acme order' },
  };
  const answerPreview = async (name: string, input: Record<string, unknown>): Promise<unknown> => {
    s.preview.push({ name, input: structuredClone(input ?? {}) });
    if (name === 'me.get') return whoAmI();
    if (name === 'config.resolved') {
      const held = { layers: [layer], doc: s.doc, features: s.features };
      return { version: 1, config: resolveConfig(held, [SALES], { id: s.me.id }) };
    }
    if (name === 'records.list') return { rows: [row], nextCursor: null };
    if (name === 'records.totals') return { groups: [], truncated: false };
    if (name === 'formulas.plans') return { types: {} };
    throw refusal('FORBIDDEN');
  };
  return { state: s, answer, answerPreview };
}
type Server = ReturnType<typeof server>['state'];

const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
const { createORPCClient } = app('@orpc/client') as {
  createORPCClient(link: {
    call(path: readonly string[], input: unknown): Promise<unknown>;
  }): unknown;
};
const clientOf = (answer: (name: string, input: Record<string, unknown>) => Promise<unknown>) =>
  createORPCClient({
    call: (path, input) => answer(path.join('.'), input as Record<string, unknown>),
  });

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

const settle = async (ms = 0) => {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  }
};

interface Given extends Role {
  lang?: I18n;
  /** Without a preview client. */
  blind?: boolean;
  /** With a source of the app's own, and nobody answers who is signed in. */
  unknown?: boolean;
}

async function open(given: Given = {}) {
  const { state: s, answer, answerPreview } = server(given);
  const api = clientOf(answer) as BuilderApi;
  const previewApi = clientOf(answerPreview) as PreviewApi;
  const source = tenantSource(api, { features: FEATURES, grants: allGrants() });
  s.me.down = given.unknown === true;
  // The client app hands on both: a proposal may never ask for another kind of preview.
  const previewApiFor = vi.fn(() => previewApi);
  const lang = given.lang ?? english;
  const host = document.createElement('div');
  document.body.append(host);
  const rootNode = createRoot(host);
  const render = () =>
    act(async () => {
      rootNode.render(
        <I18nextProvider i18n={lang}>
          <Builder
            api={api}
            registry={registry}
            {...(given.unknown ? { source } : {})}
            {...(given.blind ? {} : { previewApi, previewApiFor })}
          />
        </I18nextProvider>,
      );
    });
  await render();
  let mounted = true;
  const leave = () => {
    if (mounted) act(() => rootNode.unmount());
    mounted = false;
  };
  cleanup = () => {
    leave();
    host.remove();
    document.body.replaceChildren();
  };
  await settle();
  const fixed = lang.getFixedT(null, 'builder');
  const t = (key: string, values: object = {}): string =>
    String(fixed(key, values as Record<string, string | number>));
  const common = (key: string) => String(lang.getFixedT(null, 'common')(key));
  return { host, t, common, s, render, leave, previewApiFor };
}
type Opened = Awaited<ReturnType<typeof open>>;

// --- a `getByRole`: the role and the accessible name of an element.

const CONTROLS = 'button, select, textarea, summary, h2, [role]';
function roleOf(el: Element): string {
  const byTag: Record<string, string> = {
    BUTTON: 'button',
    SELECT: 'combobox',
    TEXTAREA: 'textbox',
    H2: 'heading',
    SUMMARY: 'summary',
  };
  return el.getAttribute('role') ?? byTag[el.tagName] ?? '';
}
function nameOf(el: Element): string {
  const label = el.getAttribute('aria-label');
  if (label) return label;
  const forIt = el.id ? document.querySelector(`label[for="${el.id}"]`) : null;
  return ((forIt ?? el).textContent ?? '').trim();
}
const all = (role: string, name: string) =>
  [...document.body.querySelectorAll(CONTROLS)].filter(
    (el) => roleOf(el) === role && nameOf(el) === name,
  ) as HTMLButtonElement[];
function get(role: string, name: string): HTMLButtonElement {
  const found = all(role, name);
  if (found.length !== 1) throw new Error(`${found.length} of ${role} "${name}"`);
  return found[0] as HTMLButtonElement;
}

const slot = (name: string) =>
  document.querySelector(`[data-slot="${name}"]`) as HTMLElement | null;
const view = () => slot('assist-proposal') as HTMLElement;
const press = async (el: HTMLElement) => {
  await act(async () => el.click());
  await settle(5);
};
const applyButton = (o: Opened) => get('button', o.t('assist.proposal.apply'));
const tick = (o: Opened) => get('checkbox', o.t('assist.confirmTags'));
const description = (o: Opened) =>
  get('textbox', o.t('assist.description')) as unknown as HTMLTextAreaElement;
/** What the reader is told about a control. */
const described = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((x) => document.getElementById(x)?.textContent)
    .join(' ');

async function change(el: HTMLElement, value: string) {
  const protos = { SELECT: HTMLSelectElement, INPUT: HTMLInputElement } as const;
  const proto = protos[el.tagName as keyof typeof protos] ?? HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  await settle(5);
}

/** Describes, proposes, and waits for the proposal. */
async function propose(o: Opened, ops: unknown[], issues: unknown[] = [], said = 'Make it') {
  o.s.next = { ops, issues, summary: 'I did it.' };
  await press(get('button', o.t('assist.open')));
  await until(() => expect(slot('assist-panel')).not.toBeNull());
  await change(description(o), said);
  await press(get('button', o.t('assist.propose')));
  await until(() => expect(view()).not.toBeNull());
  await settle(5);
}
/** Waits until `check` holds: blocks are loaded when they are first drawn. */
async function until(check: () => void) {
  for (let i = 0; i < 100; i++) {
    try {
      check();
      return;
    } catch {
      await settle(5);
    }
  }
  check();
}

const addPage = (pageId: string, title: string, root: object, more: object = {}) => ({
  op: 'add',
  object: {
    id: pageId,
    kind: 'page',
    key: `x_page_${pageId.slice(-2)}`,
    body: pageOf(title, root, more),
  },
});
const addNav = (n: number, pageId: string) => ({
  op: 'add',
  object: {
    id: id(n),
    kind: 'nav_item',
    key: `x_nav_${n}`,
    body: { label: { en: `Item ${n}` }, order: n, pageId },
  },
});
const retitle = (title: string, more: object = {}) => ({
  op: 'update',
  id: DEALS,
  body: { ...dealsBody, title: { en: title }, ...more },
});
const addTheme = {
  op: 'add',
  object: {
    id: THEME,
    kind: 'theme',
    key: 'x_theme',
    body: { colors: { primary: '#123456' } },
  },
};
/** A list with neither columns nor a view: only the block itself refuses it. */
const BAD_LIST = addPage(NEW_PAGE, 'Bad', list(id(40), {}, 2));

const previewPage = () => slot('preview-page');
const resolvedCalls = (s: Server) => s.preview.filter((c) => c.name === 'config.resolved').length;
const notes = () =>
  [...document.querySelectorAll('[data-note]')].map((n) => n.getAttribute('data-note'));

describe('the proposed page', () => {
  it('QU05.82 is drawn in the preview, read-only, under a banner that says it is a proposal', async () => {
    const o = await open();
    await propose(o, [addPage(NEW_PAGE, 'Offers', words(id(41), 'Open offers'))]);
    await until(() => expect(previewPage()?.textContent).toContain('Open offers'));
    expect(previewPage()?.querySelector('h1')?.textContent).toBe('Offers');
    expect(slot('preview-banner')?.textContent).toBe(o.t('assist.preview.banner'));
    expect(slot('preview-read-only')).not.toBeNull();
    // Holder of `config.publish`, with roles and the feature: still neither is offered.
    expect(document.querySelector('[role="switch"]')).toBeNull();
    expect(slot('preview-view-as')).toBeNull();
    // Only ever the person's own read-only preview.
    for (const args of o.previewApiFor.mock.calls) expect(args).toEqual([{}]);
    expect(o.s.writes()).toEqual([]);
  });

  it('QU05.82 a wide page scrolls in its own place and never makes the builder wider', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    const place = slot('preview')?.parentElement?.classList;
    expect(place?.contains('contain-inline-size')).toBe(true);
    expect(place?.contains('overflow-x-auto')).toBe(true);
  });

  it('QU05.83 the rights are those of the server: a proposed field is drawn empty and never asked for', async () => {
    const o = await open();
    const field = { ...nameField, name: { en: 'Priority' }, order: 3 };
    const filter = {
      v: 1,
      root: { op: 'eq', left: { field: NEW_FIELD }, right: { value: 'high' } },
    };
    await propose(o, [
      { op: 'add', object: { id: NEW_FIELD, kind: 'field', key: 'x_priority', body: field } },
      addPage(
        NEW_PAGE,
        'Offers',
        stack(
          id(42),
          list(id(43), { columns: [{ field: NAME }, { field: NEW_FIELD }] }, 2),
          list(id(44), { columns: [{ field: NAME }], filter }, 2),
        ),
      ),
    ]);
    await until(() => expect(previewPage()?.textContent).toContain('Acme order'));
    expect(previewPage()?.textContent).toContain('Priority');
    const asked = o.s.preview.filter((c) => c.name.startsWith('records.'));
    expect(asked.length).toBeGreaterThan(0);
    expect(JSON.stringify(asked)).not.toContain(NEW_FIELD);
    expect(notes()).toEqual(['unlinked', 'less']);
  });

  it.each([[true], [false]])(
    'QU05.83 QU05.84 a field hidden from the person is neither drawn, named nor asked for, however the proposal names it (publishes: %s)',
    async (publishes) => {
      const o = await open({ hides: true, publishes });
      const over = (field: string) => ({
        v: 1,
        root: { op: 'gt', left: { field }, right: { value: 5 } },
      });
      const body = (key: string, more: object) => ({
        op: 'add',
        object: {
          id: VIEW,
          kind: 'view',
          key,
          body: { name: { en: 'Big' }, typeId: TYPE, ...more },
        },
      });
      await propose(o, [
        body('x_big', { filter: over(AMOUNT), columns: [NAME, AMOUNT] }),
        // The same field, given back its name and freed of its tags by the proposal.
        {
          op: 'update',
          id: AMOUNT,
          body: { ...nameField, type: 'number', name: { en: 'Sum of money' } },
        },
        addPage(
          NEW_PAGE,
          'Offers',
          stack(
            id(42),
            list(id(43), { columns: [{ field: NAME }, { field: AMOUNT }] }, 2),
            list(id(44), { columns: [{ field: NAME }], filter: over(AMOUNT) }, 2),
            list(id(45), { viewId: VIEW }, 2),
            words(id(46), 'End of the page'),
          ),
        ),
      ]);
      await until(() => expect(previewPage()?.textContent).toContain('End of the page'));
      await settle(20);
      const drawn = slot('preview')?.textContent ?? '';
      for (const name of ['Amount', 'Sum of money', AMOUNT]) expect(drawn).not.toContain(name);
      expect(JSON.stringify(o.s.preview)).not.toContain(AMOUNT);
      expect(o.s.calls.filter((c) => c.name.startsWith('records.'))).toEqual([]);
    },
  );

  it('QU05.83 who may not publish is told that new fields and views are not shown', async () => {
    const o = await open({ publishes: false });
    const field = { ...nameField, name: { en: 'Priority' }, order: 3 };
    await propose(o, [
      { op: 'add', object: { id: NEW_FIELD, kind: 'field', key: 'x_priority', body: field } },
      retitle('Sales', {
        root: list(TABLE, { columns: [{ field: NAME }, { field: NEW_FIELD }] }, 2),
      }),
    ]);
    await until(() => expect(previewPage()?.textContent).toContain('Acme order'));
    expect(previewPage()?.textContent).not.toContain('Priority');
    expect(notes()).toEqual(['unpublished', 'less']);
    expect(view().textContent).toContain(o.t('assist.preview.unpublished'));
    expect(view().textContent).toContain(o.t('assist.preview.less'));
  });

  it('QU05.83 the page of a record type the proposal adds says that nobody may read it yet', async () => {
    const o = await open();
    const NEW_TYPE = id(60);
    const NEW_NAME = id(61);
    const newType = {
      op: 'add',
      object: {
        id: NEW_TYPE,
        kind: 'record_type',
        key: 'x_visit',
        body: { name: { en: 'Visit' }, pluralName: { en: 'Visits' }, storage: 'json' },
      },
    };
    const field = { ...nameField, typeId: NEW_TYPE, name: { en: 'Visitor' } };
    const about = (nodeId: string, type: string, settings: object, v = 1) => ({
      id: nodeId,
      type,
      v,
      settings: { typeId: NEW_TYPE, ...settings },
    });
    const columns = [{ field: NEW_NAME }];
    const sections = [{ fields: [NEW_NAME] }];
    await propose(o, [
      newType,
      { op: 'add', object: { id: NEW_NAME, kind: 'field', key: 'x_visitor', body: field } },
      addPage(
        NEW_PAGE,
        'Visits',
        stack(
          id(62),
          about(id(63), 'list', { columns }, 2),
          about(id(64), 'list', { columns }),
          about(id(65), 'form', { mode: 'create', sections }),
          about(id(66), 'detail', { recordId: { var: 'page.visit' }, sections }),
        ),
      ),
      retitle('Sales'),
    ]);
    const said = (key: string) => String(english.t(`records:${key}.unavailable`));
    await until(() => expect(previewPage()?.textContent).toContain(said('form')));
    await until(() => expect(previewPage()?.textContent).toContain(said('detail')));
    expect(previewPage()?.textContent?.split(said('list'))).toHaveLength(3);
    expect(previewPage()?.textContent).not.toContain('could not be upgraded');
    // Nothing of the type is drawn or asked for, and the note says why.
    expect(previewPage()?.textContent).not.toContain('Visitor');
    expect(o.s.preview.some((c) => c.name.startsWith('records.'))).toBe(false);
    expect(notes()).toEqual(['unread', 'unlinked', 'less']);
    expect(document.querySelector('[data-note="unread"]')?.textContent).toContain('Visit');

    // Another page of the proposal is not about it.
    await change(get('combobox', o.t('assist.preview.page')), DEALS as string);
    await until(() => expect(previewPage()?.textContent).toContain('Acme order'));
    expect(notes()).toEqual(['less']);
    expect(o.s.writes()).toEqual([]);
  });

  it('QU05.84 every record is read through the preview client, through a proposed view too, and nothing is written', async () => {
    const o = await open();
    const filter = { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'Acme' } } };
    const calls = o.s.calls.length;
    await propose(o, [
      {
        op: 'add',
        object: {
          id: VIEW,
          kind: 'view',
          key: 'x_mine',
          body: { name: { en: 'Mine' }, typeId: TYPE, filter, columns: [NAME] },
        },
      },
      addPage(NEW_PAGE, 'Offers', list(id(45), { viewId: VIEW }, 2)),
    ]);
    await until(() => expect(previewPage()?.textContent).toContain('Acme order'));
    const lists = o.s.preview.filter((c) => c.name === 'records.list');
    expect(lists[0]?.input).toMatchObject({ typeId: TYPE, filter });
    // The builder's own client carries no preview header: it reads no record.
    expect(o.s.calls.slice(calls).filter((c) => c.name.startsWith('records.'))).toEqual([]);
    const reads = ['me.get', 'config.resolved', 'records.list', 'records.totals', 'formulas.plans'];
    expect(o.s.preview.filter((c) => !reads.includes(c.name))).toEqual([]);
    expect(o.s.writes()).toEqual([]);
  });

  it('QU05.85 choosing another page draws it, with one `config.resolved` call per page and none on a render', async () => {
    const o = await open();
    await propose(o, [
      addPage(NEW_PAGE, 'Offers', words(id(41), 'Open offers')),
      addPage(NEW_PAGE_2, 'Orders', words(id(46), 'Open orders')),
      addNav(60, NEW_PAGE_2),
    ]);
    await until(() => expect(previewPage()?.textContent).toContain('Open offers'));
    const choice = get('combobox', o.t('assist.preview.page')) as unknown as HTMLSelectElement;
    expect([...choice.options].map((x) => x.textContent)).toEqual(['Offers', 'Orders']);
    expect(notes()).toEqual(['unlinked', 'less']);
    expect(resolvedCalls(o.s)).toBe(1);
    await change(choice, NEW_PAGE_2);
    await until(() => expect(previewPage()?.textContent).toContain('Open orders'));
    // A menu item of the proposal opens this one.
    expect(notes()).toEqual(['less']);
    expect(resolvedCalls(o.s)).toBe(2);
    await o.render();
    await settle(5);
    expect(resolvedCalls(o.s)).toBe(2);
  });

  it('QU05.85 one proposed page has no choice, and a button of a page that opens counts as opening it', async () => {
    const o = await open();
    const on = { click: { do: 'openPage', pageId: NEW_PAGE } };
    await propose(o, [
      addPage(NEW_PAGE, 'Offers', words(id(41), 'Open offers')),
      { op: 'update', id: HOME, body: pageOf('Welcome', words(id(30), 'Good morning', { on })) },
      { op: 'remove', id: NAV },
    ]);
    await until(() => expect(previewPage()?.textContent).toContain('Open offers'));
    expect(notes()).toEqual(['less']);
    const choice = get('combobox', o.t('assist.preview.page')) as unknown as HTMLSelectElement;
    expect([...choice.options].map((x) => x.textContent)).toEqual(['Offers', 'Welcome']);
    await press(get('button', o.t('assist.proposal.discard')));
    await propose(o, [retitle('Sales')]);
    expect(all('combobox', o.t('assist.preview.page'))).toEqual([]);
  });

  it('QU05.85 a page the person may not see, and a proposal without a page, show words in its place', async () => {
    const o = await open();
    await propose(o, [
      addPage(NEW_PAGE, 'Books', words(id(41), 'For the office'), { roles: [OFFICE] }),
    ]);
    await until(() => expect(slot('assist-no-page')).not.toBeNull());
    expect(slot('assist-no-page')?.textContent).toBe(o.t('assist.preview.hidden'));
    expect(slot('preview')).toBeNull();
    expect(slot('assist-page')?.textContent).not.toContain('For the office');
    await press(get('button', o.t('assist.proposal.discard')));
    // Not for want of a role: its function is off.
    await propose(o, [
      addPage(NEW_PAGE, 'Books', words(id(41), 'For the office'), { feature: 'records.csv' }),
    ]);
    await until(() =>
      expect(slot('assist-no-page')?.textContent).toBe(
        o.t('assist.issue.feature_off', { name: 'Books' }),
      ),
    );
    await press(get('button', o.t('assist.proposal.discard')));
    await propose(o, [{ op: 'remove', id: NAV }]);
    expect(slot('assist-no-page')?.textContent).toBe(o.t('assist.preview.none'));
    expect(slot('preview')).toBeNull();
  });

  it('QU05.85 a proposed theme is seen in the preview, with a page and alone on the home page', async () => {
    const o = await open();
    await propose(o, [addTheme, addPage(NEW_PAGE, 'Offers', words(id(41), 'Open offers'))]);
    await until(() => expect(previewPage()?.textContent).toContain('Open offers'));
    expect(previewPage()?.style.getPropertyValue('--primary')).toBe('#123456');
    await press(get('button', o.t('assist.proposal.discard')));
    await propose(o, [addTheme]);
    await until(() => expect(previewPage()?.textContent).toContain('Good morning'));
    expect(previewPage()?.style.getPropertyValue('--primary')).toBe('#123456');
    expect(slot('assist-no-page')).toBeNull();
  });

  it('QU05.85 without a preview client, or when it fails, the rest stays usable', async () => {
    const o = await open({ blind: true });
    await propose(o, [retitle('Sales')]);
    expect(slot('assist-page')).toBeNull();
    expect(applyButton(o).disabled).toBe(false);
    cleanup?.();
    const failing = await open();
    await propose(failing, [retitle('Sales')]);
    failing.s.me.down = true;
    await press(applyButton(failing));
    expect(failing.s.writes()).toEqual([]);
    failing.s.me.down = false;
    await press(applyButton(failing));
    expect(failing.s.writes()).toHaveLength(1);
  });
});

describe('Apply', () => {
  it('QU05.86 one press writes once, on the revision the proposal was made on', async () => {
    const o = await open();
    const ops = [retitle('Sales'), { op: 'remove', id: NAV }];
    await propose(o, ops);
    expect(o.s.writes()).toEqual([]);
    await press(applyButton(o));
    expect(o.s.writes().map((c) => c.input.expectedRev)).toEqual([1]);
    expect(o.s.writes()[0]?.input.ops).toMatchObject([{ op: 'update', id: DEALS }, ops[1]]);
    expect(o.s.rev).toBe(2);
  });

  it('QU05.86 a proposed list of version 1 with a view reaches the draft as version 2; an untouched block stays', async () => {
    const o = await open();
    const proposed = list(id(47), { viewId: VIEW });
    await propose(o, [
      retitle('Deals', {
        root: stack(
          ROOT,
          words(HELLO, 'All deals'),
          list(TABLE, { columns: [{ field: NAME }] }),
          proposed,
        ),
      }),
    ]);
    await press(applyButton(o));
    const [op] = (o.s.writes()[0]?.input.ops ?? []) as {
      body: { root: { slots: { a: Record<string, unknown>[] } } };
    }[];
    expect(op?.body.root.slots.a.map((n) => [n.id, n.v])).toEqual([
      [HELLO, 1],
      [TABLE, 1],
      [id(47), 2],
    ]);
    expect(op?.body.root.slots.a[2]).toMatchObject({ settings: { typeId: TYPE, viewId: VIEW } });
  });

  it('QU05.86 blocks in slots and in new pages are raised; what cannot be is sent as it is', () => {
    const base = {
      layers: [layerOf({})],
      doc: empty,
    } as unknown as DraftState;
    const old = list(id(47), { viewId: VIEW });
    const bad = list(id(48), {});
    const odd = { id: id(49), type: 'hologram', v: 1, settings: { x: 1 } };
    const tabs = {
      id: id(50),
      type: 'tabs',
      v: 1,
      settings: TABS,
      slots: { a: [old, bad, odd] },
    };
    const rename = { op: 'rename', id: NAV };
    const ops = [addPage(NEW_PAGE, 'New', tabs), { op: 'remove', id: NAV }, rename];
    const before = structuredClone(ops);
    const [first, ...rest] = raiseOps(registry, ops as unknown as DraftOp[], base);
    const body = (first as unknown as { object: { body: { root: typeof tabs } } }).object.body;
    expect(body.root.slots.a.map((n) => n.v)).toEqual([2, 1, 1]);
    expect(body.root.slots.a.slice(1)).toEqual([bad, odd]);
    expect(rest).toEqual([{ op: 'remove', id: NAV }, rename]);
    // The proposal itself, which is on the screen, is not touched.
    expect(ops).toEqual(before);
  });

  it('QU05.86 a block of a newer version, of no known type or of no readable shape is sent as it is', () => {
    const base = { layers: [layerOf({})], doc: empty } as unknown as DraftState;
    const version = registry.get('list')?.version ?? 0;
    const odd = [
      list(id(51), { viewId: VIEW }, version + 1),
      { id: id(52), type: 'list', v: 1, settings: null },
      { id: id(53), type: 'list', v: 1 },
      { id: id(54), type: '__proto__', v: 1, settings: {} },
      { id: id(55), type: 'constructor', v: 0, settings: { a: [{ b: 'alert(1)' }] } },
      { id: 7, type: 7, v: 'x', settings: 'x', children: 'x', slots: ['x'] },
      null,
      'text',
      [],
    ];
    const ops = [
      addPage(NEW_PAGE, 'New', { ...stack(id(50)), slots: { a: odd, __proto__x: odd } }),
      { op: 'update', id: 'nobody', body: null },
      { op: 'update', id: DEALS, body: { root: 'none' } },
      { op: 'update', id: DEALS },
      { op: 'restore', id: DEALS },
    ];
    expect(raiseOps(registry, ops as unknown as DraftOp[], base)).toEqual(ops);
  });

  it('QU05.86 no other code of the AI help writes', () => {
    const folder = 'packages/builder/src/assist';
    const writers = readdirSync(folder).flatMap((file) => {
      const source = readFileSync(`${folder}/${file}`, 'utf8').replace(
        /^\s*(\/\/|\/?\*).*$|'[^'\n]*'/gm,
        '',
      );
      const found = source.match(
        /\b(applyProposal|applyOps|editPage|draftApply|aiApply|publish|draftDiscard|rollback|records)\b\s*\(|\.\s*(applyProposal|applyOps|editPage|draftApply|apply|publish|discard|rollback|records|create|remove|update)\b/g,
      );
      return (found ?? []).map((text) => `${file} ${text.replace(/\s/g, '')}`);
    });
    // The press on the button, and the one call it leads to.
    expect(writers).toEqual(['ProposalView.tsx .apply', 'apply.tsx .applyProposal']);
  });

  it('QU05.86 two presses at once write once, and never say that the draft was changed', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    const said: string[] = [];
    const watch = new MutationObserver(() => {
      if (slot('assist-stale')) said.push('stale');
    });
    watch.observe(document.body, { childList: true, subtree: true });
    const button = applyButton(o);
    await act(async () => {
      button.click();
      button.click();
    });
    await settle(5);
    watch.disconnect();
    expect(o.s.writes()).toHaveLength(1);
    expect(said).toEqual([]);
    expect(view()).toBeNull();
    expect(slot('assist-status')?.textContent).toBe(o.t('assist.applied'));
  });

  it('QU05.86 two presses at once send one write when it is refused, too', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.beforeApply = async () => {
      throw refusal('VALIDATION');
    };
    const button = applyButton(o);
    await act(async () => {
      button.click();
      button.click();
    });
    await settle(5);
    expect(o.s.writes()).toHaveLength(1);
    expect(slot('assist-refused')).not.toBeNull();
  });

  it('QU05.86 nothing is written when somebody else has signed in meanwhile, and the proposal is gone', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.me.id = 'user-b';
    await press(applyButton(o));
    expect(o.s.writes()).toEqual([]);
    expect(view()).toBeNull();
    expect(slot('assist-status')?.textContent).toBe('');
    await press(get('button', o.t('assist.open')));
    await until(() => expect(slot('assist-panel')).not.toBeNull());
    expect(description(o).value).toBe('');
  });

  it('QU05.86 nothing is written when it was never known who asked', async () => {
    const o = await open({ unknown: true });
    await propose(o, [retitle('Sales')]);
    o.s.me.down = false;
    await press(applyButton(o));
    expect(o.s.writes()).toEqual([]);
    expect(view()).toBeNull();
    // Now it is known: the same person asks again and applies.
    await propose(o, [retitle('Sales')]);
    await press(applyButton(o));
    expect(o.s.writes()).toHaveLength(1);
  });

  it('QU05.86 nothing is written while nobody answers who is signed in; the next press works', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.me.down = true;
    await press(applyButton(o));
    expect(o.s.writes()).toEqual([]);
    expect(slot('assist-refused')?.textContent).toBe(
      o.t('assist.refused', { reason: o.common('serviceUnavailable') }),
    );
    expect(document.activeElement).toBe(applyButton(o));
    o.s.me.down = false;
    await press(applyButton(o));
    expect(o.s.writes()).toHaveLength(1);
    expect(view()).toBeNull();
  });

  it('QU05.86 leaving the builder while it is asked who is signed in writes nothing', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    let answer: () => void = () => {};
    o.s.beforeMe = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await press(applyButton(o));
    o.leave();
    answer();
    await settle(5);
    expect(o.s.writes()).toEqual([]);
  });

  it('QU05.86 QU05.80 while it is on its way nothing else of the builder is usable', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    let answer: () => void = () => {};
    o.s.beforeApply = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await press(applyButton(o));
    expect(o.s.writes()).toHaveLength(1);
    expect(slot('draft-state')?.textContent).toBe(o.t('saving'));
    const nav = document.querySelector(`nav[aria-label="${o.t('sections.label')}"]`);
    const others = [
      ...(nav?.querySelectorAll('button') ?? []),
      ...['preview', 'discard', 'publish', 'assist.open'].map((k) => get('button', o.t(k))),
      ...['apply', 'discard', 'edit'].map((k) => get('button', o.t(`assist.proposal.${k}`))),
    ];
    expect(others.length).toBeGreaterThan(8);
    expect(others.map((b) => b.disabled)).toEqual(others.map(() => true));
    // The section is out of reach, so no page can be typed over.
    expect(document.querySelector('[data-page-key]')?.closest('[inert]')).toBe(
      slot('builder-section'),
    );
    answer();
    await settle(5);
    expect(view()).toBeNull();
    expect(o.s.writes()).toHaveLength(1);
  });

  it.each([
    ['the server', 'block_settings', [retitle('Sales')], `objects.${DEALS}.nodes.${TABLE}`],
    ['the browser', '', [BAD_LIST], ''],
    ['a function that is off', 'feature_off', [retitle('Sales')], 'ops.0'],
  ])(
    'QU05.87 it is off for what does not pass by %s, with the reason',
    async (_by, code, ops, path) => {
      const o = await open();
      await propose(o, ops as unknown[], code ? [{ path, code }] : []);
      const button = applyButton(o);
      expect(button.disabled).toBe(true);
      expect(described(button)).toBe(o.t('assist.blocked'));
      expect(view().querySelector('[data-group="stops"] li')?.textContent).toContain(
        code ? 'Sales' : 'Bad',
      );
      await press(button);
      expect(o.s.writes()).toEqual([]);
    },
  );

  it('QU05.87 a tick does not turn it on while something stops it', async () => {
    const o = await open();
    await propose(o, [BAD_LIST], [{ path: `objects.${AMOUNT}`, code: 'tags_removed' }]);
    await press(tick(o));
    expect(tick(o).getAttribute('aria-checked')).toBe('true');
    expect(applyButton(o).disabled).toBe(true);
    await press(applyButton(o));
    expect(o.s.writes()).toEqual([]);
  });

  it('QU05.87 "Ask again with these problems" writes them under the words and asks nothing by itself', async () => {
    const o = await open();
    // The server counts the operations of the model, the one it left out too.
    await propose(
      o,
      [BAD_LIST, retitle('Sales')],
      [
        { path: 'ops.0', code: 'kind_not_allowed' },
        { path: 'ops.2', code: 'something_new' },
      ],
    );
    await press(get('button', o.t('assist.proposal.askWithProblems')));
    await until(() => expect(slot('assist-panel')).not.toBeNull());
    const block = o.t('pages.block.list');
    expect(description(o).value).toBe(
      [
        'Make it',
        '',
        o.t('assist.problemsText'),
        `- ${o.t('assist.issue.block_settings', { name: 'Bad', block })}`,
        `- ${o.t('assist.issue.other', { name: 'Sales', code: 'something_new' })}`,
      ].join('\n'),
    );
    expect(o.s.asked()).toHaveLength(1);
    // Still there until another answer comes.
    expect(view()).not.toBeNull();
  });

  it('QU05.87 those words are cut at 2,000 characters, never inside one', async () => {
    const o = await open();
    const name = '\u{1F600}'.repeat(100);
    const said = 'w'.repeat(1900);
    await propose(o, [addPage(NEW_PAGE, name, list(id(40), {}, 2))], [], said);
    await press(get('button', o.t('assist.proposal.askWithProblems')));
    await until(() => expect(slot('assist-panel')).not.toBeNull());
    const { value } = description(o);
    expect(value.startsWith(`${said}\n`)).toBe(true);
    expect(value.length).toBeGreaterThan(1998);
    expect(value.length).toBeLessThanOrEqual(2000);
    expect(value).not.toMatch(/[\uD800-\uDBFF]$/);
    await press(get('button', o.t('assist.propose')));
    expect(o.s.asked()[1]?.input.description).toBe(value);
  });

  it('QU05.88 a draft changed by somebody else is not written; the view says so and "Ask again" keeps the words', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.elsewhere();
    await press(applyButton(o));
    // The one call named the old revision, so the server wrote nothing.
    expect(o.s.writes().map((c) => c.input.expectedRev)).toEqual([1]);
    expect(o.s.rev).toBe(2);
    expect(JSON.stringify(o.s.doc)).not.toContain('Sales"');
    expect(slot('assist-stale')?.textContent).toContain(o.t('assist.stale'));
    expect(slot('assist-stale')?.textContent).not.toContain(o.t('assist.unsure'));
    expect(slot('assist-refused')).toBeNull();
    expect(applyButton(o).disabled).toBe(true);
    expect(described(applyButton(o))).toContain(o.t('assist.stale'));
    await press(applyButton(o));
    expect(o.s.writes()).toHaveLength(1);
    const again = get('button', o.t('assist.proposal.askAgain'));
    expect(document.activeElement).toBe(again);
    await press(again);
    await until(() => expect(slot('assist-panel')).not.toBeNull());
    expect(description(o).value).toBe('Make it');
    expect(o.s.asked()).toHaveLength(1);
    // The new question is on the draft as it is now, and its answer can be applied.
    await press(get('button', o.t('assist.propose')));
    await until(() => expect(slot('assist-stale')).toBeNull());
    expect(o.s.asked()[1]?.input.draftRev).toBe(2);
    await press(applyButton(o));
    expect(o.s.rev).toBe(3);
    expect(view()).toBeNull();
  });

  it('QU05.88 it is said when the changed draft cannot be read, too', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.elsewhere();
    o.s.beforeLoad = async () => {
      throw new TypeError('Failed to fetch');
    };
    await press(applyButton(o));
    expect(slot('assist-stale')).not.toBeNull();
    expect(applyButton(o).disabled).toBe(true);
    expect(o.s.rev).toBe(2);
  });

  it('QU05.88 a draft found changed by another question is said before any press', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.elsewhere();
    // The question finds the draft changed and loads it; its answer proposes nothing, so the old
    // proposal stays.
    o.s.next = { ops: [], issues: [], summary: 'No idea' };
    await press(get('button', o.t('assist.proposal.edit')));
    await until(() => expect(slot('assist-panel')).not.toBeNull());
    await press(get('button', o.t('assist.propose')));
    await until(() => expect(slot('assist-nothing')).not.toBeNull());
    await press(get('button', o.t('assist.cancel')));
    expect(slot('assist-stale')).not.toBeNull();
    expect(applyButton(o).disabled).toBe(true);
    await press(applyButton(o));
    expect(o.s.writes()).toEqual([]);
  });

  const stored = {
    ...nameField,
    type: 'number',
    name: { en: 'Total' },
    order: 4,
    computed: { formula: 'amount * 2', stored: true },
  };
  it.each([
    [
      'lost tags',
      [{ op: 'update', id: AMOUNT, body: { ...nameField, type: 'number' } }],
      [{ path: `objects.${AMOUNT}`, code: 'tags_removed' }],
    ],
    ['roles taken away', [retitle('Deals', { roles: undefined })], []],
    ['more roles', [retitle('Deals', { roles: [SALES, OFFICE] })], []],
    [
      'a newly stored result',
      [{ op: 'add', object: { id: TOTAL, kind: 'field', key: 'x_total', body: stored } }],
      [],
    ],
  ])('QU05.89 %s needs the tick', async (_what, ops, issues) => {
    const o = await open();
    await propose(o, JSON.parse(JSON.stringify(ops)), issues);
    expect(view().querySelectorAll('[data-group="confirm"] li').length).toBeGreaterThan(0);
    expect(tick(o).getAttribute('aria-checked')).toBe('false');
    expect(applyButton(o).disabled).toBe(true);
    expect(described(applyButton(o))).toBe(o.t('assist.confirmTags'));
    await press(applyButton(o));
    expect(o.s.writes()).toEqual([]);
    await press(tick(o));
    expect(applyButton(o).disabled).toBe(false);
    // Taken back, it is off again.
    await press(tick(o));
    expect(applyButton(o).disabled).toBe(true);
    await press(tick(o));
    await press(applyButton(o));
    expect(o.s.writes()).toHaveLength(1);
    expect(view()).toBeNull();
  });

  it('QU05.89 there is no tick when nothing is uncovered, and a new proposal starts without one', async () => {
    const o = await open();
    const open2 = [retitle('Deals', { roles: [SALES, OFFICE] })];
    await propose(o, open2);
    await press(tick(o));
    o.s.next = { ...o.s.next, ops: open2 };
    await press(get('button', o.t('assist.proposal.edit')));
    await until(() => expect(slot('assist-panel')).not.toBeNull());
    await press(get('button', o.t('assist.propose')));
    await until(() => expect(slot('assist-panel')).toBeNull());
    expect(tick(o).getAttribute('aria-checked')).toBe('false');
    expect(applyButton(o).disabled).toBe(true);
    await press(get('button', o.t('assist.proposal.discard')));
    await propose(o, [retitle('Sales')]);
    expect(all('checkbox', o.t('assist.confirmTags'))).toEqual([]);
    expect(applyButton(o).disabled).toBe(false);
    expect(applyButton(o).getAttribute('aria-describedby')).toBeNull();
  });

  it('QU05.90 the first proposed page is open in the Pages section, and a status says what happened', async () => {
    const o = await open();
    const nav = () => document.querySelector(`nav[aria-label="${o.t('sections.label')}"]`);
    const current = () => nav()?.querySelector('[aria-current="page"]')?.textContent;
    // From another section, with the preview open: after an apply the page is what is open.
    const other = [...(nav()?.querySelectorAll('button') ?? [])].find(
      (b) => b.getAttribute('aria-current') !== 'page',
    ) as HTMLButtonElement;
    await press(other);
    await press(get('button', o.t('preview')));
    expect(slot('draft-state')?.textContent).toBe(o.t('stateClean'));
    expect(slot('assist-status')?.textContent).toBe('');
    await propose(o, [
      { op: 'remove', id: NAV },
      addPage(NEW_PAGE, 'Offers', words(id(41), 'Open offers')),
      addPage(NEW_PAGE_2, 'Orders', words(id(46), 'Open orders')),
    ]);
    await press(applyButton(o));
    expect(view()).toBeNull();
    expect(current()).toBe(o.t('sections.pages'));
    expect(slot('preview')).toBeNull();
    expect(
      document.querySelector('[data-page-key][aria-current]')?.getAttribute('data-page-key'),
    ).toBe(`x_page_${NEW_PAGE.slice(-2)}`);
    expect(slot('draft-state')?.textContent).toBe(o.t('stateOpen'));
    const status = slot('assist-status');
    expect(status?.getAttribute('role')).toBe('status');
    expect(status?.textContent).toBe(o.t('assist.applied'));
    expect(document.activeElement).toBe(get('button', o.t('assist.open')));
    // One write into the draft and nothing published.
    expect(o.s.calls.filter((c) => c.name === 'builder.publish')).toEqual([]);
    expect(o.s.writes()).toHaveLength(1);
    // The words belonged to that proposal.
    await press(get('button', o.t('assist.open')));
    await until(() => expect(slot('assist-panel')).not.toBeNull());
    expect(description(o).value).toBe('');
    expect(slot('assist-status')?.textContent).toBe('');
  });

  /** The settings of the menu item "Deals", open in the Navigation section with a word typed. */
  const openItem = async (o: Opened) => {
    await press(get('button', o.t('sections.navigation')));
    await press(
      document.querySelector(
        `[aria-label="${o.t('nav.rename', { name: 'Deals' })}"]`,
      ) as HTMLElement,
    );
    await change(itemField() as HTMLElement, 'Half typed');
  };
  const itemField = () =>
    document.querySelector(
      '[data-slot="nav-item-settings"] input:not([type])',
    ) as HTMLInputElement | null;
  const renameItem = {
    op: 'update',
    id: NAV,
    body: { label: { en: 'Our deals' }, order: 2, pageId: DEALS },
  };

  it('QU05.90 a form open behind the proposal is gone after an apply, so it cannot save old values over it', async () => {
    const o = await open();
    await openItem(o);
    await propose(o, [renameItem]);
    expect(itemField()?.closest('[inert]')).toBe(slot('builder-section'));
    await press(applyButton(o));
    expect(o.s.writes()).toHaveLength(1);
    // Still the same section, for the proposal has no page; drawn anew.
    expect(slot('nav-editor')?.closest('[inert]')).toBeNull();
    expect(itemField()).toBeNull();
    await press(
      document.querySelector(
        `[aria-label="${o.t('nav.rename', { name: 'Our deals' })}"]`,
      ) as HTMLElement,
    );
    expect(itemField()?.value).toBe('Our deals');
  });

  it('QU05.91 the form is gone, too, when the draft may hold the proposal although no answer said so', async () => {
    const o = await open();
    await openItem(o);
    await propose(o, [renameItem]);
    o.s.afterApply = async () => {
      throw new TypeError('Failed to fetch');
    };
    await press(applyButton(o));
    expect(slot('assist-stale')?.textContent).toContain(o.t('assist.unsure'));
    await press(get('button', o.t('assist.proposal.discard')));
    expect(slot('nav-editor')?.closest('[inert]')).toBeNull();
    expect(itemField()).toBeNull();
  });

  it.each([
    ['it is stored', async () => {}],
    [
      'its answer is lost',
      async () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])(
    'QU05.90 the form is gone, too, when somebody else signs in while the write is on its way and %s',
    async (_, end) => {
      const o = await open();
      await openItem(o);
      await propose(o, [renameItem]);
      o.s.beforeApply = async () => {
        o.s.me.id = 'user-b';
        window.dispatchEvent(new Event('focus'));
        await new Promise((done) => setTimeout(done, 10));
      };
      o.s.afterApply = end;
      await press(applyButton(o));
      await settle(10);
      expect(view()).toBeNull();
      expect(o.s.rev).toBe(2);
      // The proposal was somebody else's: nothing is said of it, but it is in the draft.
      expect(slot('assist-status')?.textContent).toBe('');
      expect(slot('nav-editor')?.closest('[inert]')).toBeNull();
      expect(itemField()).toBeNull();
    },
  );

  it('QU05.92 what was half typed in it stays after "Discard" and after a refusal', async () => {
    const o = await open();
    await openItem(o);
    await propose(o, [renameItem]);
    o.s.beforeApply = async () => {
      throw refusal('VALIDATION');
    };
    await press(applyButton(o));
    expect(slot('assist-refused')).not.toBeNull();
    await press(get('button', o.t('assist.proposal.discard')));
    expect(itemField()?.closest('[inert]')).toBeNull();
    expect(itemField()?.value).toBe('Half typed');
  });

  it('QU05.90 the status goes when the draft it speaks of is gone', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    await press(applyButton(o));
    expect(slot('assist-status')?.textContent).toBe(o.t('assist.applied'));
    await press(get('button', o.t('discard')));
    expect(slot('draft-state')?.textContent).toBe(o.t('stateClean'));
    expect(slot('assist-status')?.textContent).toBe('');
  });

  it('QU05.91 a refused proposal stays on the screen with its reason, and can be applied again', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.beforeApply = async () => {
      throw refusal('VALIDATION', { issues: [{ path: 'ops.0', code: 'x$t(common:close)' }] });
    };
    await press(applyButton(o));
    expect(o.s.rev).toBe(1);
    expect(view()).not.toBeNull();
    const alert = slot('assist-refused');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.textContent).toBe(
      o
        .t('assist.refused', { reason: 'REASON' })
        .replace('REASON', 'VALIDATION (ops.0: x$t(common:close))'),
    );
    // Said once, here.
    expect(slot('builder-error')).toBeNull();
    expect(slot('assist-stale')).toBeNull();
    expect(slot('assist-status')?.textContent).toBe('');
    expect(document.activeElement).toBe(applyButton(o));
    o.s.beforeApply = async () => {};
    await press(applyButton(o));
    expect(o.s.rev).toBe(2);
    expect(view()).toBeNull();
  });

  it('QU05.91 what was lost before the question is still said over the proposal', async () => {
    const o = await open();
    await openItem(o);
    o.s.beforeApply = async () => {
      throw refusal('VALIDATION', { reason: 'lost' });
    };
    await press(get('button', o.t('nav.save')));
    const lost = slot('builder-error')?.textContent;
    expect(lost).toContain('lost');
    await propose(o, [retitle('Sales')]);
    expect(slot('builder-error')?.textContent).toBe(lost);
  });

  it('QU05.91 the reason goes with the refused proposal: no later proposal and no editor stands under it', async () => {
    const o = await open();
    const refuse = async () => {
      o.s.beforeApply = async () => {
        throw refusal('VALIDATION', { issues: [{ path: 'ops.0', code: 'gone' }] });
      };
      await press(applyButton(o));
      expect(slot('assist-refused')).not.toBeNull();
      o.s.beforeApply = async () => {};
    };
    await propose(o, [retitle('Sales')]);
    await refuse();
    // Another one in its place.
    await propose(o, [retitle('Offers')]);
    expect(slot('assist-refused')).toBeNull();
    expect(slot('builder-error')).toBeNull();
    await refuse();
    await press(get('button', o.t('assist.proposal.discard')));
    expect(slot('builder-error')).toBeNull();
    expect(o.s.rev).toBe(1);
    // A draft that cannot be read is said, in the same words too: that is so now.
    const offline = async () => {
      throw new TypeError('Failed to fetch');
    };
    await propose(o, [retitle('Sales')]);
    o.s.beforeApply = offline;
    await press(applyButton(o));
    expect(slot('assist-refused')?.textContent).toContain('Failed to fetch');
    expect(slot('builder-error')).toBeNull();
    o.s.beforeLoad = offline;
    await press(get('button', o.t('assist.proposal.discard')));
    expect(slot('builder-error')?.textContent).toBe('Failed to fetch');
  });

  it('QU05.91 another save that is refused in the same words is said', async () => {
    const o = await open();
    await openItem(o);
    await propose(o, [retitle('Sales')]);
    o.s.beforeApply = async () => {
      // As over a network: the answer is never there at once.
      await new Promise((done) => setTimeout(done, 20));
      throw refusal('VALIDATION');
    };
    await press(applyButton(o));
    await settle(20);
    expect(slot('assist-refused')).not.toBeNull();
    // The proposal goes with the person who asked, not by "Discard".
    o.s.me.id = 'user-b';
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await settle(5);
    expect(view()).toBeNull();
    expect(slot('builder-error')).toBeNull();
    await press(get('button', o.t('nav.save')));
    await settle(20);
    expect(o.s.writes()).toHaveLength(2);
    expect(slot('builder-error')?.textContent).toBe('VALIDATION');
  });

  it('QU05.91 when the write arrived and its answer did not, nothing says that it was not applied, and nothing is written twice', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.afterApply = async () => {
      throw new TypeError('Failed to fetch');
    };
    await press(applyButton(o));
    expect(o.s.rev).toBe(2);
    const said = slot('assist-stale')?.textContent;
    expect(said).toContain(o.t('assist.stale'));
    expect(said).toContain(o.t('assist.unsure'));
    // Nor does the page: its banner said that the draft does not hold it yet.
    expect(view().textContent).not.toContain(o.t('assist.preview.banner'));
    expect(slot('preview-banner')?.textContent).toBe(o.t('assist.unsure'));
    expect(slot('assist-refused')).toBeNull();
    expect(applyButton(o).disabled).toBe(true);
    await press(applyButton(o));
    expect(o.s.writes()).toHaveLength(1);
  });

  it('QU05.91 nothing is said of a change while it is not known whose it is', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    o.s.afterApply = async () => {
      throw new TypeError('Failed to fetch');
    };
    // The store reads the draft again, and then the view does: that second answer is held back.
    let release = () => {};
    let reads = 0;
    o.s.beforeLoad = () => {
      reads += 1;
      return reads < 2
        ? Promise.resolve()
        : new Promise((done) => {
            release = done;
          });
    };
    await press(applyButton(o));
    expect(reads).toBe(2);
    expect(slot('assist-stale')).toBeNull();
    expect(applyButton(o).disabled).toBe(true);
    release();
    await settle(5);
    expect(slot('assist-stale')?.textContent).toContain(o.t('assist.unsure'));
  });

  it('QU05.91 the same when the draft cannot be read either: the next press finds out and writes nothing', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    const lost = async () => {
      throw new TypeError('Failed to fetch');
    };
    o.s.afterApply = lost;
    o.s.beforeLoad = lost;
    await press(applyButton(o));
    expect(slot('assist-refused')?.textContent).toBe(`${o.t('assist.unsure')}Failed to fetch`);
    o.s.beforeLoad = async () => {};
    await press(applyButton(o));
    expect(o.s.rev).toBe(2);
    expect(slot('assist-stale')?.textContent).toContain(o.t('assist.unsure'));
    expect(applyButton(o).disabled).toBe(true);
  });

  it('QU05.92 "Discard" and leaving the builder send nothing and leave the revision', async () => {
    const o = await open();
    await propose(o, [retitle('Sales')]);
    const calls = o.s.calls.length;
    await press(get('button', o.t('assist.proposal.discard')));
    expect(o.s.calls.slice(calls)).toEqual([]);
    expect(view()).toBeNull();
    expect(slot('assist-status')?.textContent).toBe('');
    await propose(o, [retitle('Sales')]);
    o.leave();
    await settle(5);
    expect(o.s.writes()).toEqual([]);
    expect(o.s.rev).toBe(1);
  });
});

describe.each([
  ['en', english],
  ['ar-XB', arabic],
])(
  'QU05.95 the proposed page and Apply by keyboard alone, by role and name, in %s',
  (code, lang) => {
    /** What the keyboard reaches in the view before the page's own controls, in order. */
    const order = () =>
      [...view().querySelectorAll<HTMLButtonElement>('button, summary, select, textarea, a')]
        .filter((el) => !el.closest('[data-slot="preview"]') && !el.disabled)
        .map((el) => `${roleOf(el)} ${nameOf(el)}`);
    const uncovering = [
      retitle('Deals', { roles: [SALES, OFFICE] }),
      addPage(NEW_PAGE, 'Offers', words(id(41), 'Open offers')),
    ];

    it('tick, choice of page, Apply', async () => {
      const o = await open({ lang: lang as I18n });
      if (code === 'ar-XB') {
        expect(o.t('assist.proposal.apply')).not.toBe('Apply to the draft');
        expect(o.t('assist.unsure')).not.toContain('It is not certain');
      }
      await propose(o, uncovering);
      const [discard, edit, apply] = ['discard', 'edit', 'apply'].map(
        (k) => `button ${o.t(`assist.proposal.${k}`)}`,
      );
      const rest = [
        `checkbox ${o.t('assist.confirmTags')}`,
        `combobox ${o.t('assist.preview.page')}`,
      ];
      expect(order()).toEqual([discard, edit, ...rest]);
      // Native buttons and a native select: Space, Enter and the arrows are the browser's.
      tick(o).focus();
      expect(document.activeElement).toBe(tick(o));
      await press(tick(o));
      expect(order()).toEqual([discard, edit, apply, ...rest]);
      const choice = get('combobox', o.t('assist.preview.page'));
      choice.focus();
      await change(choice, NEW_PAGE);
      expect(document.activeElement).toBe(choice);
      await until(() => expect(previewPage()?.textContent).toContain('Open offers'));
      applyButton(o).focus();
      await press(applyButton(o));
      expect(o.s.writes()).toHaveLength(1);
      expect(document.activeElement).toBe(get('button', o.t('assist.open')));
      expect(all('status', o.t('assist.applied'))).toHaveLength(1);
    });

    it('Apply off for wrong settings, and the stale proposal', async () => {
      const o = await open({ lang: lang as I18n });
      await propose(o, [BAD_LIST]);
      expect(applyButton(o).disabled).toBe(true);
      expect(described(applyButton(o))).toBe(o.t('assist.blocked'));
      expect(order()).toEqual(
        ['discard', 'edit', 'askWithProblems'].map((k) => `button ${o.t(`assist.proposal.${k}`)}`),
      );
      await press(get('button', o.t('assist.proposal.discard')));

      await propose(o, [retitle('Sales')]);
      o.s.elsewhere();
      applyButton(o).focus();
      await press(applyButton(o));
      expect(o.s.rev).toBe(2);
      expect(document.activeElement).toBe(get('button', o.t('assist.proposal.askAgain')));
      expect(order()).toEqual(
        ['discard', 'edit', 'askAgain'].map((k) => `button ${o.t(`assist.proposal.${k}`)}`),
      );
      await press(get('button', o.t('assist.proposal.discard')));
      expect(view()).toBeNull();
      expect(document.activeElement).toBe(get('button', o.t('assist.open')));
    });
  },
);
