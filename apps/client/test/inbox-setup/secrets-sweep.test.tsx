// The four forms that take or make a secret (a mailbox, a Meta connection, a new Meta token, a test
// channel), swept in one way (TUI18S23): after a refusal and closing, and after somebody else signed
// in while the call was on its way, the secret is in no input, text, cache, storage, address or line
// of the console. While the form holds it, the sweep finds it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  en,
  FEATURES,
  fake,
  held,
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
const MARK = 'fixture-marker-7d1c-of-a-secret';
const WHEN = '2026-12-01T10:00:00.000Z';
const ALL = [
  ...FEATURES,
  ...['inbox.test', 'inbox.whatsapp', 'inbox.meta', 'inbox.email', 'connectors.core'],
];
const person = (id: string) =>
  meOf({ user: { id, email: `${id}@acme.test`, name: id }, features: ALL }) as unknown as PageMe;

const CHANNEL = {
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
  createdAt: WHEN,
  updatedAt: WHEN,
};
const CONNECTION = {
  id: 'con-1',
  key: 'whatsapp_one',
  name: 'Shop line',
  connector: 'whatsapp_cloud',
  host: 'graph.example.test',
  status: 'active',
  version: 5,
  secrets: [{ name: 'accessToken', set: true }],
  lastTest: null,
  updatedAt: WHEN,
};

let runtime: Awaited<ReturnType<typeof mount>>['runtime'];
let written: unknown[][];

/** Everything a person, another script or the next user could read here. */
function sweep(): string {
  const inputs = [...document.querySelectorAll<HTMLInputElement>('input, textarea')];
  const caches = [queryClient, runtime].map((client) => [
    client
      .getQueryCache()
      .getAll()
      .map(({ queryKey, state }) => [queryKey, state, `${state.error}`]),
    client
      .getMutationCache()
      .getAll()
      .map(({ state }) => [state, `${state.error}`]),
  ]);
  return JSON.stringify([
    document.documentElement.outerHTML,
    inputs.map(({ value }) => value),
    caches,
    [{ ...localStorage }, { ...sessionStorage }],
    [window.location.href, document.cookie, document.title],
    written.map((line) => line.map(String)),
  ]);
}

async function pressAndSettle(target: HTMLButtonElement) {
  await press(target);
  await settle();
}
const inDrawer = <T extends Element>(selector: string): T => {
  const found = document.querySelector<T>(`[role="dialog"] ${selector}`);
  if (!found) throw new Error(`no ${selector} in the drawer`);
  return found;
};
const openAdd = async (kind: string) => {
  await pressAndSettle(button(words.list.add));
  await pressAndSettle(inDrawer<HTMLButtonElement>(`[data-kind="${kind}"]`));
};
async function fillAll(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) {
    await type(inDrawer<HTMLInputElement>(`[data-field="${name}"]`), value);
  }
  for (const input of document.querySelectorAll<HTMLInputElement>('input[type="password"]')) {
    await type(input, MARK);
  }
}

/** Each form: how it is opened and filled in, and the call that carries the secret. */
const FORMS: [string, { call: string; fill: () => Promise<void> }][] = [
  [
    'a mailbox',
    {
      call: 'inbox.channels.create',
      fill: async () => {
        await openAdd('email');
        await fillAll({
          name: 'Shop mail',
          address: 'shop@example.test',
          imapHost: 'imap.example.test',
          imapUser: 'shop@example.test',
          smtpHost: 'smtp.example.test',
          smtpUser: 'shop@example.test',
        });
      },
    },
  ],
  [
    'a Meta connection',
    {
      call: 'connections.create',
      fill: async () => {
        await openAdd('whatsapp');
        await fillAll({ name: 'Shop line', phoneNumberId: '111', businessAccountId: '222' });
      },
    },
  ],
  [
    'a new Meta token',
    {
      call: 'connections.update',
      fill: async () => {
        await pressAndSettle(button(`${words.list.actions.token}: Shop line`));
        await fillAll({});
      },
    },
  ],
  [
    'a test channel',
    {
      call: 'inbox.channels.create',
      fill: async () => {
        await openAdd('test');
        await fillAll({ name: 'Try-out', label: 'try-out' });
      },
    },
  ],
];

const submit = () => pressAndSettle(inDrawer<HTMLButtonElement>('form [type="submit"]'));
/** The secret as the call carried it: typed, or made by the form of a test channel. */
function sentIn(call: string): string {
  const input = callsOf(call).at(-1)?.input as { secrets: Record<string, string> } | undefined;
  const [value = ''] = Object.values(input?.secrets ?? {});
  expect(value.length).toBeGreaterThan(20);
  return value;
}

beforeEach(async () => {
  queryClient.clear();
  written = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, name).mockImplementation((...line: unknown[]) => void written.push(line));
  }
  fake.answers = {
    'me.get': () => person('second'),
    'inbox.settings.get': () => ({ bound: true, bindings: {}, issues: [], origin: '' }),
    'inbox.channels.list': () => ({ items: [CHANNEL] }),
    'connections.list': () => ({ items: [CONNECTION] }),
  };
  const me = person('first');
  queryClient.setQueryData(['me'], me);
  await loadData(me, queryClient, SETUP_PAGES[0]);
  ({ runtime } = await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />));
});
afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
});

describe.each(FORMS)('the secret of %s', (_what, { call, fill }) => {
  it.each([
    ['a refusal of the server', () => refusal('INTERNAL_SERVER_ERROR')],
    [
      'a refusal that names a field',
      () => refusal('VALIDATION', { issues: [{ path: 'name', code: 'invalid_name' }] }),
    ],
    ['an answer that got lost', () => refusal()],
  ])('is nowhere after %s and closing', async (_how, why) => {
    fake.answers[call] = () => {
      throw why();
    };
    await fill();
    await submit();
    const secret = sentIn(call);
    // The form still stands: what was typed is found where it is.
    if (secret === MARK) expect(sweep()).toContain(secret);
    await pressAndSettle(button(en.common.cancel));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(sweep()).not.toContain(secret);
  });

  it('is nowhere once somebody else signed in while it was on its way, whatever the answer', async () => {
    for (const settleIt of ['release', 'fail'] as const) {
      const late = held<unknown>();
      fake.answers[call] = () => late.promise;
      await fill();
      await submit();
      const secret = sentIn(call);
      const { answers } = fake;
      await unmount();
      fake.answers = answers;
      queryClient.setQueryData(['me'], person('second'));
      if (settleIt === 'release') late.release({ ...CHANNEL, version: 9 });
      else late.fail(refusal('INTERNAL_SERVER_ERROR'));
      await settle();
      expect(sweep()).not.toContain(secret);
      queryClient.setQueryData(['me'], person('first'));
      ({ runtime } = await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />));
    }
  });
});
