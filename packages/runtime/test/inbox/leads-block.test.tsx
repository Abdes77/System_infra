// The block `inboxLeads` in the page (TUI17S06), over the real data layer and the stand-in: what a
// row shows, hidden and missing fields, the filters and what they send, "Load more", every state,
// and `open`.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The layer is a chunk of its own: loaded here, so that no test waits for the transform.
import '../../src/data/inbox/access.ts';
import { tick } from '../data/helpers.tsx';
import {
  fieldIdOf,
  i18n,
  type MountBlockOptions,
  type MountedBlock,
  mountBlock,
} from '../mount-block.tsx';
import { ALL_FEATURES, COLLEAGUE, createStandIn, MEMBER, type StandIn } from './stand-in.ts';

const START = Date.parse('2026-12-20T12:00:00.000Z');
const LIST = 'inbox.leads.list';

let block: MountedBlock | undefined;
let standIn: StandIn;

const width = (px: number) =>
  (
    window as unknown as { happyDOM: { setViewport(v: { width: number }): void } }
  ).happyDOM.setViewport({ width: px });

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  width(1200);
  standIn = createStandIn();
});
afterEach(async () => {
  await block?.unmount();
  block = undefined;
  vi.useRealTimers();
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

const mount = async (over: Partial<MountBlockOptions> = {}): Promise<HTMLElement> => {
  await block?.unmount();
  block = await mountBlock({
    type: 'inboxLeads',
    settings: {},
    api: standIn.api,
    features: ALL_FEATURES,
    ...over,
  });
  await tick(10);
  return block.host;
};

const t = (key: string, options?: Record<string, unknown>) =>
  String(i18n.t(`inbox:${key}`, options ?? {}));
const host = () => (block as MountedBlock).host;
const section = () => host().querySelector('[data-slot="inbox-leads-block"]') as HTMLElement;
const state = () => section().getAttribute('data-state');
const rows = () => [...host().querySelectorAll<HTMLElement>('tbody tr, ul > li')];
const names = () => rows().map((row) => row.querySelector('button')?.textContent);
const buttons = () => [...host().querySelectorAll('button')];
const button = (text: string) => buttons().find((b) => b.textContent === text);
const press = async (element: Element | undefined | null) => {
  if (!element) throw new Error('there is nothing to press');
  await act(async () => (element as HTMLElement).click());
  await tick(10);
};
const chip = (text: string) => press(button(text));
const sent = () => {
  const last = standIn.calls.findLast((c) => c.procedure === LIST);
  return (last?.input as { filter?: unknown } | undefined)?.filter;
};
const type = async (input: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await tick(10);
};

/** A lead with one message from the customer, `minutes` ago. */
function lead(
  name: string,
  minutes: number,
  over: { assignee?: string; body?: string; kind?: 'email' | 'whatsapp' } = {},
): { leadId: string; conversationId: string } {
  const leadId = standIn.addLead(name, over.assignee ? { assignee: over.assignee } : {});
  const conversationId = standIn.addConversation(leadId, over.kind ?? 'email');
  standIn.addMessage(conversationId, {
    body: over.body ?? `Hello from ${name}`,
    at: START - minutes * 60_000,
  });
  return { leadId, conversationId };
}

describe('a row', () => {
  it('shows the name, the preview, the time, the channels, the unread count and the assignee', async () => {
    lead('Older', 120, { assignee: COLLEAGUE });
    const newer = lead('Newer', 5, { body: 'Line one\nLine two', kind: 'whatsapp' });
    standIn.addMessage(newer.conversationId, { body: 'Latest', at: START - 60_000 });
    const older = lead('', 300);
    const quiet = standIn.lead(older.leadId);
    if (quiet) quiet.unread = 0;
    await mount({ settings: { label: { en: 'Incoming' } } });

    expect(state()).toBe('list');
    expect(host().querySelector('h2')?.textContent).toBe('Incoming');
    expect(names()).toEqual(['Newer', 'Older', t('list.unknownLead')]);
    const [first, second, third] = rows() as [HTMLElement, HTMLElement, HTMLElement];
    expect(first.textContent).toContain('Latest');
    expect(first.textContent).toContain(t('channel.whatsapp'));
    expect(first.textContent).toContain(t('list.unread', { count: 2 }));
    expect(first.textContent).toContain(t('list.unreadHint'));
    expect(first.querySelector('[data-slot="badge"]')?.getAttribute('title')).toBe(
      t('list.unreadHint'),
    );
    expect(first.querySelector('button')?.className).toContain('font-bold');
    const time = first.querySelector('time');
    expect(time?.getAttribute('datetime')).toContain('2026-12-20T11:59:00');
    expect(time?.getAttribute('title')).toContain('2026');
    expect(time?.querySelector('.sr-only')?.textContent).toBe(time?.getAttribute('title'));
    expect(second.textContent).toContain('Bea');
    expect(third.querySelector('[data-slot="badge"]')).toBeNull();
    expect(third.querySelector('button')?.className).not.toContain('font-bold');
    // One stop per row for the keyboard.
    for (const row of rows()) {
      expect(row.querySelectorAll('button, a, input, [tabindex]')).toHaveLength(1);
    }
  });

  it('keeps a channel kind it does not know, under its key', async () => {
    const { leadId } = lead('Ada', 5);
    standIn.colleagueChanges(leadId, { [fieldIdOf('lead', 'channels')]: ['pigeon'] });
    await mount();
    expect(rows()[0]?.querySelector('[title="pigeon"] svg')).not.toBeNull();
    expect(rows()[0]?.textContent).toContain('pigeon');
  });

  it('does not call somebody whose name is not known a former member', async () => {
    lead('Ada', 5, { assignee: '0190a2c4-0000-7000-8000-0000000000f9' });
    await mount();
    expect(rows()[0]?.textContent).toContain(t('conversation.author.member'));
    expect(rows()[0]?.textContent).not.toContain(i18n.t('records:user.unknown'));
    expect(rows()[0]?.querySelector('[data-slot="avatar"]')).toBeNull();
  });

  it('leaves out what the member may not see, with its filter', async () => {
    lead('Ada', 5, { assignee: COLLEAGUE });
    await mount({ access: { lead: { hide: ['assignee', 'channels', 'last_message_preview'] } } });
    const heads = [...host().querySelectorAll('th')].map((th) => th.textContent);
    expect(heads).toEqual([t('list.name'), t('list.time')]);
    expect(rows()[0]?.textContent).not.toContain('Bea');
    expect(rows()[0]?.textContent).not.toContain('Hello from Ada');
    expect(rows()[0]?.textContent).not.toContain(t('channel.email'));
    for (const key of ['all', 'me', 'nobody', 'person', 'allChannels']) {
      expect(button(t(`list.filter.${key}`)), key).toBeUndefined();
    }
    expect(button(t('list.filter.unreadOnly'))).toBeDefined();
  });

  it('is not drawn without the field of the time', async () => {
    lead('Ada', 5);
    await mount({ access: { lead: { hide: ['last_message_at'] } } });
    expect(state()).toBe('missingFields');
    expect(section().textContent).toBe(t('missingFields'));
    expect(standIn.count(LIST)).toBe(0);
  });
});

describe('the filters', () => {
  beforeEach(() => {
    lead('Mine', 1, { assignee: MEMBER });
    lead('Bea’s', 2, { assignee: COLLEAGUE, kind: 'whatsapp' });
    lead('Nobody’s', 3);
  });

  it('send what is pressed, one with another', async () => {
    await mount();
    expect(sent()).toEqual({});
    await chip(t('channel.whatsapp'));
    expect(sent()).toEqual({ channel: 'whatsapp' });
    expect(names()).toEqual(['Bea’s']);
    expect(button(t('channel.whatsapp'))?.getAttribute('aria-pressed')).toBe('true');
    await chip(t('list.filter.allChannels'));
    expect(sent()).toEqual({});
    await chip(t('list.filter.me'));
    expect(sent()).toEqual({ assignee: MEMBER });
    expect(names()).toEqual(['Mine']);
    await chip(t('list.filter.nobody'));
    expect(sent()).toEqual({ assignee: null });
    expect(names()).toEqual(['Nobody’s']);
    await chip(t('list.filter.unreadOnly'));
    expect(sent()).toEqual({ assignee: null, unreadOnly: true });
    await chip(t('list.filter.all'));
    expect(sent()).toEqual({ unreadOnly: true });
    await chip(t('list.filter.unreadOnly'));
    expect(sent()).toEqual({});
  });

  it('find a person by name, and Escape leaves the search', async () => {
    await mount();
    await chip(t('list.filter.person'));
    const input = () => host().querySelector<HTMLInputElement>('input[type="search"]');
    expect(document.activeElement).toBe(input());
    await type(input() as HTMLInputElement, 'zz');
    expect(host().textContent).toContain(i18n.t('records:user.noMatches'));
    await type(input() as HTMLInputElement, 'be');
    await press(buttons().find((b) => b.textContent === 'Bea' && !b.closest('tr')));
    expect(sent()).toEqual({ assignee: COLLEAGUE });
    expect(input()).toBeNull();
    const person = button('Bea');
    expect(person?.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(person);
    await press(person);
    await act(async () => {
      input()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(input()).toBeNull();
    expect(document.activeElement).toBe(button('Bea'));
  });

  it('say that a found person has no name, and never show the id', async () => {
    const people = { list: async () => ({ people: [{ id: 'u-nameless', name: '' }] }) };
    await mount({ api: { ...standIn.api, people } as typeof standIn.api });
    await chip(t('list.filter.person'));
    await type(host().querySelector('input[type="search"]') as HTMLInputElement, 'no');
    expect(button(i18n.t('records:user.unnamed'))).toBeDefined();
    expect(host().textContent).not.toContain('u-nameless');
  });

  it('are kept after the block is left, and one on a hidden field is dropped', async () => {
    await mount();
    await chip(t('list.filter.me'));
    await chip(t('channel.email'));
    const { client } = block as MountedBlock;
    await mount({ client });
    expect(names()).toEqual(['Mine']);
    expect(button(t('list.filter.me'))?.getAttribute('aria-pressed')).toBe('true');

    await mount({ client, access: { lead: { hide: ['assignee'] } } });
    expect(names()).toEqual(['Mine', 'Nobody’s']);
    expect(sent()).toEqual({ channel: 'email' });
    await mount({ client });
    expect(button(t('list.filter.all'))?.getAttribute('aria-pressed')).toBe('true');
  });

  it('that no lead meets are cleared by one press', async () => {
    await mount();
    await chip(t('channel.widget'));
    expect(state()).toBe('empty');
    expect(host().textContent).toContain(t('list.emptyFilter'));
    await chip(t('list.clearFilters'));
    expect(sent()).toEqual({});
    expect(names()).toHaveLength(3);
  });
});

describe('a filter without a lead in the pages read', () => {
  it('does not say that there is none while more can be read', async () => {
    standIn = createStandIn({ unreadScan: 1 });
    lead('Mine', 9, { assignee: MEMBER });
    for (let i = 0; i < 4; i += 1) lead(`Bea’s ${i}`, i, { assignee: COLLEAGUE });
    await mount();
    await chip(t('list.filter.me'));
    await chip(t('list.filter.unreadOnly'));
    expect(state()).toBe('empty');
    expect(host().textContent).toContain(t('list.emptySoFar'));
    expect(host().textContent).not.toContain(t('list.emptyFilter'));
    await chip(t('list.loadMore'));
    expect(names()).toEqual(['Mine']);
  });
});

describe('two of the block on one page', () => {
  it('show the same leads and the same filter', async () => {
    lead('Mine', 1, { assignee: MEMBER });
    lead('Bea’s', 2, { assignee: COLLEAGUE });
    await mount();
    const other = await mountBlock({
      type: 'inboxLeads',
      settings: {},
      api: standIn.api,
      features: ALL_FEATURES,
      client: (block as MountedBlock).client,
    });
    await tick(10);
    await chip(t('list.filter.me'));
    expect(names()).toEqual(['Mine']);
    expect(other.host.querySelectorAll('tbody tr')).toHaveLength(1);
    const pressed = [...other.host.querySelectorAll('[aria-pressed="true"]')];
    expect(pressed.map((b) => b.textContent)).toContain(t('list.filter.me'));
    expect(other.events).toEqual([]);
    await other.unmount();
  });
});

describe('load more', () => {
  it('adds the next page, and "Try again" repeats a failed one', async () => {
    for (let i = 0; i < 30; i += 1) lead(`Lead ${i}`, i);
    await mount();
    expect(rows()).toHaveLength(25);
    standIn.refuseNext(LIST, 'INTERNAL_SERVER_ERROR');
    await chip(t('list.loadMore'));
    await tick(10_000);
    // The rows stay, with the error under them.
    expect(rows()).toHaveLength(25);
    expect(host().querySelector('[role="alert"]')).not.toBeNull();
    await chip(t('tryAgain'));
    expect(rows()).toHaveLength(30);
    expect(button(t('list.loadMore'))).toBeUndefined();
    expect(host().querySelector('[role="alert"]')).toBeNull();
  });

  it('"Try again" also repeats a page the list reads by itself on coming back', async () => {
    for (let i = 0; i < 30; i += 1) lead(`Lead ${i}`, i);
    await mount();
    await chip(t('list.loadMore'));
    const { client } = block as MountedBlock;
    await block?.unmount();
    // The rows left memory meanwhile; how far the member had read did not.
    client.removeQueries({ queryKey: ['inbox'] });
    const answer = standIn.holdNext(LIST);
    standIn.refuseNext(LIST, 'INTERNAL_SERVER_ERROR');
    await mount({ client });
    await act(async () => answer());
    await tick(10_000);
    expect(rows()).toHaveLength(25);
    expect(host().querySelector('[role="alert"]')).not.toBeNull();
    await chip(t('tryAgain'));
    expect(rows()).toHaveLength(30);
    expect(host().querySelector('[role="alert"]')).toBeNull();
  });
});

describe('the keyboard after a press whose button goes', () => {
  /** As a person presses it: the button has the focus. */
  const pressFocused = async (text: string) => {
    button(text)?.focus();
    expect(document.activeElement).toBe(button(text));
    await chip(text);
  };

  it('is at the first new row after the last "Load more"', async () => {
    for (let i = 0; i < 30; i += 1) lead(`Lead ${i}`, i);
    await mount();
    await pressFocused(t('list.loadMore'));
    expect(button(t('list.loadMore'))).toBeUndefined();
    expect(document.activeElement?.textContent).toBe('Lead 25');
  });

  it('is at the first new row also after "Try again"', async () => {
    for (let i = 0; i < 60; i += 1) lead(`Lead ${i}`, i);
    await mount();
    standIn.refuseNext(LIST, 'INTERNAL_SERVER_ERROR');
    await chip(t('list.loadMore'));
    await tick(10_000);
    await pressFocused(t('tryAgain'));
    expect(rows()).toHaveLength(50);
    expect(document.activeElement?.textContent).toBe('Lead 25');
  });

  it('stays in the list after "Clear filters"', async () => {
    lead('Ada', 1);
    await mount();
    await chip(t('channel.widget'));
    await pressFocused(t('list.clearFilters'));
    expect(names()).toEqual(['Ada']);
    expect(section().contains(document.activeElement)).toBe(true);
  });
});

describe('the states', () => {
  it('shows skeleton rows until the first answer, then the filters too', async () => {
    lead('Ada', 1);
    const answer = standIn.holdNext(LIST);
    await mount();
    expect(state()).toBe('loading');
    expect(section().getAttribute('role')).toBe('status');
    expect(section().textContent).toBe(t('loading'));
    expect(host().querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
    await act(async () => answer());
    await tick(10);
    expect(state()).toBe('list');
  });

  it('says that no lead wrote yet', async () => {
    await mount();
    expect(state()).toBe('empty');
    expect(host().textContent).toContain(t('list.empty'));
    expect(button(t('list.clearFilters'))).toBeUndefined();
  });

  it.each(['inbox_not_bound', 'inbox_binding_stale'])('says that %s: not set up', async (code) => {
    for (const [grants, text] of [
      [{}, t('notSetUp.member')],
      [{ customize: true }, t('notSetUp.admin')],
    ] as const) {
      standIn = createStandIn({ grants });
      standIn.invalidNext(LIST, 'leadId', code);
      await mount();
      await tick(10_000);
      expect(state()).toBe('notSetUp');
      expect(section().textContent).toBe(text);
    }
  });

  it('says that the member may not see the inbox', async () => {
    standIn.refuseNext(LIST, 'FORBIDDEN');
    await mount();
    await tick(10_000);
    expect(state()).toBe('noRight');
    expect(section().textContent).toBe(t('noRight'));
  });

  it('leaves no name and no preview when the right is taken away', async () => {
    lead('Ada', 1);
    await mount();
    expect(names()).toEqual(['Ada']);
    standIn.refuseNext(LIST, 'FORBIDDEN');
    await tick(31_000);
    expect(state()).toBe('noRight');
    expect(section().textContent).toBe(t('noRight'));
  });

  it('says under the rows that the inbox is not set up any more', async () => {
    lead('Ada', 1);
    await mount();
    standIn.invalidNext(LIST, 'leadId', 'inbox_not_bound');
    await tick(31_000);
    expect(names()).toEqual(['Ada']);
    expect(host().textContent).toContain(t('notSetUp.member'));
    expect(host().textContent).not.toContain(t('loadFailed'));
  });

  it('does not say that nobody wrote when the last read failed', async () => {
    await mount();
    expect(state()).toBe('empty');
    standIn.refuseNext(LIST, 'INTERNAL_SERVER_ERROR');
    await tick(31_000);
    expect(state()).toBe('error');
    expect(host().textContent).not.toContain(t('list.empty'));
    lead('Ada', 1);
    await chip(t('tryAgain'));
    expect(names()).toEqual(['Ada']);
  });

  it('offers "Try again" after an error, and keeps the rows of a later one', async () => {
    const { conversationId } = lead('Ada', 1);
    // Every try of the query fails.
    for (let i = 0; i < 4; i += 1) standIn.refuseNext(LIST, 'INTERNAL_SERVER_ERROR');
    await mount();
    await tick(60_000);
    expect(state()).toBe('error');
    expect(section().textContent).toContain(t('loadFailed'));
    await chip(t('tryAgain'));
    await tick(60_000);
    expect(state()).toBe('list');

    for (let i = 0; i < 4; i += 1) standIn.refuseNext(LIST, 'INTERNAL_SERVER_ERROR');
    standIn.customerWrites(conversationId);
    await tick(40_000);
    expect(names()).toEqual(['Ada']);
    expect(host().querySelector('[role="alert"]')?.textContent).toContain(t('loadFailed'));
  });
});

describe('open', () => {
  it('fires once per press of the name, of the row and of Enter', async () => {
    const { leadId } = lead('Ada', 1);
    for (const px of [1200, 390]) {
      width(px);
      await mount();
      const name = rows()[0]?.querySelector('button') as HTMLButtonElement;
      expect(name.type).toBe('button');
      await press(name);
      expect(block?.events).toEqual([{ event: 'open', payload: { id: leadId } }]);
      await press(rows()[0]?.querySelector('p'));
      expect(block?.events).toHaveLength(2);
      // Enter on a button is a click the browser makes; nothing else listens for the key.
      await act(async () => {
        name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(block?.events).toHaveLength(2);
      await press(name);
      expect(block?.events).toHaveLength(3);
    }
  });
});

describe('on a phone, in the test language that reads from the right', () => {
  it('draws cards whose free text stays inside, with logical directions only', async () => {
    width(390);
    lead('A'.repeat(120), 1, { body: 'B'.repeat(300), assignee: COLLEAGUE });
    await act(async () => {
      await i18n.changeLanguage('ar-XB');
    });
    await mount();
    expect(host().querySelector('table')).toBeNull();
    const card = rows()[0] as HTMLElement;
    expect(card.tagName).toBe('LI');
    expect(card.querySelector('button')?.className).toContain('break-words');
    expect(card.querySelector('p')?.className).toContain('truncate');
    expect(
      [...card.querySelectorAll('span')].find((s) => s.textContent === 'Bea')?.className,
    ).toContain('truncate');
    // A physical side: a margin or padding of one (`[lr]`), or the side's name in a class.
    const physical = /(^|[\s:])-?[mp][lr]-|(^|[\s:-])(lef|righ)t($|[\s-])/;
    for (const element of [section(), ...section().querySelectorAll('*')]) {
      expect(element.getAttribute('class') ?? '').not.toMatch(physical);
    }
    expect(button(t('list.filter.me'))?.className).toContain('max-md:h-11');
  });
});

describe('sizes the parts of `@erp/ui` do not give by themselves', () => {
  it('keeps long and many things inside their place', async () => {
    const { leadId } = lead('A'.repeat(120), 1, { body: 'B'.repeat(300), assignee: COLLEAGUE });
    const kinds = Array.from({ length: 12 }, (_, i) => `kind${i}`);
    standIn.colleagueChanges(leadId, { [fieldIdOf('lead', 'channels')]: kinds });
    await mount();
    const row = rows()[0] as HTMLElement;
    // The cell of `Table` does not wrap: the name would lie over the next columns.
    expect(row.querySelector('button')?.className).toContain('whitespace-normal');
    // In a narrow column of a page the name keeps a width; the table scrolls in its card.
    expect(row.querySelector('td')?.className).toContain('min-w-48');
    expect(row.querySelector('[title="kind0"]')?.parentElement?.className).toContain('flex-wrap');
    // The part's own size for a small avatar is as specific, so a plain `text-[10px]` loses.
    expect(row.querySelector('[data-slot="avatar-fallback"]')?.className).toContain(
      'group-data-[size=sm]/avatar:text-[10px]',
    );
    // Free text is cut and read in its own direction.
    expect(row.querySelector('button')?.getAttribute('dir')).toBe('auto');
    expect(row.querySelector('p')?.getAttribute('dir')).toBe('auto');
    // Without it the hidden legends would make a phone's page scroll sideways.
    const chips = host().querySelector('fieldset');
    expect(chips?.className).toContain('overflow-x-auto');
    expect(chips?.className).toMatch(/(^| )relative( |$)/);
  });
});
