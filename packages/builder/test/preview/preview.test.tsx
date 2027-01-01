// No operation of a module runs in a preview (design part 60, 4.3; Q60.41): through the real `Preview`
// in each of its kinds and the preview of a proposal, pressed as a button and run by a block. The
// operation is a `quiet` one of a person who may use it, on a page whose company has the key, so that
// nothing but the preview stops it.
import { createRegistry, registerStandardBlocks, useBlockRuntime } from '@erp/blocks';
import { type ConfigDoc, type ConfigLayer, resolveConfig } from '@erp/config';
import { toast } from '@erp/ui';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OpenProposal } from '../../src/assist/AssistPanel.tsx';
import type { ProposedChange } from '../../src/assist/changes.ts';
import { ProposedPage } from '../../src/assist/ProposedPage.tsx';
import { BuilderProvider } from '../../src/context.tsx';
import { allGrants, Preview, type PreviewApi, ROLE_PREVIEW_FEATURE } from '../../src/index.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';

vi.mock('../../../module-registry/src/catalogue.json', () => ({
  default: [
    {
      name: 'things.read',
      kind: 'operation',
      procedure: 'things.read.procedure',
      labelKey: 'test:label',
      feature: 'core',
      effect: 'change',
      scope: 'tenant',
      args: {},
      quiet: true,
      refresh: [],
      doneKey: 'workflows:started',
    },
  ],
}));

const SAID = 'This is a preview. Nothing was run.';
const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PAGE, NAV, ROLE] = [id(1), id(2), id(3)];
const FEATURES = ['core', 'builder', 'blocks.general', ROLE_PREVIEW_FEATURE];
const ROLES = [{ id: ROLE, key: 'all', name: { en: 'All' } }];

const object = (objectId: string, kind: string, key: string, body: object) => ({
  id: objectId,
  kind,
  key,
  rev: 1,
  body,
});
const block = (n: number, type: string, settings: object, more: object = {}) => ({
  id: id(n),
  type,
  v: 1,
  settings,
  ...more,
});
const layer = {
  templateId: id(9),
  version: 1,
  doc: {
    schemaVersion: 2,
    objects: [
      object(PAGE, 'page', 'x_home', {
        title: { en: 'Home' },
        params: [],
        vars: [],
        root: block(
          20,
          'text',
          { text: { en: 'Hello' } },
          {
            children: [
              block(
                21,
                'button',
                { label: { en: 'Read' } },
                { on: { click: { do: 'runOperation', operation: 'things.read' } } },
              ),
            ],
          },
        ),
      }),
      object(NAV, 'nav_item', 'x_menu', { label: { en: 'Home' }, order: 1, pageId: PAGE }),
      object(ROLE, 'role', 'x_all', {
        name: { en: 'All' },
        order: 1,
        grants: allGrants(),
        rules: {},
      }),
    ],
  },
} as unknown as ConfigLayer;
const empty: ConfigDoc = { schemaVersion: 2, objects: [] };

const call = vi.fn(async () => null);
/** The client of each kind has a `call` that would send: here the runtime alone has to stop it. */
const client = () =>
  ({
    call,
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

/** The standard blocks; the text runs the operation itself and holds the button. */
const registry = createRegistry();
registerStandardBlocks(registry);
function Runs({ children }: { children?: ReactNode }) {
  const { modules } = useBlockRuntime('Runs');
  return (
    <>
      <button type="button" onClick={() => void modules?.run('things.read', {})}>
        By the block
      </button>
      {children}
    </>
  );
}
const textBlock = registry.get('text');
if (!textBlock) throw new Error('no block text');
textBlock.component = async () => ({ default: Runs });

let mounted: Mounted | undefined;
let said: string[];
beforeEach(() => {
  said = [];
  for (const kind of ['success', 'error'] as const) {
    vi.spyOn(toast, kind).mockImplementation((text) => void said.push(text));
  }
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  call.mockClear();
  vi.restoreAllMocks();
});
async function draw(node: ReactNode): Promise<HTMLElement> {
  mounted = mount();
  await mounted.render(node);
  return mounted.host;
}

/** Waits until it holds, with what the page still loads going on. */
const until = (what: () => void) =>
  vi.waitFor(
    async () => {
      await act(async () => new Promise((done) => setTimeout(done, 0)));
      what();
    },
    // The blocks are loaded by the first case.
    { timeout: 4000 },
  );

/** Presses the button and the block that stand inside `where`: each is told, and nothing is called. */
async function nothingRuns(host: HTMLElement, where: string): Promise<void> {
  for (const label of ['Read', 'By the block']) {
    said.length = 0;
    const find = () =>
      [...host.querySelectorAll<HTMLElement>(`${where} button`)].find(
        ({ textContent }) => textContent === label,
      );
    await until(() => expect(find(), label).toBeDefined());
    await click(find() as HTMLElement);
    await until(() => expect(said).toEqual([SAID]));
  }
  expect(call).toHaveBeenCalledTimes(0);
}

const preview = () =>
  draw(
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

it('read only', async () => {
  const host = await preview();
  await nothingRuns(host, '[data-preview-live="false"][data-preview-roles=""]');
});

it('"Live actions"', async () => {
  const host = await preview();
  await click(host.querySelector('[role="switch"]') as HTMLElement);
  await nothingRuns(host, '[data-preview-live="true"]');
});

it('"View as"', async () => {
  const host = await preview();
  await act(async () => (host.querySelector('[role="combobox"]') as HTMLElement).focus());
  await click(host.querySelector('[role="option"][data-role-key="all"]') as HTMLElement);
  await nothingRuns(host, `[data-preview-roles="${ROLE}"]`);
});

it('`ProposedPage`', async () => {
  const open = {
    proposal: { doc: empty, ops: [], summary: '', issues: [] },
    base: { layers: [layer], doc: empty, rev: 1 },
  } as unknown as OpenProposal;
  const changes = [{ id: PAGE, kind: 'page', op: 'update' }] as unknown as ProposedChange[];
  const value = {
    previewApi: client(),
    registry,
    features: FEATURES,
    store: { state: { baseVersion: 1, rev: 1 } },
  };
  const host = await draw(
    <BuilderProvider value={value as never}>
      <ProposedPage open={open} changes={changes} userId="u" unsure={false} />
    </BuilderProvider>,
  );
  await nothingRuns(host, '[data-slot="preview-page"]');
});
