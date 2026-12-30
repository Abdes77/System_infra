// The setup forms against what the server stores (board order 330): a new record saved with only
// what is required is what the server makes without the form, an untouched save of an existing one
// writes nothing, and nothing the forms leave out or empty reads as "no limit" on the server. The
// answers here store as the server does: with the contract's inputs and the server's own schemas.
import { contract } from '@erp/api-contract';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import {
  defaultAiSettings,
  inboxAiSettingsSchema,
  parseAiSettings,
} from '../../../../packages/server/src/inbox/ai/settings.ts';
import { emailChannelSettingsSchema } from '../../../../packages/server/src/inbox/email/config.ts';
import { MetaMessagingConnectionSettings } from '../../../../packages/server/src/inbox/messenger/credentials.ts';
import { WhatsAppConnectionSettings } from '../../../../packages/server/src/inbox/whatsapp/credentials.ts';
import {
  readWidgetSettings,
  widgetSettingsSchema,
} from '../../../../packages/server/src/inbox/widget/connection.ts';
import { isOriginAllowed } from '../../../../packages/server/src/inbox/widget/origins.ts';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { AiPage, loadData as loadAi } from '../../src/views/settings/inbox-setup/ai/ai-page';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  en,
  fake,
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
const FEATURES = [
  'core',
  'inbox.core',
  'inbox.email',
  'inbox.test',
  'inbox.whatsapp',
  'inbox.meta',
  'inbox.widget',
  'inbox.ai.reply',
  'connectors.core',
];
type Json = Record<string, unknown>;

/** What a procedure takes of an input: what the contract does not name is dropped or refused. */
const taken = (procedure: { '~orpc': { inputSchema?: unknown } }, input: unknown) =>
  (procedure['~orpc'].inputSchema as z.ZodType<Json>).parse(JSON.parse(JSON.stringify(input)));

/** The settings a channel is stored with (`settingsOf` of the server's channel store). */
function storedSettings(kind: string, given: unknown): Json {
  if (kind === 'email') return emailChannelSettingsSchema.parse(given ?? {});
  if (kind === 'widget')
    return { ...widgetSettingsSchema().parse(given ?? { allowedOrigins: [] }) };
  expect(given ?? {}).toEqual({});
  return {};
}

const row = (over: Json) => ({
  id: 'c1',
  kind: 'test',
  name: 'Shop',
  status: 'active',
  externalId: 'x',
  connectionId: null as string | null,
  settings: {} as Json,
  secretNames: [] as string[],
  lastOkAt: null,
  lastErrorCode: null,
  aiMode: 'off',
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});
let channels: ReturnType<typeof row>[];
let connections: Json[];

/** A direct call of `inbox.channels.create`, and what its row then holds. */
function create(input: unknown) {
  const { kind, name, externalId, connectionId, settings, secrets } = taken(
    contract.inbox.channels.create,
    input,
  ) as { kind: string; name: string; [key: string]: unknown };
  return row({
    kind,
    name,
    externalId: externalId ?? 'wpk_made_by_the_server',
    connectionId: connectionId ?? null,
    settings: storedSettings(kind, settings),
    secretNames: Object.keys((secrets as object | undefined) ?? {}).sort(),
    version: 1,
  });
}

async function open(loader: typeof loadData, entry: (typeof SETUP_PAGES)[number], page: ReactNode) {
  const who = meOf({ features: FEATURES }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loader(who, queryClient, entry);
  await mount(page);
}
const openChannels = () =>
  open(loadData, SETUP_PAGES[0], <ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
const openAi = () =>
  open(loadAi, SETUP_PAGES[1], <AiPage entry={SETUP_PAGES[1]} pages={SETUP_PAGES} />);
const one = <T extends Element = HTMLButtonElement>(selector: string): T => {
  const found = document.querySelectorAll<T>(selector);
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`);
  return found[0] as T;
};
const go = async (target: HTMLButtonElement) => {
  await press(target);
  await settle();
};
const written = () =>
  fake.calls.map((c) => c.name).filter((n) => /\.(create|update|remove|set|rotateKey)$/.test(n));

beforeEach(() => {
  queryClient.clear();
  channels = [];
  connections = [];
  fake.answers['me.get'] = () => meOf({ features: FEATURES });
  fake.answers['inbox.settings.get'] = () => ({
    bound: true,
    bindings: {},
    issues: [],
    origin: 'https://acme.example.test',
  });
  fake.answers['inbox.channels.list'] = () => ({ items: channels });
  fake.answers['inbox.channels.create'] = (input) => {
    const made = create(input);
    channels = [...channels, made];
    return made;
  };
  fake.answers['connections.list'] = () => ({ items: connections });
  fake.answers['connections.create'] = (input) => {
    const made = taken(contract.connections.create, input);
    const schema =
      made.connector === 'whatsapp_cloud'
        ? WhatsAppConnectionSettings
        : MetaMessagingConnectionSettings;
    connections = [{ ...made, settings: schema.parse(made.settings) }];
    return { id: made.id, version: 1 };
  };
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

const IMAP = { host: 'imap.example.test', port: 993, username: 'shop@example.test' };
const SMTP = { host: 'smtp.example.test', port: 465, username: 'shop@example.test' };

describe('a new channel with only what is required', () => {
  const add = async (kind: string, values: Record<string, string>) => {
    await openChannels();
    await go(button(words.list.add));
    await go(one(`[data-kind="${kind}"]`));
    for (const [name, value] of Object.entries(values)) {
      await type(
        one<HTMLInputElement>(`[data-field="${name}"], [data-secret="${name}"] input`),
        value,
      );
    }
    await go(one('form [type="submit"]'));
    expect(channels).toHaveLength(1);
    const { id: _, ...made } = channels[0] as ReturnType<typeof row>;
    return made;
  };
  const direct = (input: unknown) => {
    const { id: _, ...made } = create(input);
    return made;
  };

  it('is the mailbox the server makes of the two servers alone', async () => {
    const made = await add('email', {
      name: 'Shop',
      address: 'shop@example.test',
      imapHost: IMAP.host,
      imapUser: IMAP.username,
      smtpHost: SMTP.host,
      smtpUser: SMTP.username,
      imapPassword: 'fixture-one',
      smtpPassword: 'fixture-two',
    });
    expect(made).toEqual(
      direct({
        kind: 'email',
        name: 'Shop',
        externalId: 'shop@example.test',
        settings: { imap: IMAP, smtp: SMTP },
        secrets: { imapPassword: 'x', smtpPassword: 'x' },
      }),
    );
    expect(made.settings).toMatchObject({ fromName: null, folder: 'INBOX' });
  });

  it('is the website chat the server makes without settings: no site may show it', async () => {
    const made = await add('widget', { name: 'Shop' });
    expect(made).toEqual(direct({ kind: 'widget', name: 'Shop' }));
    expect(made.settings).toEqual({ allowedOrigins: [] });
  });

  it('is the test channel the server makes without settings', async () => {
    const made = await add('test', { name: 'Shop', label: 'demo' });
    expect(made).toEqual(
      direct({ kind: 'test', name: 'Shop', externalId: 'demo', secrets: { secret: 'x' } }),
    );
  });

  it.each([
    ['whatsapp', { phoneNumberId: '111', businessAccountId: '222' }, '111'],
    ['messenger', { pageId: '333' }, '333'],
    ['instagram', { pageId: '333', instagramAccountId: '444' }, '444'],
  ])(
    'is the %s channel the server makes, on a connection with these ids only',
    async (kind, ids, account) => {
      const made = await add(kind, { name: 'Shop', ...ids, token: 'fixture-token' });
      expect(connections).toMatchObject([{ settings: ids }]);
      expect(Object.keys(connections[0]?.settings as object)).toEqual(Object.keys(ids));
      expect(made).toEqual(
        direct({ kind, name: 'Shop', externalId: account, connectionId: made.connectionId ?? '' }),
      );
    },
  );
});

describe('an untouched save of an existing record', () => {
  const GATEWAY = Object.assign(refusal('GATEWAY_TIMEOUT'), { status: 504 });
  const full = { imap: { ...IMAP, host: 'mx.other.test' }, smtp: { ...SMTP, port: 587 } };
  it.each([
    [
      'a mailbox with every setting',
      {
        kind: 'email',
        settings: { ...full, fromName: 'Kim', folder: 'Support', loopToken: 'l'.repeat(20) },
      },
    ],
    [
      'a mailbox without the optional ones',
      { kind: 'email', settings: { imap: IMAP, smtp: SMTP } },
    ],
    [
      'a mailbox with members this version does not know',
      { kind: 'email', settings: { ...full, dailyLimit: 25, imap: { ...IMAP, later: true } } },
    ],
    ['a mailbox whose settings are gone', { kind: 'email', settings: {} }],
    [
      'a website chat with every setting',
      { kind: 'widget', settings: { allowedOrigins: ['https://shop.example'], greeting: 'Hi!' } },
    ],
    [
      'a website chat with an unknown member',
      { kind: 'widget', settings: { allowedOrigins: [], later: 1 } },
    ],
    ['a website chat without settings', { kind: 'widget', settings: {} }],
    ['a test channel', { kind: 'test' }],
    ['a WhatsApp number', { kind: 'whatsapp', connectionId: 'con-1' }],
    ['a Facebook Page', { kind: 'messenger', connectionId: 'con-1' }],
    ['an Instagram account', { kind: 'instagram', connectionId: 'con-1' }],
  ])('writes nothing: %s', async (_, over) => {
    channels = [row(over)];
    await openChannels();
    await go(button(`${words.list.actions.edit}: Shop`));
    await go(one('form [type="submit"]'));
    expect(document.querySelector('form')).toBeNull();
    expect(written()).toEqual([]);
  });

  it.each([
    ['email', { settings: full }, refusal()],
    ['widget', { settings: { allowedOrigins: [] } }, GATEWAY],
    ['test', {}, refusal()],
    ['messenger', { connectionId: 'con-1' }, GATEWAY],
  ])('is not one when the answer of the save before was lost: %s', async (kind, over, error) => {
    channels = [row({ kind, ...over })];
    let lost = true;
    fake.answers['inbox.channels.update'] = (input) => {
      const { name, expectedVersion } = taken(contract.inbox.channels.update, input);
      const now = channels[0] as ReturnType<typeof row>;
      if (expectedVersion !== now.version) throw refusal('CONFLICT');
      channels = [{ ...now, name: name as string, version: now.version + 1 }];
      if (!lost) return channels[0];
      lost = false;
      throw error;
    };
    await openChannels();
    await go(button(`${words.list.actions.edit}: Shop`));
    const save = async (name: string) => {
      await type(one<HTMLInputElement>('[data-field="name"]'), name);
      await go(one('form [type="submit"]'));
    };
    // It is stored, but the form does not know: the name it opened with is a change by now.
    await save('Other');
    expect(channels[0]?.name).toBe('Other');
    await save('Shop');
    expect(document.querySelector('[data-slot="conflict-note"]')).not.toBeNull();
    await save('Shop');
    expect(document.querySelector('form')).toBeNull();
    expect(channels[0]?.name).toBe('Shop');
  });

  it('is one after a refusal: that save did not go through', async () => {
    channels = [row({ kind: 'test' })];
    fake.answers['inbox.channels.update'] = () => {
      throw invalid({ path: 'name', code: 'invalid_name' });
    };
    await openChannels();
    await go(button(`${words.list.actions.edit}: Shop`));
    await type(one<HTMLInputElement>('[data-field="name"]'), 'Other');
    await go(one('form [type="submit"]'));
    await type(one<HTMLInputElement>('[data-field="name"]'), 'Shop');
    await go(one('form [type="submit"]'));
    expect(document.querySelector('form')).toBeNull();
    expect(callsOf('inbox.channels.update')).toHaveLength(1);
  });

  it('is not offered for the AI settings, and one switch changes that switch only', async () => {
    const stored = parseAiSettings({
      guardrails: { extraRules: 'Be brief.' },
      conversation: { maxBotReplies: 5, maxWaitSeconds: 1200 },
      persona: { botName: 'Kim' },
    });
    const sent: { settings: unknown }[] = [];
    fake.answers['inbox.ai.settings.get'] = () => ({ settings: stored, version: 4, issues: [] });
    fake.answers['inbox.ai.settings.set'] = (input) => {
      const { settings } = taken(contract.inbox.ai.settings.set, input);
      sent.push({ settings });
      return { settings, version: 5 };
    };
    await openAi();
    await go(one('[data-action="save"]'));
    expect(callsOf('inbox.ai.settings.set')).toEqual([]);
    await go(one('[data-setting="enabled"] [role="switch"]'));
    await go(one('[data-action="save"]'));
    expect(sent).toEqual([{ settings: { ...stored, enabled: true } }]);
    // On a workspace that never saved any, that is the server's own answer to the switch alone.
    await unmount();
    queryClient.clear();
    fake.answers['me.get'] = () => meOf({ features: FEATURES });
    fake.answers['inbox.channels.list'] = () => ({ items: [] });
    fake.answers['inbox.ai.settings.get'] = () => ({
      settings: defaultAiSettings(),
      version: 0,
      issues: [],
    });
    fake.answers['inbox.ai.settings.set'] = (input) => {
      sent.push({ settings: (input as { settings: unknown }).settings });
      return { settings: sent.at(-1)?.settings, version: 1 };
    };
    await openAi();
    await go(one('[data-setting="enabled"] [role="switch"]'));
    await go(one('[data-action="save"]'));
    expect(sent.at(-1)).toEqual({ settings: parseAiSettings({ enabled: true }) });
  });
});

describe('what is missing or empty is never "no limit" on the server', () => {
  it('allows no website where the sites are missing, empty or unreadable', () => {
    for (const stored of [null, {}, { allowedOrigins: [] }, { allowedOrigins: null }]) {
      const { allowedOrigins } = readWidgetSettings(stored);
      expect(isOriginAllowed('https://shop.example', allowedOrigins)).toBe(false);
    }
  });

  it('refuses a mailbox without a server or with another port', () => {
    const refused = (settings: unknown) => emailChannelSettingsSchema.safeParse(settings).success;
    expect(refused({ imap: IMAP, smtp: SMTP })).toBe(true);
    expect(refused({ imap: { ...IMAP, host: '' }, smtp: SMTP })).toBe(false);
    expect(refused({ imap: IMAP, smtp: { ...SMTP, port: null } })).toBe(false);
    expect(refused({ imap: IMAP })).toBe(false);
  });

  it('gives a missing limit of the AI its default and refuses an empty one', () => {
    const defaults = defaultAiSettings();
    expect(parseAiSettings({})).toEqual(defaults);
    const limits = Object.entries(defaults.conversation).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number',
    );
    expect(limits.length).toBeGreaterThan(2);
    for (const [name, value] of limits) {
      expect(Number.isFinite(value)).toBe(true);
      for (const empty of [null, '', -1, Number.MAX_SAFE_INTEGER]) {
        const given = { conversation: { [name]: empty } };
        expect(inboxAiSettingsSchema.safeParse(given).success, `${name}: ${empty}`).toBe(false);
      }
    }
  });
});
