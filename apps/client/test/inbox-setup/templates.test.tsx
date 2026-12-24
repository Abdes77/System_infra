// The templates of a WhatsApp channel (TUI18S06): each in words, Meta's components only as text,
// and "Sync now" with its bounded readings, on the fake clock and with the visitor's clock wrong.
// The API is faked at the client's link; everything above it is real.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import { templateText } from '../../src/views/settings/inbox-setup/templates/template-text';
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
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

const words = en.channels;
const templates = words.templates;
const FEATURES = ['core', 'inbox.core', 'inbox.whatsapp', 'connectors.core'];
const OLD = '2026-12-20T10:00:00.000Z';
const NEWER = '2026-12-20T10:00:01.000Z';

const channel = {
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
  createdAt: OLD,
  updatedAt: OLD,
};
const template = (over: Record<string, unknown> = {}) => ({
  name: 'order_ready',
  language: 'en',
  status: 'approved',
  category: 'UTILITY',
  components: [{ type: 'BODY', text: 'Order {{1}} is ready' }] as unknown[],
  externalId: '900',
  rejectionReason: null,
  syncedAt: OLD,
  ...over,
});

let items: ReturnType<typeof template>[];
let visibility: DocumentVisibilityState;

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, SETUP_PAGES[0]);
  await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
  await press(opener());
  await settle();
}
const opener = () => button(`${words.list.actions.templates}: Shop line`);
const drawer = () => document.querySelector<HTMLElement>('[role="dialog"]');
const slot = (name: string) => drawer()?.querySelector(`[data-slot="${name}"]`)?.textContent ?? '';
const rowOf = (name: string) => {
  const found = drawer()?.querySelector<HTMLElement>(`[data-template="${name}/en"]`);
  if (!found) throw new Error(`no template ${name}`);
  return found;
};
const lists = () => callsOf('inbox.whatsapp.templates.list').length;
const syncs = () => callsOf('inbox.whatsapp.templates.sync');
const wait = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
/** Presses "Sync now" on the fake clock and lets the answer arrive. */
async function sync(times = 1) {
  await press(button(templates.sync), times);
  await wait(20);
}
const show = async (state: DocumentVisibilityState) => {
  visibility = state;
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await wait(20);
};

beforeEach(() => {
  queryClient.clear();
  items = [template()];
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  fake.answers['me.get'] = () => meOf();
  fake.answers['inbox.settings.get'] = () => ({ bound: true, bindings: {}, issues: [] });
  fake.answers['inbox.channels.list'] = () => ({ items: [channel] });
  fake.answers['inbox.whatsapp.templates.list'] = () => ({ items });
  fake.answers['inbox.whatsapp.templates.sync'] = () => ({ queued: true });
});
afterEach(async () => {
  vi.useRealTimers();
  await unmount();
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('the list', () => {
  it('says each status and category in words, and the reason of a rejected one', async () => {
    const statuses = Object.keys(templates.status) as (keyof typeof templates.status)[];
    const categories = ['MARKETING', 'UTILITY', 'AUTHENTICATION', 'SOMETHING_ELSE', null];
    items = statuses.map((status, at) =>
      template({
        name: status,
        status,
        category: categories[at % categories.length],
        rejectionReason: 'ABUSIVE_CONTENT',
      }),
    );
    await open();
    expect(statuses).toEqual(['draft', 'pending', 'approved', 'rejected', 'paused', 'disabled']);
    for (const status of statuses) {
      expect(rowOf(status).querySelector('[data-slot="template-status"]')?.textContent).toBe(
        templates.status[status],
      );
    }
    expect(rowOf('draft').textContent).toContain(templates.category.MARKETING);
    expect(rowOf('pending').textContent).toContain(templates.category.UTILITY);
    expect(rowOf('approved').textContent).toContain(templates.category.AUTHENTICATION);
    expect(rowOf('rejected').textContent).toContain('SOMETHING_ELSE');
    expect(rowOf('rejected').textContent).toContain(
      templates.reason.replace('{{reason}}', 'ABUSIVE_CONTENT'),
    );
    expect(drawer()?.querySelectorAll('[data-slot="template-reason"]')).toHaveLength(1);
  });

  it('shows the text with its places, the parts of an unknown shape as nothing', async () => {
    items = [
      template({
        components: [
          { type: 'HEADER', format: 'TEXT', text: 'Hello {{1}}' },
          { type: 'BODY', text: 'Order {{2}} is ready' },
          { type: 'FOOTER', text: 'The Shop' },
          { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Track', url: 'https://x.test' }] },
        ],
      }),
      template({ name: 'odd', components: [null, 7, { type: 4 }, { type: 'BODY', text: {} }] }),
    ];
    await open();
    const text = rowOf('order_ready').querySelector('[data-slot="template-text"]')?.textContent;
    expect(text).toContain('Hello {{1}}');
    expect(text).toContain('Order {{2}} is ready');
    expect(text).toContain('The Shop');
    expect(text).toContain(templates.buttons.replace('{{labels}}', 'Track'));
    expect(drawer()?.querySelector('a')).toBeNull();
    expect(document.body.innerHTML).not.toContain('x.test');
    expect(rowOf('odd').querySelector('[data-slot="template-text"]')).toBeNull();
    expect(rowOf('odd').textContent).toContain('odd');
    for (const odd of [undefined, null, 'BODY', { type: 'BODY' }, [{ type: 'BUTTONS' }]]) {
      expect(templateText(odd)).toEqual({ buttons: [] });
    }
  });

  it('shows hostile text as text', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    items = [template({ components: [{ type: 'BODY', text: hostile }] })];
    await open();
    expect(rowOf('order_ready').textContent).toContain(hostile);
    expect(drawer()?.querySelector('img')).toBeNull();
  });

  it('folds a long text and opens it by a button', async () => {
    items = [template({ components: [{ type: 'BODY', text: 'long '.repeat(60) }] })];
    await open();
    const more = button(templates.moreNamed.replace('{{name}}', 'order_ready'));
    expect(more.getAttribute('aria-expanded')).toBe('false');
    const text = rowOf('order_ready').querySelector('[data-slot="template-text"]');
    expect(text?.className).toContain('line-clamp-3');
    await press(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(text?.className).not.toContain('line-clamp-3');
  });

  it('says that there are none, and gives the focus back to its opener', async () => {
    items = [];
    await open();
    expect(slot('no-templates')).toBe(templates.empty);
    await press(button(en.common.close));
    await settle();
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it.each(['NOT_FOUND', 'INTERNAL_SERVER_ERROR'])(
    'says %s and reads again on "Try again"',
    async (code) => {
      fake.answers['inbox.whatsapp.templates.list'] = () => {
        throw refusal(code);
      };
      await open();
      const known = words.errors as Record<string, string>;
      expect(slot('failed-call')).toContain(known[code] ?? code);
      fake.answers['inbox.whatsapp.templates.list'] = () => ({ items });
      await press(button(words.tryAgain));
      await settle();
      expect(rowOf('order_ready')).toBeTruthy();
    },
  );
});

describe('"Sync now"', () => {
  /** Opened on real timers; from the press on the clock is the test's. */
  async function start(skew = 0, me: Record<string, unknown> = {}) {
    await open(me);
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(OLD) + skew);
  }

  describe.each([
    ['right', 0],
    ['an hour ahead', 3_600_000],
    ['an hour behind', -3_600_000],
  ])("with the visitor's clock %s", (_name, skew) => {
    it('reads after 5, 15 and 30 seconds and then says that nothing changed', async () => {
      await start(skew);
      await sync();
      expect(slot('sync-said')).toBe(templates.said.asked);
      expect(lists()).toBe(1);
      await wait(4_900);
      expect(lists()).toBe(1);
      await wait(200);
      expect(lists()).toBe(2);
      await wait(10_000);
      expect(lists()).toBe(3);
      await wait(15_000);
      expect(lists()).toBe(4);
      expect(slot('sync-said')).toBe(templates.said.unchanged);
      await wait(120_000);
      expect(lists()).toBe(4);
      expect(button(templates.sync).getAttribute('aria-disabled')).toBeNull();
    });

    it('stops at a newer template', async () => {
      await start(skew);
      await sync();
      items = [template({ syncedAt: NEWER, status: 'paused' })];
      await wait(5_100);
      expect(slot('sync-said')).toBe(templates.said.updated);
      expect(rowOf('order_ready').textContent).toContain(templates.status.paused);
      await wait(120_000);
      expect(lists()).toBe(2);
    });
  });

  it('counts the first templates of an empty list as new', async () => {
    items = [];
    await start();
    await sync();
    items = [template()];
    await wait(5_100);
    expect(slot('sync-said')).toBe(templates.said.updated);
  });

  it('reads nothing in a hidden page, and goes on when it is shown', async () => {
    await start();
    await sync();
    await show('hidden');
    await wait(120_000);
    expect(lists()).toBe(1);
    await show('visible');
    expect(lists()).toBe(2);
    await wait(30_000);
    expect(lists()).toBe(4);
  });

  it('reads nothing after the drawer is closed', async () => {
    await start();
    await sync();
    await press(button(en.common.close));
    await wait(120_000);
    expect(drawer()).toBeNull();
    expect(lists()).toBe(1);
  });

  it('does not say "nothing changed" when the last reading failed', async () => {
    await start();
    await sync();
    fake.answers['inbox.whatsapp.templates.list'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await wait(31_000);
    expect(slot('sync-said')).toBe('');
    expect(slot('failed-call')).toContain(words.errors.SERVICE_UNAVAILABLE);
  });

  it('asks once on a double press', async () => {
    await start();
    const asked = button(templates.sync);
    await sync(2);
    // Still waiting for the templates: the button says so and takes no further press.
    expect(asked.textContent).toBe(templates.syncing);
    await press(asked);
    await wait(20);
    expect(syncs()).toHaveLength(1);
    expect(syncs()[0]?.input).toEqual({ channelId: 'c1' });
  });

  it('says rate_limited in words and reads nothing', async () => {
    fake.answers['inbox.whatsapp.templates.sync'] = () => {
      throw invalid({ path: 'channelId', code: 'rate_limited' });
    };
    await start();
    await sync();
    expect(slot('failed-call')).toBe(words.errorsAt.channelId.rate_limited);
    expect(slot('sync-said')).toBe('');
    await wait(60_000);
    expect(lists()).toBe(1);
  });

  it('is off, with the reason, in a read-only workspace', async () => {
    await start(0, { stage: 'restricted' });
    expect(button(templates.sync).getAttribute('aria-disabled')).toBe('true');
    expect(slot('read-only-note')).toBe(words.readOnly);
    await sync();
    expect(syncs()).toEqual([]);
  });
});
