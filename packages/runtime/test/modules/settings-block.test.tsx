// The block `settings` over the real runtime: what its own tests (packages/blocks/test/settings) show
// over a stand-in, where the picture and the outcome of a write come at different moments.
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  useBlockRuntime,
} from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { settingsBlock } from '../../../blocks/src/blocks/settings/definition.ts';
import en from '../../../i18n/locales/en.json';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { FakeApiError, fakeApi, meOf } from '../data/helpers.tsx';
import { settle } from '../render/helpers.tsx';

type Doc = Record<string, unknown>;

vi.mock('../../../module-registry/src/catalogue.json', () => {
  const right = { feature: 'desk.core', scope: 'tenant', grant: 'customize' };
  return {
    default: [
      {
        name: 'desk',
        kind: 'settings',
        keeps: 'module',
        labelKey: 'shell:navigation.desktop',
        settings: [],
        read: { procedure: 'desk.get', effect: 'read', ...right },
        write: { procedure: 'desk.set', effect: 'change', ...right },
      },
    ],
  };
});
vi.mock('../../../module-registry/src/settings/index.ts', async () => {
  const registry = await import('../../../settings-registry/src/index.ts');
  const { defineBoundList, defineBoundModule, defineSetting, f } = registry;
  const one = (key: string, labelKey: string) =>
    defineSetting({
      module: 'desk',
      key,
      field: f.text(),
      default: '',
      scopes: ['tenant'],
      tenantEditable: true,
      labelKey,
    });
  return {
    BOUND_SETTINGS: defineBoundList([
      defineBoundModule(
        'desk',
        {
          page: '/settings/desk',
          read: {
            procedure: 'desk.get',
            pick: (answer) => {
              const { version, ...values } = answer as Doc & { version: number };
              return { values, version };
            },
          },
          write: {
            procedure: 'desk.set',
            input: (values, version) => ({ ...values, version }),
            paths: { zone: 'zone', city: 'city' },
          },
        },
        [one('zone', 'shell:navigation.desktop'), one('city', 'shell:navigation.mobile')],
      ),
    ]),
  };
});

const TEXT = { kind: 'text', format: 'plain', multiline: false, minLength: 0, maxLength: 200 };
let greeting: { value: string; version: number | null };
let desk: { zone: string; city: string; version: number };
const api = Object.assign(fakeApi().api, {
  me: {
    get: async () => ({
      ...meOf({ user: 'u1', version: 1 }),
      features: ['core', 'settings.module', 'desk.core', 'blocks.general'],
      grants: { customize: true },
      stage: 'ok',
    }),
  },
  settings: {
    module: {
      get: async () => ({
        module: 'newer',
        hash: 'h',
        issues: [],
        settings: [
          {
            key: 'greeting',
            labelKey: 'shell:navigation.desktop',
            helpKey: 'shell:navigation.desktopHelp',
            field: TEXT,
            scopes: ['tenant'],
            tenantEditable: true,
            value: greeting.value,
            source: greeting.version === null ? 'default' : 'tenant',
            inherited: { value: 'Hello', source: 'default' },
            tenant:
              greeting.version === null
                ? null
                : { value: greeting.value, version: greeting.version, valid: true },
            tenantVersion: greeting.version,
          },
        ],
      }),
      set: async ({
        value,
        expectedVersion,
      }: {
        value: string;
        expectedVersion: number | null;
      }) => {
        if (expectedVersion !== greeting.version)
          throw new FakeApiError('CONFLICT', { reason: 'version' });
        greeting = { value, version: (expectedVersion ?? 0) + 1 };
        return { version: greeting.version, changed: true };
      },
    },
  },
  call: async (procedure: string, input: unknown) => {
    if (procedure === 'desk.get') return { ...desk };
    const { version, ...values } = input as typeof desk;
    if (version !== desk.version) throw new FakeApiError('CONFLICT', { reason: 'desk_version' });
    desk = { ...values, version: version + 1 };
    return { version: desk.version };
  },
}) as unknown as RuntimeApi;

const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
const registry = createRegistry();
registerStandardBlocks(registry);

/** The page scope, which `AppRuntime` gives with the page. */
function Page({ module }: { module: string }) {
  const runtime = useBlockRuntime('Page');
  const scope = { user: { id: 'u1' }, now: '2026-12-01T08:00:00.000Z', page: {}, vars: {} };
  return (
    <BlockRuntimeContext.Provider
      value={
        {
          ...runtime,
          usePageScope: () => ({ pageId: 'p', scope, recordTypes: [], setVariable() {} }),
        } as never
      }
    >
      <BlockBoundary
        registry={registry}
        node={{
          id: '0190a2c4-0000-7000-8000-0000000000c1',
          type: 'settings',
          v: 1,
          settings: { module: { value: module } },
        }}
        emit={() => {}}
      />
    </BlockRuntimeContext.Provider>
  );
}

let host: HTMLElement;
let root: Root;
let client: QueryClient;
const open = async (module: string) => {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api} queryClient={client}>
          <Page module={module} />
        </RuntimeDataProvider>
      </I18nextProvider>,
    ),
  );
  await settle();
};
const card = (key: string) => host.querySelector(`[data-setting="${key}"]`) as HTMLElement;
const input = (key: string) => host.querySelector(`#module-setting-${key}`) as HTMLInputElement;
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((one) => one.textContent === name) as HTMLButtonElement;
const type = (element: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
/** As a person does: the button pressed has the focus. */
const press = async (name: string) => {
  button(name).focus();
  await act(async () => button(name).click());
  await settle();
};

beforeAll(async () => {
  await settingsBlock.component();
  await import('../../src/data/module-settings/access.ts');
  await import('../../../module-registry/src/settings/index.ts');
});
beforeEach(() => {
  greeting = { value: 'Hello', version: null };
  desk = { zone: 'UTC', city: 'Bonn', version: 4 };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createRuntimeQueryClient({ poll: false });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it('registry: after a conflict the focus is on the setting whose buttons changed', async () => {
  await open('newer');
  await type(input('greeting'), 'Mine');
  greeting = { value: 'Theirs', version: 5 };
  await press('Save');
  expect(button('Use mine')).toBeDefined();
  expect(document.activeElement).toBe(card('greeting').querySelector('h3'));
  await press('Use mine');
  expect(greeting).toEqual({ value: 'Mine', version: 6 });
  expect(document.activeElement).toBe(card('greeting').querySelector('h3'));
});

it('bound: after a conflict the focus is on the first setting typed', async () => {
  await open('desk');
  await type(input('city'), 'Mine');
  desk = { zone: 'CET', city: 'Theirs', version: 5 };
  await press('Save');
  expect(button('Use mine')).toBeDefined();
  expect(document.activeElement).toBe(card('city').querySelector('h3'));
  await press('Use mine');
  expect(desk).toEqual({ zone: 'CET', city: 'Mine', version: 6 });
  expect(document.activeElement).toBe(card('city').querySelector('h3'));
});

it('bound: a value a colleague stored as well leaves nothing to choose, whatever else changed', async () => {
  await open('desk');
  await type(input('city'), 'Same');
  desk = { zone: 'CET', city: 'Same', version: 5 };
  await press('Save');
  expect(button('Use mine')).toBeUndefined();
  expect(host.querySelector('[data-slot="setting-refusal"]')).toBeNull();
  expect(host.querySelector('[data-slot="setting-note"]')?.textContent).toBe('Saved.');
  expect(input('zone').value).toBe('CET');
  // The next one stands on the newest version.
  await type(input('zone'), 'GMT');
  await press('Save');
  expect(desk).toEqual({ zone: 'GMT', city: 'Same', version: 6 });
});
