// The website chat of the Channels page (TUI18S07): the sites a person pastes, the greeting, the
// line for the website, ending all running chats, and what each refusal says. The API is faked at
// the client's link; everything above it is real.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  MAX_SITES,
  siteFor,
  toOrigin,
  wwwTwin,
} from '../../src/views/settings/inbox-setup/website/origins';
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
const web = words.website;
const siteWords = words.errorsAt.website_site;
const FEATURES = ['core', 'inbox.core', 'inbox.widget'];
const ORIGIN = 'https://acme.example.test';
const KEY = 'wpk_AbCdEfGhIjKlMnOpQrStUvWx';
const SHOP = 'https://shop.example';
const WWW = 'https://www.shop.example';

const channel = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  kind: 'widget',
  name: 'Shop chat',
  status: 'active',
  externalId: KEY,
  connectionId: null,
  settings: { allowedOrigins: [SHOP, WWW], greeting: 'Hello!' } as Record<string, unknown>,
  secretNames: ['signingSecret'],
  lastOkAt: null,
  lastErrorCode: null,
  aiMode: 'off',
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

let channels: ReturnType<typeof channel>[];
let bound: boolean;

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, SETUP_PAGES[0]);
  await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key) => String(values[key]));
/** The drawer: the first dialog that holds a form. */
const drawer = () => document.querySelector('form')?.closest<HTMLElement>('[role="dialog"]');
const inDrawer = <T extends Element = HTMLInputElement>(selector: string): T => {
  const found = drawer()?.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector} in the drawer`);
  return found;
};
const field = (name: string) => inDrawer(`[data-field="${name}"]`);
const slot = (name: string) => drawer()?.querySelector(`[data-slot="${name}"]`)?.textContent;
const actionOf = (name: string) => inDrawer<HTMLButtonElement>(`[data-action="${name}"]`);
const has = (selector: string) => drawer()?.querySelector(selector) != null;
const sites = () =>
  [...(drawer()?.querySelectorAll('[data-site]') ?? [])].map((li) => li.getAttribute('data-site'));
const line = () => slot('snippet');
const sent = (name: string) => callsOf(name).map((c) => c.input as Record<string, unknown>);
const typeGreeting = async (value: string) => {
  const area = inDrawer<HTMLTextAreaElement>('[data-field="greeting"]');
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
async function pressAndSettle(target: HTMLButtonElement, times = 1) {
  await press(target, times);
  await settle();
}
const openAdd = async () => {
  await pressAndSettle(button(words.list.add));
  const kind = document.querySelector<HTMLButtonElement>('[data-kind="widget"]');
  if (!kind) throw new Error('the website chat is not offered');
  await pressAndSettle(kind);
};
const openEdit = async () => pressAndSettle(button(`${words.list.actions.edit}: Shop chat`));
const addSite = async (text: string) => {
  await type(field('site'), text);
  await press(actionOf('add-site'));
};
const enter = async (input: Element) => {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  await act(async () => {
    input.dispatchEvent(event);
  });
  return event.defaultPrevented;
};

beforeEach(() => {
  queryClient.clear();
  channels = [channel()];
  bound = true;
  fake.answers['me.get'] = () => meOf();
  fake.answers['inbox.settings.get'] = () => ({
    bound,
    bindings: {},
    issues: [],
    origin: ORIGIN,
  });
  fake.answers['inbox.channels.list'] = () => ({ items: channels });
  fake.answers['inbox.channels.create'] = (input) => {
    const { name, settings } = input as ReturnType<typeof channel>;
    const made = channel({ name, settings, version: 1 });
    channels = [made];
    return made;
  };
  fake.answers['inbox.channels.update'] = (input) => {
    // A part that is not sent stays as it is stored.
    const { name, settings } = input as Partial<ReturnType<typeof channel>>;
    const now = channels[0] ?? channel();
    channels = [
      {
        ...now,
        name: name ?? now.name,
        settings: settings ?? now.settings,
        version: now.version + 1,
      },
    ];
    return channels[0];
  };
  fake.answers['inbox.widget.rotateKey'] = () => {
    channels = [{ ...(channels[0] ?? channel()), version: (channels[0]?.version ?? 0) + 1 }];
    return channels[0];
  };
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('what a person pastes', () => {
  it.each([
    ['https://www.shop.example', 'https://www.shop.example', 'same'],
    ['  https://www.shop.example ', 'https://www.shop.example', 'same'],
    ['www.shop.example/contact', 'https://www.shop.example', 'page'],
    ['https://www.shop.example/a/b?next=https://x.example/#top', WWW, 'page'],
    ['shop.example?utm=1', SHOP, 'page'],
    ['https://shop.example/*', SHOP, 'page'],
    ['shop.example', SHOP, 'address'],
    ['https://shop.example/', SHOP, 'address'],
    ['HTTPS://Shop.Example:443', SHOP, 'address'],
    ['shop.example:8443', 'https://shop.example:8443', 'address'],
    ['shop.example.', SHOP, 'address'],
    ['bücher.example', 'https://xn--bcher-kva.example', 'address'],
    ['https://intranet', 'https://intranet', 'same'],
    [`https://${'a'.repeat(292)}`, `https://${'a'.repeat(292)}`, 'same'],
  ])('%s is the site %s (%s)', (text, origin, from) => {
    expect(toOrigin(text)).toEqual({ origin, from });
  });

  it.each([
    ['http://shop.example', 'http'],
    ['ftp://shop.example', 'http'],
    ['https://*.shop.example', 'wildcard'],
    ['*', 'wildcard'],
    ['/contact', 'path'],
    ['https:///contact', 'path'],
    ['?page=1', 'path'],
    ['', 'address'],
    ['https://', 'address'],
    ['contact', 'address'],
    ['me@shop.example', 'address'],
    ['https://me:pw@shop.example', 'address'],
    ['shop.example other.example', 'address'],
    ['shop.example,other.example', 'address'],
    ['https://https://shop.example', 'address'],
    ['javascript:alert(1)', 'address'],
    ['shop.example:99999', 'address'],
    ['shop..example', 'address'],
    [`https://${'a.'.repeat(150)}example`, 'long'],
    [`https://${'a'.repeat(293)}`, 'long'],
  ])('%s is refused (%s), and has its words', (text, problem) => {
    expect(toOrigin(text)).toEqual({ problem });
    expect(siteWords[problem]).toEqual(expect.any(String));
  });

  it('refuses a site twice and the 11th, a duplicate first', () => {
    const ten = Array.from({ length: MAX_SITES }, (_, i) => `https://s${i}.example`);
    expect(siteFor('s9.example', ten.slice(0, 9))).toMatchObject({ origin: 'https://s9.example' });
    expect(siteFor('s10.example', ten)).toEqual({ problem: 'full' });
    expect(siteFor('s3.example/page', ten)).toEqual({ problem: 'duplicate' });
  });

  it.each([
    [SHOP, WWW],
    [WWW, SHOP],
    ['https://shop.example:8443', 'https://www.shop.example:8443'],
    ['https://intranet', null],
    ['https://www.example', null],
    ['https://192.0.2.1', null],
    ['https://[2001:db8::1]', null],
  ])('the other one of %s is %s', (origin, twin) => {
    expect(wwwTwin(origin)).toBe(twin);
  });
});

describe('adding a website chat', () => {
  beforeEach(() => {
    channels = [];
  });

  it('sends the origins and the trimmed greeting once, then shows the line to copy', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    document.documentElement.style.setProperty('--primary', '#0f766e');
    await open();
    await openAdd();
    expect(has('[data-slot="snippet"]')).toBe(false);
    expect(slot('no-sites')).toBe(web.noSites);
    await type(field('name'), ' Shop chat ');
    await addSite('www.shop.example/contact');
    await typeGreeting('  Hello!  ');
    await pressAndSettle(button(web.add), 2);

    expect(sent('inbox.channels.create')).toStrictEqual([
      {
        kind: 'widget',
        name: 'Shop chat',
        settings: { allowedOrigins: [WWW], greeting: 'Hello!' },
      },
    ]);
    expect(document.activeElement?.textContent).toBe(web.added);
    expect(hasButton(en.common.cancel)).toBe(false);
    const expected = `<script async src="${ORIGIN}/widget/v1/chat.js" data-key="${KEY}" data-title="Acme" data-color="#0f766e"></script>`;
    expect(line()).toBe(expected);
    await pressAndSettle(button(web.snippet.copy));
    expect(copied).toEqual([expected]);

    await pressAndSettle(button(web.done));
    expect(drawer()).toBeUndefined();
    expect(document.activeElement).toBe(button(words.list.add));
    document.documentElement.removeAttribute('style');
  });

  it('keeps "Done" on when the workspace turns read-only after the chat was added', async () => {
    await open();
    await openAdd();
    await type(field('name'), 'Shop chat');
    await pressAndSettle(button(web.add));
    await act(async () => {
      queryClient.setQueryData(['me'], meOf({ features: FEATURES, stage: 'restricted' }));
    });
    await settle();
    expect(document.querySelector('[data-slot="read-only-note"]')).not.toBeNull();
    expect(line()).toContain(KEY);
    await pressAndSettle(button(web.done));
    expect(drawer()).toBeUndefined();
  });

  it('leaves an empty greeting out', async () => {
    await open();
    await openAdd();
    await type(field('name'), 'Shop chat');
    await addSite(SHOP);
    await typeGreeting('   ');
    await pressAndSettle(button(web.add));
    expect(sent('inbox.channels.create')).toStrictEqual([
      { kind: 'widget', name: 'Shop chat', settings: { allowedOrigins: [SHOP] } },
    ]);
  });

  it('says what it made of a pasted address, and offers the other one, both ways', async () => {
    await open();
    await openAdd();
    await addSite('www.shop.example/contact');
    expect(sites()).toEqual([WWW]);
    expect(field('site').value).toBe('');
    expect(slot('site-said')).toBe(fill(web.site.page, { site: WWW }));
    expect(actionOf('add-twin').textContent).toBe(fill(web.site.addTwin, { site: SHOP }));
    await press(actionOf('add-twin'));
    expect(sites()).toEqual([WWW, SHOP]);
    expect(has('[data-action="add-twin"]')).toBe(false);
    expect(document.activeElement).toBe(field('site'));

    await press(button(fill(web.site.removeNamed, { site: WWW })));
    expect(sites()).toEqual([SHOP]);
    // What was just taken out is not offered again.
    expect(has('[data-action="add-twin"]')).toBe(false);
    expect(slot('site-said')).toBe(fill(web.site.removed, { site: WWW }));
    expect(document.activeElement).toBe(field('site'));

    await press(button(fill(web.site.removeNamed, { site: SHOP })));
    await addSite('shop.example');
    expect(slot('site-said')).toBe(fill(web.site.address, { site: SHOP }));
    expect(actionOf('add-twin').textContent).toBe(fill(web.site.addTwin, { site: WWW }));
  });

  it.each(['http://shop.example', 'https://*.shop.example', '/contact', SHOP])(
    'refuses %s with words at the field and keeps it there',
    async (text) => {
      await open();
      await openAdd();
      await addSite(SHOP);
      await addSite(text);
      const problem = (siteFor(text, [SHOP]) as { problem: string }).problem;
      expect(describedBy(field('site'))).toContain(siteWords[problem]);
      expect(field('site').getAttribute('aria-invalid')).toBe('true');
      expect(field('site').value).toBe(text);
      expect(sites()).toEqual([SHOP]);
      expect(document.activeElement).toBe(field('site'));
      await type(field('site'), 'other.example');
      expect(field('site').getAttribute('aria-invalid')).toBeNull();
    },
  );

  it('takes the 10th site and refuses the 11th', async () => {
    await open();
    await openAdd();
    for (let i = 1; i <= 9; i++) await addSite(`s${i}.example`);
    expect(has('[data-action="add-twin"]')).toBe(true);
    await addSite('s10.example');
    expect(sites()).toHaveLength(10);
    // No room for the other one either.
    expect(has('[data-action="add-twin"]')).toBe(false);
    await addSite('s11.example');
    expect(sites()).toHaveLength(10);
    expect(describedBy(field('site'))).toContain(siteWords.full);
  });

  it('adds a site by Enter without sending the form', async () => {
    await open();
    await openAdd();
    await type(field('site'), 'shop.example');
    expect(await enter(field('site'))).toBe(true);
    expect(sites()).toEqual([SHOP]);
    // Enter that ends a composition is the keyboard's: what is typed stays.
    await type(field('site'), 'other.example');
    const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    Object.defineProperty(composing, 'isComposing', { value: true });
    await act(async () => {
      field('site').dispatchEvent(composing);
    });
    expect(sites()).toEqual([SHOP]);
    expect(field('site').value).toBe('other.example');
    await type(field('site'), '');
    // With nothing typed Enter is the form's own.
    expect(await enter(field('site'))).toBe(false);
    expect(callsOf('inbox.channels.create')).toHaveLength(0);
  });

  it('takes a site that was typed and not added, and sends nothing while it is refused', async () => {
    await open();
    await openAdd();
    await type(field('name'), 'Shop chat');
    await type(field('site'), 'http://shop.example');
    await pressAndSettle(button(web.add));
    expect(callsOf('inbox.channels.create')).toHaveLength(0);
    expect(describedBy(field('site'))).toContain(siteWords.http);
    expect(document.activeElement).toBe(field('site'));
    await type(field('site'), 'shop.example');
    await pressAndSettle(button(web.add));
    expect(sent('inbox.channels.create')).toMatchObject([{ settings: { allowedOrigins: [SHOP] } }]);
  });

  it('takes a greeting of 500 characters after trimming and refuses 501', async () => {
    await open();
    await openAdd();
    await type(field('name'), 'Shop chat');
    await typeGreeting('g'.repeat(501));
    const area = inDrawer('[data-field="greeting"]');
    expect(describedBy(area)).toContain(words.errorsAt.settings_greeting.invalid_setting);
    await pressAndSettle(button(web.add));
    expect(callsOf('inbox.channels.create')).toHaveLength(0);
    expect(document.activeElement).toBe(area);
    await typeGreeting(` ${'g'.repeat(500)} `);
    expect(area.getAttribute('aria-invalid')).toBeNull();
    await pressAndSettle(button(web.add));
    expect(sent('inbox.channels.create')).toMatchObject([
      { settings: { greeting: 'g'.repeat(500) } },
    ]);
  });

  // Code and path as `nameIssues`, `settingsOf` and `createChannel` of the server's store and
  // `requireKind` of the procedure send them for this kind.
  it.each([
    ['name', 'invalid_name', 'name', words.errors.invalid_name],
    [
      'settings.allowedOrigins.1',
      'invalid_setting',
      'site',
      words.errorsAt.settings_allowedOrigins.invalid_setting,
    ],
    [
      'settings.allowedOrigins',
      'invalid_setting',
      'site',
      words.errorsAt.settings_allowedOrigins.invalid_setting,
    ],
    [
      'settings.greeting',
      'invalid_setting',
      'greeting',
      words.errorsAt.settings_greeting.invalid_setting,
    ],
    ['kind', 'inbox_channel_limit', null, words.errors.inbox_channel_limit],
    ['kind', 'feature_off', null, words.errors.feature_off],
    ['settings', 'invalid_setting', null, words.errors.invalid_setting],
    ['inbox', 'inbox_not_bound', null, words.errors.inbox_not_bound],
    ['secrets', 'secrets_unavailable', null, words.errors.secrets_unavailable],
  ])(
    'says the refusal %s %s at its place and keeps what was typed',
    async (path, code, at, text) => {
      fake.answers['inbox.channels.create'] = () => {
        if (code === 'inbox_not_bound') bound = false;
        throw invalid({ path, code });
      };
      await open();
      await openAdd();
      await type(field('name'), 'Shop chat');
      await addSite(SHOP);
      await addSite('other.example');
      await typeGreeting('Hello!');
      await pressAndSettle(button(web.add));
      if (at === null) {
        expect(slot('failed-call')).toBe(text);
      } else {
        expect(describedBy(field(at))).toContain(text);
        expect(document.activeElement).toBe(field(at));
        expect(has('[data-slot="failed-call"]')).toBe(false);
      }
      expect(drawer()?.textContent).not.toContain('server text');
      expect(field('name').value).toBe('Shop chat');
      expect(sites()).toEqual([SHOP, 'https://other.example']);
      expect(inDrawer<HTMLTextAreaElement>('[data-field="greeting"]').value).toBe('Hello!');
      expect(callsOf('inbox.channels.create')).toHaveLength(1);
    },
  );

  it('marks the site that was refused, not the one now in its place', async () => {
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path: 'settings.allowedOrigins.0', code: 'invalid_setting' });
    };
    await open();
    await openAdd();
    await addSite(SHOP);
    await addSite('other.example');
    await pressAndSettle(button(web.add));
    const marked = () =>
      [...(drawer()?.querySelectorAll('[data-site]') ?? [])]
        .filter((li) => li.textContent?.includes(web.site.refused))
        .map((li) => li.getAttribute('data-site'));
    expect(marked()).toEqual([SHOP]);
    await press(button(fill(web.site.removeNamed, { site: SHOP })));
    expect(sites()).toEqual(['https://other.example']);
    expect(marked()).toEqual([]);
  });

  it('marks the one refused site, until it is removed', async () => {
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path: 'settings.allowedOrigins.1', code: 'invalid_setting' });
    };
    await open();
    await openAdd();
    await addSite(SHOP);
    await addSite('other.example');
    await pressAndSettle(button(web.add));
    const marked = () =>
      [...(drawer()?.querySelectorAll('[data-site]') ?? [])]
        .filter((li) => li.textContent?.includes(web.site.refused))
        .map((li) => li.getAttribute('data-site'));
    expect(marked()).toEqual(['https://other.example']);
    await press(button(fill(web.site.removeNamed, { site: 'https://other.example' })));
    expect(marked()).toEqual([]);
    expect(field('site').getAttribute('aria-invalid')).toBeNull();
  });
});

describe('editing a website chat', () => {
  it('sends no settings when only the name changes, so that a rename is always possible', async () => {
    channels = [
      channel({ settings: { allowedOrigins: [SHOP], greeting: 'Hello!', later: { kept: true } } }),
    ];
    await open();
    await openEdit();
    await type(field('name'), 'Front page');
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update')).toStrictEqual([
      { id: 'c1', expectedVersion: 3, name: 'Front page' },
    ]);
    expect(drawer()).toBeUndefined();
    expect(document.activeElement).toBe(button(`${words.list.actions.edit}: Front page`));
  });

  it.each([
    ['as it was opened', async () => {}],
    ['spaces around the name', async () => type(field('name'), ' Shop chat ')],
    ['spaces around the greeting', async () => typeGreeting(' Hello! ')],
    [
      'a site removed and added again',
      async () => {
        await press(button(fill(web.site.removeNamed, { site: WWW })));
        await addSite(WWW);
      },
    ],
  ])('sends nothing and closes as after a save when nothing changed: %s', async (_, change) => {
    await open();
    await openEdit();
    await change();
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update')).toEqual([]);
    expect(drawer()).toBeUndefined();
    expect(document.activeElement).toBe(button(`${words.list.actions.edit}: Shop chat`));
  });

  it.each([
    [
      'a site removed',
      async () => press(button(fill(web.site.removeNamed, { site: WWW }))),
      { allowedOrigins: [SHOP], greeting: 'Hello!', later: 1 },
    ],
    [
      'the first site removed and added again, so their order',
      async () => {
        await press(button(fill(web.site.removeNamed, { site: SHOP })));
        await addSite(SHOP);
      },
      { allowedOrigins: [WWW, SHOP], greeting: 'Hello!', later: 1 },
    ],
    [
      'a site typed and not added yet',
      async () => type(field('site'), 'https://new.example'),
      { allowedOrigins: [SHOP, WWW, 'https://new.example'], greeting: 'Hello!', later: 1 },
    ],
    [
      'another greeting',
      async () => typeGreeting('Hi!'),
      { allowedOrigins: [SHOP, WWW], greeting: 'Hi!', later: 1 },
    ],
  ])('sends the whole settings with every stored member: %s', async (_, change, settings) => {
    channels = [
      channel({ settings: { allowedOrigins: [SHOP, WWW], greeting: 'Hello!', later: 1 } }),
    ];
    await open();
    await openEdit();
    await change();
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update')).toStrictEqual([
      { id: 'c1', expectedVersion: 3, name: 'Shop chat', settings },
    ]);
  });

  it('takes an emptied greeting out and leaves the rest', async () => {
    await open();
    await openEdit();
    await typeGreeting('');
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update')).toMatchObject([{ id: 'c1' }]);
    expect(sent('inbox.channels.update')[0]?.settings).toStrictEqual({
      allowedOrigins: [SHOP, WWW],
    });
  });

  it('reads the channel again after a conflict and then names the new version', async () => {
    fake.answers['inbox.channels.update'] = () => {
      channels = [channel({ version: 7 })];
      throw refusal('CONFLICT');
    };
    await open();
    await openEdit();
    await type(field('name'), 'Front page');
    await pressAndSettle(button(web.save));
    expect(slot('conflict-note')).toBe(words.conflict.read);
    expect(field('name').value).toBe('Front page');
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update').map((i) => i.expectedVersion)).toEqual([3, 7]);
  });

  it('sends back the settings read again after a conflict, not those it opened with', async () => {
    fake.answers['inbox.channels.update'] = () => {
      channels = [channel({ version: 7, settings: { allowedOrigins: [WWW], later: 'new' } })];
      throw refusal('CONFLICT');
    };
    channels = [channel({ settings: { allowedOrigins: [SHOP], later: 'old' } })];
    await open();
    await openEdit();
    // The name alone changes at first; after the conflict the stored sites are others than here.
    await type(field('name'), 'Front page');
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update')[0]).not.toHaveProperty('settings');
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update')[1]?.settings).toStrictEqual({
      allowedOrigins: [SHOP],
      later: 'new',
    });
  });

  it('says that the channel is gone', async () => {
    fake.answers['inbox.channels.update'] = () => {
      throw refusal('NOT_FOUND');
    };
    await open();
    await openEdit();
    await type(field('name'), 'Front page');
    await pressAndSettle(button(web.save));
    expect(slot('failed-call')).toBe(words.errors.NOT_FOUND);
  });

  it('is read by a read-only workspace, with every change off and the line still there', async () => {
    await open({ stage: 'restricted' });
    await openEdit();
    for (const target of [
      actionOf('add-site'),
      actionOf('renew'),
      button(web.save),
      button(fill(web.site.removeNamed, { site: SHOP })),
    ]) {
      expect(target.getAttribute('aria-disabled')).toBe('true');
      expect(describedBy(target)).toBe(words.readOnly);
      await press(target);
    }
    await settle();
    expect(field('name').readOnly).toBe(true);
    expect(sites()).toEqual([SHOP, WWW]);
    expect(document.querySelector('[data-action="confirm-renew"]')).toBeNull();
    expect(callsOf('inbox.channels.update')).toHaveLength(0);
    expect(line()).toContain(KEY);
  });
});

describe('the row of a website chat', () => {
  it('says when it was tested too often', async () => {
    fake.answers['inbox.channels.test'] = () => {
      throw invalid({ path: 'id', code: 'rate_limited' });
    };
    await open();
    await pressAndSettle(button(`${words.list.actions.test}: Shop chat`));
    expect(document.querySelector('[data-slot="channel-said"]')?.textContent).toBe(
      words.list.refused.rate_limited,
    );
  });
});

describe('the line and its help', () => {
  it('follows the title and the colour, which are sent nowhere', async () => {
    await open();
    await openEdit();
    await type(field('title'), 'Ask "us" & <all>');
    await type(field('color'), '#abcdef');
    expect(line()).toContain('data-title="Ask &quot;us&quot; &amp; &lt;all&gt;"');
    expect(line()).toContain('data-color="#abcdef"');
    expect(field('title').maxLength).toBe(60);
    expect(drawer()?.textContent).toContain(web.snippet.notStored);
    // Enter there neither saves nor closes.
    expect(await enter(field('title'))).toBe(true);
    await typeGreeting('Hi!');
    await pressAndSettle(button(web.save));
    const [input] = sent('inbox.channels.update');
    expect(JSON.stringify(input)).not.toMatch(/abcdef|Ask/);
  });

  it("names the stored sites, the address for the site's policy and the file store", async () => {
    channels = [channel({ settings: { allowedOrigins: [SHOP] }, status: 'paused' })];
    await open();
    await openEdit();
    const help = slot('snippet-help');
    expect(help).toContain(SHOP);
    expect(help).toContain(fill(web.help.notTwin, { site: WWW }));
    expect(help).toContain(web.help.notActive);
    expect(help).toContain(web.help.policy);
    expect(help).toContain(web.help.files);
    expect(slot('policy-address')).toBe(ORIGIN);
    // A site added here counts once it is saved.
    await addSite('other.example');
    expect(slot('snippet-help')).not.toContain('other.example');
  });

  it("follows the list's current row, not the one the form opened with", async () => {
    await open();
    await openEdit();
    expect(slot('snippet-help')).not.toContain(web.help.notActive);
    channels = [channel({ status: 'paused', settings: { allowedOrigins: [SHOP] }, version: 4 })];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['inbox', 'channels'] });
    });
    await settle();
    expect(slot('snippet-help')).toContain(web.help.notActive);
    expect(slot('snippet-help')).toContain(fill(web.help.notTwin, { site: WWW }));
  });

  it('says why the address could not be read, and reads it on "Try again"', async () => {
    const answer = fake.answers['inbox.settings.get'] as () => unknown;
    fake.answers['inbox.settings.get'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await open();
    await openEdit();
    expect(has('[data-slot="snippet"]')).toBe(false);
    expect(slot('failed-call')).toContain(words.errors.SERVICE_UNAVAILABLE);
    fake.answers['inbox.settings.get'] = answer;
    const again = [...(drawer()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === words.tryAgain,
    );
    await pressAndSettle(again as HTMLButtonElement);
    expect(line()).toContain(`src="${ORIGIN}/widget/v1/chat.js"`);
    expect(has('[data-slot="failed-call"]')).toBe(false);
  });

  it('says "Copied" of the line that was copied only', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
    await open();
    await openEdit();
    await pressAndSettle(button(web.snippet.copy));
    expect(slot('copy-status')).toBe(en.email.copy.done);
    await type(field('title'), 'Another title');
    expect(slot('copy-status')).toBe('');
  });

  it('has nothing to add for a site allowed with and without www.', async () => {
    await open();
    await openEdit();
    expect(slot('snippet-help')).not.toContain(fill(web.help.notTwin, { site: '' }).trim());
    expect(slot('snippet-help')).not.toContain(web.help.notActive);
  });
});

describe('ending all running chats', () => {
  const ask = async () => pressAndSettle(actionOf('renew'));
  const confirm = () => {
    const found = document.querySelector<HTMLButtonElement>('[data-action="confirm-renew"]');
    if (!found) throw new Error('no question');
    return found;
  };

  it('asks first, and does nothing on "Cancel"', async () => {
    await open();
    await openEdit();
    await ask();
    const question = confirm().closest('[role="dialog"]');
    expect(question?.textContent).toContain(web.renew.askText);
    const cancel = [...(question?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === en.common.cancel,
    );
    await pressAndSettle(cancel as HTMLButtonElement);
    expect(document.querySelector('[data-action="confirm-renew"]')).toBeNull();
    expect(callsOf('inbox.widget.rotateKey')).toHaveLength(0);
    expect(document.activeElement).toBe(actionOf('renew'));
  });

  it('renews once and leaves the line, what was typed, and the way to save', async () => {
    await open();
    await openEdit();
    await type(field('name'), 'Front page');
    const before = line();
    const answer = held<unknown>();
    fake.answers['inbox.widget.rotateKey'] = () => answer.promise;
    await ask();
    await pressAndSettle(confirm(), 2);
    expect(actionOf('renew').textContent).toBe(web.renew.working);
    expect(button(web.save).getAttribute('aria-disabled')).toBe('true');
    channels = [channel({ version: 4 })];
    await act(async () => answer.release(channels[0]));
    await settle();
    expect(sent('inbox.widget.rotateKey')).toStrictEqual([{ id: 'c1', expectedVersion: 3 }]);
    expect(slot('renewed')).toBe(web.renew.done);
    expect(line()).toBe(before);
    expect(line()).toContain(KEY);
    expect(field('name').value).toBe('Front page');
    expect(document.activeElement).toBe(actionOf('renew'));
    await pressAndSettle(button(web.save));
    expect(sent('inbox.channels.update')).toMatchObject([
      { expectedVersion: 4, name: 'Front page' },
    ]);
  });

  it.each([
    [() => invalid({ path: 'secrets', code: 'secrets_unavailable' }), 'secrets_unavailable'],
    [() => refusal('NOT_FOUND'), 'NOT_FOUND'],
    [() => refusal('RATE_LIMITED'), 'RATE_LIMITED'],
  ])('says why it was refused', async (error, code) => {
    fake.answers['inbox.widget.rotateKey'] = () => {
      throw error();
    };
    await open();
    await openEdit();
    await ask();
    await pressAndSettle(confirm());
    expect(slot('failed-call')).toBe(words.errors[code]);
    expect(slot('renewed')).toBe('');
  });

  it('is off, and says why, until the current version could be read after a conflict', async () => {
    const list = fake.answers['inbox.channels.list'] as () => unknown;
    await open();
    await openEdit();
    fake.answers['inbox.widget.rotateKey'] = () => {
      throw refusal('CONFLICT');
    };
    fake.answers['inbox.channels.list'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await ask();
    await pressAndSettle(confirm());
    expect(slot('conflict-note')).toContain(words.conflict.failed);
    expect(actionOf('renew').getAttribute('aria-disabled')).toBe('true');
    expect(describedBy(actionOf('renew'))).toBe(words.conflict.failed);
    await ask();
    expect(document.querySelector('[data-action="confirm-renew"]')).toBeNull();

    channels = [channel({ version: 9 })];
    fake.answers['inbox.channels.list'] = list;
    const again = [...(drawer()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === words.tryAgain,
    );
    await pressAndSettle(again as HTMLButtonElement);
    expect(actionOf('renew').getAttribute('aria-disabled')).toBeNull();
    await ask();
    await pressAndSettle(confirm());
    expect(sent('inbox.widget.rotateKey').map((i) => i.expectedVersion)).toEqual([3, 9]);
  });

  it('takes "renewed" away once something else is sent', async () => {
    await open();
    await openEdit();
    await ask();
    await pressAndSettle(confirm());
    expect(slot('renewed')).toBe(web.renew.done);
    fake.answers['inbox.channels.update'] = () => {
      throw invalid({ path: 'name', code: 'invalid_name' });
    };
    await type(field('name'), '');
    await pressAndSettle(button(web.save));
    expect(slot('renewed')).toBe('');
  });

  it('names the version read again after a conflict', async () => {
    fake.answers['inbox.widget.rotateKey'] = () => {
      channels = [channel({ version: 9 })];
      throw refusal('CONFLICT');
    };
    await open();
    await openEdit();
    await ask();
    await pressAndSettle(confirm());
    expect(slot('conflict-note')).toBe(words.conflict.read);
    await ask();
    await pressAndSettle(confirm());
    expect(sent('inbox.widget.rotateKey').map((i) => i.expectedVersion)).toEqual([3, 9]);
  });
});
