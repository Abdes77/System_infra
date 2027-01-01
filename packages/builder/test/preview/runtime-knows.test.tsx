// The runtime of every preview knows that it is one (design part 60, 4.3): `RuntimeShared.preview`,
// read by a block that stands on the page, through the real `Preview` in each of its kinds, the
// preview of a proposal, the live preview of a view and the document preview of a template; and that no
// `AppRuntime` of the builder is without it.
import { readdirSync, readFileSync } from 'node:fs';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { type ConfigDoc, type ConfigLayer, resolveConfig } from '@erp/config';
import { useRuntime } from '@erp/runtime';
import { act, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { OpenProposal } from '../../src/assist/AssistPanel.tsx';
import type { ProposedChange } from '../../src/assist/changes.ts';
import { ProposedPage } from '../../src/assist/ProposedPage.tsx';
import { BuilderProvider } from '../../src/context.tsx';
import { allGrants, Preview, type PreviewApi, ROLE_PREVIEW_FEATURE } from '../../src/index.tsx';
import DocumentPreviewPanel from '../../src/print/DocumentPreviewPanel.tsx';
import { ViewPreview } from '../../src/views-editor/ViewPreview.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';

// The document of a template is no block: here it says what its runtime is.
vi.mock('@erp/blocks/document', async (original) => ({
  ...(await original<object>()),
  EmailPreview: () => <Says />,
}));

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PAGE, NAV, ROLE, TYPE, TITLE, VIEW] = [id(1), id(2), id(3), id(4), id(5), id(6)];
const FEATURES = ['core', 'builder', 'views.core', ROLE_PREVIEW_FEATURE];
const ROLES = [{ id: ROLE, key: 'all', name: { en: 'All' } }];

const object = (objectId: string, kind: string, key: string, body: object) => ({
  id: objectId,
  kind,
  key,
  rev: 1,
  body,
});
const allow = { allow: true };
const layer = {
  templateId: id(9),
  version: 1,
  doc: {
    schemaVersion: 2,
    objects: [
      object(TYPE, 'record_type', 'x_item', {
        name: { en: 'Item' },
        pluralName: { en: 'Items' },
        storage: 'json',
      }),
      object(TITLE, 'field', 'x_title', {
        typeId: TYPE,
        type: 'text',
        name: { en: 'Title' },
        order: 1,
      }),
      object(PAGE, 'page', 'x_home', {
        title: { en: 'Home' },
        params: [],
        vars: [],
        root: { id: id(20), type: 'text', v: 1, settings: { text: { en: 'Hello' } } },
      }),
      object(NAV, 'nav_item', 'x_menu', { label: { en: 'Home' }, order: 1, pageId: PAGE }),
      object(ROLE, 'role', 'x_all', {
        name: { en: 'All' },
        order: 1,
        grants: allGrants(),
        rules: { [TYPE]: { read: allow, create: allow, update: allow, delete: allow } },
      }),
    ],
  },
} as unknown as ConfigLayer;
const empty: ConfigDoc = { schemaVersion: 2, objects: [] };

const client = () =>
  ({
    me: {
      get: async () => ({
        user: { id: 'u', email: 'a@b.c', name: 'A' },
        tenant: { id: 't', name: 'T', subdomain: 't' },
        roles: [],
        grants: allGrants(),
        features: FEATURES,
        permissionsVersion: 1,
        configVersion: 1,
        billingAlert: null,
        locked: false,
        support: null,
      }),
    },
    records: { list: async () => ({ rows: [], nextCursor: null }) },
    config: {
      resolved: async () => ({
        version: 1,
        config: resolveConfig({ layers: [layer], doc: empty, features: FEATURES }, [ROLE], {
          id: 'u',
        }),
      }),
    },
  }) as unknown as PreviewApi;

/** The standard blocks, of which the text and the list say what their runtime is. */
const registry = createRegistry();
registerStandardBlocks(registry);
function Says() {
  const { preview } = useRuntime('Says');
  return <output data-testid="says">{String(preview)}</output>;
}
for (const type of ['text', 'list']) {
  const block = registry.get(type);
  if (!block) throw new Error(`no block ${type}`);
  block.component = async () => ({ default: Says });
}

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});
async function draw(node: ReactNode): Promise<HTMLElement> {
  mounted = mount();
  await mounted.render(node);
  return mounted.host;
}
/** Waits until the block of the preview stands there, and gives what it says. */
async function said(host: HTMLElement, where = ''): Promise<string | null | undefined> {
  const block = () => host.querySelector(`${where} [data-testid="says"]`);
  await vi.waitFor(async () => {
    await act(async () => new Promise((done) => setTimeout(done, 0)));
    expect(block()).not.toBeNull();
  });
  return block()?.textContent;
}

it('`Preview`: read only, with "Live actions" and under "View as"', async () => {
  const host = await draw(
    <Preview
      api={client()}
      apiFor={client}
      canGoLive
      registry={registry}
      pageId={PAGE}
      rev={1}
      features={FEATURES}
      roles={ROLES}
    />,
  );
  expect(await said(host, '[data-preview-live="false"][data-preview-roles=""]')).toBe('true');

  await click(host.querySelector('[role="switch"]') as HTMLElement);
  expect(await said(host, '[data-preview-live="true"]')).toBe('true');

  await act(async () => (host.querySelector('[role="combobox"]') as HTMLElement).focus());
  await click(host.querySelector('[role="option"][data-role-key="all"]') as HTMLElement);
  expect(await said(host, `[data-preview-roles="${ROLE}"]`)).toBe('true');
});

const inBuilder = (node: ReactNode) => (
  <BuilderProvider
    value={
      {
        previewApi: client(),
        registry,
        features: FEATURES,
        store: { state: { baseVersion: 1, rev: 1 } },
      } as never
    }
  >
    {node}
  </BuilderProvider>
);

it('`ProposedPage`', async () => {
  const open = {
    proposal: { doc: empty, ops: [], summary: '', issues: [] },
    base: { layers: [layer], doc: empty, rev: 1 },
  } as unknown as OpenProposal;
  const changes = [{ id: PAGE, kind: 'page', op: 'update' }] as unknown as ProposedChange[];
  const host = await draw(
    inBuilder(<ProposedPage open={open} changes={changes} userId="u" unsure={false} />),
  );
  expect(await said(host, '[data-slot="preview-page"]')).toBe('true');
});

it('`ViewPreview`', async () => {
  const body = { name: { en: 'Open items' }, typeId: TYPE, columns: [TITLE] };
  const host = await draw(
    inBuilder(<ViewPreview view={{ id: VIEW, key: 'x_open', body }} body={body} ready />),
  );
  expect(await said(host, '[data-slot="view-preview-records"]')).toBe('true');
});

it('`DocumentPreviewPanel`', async () => {
  const root = { id: id(21), type: 'email.document', v: 1, settings: {} };
  const host = await draw(
    <BuilderProvider
      value={
        {
          previewApi: client(),
          registry: { get: () => undefined },
          pageId: PAGE,
          store: {
            pages: [{ id: PAGE, body: { root } }],
            held: new Set(),
            flush: async () => {},
            state: {},
          },
        } as never
      }
    >
      <DocumentPreviewPanel />
    </BuilderProvider>,
  );
  await click(host.querySelector('button') as HTMLElement);
  expect(await said(host, '[data-slot="document-preview-panel"]')).toBe('true');
});

it('every `AppRuntime` of the builder is given `preview`', () => {
  const folder = 'packages/builder/src';
  const drawn = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .flatMap((file) =>
      [
        ...readFileSync(`${folder}/${file}`, 'utf8').matchAll(/<AppRuntime\b[\s\S]*?\n? *\/?>\n/g),
      ].map(([tag]) => ({ file, says: /\spreview(?=\s|\/|>)/.test(tag) })),
    );
  expect(drawn.map(({ file }) => file).sort()).toEqual([
    'preview/Preview.tsx',
    'print/DocumentPreviewPanel.tsx',
    'views-editor/ViewPreview.tsx',
  ]);
  expect(drawn.filter(({ says }) => !says)).toEqual([]);
});
