// Which operations the runtime says there are (design part 60, 4.3), and for which page a run is: the
// provider of `AppRuntime` with its blocks, the lazy catalogue, the facts read at an open page, and the
// guard of a press. What a run does is in run.test.ts.
import {
  BlockRuntimeContext,
  type ModulesAccess,
  useBlockRuntime,
  useModuleRow,
  useModuleRows,
  useModuleSettings,
  useOperation,
} from '@erp/blocks';
import { I18nextProvider } from '@erp/i18n';
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { useQueryClient } from '@tanstack/react-query';
import { act, type ReactNode, useContext, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { LoadCatalogue } from '../../src/data/modules-operations.ts';
import {
  AnswerScreen,
  AppRuntime,
  loadPersonalCode,
  type PersonalLayer,
  type RuntimeApi,
} from '../../src/index.ts';
import { RuntimeCtx, type RuntimeShared, useRuntime } from '../../src/render/context.tsx';
import { DrawerHost } from '../../src/render/DrawerHost.tsx';
import { parseHref } from '../../src/render/location.ts';
import { OperationsProvider } from '../../src/render/OperationsProvider.tsx';
import { createOnce } from '../../src/render/once.ts';
import { PageView } from '../../src/render/PageView.tsx';
import type { PageFacts } from '../../src/render/page-of.ts';
import { deferred, fakeApi, meOf } from '../data/helpers.tsx';
import {
  config,
  i18n,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  settle,
  testRegistry,
} from '../render/helpers.tsx';
import { viewEntry, viewRow } from './stand-in.ts';

const operation = (name: string, more: object = {}): CatalogueEntry => ({
  name,
  kind: 'operation',
  procedure: `${name}.procedure`,
  labelKey: `test:${name}`,
  feature: 'core',
  effect: 'change',
  scope: 'tenant',
  args: {},
  refresh: [],
  doneKey: 'test:done',
  ...more,
});
const FULL = {
  helpKey: 'test:help',
  args: { user: { field: { kind: 'boolean' }, labelKey: 'test:user' } },
  row: { idArg: 'user', version: true },
  batchArg: 'users',
  confirm: { titleKey: 'test:title', textKey: 'test:text', tone: 'danger' },
  result: 'none',
};

const own = vi.hoisted(() => ({ entries: [] as unknown[], loads: 0 }));
vi.mock('../../../module-registry/src/catalogue.json', () => {
  own.loads += 1;
  return { default: own.entries };
});
own.entries.push(
  operation('own.start'),
  operation('own.quiet', { quiet: true }),
  viewEntry('own.list'),
  viewEntry('own.one', { kind: 'one' }),
);

const ENTRIES: CatalogueEntry[] = [
  operation('a.free'),
  operation('a.full', FULL),
  operation('a.retired', { retired: true }),
  // A retired part may lack its key; no other may.
  operation('a.keyless', { feature: undefined }),
  {
    name: 'a.view',
    kind: 'rows',
    procedure: 'views.a.view',
    labelKey: 'test:view',
    feature: 'core',
    columns: { name: { type: 'text', labelKey: 'test:name' } },
    title: 'name',
  },
  operation('a.feature', { feature: 'extra' }),
  operation('a.grant', { grant: 'g.one' }),
  operation('a.any', { grant: ['g.one', 'g.two'] }),
  operation('a.nobody', { grant: [] }),
  operation('a.proto', { grant: 'constructor' }),
  operation('a.staff', { permission: 'tenants.edit' }),
];
const loaderOf = (entries = ENTRIES) => vi.fn<LoadCatalogue>(async () => entries);

// ---------- drawing ----------

/** What each probe was drawn with, by its name; the last one is what stands on the screen. */
const seen = new Map<string, (ModulesAccess | undefined)[]>();
const at = (name: string): ModulesAccess => {
  const modules = seen.get(name)?.at(-1);
  if (!modules) throw new Error(`no modules at "${name}"`);
  return modules;
};
function Probe({ name, asks }: { name: string; asks?: string }) {
  const { modules } = useBlockRuntime('Probe');
  if (asks) modules?.operation(asks);
  seen.set(name, [...(seen.get(name) ?? []), modules]);
  return null;
}
const registry = testRegistry();
const probeSettings = z.object({ name: z.string() });
registry.register({
  type: 'probe',
  version: 1,
  feature: 'core',
  settings: probeSettings,
  migrate: (s: unknown) => probeSettings.parse(s),
  component: async () => ({ default: ({ settings }) => <Probe name={settings.name} /> }),
});

const probe = (name: string) => node('probe', { name });
const cfg = config(
  [
    page('home', 'Home', probe('page')),
    page('beside', 'Beside', probe('beside')),
    page('side', 'Side', probe('drawer')),
  ],
  [nav('n1', 'Home', 'home'), nav('n2', 'Beside', 'beside'), nav('n3', 'Side', 'side')],
);

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  seen.clear();
  vi.restoreAllMocks();
});

const withCall = (api = fakeApi().api): RuntimeApi => ({ ...api, call: vi.fn(async () => null) });

let setRights: (rights: { features?: string[]; grants?: Record<string, boolean> }) => Promise<void>;
/** Puts another `me` into the cache, as the next reading of it does. */
function Rights() {
  const client = useQueryClient();
  setRights = (rights) =>
    act(async () => {
      client.setQueryData(['me'], { ...meOf(), ...rights });
      await new Promise((done) => setTimeout(done, 0));
    });
  return null;
}

const draw = async (children: ReactNode, { api = withCall(), href = '/p/home' } = {}) => {
  app = await mountApp(cfg, href, { api, registry, children });
  return app;
};
/** A probe outside any page over a catalogue of its own, which was asked for once. */
async function drawn(catalogue: LoadCatalogue = loaderOf()) {
  await draw(
    <OperationsProvider catalogue={catalogue}>
      <Rights />
      <Probe name="probe" asks="a.free" />
    </OperationsProvider>,
  );
}

describe('which operations there are', () => {
  it('gives the part of the entry a block may know, and no more', async () => {
    await drawn();
    expect(at('probe').operation('a.full')).toEqual({
      name: 'a.full',
      labelKey: 'test:a.full',
      ...FULL,
    });
    expect(at('probe').operation('a.free')).toEqual({
      name: 'a.free',
      labelKey: 'test:a.free',
      args: {},
    });
  });

  it.each([
    ['an unknown name', 'a.unknown'],
    ['a retired one', 'a.retired'],
    ['a view', 'a.view'],
    ['one that names no feature', 'a.keyless'],
    ['one whose feature is off', 'a.feature'],
    ['one whose grant is not held', 'a.grant'],
    ['one of whose grants none is held', 'a.any'],
    ['one with an empty list of grants', 'a.nobody'],
    ['a grant named as a member every object has', 'a.proto'],
    ['one that asks for a right of the staff', 'a.staff'],
    ['the name of its procedure', 'a.free.procedure'],
    ['nothing', ''],
  ])('is null for %s', async (_what, name) => {
    await drawn();
    expect(at('probe').operation('a.free')).not.toBeNull();
    expect(at('probe').operation(name)).toBeNull();
  });

  it('is null for every name of `Object.prototype`', async () => {
    await drawn();
    for (const name of Object.getOwnPropertyNames(Object.prototype)) {
      expect(at('probe').operation(name), name).toBeNull();
    }
  });

  it('follows the features and grants of `me`', async () => {
    await drawn();
    const there = () =>
      ENTRIES.map(({ name }) => name).filter((name) => at('probe').operation(name) !== null);
    expect(there()).toEqual(['a.free', 'a.full']);
    await setRights({ features: ['core', 'extra'] });
    expect(there()).toEqual(['a.free', 'a.full', 'a.feature']);
    await setRights({ grants: { 'g.one': true } });
    expect(there()).toEqual(['a.free', 'a.full', 'a.grant', 'a.any']);
    await setRights({ grants: { 'g.one': false, 'g.two': true } });
    expect(there()).toEqual(['a.free', 'a.full', 'a.any']);
    await setRights({ features: [], grants: { 'g.one': true, 'g.two': true } });
    expect(there()).toEqual([]);
  });

  it('gives the same object for the same name until the rights change', async () => {
    await drawn();
    const before = at('probe');
    const info = before.operation('a.grant');
    expect(info).toBeNull();
    const free = before.operation('a.free');
    expect(before.operation('a.free')).toBe(free);

    // Read again, and the same.
    await setRights({});
    expect(at('probe')).toBe(before);

    await setRights({ grants: { 'g.one': true } });
    expect(at('probe')).not.toBe(before);
    expect(at('probe').operation('a.grant')).not.toBeNull();
    expect(before.operation('a.grant')).toBeNull();
  });
});

describe('the catalogue', () => {
  it('is that of the tenant app, loaded with the first question about a name and once', async () => {
    await draw(
      <>
        <Probe name="probe" />
        <PageView />
      </>,
    );
    expect(at('probe').operation).toBeTypeOf('function');
    expect(own.loads).toBe(0);
    const before = at('probe');
    expect(before.operation('own.start')).toBeNull();
    expect(before.operation('own.start')).toBeNull();
    await vi.waitFor(() => act(async () => expect(at('probe')).not.toBe(before)));
    expect(at('probe').operation('own.start')).toMatchObject({ name: 'own.start' });
    expect(at('page').operation('own.start')).toMatchObject({ name: 'own.start' });
    expect(own.loads).toBe(1);
  });

  it('answers null until it is there; then there is a new object, once', async () => {
    const answer = deferred<readonly CatalogueEntry[]>();
    const load = vi.fn<LoadCatalogue>(() => answer.promise);
    await drawn(load);
    const before = at('probe');
    expect(before.operation('a.free')).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);

    await act(async () => answer.resolve(ENTRIES));
    const after = at('probe');
    expect(after).not.toBe(before);
    expect(after.operation('a.free')).not.toBeNull();
    // The object of before keeps its answer.
    expect(before.operation('a.free')).toBeNull();
    expect(new Set(seen.get('probe')).size).toBe(2);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('that failed to load is asked for again at the next question, and not before', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const load = loaderOf().mockRejectedValueOnce(new Error('no chunk'));
    await drawn(load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    const before = at('probe');
    await act(async () => {
      expect(before.operation('a.free')).toBeNull();
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(at('probe')).not.toBe(before);
    expect(at('probe').operation('a.free')).not.toBeNull();
  });
});

describe('the member `modules`', () => {
  it('is there only when the client has a `call` of its own', async () => {
    // A client like the one of oRPC answers any property.
    const { api } = fakeApi();
    const any = new Proxy(api, {
      get: (from, key) => (key in from ? Reflect.get(from, key) : async () => null),
    });
    expect(any.call).toBeTypeOf('function');
    await draw(
      <>
        <Probe name="probe" />
        <PageView />
      </>,
      { api: any },
    );
    expect(seen.get('probe')?.at(-1)).toBeUndefined();
    expect(seen.has('page')).toBe(true);
    expect(seen.get('page')?.at(-1)).toBeUndefined();
  });

  it('has no operations any more once the client has no `call` of its own', async () => {
    const fake = fakeApi();
    // With the key, so that a quiet operation is sent from a page.
    fake.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'blocks.general'] }));
    const first = withCall(fake.api);
    const named = vi.fn(async () => null);
    // As a client of oRPC: it answers `call` like any other name, and has none of its own.
    const bare = new Proxy(fake.api, {
      get: (from, key) => (key === 'call' ? named : Reflect.get(from, key)),
    });
    let swap: (api: RuntimeApi) => void = () => {};
    function Harness() {
      const [api, setApi] = useState<RuntimeApi>(first);
      swap = setApi;
      return (
        <I18nextProvider i18n={i18n}>
          <AppRuntime
            config={cfg}
            registry={registry}
            api={api}
            location="/p/home"
            navigate={() => {}}
          >
            <Probe name="probe" asks="own.start" />
            <PageView />
          </AppRuntime>
        </I18nextProvider>
      );
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<Harness />));
      await settle();
      await vi.waitFor(() =>
        act(async () => expect(at('probe').operation('own.start')).not.toBeNull()),
      );
      expect(at('page').operation('own.quiet')).not.toBeNull();
      // It is sent from this page, so what follows is not for want of anything else.
      const held = at('page');
      await act(async () => {
        await expect(held.run('own.quiet', {})).resolves.toMatchObject({ status: 'done' });
      });
      expect(first.call).toHaveBeenCalledTimes(1);
      expect(first.call).toHaveBeenCalledWith('own.quiet.procedure', {});

      // The same person, through a client that cannot call by a name.
      await act(async () => swap(bare));
      await settle();
      for (const name of ['probe', 'page']) {
        const modules = seen.get(name)?.at(-1);
        for (const operation of ['own.start', 'own.quiet']) {
          expect(modules?.operation(operation) ?? null, name).toBeNull();
        }
        if (modules) {
          await expect(modules.run('own.quiet', {}), name).resolves.toEqual({
            status: 'unavailable',
          });
        }
      }
      // Nor by a block that kept the `run` it was given before.
      await act(async () => {
        await expect(held.run('own.quiet', {})).resolves.toEqual({ status: 'unavailable' });
      });
      expect(named).not.toHaveBeenCalled();
      expect(first.call).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('reaches a page, the drawer and the window', async () => {
    await draw(undefined, { href: '/p/home?drawer=side&modal=beside' });
    for (const name of ['page', 'drawer', 'beside']) {
      expect(at(name).operation, name).toBeTypeOf('function');
    }
  });

  it('holds the views of the data layer and the operations together, at a page too', async () => {
    const row = viewRow('r1');
    const call = vi.fn(async (procedure: string) =>
      procedure === 'views.own.list' ? { rows: [row], hidden: [] } : { row, hidden: [] },
    );
    let rows: unknown[] = [];
    let one: unknown;
    function Views() {
      rows = useModuleRows({ view: 'own.list' }).rows;
      one = useModuleRow({ view: 'own.one' }).row;
      useOperation('own.start');
      return null;
    }
    await draw(
      <>
        <Views />
        <Probe name="probe" />
        <PageView />
      </>,
      { api: { ...fakeApi().api, call } },
    );
    await vi.waitFor(async () => {
      await act(async () => new Promise((done) => setTimeout(done, 0)));
      expect([rows, one]).toEqual([[row], row]);
    });
    for (const name of ['probe', 'page']) {
      expect(at(name).view('own.list'), name).toMatchObject({ name: 'own.list', kind: 'rows' });
      expect(at(name).operation('own.start'), name).toMatchObject({ name: 'own.start' });
      // Neither is the other.
      expect(at(name).view('own.start'), name).toBeNull();
      expect(at(name).operation('own.list'), name).toBeNull();
    }
    expect(at('page').useRows).toBe(at('probe').useRows);
    expect(at('page').run).not.toBe(at('probe').run);
    expect(call.mock.calls.map(([procedure]) => procedure).sort()).toEqual([
      'views.own.list',
      'views.own.one',
    ]);
  });

  it('answers `unavailable` for what nobody gives, and calls nothing', async () => {
    const api = withCall();
    const got: unknown[] = [];
    const states: string[][] = [];
    function Hooks() {
      // No view of the app's own catalogue, which is loaded for it.
      states.push([
        useModuleRows({ view: 'a.view' }).status,
        useModuleRow({ view: 'a.view' }).status,
        useModuleSettings('a').status,
      ]);
      const { info, run } = useOperation('a.free');
      if (info) void run({}).then((outcome) => got.push(outcome));
      return null;
    }
    await draw(
      <OperationsProvider catalogue={loaderOf()}>
        <Hooks />
        <Probe name="probe" asks="a.free" />
      </OperationsProvider>,
      { api },
    );
    await vi.waitFor(async () => {
      await act(async () => new Promise((done) => setTimeout(done, 0)));
      expect(states.at(-1)).toEqual(['unavailable', 'unavailable', 'unavailable']);
    });
    // The code of the run is loaded with the first one.
    await vi.waitFor(() => expect(got.at(-1)).toEqual({ status: 'unavailable' }));
    expect(at('probe').view('a.view')).toBeNull();
    expect(at('probe').settings('a')).toBeNull();
    expect(at('probe').settingsHref('a')).toBeNull();
    await expect(at('probe').run('a.free', {})).resolves.toEqual({ status: 'unavailable' });
    expect(api.call).not.toHaveBeenCalled();
  });

  it('keeps what other parts of the runtime put there', async () => {
    const view = vi.fn(() => null);
    const more = { view, reread: vi.fn() } as unknown as ModulesAccess;
    function There({ children }: { children: ReactNode }) {
      const value = { ...useBlockRuntime('There'), modules: more };
      return <BlockRuntimeContext.Provider value={value}>{children}</BlockRuntimeContext.Provider>;
    }
    await draw(
      <There>
        <OperationsProvider catalogue={loaderOf()}>
          <Probe name="probe" asks="a.free" />
          <PageView />
        </OperationsProvider>
      </There>,
    );
    for (const name of ['probe', 'page']) {
      expect(at(name)).toMatchObject({ view, reread: expect.any(Function) });
      expect(at(name).operation('a.free'), name).not.toBeNull();
    }
  });

  it('is not in a screen of the assistant, on a page that has it', async () => {
    const screens = testRegistry();
    const shown = vi.fn();
    const text = screens.get('text');
    if (!text) throw new Error('no text block');
    text.component = async () => ({
      default: () => {
        shown(useBlockRuntime('text').modules);
        return null;
      },
    });
    // Its code is there before the wait, which is for the drawing alone.
    await import('../../src/render/AnswerScreen.tsx');
    const screen = { format: 1, title: 'Said', root: node('text', { text: 'x' }) } as const;
    app = await mountApp(cfg, '/p/home', {
      api: withCall(),
      registry: screens,
      children: <AnswerScreen screen={screen as never} />,
    });
    await vi.waitFor(() => act(async () => expect(shown).toHaveBeenCalled()));
    expect(shown.mock.calls.every(([modules]) => modules === undefined)).toBe(true);
  });
});

describe('whose page a run is for', () => {
  /** A run that says for which page it was made. */
  const runFor = (facts: PageFacts) => async () =>
    ({ status: 'done', row: { id: 'x', values: { ...facts } as never } }) as const;
  const factsAt = async (name: string) => {
    const outcome = await at(name).run('a.free', {});
    return outcome.status === 'done' ? outcome.row?.values : outcome;
  };

  /** What a page that is ours does for its own tree: its page and its own drawer. */
  function Ours({ said = true, children }: { said?: unknown; children: ReactNode }) {
    const rt = useRuntime('Ours');
    const blocks = useBlockRuntime('Ours');
    const value = { ...rt, location: parseHref('/p/home?drawer=side'), ours: said };
    return (
      <RuntimeCtx.Provider value={value as RuntimeShared}>
        <BlockRuntimeContext.Provider
          value={{ ...blocks, features: [...blocks.features, 'blocks.general'] }}
        >
          {children}
        </BlockRuntimeContext.Provider>
      </RuntimeCtx.Provider>
    );
  }
  const NOT_OURS = { ours: false, general: false };
  const OURS = { ours: true, general: true };

  it('is read at the open page: of a page that is ours and its drawer, and of no other', async () => {
    await draw(
      <OperationsProvider runFor={runFor}>
        <Probe name="outside" />
        <Ours>
          <Probe name="inside, no page" />
          <PageView pageId="home" />
          <DrawerHost />
        </Ours>
        <PageView pageId="beside" />
      </OperationsProvider>,
    );
    expect(await factsAt('page')).toEqual(OURS);
    expect(await factsAt('drawer')).toEqual(OURS);
    expect(await factsAt('beside')).toEqual(NOT_OURS);
    expect(await factsAt('outside')).toEqual(NOT_OURS);
    expect(await factsAt('inside, no page')).toEqual(NOT_OURS);
  });

  it('a page a company made is not ours, and has the key when the company has it', async () => {
    await draw(
      <OperationsProvider runFor={runFor}>
        <Rights />
        <PageView />
      </OperationsProvider>,
    );
    expect(await factsAt('page')).toEqual(NOT_OURS);
    await setRights({ features: ['core', 'blocks.general'] });
    expect(await factsAt('page')).toEqual({ ours: false, general: true });
  });

  it.each([['true'], [1], [{}], [null]])('`ours` is the value true and not %j', async (said) => {
    await draw(
      <OperationsProvider runFor={runFor}>
        <Ours said={said}>
          <PageView />
        </Ours>
      </OperationsProvider>,
    );
    expect(await factsAt('page')).toEqual({ ours: false, general: true });
  });

  it('cannot be said by the configuration, a page, the address or what a block hands over', async () => {
    const claims = { ours: true, general: true, 'blocks.general': true };
    const home = { ...page('home', 'Home', node('probe', { name: 'page', ...claims })), ...claims };
    const claimed = { ...config([home], [nav('n1', 'Home', 'home')]), ...claims };
    app = await mountApp(claimed, '/p/home?ours=true&general=true', {
      api: withCall(),
      registry,
      children: (
        <OperationsProvider runFor={runFor}>
          <PageView />
        </OperationsProvider>
      ),
    });
    expect(await factsAt('page')).toEqual(NOT_OURS);
    const outcome = await at('page').run('a.free', claims, claims as never);
    expect(outcome).toMatchObject({ row: { values: NOT_OURS } });
  });
});

describe('whose page a run is for, with what the person made of the app', () => {
  it('is not said by the person’s own layer either', async () => {
    await loadPersonalCode();
    const claims = { ours: true, general: true, 'blocks.general': true };
    // Seen, so that the runtime hands it on: an order of the menu, and the claims wherever they fit.
    const personal = {
      layouts: { navigation: { root: { order: ['n2', 'n1'], hidden: [] }, ...claims }, ...claims },
      fields: [],
      pages: [],
      ...claims,
    } as unknown as PersonalLayer;
    const shared = vi.fn();
    function Shared() {
      shared(useRuntime('Shared'));
      return null;
    }
    app = await mountApp(cfg, '/p/home', {
      api: withCall(),
      registry,
      personal,
      children: (
        <OperationsProvider
          runFor={(facts) => async () => ({
            status: 'done',
            row: { id: 'x', values: { ...facts } as never },
          })}
        >
          <Shared />
          <PageView />
        </OperationsProvider>
      ),
    });
    // The layer is there, so the case is one.
    expect(shared.mock.calls.at(-1)?.[0]).toMatchObject({ personal });
    const outcome = await at('page').run('a.free', {});
    expect(outcome).toMatchObject({ row: { values: { ours: false, general: false } } });
  });
});

describe('`preview` of the runtime', () => {
  it('is not there when the app does not say so', async () => {
    const shared = vi.fn();
    function Shared() {
      shared(useContext(RuntimeCtx));
      return null;
    }
    await draw(<Shared />);
    expect(shared.mock.calls[0]?.[0]).not.toHaveProperty('preview');
  });
});

describe('the guard of a press', () => {
  it('ignores a start of the same key until the one under way has ended', async () => {
    const once = createOnce();
    const work = deferred<string>();
    const first = vi.fn(() => work.promise);
    const second = vi.fn(async () => 'second');
    const running = once('a', first);
    // From the press on, not from the first wait.
    expect(first).toHaveBeenCalledTimes(1);
    expect(once('a', second)).toBeNull();
    await expect(once('b', async () => 'other key')).resolves.toBe('other key');
    expect(once('a', second)).toBeNull();
    expect(second).not.toHaveBeenCalled();
    work.resolve('first');
    await expect(running).resolves.toBe('first');
    await expect(once('a', second)).resolves.toBe('second');
  });

  it('is free again after an exception, thrown or rejected', async () => {
    const once = createOnce();
    const broken = new Error('broken');
    await expect(once('a', () => Promise.reject(broken))).rejects.toBe(broken);
    await expect(
      once('a', () => {
        throw broken;
      }),
    ).rejects.toBe(broken);
    await expect(once('a', async () => 1)).resolves.toBe(1);
  });

  it('knows nothing of another guard', async () => {
    const work = deferred<void>();
    const running = createOnce()('a', () => work.promise);
    await expect(createOnce()('a', async () => 1)).resolves.toBe(1);
    work.resolve();
    await running;
  });
});
