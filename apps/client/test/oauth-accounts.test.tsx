// The connected accounts on `/settings/connections` (TUI06S14a) against a fake API that stands in
// for a connector with OAuth (none in main has one yet): each state, the start of a sign-in and its
// refusals, the return from the vendor, and the page without the feature. The catalog is the real
// English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  items: [] as Record<string, unknown>[],
  /** The answer of `oauth.status` by connection id; an `Error` is thrown. */
  statuses: {} as Record<string, unknown>,
  /** What `oauth.start` answers or throws. */
  start: { url: 'https://vendor.example/authorize' } as unknown,
  /** Holds the answer of `oauth.start` until it resolves. */
  held: undefined as Promise<void> | undefined,
  calls: [] as { name: string; input: unknown }[],
}));

vi.mock('@orpc/client', () => {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input });
    const id = (input as { connectionId?: string } | undefined)?.connectionId ?? '';
    const given = (value: unknown) => {
      if (value instanceof Error) throw value;
      return structuredClone(value);
    };
    switch (name) {
      case 'me.get':
        return given(fake.me);
      case 'connections.list':
        return { items: structuredClone(fake.items) };
      case 'connections.types':
        return {
          types: [
            {
              key: 'http',
              nameKey: 'connectors:http.name',
              enabled: true,
              hosts: { fromSetting: 'baseUrl' },
              settings: [],
              secrets: [],
              operations: [],
            },
          ],
        };
      case 'connections.oauth.status':
        return given(fake.statuses[id]);
      case 'connections.oauth.start':
        await fake.held;
        return given(fake.start);
      default:
        throw new Error(`no fake for ${name}`);
    }
  };
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      apply: (_t, _this, args) => answer(path.join('.'), args[0]),
      get: (_t, key) =>
        typeof key === 'string' && key !== 'then' ? at([...path, key]) : undefined,
    });
  return { createORPCClient: () => at([]) };
});

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const words = en.connectors.oauth;
const general: string = en.connectors.errors.generic;
const VENDOR: string = en.connectors.http.name;
const PRODUCT: string = en.common.brand;
const say = (text: string) => text.replace('{{vendor}}', VENDOR).replace('{{product}}', PRODUCT);

const meOf = (features = ['core', 'connectors.core', 'connectors.oauth'], grants?: object) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: grants ?? { 'config.edit.workflows': true },
  features,
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
});

const connection = (id: string, name: string) => ({
  id,
  key: id,
  name,
  connector: 'http',
  status: 'active',
  host: 'api.vendor.example',
  secrets: [],
  lastTest: null,
  version: 1,
});

const status = (over: Record<string, unknown> = {}) => ({
  oauth: true,
  flow: 'code',
  connected: false,
  expiresAt: null,
  scopes: [],
  connectedAt: null,
  refreshedAt: null,
  refreshFailedAt: null,
  refreshFailedCode: null,
  unreachableSince: null,
  ...over,
});
const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const connected = (over: Record<string, unknown> = {}) =>
  status({
    connected: true,
    connectedAt: '2026-03-04T10:00:00.000Z',
    expiresAt: at(30),
    ...over,
  });

const failure = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });
const refusal = (code: string) =>
  failure('VALIDATION', { issues: [{ path: 'connectionId', code, message: 'server words' }] });

let host: HTMLElement;
let root: Root;

async function settle(n = 10) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function mount() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { ConnectionsPage } = await import('../src/views/settings/connections');
  const { queryClient, meQuery } = await import('../src/api');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  queryClient.setQueryData(meQuery().queryKey, fake.me as never);
  await act(async () =>
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(ConnectionsPage),
        ),
      ),
    ),
  );
  await settle();
}

const address = (search: string) =>
  window.history.replaceState({ kept: 1 }, '', `/settings/connections${search}`);

beforeEach(() => {
  address('');
  fake.me = meOf();
  fake.items = [connection('c1', 'Shop')];
  fake.statuses = { c1: status() };
  fake.start = { url: 'https://vendor.example/authorize' };
  fake.held = undefined;
  fake.calls = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const row = (id = 'c1') => host.querySelector<HTMLElement>(`[data-connection="${id}"]`);
const account = (id = 'c1') =>
  row(id)?.querySelector<HTMLElement>('[data-slot="account-state"]') ?? null;
const lines = (id = 'c1') =>
  [...(account(id)?.querySelectorAll('p') ?? [])].map((p) => p.textContent);
const buttonIn = (id = 'c1') => account(id)?.querySelector('button') ?? null;
const returned = () => host.querySelector<HTMLElement>('[data-slot="oauth-return"]');
const oauthCalls = () => fake.calls.filter((c) => c.name.startsWith('connections.oauth.'));
const starts = () => fake.calls.filter((c) => c.name === 'connections.oauth.start');

async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}

const assigned = () => vi.spyOn(window.location, 'assign').mockImplementation(() => {});

describe('the state of an account', () => {
  it('not connected: says so and offers to connect with the vendor', async () => {
    await mount();
    expect(lines()).toEqual([words.account.none]);
    // The table scrolls inside the page: its width never widens the window.
    expect(host.querySelector('section[aria-labelledby="connections-title"]')?.className).toContain(
      '[contain:inline-size]',
    );
    expect(buttonIn()?.textContent).toBe(say(words.connect));
    expect(buttonIn()?.getAttribute('aria-label')).toBe(`${say(words.connect)}: Shop`);
  });

  it('connected: since the day, renewed by itself, and no end of access', async () => {
    fake.statuses = { c1: connected() };
    await mount();
    expect(lines()).toEqual([words.account.since.replace('{{day}}', 'Mar 4, 2026')]);
    expect(buttonIn()).toBeNull();
  });

  it('a refused renewal with access ahead: the reason, "Access until" and "Connect again"', async () => {
    const failed = { refreshFailedAt: at(-5) };
    fake.items = [connection('c1', 'Shop'), connection('c2', 'Other')];
    fake.statuses = {
      c1: connected({ ...failed, refreshFailedCode: 'oauth_invalid_grant' }),
      c2: connected({ ...failed, refreshFailedCode: null }),
    };
    await mount();
    const since = words.account.sinceRefused.replace('{{day}}', 'Mar 4, 2026');
    expect(lines()).toHaveLength(3);
    expect(lines().slice(0, 2)).toEqual([since, say(words.reason.refused)]);
    expect(lines()[2]).toMatch(/^Access until \d+\/\d+\/\d+, \d+:\d+/);
    expect(buttonIn()?.textContent).toBe(words.again);
    expect(buttonIn()?.getAttribute('aria-label')).toBe(`${words.again}: Shop`);
    // Without a code there is no reason to say.
    expect(lines('c2')).toHaveLength(2);
    expect(lines('c2')[0]).toBe(since);
    expect(buttonIn('c2')?.textContent).toBe(words.again);
  });

  it('a failed renewal that changes nothing: a token without end, a flow without a sign-in', async () => {
    const failed = { refreshFailedAt: at(-5), refreshFailedCode: 'oauth_invalid_grant' };
    fake.items = [connection('c1', 'Shop'), connection('c2', 'Other')];
    fake.statuses = {
      c1: connected({ ...failed, expiresAt: null }),
      c2: connected({ ...failed, flow: 'client_credentials' }),
    };
    await mount();
    const since = words.account.since.replace('{{day}}', 'Mar 4, 2026');
    expect(lines()).toEqual([since]);
    expect(lines('c2')).toHaveLength(2);
    expect(lines('c2')[0]).toBe(since);
    expect(lines('c2')[1]).toMatch(/^Access until /);
    expect(buttonIn()).toBeNull();
    expect(buttonIn('c2')).toBeNull();
  });

  it('lost, with access over or with no token after a connect: the reason and "Connect again"', async () => {
    fake.items = [connection('c1', 'Shop'), connection('c2', 'Other')];
    fake.statuses = {
      c1: connected({
        expiresAt: at(-1),
        refreshFailedAt: at(-5),
        refreshFailedCode: 'oauth_invalid_grant',
      }),
      c2: status({ connectedAt: '2026-03-04T10:00:00.000Z' }),
    };
    await mount();
    expect(lines()).toEqual([say(words.account.lost), say(words.reason.refused)]);
    expect(buttonIn()?.textContent).toBe(words.again);
    expect(lines('c2')).toEqual([say(words.account.lost)]);
    expect(buttonIn('c2')?.textContent).toBe(words.again);
  });

  it('a vendor away for a day: says so and that we go on, with no sign-in to make', async () => {
    fake.statuses = {
      c1: connected({ expiresAt: at(-1), unreachableSince: '2026-03-05T10:00:00.000Z' }),
    };
    await mount();
    expect(lines()).toEqual([say(words.account.unreachable).replace('{{day}}', 'Mar 5, 2026')]);
    expect(buttonIn()).toBeNull();
  });

  it('client credentials: the state in words, never a button', async () => {
    const cc = { flow: 'client_credentials' };
    fake.items = ['c1', 'c2', 'c3', 'c4'].map((id) => connection(id, id));
    fake.statuses = {
      c1: status(cc),
      c2: connected(cc),
      c3: connected({
        ...cc,
        expiresAt: at(-1),
        refreshFailedAt: at(-1),
        refreshFailedCode: 'oauth_bad_answer',
      }),
      c4: status({ ...cc, refreshFailedAt: at(-1), refreshFailedCode: 'oauth_invalid_client' }),
    };
    await mount();
    expect(lines('c1')).toEqual([words.account.none, words.account.byItself]);
    expect(lines('c2')).toEqual([words.account.since.replace('{{day}}', 'Mar 4, 2026')]);
    expect(lines('c3')).toEqual([say(words.account.lost), say(words.reason.oauth_bad_answer)]);
    expect(lines('c4')).toEqual([words.account.none, say(words.reason.refused)]);
    expect(host.querySelectorAll('[data-slot="account-state"] button')).toHaveLength(0);
  });

  it('shows nothing for a connector without OAuth', async () => {
    fake.statuses = { c1: status({ oauth: false, flow: null }) };
    await mount();
    expect(oauthCalls()).toHaveLength(1);
    expect(account()).toBeNull();
  });

  it('one failing status stays in its row, with "Try again"', async () => {
    fake.items = [connection('c1', 'Shop'), connection('c2', 'Other')];
    fake.statuses = { c1: failure('INTERNAL_SERVER_ERROR'), c2: connected() };
    await mount();
    expect(lines()).toEqual([words.loadFailed]);
    expect(host.textContent).not.toContain('server words');
    expect(lines('c2')[0]).toContain('Connected since');
    expect(row('c2')?.textContent).toContain('Other');
    fake.statuses.c1 = status();
    await click(buttonIn() as HTMLButtonElement);
    expect(lines()).toEqual([words.account.none]);
  });

  it.each([
    ...[
      'oauth_no_refresh_token',
      'oauth_refresh_failed',
      'oauth_bad_answer',
      'oauth_not_connected',
      'oauth_refresh_busy',
      'oauth_not_configured',
      'secrets_unavailable',
    ].map((code) => [code, words.reason[code]]),
    ['oauth_invalid_grant', words.reason.refused],
    ['oauth_vendor_error', words.reason.refused],
    ['oauth_refresh_refused', words.reason.refused],
    ['timeout', words.reason.unreachable],
    ['host_blocked', words.reason.unreachable],
    ['something_new', general],
    ['constructor', general],
  ])('the reason %s in words', async (code, text) => {
    fake.statuses = {
      c1: connected({ expiresAt: at(-1), refreshFailedAt: at(-1), refreshFailedCode: code }),
    };
    await mount();
    expect(lines()[1]).toBe(say(text as string));
    expect(host.textContent).not.toContain('something_new');
  });
});

describe('the start of a sign-in', () => {
  it('asks once, says "Opening …" and sends the browser to the vendor', async () => {
    const assign = assigned();
    await mount();
    const button = buttonIn() as HTMLButtonElement;
    button.focus();
    await act(async () => {
      button.click();
      button.click();
    });
    await settle();
    await click(button);
    expect(starts().map((c) => c.input)).toEqual([{ connectionId: 'c1' }]);
    expect(assign.mock.calls).toEqual([['https://vendor.example/authorize']]);
    expect(button.textContent).toBe(words.opening);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('does not send the browser of the next person to a sign-in they did not begin', async () => {
    const assign = assigned();
    await mount();
    const { queryClient } = await import('../src/api');
    let answer = () => {};
    fake.held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await click(buttonIn() as HTMLButtonElement);
    expect(starts()).toHaveLength(1);
    fake.me = { ...meOf(), user: { id: 'u2', email: 'b@b.c', name: 'B' } };
    await act(async () => {
      queryClient.setQueryData(['me'], fake.me as never);
    });
    // The vendor's address comes only now, when somebody else is signed in.
    await act(async () => answer());
    await settle();
    expect(starts()).toHaveLength(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it('may be started again when "back" brings the page back as it was left', async () => {
    assigned();
    await mount();
    await click(buttonIn() as HTMLButtonElement);
    expect(buttonIn()?.textContent).toBe(words.opening);
    const show = Object.assign(new Event('pageshow'), { persisted: true });
    await act(async () => window.dispatchEvent(show));
    expect(buttonIn()?.textContent).toBe(say(words.connect));
    await click(buttonIn() as HTMLButtonElement);
    expect(starts()).toHaveLength(2);
  });

  it.each(['http://vendor.example/a', 'javascript:alert(1)', '/settings', 'not a url'])(
    'does not open %s',
    async (url) => {
      const assign = assigned();
      fake.start = { url };
      await mount();
      await click(buttonIn() as HTMLButtonElement);
      expect(assign).not.toHaveBeenCalled();
      expect(account()?.querySelector('[role="alert"]')?.textContent).toBe(general);
      expect(buttonIn()?.getAttribute('aria-disabled')).toBe('false');
    },
  );

  it.each([
    ...[
      'oauth_not_configured',
      'connection_disabled',
      'connector_off',
      'oauth_off',
      'oauth_flow',
      'secrets_unavailable',
      'oauth_state_limit',
    ].map((code) => [code, refusal(code), words.start[code]]),
    ['an unknown code', refusal('brand_new'), general],
    ['no connection', failure('NOT_FOUND'), general],
    ['a failure', failure('INTERNAL_SERVER_ERROR'), general],
  ])('says the refusal: %s', async (_name, error, text) => {
    const assign = assigned();
    fake.start = error;
    await mount();
    await click(buttonIn() as HTMLButtonElement);
    expect(account()?.querySelector('[role="alert"]')?.textContent).toBe(say(text as string));
    expect(host.textContent).not.toContain('server words');
    expect(host.textContent).not.toContain('brand_new');
    expect(buttonIn()?.textContent).toBe(say(words.connect));
    expect(buttonIn()?.getAttribute('aria-disabled')).toBe('false');
    expect(assign).not.toHaveBeenCalled();
    // It may be tried again.
    await click(buttonIn() as HTMLButtonElement);
    expect(starts()).toHaveLength(2);
  });
});

describe('coming back from the vendor', () => {
  it('oauth=ok: "Connected to" only for a sign-in of the last ten minutes', async () => {
    fake.statuses = { c1: connected({ connectedAt: at(-2) }) };
    address('?oauth=ok');
    await mount();
    expect(returned()?.textContent).toBe(say(words.connectedTo));
    expect(returned()?.getAttribute('role')).toBe('status');
    expect(window.location.search).toBe('');
    // One read for each connection, shared with its row.
    expect(oauthCalls()).toHaveLength(1);
  });

  it('what was said stays while the connections are read again', async () => {
    fake.statuses = { c1: connected({ connectedAt: at(-9) }) };
    address('?oauth=ok');
    await mount();
    const said = returned();
    expect(said?.textContent).toBe(say(words.connectedTo));
    const test = [...(row()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === en.connectors.test,
    );
    fake.statuses = { c1: connected({ connectedAt: at(-11) }) };
    await click(test as HTMLButtonElement);
    expect(oauthCalls().length).toBeGreaterThan(1);
    // The same element: it did not go and come back, which a screen reader would say again.
    expect(returned()).toBe(said);
    expect(said?.textContent).toBe(say(words.connectedTo));
  });

  it.each([
    ['an old connectedAt', connected({ connectedAt: at(-11) })],
    ['a time far ahead', connected({ connectedAt: at(60) })],
    ['no connectedAt', status()],
    ['a fresh time without a token', status({ connectedAt: at(-1) })],
    ['a status that fails', failure('INTERNAL_SERVER_ERROR')],
    // Its first token comes by itself, never from a person who comes back.
    ['client credentials', connected({ flow: 'client_credentials', connectedAt: at(-1) })],
  ])('oauth=ok with %s: the neutral sentence', async (_name, answer) => {
    fake.statuses = { c1: answer };
    address('?oauth=ok');
    await mount();
    expect(returned()?.textContent).toBe(words.finished);
  });

  it.each(Object.keys(words.failed))('oauth=failed&code=%s in words', async (code) => {
    address(`?oauth=failed&code=${code}`);
    await mount();
    expect(returned()?.textContent).toBe(say(words.failed[code]));
    expect(returned()?.getAttribute('role')).toBe('alert');
    expect(window.location.search).toBe('');
  });

  it('has a text for each code of the brief', () => {
    expect(Object.keys(words.failed).sort()).toEqual(
      [
        'oauth_not_signed_in',
        'oauth_wrong_user',
        'oauth_no_grant',
        'tenant_locked',
        'connector_off',
        'oauth_state_invalid',
        'oauth_bad_code',
        'oauth_off',
        'oauth_not_configured',
        'connection_missing',
        'connection_disabled',
        'secrets_unavailable',
        'oauth_vendor_error',
        'oauth_error',
        'oauth_access_denied',
      ].sort(),
    );
    expect(words.failed.oauth_access_denied).toBe('You did not allow the access');
  });

  it.each(['oauth_brand_new', 'toString', '%3Cimg%3E', ''])(
    'an unknown code "%s" gives the general text and is not printed',
    async (code) => {
      address(`?oauth=failed&code=${code}`);
      await mount();
      expect(returned()?.textContent).toBe(general);
      if (code !== '') expect(host.textContent).not.toContain(decodeURIComponent(code));
    },
  );

  it('keeps the other parameters, the hash and the history state', async () => {
    address('?tab=a&oauth=failed&code=oauth_error&x=1#list');
    await mount();
    expect(window.location.search).toBe('?tab=a&x=1');
    expect(window.location.hash).toBe('#list');
    expect(window.history.state).toEqual({ kept: 1 });
    expect(returned()).not.toBeNull();
  });

  it('says nothing for an address without oauth, or with another value', async () => {
    address('?code=oauth_error');
    await mount();
    expect(returned()).toBeNull();
    expect(window.location.search).toBe('?code=oauth_error');
    await act(async () => root.unmount());
    root = createRoot(host);
    address('?oauth=maybe&code=x');
    await mount();
    expect(returned()).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('leaves the address alone for a user the page does not let in', async () => {
    fake.me = meOf(undefined, {});
    address('?oauth=ok');
    await mount();
    expect(window.location.search).toBe('?oauth=ok');
    expect(returned()).toBeNull();
    expect(oauthCalls()).toHaveLength(0);
  });
});

describe('without the feature connectors.oauth', () => {
  beforeEach(() => {
    fake.me = meOf(['core', 'connectors.core']);
    fake.statuses = { c1: connected({ connectedAt: at(-1) }) };
  });

  it('makes no OAuth call and shows no state and no button', async () => {
    await mount();
    expect(row()).not.toBeNull();
    expect(account()).toBeNull();
    expect(row()?.querySelector('td')?.textContent).toBe('Shop');
    expect(oauthCalls()).toHaveLength(0);
  });

  it('says a failure in words', async () => {
    address('?oauth=failed&code=oauth_wrong_user');
    await mount();
    expect(returned()?.textContent).toBe(words.failed.oauth_wrong_user);
    expect(oauthCalls()).toHaveLength(0);
  });

  it('oauth=ok gives the neutral sentence', async () => {
    address('?oauth=ok');
    await mount();
    expect(returned()?.textContent).toBe(words.finished);
    expect(window.location.search).toBe('');
    expect(oauthCalls()).toHaveLength(0);
  });
});
