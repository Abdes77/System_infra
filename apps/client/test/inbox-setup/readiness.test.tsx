// "Is the inbox ready" at the top of the Channels page (TUI18S02, QU18.1): the three states, every
// issue in words, the button that is off and why, one press that sends once, failures, and who
// gets the not-found page. The API is faked at the client's link; everything above it is real.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  describedBy,
  en,
  FEATURES,
  fake,
  hasButton,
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
const BINDINGS = { lead: { typeId: 'type-1', fields: { name: 'field-1' } } };
const READY = { bound: true, bindings: BINDINGS, issues: [] };
const NOT_CONNECTED = { bound: false, bindings: null, issues: [] as unknown[] };
const staleAt = (...keys: string[]) => ({
  bound: false,
  bindings: BINDINGS,
  issues: keys.map((key) => ({ code: 'inbox_binding_stale', key })),
});
const missing = (...issues: { code: string; key: string }[]) => ({ ...NOT_CONNECTED, issues });

/** Opens the page as its route does: the data loader first, then the page. */
async function open(me: Record<string, unknown> = {}) {
  const who = meOf(me) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, SETUP_PAGES[0]);
  const { host, runtime } = await mount(
    <ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />,
  );
  const panel = () => host.querySelector('[data-slot="readiness"]');
  return {
    host,
    runtime,
    state: () => panel()?.getAttribute('data-state'),
    badge: () => host.querySelector('[data-slot="readiness-state"]')?.textContent,
    issues: () =>
      [...host.querySelectorAll('[data-slot="readiness-issues"] li')].map((li) => li.textContent),
    said: () => host.querySelector('[data-slot="readiness-said"]')?.textContent,
    text: () => host.textContent ?? '',
  };
}

const isOff = (b: Element) => b.getAttribute('aria-disabled') === 'true';

beforeEach(() => {
  queryClient.clear();
  fake.answers['me.get'] = () => meOf();
  // The list below the panel (TUI18S03) reads its channels; none here.
  fake.answers['inbox.channels.list'] = () => ({ items: [] });
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

describe('the three states', () => {
  it('says that the inbox is ready, with nothing to press', async () => {
    fake.answers['inbox.settings.get'] = () => READY;
    const page = await open();
    expect(page.host.querySelector('h1')?.textContent).toBe('Channels');
    expect(page.state()).toBe('ready');
    expect(page.badge()).toBe('Ready');
    expect(page.text()).toContain(words.readiness.ready.text);
    expect(page.host.querySelectorAll('button')).toHaveLength(0);
    // The loader's answer is drawn; the page does not ask a second time.
    expect(callsOf('inbox.settings.get')).toHaveLength(1);
  });

  it('connects an inbox that is not connected, and says so', async () => {
    let bound = false;
    fake.answers['inbox.settings.get'] = () => (bound ? READY : NOT_CONNECTED);
    fake.answers['inbox.settings.bind'] = () => {
      bound = true;
      return { bindings: BINDINGS };
    };
    const page = await open();
    expect(page.state()).toBe('notConnected');
    expect(page.badge()).toBe('Not connected');
    expect(page.issues()).toEqual([]);
    const later = ['inbox', 'ai'];
    queryClient.setQueryData(later, 'old');
    page.runtime.setQueryData(later, 'old');

    await press(button('Connect the inbox'));
    await settle();
    expect(page.state()).toBe('ready');
    expect(page.said()).toBe('The inbox is connected.');
    // The button is gone: the focus is on the heading, not lost.
    expect(document.activeElement?.textContent).toBe('Is the inbox ready?');
    expect(callsOf('inbox.settings.get')).toHaveLength(2);
    // Binding moves the version of the AI settings too: whatever was read of the inbox is stale.
    expect(queryClient.getQueryState(later)?.isInvalidated).toBe(true);
    expect(page.runtime.getQueryState(later)?.isInvalidated).toBe(true);
  });

  it('connects again an inbox that no longer fits', async () => {
    let bound = false;
    fake.answers['inbox.settings.get'] = () =>
      bound ? READY : staleAt('lead', 'inbox_message.conversation');
    fake.answers['inbox.settings.bind'] = () => {
      bound = true;
      return { bindings: BINDINGS };
    };
    const page = await open();
    expect(page.state()).toBe('stale');
    expect(page.badge()).toBe('No longer fits');
    expect(page.issues()).toEqual([
      'The record type “Lead” was removed or replaced.',
      'The field “Conversation” of “Message” was removed or changed.',
    ]);
    expect(isOff(button('Connect again'))).toBe(false);
    await press(button('Connect again'));
    await settle();
    expect(page.state()).toBe('ready');
  });
});

describe('the issues in words', () => {
  it('names the type and the field of each code, and shows an unknown key or code as it is', async () => {
    fake.answers['inbox.settings.get'] = () =>
      missing(
        { code: 'inbox_type_missing', key: 'lead' },
        { code: 'inbox_field_missing', key: 'inbox_conversation.customer_email' },
        { code: 'inbox_field_type', key: 'inbox_message.conversation' },
        { code: 'inbox_field_missing', key: 'inbox_message.new_field' },
        { code: 'inbox_type_missing', key: 'order' },
        { code: 'inbox_something_new', key: 'lead.name' },
      );
    const page = await open();
    expect(page.issues()).toEqual([
      'The record type “Lead” is missing.',
      '“Conversation” has no field “Customer email”.',
      'The field “Conversation” of “Message” has the wrong type.',
      'Something the inbox needs does not fit: inbox_message.new_field (inbox_field_missing).',
      'Something the inbox needs does not fit: order (inbox_type_missing).',
      'Something the inbox needs does not fit: lead.name (inbox_something_new).',
    ]);
  });

  it('has a name for exactly the types and fields the server binds', () => {
    const source = readFileSync('packages/server/src/inbox/binding.ts', 'utf8');
    const table = source.match(/INBOX_FIELD_KEYS = \{\n([\s\S]*?)\n\} as const/)?.[1] ?? '';
    const keys: Record<string, string[]> = {};
    let type = '';
    for (const line of table.split('\n')) {
      const typeKey = line.match(/^ {2}(\w+): \{$/)?.[1];
      const fieldKey = line.match(/^ {4}(\w+): \{ type:/)?.[1];
      if (typeKey) {
        type = typeKey;
        keys[type] = [];
      } else if (fieldKey) keys[type]?.push(fieldKey);
    }
    expect(Object.values(keys).flat().length).toBeGreaterThan(20);
    expect(Object.keys(words.types)).toEqual(Object.keys(keys));
    expect(
      Object.fromEntries(
        Object.entries(words.fields).map(([k, v]) => [k, Object.keys(v as object)]),
      ),
    ).toEqual(keys);
  });
});

describe('the button that is off', () => {
  it('stays off, with the reason, while an issue stands that connecting cannot solve', async () => {
    let answer: unknown = missing({ code: 'inbox_type_missing', key: 'lead' });
    fake.answers['inbox.settings.get'] = () => answer;
    const page = await open();
    const connect = button('Connect the inbox');
    expect(isOff(connect)).toBe(true);
    // Reachable all the same, or nobody would hear the reason.
    expect(connect.disabled).toBe(false);
    expect(describedBy(connect)).toBe(words.readiness.blocked);
    await press(connect);
    await settle();
    expect(callsOf('inbox.settings.bind')).toEqual([]);

    // Corrected in another window: "Check again" reads it, and the button is on.
    answer = NOT_CONNECTED;
    await press(button('Check again'));
    await settle();
    expect(page.issues()).toEqual([]);
    expect(page.said()).toBe('Checked again.');
    expect(isOff(button('Connect the inbox'))).toBe(false);
    expect(hasButton('Check again')).toBe(false);
    expect(document.activeElement?.textContent).toBe('Is the inbox ready?');
  });

  it('is off once connecting again was refused, and names what the refusal names', async () => {
    fake.answers['inbox.settings.get'] = () => staleAt('lead.email');
    fake.answers['inbox.settings.bind'] = () => {
      throw invalid({ path: 'lead.email', code: 'inbox_field_missing' });
    };
    const page = await open();
    await press(button('Connect again'));
    await settle();
    expect(page.issues()).toEqual(['“Lead” has no field “Email”.']);
    expect(isOff(button('Connect again'))).toBe(true);
    expect(document.activeElement).toBe(button('Connect again'));
    expect(page.host.querySelector('[role="alert"]')?.textContent).toBe(words.readiness.blocked);
    expect(page.text()).not.toContain('server text');

    await press(button('Check again'));
    await settle();
    expect(page.issues()).toEqual(['The field “Email” of “Lead” was removed or changed.']);
    expect(isOff(button('Connect again'))).toBe(false);
  });

  it('is off in a read-only workspace, which still sees everything', async () => {
    fake.answers['inbox.settings.get'] = () => staleAt('lead');
    const page = await open({ stage: 'restricted' });
    expect(page.issues()).toEqual(['The record type “Lead” was removed or replaced.']);
    const connect = button('Connect again');
    expect(isOff(connect)).toBe(true);
    expect(describedBy(connect)).toBe(words.readOnly);
    await press(connect);
    await settle();
    expect(callsOf('inbox.settings.bind')).toEqual([]);
  });
});

describe('sending and failing', () => {
  it('sends once for a double press and keeps the focus while it works', async () => {
    const bind = held<unknown>();
    fake.answers['inbox.settings.get'] = () => NOT_CONNECTED;
    fake.answers['inbox.settings.bind'] = () => bind.promise;
    await open();
    const connect = button('Connect the inbox');
    await press(connect, 2);
    await settle();
    expect(connect.textContent).toBe('Connecting…');
    expect(isOff(connect)).toBe(true);
    expect(document.activeElement).toBe(connect);
    await press(connect);
    expect(callsOf('inbox.settings.bind')).toHaveLength(1);
    await act(async () => bind.fail(refusal('SERVICE_UNAVAILABLE')));
    await settle();
    // Refused: said in our words, and the same button tries again.
    expect(document.body.textContent).toContain(words.errors.SERVICE_UNAVAILABLE);
    expect(document.body.textContent).not.toContain('server text');
    expect(isOff(connect)).toBe(false);
    await press(connect);
    await settle();
    expect(callsOf('inbox.settings.bind')).toHaveLength(2);
  });

  it('says that the page could not be read, and reads again on "Try again"', async () => {
    fake.answers['inbox.settings.get'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    const page = await open();
    expect(page.text()).toContain('That did not work (INTERNAL_SERVER_ERROR). Try again.');
    expect(page.state()).toBeUndefined();
    expect(callsOf('inbox.settings.get')).toHaveLength(1);

    const second = held<unknown>();
    fake.answers['inbox.settings.get'] = () => second.promise;
    const again = button('Try again');
    await press(again, 2);
    await settle();
    // The notice and its button stay while it is read, so the focus has a place.
    expect(document.activeElement).toBe(again);
    expect(again.textContent).toBe('Trying…');
    expect(callsOf('inbox.settings.get')).toHaveLength(2);
    await act(async () => second.release(READY));
    await settle();
    expect(page.state()).toBe('ready');
    expect(hasButton('Try again')).toBe(false);
    expect(page.host.contains(document.activeElement)).toBe(true);
  });

  it('keeps the page and says so when a later reading fails', async () => {
    fake.answers['inbox.settings.get'] = () => missing({ code: 'inbox_type_missing', key: 'lead' });
    const page = await open();
    fake.answers['inbox.settings.get'] = () => {
      throw refusal();
    };
    await press(button('Check again'));
    await settle();
    expect(page.text()).toContain(words.noAnswer);
    expect(page.issues()).toHaveLength(1);
    expect(page.said()).toBe('');
  });
});

describe('who may open the page', () => {
  for (const [who, me] of [
    ['a member without the grant', { grants: { customize: false } }],
    ['a workspace without the feature', { features: FEATURES.filter((f) => f !== 'inbox.core') }],
  ] as const) {
    it(`shows ${who} the not-found page and calls nothing`, async () => {
      fake.answers['inbox.settings.get'] = () => READY;
      const page = await open(me);
      expect(page.host.querySelector('h1')?.textContent).toBe(en.shell.notFoundTitle);
      expect(page.state()).toBeUndefined();
      expect(fake.calls).toEqual([]);
    });
  }
});
