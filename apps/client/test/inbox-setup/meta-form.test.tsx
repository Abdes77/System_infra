// The drawers of WhatsApp, Messenger and Instagram (TUI18S06): what they send, what each refusal
// says and where, the connection a cancel removes, "New token", and the token after closing. The
// API is faked at the client's link; everything above it is real.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { connectionsQuery } from '../../src/views/settings/inbox-setup/meta/meta-queries';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  describedBy,
  en,
  fake,
  hasButton,
  held,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  type,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

const words = en.channels;
const meta = words.meta;
const list = words.list;
const FEATURES = ['core', 'inbox.core', 'inbox.whatsapp', 'inbox.meta', 'connectors.core'];
const TOKEN = 'fixture-token-typed-by-hand';

const channel = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  kind: 'whatsapp',
  name: 'Shop line',
  status: 'active',
  externalId: '111',
  connectionId: 'con-1',
  settings: {},
  secretNames: [],
  lastOkAt: null,
  lastErrorCode: null,
  aiMode: 'off',
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});
const connection = (over: Record<string, unknown> = {}) => ({
  id: 'con-1',
  key: 'meta_one',
  name: 'Our Page',
  connector: 'meta_messaging',
  host: 'graph.example.test',
  status: 'active',
  version: 5,
  secrets: [{ name: 'pageAccessToken', set: true }],
  lastTest: null,
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

let channels: ReturnType<typeof channel>[];
let connections: ReturnType<typeof connection>[];
let runtime: Awaited<ReturnType<typeof mount>>['runtime'];

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, SETUP_PAGES[0]);
  const page = await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
  runtime = page.runtime;
  return page.host;
}

const drawer = () => document.querySelector<HTMLElement>('[role="dialog"]');
const inDrawer = <T extends Element = HTMLInputElement>(selector: string): T => {
  const found = drawer()?.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector} in the drawer`);
  return found;
};
const field = (name: string) => inDrawer(`[data-field="${name}"]`);
const fieldsShown = () =>
  [...(drawer()?.querySelectorAll('[data-field]') ?? [])].map((e) => e.getAttribute('data-field'));
const fill = async (values: Record<string, string>) => {
  for (const [name, value] of Object.entries(values)) await type(field(name), value);
};
async function pressAndSettle(target: HTMLButtonElement, times = 1) {
  await press(target, times);
  await settle();
}
const openAdd = async (kind: string) => {
  await pressAndSettle(button(list.add));
  await pressAndSettle(inDrawer<HTMLButtonElement>(`[data-kind="${kind}"]`));
};
const add = () => pressAndSettle(button(meta.add));
const question = () =>
  document.querySelector<HTMLButtonElement>('[data-action="go"]')?.closest('[role="dialog"]')
    ?.textContent ?? '';
const answerTo = (action: 'stay' | 'go', times = 1) =>
  pressAndSettle(document.querySelector(`[data-action="${action}"]`) as HTMLButtonElement, times);
/** The question's text about these ids, with the name of the connection. */
const says = (ids: 'both' | 'pageId' | 'instagramAccountId') =>
  meta.replace[ids].replace('{{name}}', 'Our Page');
/** Yes to the question before the ids of a chosen connection are replaced. */
const replace = () => answerTo('go');
const cancel = () => pressAndSettle(button(en.common.cancel));
const choose = async (id: string) => {
  const select = inDrawer<HTMLSelectElement>('select[data-field="chosen"]');
  await act(async () => {
    select.value = id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const sent = (name: string) => callsOf(name).map((c) => c.input as Record<string, unknown>);
const written = () =>
  fake.calls.map((c) => c.name).filter((n) => /\.(create|update|remove)$/.test(n));
const cachedMutations = () =>
  JSON.stringify(
    [queryClient, runtime].flatMap((c) =>
      c
        .getMutationCache()
        .getAll()
        .map((m) => m.state.variables),
    ),
  );
/** What an input says about itself; the whole drawer for a refusal no input shows. */
const saidAt = (name: string) => describedBy(field(name));
const below = () => drawer()?.querySelector('[data-slot="failed-call"]')?.textContent ?? '';

/** The answers as every test starts with. */
function reset() {
  channels = [];
  connections = [];
  fake.answers['me.get'] = () => meOf();
  fake.answers['inbox.settings.get'] = () => ({ bound: true, bindings: {}, issues: [] });
  fake.answers['inbox.channels.list'] = () => ({ items: channels });
  fake.answers['inbox.channels.create'] = (input) => {
    const made = channel(input as Record<string, unknown>);
    channels = [...channels, made];
    return made;
  };
  fake.answers['inbox.channels.update'] = () => channels[0];
  fake.answers['connections.list'] = () => ({ items: connections });
  fake.answers['connections.create'] = (input) => ({
    id: (input as { id: string }).id,
    version: 1,
  });
  fake.answers['connections.update'] = () => ({ version: 2 });
  fake.answers['connections.remove'] = () => ({ ok: true });
}
beforeEach(() => {
  queryClient.clear();
  reset();
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

describe('the three forms', () => {
  it('adds a WhatsApp number with exactly these shapes, and forgets the token', async () => {
    await open();
    await openAdd('whatsapp');
    expect(fieldsShown()).toEqual(['name', 'phoneNumberId', 'businessAccountId', 'token']);
    expect(field('token').type).toBe('password');
    await fill({ name: 'Shop line', phoneNumberId: '111', businessAccountId: '222', token: TOKEN });
    await add();
    const [made] = sent('connections.create');
    expect(made).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      key: expect.stringMatching(/^whatsapp_[a-z0-9]{8}$/),
      name: 'Shop line',
      connector: 'whatsapp_cloud',
      settings: { phoneNumberId: '111', businessAccountId: '222' },
      secrets: { accessToken: TOKEN },
    });
    expect(sent('inbox.channels.create')).toEqual([
      { kind: 'whatsapp', name: 'Shop line', externalId: '111', connectionId: made?.id },
    ]);
    expect(drawer()).toBeNull();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(cachedMutations()).not.toContain(TOKEN);
    expect(document.activeElement).toBe(button(list.add));
  });

  it('adds a Facebook Page, with the Instagram id only when typed', async () => {
    await open();
    await openAdd('messenger');
    expect(fieldsShown()).toEqual(['name', 'pageId', 'instagramAccountId', 'token']);
    await fill({ name: 'Our Page', pageId: '333', token: TOKEN });
    await add();
    expect(sent('connections.create')[0]).toMatchObject({
      connector: 'meta_messaging',
      settings: { pageId: '333' },
      secrets: { pageAccessToken: TOKEN },
    });
    expect(sent('inbox.channels.create')[0]).toMatchObject({
      kind: 'messenger',
      externalId: '333',
    });
  });

  it('adds an Instagram account under its own id', async () => {
    await open();
    await openAdd('instagram');
    await fill({ name: 'Insta', pageId: '333', instagramAccountId: '444', token: TOKEN });
    await add();
    expect(sent('connections.create')[0]).toMatchObject({
      settings: { pageId: '333', instagramAccountId: '444' },
    });
    expect(sent('inbox.channels.create')[0]).toMatchObject({
      kind: 'instagram',
      externalId: '444',
    });
  });

  it('asks both ids when Instagram is added to a connection, prefilled from its channel', async () => {
    connections = [connection()];
    channels = [channel({ kind: 'messenger', externalId: '333' })];
    await open();
    await openAdd('instagram');
    await choose('con-1');
    expect(fieldsShown()).toEqual(['name', 'chosen', 'pageId', 'instagramAccountId']);
    expect(field('pageId').value).toBe('333');
    await fill({ name: 'Insta', instagramAccountId: '444' });
    await add();
    await replace();
    expect(sent('connections.update')).toEqual([
      {
        id: 'con-1',
        expectedVersion: 5,
        settings: { pageId: '333', instagramAccountId: '444' },
      },
    ]);
    expect(written()).toEqual(['connections.update', 'inbox.channels.create']);
  });

  it('adds Messenger to a chosen connection without touching it, and never removes it', async () => {
    connections = [connection()];
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path: 'connectionId', code: 'inbox_connection_invalid' });
    };
    await open();
    await openAdd('messenger');
    await choose('con-1');
    expect(fieldsShown()).toEqual(['name', 'chosen', 'pageId']);
    await fill({ name: 'Page', pageId: '333' });
    await add();
    expect(saidAt('chosen')).toContain(words.errors.inbox_connection_invalid);
    await cancel();
    expect(written()).toEqual(['inbox.channels.create']);
  });

  it('offers the active connections to Meta only, and WhatsApp reads none', async () => {
    connections = [
      connection(),
      connection({ id: 'con-2', name: 'Switched off', status: 'disabled' }),
      connection({ id: 'con-3', name: 'A calendar', connector: 'calendly' }),
    ];
    await open();
    await openAdd('whatsapp');
    expect(sent('connections.list')).toEqual([]);
    await cancel();
    await openAdd('messenger');
    const options = [...inDrawer<HTMLSelectElement>('select[data-field="chosen"]').options];
    expect(options.map((o) => o.textContent)).toEqual([meta.newConnection, 'Our Page']);
  });

  it('forgets the token once a connection is chosen, and keeps the ids on the way back', async () => {
    connections = [connection()];
    await open();
    await openAdd('instagram');
    await fill({ pageId: '333', instagramAccountId: '444', token: TOKEN });
    await choose('con-1');
    // What the connection holds is not known: nothing is claimed about it.
    expect([field('pageId').value, field('instagramAccountId').value]).toEqual(['', '']);
    await fill({ pageId: '999', instagramAccountId: '888' });
    await choose('');
    expect([field('pageId').value, field('instagramAccountId').value]).toEqual(['999', '888']);
    expect(field('token').value).toBe('');
  });

  it('sends what was typed without the spaces around it', async () => {
    await open();
    await openAdd('whatsapp');
    await fill({
      name: ' Shop line ',
      phoneNumberId: ' 111 ',
      businessAccountId: ' 222 ',
      token: ` ${TOKEN} `,
    });
    await add();
    expect(sent('connections.create')[0]).toMatchObject({
      name: 'Shop line',
      settings: { phoneNumberId: '111', businessAccountId: '222' },
      secrets: { accessToken: TOKEN },
    });
    expect(sent('inbox.channels.create')[0]).toMatchObject({
      name: 'Shop line',
      externalId: '111',
    });
  });

  it('keeps the ids the channels of a chosen connection stand for', async () => {
    connections = [connection()];
    channels = [
      channel({ kind: 'messenger', externalId: '333' }),
      channel({ id: 'c2', kind: 'instagram', externalId: '444' }),
    ];
    await open();
    await openAdd('instagram');
    await choose('con-1');
    for (const [name, id] of [
      ['pageId', '333'],
      ['instagramAccountId', '444'],
    ] as const) {
      expect(field(name).readOnly).toBe(true);
      expect(field(name).value).toBe(id);
      expect(saidAt(name)).toBe(meta.idInUse);
    }
    // A new connection takes any id.
    await choose('');
    expect(field('pageId').readOnly).toBe(false);
  });

  it('goes back to a new connection when the chosen one is gone, and says why', async () => {
    connections = [connection()];
    fake.answers['inbox.channels.create'] = () => {
      connections = [];
      throw invalid({ path: 'connectionId', code: 'inbox_connection_invalid' });
    };
    await open();
    await openAdd('messenger');
    await choose('con-1');
    await fill({ name: 'Page', pageId: '333' });
    await add();
    expect(below()).toContain(words.errors.inbox_connection_invalid);
    expect(fieldsShown()).toEqual(['name', 'pageId', 'instagramAccountId', 'token']);
    expect(field('pageId').value).toBe('333');
    fake.answers['inbox.channels.create'] = () => channel();
    await fill({ token: TOKEN });
    await add();
    expect(written()).toEqual([
      'inbox.channels.create',
      'connections.create',
      'inbox.channels.create',
    ]);
    expect(drawer()).toBeNull();
  });

  it('keeps what was typed when the list of connections fails, and reads it again', async () => {
    fake.answers['connections.list'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await open();
    await openAdd('messenger');
    expect(below()).toContain(words.errors.SERVICE_UNAVAILABLE);
    await fill({ name: 'Page' });
    connections = [connection()];
    fake.answers['connections.list'] = () => ({ items: connections });
    await pressAndSettle(button(words.tryAgain));
    expect(inDrawer('select[data-field="chosen"]')).toBeTruthy();
    expect(field('name').value).toBe('Page');
  });

  it('sends once on a double press', async () => {
    await open();
    await openAdd('whatsapp');
    await fill({ name: 'Line', phoneNumberId: '111', businessAccountId: '222', token: TOKEN });
    await pressAndSettle(button(meta.add), 2);
    expect(sent('connections.create')).toHaveLength(1);
  });

  it('lists the kinds as not available without connections, with the reason, and opens nothing', async () => {
    await open({ features: FEATURES.filter((f) => f !== 'connectors.core') });
    await pressAndSettle(button(list.add));
    for (const kind of ['whatsapp', 'messenger', 'instagram']) {
      const offered = inDrawer<HTMLButtonElement>(`[data-kind="${kind}"]`);
      expect(offered.getAttribute('aria-disabled')).toBe('true');
      expect(describedBy(offered)).toBe(meta.unavailable);
      await pressAndSettle(offered);
    }
    expect(document.querySelector('form')).toBeNull();
  });

  it('names no webhook address and no verify token', async () => {
    await open();
    for (const kind of ['whatsapp', 'messenger', 'instagram']) {
      await openAdd(kind);
      expect(drawer()?.textContent).not.toMatch(/webhook|verify token/i);
      await cancel();
    }
    expect(JSON.stringify([words.meta, words.templates])).not.toMatch(/webhook|verify token/i);
    expect(fake.calls.map((c) => c.name).filter((n) => /webhook|verify/i.test(n))).toEqual([]);
  });
});

describe('Instagram on a chosen connection', () => {
  beforeEach(() => {
    // The chosen one is not the first: the question names it, not another.
    connections = [connection({ id: 'con-0', name: 'Another Page' }), connection()];
  });
  const start = async (values: Record<string, string>) => {
    await open();
    await openAdd('instagram');
    await choose('con-1');
    await fill(values);
    await add();
  };
  const BOTH = { name: 'Insta', pageId: '999', instagramAccountId: '888' };

  it('asks before both ids are replaced for every channel, and says that they stay so', async () => {
    await start(BOTH);
    expect(written()).toEqual([]);
    expect(question()).toContain(meta.replace.title);
    expect(question()).toContain(says('both'));
    for (const said of ['for every channel that uses this connection', 'refused afterwards']) {
      expect(meta.replace.both).toContain(said);
      expect(meta.replace.pageId).toContain(said);
      expect(meta.replace.instagramAccountId).toContain(said);
    }
    await answerTo('go', 2);
    expect(question()).toBe('');
    expect(sent('connections.update')).toEqual([
      { id: 'con-1', expectedVersion: 5, settings: { pageId: '999', instagramAccountId: '888' } },
    ]);
    expect(sent('inbox.channels.create')).toHaveLength(1);
    expect(drawer()).toBeNull();
  });

  it('sends nothing when the answer is no, and keeps what was typed', async () => {
    await start(BOTH);
    await answerTo('stay');
    expect(question()).toBe('');
    expect(written()).toEqual([]);
    expect([field('pageId').value, field('instagramAccountId').value]).toEqual(['999', '888']);
    expect(document.activeElement).toBe(button(meta.add));
  });

  it('names only the id that is not locked', async () => {
    channels = [channel({ kind: 'messenger', externalId: '333' })];
    await start({ name: 'Insta', instagramAccountId: '888' });
    expect(question()).toContain(says('instagramAccountId'));
    expect(question()).not.toContain(says('both'));
    await unmount();
    queryClient.clear();
    reset();
    connections = [connection()];
    channels = [channel({ kind: 'instagram', externalId: '444' })];
    await start({ name: 'Insta', pageId: '999' });
    expect(question()).toContain(says('pageId'));
  });

  it('asks nothing when both ids are locked', async () => {
    channels = [
      channel({ kind: 'messenger', externalId: '333' }),
      channel({ id: 'c2', kind: 'instagram', externalId: '444' }),
    ];
    await start({ name: 'Insta' });
    expect(question()).toBe('');
    expect(written()).toEqual(['connections.update', 'inbox.channels.create']);
  });

  it('asks nothing while an id cannot be one: it says so at the field', async () => {
    await start({ ...BOTH, pageId: 'my page' });
    expect(question()).toBe('');
    expect(written()).toEqual([]);
    expect(field('pageId').getAttribute('aria-invalid')).toBe('true');
  });

  it('asks nothing for a new connection, nor when Messenger is added to a chosen one', async () => {
    await open();
    await openAdd('instagram');
    await fill({ ...BOTH, token: TOKEN });
    await add();
    expect(question()).toBe('');
    expect(written()).toEqual(['connections.create', 'inbox.channels.create']);
    await openAdd('messenger');
    await choose('con-1');
    await fill({ name: 'Page', pageId: '333' });
    await add();
    expect(question()).toBe('');
    expect(sent('connections.update')).toEqual([]);
  });

  it('asks again on the next try after a refusal', async () => {
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path: 'externalId', code: 'inbox_account_unproven' });
    };
    await start(BOTH);
    await replace();
    expect(question()).toBe('');
    await fill({ instagramAccountId: '777' });
    await add();
    expect(question()).toContain(says('both'));
    expect(sent('connections.update')).toHaveLength(1);
  });

  it('takes the question away when the connection is gone, and does not ask by itself later', async () => {
    await start(BOTH);
    connections = [];
    const read = async () => {
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: connectionsQuery().queryKey });
      });
      await settle();
    };
    await read();
    expect(question()).toBe('');
    connections = [connection()];
    await read();
    expect(question()).toBe('');
    expect(written()).toEqual([]);
  });
});

describe('a half-finished attempt', () => {
  const start = async () => {
    await open();
    await openAdd('whatsapp');
    await fill({ name: 'Shop line', phoneNumberId: '111', businessAccountId: '222', token: TOKEN });
  };
  const unproven = () => {
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path: 'externalId', code: 'inbox_account_unproven' });
    };
  };

  it('says what failed, keeps what was typed, and retries on the same connection', async () => {
    unproven();
    await start();
    await add();
    expect(saidAt('phoneNumberId')).toContain(words.errors.inbox_account_unproven);
    expect(drawer()?.querySelector('[data-slot="connection-kept"]')?.textContent).toContain(
      'Shop line',
    );
    expect(field('token').value).toBe(TOKEN);
    expect(field('businessAccountId').value).toBe('222');
    fake.answers['inbox.channels.create'] = () => channel();
    await fill({ phoneNumberId: '999' });
    await add();
    const [made] = sent('connections.create');
    expect(sent('connections.create')).toHaveLength(1);
    expect(sent('connections.update')).toEqual([
      {
        id: made?.id,
        expectedVersion: 1,
        name: 'Shop line',
        settings: { phoneNumberId: '999', businessAccountId: '222' },
        secrets: { accessToken: TOKEN },
      },
    ]);
    expect(drawer()).toBeNull();
    expect(cachedMutations()).not.toContain(TOKEN);
  });

  it('removes the connection on cancel', async () => {
    unproven();
    await start();
    await add();
    await cancel();
    expect(sent('connections.remove')).toEqual([{ id: sent('connections.create')[0]?.id }]);
    expect(drawer()).toBeNull();
    expect(document.querySelector('[data-slot="connection-left"]')?.textContent).toBe('');
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(cachedMutations()).not.toContain(TOKEN);
  });

  it('says on the page that the connection is left when the removal fails', async () => {
    unproven();
    fake.answers['connections.remove'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await start();
    await add();
    await cancel();
    expect(drawer()).toBeNull();
    expect(document.querySelector('[data-slot="connection-left"]')?.textContent).toBe(
      meta.left.replace('{{name}}', 'Shop line'),
    );
    // It is said until the next channel is added.
    await pressAndSettle(button(list.add));
    expect(document.querySelector('[data-slot="connection-left"]')?.textContent).toBe('');
  });

  it('removes it when the page is left with the drawer open', async () => {
    unproven();
    await start();
    await add();
    const answers = fake.answers;
    const calls = fake.calls;
    await unmount();
    // `unmount` forgets the answers and calls; the removal comes after it.
    fake.answers = answers;
    fake.calls = calls;
    await settle();
    expect(sent('connections.remove')).toHaveLength(1);
  });

  it('waits for a call on its way before it closes', async () => {
    const answer = held<unknown>();
    fake.answers['inbox.channels.create'] = () => answer.promise;
    await start();
    await add();
    await cancel();
    expect(drawer()).not.toBeNull();
    await act(async () => answer.fail(invalid({ path: 'kind', code: 'inbox_channel_limit' })));
    await settle();
    expect(drawer()).toBeNull();
    expect(sent('connections.remove')).toHaveLength(1);
  });
});

/** Each refusal the server sends, by the input that must say it; `''` stands below the form. */
const CONNECTION_REFUSALS: [path: string, code: string, at: string][] = [
  ['name', 'invalid', 'name'],
  ['key', 'invalid', ''],
  ['id', 'invalid', ''],
  ['connector', 'unknown_connector', ''],
  ['connector', 'connector_off', ''],
  ['key', 'key_taken', ''],
  ['settings.phoneNumberId', 'invalid_setting', 'phoneNumberId'],
  ['settings.businessAccountId', 'invalid_setting', 'businessAccountId'],
  ['secrets.accessToken', 'unknown_secret', 'token'],
  ['secrets.accessToken', 'secret_invalid', 'token'],
  ['secrets.accessToken', 'secret_too_long', 'token'],
  ['secrets', 'secrets_unavailable', ''],
];
const CHANNEL_REFUSALS: [path: string, code: string, at: string][] = [
  ['connectionId', 'inbox_connection_invalid', ''],
  ['connectionId', 'inbox_route_taken', 'businessAccountId'],
  ['externalId', 'inbox_account_unproven', 'phoneNumberId'],
  ['externalId', 'inbox_route_taken', 'phoneNumberId'],
  ['externalId', 'invalid_external_id', 'phoneNumberId'],
  ['kind', 'inbox_channel_limit', ''],
  ['kind', 'feature_off', ''],
  ['inbox', 'inbox_not_bound', ''],
  ['name', 'invalid_name', 'name'],
];

const textFor = (path: string, code: string): string => {
  const at = words.errorsAt as Record<string, Record<string, string>>;
  const key =
    path === 'externalId' && code === 'invalid_external_id'
      ? 'meta_account'
      : path === 'connectionId' && code === 'inbox_route_taken'
        ? 'meta_business'
        : path.replaceAll('.', '_');
  return at[key]?.[code] ?? (words.errors as Record<string, string>)[code] ?? '';
};

describe('every refusal has its words at its field', () => {
  it.each([
    ...CONNECTION_REFUSALS.map((r) => ['connections.create', ...r] as const),
    ...CHANNEL_REFUSALS.map((r) => ['inbox.channels.create', ...r] as const),
  ])('%s: %s %s', async (procedure, path, code, at) => {
    fake.answers[procedure] = () => {
      throw invalid({ path, code });
    };
    await open();
    await openAdd('whatsapp');
    await fill({ name: 'Line', phoneNumberId: '111', businessAccountId: '222', token: TOKEN });
    await add();
    const text = textFor(path, code);
    expect(text).not.toBe('');
    if (at === '') expect(below()).toContain(text);
    else {
      expect(saidAt(at)).toContain(text);
      expect(below()).toBe('');
      expect(field(at).getAttribute('aria-invalid')).toBe('true');
    }
    expect(field('token').value).toBe(TOKEN);
    expect(field('phoneNumberId').value).toBe('111');
    expect(document.body.textContent).not.toContain('server text nobody may read');
    await cancel();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(cachedMutations()).not.toContain(TOKEN);
  });

  it.each([
    ['settings.pageId', 'pageId'],
    ['settings.instagramAccountId', 'instagramAccountId'],
    ['secrets.pageAccessToken', 'token'],
  ])('a Page: %s', async (path, at) => {
    const code = at === 'token' ? 'secret_invalid' : 'invalid_setting';
    fake.answers['connections.create'] = () => {
      throw invalid({ path, code });
    };
    await open();
    await openAdd('messenger');
    await fill({ name: 'Page', pageId: '333', token: TOKEN });
    await add();
    expect(saidAt(at)).toContain(textFor(path, code));
  });

  it.each(['CONFLICT', 'NOT_FOUND'] as const)('%s from the retry', async (code) => {
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path: 'externalId', code: 'inbox_account_unproven' });
    };
    fake.answers['connections.update'] = () => {
      throw refusal(code);
    };
    await open();
    await openAdd('whatsapp');
    await fill({ name: 'Line', phoneNumberId: '111', businessAccountId: '222', token: TOKEN });
    await add();
    await add();
    expect(below()).toContain(words.errors[code]);
  });

  it('checks an id before it is sent', async () => {
    await open();
    await openAdd('whatsapp');
    await fill({ name: 'Line', phoneNumberId: '11 1x', businessAccountId: '222', token: TOKEN });
    await add();
    expect(saidAt('phoneNumberId')).toContain(
      words.errorsAt.settings_phoneNumberId.invalid_setting,
    );
    expect(written()).toEqual([]);
  });
});

describe('editing and "New token"', () => {
  beforeEach(() => {
    connections = [connection()];
    channels = [channel({ kind: 'messenger', externalId: '333', name: 'Page' })];
  });
  const named = (action: string) => button(`${action}: Page`);

  it('renames a channel and leaves the account', async () => {
    await open();
    await pressAndSettle(named(list.actions.edit));
    expect(fieldsShown()).toEqual(['name']);
    expect(drawer()?.querySelector('[data-slot="fixed-account"]')?.textContent).toContain('333');
    await fill({ name: 'New name' });
    await pressAndSettle(button(meta.save));
    expect(sent('inbox.channels.update')).toEqual([
      { id: 'c1', expectedVersion: 3, name: 'New name' },
    ]);
  });

  it.each(['Page', ' Page '])('sends nothing and closes when nothing changed: "%s"', async (as) => {
    await open();
    await pressAndSettle(named(list.actions.edit));
    await fill({ name: as });
    await pressAndSettle(button(meta.save));
    expect(written()).toEqual([]);
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(named(list.actions.edit));
  });

  it('counts the name it opened with as a change once a conflict read another', async () => {
    fake.answers['inbox.channels.update'] = () => {
      channels = [channel({ kind: 'messenger', externalId: '333', name: 'Theirs', version: 8 })];
      throw refusal('CONFLICT');
    };
    await open();
    await pressAndSettle(named(list.actions.edit));
    await fill({ name: 'Mine' });
    await pressAndSettle(button(meta.save));
    await fill({ name: 'Page' });
    await pressAndSettle(button(meta.save));
    expect(sent('inbox.channels.update')[1]).toEqual({
      id: 'c1',
      expectedVersion: 8,
      name: 'Page',
    });
  });

  it('changes the connection only, and the token is gone after', async () => {
    await open();
    const opener = named(list.actions.token);
    await pressAndSettle(opener);
    await fill({ token: TOKEN });
    await pressAndSettle(button(meta.token.save), 2);
    expect(sent('connections.update')).toEqual([
      { id: 'con-1', expectedVersion: 5, secrets: { pageAccessToken: TOKEN } },
    ]);
    expect(written()).toEqual(['connections.update']);
    expect(drawer()).toBeNull();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(cachedMutations()).not.toContain(TOKEN);
    expect(document.activeElement).toBe(opener);
    expect(document.querySelector('[data-slot="channel-said"]')?.textContent).toBe(
      meta.token.saved,
    );
  });

  it.each([
    ['secrets.pageAccessToken', 'secret_invalid'],
    ['secrets.pageAccessToken', 'secret_too_long'],
  ])('keeps the token after %s %s', async (path, code) => {
    fake.answers['connections.update'] = () => {
      throw invalid({ path, code });
    };
    await open();
    await pressAndSettle(named(list.actions.token));
    await fill({ token: TOKEN });
    await pressAndSettle(button(meta.token.save));
    expect(saidAt('token')).toContain(textFor(path, code));
    expect(field('token').value).toBe(TOKEN);
  });

  it('asks for a token, reads the version again after a conflict, and says a gone connection', async () => {
    await open();
    await pressAndSettle(named(list.actions.token));
    await pressAndSettle(button(meta.token.save));
    expect(saidAt('token')).toContain(words.errorsAt.secrets_pageAccessToken.secret_required);
    expect(written()).toEqual([]);
    fake.answers['connections.update'] = () => {
      connections = [connection({ version: 9 })];
      throw refusal('CONFLICT');
    };
    await fill({ token: TOKEN });
    await pressAndSettle(button(meta.token.save));
    expect(drawer()?.querySelector('[data-slot="conflict-note"]')).not.toBeNull();
    fake.answers['connections.update'] = () => ({ version: 10 });
    await pressAndSettle(button(meta.token.save));
    expect(sent('connections.update').at(-1)?.expectedVersion).toBe(9);
    connections = [];
    await queryClient.invalidateQueries();
    await pressAndSettle(named(list.actions.token));
    expect(drawer()?.querySelector('[data-slot="connection-gone"]')?.textContent).toBe(
      meta.token.gone,
    );
  });

  it('has no "New token" without connections, and it is off in a read-only workspace', async () => {
    await open({ features: FEATURES.filter((f) => f !== 'connectors.core') });
    expect(hasButton(list.actions.token)).toBe(false);
    await unmount();
    fake.answers['inbox.settings.get'] = () => ({ bound: true, bindings: {}, issues: [] });
    fake.answers['inbox.channels.list'] = () => ({ items: channels });
    queryClient.clear();
    await open({ stage: 'restricted' });
    expect(named(list.actions.token).getAttribute('aria-disabled')).toBe('true');
  });
});
