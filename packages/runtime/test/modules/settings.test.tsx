// The settings of modules in the runtime (design part 60, 4.6; autobuild/SPEC.md Q60.61): a block asks
// by name and gets one shape for both ways of keeping, and the rules of writing (TUI08's page, whose
// cases stand here by the same names). The server is a stand-in that counts its requests and keeps
// versions; the catalogue and the declarations are made up, the declaring functions are the real ones.
import {
  type SettingsAccess,
  useBlockRuntime,
  useModuleRow,
  useModuleRows,
  useModuleSettings,
} from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { act, type ReactNode, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_PATTERN } from '../../../settings-registry/src/names.ts';
import { ME_KEY, moduleSettingsKey } from '../../src/data/keys.ts';
import { beginRest, endRest } from '../../src/data/live/resting.ts';
import { MODULE_NAME, REGISTRY_RIGHTS } from '../../src/data/module-settings/catalogue.ts';
import { withModuleSettings } from '../../src/data/module-settings.ts';
import { persistQueries } from '../../src/device/persist.ts';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { deferred, FakeApiError, fakeApi, meOf } from '../data/helpers.tsx';
import { settle } from '../render/helpers.tsx';

type Doc = Record<string, unknown>;

vi.mock('../../../module-registry/src/catalogue.json', () => {
  const registry = { feature: 'settings.module', scope: 'tenant', grant: 'customize' };
  const entry = (name: string, more: object) => ({
    name,
    kind: 'settings',
    keeps: 'registry',
    labelKey: `shell:moduleSettings.modules.${name}.title`,
    settings: [],
    read: { procedure: 'settings.module.get', effect: 'read', ...registry },
    write: { procedure: 'settings.module.set', effect: 'change', ...registry },
    ...more,
  });
  const bound = (name: string, grant: unknown, more: object = {}) =>
    entry(name, {
      keeps: 'module',
      page: `/settings/${name}`,
      read: { procedure: `${name}.get`, feature: 'desk.core', effect: 'read', grant: 'look' },
      write: { procedure: `${name}.set`, feature: 'desk.core', effect: 'change', grant },
      ...more,
    });
  const at = { href: '/settings/names', labelKey: 'desk:by_name' };
  return {
    default: [
      {
        name: 'desk.rows',
        kind: 'rows',
        labelKey: 'desk:rows',
        procedure: 'desk.rows',
        feature: 'desk.core',
        columns: {},
      },
      entry('shell', { settings: [{ key: 'motto', labelKey: 'desk:motto', elsewhere: at }] }),
      entry('personal', { page: '/settings/personal' }),
      bound('desk', ['customize', 'desk.manage'], {
        params: { entity: { field: { kind: 'text' }, labelKey: 'desk:entity' } },
        settings: [
          { key: 'zone', labelKey: 'desk:zone', elsewhere: at },
          { key: 'hours', labelKey: 'desk:hours' },
        ],
      }),
      bound('mode', 'customize'),
      bound('closed', []),
      bound('old', 'customize', { retired: true }),
    ],
  };
});

vi.mock('../../../module-registry/src/settings/index.ts', async () => {
  const registry = await import('../../../settings-registry/src/index.ts');
  const { defineBoundList, defineBoundModule, defineSetting, f } = registry;
  const one = (module: string, key: string, field: unknown, value: unknown) =>
    defineSetting({
      module,
      key,
      field: field as ReturnType<typeof f.text>,
      default: value as string,
      scopes: ['tenant'],
      tenantEditable: true,
      labelKey: `desk:${key}`,
      ...(key === 'zone' ? { helpKey: 'desk:zone_help' } : {}),
    });
  const hours = f.list(
    f.object({
      open: { labelKey: 'desk:open', field: f.time() },
      close: { labelKey: 'desk:close', field: f.time() },
    }),
  );
  const mode = (name: string) =>
    defineBoundModule(
      name,
      {
        page: `/settings/${name}`,
        read: {
          procedure: `${name}.get`,
          pick: (answer) => ({ values: { mode: (answer as Doc).mode }, version: null }),
        },
        write: {
          procedure: `${name}.set`,
          input: (values) => ({ mode: values.mode }),
          paths: { mode: 'mode' },
        },
      },
      [one(name, 'mode', f.text(), 'a')],
    );
  return {
    BOUND_SETTINGS: defineBoundList([
      defineBoundModule(
        'desk',
        {
          page: '/settings/desk',
          params: { entity: { field: f.text(), labelKey: 'desk:entity' } },
          read: {
            procedure: 'desk.get',
            pick(answer) {
              const { rules, version, mayEdit } = answer as Doc & { rules: Doc; version: number };
              return {
                values: { zone: rules.timeZone, hours: rules.hours },
                version,
                ...(mayEdit === undefined ? {} : { canEdit: mayEdit as boolean }),
              };
            },
          },
          write: {
            procedure: 'desk.set',
            input: (values, version, params, answer) => ({
              ...params,
              expectedVersion: version,
              rules: {
                ...(answer as { rules: Doc }).rules,
                timeZone: values.zone,
                hours: values.hours,
              },
            }),
            paths: { zone: 'rules.timeZone', hours: 'rules.hours' },
          },
        },
        [one('desk', 'zone', f.text(), 'UTC'), one('desk', 'hours', hours, [])],
      ),
      mode('mode'),
      mode('closed'),
      mode('old'),
    ]),
  };
});

// ---------- the server ----------

const TEXT = { kind: 'text', format: 'plain', multiline: false, minLength: 0, maxLength: 200 };
type Row = Doc & { key: string };
function rowOf(key: string, over: Doc): Row {
  const { value } = over;
  return {
    key,
    labelKey: `desk:${key}`,
    helpKey: null,
    field: TEXT,
    default: value,
    scopes: ['preset', 'tenant'],
    tenantEditable: true,
    source: 'default',
    inherited: { value, source: 'default' },
    tenant: null,
    tenantVersion: null,
    ...over,
  };
}

let rows: Row[] = [];
let issues: Doc[] = [];
let desk: { rules: Doc; version: number; mayEdit?: boolean };
let mode = 'a';
/** Every request as it went out, `me.get` aside. */
let requests: string[] = [];
let meReads = 0;
let me: ReturnType<typeof meWith>;

const MENU = [
  { key: 'modules', labelKey: 'x:y', to: '/settings/modules' },
  { key: 'personal', labelKey: 'x:y', to: '/settings/personal' },
  { key: 'desk', labelKey: 'x:y', to: '/settings/desk' },
];
const FEATURES = ['core', 'settings.module', 'desk.core'];
function meWith(
  over: {
    features?: string[];
    grants?: Record<string, boolean>;
    stage?: string;
    menu?: readonly Doc[] | null;
    user?: string;
    version?: number;
  } = {},
) {
  const menu = over.menu === undefined ? MENU : over.menu;
  return {
    ...meOf({ user: over.user ?? 'u1', version: over.version ?? 1 }),
    features: over.features ?? FEATURES,
    grants: over.grants ?? { customize: true, look: true },
    stage: over.stage ?? 'ok',
    ...(menu ? { shell: { user: [], settings: menu, menu: [], numbers: [], ask: false } } : {}),
  };
}

const find = (key: string) => rows.find((r) => r.key === key) as Row;
const refusal = (code: string, data?: unknown) => new FakeApiError(code, data);
const lost = () => new TypeError('Failed to fetch');
/** A colleague stores a value. */
function colleague(key: string, value: unknown, version: number) {
  Object.assign(find(key), {
    value,
    source: 'tenant',
    tenant: { value, version, valid: true },
    tenantVersion: version,
  });
}

type SetInput = { module: string; key: string; value: unknown; expectedVersion: number | null };
type ResetInput = { module: string; key: string; expectedVersion: number };
const viewOf = (module: string) =>
  structuredClone({ module, hash: 'h', settings: rows, issues }) as never;
const serverGet = async ({ module }: { module: string }) => {
  if (module !== 'shell' && module !== 'newer') throw refusal('NOT_FOUND');
  return viewOf(module);
};
const serverSet = async ({ key, value, expectedVersion }: SetInput) => {
  if (find(key).tenantVersion !== expectedVersion) throw refusal('CONFLICT', { reason: 'version' });
  const version = (expectedVersion ?? 0) + 1;
  colleague(key, typeof value === 'string' ? value.trim() : value, version);
  return { version, changed: true };
};
const serverReset = async ({ key, expectedVersion }: ResetInput) => {
  const row = find(key);
  if (row.tenantVersion !== expectedVersion) throw refusal('CONFLICT', { reason: 'version' });
  Object.assign(row, { ...(row.inherited as Doc), tenant: null });
  row.tenantVersion = expectedVersion + 1;
  return { removed: true };
};
type DeskInput = { entity?: string; expectedVersion: number; rules: Doc };
const serverCall = async (procedure: string, input: unknown): Promise<unknown> => {
  if (procedure === 'desk.get') return structuredClone(desk);
  if (procedure === 'desk.rows') {
    return { rows: [{ id: 'a', values: {} }], nextCursor: null, hidden: [] };
  }
  if (procedure === 'mode.get' || procedure === 'closed.get') return { mode };
  if (procedure === 'mode.set') {
    mode = (input as { mode: string }).mode;
    return { mode };
  }
  if (procedure !== 'desk.set') throw refusal('NOT_FOUND');
  const { expectedVersion, rules } = input as DeskInput;
  if (expectedVersion !== desk.version) throw refusal('CONFLICT', { reason: 'desk_version' });
  desk = { ...desk, rules: structuredClone(rules), version: desk.version + 1 };
  return { version: desk.version };
};

const noted =
  <I, O>(name: string, run: (input: I) => Promise<O>) =>
  (input: I) => {
    requests.push(name);
    return run(input);
  };
const get = vi.fn(serverGet);
const set = vi.fn(serverSet);
const reset = vi.fn(serverReset);
const call = vi.fn(serverCall);
const api = Object.assign(fakeApi().api, {
  me: {
    get: async () => {
      meReads += 1;
      return structuredClone(me);
    },
  },
  settings: {
    module: {
      get: noted('settings.module.get', (input: { module: string }) => get(input)),
      set: noted('settings.module.set', (input: SetInput) => set(input)),
      reset: noted('settings.module.reset', (input: ResetInput) => reset(input)),
    },
  },
  call: (procedure: string, input: unknown) => {
    requests.push(procedure);
    return call(procedure, input);
  },
}) as unknown as RuntimeApi;

// ---------- the page ----------

/** What the page drew, newest last. */
let drawn: SettingsAccess[] = [];
let hrefs: (string | null | undefined)[] = [];
const now = () => drawn.at(-1) as SettingsAccess;
const info = (key: string) => {
  const found = now().descriptions.find((one) => one.key === key);
  if (!found) throw new Error(`no setting ${key}`);
  return found;
};

function Probe({ module, params }: { module: string; params?: Record<string, unknown> }) {
  const { modules } = useBlockRuntime('Probe');
  hrefs.push(modules?.settingsHref(module));
  drawn.push(useModuleSettings(module, params));
  return null;
}

let host: HTMLElement;
let root: Root;
let client: QueryClient;
const draw = async (node: ReactNode, over: RuntimeApi = api) => {
  await act(async () =>
    root.render(
      <RuntimeDataProvider api={over} queryClient={client}>
        <Suspense>{node}</Suspense>
      </RuntimeDataProvider>,
    ),
  );
  await settle();
};
const open = (module = 'shell', params?: Record<string, unknown>) =>
  draw(<Probe module={module} {...(params ? { params } : {})} />);

type Ended = Awaited<ReturnType<NonNullable<SettingsAccess['saveAll']>>>;
/** Presses, waits until all is over, and gives the outcome. */
async function done(press: () => Promise<Ended> | undefined): Promise<Ended | undefined> {
  let outcome: Ended | undefined;
  await act(async () => {
    void press()?.then((ended) => {
      outcome = ended;
    });
  });
  await settle();
  return outcome;
}
/** `version`: the one the person saw when they began to type; left out: that on screen. */
const save = (key: string, value: unknown, version?: number | null) =>
  done(() =>
    now().saveOne?.(key, value, {
      version: version === undefined ? (info(key).version as null) : version,
    }),
  );
const resetOne = (key: string, version?: number | null) =>
  done(() =>
    now().reset?.(key, { version: version === undefined ? (info(key).version as null) : version }),
  );
const saveAll = (values: Doc, version?: number | null) =>
  done(() => now().saveAll?.(values, version === undefined ? undefined : { version }));
/** Another setting is saved, and with it the module is read again. */
const readAgain = () => save('count', `${Math.random()}`);
/** Reads in between are of no interest. */
const writes = () => requests.filter((name) => !name.endsWith('get'));
const SAVED = { status: 'saved' };
const refusedFor = (code: string) => ({
  status: 'refused',
  error: expect.objectContaining({ code }),
});

// The chunk is loaded when a block first asks; here ahead, for its transform outlasts a `settle`.
beforeAll(async () => {
  await import('../../src/data/module-settings/access.ts');
  await import('../../../module-registry/src/settings/index.ts');
});
beforeEach(() => {
  rows = [
    rowOf('greeting', { value: 'Hello', helpKey: 'desk:greeting_help' }),
    rowOf('count', { value: '7', source: 'preset', inherited: { value: '7', source: 'preset' } }),
    rowOf('motto', {
      value: 'Mine already',
      source: 'tenant',
      inherited: { value: 'Given', source: 'preset' },
      tenant: { value: 'Mine already', version: 3, valid: true },
      tenantVersion: 3,
    }),
    rowOf('fixed', { value: 'Locked', tenantEditable: false }),
  ];
  issues = [];
  desk = {
    rules: { timeZone: 'UTC', hours: [{ open: '09:00', close: '17:00' }], later: 'kept' },
    version: 4,
  };
  mode = 'a';
  requests = [];
  meReads = 0;
  me = meWith();
  get.mockReset().mockImplementation(serverGet);
  set.mockReset().mockImplementation(serverSet);
  reset.mockReset().mockImplementation(serverReset);
  call.mockReset().mockImplementation(serverCall);
  drawn = [];
  hrefs = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createRuntimeQueryClient({ poll: false });
});
afterEach(async () => {
  // Also after a case that failed inside a rest.
  await endRest(async () => true);
  await act(async () => root.unmount());
  host.remove();
});

// ---------- reading ----------

describe('a module of the registry', () => {
  it('is read with one request and gives every setting in the one shape', async () => {
    issues = [{ layer: 'tenant', key: 'gone.key', reason: 'unknown_key', codes: [] }];
    await open();
    expect(requests).toEqual(['settings.module.get']);
    expect(get).toHaveBeenCalledWith({ module: 'shell' });
    expect(drawn[0]?.status).toBe('loading');
    expect(now()).toMatchObject({
      status: 'ready',
      keeps: 'registry',
      version: null,
      canEdit: true,
      readOnly: false,
      unknownKeys: ['gone.key'],
      problems: [],
      values: { greeting: 'Hello', count: '7', motto: 'Mine already', fixed: 'Locked' },
      sources: { greeting: 'default', count: 'preset', motto: 'tenant', fixed: 'default' },
    });
    expect(now().saveAll).toBeUndefined();
    expect(now().error).toBeUndefined();
    expect(info('greeting')).toEqual({
      key: 'greeting',
      field: TEXT,
      labelKey: 'desk:greeting',
      helpKey: 'desk:greeting_help',
      version: null,
      editable: true,
      inherited: { value: 'Hello', source: 'default' },
      own: false,
      skipped: [],
    });
    expect(info('motto')).toMatchObject({
      version: 3,
      own: true,
      inherited: { value: 'Given', source: 'preset' },
      elsewhere: { href: '/settings/names', labelKey: 'desk:by_name' },
    });
    expect(info('fixed').editable).toBe(false);
  });

  it('gives the same objects while nothing changed', async () => {
    await open();
    const before = now();
    await open();
    expect(drawn.length).toBeGreaterThan(2);
    expect(now().values).toBe(before.values);
    expect(now().descriptions).toBe(before.descriptions);
  });

  it('is asked of the server also when the catalogue does not know it', async () => {
    await open('newer');
    expect(now()).toMatchObject({ status: 'ready', values: { greeting: 'Hello' } });
    expect(hrefs.at(-1)).toBe('/settings/modules/newer');
  });

  it('one left out of the catalogue because only staff know of it is any unknown name', async () => {
    await open('sites');
    expect(requests).toEqual(['settings.module.get']);
    expect(get).toHaveBeenCalledWith({ module: 'sites' });
    const asked = now();
    expect(asked).toMatchObject({ status: 'unavailable', descriptions: [], values: {} });
    expect(asked.canEdit).toBe(false);
    await open('nobody');
    expect(JSON.stringify(now())).toBe(JSON.stringify(asked));
    expect(await done(() => now().saveOne?.('unpaid.website', 'keep'))).toMatchObject({
      status: 'refused',
    });
    expect(set).not.toHaveBeenCalled();
  });

  it('a name that every object has is a module like any other', async () => {
    await open('constructor');
    expect(get).toHaveBeenCalledWith({ module: 'constructor' });
    expect(now().status).toBe('unavailable');
    expect(now().error).toBeUndefined();
  });

  it.each(['__proto__', 'Shell', 'a-b', '', 'a.b', 'desk.rows', 'x'.repeat(41)])(
    'the name "%s", which no module can have, is not asked',
    async (name) => {
      await open(name);
      expect(now().status).toBe('unavailable');
      expect(hrefs.at(-1)).toBeNull();
      expect(requests).toEqual([]);
    },
  );

  it('with a page of its own gives that page and no request', async () => {
    await open('personal');
    expect(now()).toMatchObject({
      status: 'unavailable',
      page: '/settings/personal',
      canEdit: false,
      descriptions: [],
    });
    expect(now().saveOne).toBeUndefined();
    expect(hrefs.at(-1)).toBe('/settings/personal');
    expect(requests).toEqual([]);
  });

  it('a read that fails is an error, and is made again when asked', async () => {
    get.mockRejectedValueOnce(lost());
    await open();
    expect(now()).toMatchObject({ status: 'error', canEdit: false, values: {} });
    expect(now().error).toBeDefined();
    await act(async () => now().refetch());
    await settle();
    expect(now().status).toBe('ready');
    expect(now().error).toBeUndefined();
  });

  it('is not polled, not kept on the device, and its key names tenant, module and params', async () => {
    const stored: unknown[] = [];
    const store = new Proxy(
      {},
      {
        get:
          (_, name) =>
          (...args: unknown[]) =>
            stored.push([name, args]),
      },
    );
    const stop = persistQueries(client, store as never, {
      versions: () => ({ permissionsVersion: 1, configVersion: 1 }),
      type: () => ({ digest: 'd', offDevice: [] }),
      preview: false,
      enabled: () => true,
    });
    await open();
    await open('desk', { entity: 'e1' });
    await act(async () => {
      await new Promise((end) => setTimeout(end, 2_300));
    });
    stop();
    const text = JSON.stringify(stored);
    // `me` is kept, so the stand-in for the device would have shown the settings too.
    expect(text).toContain('permissionsVersion');
    expect(text).not.toContain('moduleSettings');
    expect(text).not.toContain('Mine already');
    const keys = client
      .getQueryCache()
      .getAll()
      .map(({ queryKey }) => queryKey);
    expect(keys).toContainEqual(['moduleSettings', 't1', 'shell', {}]);
    expect(keys).toContainEqual(['moduleSettings', 't1', 'desk', { entity: 'e1' }]);
    expect(Object.keys(moduleSettingsKey('t1', 'desk', { b: 1, a: undefined })[3])).toEqual([
      'a',
      'b',
    ]);
    for (const query of client.getQueryCache().findAll({ queryKey: ['moduleSettings'] })) {
      for (const { options } of query.observers) {
        expect(options).toMatchObject({ refetchInterval: false, refetchOnWindowFocus: false });
      }
    }
  });
});

describe('a module that keeps its settings itself', () => {
  it('is read through its procedure and its declaration, in the same shape', async () => {
    await open('desk', { entity: 'e1' });
    expect(requests).toEqual(['desk.get']);
    expect(call).toHaveBeenCalledWith('desk.get', { entity: 'e1' });
    expect(now()).toMatchObject({
      status: 'ready',
      keeps: 'module',
      version: 4,
      canEdit: true,
      readOnly: false,
      sources: {},
      values: { zone: 'UTC', hours: [{ open: '09:00', close: '17:00' }] },
    });
    expect(now().page).toBeUndefined();
    expect(now().saveOne).toBeUndefined();
    expect(now().reset).toBeUndefined();
    expect(now().descriptions).toEqual([
      {
        key: 'zone',
        field: expect.objectContaining({ kind: 'text' }),
        labelKey: 'desk:zone',
        helpKey: 'desk:zone_help',
        editable: true,
        elsewhere: { href: '/settings/names', labelKey: 'desk:by_name' },
      },
      {
        key: 'hours',
        field: expect.objectContaining({ kind: 'list' }),
        labelKey: 'desk:hours',
        editable: true,
      },
    ]);
    expect(hrefs.at(-1)).toBe('/settings/desk');
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['another shape', { rules: 7 }],
    ['a value that is missing', { rules: { timeZone: 'UTC' }, version: 1 }],
    ['no version', { rules: { timeZone: 'UTC', hours: [] } }],
  ])('an answer that cannot be read is an error, never a crash: %s', async (_, answer) => {
    call.mockResolvedValue(answer);
    await open('desk');
    expect(now()).toMatchObject({ status: 'error', canEdit: false });
    expect(await saveAll({ zone: 'CET' })).toMatchObject({ status: 'refused' });
    expect(writes()).toEqual([]);
  });

  it('may be read only, when the answer says so', async () => {
    desk.mayEdit = false;
    await open('desk');
    expect(now()).toMatchObject({ status: 'ready', canEdit: false });
    expect(await saveAll({ zone: 'CET' })).toEqual(refusedFor('FORBIDDEN'));
    expect(writes()).toEqual([]);
  });

  it('a list of grants means any of them, an empty list nobody', async () => {
    me = meWith({ grants: { look: true, 'desk.manage': true } });
    await open('desk');
    expect(now().canEdit).toBe(true);
    await open('closed');
    expect(now()).toMatchObject({ status: 'ready', canEdit: false, values: { mode: 'a' } });
    expect(await saveAll({ mode: 'b' })).toEqual(refusedFor('FORBIDDEN'));
    expect(requests).toEqual(['desk.get', 'closed.get']);
  });
});

// ---------- who may ----------

describe('without the right', () => {
  // As the server's own menu is for each of them (packages/server/src/shell).
  const without = (to: string) => MENU.filter((entry) => entry.to !== to);
  const locked = MENU.map((e) => (e.to === '/settings/modules' ? { ...e, locked: 'plan' } : e));
  it.each([
    ['no feature', 'shell', { features: ['core'], menu: without('/settings/modules') }],
    ['a locked entry', 'shell', { features: ['core'], menu: locked }],
    ['no grant', 'shell', { grants: { look: true }, menu: without('/settings/modules') }],
    ['a grant that is off', 'shell', { grants: { customize: false }, menu: [] }],
    ['no feature, its own page', 'personal', { features: ['core'], menu: [] }],
    ['no feature, bound', 'desk', { features: ['core'], menu: without('/settings/desk') }],
    ['no grant, bound', 'desk', { grants: { customize: true }, menu: without('/settings/desk') }],
    ['a retired bound entry', 'old', { menu: [...MENU, { to: '/settings/old' }] }],
  ])('%s: nothing is asked, and there is no address', async (_, module, over) => {
    me = meWith(over as never);
    await open(module);
    expect(now()).toMatchObject({ status: 'unavailable', canEdit: false });
    expect(now().page).toBeUndefined();
    expect(now().saveOne ?? now().saveAll).toBeUndefined();
    await act(async () => now().refetch());
    await settle();
    expect(hrefs.at(-1)).toBeNull();
    expect(requests).toEqual([]);
  });

  it.each([
    ['locked', locked],
    ['missing', without('/settings/modules')],
    ['not known yet', null],
  ])('the address follows the menu of the server alone: %s', async (_, menu) => {
    me = meWith({ menu });
    let href: string | null | undefined = '';
    function Link() {
      href = useBlockRuntime('Link').modules?.settingsHref('shell');
      return null;
    }
    await draw(<Link />);
    expect(href).toBeNull();
    expect(requests).toEqual([]);
  });

  it('a bound module that may be read and not changed shows its values', async () => {
    me = meWith({ grants: { look: true } });
    await open('desk');
    expect(now()).toMatchObject({ status: 'ready', canEdit: false, values: { zone: 'UTC' } });
    expect(await saveAll({ zone: 'CET' })).toEqual(refusedFor('FORBIDDEN'));
    expect(requests).toEqual(['desk.get']);
  });

  it('a setting set by us is not sent', async () => {
    await open();
    expect(await save('fixed', 'Mine')).toEqual(refusedFor('FORBIDDEN'));
    expect(await resetOne('fixed')).toEqual(refusedFor('FORBIDDEN'));
    expect(await done(() => now().saveOne?.('nothing', 'x'))).toEqual(refusedFor('NOT_FOUND'));
    expect(writes()).toEqual([]);
  });

  it.each(['restricted', 'shut'])('in the stage %s no write goes out', async (stage) => {
    me = meWith({ stage });
    await open();
    expect(now()).toMatchObject({ status: 'ready', canEdit: false, readOnly: true });
    expect(await save('greeting', 'Welcome')).toEqual(refusedFor('TENANT_READ_ONLY'));
    expect(await resetOne('motto')).toEqual(refusedFor('TENANT_READ_ONLY'));
    await open('desk');
    expect(now()).toMatchObject({ status: 'ready', canEdit: false, readOnly: true });
    expect(await saveAll({ zone: 'CET' })).toEqual(refusedFor('TENANT_READ_ONLY'));
    expect(writes()).toEqual([]);
  });

  it('a button drawn before the right went sends nothing after it', async () => {
    await open();
    const { saveOne, refetch } = now();
    me = meWith({ grants: {}, menu: [] });
    await act(async () => client.invalidateQueries({ queryKey: ME_KEY }));
    await settle();
    requests = [];
    expect(await done(() => saveOne?.('greeting', 'Welcome'))).toEqual(refusedFor('FORBIDDEN'));
    await act(async () => refetch());
    await settle();
    expect(requests).toEqual([]);
  });
});

describe('`me` after a refusal', () => {
  it('a read that is due when the right goes is not sent', async () => {
    await open();
    requests = [];
    await act(async () => {
      client.setQueryData(ME_KEY, meWith({ grants: {}, menu: [] }));
      void client.invalidateQueries({ queryKey: moduleSettingsKey('t1', 'shell') });
    });
    await settle();
    expect(requests).toEqual([]);
    expect(now()).toMatchObject({ status: 'unavailable', descriptions: [] });
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'])(
    '%s of a read asks it once, and not in a circle',
    async (code) => {
      get.mockRejectedValue(refusal(code));
      await open();
      expect(now().status).toBe(code === 'NOT_FOUND' ? 'unavailable' : 'error');
      expect(meReads).toBe(2);
      expect(requests).toEqual(['settings.module.get']);
      // Also when the new `me` has other rights, which empties the cache and reads again.
      me = meWith({ version: 2 });
      await act(async () => now().refetch());
      await settle();
      expect(requests).toHaveLength(3);
      expect(meReads).toBe(4);
    },
  );

  it('any other failure does not ask it', async () => {
    get.mockRejectedValue(lost());
    await open();
    expect(meReads).toBe(1);
  });

  it('a feature switched off meanwhile takes the page away', async () => {
    set.mockRejectedValue(refusal('NOT_FOUND'));
    await open();
    me = meWith({ features: ['core'], menu: [] });
    requests = [];
    expect(await save('greeting', 'Welcome')).toEqual(refusedFor('NOT_FOUND'));
    expect(now()).toMatchObject({ status: 'unavailable', descriptions: [], canEdit: false });
    expect(hrefs.at(-1)).toBeNull();
    expect(meReads).toBe(2);
    expect(requests).toEqual(['settings.module.set']);
  });

  it('a module that is gone at a save is gone here', async () => {
    await open();
    set.mockRejectedValue(refusal('NOT_FOUND'));
    get.mockRejectedValue(refusal('NOT_FOUND'));
    expect(await save('greeting', 'Welcome')).toEqual(refusedFor('NOT_FOUND'));
    expect(now()).toMatchObject({ status: 'unavailable', descriptions: [] });
  });

  it('a setting that became ours at a save is shown so', async () => {
    await open();
    find('greeting').tenantEditable = false;
    set.mockRejectedValue(refusal('FORBIDDEN'));
    expect(await save('greeting', 'Welcome')).toEqual(refusedFor('FORBIDDEN'));
    expect(info('greeting').editable).toBe(false);
  });

  it('keeps what was typed when a save is refused as read-only', async () => {
    set.mockRejectedValue(refusal('TENANT_READ_ONLY'));
    await open();
    me = meWith({ stage: 'restricted' });
    const outcome = await save('greeting', 'Welcome');
    expect(outcome).toEqual(refusedFor('TENANT_READ_ONLY'));
    expect(now()).toMatchObject({ status: 'ready', readOnly: true, canEdit: false });
    expect(now().values.greeting).toBe('Hello');
    expect(meReads).toBe(2);
    expect(writes()).toHaveLength(1);
  });

  it('the outcome comes with the new `me` in the picture', async () => {
    set.mockRejectedValue(refusal('TENANT_READ_ONLY'));
    await open();
    me = meWith({ stage: 'restricted' });
    let known: unknown;
    await done(() =>
      now()
        .saveOne?.('greeting', 'x')
        .then((outcome) => {
          known = (client.getQueryData(ME_KEY) as typeof me).stage;
          return outcome;
        }),
    );
    expect(known).toBe('restricted');
  });

  it('a bound module follows it in the same way', async () => {
    await open('desk');
    call.mockRejectedValueOnce(refusal('TENANT_READ_ONLY'));
    me = meWith({ stage: 'shut' });
    expect(await saveAll({ zone: 'CET' })).toEqual(refusedFor('TENANT_READ_ONLY'));
    expect(now()).toMatchObject({ readOnly: true, canEdit: false, version: 4 });
  });
});

// ---------- writing one setting ----------

describe('a write to the registry', () => {
  it('saves one setting with the version it was read with, then reads again', async () => {
    await open();
    expect(await save('greeting', 'Welcome')).toEqual(SAVED);
    expect(set).toHaveBeenCalledWith({
      module: 'shell',
      key: 'greeting',
      value: 'Welcome',
      expectedVersion: null,
    });
    expect(requests).toEqual(['settings.module.get', 'settings.module.set', 'settings.module.get']);
    expect(now().values.greeting).toBe('Welcome');
    expect(now().sources.greeting).toBe('tenant');
    // The next change names the new version, also when the caller names none.
    await done(() => now().saveOne?.('greeting', 'Welcome again'));
    expect(set.mock.calls[1]?.[0].expectedVersion).toBe(1);
  });

  it('two quick clicks send once', async () => {
    const wait = deferred<{ version: number; changed: boolean }>();
    set.mockReturnValue(wait.promise);
    await open();
    const ended: unknown[] = [];
    await act(async () => {
      for (const value of ['Welcome', 'Welcome', 'Other']) {
        void now()
          .saveOne?.('greeting', value)
          .then((outcome) => ended.push([value, outcome]));
      }
      void now()
        .reset?.('greeting', { version: 1 })
        .then((outcome) => ended.push(['', outcome]));
    });
    // Another value is not said to be saved with the first one.
    expect(ended).toEqual([
      ['Other', refusedFor('BUSY')],
      ['', refusedFor('BUSY')],
    ]);
    expect(set).toHaveBeenCalledTimes(1);
    // Another setting does not wait.
    set.mockImplementation(serverSet);
    expect(await save('count', '8')).toEqual(SAVED);
    await act(async () => wait.resolve({ version: 1, changed: true }));
    await settle();
    expect(ended.slice(2)).toEqual([
      ['Welcome', SAVED],
      ['Welcome', SAVED],
    ]);
  });

  it('one write at a time also over a `me` that changed meanwhile', async () => {
    const wait = deferred<{ version: number; changed: boolean }>();
    set.mockReturnValue(wait.promise);
    await open();
    void now().saveOne?.('greeting', 'Welcome');
    me = meWith({ grants: { customize: true, look: true, other: true } });
    await act(async () => client.invalidateQueries({ queryKey: ME_KEY }));
    await settle();
    expect(await done(() => now().saveOne?.('greeting', 'Other'))).toEqual(refusedFor('BUSY'));
    expect(set).toHaveBeenCalledTimes(1);
    await act(async () => wait.reject(lost()));
    await settle();
    set.mockImplementation(serverSet);
    expect(await save('greeting', 'Other')).toEqual(SAVED);
  });

  it('goes back to the inherited value, naming the version', async () => {
    await open();
    expect(await resetOne('motto')).toEqual(SAVED);
    expect(reset).toHaveBeenCalledWith({ module: 'shell', key: 'motto', expectedVersion: 3 });
    expect(now().values.motto).toBe('Given');
    expect(now().sources.motto).toBe('preset');
    expect(info('motto')).toMatchObject({ own: false, version: 4 });
  });

  it("never overwrites a colleague's value that a later read brought in", async () => {
    await open();
    const { version } = info('greeting');
    colleague('greeting', 'Theirs', 5);
    await readAgain();
    expect(info('greeting').version).toBe(5);
    expect(await save('greeting', 'Mine', version)).toMatchObject({
      status: 'conflict',
      current: { greeting: 'Theirs' },
    });
    expect(set.mock.calls[1]?.[0].expectedVersion).toBeNull();
    expect(find('greeting').value).toBe('Theirs');
  });

  it('conflict: shows the newest value beside the typed one; "Use mine" saves over it', async () => {
    await open();
    colleague('greeting', 'Theirs', 5);
    const outcome = await save('greeting', 'Mine');
    expect(outcome).toEqual({
      status: 'conflict',
      current: { greeting: 'Theirs', count: '7', motto: 'Mine already', fixed: 'Locked' },
    });
    expect(now().values.greeting).toBe('Theirs');
    expect(await save('greeting', 'Mine too')).toEqual(SAVED);
    expect(set.mock.calls[1]?.[0]).toMatchObject({ value: 'Mine too', expectedVersion: 5 });
  });

  it('a conflict for any other reason is one too', async () => {
    await open();
    set.mockRejectedValue(refusal('CONFLICT', { reason: 'busy' }));
    expect(await save('greeting', 'Mine')).toMatchObject({ status: 'conflict' });
  });

  it('conflict: no old value is shown as the newest when it cannot be read', async () => {
    await open();
    colleague('greeting', 'Theirs', 5);
    get.mockRejectedValue(lost());
    expect(await save('greeting', 'Mine')).toEqual({ status: 'conflict', current: {} });
    expect(now()).toMatchObject({ status: 'ready', canEdit: true });
    expect(now().error).toBeDefined();
  });

  it('a reset that lost the race shows the newest value and says so', async () => {
    await open();
    colleague('motto', 'Theirs', 4);
    expect(await resetOne('motto')).toMatchObject({
      status: 'conflict',
      current: { motto: 'Theirs' },
    });
    expect(now().values.motto).toBe('Theirs');
  });

  it('a reset that lost the race while something was typed offers both values', async () => {
    await open();
    const { version } = info('motto');
    colleague('motto', 'Theirs', 4);
    await readAgain();
    expect(await resetOne('motto', version)).toMatchObject({
      status: 'conflict',
      current: { motto: 'Theirs' },
    });
    expect(reset.mock.calls[0]?.[0].expectedVersion).toBe(3);
    // The way back to the inherited value is open again.
    expect(await resetOne('motto')).toEqual(SAVED);
    expect(reset.mock.calls[1]?.[0].expectedVersion).toBe(4);
  });

  it("a reset over a colleague's first value, typed over meanwhile, offers both values", async () => {
    await open();
    colleague('greeting', 'Theirs', 1);
    await readAgain();
    expect(await resetOne('greeting', null)).toMatchObject({
      status: 'conflict',
      current: { greeting: 'Theirs' },
    });
    expect(reset).not.toHaveBeenCalled();
  });

  it('a reset where there is no own value sends nothing', async () => {
    await open();
    expect(await resetOne('greeting')).toEqual(SAVED);
    expect(writes()).toEqual([]);
  });

  it("the old value typed again over a colleague's change can be saved, and meets the choice", async () => {
    await open();
    colleague('greeting', 'Theirs', 5);
    await readAgain();
    expect(await save('greeting', 'Hello', null)).toMatchObject({
      status: 'conflict',
      current: { greeting: 'Theirs' },
    });
    expect(find('greeting').value).toBe('Theirs');
  });

  it('a save and a reset that arrived although their answers were lost are said as done', async () => {
    set.mockImplementationOnce(async (sent) => {
      await serverSet(sent);
      throw lost();
    });
    reset.mockImplementationOnce(async (sent) => {
      await serverReset(sent);
      throw lost();
    });
    await open();
    expect(await save('greeting', 'Welcome')).toEqual(SAVED);
    expect(await resetOne('greeting')).toEqual(SAVED);
    expect(now().values.greeting).toBe('Hello');
    expect(writes()).toHaveLength(2);
  });

  it('a lost answer is recognised when the server trimmed the text', async () => {
    set.mockImplementationOnce(async (sent) => {
      await serverSet(sent);
      throw lost();
    });
    await open();
    expect(await save('greeting', ' Welcome ')).toEqual(SAVED);
    expect(now().values.greeting).toBe('Welcome');
  });

  it('a save that did not arrive is not said as saved because its trimmed text is in force', async () => {
    set.mockRejectedValue(lost());
    await open();
    expect(await save('motto', 'Mine already ')).toMatchObject({ status: 'refused' });
    // Nor because a colleague's value came and went.
    find('greeting').tenantVersion = 2;
    expect(await save('greeting', 'Hello ', null)).toMatchObject({ status: 'refused' });
  });

  it("a try again after a lost answer and a lost read is no colleague's change", async () => {
    set.mockImplementationOnce(async (sent) => {
      await serverSet(sent);
      throw lost();
    });
    await open();
    get.mockRejectedValueOnce(lost());
    expect(await save('greeting', 'Welcome', null)).toMatchObject({ status: 'refused' });
    expect(await save('greeting', 'Welcome', null)).toEqual(SAVED);
    expect(set).toHaveBeenCalledTimes(2);
    expect(find('greeting').tenantVersion).toBe(1);
  });

  it('"Use mine" that failed is not asked for again', async () => {
    await open();
    colleague('greeting', 'Theirs', 5);
    await save('greeting', 'Mine');
    set.mockRejectedValueOnce(lost());
    expect(await save('greeting', 'Mine', 5)).toMatchObject({ status: 'refused' });
    expect(await save('greeting', 'Mine', 5)).toEqual(SAVED);
    expect(find('greeting').value).toBe('Mine');
  });

  it('a lost answer is compared with a read of its own, also when another save drops that read', async () => {
    await open();
    const mine = deferred<{ version: number; changed: boolean }>();
    const reads = deferred<void>();
    set.mockReturnValueOnce(mine.promise);
    const first: unknown[] = [];
    await act(async () => {
      void now()
        .saveOne?.('greeting', 'Welcome', { version: null })
        .then((o) => first.push(o));
    });
    get.mockImplementationOnce(async ({ module }) => {
      const answer = viewOf(module);
      await reads.promise;
      return answer;
    });
    await serverSet({ module: 'shell', key: 'greeting', value: 'Welcome', expectedVersion: null });
    await act(async () => mine.reject(lost()));
    // The read after the lost answer is under way: the save of another setting takes its place.
    expect(await save('count', '8')).toEqual(SAVED);
    await act(async () => reads.resolve());
    await settle();
    expect(first).toEqual([SAVED]);
    expect(now().values).toMatchObject({ greeting: 'Welcome', count: '8' });
  });

  it('a lost answer between the two factors of a sign-in is compared once, after them', async () => {
    await open();
    requests = [];
    set.mockImplementationOnce(async (input) => {
      await serverSet(input);
      beginRest();
      throw lost();
    });
    const ended: unknown[] = [];
    await act(async () => {
      void now()
        .saveOne?.('greeting', 'Welcome', { version: null })
        .then((outcome) => ended.push(outcome));
    });
    await settle();
    expect(ended).toEqual([]);
    expect(requests).toEqual(['settings.module.set']);
    await act(async () => endRest(async () => true));
    await settle();
    expect(ended).toEqual([SAVED]);
    expect(now().values.greeting).toBe('Welcome');
    expect(requests).toEqual(['settings.module.set', 'settings.module.get']);
  });

  it('a lost answer is compared also after the clock of the device was set back', async () => {
    await open();
    set.mockImplementationOnce(async (input) => {
      await serverSet(input);
      throw lost();
    });
    const before = Date.now() - 3_600_000;
    // It goes on by itself after a while, so that a loop that waits for it fails here and ends.
    let asked = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => {
      asked += 1;
      return asked < 5_000 ? before : before + 7_200_000;
    });
    try {
      expect(await save('greeting', 'Welcome')).toEqual(SAVED);
      expect(asked).toBeLessThan(5_000);
    } finally {
      clock.mockRestore();
    }
    expect(requests).toEqual(['settings.module.get', 'settings.module.set', 'settings.module.get']);
  });

  it('a read asked before a save that answers later brings no old value back', async () => {
    await open();
    const old = deferred<never>();
    const before = viewOf('shell');
    get.mockReturnValueOnce(old.promise);
    await act(async () => now().refetch());
    expect(await save('greeting', 'Welcome')).toEqual(SAVED);
    await act(async () => old.resolve(before));
    await settle();
    expect(now().values.greeting).toBe('Welcome');
  });

  it('nor when the page was left meanwhile, so that no read follows the save', async () => {
    await open();
    const old = deferred<never>();
    const wait = deferred<{ version: number; changed: boolean }>();
    const before = viewOf('shell');
    get.mockReturnValueOnce(old.promise);
    set.mockReturnValueOnce(wait.promise);
    await act(async () => {
      now().refetch();
      void now().saveOne?.('greeting', 'Welcome');
    });
    await draw(null);
    await act(async () => wait.resolve({ version: 1, changed: true }));
    await act(async () => old.resolve(before));
    await settle();
    const kept = client.getQueryData(moduleSettingsKey('t1', 'shell')) as { settings: Row[] };
    expect(kept.settings[0]).toMatchObject({ value: 'Welcome', tenantVersion: 1 });
  });

  it('what a save and a reset did stands when no read after them succeeds', async () => {
    Object.assign(find('greeting'), {
      tenant: { value: 3, version: 2, valid: false },
      tenantVersion: 2,
    });
    issues = [{ layer: 'tenant', key: 'greeting', reason: 'invalid_value', codes: [] }];
    await open();
    expect(info('greeting').skipped).toEqual(['tenant']);
    get.mockRejectedValue(lost());
    expect(await save('greeting', 'Welcome')).toEqual(SAVED);
    expect(info('greeting')).toMatchObject({ skipped: [], own: true, version: 3 });
    expect(await save('greeting', 'Welcome again')).toEqual(SAVED);
    expect(set.mock.calls[1]?.[0].expectedVersion).toBe(3);
    expect(await resetOne('motto')).toEqual(SAVED);
    expect(now().values.motto).toBe('Given');
    expect(now().sources.motto).toBe('preset');
    expect(info('motto').own).toBe(false);
  });

  it('shows the saved value when the read after the save fails', async () => {
    await open();
    get.mockRejectedValue(lost());
    expect(await save('greeting', 'Welcome')).toEqual(SAVED);
    expect(now()).toMatchObject({ status: 'ready', values: { greeting: 'Welcome' } });
    expect(now().sources.greeting).toBe('tenant');
    expect(now().error).toBeDefined();
  });

  it('a reset leaves a version behind, which the next value names', async () => {
    await open();
    await resetOne('motto');
    await save('motto', 'New');
    expect(set.mock.calls[0]?.[0]).toMatchObject({ value: 'New', expectedVersion: 4 });
  });

  it('a stored value that no longer fits is not on screen, and what is typed is what is sent', async () => {
    Object.assign(find('greeting'), {
      tenant: { value: { old: 'shape' }, version: 2, valid: false },
      tenantVersion: 2,
    });
    await open();
    expect(now().values.greeting).toBe('Hello');
    expect(now().sources.greeting).toBe('default');
    await save('greeting', 'Hello you');
    expect(set.mock.calls[0]?.[0]).toMatchObject({ value: 'Hello you', expectedVersion: 2 });
  });

  it('names a stored value that no longer fits, at its setting', async () => {
    Object.assign(find('greeting'), {
      tenant: { value: 3, version: 2, valid: false },
      tenantVersion: 2,
    });
    issues = [
      { layer: 'tenant', key: 'greeting', reason: 'invalid_value', codes: ['invalid_type'] },
      { layer: 'preset', key: 'count', reason: 'invalid_value', codes: ['too_big'] },
      { layer: 'tenant', key: 'fixed', reason: 'scope_not_allowed', codes: [] },
      { layer: 'tenant', key: 'gone.key', reason: 'unknown_key', codes: [] },
    ];
    await open();
    expect(now().descriptions.map(({ key, skipped }) => [key, skipped])).toEqual([
      ['greeting', ['tenant']],
      ['count', ['preset']],
      ['motto', []],
      ['fixed', ['tenant']],
    ]);
    expect(now().unknownKeys).toEqual(['gone.key']);
  });

  it('an answer that comes after the page was left is kept and moves nobody', async () => {
    await open();
    const wait = deferred<{ version: number; changed: boolean }>();
    set.mockReturnValue(wait.promise);
    await act(async () => void now().saveOne?.('greeting', 'Welcome'));
    await draw(null);
    requests = [];
    await act(async () => wait.resolve({ version: 1, changed: true }));
    await settle();
    expect(requests).toEqual([]);
    const kept = client.getQueryData(moduleSettingsKey('t1', 'shell')) as { settings: Row[] };
    expect(kept.settings[0]?.value).toBe('Welcome');
  });

  it('a value that cannot be sent is refused, and never rejects', async () => {
    await open();
    const circle: Doc = {};
    circle.self = circle;
    expect(await save('greeting', circle)).toMatchObject({ status: 'refused' });
    expect(await save('greeting', 10n)).toMatchObject({ status: 'refused' });
    expect(writes()).toEqual([]);
  });
});

// ---------- what was wrong ----------

describe('problems', () => {
  const problemsAfter = async (key: string, error: unknown) => {
    set.mockRejectedValueOnce(error);
    expect(await save(key, 'Bad')).toMatchObject({ status: 'refused' });
    return now().problems;
  };

  it('puts a refused value at its place, until it is saved again', async () => {
    await open();
    const first = refusal('VALIDATION', { issues: [{ path: 'value', code: 'too_big' }] });
    expect(await problemsAfter('greeting', first)).toEqual([{ path: 'greeting', code: 'too_big' }]);
    // The refusal of one setting stays while another one is saved.
    expect(await save('count', '8')).toEqual(SAVED);
    const second = refusal('VALIDATION', { issues: [{ path: 'value', code: 'duplicate' }] });
    expect(await problemsAfter('count', second)).toEqual([
      { path: 'greeting', code: 'too_big' },
      { path: 'count', code: 'duplicate' },
    ]);
    expect(await save('greeting', 'Good')).toEqual(SAVED);
    expect(now().problems).toEqual([{ path: 'count', code: 'duplicate' }]);
    // No read follows a refusal of the value.
    expect(now().values.count).toBe('8');
    // Nor do they follow into another module.
    await open('newer');
    expect(now().problems).toEqual([]);
  });

  it('puts a refusal inside a value at its entry', async () => {
    await open();
    const error = refusal('VALIDATION', {
      issues: [
        { path: 'value.1', code: 'too_big' },
        { path: 'value.2.user', code: 'not_a_code_we_know' },
      ],
    });
    expect(await problemsAfter('greeting', error)).toEqual([
      { path: 'greeting.1', code: 'too_big' },
      { path: 'greeting.2.user', code: 'invalid_value' },
    ]);
  });

  it('a refusal without a place stands at its setting', async () => {
    await open();
    const invalid = [{ path: 'greeting', code: 'invalid_value' }];
    for (const error of [
      refusal('VALIDATION', { issues: [{ path: 'key', code: 'too_big' }, { code: 'custom' }] }),
      refusal('VALIDATION', { issues: [{ path: 'value' }] }),
      refusal('BAD_REQUEST', { issues: [{ path: ['key'], code: 'too_big' }] }),
    ]) {
      expect(await problemsAfter('greeting', error)).toEqual(invalid);
    }
    expect(await problemsAfter('greeting', refusal('VALIDATION'))).toEqual([]);
  });

  it('says that a value is too large when the contract refuses it', async () => {
    await open();
    const error = refusal('BAD_REQUEST', { issues: [{ path: ['value'], message: 'at most' }] });
    expect(await problemsAfter('greeting', error)).toEqual([
      { path: 'greeting', code: 'too_large' },
    ]);
    expect(requests.filter((name) => name.endsWith('get'))).toHaveLength(1);
  });

  it('of a bound module stand where `write.paths` says', async () => {
    await open('desk');
    call.mockRejectedValueOnce(
      refusal('VALIDATION', {
        issues: [
          { path: 'rules.timeZone', code: 'zone_unknown' },
          { path: 'rules.hours.0.close', code: 'too_small' },
          { path: 'rules', code: 'custom' },
        ],
      }),
    );
    expect(await saveAll({ zone: 'Nowhere' })).toEqual(refusedFor('VALIDATION'));
    expect(now().problems).toEqual([
      { path: 'zone', code: 'invalid_value' },
      { path: 'hours.0.close', code: 'too_small' },
    ]);
    call.mockRejectedValueOnce(
      refusal('BAD_REQUEST', {
        issues: [
          { path: ['rules', 'hours', 1, { key: 'open' }], code: 'invalid_format' },
          { path: ['rules', 'timeZoned'], code: 'too_big' },
        ],
      }),
    );
    await saveAll({ zone: 'CET' });
    expect(now().problems).toEqual([{ path: 'hours.1.open', code: 'invalid_format' }]);
    expect(await saveAll({ zone: 'CET' })).toEqual(SAVED);
    expect(now().problems).toEqual([]);
  });

  it('of a module with one setting stand at it, also without a place', async () => {
    await open('mode');
    call.mockRejectedValueOnce(refusal('VALIDATION', { issues: [{ path: '', code: 'custom' }] }));
    await saveAll({ mode: 'c' });
    expect(now().problems).toEqual([{ path: 'mode', code: 'invalid_value' }]);
  });
});

// ---------- writing a whole form ----------

describe('a write to a bound module', () => {
  it('is one call with the version read, and sends back what nobody here knows', async () => {
    await open('desk', { entity: 'e1' });
    expect(await saveAll({ zone: 'CET' }, 4)).toEqual(SAVED);
    expect(call.mock.calls[1]).toEqual([
      'desk.set',
      {
        entity: 'e1',
        expectedVersion: 4,
        rules: {
          timeZone: 'CET',
          // Left out by the caller, so as it was.
          hours: [{ open: '09:00', close: '17:00' }],
          later: 'kept',
        },
      },
    ]);
    expect(requests).toEqual(['desk.get', 'desk.set', 'desk.get']);
    expect(now()).toMatchObject({ version: 5, values: { zone: 'CET' } });
  });

  it('conflict: both values, and "Use mine" stands on the new version', async () => {
    await open('desk');
    desk = { rules: { ...desk.rules, timeZone: 'EST' }, version: 5 };
    expect(await saveAll({ zone: 'CET' }, 4)).toMatchObject({
      status: 'conflict',
      current: { zone: 'EST' },
    });
    expect(now().version).toBe(5);
    expect(await saveAll({ zone: 'CET' })).toEqual(SAVED);
    expect(desk).toMatchObject({ version: 6, rules: { timeZone: 'CET', later: 'kept' } });
  });

  it('a version somebody else saved meanwhile is never written over', async () => {
    await open('desk');
    desk = { rules: { ...desk.rules, timeZone: 'EST' }, version: 5 };
    await act(async () => now().refetch());
    await settle();
    expect(now().version).toBe(5);
    expect(await saveAll({ zone: 'CET' }, 4)).toMatchObject({ status: 'conflict' });
    expect(desk.rules.timeZone).toBe('EST');
  });

  it('nor is a first version that came in where the person saw none', async () => {
    await open('desk');
    expect(await saveAll({ zone: 'CET' }, null)).toMatchObject({
      status: 'conflict',
      current: { zone: 'UTC' },
    });
    expect(call.mock.calls[1]?.[1]).toMatchObject({ expectedVersion: null });
    expect(desk).toMatchObject({ version: 4, rules: { timeZone: 'UTC' } });
  });

  it('a lost answer is compared with what is in force, trimmed', async () => {
    await open('desk');
    call.mockImplementationOnce(async (_, input) => {
      const { rules } = input as DeskInput;
      desk = { rules: { ...rules, timeZone: 'CET' }, version: 5 };
      throw lost();
    });
    expect(await saveAll({ zone: ' CET ' })).toEqual(SAVED);
    call.mockRejectedValueOnce(lost());
    expect(await saveAll({ zone: 'CET ' })).toMatchObject({ status: 'refused' });
  });

  it('a try again after a lost answer and a lost read is no conflict', async () => {
    await open('desk');
    call
      .mockImplementationOnce(async (procedure, input) => {
        await serverCall(procedure, input);
        throw lost();
      })
      .mockRejectedValueOnce(lost());
    expect(await saveAll({ zone: 'CET' }, 4)).toMatchObject({ status: 'refused' });
    expect(await saveAll({ zone: 'CET' }, 4)).toEqual(SAVED);
    expect(desk.version).toBe(5);
  });

  it('what was saved stands when no read after it succeeds, and the next names its version', async () => {
    await open('desk');
    call.mockImplementation(async (procedure, input) => {
      if (procedure === 'desk.get') throw lost();
      return serverCall(procedure, input);
    });
    expect(await saveAll({ zone: 'CET' })).toEqual(SAVED);
    expect(now()).toMatchObject({ status: 'ready', version: 5, values: { zone: 'CET' } });
    expect(await saveAll({ zone: 'EST' })).toEqual(SAVED);
    expect(desk.version).toBe(6);
  });

  it('one write at a time for the whole module', async () => {
    await open('desk');
    const wait = deferred<unknown>();
    call.mockReturnValueOnce(wait.promise);
    let first: unknown;
    await act(async () => {
      void now()
        .saveAll?.({ zone: 'CET' })
        .then((outcome) => {
          first = outcome;
        });
    });
    expect(await saveAll({ hours: [] })).toEqual(refusedFor('BUSY'));
    await act(async () => wait.resolve({ version: 5 }));
    await settle();
    expect(first).toEqual(SAVED);
    expect(writes()).toEqual(['desk.set']);
  });

  it('a module without a version sends none, and the last save wins', async () => {
    await open('mode');
    expect(now()).toMatchObject({ status: 'ready', version: null, values: { mode: 'a' } });
    mode = 'b';
    expect(await saveAll({ mode: 'c' }, 7)).toEqual(SAVED);
    expect(call.mock.calls[1]).toEqual(['mode.set', { mode: 'c' }]);
    expect(now()).toMatchObject({ version: null, values: { mode: 'c' } });
    call.mockImplementationOnce(async (procedure, input) => {
      await serverCall(procedure, input);
      throw lost();
    });
    expect(await saveAll({ mode: 'd' })).toEqual(SAVED);
  });
});

// ---------- somebody else ----------

describe('another user signing in', () => {
  /** In the same browser, in another tab: the next `me` names them. */
  const other = async (over: Parameters<typeof meWith>[0] = {}) => {
    me = meWith({ user: 'u2', ...over });
    await act(async () => client.invalidateQueries({ queryKey: ME_KEY }));
    await settle();
  };

  it('a read of the first one that answers late is not shown to them', async () => {
    const late = deferred<never>();
    get.mockReturnValueOnce(late.promise);
    await open();
    const answer = viewOf('shell');
    await other({ grants: {}, menu: [] });
    drawn = [];
    await act(async () => late.resolve(answer));
    await settle();
    await open();
    expect(drawn.every(({ status }) => status === 'unavailable')).toBe(true);
    expect(client.getQueryData(moduleSettingsKey('t1', 'shell'))).toBeUndefined();
    expect(requests).toEqual(['settings.module.get']);
  });

  it('a save of the first one is not sent as theirs, nor is its answer kept', async () => {
    await open();
    const { saveOne, reset: back, refetch } = now();
    const wait = deferred<{ version: number; changed: boolean }>();
    set.mockReturnValueOnce(wait.promise);
    let first: unknown;
    void saveOne?.('greeting', 'Of the first').then((outcome) => {
      first = outcome;
    });
    await other();
    requests = [];
    const before = meReads;
    await act(async () => wait.resolve({ version: 1, changed: true }));
    await settle();
    expect(first).toEqual(refusedFor('UNAUTHENTICATED'));
    expect(now().values.greeting).toBe('Hello');
    expect(await done(() => saveOne?.('greeting', 'Again'))).toMatchObject({ status: 'refused' });
    expect(await done(() => back?.('motto'))).toMatchObject({ status: 'refused' });
    await act(async () => refetch());
    await settle();
    expect(requests).toEqual([]);
    expect(meReads).toBe(before);
  });

  it('a lost answer of the first one starts no read as theirs', async () => {
    await open('desk');
    const wait = deferred<unknown>();
    call.mockReturnValueOnce(wait.promise);
    void now().saveAll?.({ zone: 'CET' });
    await other();
    requests = [];
    await act(async () => wait.reject(lost()));
    await settle();
    expect(requests).toEqual([]);
    // What the first one had under way does not hold up the next.
    expect(await saveAll({ zone: 'EST' })).toEqual(SAVED);
  });
});

// ---------- the member ----------

describe('the member `modules`', () => {
  const memberOf = async (over: RuntimeApi) => {
    let seen: ReturnType<typeof useBlockRuntime> | undefined;
    function Look() {
      seen = useBlockRuntime('Look');
      return null;
    }
    await draw(<Look />, over);
    return seen?.modules;
  };

  it('is there when `call` is a property of its own, not when the client answers any name', async () => {
    const { call: _call, ...rest } = api as RuntimeApi & { call: unknown };
    const any = new Proxy(rest, {
      get: (from, name) => Reflect.get(from, name) ?? (() => {}),
    }) as unknown as RuntimeApi;
    expect(any.call).toBeTypeOf('function');
    expect(await memberOf(any)).toBeUndefined();
    // Whether it is there holds for as long as a runtime lives: the other client gets its own.
    await act(async () => root.render(null));
    expect(await memberOf(api)).toBeDefined();
  });

  it('answers `unavailable` for a name of settings asked as a view, and for operations', async () => {
    const modules = await memberOf(api);
    expect(modules?.view('members.all')).toBeNull();
    expect(modules?.operation('members.remove')).toBeNull();
    expect(await modules?.run('members.remove', {})).toEqual({ status: 'unavailable' });
    const answers: unknown[] = [];
    function Views() {
      for (const view of ['members.all', 'shell', 'desk']) {
        answers.push([view, useModuleRows({ view }).status, useModuleRow({ view }).status]);
      }
      return null;
    }
    await draw(<Views />);
    await vi.waitFor(() =>
      expect(answers.slice(-3)).toEqual(
        ['members.all', 'shell', 'desk'].map((view) => [view, 'unavailable', 'unavailable']),
      ),
    );
    expect(requests).toEqual([]);
  });

  it('puts the settings over what gives the rest', () => {
    const base = { view: () => null, run: vi.fn(), settings: () => null } as never;
    const input = {
      api,
      client,
      cache: { mine: () => true } as never,
      tenantId: 't1',
      features: [],
      grants: {},
      stage: undefined,
      menu: undefined,
      layer: undefined,
    };
    const over = withModuleSettings(base, input);
    expect(over?.run).toBe((base as { run: unknown }).run);
    expect(over?.settings).not.toBe((base as { settings: unknown }).settings);
  });

  it('a client without the settings of the registry has those of no module there', async () => {
    const { settings: _settings, ...rest } = api as RuntimeApi & { settings: unknown };
    await draw(<Probe module="shell" />, rest as unknown as RuntimeApi);
    expect(now().status).toBe('unavailable');
    await draw(<Probe module="desk" />, rest as unknown as RuntimeApi);
    expect(now().status).toBe('ready');
  });

  it('is the same object while only a number of `me` changed', async () => {
    const before = await memberOf(api);
    me = { ...meWith(), inbox: { unread: 3 } } as never;
    await act(async () => client.invalidateQueries({ queryKey: ME_KEY }));
    expect(await memberOf(api)).toBe(before);
  });
});

it('what is written out here is what the registry and the real catalogue say', async () => {
  expect(MODULE_NAME).toEqual(MODULE_PATTERN);
  const { default: entries } = await vi.importActual<{ default: Doc[] }>(
    '../../../module-registry/src/catalogue.json',
  );
  const registry = entries.filter(({ kind, keeps }) => kind === 'settings' && keeps === 'registry');
  expect(registry.length).toBeGreaterThan(0);
  for (const { read, write } of registry) {
    expect(read).toMatchObject(REGISTRY_RIGHTS);
    expect(write).toMatchObject(REGISTRY_RIGHTS);
  }
});

describe('the catalogue', () => {
  it('is loaded with the first address asked for, and `modules` is a new one once then', async () => {
    // Modules of their own, in which nothing was asked for yet.
    vi.resetModules();
    const fresh = await import('../../src/index.ts');
    const blocks = await import('@erp/blocks');
    const seen: unknown[] = [];
    const answers: (string | null | undefined)[] = [];
    let asks = false;
    function Look() {
      const { modules } = blocks.useBlockRuntime('Look');
      if (seen.at(-1) !== modules) seen.push(modules);
      if (asks) answers.push(modules?.settingsHref('shell'));
      return null;
    }
    const other = fresh.createRuntimeQueryClient({ poll: false });
    const show = async () => {
      await act(async () =>
        root.render(
          <fresh.RuntimeDataProvider api={api} queryClient={other}>
            <Look />
          </fresh.RuntimeDataProvider>,
        ),
      );
      await settle();
    };
    await show();
    await show();
    expect(seen).toHaveLength(1);
    asks = true;
    await show();
    await vi.waitFor(async () => {
      await settle();
      expect(seen).toHaveLength(2);
    });
    expect(answers[0]).toBeNull();
    expect(answers.at(-1)).toBe('/settings/modules/shell');
    await show();
    expect(seen).toHaveLength(2);
    expect(requests).toEqual([]);
  });

  it('a page with a view and settings reads each once, and `modules` then stays the same', async () => {
    vi.resetModules();
    const fresh = await import('../../src/index.ts');
    const blocks = await import('@erp/blocks');
    const seen: unknown[] = [];
    let rowsNow: string | undefined;
    let deskNow: SettingsAccess | undefined;
    function Look() {
      const { modules } = blocks.useBlockRuntime('Look');
      if (seen.at(-1) !== modules) seen.push(modules);
      return null;
    }
    function View() {
      rowsNow = blocks.useModuleRows({ view: 'desk.rows' }).status;
      return null;
    }
    function Desk() {
      deskNow = blocks.useModuleSettings('desk') as SettingsAccess;
      return null;
    }
    const other = fresh.createRuntimeQueryClient({ poll: false });
    await act(async () =>
      root.render(
        <fresh.RuntimeDataProvider api={api} queryClient={other}>
          <Look />
          <View />
          <Suspense>
            <Desk />
          </Suspense>
        </fresh.RuntimeDataProvider>,
      ),
    );
    await vi.waitFor(async () => {
      await settle();
      expect([rowsNow, deskNow?.status]).toEqual(['success', 'ready']);
    });
    // New once for the views and once for the settings, whichever came first.
    const made = seen.length;
    expect(made).toBeLessThanOrEqual(3);
    expect([...requests].sort()).toEqual(['desk.get', 'desk.rows']);
    await act(async () => other.invalidateQueries({ queryKey: ME_KEY }));
    await settle();
    expect(seen).toHaveLength(made);
    expect(await done(() => deskNow?.saveAll?.({ zone: 'CET' }))).toEqual(SAVED);
    expect(deskNow?.values.zone).toBe('CET');
    expect(seen).toHaveLength(made);
  });
});
