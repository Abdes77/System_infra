// What the API client tells the app about a module's settings and about "Data on devices"
// (TBLK4S02b): `settings-saved`, `settings-refused` and `device-mode`, and what the app does on
// hearing them. The client is the real one (oRPC, the interceptors, `call` with its catalogue);
// only the link's `fetch` is a fake server. IndexedDB is in memory, as in device-settings.test.ts.
// Each test loads the app's modules afresh.
import { wipeAllDeviceCopies } from '@erp/runtime';
import { QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawKey, rawRows } from '../../../packages/runtime/test/device/fake-idb.ts';

const server = vi.hoisted(() => ({
  /** The calls in the order they arrived, as procedure names. */
  asked: [] as string[],
  handlers: new Map<string, (input: unknown) => unknown>(),
}));

vi.mock('@orpc/client/fetch', async (original) => {
  const real = await original<typeof import('@orpc/client/fetch')>();
  const fetch = async (request: Request) => {
    const procedure = new URL(request.url).pathname.replace('/api/rpc/', '').replaceAll('/', '.');
    const text = await request.clone().text();
    const input = text ? (JSON.parse(text) as { json?: unknown }).json : undefined;
    server.asked.push(procedure);
    try {
      return Response.json({ json: await server.handlers.get(procedure)?.(input) });
    } catch (error) {
      const code = (error as Error).message;
      const json = { defined: true, code, status: 400, message: code };
      return Response.json({ json }, { status: 400 });
    }
  };
  return {
    ...real,
    RPCLink: class extends real.RPCLink<Record<never, never>> {
      constructor(options: ConstructorParameters<typeof real.RPCLink>[0]) {
        super({ ...options, fetch });
      }
    },
  };
});
// No module of the shipped catalogue keeps its settings under a procedure `call` may send yet.
vi.mock('@erp/module-registry/catalogue.json', () => ({
  default: [
    {
      kind: 'settings',
      keeps: 'module',
      read: { procedure: 'settings.module.get' },
      write: { procedure: 'settings.module.set' },
    },
    { kind: 'operation', procedure: 'device.settingsSet' },
  ],
}));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const ME = {
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: { customize: true },
  features: ['core', 'device.copy', 'settings.module'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
};
const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};

function opened() {
  return {
    mode: 'device',
    storeId: 'AAAAAAAAAAAAAAAAAAAAAA',
    key: rawKey().raw,
    fresh: true,
    me: ME,
    types: [],
    same: [],
    changed: [],
    checkedAt: '2026-12-08T00:00:00.000Z',
  };
}

const refuse = (code: string) => () => {
  throw new Error(code);
};
const asked = (procedure: string) => server.asked.filter((p) => p === procedure).length;

async function loadApp() {
  const device = await import('../src/device.ts');
  const app = await import('../src/api.ts');
  return { device, app };
}
type App = Awaited<ReturnType<typeof loadApp>>;
let loaded: App;
let stops: (() => void)[] = [];

async function turns(n = 60): Promise<void> {
  for (let k = 0; k < n; k++) await new Promise<void>((resolve) => setImmediate(resolve));
}
async function eventually(check: () => boolean, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!check() && performance.now() < end) await turns(1);
}

/** Every settings and device event, in the order the app hears them. */
function hear(app: App['app']) {
  const heard: [string, unknown][] = [];
  for (const name of ['settings-saved', 'settings-refused', 'device-mode'] as const) {
    stops.push(app.onAppEvent<unknown>(name, (detail) => heard.push([name, detail])));
  }
  return heard;
}

/** Shows `me` in the app's client, as the shell does, and waits for its first reading. */
async function showMe({ app }: App): Promise<void> {
  stops.push(new QueryObserver(app.queryClient, app.meQuery()).subscribe(() => {}));
  await eventually(() => app.queryClient.getQueryData(['me']) !== undefined);
  await turns();
  server.asked.length = 0;
}

beforeEach(async () => {
  vi.resetModules();
  await wipeAllDeviceCopies();
  server.asked.length = 0;
  server.handlers = new Map<string, (input: unknown) => unknown>([
    ['me.get', () => ME],
    ['config.resolved', () => RESOLVED],
    ['branding.get', () => ({ name: 'Acme', logoUrl: null })],
    ['device.open', opened],
    ['device.settingsSet', (input) => input],
    ['settings.module.set', () => ({ version: 2, changed: true })],
    ['settings.module.reset', () => ({ changed: true })],
  ]);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
  );
  window.history.replaceState(null, '', '/');
  loaded = await loadApp();
});

afterEach(async () => {
  for (const stop of stops) stop();
  stops = [];
  loaded.app.emitAppEvent('signed-out');
  await turns();
  await wipeAllDeviceCopies();
  vi.unstubAllGlobals();
});

const SET = { module: 'shell', key: 'greeting', value: 'Hi', expectedVersion: 1 };
const RESET = { module: 'shell', key: 'greeting', expectedVersion: 1 };

describe('settings-saved', () => {
  it('is raised by set and reset, from the api, a preview client and call', async () => {
    const { app } = loaded;
    const heard = hear(app);
    await app.api.settings.module.set(SET);
    await app.api.settings.module.reset(RESET);
    await app.previewApi.settings.module.set(SET);
    await app.api.call('settings.module.set', SET);
    await app.previewApi.call('settings.module.set', SET);
    expect(heard).toEqual(Array(5).fill(['settings-saved', undefined]));
  });

  it('reads me once for one save and marks the module pages as old', async () => {
    const { app } = loaded;
    await showMe(loaded);
    app.queryClient.setQueryData(['settings-module', 'shell'], { settings: [] });
    await app.api.call('settings.module.set', SET);
    await turns();
    expect(asked('me.get')).toBe(1);
    expect(app.queryClient.getQueryState(['settings-module', 'shell'])?.isInvalidated).toBe(true);
    expect(asked('settings.module.get')).toBe(0);
  });
});

describe('settings-refused', () => {
  const CODES = ['NOT_FOUND', 'FORBIDDEN', 'TENANT_READ_ONLY'] as const;

  it.each(CODES)('carries %s and the module of the call, from every client', async (code) => {
    const { app } = loaded;
    for (const name of ['list', 'get', 'set']) {
      server.handlers.set(`settings.module.${name}`, refuse(code));
    }
    const readOnly = vi.fn();
    stops.push(app.onAppEvent('read-only-refused', readOnly));
    const heard = hear(app);
    for (const call of [
      () => app.api.settings.module.set(SET),
      () => app.api.settings.module.get({ module: 'voice' }),
      () => app.api.settings.module.list(),
      () => app.previewApi.settings.module.set(SET),
      () => app.api.call('settings.module.get', { module: 'shell' }),
    ]) {
      await expect(call()).rejects.toMatchObject({ code });
    }
    expect(heard).toEqual(
      ['shell', 'voice', undefined, 'shell', 'shell'].map((module) => [
        'settings-refused',
        { code, module },
      ]),
    );
    expect(readOnly).toHaveBeenCalledTimes(code === 'TENANT_READ_ONLY' ? 5 : 0);
  });

  it('reads me once for three refusals together, and marks the list as old without reading it', async () => {
    const { app } = loaded;
    await showMe(loaded);
    server.handlers.set('settings.module.set', refuse('TENANT_READ_ONLY'));
    server.handlers.set('settings.module.list', refuse('NOT_FOUND'));
    // `me` answers only after every refusal arrived: together, whatever each call takes.
    let answerMe: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      answerMe = resolve;
    });
    server.handlers.set('me.get', () => gate.then(() => ME));
    const heard = hear(app);
    // The list is on screen: reading it for its own refusal would go round for ever.
    const list = { queryKey: ['settings-modules'], queryFn: () => app.api.settings.module.list() };
    stops.push(new QueryObserver(app.queryClient, { ...list, retry: false }).subscribe(() => {}));
    await Promise.allSettled([
      app.api.settings.module.set(SET),
      app.api.settings.module.set(SET),
      app.api.call('settings.module.set', SET),
    ]);
    await eventually(() => heard.length === 4);
    await turns();
    answerMe();
    await turns();
    expect(asked('me.get')).toBe(1);
    expect(asked('settings.module.list')).toBe(1);
    expect(app.queryClient.getQueryState(['settings-modules'])?.isInvalidated).toBe(true);

    // A later refusal reads again.
    server.handlers.set('me.get', () => ME);
    await expect(app.api.settings.module.set(SET)).rejects.toThrow();
    await turns();
    expect(asked('me.get')).toBe(2);
  });

  it('drops a reading of me that was asked before the refusal', async () => {
    const { app } = loaded;
    await showMe(loaded);
    let stage = 'ok';
    const waiting: (() => void)[] = [];
    server.handlers.set('me.get', () => {
      const then = { ...ME, stage };
      return new Promise((resolve) => waiting.push(() => resolve(then)));
    });
    void app.queryClient.invalidateQueries({ queryKey: ['me'] });
    await eventually(() => waiting.length === 1);
    stage = 'restricted';
    server.handlers.set('settings.module.set', refuse('TENANT_READ_ONLY'));
    await expect(app.api.settings.module.set(SET)).rejects.toThrow();
    await eventually(() => waiting.length === 2);
    for (const answer of waiting.reverse()) answer();
    await turns();
    expect(app.queryClient.getQueryData(['me'])).toMatchObject({ stage: 'restricted' });
  });

  it('is not raised by another end of a call, and no event by another procedure', async () => {
    const { app } = loaded;
    const heard = hear(app);
    for (const code of ['VALIDATION', 'CONFLICT', 'UNAUTHENTICATED', 'PREVIEW_READ_ONLY']) {
      server.handlers.set('settings.module.set', refuse(code));
      await expect(app.previewApi.settings.module.set(SET)).rejects.toMatchObject({ code });
    }
    for (const code of ['NOT_FOUND', 'FORBIDDEN', 'TENANT_READ_ONLY']) {
      server.handlers.set('records.get', refuse(code));
      server.handlers.set('device.settingsSet', refuse(code));
      await expect(app.api.records.get({} as never)).rejects.toThrow();
      await expect(app.api.device.settingsSet({ mode: 'memory' })).rejects.toThrow();
    }
    await app.api.me.get();
    await app.api.config.resolved();
    expect(heard).toEqual([]);
  });
});

describe('somebody else signed in meanwhile', () => {
  it('hears nothing of the calls of the user before', async () => {
    const { app } = loaded;
    await showMe(loaded);
    const waiting: (() => void)[] = [];
    let call = 0;
    server.handlers.set('settings.module.set', () => {
      const refused = call++ === 1;
      return new Promise((resolve, reject) => {
        waiting.push(() =>
          refused ? reject(new Error('FORBIDDEN')) : resolve({ version: 2, changed: true }),
        );
      });
    });
    const heard = hear(app);
    const calls = [app.api.settings.module.set(SET), app.api.settings.module.set(SET)];
    await eventually(() => waiting.length === 2);
    server.handlers.set('me.get', () => ({ ...ME, user: { id: 'u2', email: 'b@b.c', name: 'B' } }));
    await app.queryClient.refetchQueries({ queryKey: ['me'] });
    for (const answer of waiting) answer();
    await Promise.allSettled(calls);
    expect(heard).toEqual([]);
  });
});

describe('device-mode', () => {
  const empty = { profiles: [], entries: [] };

  /** Starts the app without a profile; the background start then opens one. */
  async function startWithCopy(): Promise<void> {
    await loaded.device.startDevice(loaded.app.queryClient);
    await showMe(loaded);
    await eventually(() => loaded.device.currentDeviceBoot() !== null);
    await turns();
    expect((await rawRows()).profiles).toHaveLength(1);
    server.asked.length = 0;
  }

  it('carries the mode the server answered, from the api, a preview client and call', async () => {
    const { app } = loaded;
    const heard = hear(app);
    await app.api.device.settingsSet({ mode: 'memory' });
    await app.previewApi.device.settingsSet({ mode: 'device' });
    server.handlers.set('device.settingsSet', () => ({ mode: 'memory' }));
    await app.api.call('device.settingsSet', { mode: 'device' });
    expect(heard).toEqual(['memory', 'device', 'memory'].map((mode) => ['device-mode', { mode }]));
  });

  it('empties this browser for memory and lets it begin again for device, twice', async () => {
    const { app, device } = loaded;
    await startWithCopy();
    for (let round = 1; round <= 2; round++) {
      await app.api.device.settingsSet({ mode: 'memory' });
      await turns();
      expect(device.currentDeviceBoot()).toBeNull();
      expect(await rawRows()).toEqual(empty);

      await app.api.device.settingsSet({ mode: 'device' });
      await app.api.device.settingsSet({ mode: 'device' });
      await eventually(() => device.currentDeviceBoot() !== null);
      await turns();
      expect(asked('device.open')).toBe(round);
    }
  });

  it('does the same once beside the calls the device page makes itself', async () => {
    const { app, device } = loaded;
    await startWithCopy();
    await app.api.device.settingsSet({ mode: 'memory' });
    await device.stopDeviceCopy();
    expect(device.currentDeviceBoot()).toBeNull();
    expect(await rawRows()).toEqual(empty);

    await app.api.device.settingsSet({ mode: 'device' });
    device.resumeDeviceCopy();
    await eventually(() => device.currentDeviceBoot() !== null);
    await turns();
    expect(asked('device.open')).toBe(1);
    expect((await rawRows()).profiles).toHaveLength(1);
  });

  it('leaves the copy alone when the save is refused or gets no answer', async () => {
    const { app, device } = loaded;
    await startWithCopy();
    const boot = device.currentDeviceBoot();
    for (const code of ['FORBIDDEN', 'NOT_FOUND', 'TENANT_READ_ONLY', 'SERVICE_UNAVAILABLE']) {
      server.handlers.set('device.settingsSet', refuse(code));
      await expect(app.api.device.settingsSet({ mode: 'memory' })).rejects.toMatchObject({ code });
      await turns();
    }
    expect(device.currentDeviceBoot()).toBe(boot);
    expect((await rawRows()).profiles).toHaveLength(1);
  });

  it('empties this browser for a slow answer too, also when somebody else signed in', async () => {
    const { app, device } = loaded;
    await startWithCopy();
    let answerSet: () => void = () => {};
    server.handlers.set(
      'device.settingsSet',
      () => new Promise((resolve) => (answerSet = () => resolve({ mode: 'memory' }))),
    );
    const saving = app.api.device.settingsSet({ mode: 'memory' });
    await eventually(() => asked('device.settingsSet') === 1);
    const next = { ...ME, user: { id: 'u2', email: 'b@b.c', name: 'B' } };
    server.handlers.set('me.get', () => next);
    server.handlers.set('device.open', () => ({ ...opened(), me: next }));
    await app.queryClient.refetchQueries({ queryKey: ['me'] });
    await eventually(() => device.currentDeviceBoot()?.me.user.id === 'u2');
    await turns();
    expect((await rawRows()).profiles).toHaveLength(1);
    answerSet();
    await saving;
    await turns();
    expect(device.currentDeviceBoot()).toBeNull();
    expect(await rawRows()).toEqual(empty);
  });

  it('keeps nothing when memory is saved while an open is on its way', async () => {
    const { app, device } = loaded;
    await startWithCopy();
    await app.api.device.settingsSet({ mode: 'memory' });
    await turns();
    const waiting: (() => void)[] = [];
    server.handlers.set(
      'device.open',
      () => new Promise((resolve) => waiting.push(() => resolve(opened()))),
    );
    await app.api.device.settingsSet({ mode: 'device' });
    await eventually(() => waiting.length === 1);
    await app.api.device.settingsSet({ mode: 'memory' });
    await turns();
    waiting[0]?.();
    await turns();
    expect(device.currentDeviceBoot()).toBeNull();
    expect(await rawRows()).toEqual(empty);
  });
});
