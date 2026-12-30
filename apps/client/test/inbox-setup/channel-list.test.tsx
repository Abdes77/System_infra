// The list of channels on the Channels page (TUI18S03, QU18.2): each state and error in words,
// the kinds that may be added, pause, resume, switch off, test and remove with the row's own
// version, what each refusal says, where the focus goes, and the cards of the phone. The API is
// faked at the client's link; everything above it is real.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import {
  CHANNEL_KINDS,
  type ChannelFormProps,
  type ChannelKind,
  FORMS,
} from '../../src/views/settings/inbox-setup/kinds';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  describedBy,
  en,
  fake,
  held,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

const words = en.channels;
const list = words.list;
const KINDS = Object.keys(CHANNEL_KINDS) as ChannelKind[];
const ALL = [
  'core',
  'inbox.core',
  'inbox.ai.reply',
  'inbox.email',
  'inbox.test',
  'inbox.whatsapp',
  'inbox.meta',
  'inbox.widget',
];
const READY = { bound: true, bindings: {}, issues: [] };

const channel = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  kind: 'email',
  name: 'Shop mail',
  status: 'active',
  externalId: 'shop@example.test',
  connectionId: null,
  settings: { imap: { host: 'imap.example.test' } },
  secretNames: [],
  lastOkAt: null,
  lastErrorCode: null,
  aiMode: 'off',
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});
type Channel = ReturnType<typeof channel>;

/** What the server holds; `inbox.channels.list` reads it. */
let channels: Channel[];
let bound: boolean;

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: ALL, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, SETUP_PAGES[0]);
  const { host } = await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
  return host;
}

const row = (id = 'c1') => {
  const found = document.querySelector<HTMLElement>(`[data-channel="${id}"]`);
  if (!found) throw new Error(`no row ${id}`);
  return found;
};
const textOf = (slot: string, id = 'c1') =>
  row(id).querySelector(`[data-slot="${slot}"]`)?.textContent;
const said = (id = 'c1') => textOf('channel-said', id);
const listSaid = () => document.querySelector('[data-slot="list-said"]')?.textContent;
const actionsOf = (id = 'c1') =>
  [...row(id).querySelectorAll('button[data-action]')].map((b) => b.getAttribute('data-action'));
const action = (name: keyof typeof list.actions, of = 'Shop mail') =>
  button(`${list.actions[name]}: ${of}`);
const dialog = () => document.querySelector('[role="dialog"]');
const confirm = () => {
  const found = document.querySelector<HTMLButtonElement>('[data-action="confirm-remove"]');
  if (!found) throw new Error('no question');
  return found;
};
const addButton = () =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === list.add);
const isOff = (b: Element) => b.getAttribute('aria-disabled') === 'true';
const heading = () =>
  [...document.querySelectorAll('h2')].find((h) => h.textContent === list.title);

async function pressAndSettle(target: HTMLButtonElement, times = 1) {
  await press(target, times);
  await settle();
}

function FakeForm({ kind, returnFocus, onClose }: ChannelFormProps) {
  return (
    <div data-testid="form" data-kind={kind}>
      <button
        type="button"
        onClick={() => {
          onClose();
          returnFocus.current?.focus();
        }}
      >
        Done
      </button>
    </div>
  );
}
const withForms = (...kinds: ChannelKind[]) => {
  for (const kind of kinds) FORMS[kind] = FakeForm;
};

beforeEach(() => {
  // The list's own tests start without forms; a kind gets one only where a test says so.
  for (const kind of KINDS) delete FORMS[kind];
  queryClient.clear();
  channels = [channel()];
  bound = true;
  fake.answers['me.get'] = () => meOf();
  fake.answers['inbox.settings.get'] = () =>
    bound ? READY : { bound: false, bindings: null, issues: [] };
  fake.answers['inbox.channels.list'] = () => ({ items: channels });
  fake.answers['inbox.channels.update'] = (input) => {
    const { id, status } = input as { id: string; status: string };
    channels = channels.map((c) => (c.id === id ? { ...c, status, version: c.version + 1 } : c));
    return channels.find((c) => c.id === id);
  };
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
  for (const kind of KINDS) delete FORMS[kind];
});

describe('the list', () => {
  it('shows name, kind, each state in words, the last good contact and the AI mode', async () => {
    channels = [
      channel({ lastOkAt: '2026-12-20T08:30:00.000Z', aiMode: 'draft' }),
      channel({ id: 'c2', name: 'B', status: 'paused', kind: 'test', aiMode: 'auto' }),
      channel({ id: 'c3', name: 'C', status: 'error', kind: 'whatsapp' }),
      channel({ id: 'c4', name: 'D', status: 'disabled', kind: 'messenger' }),
      channel({ id: 'c5', name: 'E', status: 'unverified', kind: 'instagram' }),
      channel({ id: 'c6', name: 'F', kind: 'widget' }),
    ];
    const host = await open();
    const states = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => textOf('channel-state', id));
    expect(states).toEqual(['Active', 'Paused', 'Error', 'Switched off', 'Not verified']);
    const kinds = channels.map((c) => textOf('channel-kind', c.id));
    expect(kinds).toEqual([
      'Email',
      'Test channel',
      'WhatsApp',
      'Messenger',
      'Instagram',
      'Website chat',
    ]);
    for (const c of channels) expect(row(c.id).querySelector('svg[aria-hidden]')).not.toBeNull();
    expect(row().querySelector('[data-channel-name]')?.textContent).toBe('Shop mail');
    expect(row().textContent).toContain('12/20/26');
    expect(row('c2').textContent).toContain(list.never);
    expect(textOf('channel-ai')).toBe(list.aiMode.draft);
    expect(textOf('channel-ai', 'c2')).toBe(list.aiMode.auto);
    expect([...host.querySelectorAll('th[scope="row"]')]).toHaveLength(6);
  });

  it('shows no AI mode without the AI in the plan', async () => {
    const host = await open({ features: ALL.filter((f) => f !== 'inbox.ai.reply') });
    expect(host.querySelector('[data-slot="channel-ai"]')).toBeNull();
    expect([...host.querySelectorAll('th')].map((th) => th.textContent)).not.toContain(list.ai);
  });

  const mail = (side: 'imap' | 'smtp', code: keyof typeof list.lastError) =>
    list.lastError[side].replace('{{problem}}', String(list.lastError[code]));
  const gate = (code: string) => list.lastError.mail_host.replace('{{code}}', code);
  const unknown = (code: string) => list.lastError.unknown.replace('{{code}}', code);

  it.each([
    ...[
      'auth_failed',
      'tls',
      'timeout',
      'connect_failed',
      'message_too_large',
      'secrets_unavailable',
      'secrets_invalid',
      'settings_invalid',
      'suppressed',
      'send_failed',
      'inbox_route_taken',
      'connection_revoked',
      'meta_policy_blocked',
    ].map((code) => [code, list.lastError[code as keyof typeof list.lastError]]),
    ['imap_auth_failed', mail('imap', 'auth_failed')],
    ['imap_tls', mail('imap', 'tls')],
    ['smtp_timeout', mail('smtp', 'timeout')],
    ['smtp_connect_failed', mail('smtp', 'connect_failed')],
    ['imap_server_error', mail('imap', 'server_error')],
    ['imap_message_too_large', mail('imap', 'message_too_large')],
    ['mail_host_dns_failed', list.lastError.host_dns_failed],
    ['mail_host_tls', list.lastError.host_tls],
    ['mail_host_timeout', list.lastError.host_timeout],
    ['mail_host_connect_failed', list.lastError.host_connect_failed],
    ['mail_host_host_blocked', gate('mail_host_host_blocked')],
    ['brand_new', unknown('brand_new')],
    ['imap_brand_new', unknown('imap_brand_new')],
    ['a.b c', unknown('a.b c')],
  ])('says the last error %s in words', async (code, text) => {
    channels = [channel({ status: 'error', lastErrorCode: code })];
    await open();
    expect(typeof text).toBe('string');
    expect(textOf('channel-error')).toBe(text);
  });

  it.each(['active', 'paused', 'disabled'])(
    'names an error left on a channel that is %s as the last one',
    async (status) => {
      channels = [channel({ status, lastErrorCode: 'connection_revoked' })];
      await open();
      expect(textOf('channel-error')).toBe(`Last error: ${list.lastError.connection_revoked}`);
    },
  );

  it('offers only what a state allows', async () => {
    channels = ['active', 'paused', 'error', 'disabled', 'unverified'].map((status, i) =>
      channel({ id: `c${i + 1}`, name: status, status }),
    );
    await open();
    expect(actionsOf('c1')).toEqual(['pause', 'off', 'test', 'remove']);
    expect(actionsOf('c2')).toEqual(['resume', 'off', 'test', 'remove']);
    expect(actionsOf('c3')).toEqual(['pause', 'resume', 'off', 'test', 'remove']);
    expect(actionsOf('c4')).toEqual(['resume', 'test', 'remove']);
    expect(actionsOf('c5')).toEqual(['test', 'remove']);
  });

  it('lists a channel whose kind is off without actions, and does not offer the kind', async () => {
    channels = [channel({ kind: 'widget' })];
    withForms('email', 'widget');
    await open({ features: ALL.filter((f) => f !== 'inbox.widget') });
    expect(textOf('not-in-plan')).toBe(list.notInPlan);
    expect(actionsOf()).toEqual([]);
    await pressAndSettle(addButton() as HTMLButtonElement);
    const offered = [...(dialog() as Element).querySelectorAll('[data-kind]')];
    expect(offered.map((b) => b.getAttribute('data-kind'))).toEqual(['email']);
  });

  it('says when there is none yet', async () => {
    channels = [];
    const host = await open();
    expect(host.querySelector('[data-slot="no-channels"]')?.textContent).toBe(list.empty);
  });

  it('shows loading, then a failure with "Try again", which reads again', async () => {
    const answer = held<unknown>();
    fake.answers['inbox.channels.list'] = () => answer.promise;
    queryClient.setQueryData(['me'], meOf({ features: ALL }));
    const { host } = await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
    expect(host.querySelector('[data-slot="setup-loading"]')).not.toBeNull();
    await act(async () => answer.fail(refusal('SERVICE_UNAVAILABLE')));
    await settle();
    await settle();
    expect(host.textContent).toContain(words.errors.SERVICE_UNAVAILABLE);
    fake.answers['inbox.channels.list'] = () => ({ items: channels });
    await pressAndSettle(button(words.tryAgain));
    expect(row().querySelector('[data-channel-name]')?.textContent).toBe('Shop mail');
  });

  it('asks for nothing when the page may not be opened', async () => {
    await open({ grants: { customize: false } });
    expect(callsOf('inbox.channels.list')).toEqual([]);
  });

  it('turns every change button off in a read-only workspace, and says why', async () => {
    withForms('email');
    await open({ stage: 'restricted' });
    const buttons = [
      action('pause'),
      action('off'),
      action('test'),
      action('remove'),
      addButton() as HTMLButtonElement,
    ];
    for (const b of buttons) {
      expect(isOff(b)).toBe(true);
      expect(describedBy(b)).toBe(words.readOnly);
      await pressAndSettle(b);
    }
    expect(dialog()).toBeNull();
    expect(fake.calls.map((c) => c.name)).not.toContain('inbox.channels.update');
    expect(callsOf('inbox.channels.test')).toEqual([]);
  });
});

describe('adding', () => {
  it('has no button while no kind has a form', async () => {
    await open();
    expect(addButton()).toBeUndefined();
  });

  it('offers the kinds that are on and have a form, draws the form, and takes the focus back', async () => {
    withForms('email', 'test');
    await open();
    const add = addButton() as HTMLButtonElement;
    await pressAndSettle(add);
    const offered = [...(dialog() as Element).querySelectorAll<HTMLButtonElement>('[data-kind]')];
    expect(offered.map((b) => b.getAttribute('data-kind'))).toEqual(['email', 'test']);
    await pressAndSettle(offered[1] as HTMLButtonElement);
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-testid="form"]')?.getAttribute('data-kind')).toBe('test');
    await pressAndSettle(button('Done'));
    expect(document.querySelector('[data-testid="form"]')).toBeNull();
    expect(document.activeElement).toBe(add);
  });

  it('gives the focus back to the button when the choice is closed', async () => {
    withForms('email');
    await open();
    await pressAndSettle(addButton() as HTMLButtonElement);
    await pressAndSettle(button(en.common.close));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(addButton());
  });

  it('is not there while the inbox is not connected: the page says to connect it first', async () => {
    withForms('email');
    bound = false;
    const host = await open();
    expect(addButton()).toBeUndefined();
    expect(host.querySelector('[data-slot="connect-first"]')?.textContent).toBe(list.connectFirst);
  });

  it('is on at 19 channels and off at 20, with the sentence', async () => {
    withForms('email');
    channels = Array.from({ length: 19 }, (_, i) => channel({ id: `c${i}`, name: `n${i}` }));
    await open();
    expect(isOff(addButton() as HTMLButtonElement)).toBe(false);
    await unmount();
    queryClient.clear();
    channels.push(channel({ id: 'c19', name: 'n19' }));
    fake.answers['inbox.settings.get'] = () => READY;
    fake.answers['inbox.channels.list'] = () => ({ items: channels });
    await open();
    const add = addButton() as HTMLButtonElement;
    expect(isOff(add)).toBe(true);
    expect(describedBy(add)).toBe(list.limit.replace('{{max}}', '20'));
    expect(words.errors.inbox_channel_limit).toBe(describedBy(add));
    await pressAndSettle(add);
    expect(dialog()).toBeNull();
  });
});

describe('pause, resume and switch off', () => {
  it('send the row’s version and the status, never the settings, one after another', async () => {
    await open();
    await pressAndSettle(action('pause'));
    expect(textOf('channel-state')).toBe(list.state.paused);
    expect(said()).toBe(list.done.pause);
    // The button turned into "Resume" under the focus.
    expect(document.activeElement).toBe(action('resume'));
    await pressAndSettle(action('resume'));
    expect(said()).toBe(list.done.resume);
    await pressAndSettle(action('off'));
    expect(textOf('channel-state')).toBe(list.state.disabled);
    expect(said()).toBe(list.done.off);
    expect(callsOf('inbox.channels.update').map((c) => c.input)).toEqual([
      { id: 'c1', expectedVersion: 3, status: 'paused' },
      { id: 'c1', expectedVersion: 4, status: 'active' },
      { id: 'c1', expectedVersion: 5, status: 'disabled' },
    ]);
    // "Switch off" is gone with the focus on it: the focus goes to the row's name.
    expect(document.activeElement).toBe(row().querySelector('[data-channel-name]'));
  });

  it('send once for a double press', async () => {
    await open();
    await pressAndSettle(action('pause'), 2);
    expect(callsOf('inbox.channels.update')).toHaveLength(1);
  });

  it('turn the other buttons of the row off while one is on its way, not those of another', async () => {
    channels = [channel(), channel({ id: 'c2', name: 'Other' })];
    const answer = held<unknown>();
    fake.answers['inbox.channels.test'] = () => answer.promise;
    await open();
    await pressAndSettle(action('test'));
    for (const name of ['pause', 'off', 'remove'] as const) {
      expect(isOff(action(name))).toBe(true);
      expect(action(name).textContent).toBe(list.actions[name]);
      expect(isOff(action(name, 'Other'))).toBe(false);
    }
    await pressAndSettle(action('remove'));
    expect(dialog()).toBeNull();
    await act(async () => answer.release({ ok: true, code: null }));
    await settle();
    expect(isOff(action('pause'))).toBe(false);
  });

  it('show the new state at once, and name its version, while the list is still being read', async () => {
    await open();
    const reading = held<void>();
    fake.answers['inbox.channels.list'] = async () => {
      await reading.promise;
      return { items: channels };
    };
    await pressAndSettle(action('pause'));
    expect(textOf('channel-state')).toBe(list.state.paused);
    expect(said()).toBe(list.done.pause);
    await act(async () => reading.release());
    await settle();
  });

  it('take the last answer of the row and what stood above the list away', async () => {
    channels = [channel(), channel({ id: 'c2', name: 'Other' })];
    fake.answers['inbox.channels.remove'] = () => {
      channels = channels.filter((c) => c.id !== 'c2');
      return {};
    };
    fake.answers['inbox.channels.test'] = () => ({ ok: false, code: 'timeout' });
    await open();
    await pressAndSettle(action('test'));
    expect(said()).toBe(list.test.timeout);
    // A failure is drawn as one; a success is not.
    const line = () => row().querySelector('[data-slot="channel-said"]') as HTMLElement;
    expect(line().className).toContain('text-destructive');
    await pressAndSettle(action('remove', 'Other'));
    await pressAndSettle(confirm());
    expect(listSaid()).toBe('“Other” was removed.');
    const answer = held<unknown>();
    fake.answers['inbox.channels.test'] = () => answer.promise;
    await pressAndSettle(action('test'));
    expect([said(), listSaid()]).toEqual(['', '']);
    await act(async () => answer.release({ ok: true, code: null }));
    await settle();
    expect(line().className).not.toContain('text-destructive');
  });

  it('read the list again when the plan no longer has the kind', async () => {
    await open();
    const before = callsOf('inbox.channels.list').length;
    fake.answers['inbox.channels.update'] = () => {
      throw invalid({ path: 'kind', code: 'feature_off' });
    };
    await pressAndSettle(action('pause'));
    expect(callsOf('inbox.channels.list').length).toBeGreaterThan(before);
  });

  it('after CONFLICT read the list again, say so, and use the new version next', async () => {
    await open();
    channels = [channel({ version: 8, name: 'Shop mail' })];
    fake.answers['inbox.channels.update'] = () => {
      throw refusal('CONFLICT', { reason: 'version' });
    };
    const before = callsOf('inbox.channels.list').length;
    await pressAndSettle(action('pause'));
    expect(callsOf('inbox.channels.list').length).toBeGreaterThan(before);
    expect(said()).toBe(list.conflictRead);
    await pressAndSettle(action('pause'));
    expect(callsOf('inbox.channels.update').map((c) => c.input)).toEqual([
      { id: 'c1', expectedVersion: 3, status: 'paused' },
      { id: 'c1', expectedVersion: 8, status: 'paused' },
    ]);
  });

  it('after CONFLICT claim no reading that failed', async () => {
    await open();
    fake.answers['inbox.channels.update'] = () => {
      throw refusal('CONFLICT', { reason: 'version' });
    };
    fake.answers['inbox.channels.list'] = () => {
      throw refusal();
    };
    await pressAndSettle(action('pause'));
    expect(said()).toBe(words.errors.CONFLICT);
  });

  it('say that a channel is gone above the list, and put the focus on its title', async () => {
    await open();
    fake.answers['inbox.channels.update'] = () => {
      channels = [];
      throw refusal('NOT_FOUND');
    };
    await pressAndSettle(action('pause'));
    expect(document.querySelector('[data-channel]')).toBeNull();
    expect(listSaid()).toBe(`Shop mail: ${list.refused.NOT_FOUND}`);
    expect(document.activeElement).toBe(heading());
  });

  it.each([
    ['feature_off', invalid({ path: 'kind', code: 'feature_off' }), list.refused.feature_off],
    [
      'inbox_unverified',
      invalid({ path: 'status', code: 'inbox_unverified' }),
      list.refused.inbox_unverified,
    ],
    [
      'inbox_connection_invalid',
      invalid({ path: 'connectionId', code: 'inbox_connection_invalid' }),
      list.refused.inbox_connection_invalid,
    ],
    [
      'secret_required',
      invalid({ path: 'secrets.imapPassword', code: 'secret_required' }),
      list.refused.secret_required,
    ],
    ['read-only', refusal('TENANT_READ_ONLY'), words.errors.TENANT_READ_ONLY],
    [
      'an unknown code',
      invalid({ path: 'status', code: 'brand_new' }),
      words.general.replace('{{code}}', 'brand_new'),
    ],
    ['no answer', refusal(), words.noAnswer],
  ])('say %s in words at the row', async (_, error, text) => {
    await open();
    fake.answers['inbox.channels.update'] = () => {
      throw error;
    };
    await pressAndSettle(action('pause'));
    expect(said()).toBe(text);
    expect(row().textContent).not.toContain('server text nobody may read');
    expect(isOff(action('pause'))).toBe(false);
  });
});

describe('testing', () => {
  it('has its button at every kind that is on', async () => {
    channels = KINDS.map((kind, i) => channel({ id: `c${i}`, name: kind, kind }));
    await open();
    for (const [i] of KINDS.entries()) expect(actionsOf(`c${i}`)).toContain('test');
  });

  it('tests once for a double press, and announces the result at its row', async () => {
    channels = [channel(), channel({ id: 'c2', name: 'Other' })];
    const answer = held<unknown>();
    fake.answers['inbox.channels.test'] = () => answer.promise;
    await open();
    await press(action('test'), 2);
    await settle();
    expect(action('test').textContent).toBe(list.working.test);
    expect(isOff(action('test'))).toBe(true);
    await act(async () => answer.release({ ok: true, code: null }));
    await settle();
    expect(callsOf('inbox.channels.test').map((c) => c.input)).toEqual([{ id: 'c1' }]);
    expect(said()).toBe(list.testPassed);
    expect(row().querySelector('[data-slot="channel-said"]')?.getAttribute('role')).toBe('status');
    expect(said('c2')).toBe('');
    expect(document.activeElement).toBe(action('test'));
  });

  it.each([
    ...Object.entries(list.test),
    ['brand_new', list.testFailed.replace('{{code}}', 'brand_new')],
  ])('says the failure %s in words', async (code, text) => {
    fake.answers['inbox.channels.test'] = () => ({ ok: false, code });
    await open();
    await pressAndSettle(action('test'));
    expect(said()).toBe(text);
  });

  it('has a text for every code the brief names', () => {
    expect(Object.keys(list.test).sort()).toEqual([
      'auth_failed',
      'connect_failed',
      'inbox_account_unproven',
      'inbox_connection_invalid',
      'inbox_route_taken',
      'invalid_setting',
      'secrets_unavailable',
      'server_error',
      'timeout',
      'tls',
    ]);
  });

  it('proves a Meta channel, and says when the proof is refused', async () => {
    channels = [channel({ kind: 'messenger', connectionId: 'con-1' })];
    let answer: unknown = { ok: true, code: null };
    fake.answers['inbox.channels.test'] = () => answer;
    await open();
    await pressAndSettle(action('test'));
    expect(said()).toBe(list.testPassed);
    answer = { ok: false, code: 'inbox_account_unproven' };
    await pressAndSettle(action('test'));
    expect(said()).toBe(list.test.inbox_account_unproven);
  });

  it('says that the hourly limit is reached', async () => {
    fake.answers['inbox.channels.test'] = () => {
      throw invalid({ path: 'id', code: 'rate_limited' });
    };
    await open();
    await pressAndSettle(action('test'));
    expect(said()).toBe(list.refused.rate_limited);
  });
});

describe('removing', () => {
  beforeEach(() => {
    fake.answers['inbox.channels.remove'] = (input) => {
      channels = channels.filter((c) => c.id !== (input as { id: string }).id);
      return {};
    };
  });

  it('asks first, naming the channel and what is lost; "Cancel" gives the focus back', async () => {
    await open();
    await pressAndSettle(action('remove'));
    expect(dialog()?.textContent).toContain('Remove “Shop mail”?');
    expect(dialog()?.textContent).toContain(list.removeText);
    expect(dialog()?.textContent).not.toContain(list.removeWidget);
    const cancel = [...(dialog() as Element).querySelectorAll('button')].find(
      (b) => b.textContent === en.common.cancel,
    );
    await pressAndSettle(cancel as HTMLButtonElement);
    expect(dialog()).toBeNull();
    expect(callsOf('inbox.channels.remove')).toEqual([]);
    expect(document.activeElement).toBe(action('remove'));
  });

  it('names that a website chat’s snippet stops working', async () => {
    channels = [channel({ kind: 'widget' })];
    await open();
    await pressAndSettle(action('remove'));
    expect(dialog()?.textContent).toContain(list.removeWidget);
  });

  it('removes once with the row’s version, says so and puts the focus on the list’s title', async () => {
    channels = [channel(), channel({ id: 'c2', name: 'Other' })];
    await open();
    await pressAndSettle(action('remove'));
    await pressAndSettle(confirm(), 2);
    expect(callsOf('inbox.channels.remove').map((c) => c.input)).toEqual([
      { id: 'c1', expectedVersion: 3 },
    ]);
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-channel="c1"]')).toBeNull();
    expect(row('c2')).not.toBeNull();
    expect(listSaid()).toBe('“Shop mail” was removed.');
    expect(document.activeElement).toBe(heading());
  });

  it('does not ask when another action was pressed just before', async () => {
    const answer = held<unknown>();
    fake.answers['inbox.channels.test'] = () => answer.promise;
    await open();
    const [test, remove] = [action('test'), action('remove')];
    // Both before the page is drawn again: the buttons are not off yet.
    await act(async () => {
      test.click();
      remove.click();
    });
    await settle();
    expect(dialog()).toBeNull();
    await act(async () => answer.release({ ok: true, code: null }));
    await settle();
  });

  it('keeps the question open while the removal is on its way', async () => {
    const answer = held<unknown>();
    fake.answers['inbox.channels.remove'] = async () => {
      await answer.promise;
      channels = [];
      return {};
    };
    await open();
    await pressAndSettle(action('remove'));
    await pressAndSettle(confirm());
    await pressAndSettle(button(en.common.close));
    expect(dialog()).not.toBeNull();
    expect(confirm().textContent).toBe(list.working.remove);
    await act(async () => answer.release({}));
    await settle();
    expect(dialog()).toBeNull();
  });

  it('names the version the question was asked about, not one read while it stood open', async () => {
    await open();
    await pressAndSettle(action('remove'));
    channels = [channel({ version: 9, name: 'Renamed by someone else' })];
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['inbox', 'channels'] });
    });
    await settle();
    expect(row().textContent).toContain('Renamed by someone else');
    await pressAndSettle(confirm());
    expect(callsOf('inbox.channels.remove').map((c) => c.input)).toEqual([
      { id: 'c1', expectedVersion: 3 },
    ]);
  });

  it('of a channel that is already gone says so and puts the focus on the list’s title', async () => {
    channels = [channel(), channel({ id: 'c2', name: 'Other' })];
    await open();
    fake.answers['inbox.channels.remove'] = () => {
      channels = channels.filter((c) => c.id !== 'c1');
      throw refusal('NOT_FOUND');
    };
    await pressAndSettle(action('remove'));
    await pressAndSettle(confirm());
    await settle();
    expect(document.querySelector('[data-channel="c1"]')).toBeNull();
    expect(listSaid()).toBe(`Shop mail: ${list.refused.NOT_FOUND}`);
    expect(document.activeElement).toBe(heading());
  });

  it('after CONFLICT closes the question, reads again and says so at the row', async () => {
    await open();
    fake.answers['inbox.channels.remove'] = () => {
      throw refusal('CONFLICT', { reason: 'version' });
    };
    await pressAndSettle(action('remove'));
    await pressAndSettle(confirm());
    expect(dialog()).toBeNull();
    expect(said()).toBe(list.conflictRead);
    expect(document.activeElement).toBe(action('remove'));
  });
});

describe('on the phone', () => {
  const width = window.innerWidth;
  const resize = (to: number) =>
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: to });
  beforeEach(() => resize(390));
  afterEach(() => resize(width));

  it('draws cards with every action instead of the table', async () => {
    channels = [channel({ status: 'error', lastErrorCode: 'imap_auth_failed', aiMode: 'auto' })];
    const host = await open();
    expect(host.querySelector('table')).toBeNull();
    expect(row().tagName).toBe('LI');
    expect(row().querySelector('h3')?.textContent).toBe('Shop mail');
    expect(textOf('channel-state')).toBe(list.state.error);
    expect(textOf('channel-kind')).toBe('Email');
    expect(textOf('channel-ai')).toBe(`${list.ai}: ${list.aiMode.auto}`);
    expect(row().textContent).toContain(`${list.lastOk}: ${list.never}`);
    expect(actionsOf()).toEqual(['pause', 'resume', 'off', 'test', 'remove']);
    // The actions wrap, so that none is pushed off the screen.
    expect(action('pause').parentElement?.className).toContain('flex-wrap');
  });

  it('acts from a card as from a row', async () => {
    await open();
    await pressAndSettle(action('off'));
    expect(textOf('channel-state')).toBe(list.state.disabled);
    expect(document.activeElement).toBe(row().querySelector('[data-channel-name]'));
  });
});
