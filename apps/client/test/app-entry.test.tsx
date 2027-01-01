// The client app as an entry (`@erp/client/app`, QU19.9): the real `mountClientApp` with the real
// router, shell, registry and blocks; the API client is a fake, `fetch` answers the catalogs and
// the question of the address's kind, and `createRoot` is watched, so a test sees what the
// registry held when the app was first drawn. The service worker's registration is the real one
// against a fake `navigator.serviceWorker`. Each test loads the app's modules afresh, as a page
// load does.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnyBlockDefinition, BlockRegistry } from '@erp/blocks';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MountClientAppOptions } from '../src/app.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAGE_ID = '0190a2c4-0000-7000-8000-0000000000aa';
const TYPE = 'x_entry.note';
const BLOCK_TEXT = 'Drawn by a block of the mounting app';

const fake = vi.hoisted(() => ({
  signedOut: false,
  /** What happened, in order: the steps of the start. */
  steps: [] as string[],
  roots: [] as Root[],
  /** Called when the app is drawn for the first time. */
  onRender: null as (() => void) | null,
  /** What stands in for the loading of the standard blocks' chunk; null: it just loads. */
  blocks: null as (() => Promise<void>) | null,
  /** Every registry of block types that was made. */
  registries: [] as unknown[],
  /** The registry the builder was given. */
  builderRegistry: null as unknown,
  /** The answer of `/api/signin/options`; null for none. */
  options: null as Record<string, unknown> | null,
  serviceWorker: { register: null as unknown as ReturnType<typeof vi.fn> },
}));

const catalog = (lang: string) =>
  JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')) as {
    auth: { workspaceSignIn: string; email: string };
    shell: { error: string; refreshRequired: string };
  };
const SENTENCE =
  "Sign in here with the code we email you. Passkeys and Google or Microsoft sign-in work at your workspace's own address.";

const ME = {
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {
    customize: true,
    manageMembers: false,
    'config.edit.pages': true,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
  features: ['core', 'builder'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
};
const RESOLVED = {
  version: 1,
  config: {
    recordTypes: [],
    navigation: [{ id: 'i-a', key: 'i_a', label: { en: 'Entry' }, pageId: PAGE_ID, children: [] }],
    pages: [
      {
        id: PAGE_ID,
        key: 'x_entry',
        title: { en: 'Entry page' },
        params: [],
        vars: [],
        root: { id: 'n1', type: TYPE, v: 1, settings: { text: { en: 'Hello' } } },
      },
    ],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
};
const DRAFT = {
  draft: {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    issues: [],
  },
  layers: [],
};

/** The fake `api`: every `api.<group>.<procedure>(input)` answers in a later task. */
function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (name === 'me.get' && !fake.signedOut) return structuredClone(ME);
    if (name === 'config.resolved' && !fake.signedOut) return structuredClone(RESOLVED);
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (name === 'builder.draftGet') return structuredClone(DRAFT);
    const code = fake.signedOut ? 'UNAUTHENTICATED' : 'NOT_FOUND';
    throw Object.assign(new Error(code), { code });
  };
  const group = (groupName: string) =>
    new Proxy(
      {},
      {
        get: (_, procedure) =>
          typeof procedure === 'string' ? () => answer(`${groupName}.${procedure}`) : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? group(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('@erp/ui/styles.css', () => ({}));
vi.mock('react-dom/client', async (original) => {
  const actual = await original<typeof import('react-dom/client')>();
  return {
    ...actual,
    createRoot: (container: Element) => {
      const root = actual.createRoot(container);
      fake.roots.push(root);
      return {
        render: (children: Parameters<Root['render']>[0]) => {
          fake.steps.push('render');
          fake.onRender?.();
          root.render(children);
        },
        unmount: () => root.unmount(),
      };
    },
  };
});

/** A block type of the app that mounts the client app: its settings are those of the `text` block. */
function note(registry: BlockRegistry): AnyBlockDefinition {
  const text = registry.get('text');
  if (!text) throw new Error('no standard block "text"');
  return {
    type: TYPE,
    version: text.version,
    feature: 'core',
    settings: text.settings,
    migrate: text.migrate,
    component: async () => ({ default: () => createElement('p', null, BLOCK_TEXT) }),
  };
}

let root: HTMLElement;

/** Some turns of the event loop inside `act`, so the router and React settle. */
async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** The entry of a fresh page load at `path`. */
async function load(path: string) {
  window.history.replaceState(null, '', path);
  return import('../src/app.tsx');
}

/** Mounts the app of a fresh page load at `path`. */
async function mount(path: string, options: Omit<MountClientAppOptions, 'root'> = {}) {
  const entry = await load(path);
  await act(() => entry.mountClientApp({ root, ...options }));
  await settle();
  return entry;
}

const signInForm = () => root.querySelector('input#email')?.closest('form') ?? null;
const sentence = () => root.querySelector('[data-slot="sign-in-note"]');

/** Waits up to 5 s (a busy machine). */
const until = (check: () => void) =>
  vi.waitFor(
    async () => {
      await settle(1);
      check();
    },
    { timeout: 5000 },
  );

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById('root') as HTMLElement;
  fake.signedOut = false;
  fake.options = null;
  fake.steps = [];
  fake.onRender = null;
  fake.blocks = null;
  fake.registries = [];
  fake.builderRegistry = null;
  fake.serviceWorker.register = vi.fn(async () => {
    fake.steps.push('serviceWorker');
    return { waiting: null };
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      controller: null,
      addEventListener: () => {},
      getRegistration: async () => undefined,
      register: fake.serviceWorker.register,
    },
  });
  // Mocked again for each test: a mocked module stays loaded across `vi.resetModules`.
  vi.doMock('@erp/blocks', async () => {
    const actual = await vi.importActual<typeof import('@erp/blocks')>('@erp/blocks');
    return {
      ...actual,
      createRegistry: () => {
        const made = actual.createRegistry();
        fake.registries.push(made);
        return made;
      },
    };
  });
  vi.doMock('@erp/blocks/standard', async () => {
    const actual =
      await vi.importActual<typeof import('@erp/blocks/standard')>('@erp/blocks/standard');
    return {
      registerStandardBlocks: (registry: BlockRegistry) =>
        fake.blocks
          ? fake.blocks().then(() => actual.registerStandardBlocks(registry))
          : actual.registerStandardBlocks(registry),
    };
  });
  vi.doMock('@erp/builder', async () => {
    const actual = await vi.importActual<typeof import('@erp/builder')>('@erp/builder');
    return {
      ...actual,
      Builder: (props: { registry: BlockRegistry }) => {
        fake.builderRegistry = props.registry;
        return createElement('p', { 'data-slot': 'builder' });
      },
    };
  });
  // The start listens for files of the build that cannot be loaded (`watchChunkErrors`).
  const listen = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(
    (type: string, ...rest: [EventListenerOrEventListenerObject, AddEventListenerOptions?]) => {
      if (type === 'unhandledrejection') fake.steps.push('watchChunkErrors');
      listen(type, ...rest);
    },
  );
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('__SERVICE_WORKER__', true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/tenants/mine')) {
        fake.steps.push('learnHostKind');
        return new Response('{}', { status: 404 });
      }
      if (fake.options && url.startsWith('/api/signin/options')) {
        return new Response(JSON.stringify(fake.options), { status: 200 });
      }
      const lang = /\/locales\/([\w-]+)\.json$/.exec(url)?.[1];
      return new Response(JSON.stringify(lang ? catalog(lang) : { colors: {} }), { status: 200 });
    }),
  );
});

afterEach(async () => {
  for (const r of fake.roots.splice(0)) await act(async () => r.unmount());
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.doUnmock('@erp/blocks');
  vi.doUnmock('@erp/blocks/standard');
  vi.doUnmock('@erp/builder');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
  window.history.replaceState(null, '', '/');
});

// Each case loads the whole app; on a busy machine that takes a few seconds.
describe('mountClientApp', { timeout: 20_000 }, () => {
  it('knows a block type given by register at the first render, on its page and in the builder', async () => {
    const register = vi.fn((registry: BlockRegistry) => {
      fake.steps.push('register');
      registry.register(note(registry));
    });
    const known: boolean[] = [];
    const placeholders: Element[] = [];
    fake.onRender = () => {
      known.push(fake.registries.some((r) => (r as BlockRegistry).get(TYPE) !== undefined));
    };
    const observer = new MutationObserver(() => {
      placeholders.push(...root.querySelectorAll('[data-slot="block-placeholder"]'));
    });
    observer.observe(root, { childList: true, subtree: true });

    await mount(`/p/${PAGE_ID}`, { register });
    await until(() => expect(root.textContent).toContain(BLOCK_TEXT));
    observer.disconnect();
    expect(known).toEqual([true]);
    expect(placeholders).toEqual([]);
    expect(fake.steps).toEqual([
      'register',
      'learnHostKind',
      'render',
      'watchChunkErrors',
      'serviceWorker',
    ]);

    const { registry } = await import('../src/views/shell.tsx');
    expect(register).toHaveBeenCalledExactlyOnceWith(registry);

    const { router } = await import('../src/router.tsx');
    await act(async () => router.history.push('/builder'));
    await until(() => expect(root.querySelector('[data-slot="builder"]')).not.toBeNull());
    expect(fake.builderRegistry).toBe(registry);
    expect(registry.get(TYPE)?.type).toBe(TYPE);
    // The page, the shell and the builder were drawn from one registry, and no other was made.
    expect(fake.registries).toHaveLength(1);
    expect(fake.registries[0]).toBe(registry);
  });

  it('draws the signed-in area once the standard blocks are there', async () => {
    let arrive = () => {};
    fake.blocks = () => new Promise((resolve) => (arrive = resolve));
    const shown = () => root.querySelector('[data-slot="sidebar"]');
    await mount('/settings/members');
    await settle(30);
    expect(shown()).toBeNull();
    const { registry } = await import('../src/views/shell.tsx');
    expect(registry.list()).toEqual([]);
    await act(async () => arrive());
    await until(() => expect(shown()).not.toBeNull());
    expect(registry.get('text')?.type).toBe('text');
  });

  it('shows the sign-in page while the standard blocks are still loading', async () => {
    fake.signedOut = true;
    fake.blocks = () => new Promise(() => {});
    await mount('/login');
    await until(() => expect(signInForm()).not.toBeNull());
  });

  it('an app with blocks of its own starts also when the standard blocks cannot be loaded, and has both after the next try', async () => {
    fake.signedOut = true;
    fake.blocks = async () => {
      throw new TypeError('Failed to fetch dynamically imported module: /assets/standard.js');
    };
    const register = vi.fn((registry: BlockRegistry) => registry.register(note(registry)));
    await mount('/login', { register, kind: 'workspace' });
    await until(() => expect(signInForm()).not.toBeNull());
    expect(register).not.toHaveBeenCalled();
    fake.blocks = null;
    const { loadBlocks, registry } = await import('../src/views/shell.tsx');
    await loadBlocks();
    expect(register).toHaveBeenCalledExactlyOnceWith(registry);
    expect(registry.get('text')?.type).toBe('text');
    expect(registry.get(TYPE)?.type).toBe(TYPE);
  });

  it('refuses to start with an own block that cannot be registered, and says why', async () => {
    fake.signedOut = true;
    const { mountClientApp } = await load('/login');
    const register = () => {
      throw new Error('the block is registered twice');
    };
    await expect(mountClientApp({ root, register, kind: 'workspace' })).rejects.toThrow(
      'the block is registered twice',
    );
    // A later call tells the same, not that the standard blocks are there already.
    const { loadBlocks } = await import('../src/views/shell.tsx');
    await expect(loadBlocks()).rejects.toThrow('the block is registered twice');
  });

  it('says so when the standard blocks cannot be loaded, and loads them at the next try', async () => {
    let tries = 0;
    fake.blocks = async () => {
      tries += 1;
      throw new TypeError('Failed to fetch dynamically imported module: /assets/standard.js');
    };
    await mount('/settings/members');
    const said = () => root.querySelector('section[role="alert"]')?.textContent;
    await until(() => expect(said()).toContain(catalog('en').shell.error));
    // The prompt to load the page anew: the way out where the browser keeps the failed import.
    await until(() => expect(root.textContent).toContain(catalog('en').shell.refreshRequired));
    expect(root.querySelector('[data-slot="sidebar"]')).toBeNull();
    expect(tries).toBeGreaterThan(0);
    fake.blocks = null;
    const { loadBlocks, registry } = await import('../src/views/shell.tsx');
    await loadBlocks();
    expect(registry.get('text')?.type).toBe('text');
  });

  it('main.tsx starts the client: the standard blocks, a service worker, no sentence at sign-in', async () => {
    fake.signedOut = true;
    window.history.replaceState(null, '', '/login');
    await act(() => import('../src/main.tsx'));
    await until(() => expect(signInForm()).not.toBeNull());

    const { registry } = await import('../src/views/shell.tsx');
    const { registerStandardBlocks } = await import('@erp/blocks');
    const { createRegistry } = await vi.importActual<typeof import('@erp/blocks')>('@erp/blocks');
    const standard = createRegistry();
    registerStandardBlocks(standard);
    expect(standard.list().length).toBeGreaterThan(0);
    expect(registry.list()).toEqual(standard.list());
    expect(fake.registries).toEqual([registry]);

    expect(fake.serviceWorker.register).toHaveBeenCalledTimes(1);
    expect(fake.serviceWorker.register.mock.calls[0]?.[0]).toBe('/sw.js');
    expect(fake.steps).toEqual(['learnHostKind', 'render', 'watchChunkErrors', 'serviceWorker']);
    expect(sentence()).toBeNull();
    expect(root.textContent).not.toContain('Passkeys');

    // A file of the build that cannot be loaded, reported by nothing but the page: the prompt.
    const prompt = () => root.querySelector('[data-slot="refresh-prompt"]');
    expect(prompt()).toBeNull();
    const reason = new TypeError('Failed to fetch dynamically imported module: /assets/x.js');
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
    await until(() => expect(prompt()).not.toBeNull());
  });

  it.each([
    'Failed to fetch dynamically imported module: /assets/x.js',
    'error loading dynamically imported module: /assets/x.js',
    'Importing a module script failed.',
    "'text/html' is not a valid JavaScript MIME type.",
  ])('takes "%s" for a file that did not come', async (message) => {
    const { isChunkLoadError } = await import('../src/pwa/chunk-errors.ts');
    expect(isChunkLoadError(new TypeError(message))).toBe(true);
    expect(isChunkLoadError(new TypeError('x is not a function'))).toBe(false);
  });

  it('a workspace app registers no service worker and says at sign-in where the other ways are', async () => {
    fake.signedOut = true;
    await mount('/login', { kind: 'workspace' });
    await until(() => expect(signInForm()).not.toBeNull());
    expect(sentence()?.textContent).toBe(SENTENCE);
    // Directly under the card, not in it or in the form.
    const card = signInForm()?.closest('[data-slot="card"]');
    expect(card).toBeTruthy();
    expect(card?.nextElementSibling).toBe(sentence());
    expect(fake.serviceWorker.register).not.toHaveBeenCalled();
    expect(fake.steps).toEqual(['learnHostKind', 'render', 'watchChunkErrors']);

    const language = root.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      language.value = 'ar-XB';
      language.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const other = catalog('ar-XB').auth.workspaceSignIn;
    expect(other).toMatch(/^⟦.+⟧$/);
    await until(() => expect(sentence()?.textContent).toBe(other));
    expect(document.documentElement.dir).toBe('rtl');
  });

  it.each([
    ['client', 3],
    ['workspace', 0],
  ] as const)(
    'a %s app has %i links to the methods of the platform address',
    async (kind, links) => {
      fake.signedOut = true;
      vi.stubGlobal('PublicKeyCredential', class {});
      fake.options = {
        methods: ['email-code', 'password', 'passkey', 'google', 'microsoft'],
        workspaceMethods: null,
        secondFactor: 'optional',
        remember: false,
        authenticator: true,
        platformUrl: 'https://app.example.com',
        platformDomain: 'app.example.com',
        workspace: { tenantId: 't1', host: 'acme.example.com', name: 'Acme' },
        session: 'none',
        sso: [],
      };
      await mount('/login', { kind });
      // What is typed is offered in both: the answer has arrived.
      const named = (text: string) =>
        [...root.querySelectorAll('button')].filter((b) => b.textContent === text);
      await until(() => expect(named('Use a password')).toHaveLength(1));
      expect(named('Send code')).toHaveLength(1);
      expect(root.querySelectorAll('a[href^="https://app.example.com/login"]')).toHaveLength(links);
      expect(root.querySelectorAll('a')).toHaveLength(links);
    },
  );

  it('refuses a second mount, also while the first is still starting', async () => {
    fake.signedOut = true;
    const { mountClientApp } = await load('/login');
    const other = document.createElement('div');
    const register = vi.fn();
    const second = () => mountClientApp({ root: other, register, kind: 'workspace' });
    await act(async () => {
      const first = mountClientApp({ root });
      await expect(second()).rejects.toThrow('mountClientApp was already called');
      await first;
    });
    await until(() => expect(signInForm()).not.toBeNull());
    await expect(second()).rejects.toThrow('mountClientApp was already called');
    expect(register).not.toHaveBeenCalled();
    expect(other.childNodes).toHaveLength(0);
    expect(fake.roots).toHaveLength(1);
    // The refused call did not change what the page is.
    expect(sentence()).toBeNull();
  });
});

describe('the sources of the client app', () => {
  const src = 'apps/client/src';
  const sources = readdirSync(src, { recursive: true })
    .map(String)
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => ({ file, text: readFileSync(join(src, file), 'utf8') }));

  it('make one registry of block types, in views/shell.tsx', () => {
    const makers = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/\bcreateRegistry\s*\(/g)].map(() => file.replaceAll('\\', '/')),
    );
    expect(makers).toEqual(['views/shell.tsx']);
  });

  it('say nothing about staff in the entry', () => {
    const entry = sources.find(({ file }) => file === 'app.tsx');
    expect(entry?.text).toContain('mountClientApp');
    expect(entry?.text).not.toMatch(/staff/i);
  });
});
