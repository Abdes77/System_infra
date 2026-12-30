// The pages Inbox, Conversation, Meetings and Meeting of `templates/crm` (TUI17, QU17.16, QU17.21,
// QU17.25), as a member gets them: the template's own objects through `resolveConfig`, drawn by the
// app's runtime over the stand-ins. The address, the drawer and the page variables are the real ones.
import { readdirSync, readFileSync } from 'node:fs';
import {
  type BlockDefinition,
  createRegistry,
  registerStandardBlocks,
  usePageScope,
} from '@erp/blocks';
import {
  type BlockNode,
  type ConfigDoc,
  type ConfigObject,
  type ResolvedConfig,
  resolveConfig,
} from '@erp/config';
import { type Expr, evaluate } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
// The layers are chunks of their own: loaded here, so that no test waits for the transform.
import '../../src/data/inbox/access.ts';
import '../../src/data/meetings/access.ts';
import type { RuntimeApi } from '../../src/index.ts';
import * as schedule from '../meetings/stand-in.ts';
import { click, h1, type MountedApp, mountApp, settle } from '../render/helpers.tsx';
import * as inbox from './stand-in.ts';

const P = '0190f200-0000-7000-8000-';
const INBOX = `${P}000000003040`;
const CONVERSATION = `${P}000000003041`;
const MEETINGS = `${P}000000003042`;
const MEETING = `${P}000000003043`;
const ROLES = {
  admin: `${P}000000002001`,
  sales: `${P}000000002002`,
  viewer: `${P}000000002003`,
} as const;
type Role = keyof typeof ROLES;
const ROLE_NAMES = Object.keys(ROLES) as Role[];
const BOTH = ['core', 'inbox.core', 'schedule.core'];
const CANCEL = 'Cancel meeting';

const FOLDER = 'templates/crm/objects';
const crm: ConfigDoc = {
  schemaVersion: 1,
  objects: readdirSync(FOLDER)
    .sort()
    .flatMap(
      (file) =>
        (JSON.parse(readFileSync(`${FOLDER}/${file}`, 'utf8')) as { objects: ConfigObject[] })
          .objects,
    ),
};

/** What a member with the role gets of the template. */
function configOf(role: Role, features: readonly string[], doc = crm): ResolvedConfig {
  return resolveConfig(
    {
      layers: [{ templateId: `${P}00000000a001`, version: 1, doc }],
      doc: { schemaVersion: 1, objects: [] },
      features,
    },
    [ROLES[role]],
    { id: inbox.MEMBER },
  );
}

// ---------- the block a company puts in the slot `subject` ----------

const nothing = z.object({});
/** Shows the page variable `conversation`. */
const subjectBlock: BlockDefinition<z.infer<typeof nothing>> = {
  type: 'subjectProbe',
  version: 1,
  feature: 'core',
  settings: nothing,
  migrate: (settings) => nothing.parse(settings),
  component: async () => ({
    default: function Subject() {
      const { scope } = usePageScope();
      return <output data-testid="subject">{String(scope.vars?.conversation)}</output>;
    },
  }),
};
/** The template with that block in the page Conversation. */
function withSubject(): ConfigDoc {
  const doc = structuredClone(crm);
  const page = doc.objects.find((o) => o.id === CONVERSATION) as { body: { root: BlockNode } };
  const node: BlockNode = {
    id: '0190f300-0000-7000-8000-000000000001',
    type: subjectBlock.type,
    v: 1,
    settings: {},
  };
  page.body.root.slots = { subject: [node] };
  return doc;
}

const registry = createRegistry();
registerStandardBlocks(registry);
registry.register(subjectBlock);

// ---------- the app ----------

let app: MountedApp | undefined;
beforeEach(() => {
  // Only the day is fixed: the app is drawn with the timers of the browser.
  vi.useFakeTimers({ now: Date.parse('2027-01-04T08:00:00.000Z'), toFake: ['Date'] });
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

async function open(config: ResolvedConfig, href: string, api: RuntimeApi): Promise<MountedApp> {
  app = await mountApp(config, href, { api, registry });
  await drawn();
  return app;
}
/** Until no block waits for its chunk, and then its first reads. */
async function drawn() {
  for (let i = 0; i < 100 && slot('block-loading'); i += 1) await settle();
  await settle();
}

const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`);
const wordsOf = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const buttonsIn = (el: Element | null) =>
  [...(el?.querySelectorAll('button') ?? [])].map((b) => wordsOf(b));
/** Nothing on the page says that a block could not be drawn or read. */
function expectNoError() {
  expect(slot('block-placeholder')).toBeNull();
  // The calendar keeps an empty one, for a move that is refused.
  expect([...document.querySelectorAll('[role="alert"]')].map(wordsOf).join('')).toBe('');
}

describe('which pages and entries there are', () => {
  const NEW = [CONVERSATION, INBOX, MEETING, MEETINGS];
  const newPages = (config: ResolvedConfig) =>
    config.pages
      .map((p) => p.id)
      .filter((id) => NEW.includes(id))
      .sort();
  const menu = (config: ResolvedConfig) =>
    config.navigation.map((i) => i.label.en).filter((label) => label !== 'Settings');

  it('all four, and both entries, for each role with the features', () => {
    for (const role of ROLE_NAMES) {
      const config = configOf(role, BOTH);
      expect(newPages(config), role).toEqual([...NEW].sort());
      expect(menu(config), role).toEqual([
        'Today',
        'Dashboard',
        'Inbox',
        'Sales',
        'Tasks',
        'Meetings',
        'Notes',
      ]);
    }
  });

  it('none without its feature: the page is not given, so its entry is not either', () => {
    for (const role of ROLE_NAMES) {
      expect(newPages(configOf(role, ['core'])), role).toEqual([]);
      expect(menu(configOf(role, ['core'])), role).toEqual([
        'Today',
        'Dashboard',
        'Sales',
        'Tasks',
        'Notes',
      ]);
      const inboxOnly = configOf(role, ['core', 'inbox.core']);
      expect(newPages(inboxOnly), role).toEqual([INBOX, CONVERSATION]);
      expect(menu(inboxOnly), role).not.toContain('Meetings');
      const meetingsOnly = configOf(role, ['core', 'schedule.core']);
      expect(newPages(meetingsOnly), role).toEqual([MEETINGS, MEETING]);
      expect(menu(meetingsOnly), role).not.toContain('Inbox');
    }
  });

  it('an address kept from before says that there is no such page', async () => {
    const s = inbox.createStandIn({ features: ['core'] });
    await open(configOf('admin', ['core']), `/p/${INBOX}`, s.api);
    expect(slot('page-not-found')).toBeTruthy();
    expect(s.count()).toBe(0);
  });
});

describe('the pages Inbox and Conversation', () => {
  it('open a lead from the list as a page of its own', async () => {
    const s = inbox.createStandIn();
    const leadId = s.addLead('Ada Lovelace');
    s.addMessage(s.addConversation(leadId, 'email'), { body: 'Good morning' });
    const { href } = await open(configOf('sales', BOTH), `/p/${INBOX}`, s.api);
    expect(h1()).toBe('Inbox');
    await click(
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Ada Lovelace'),
    );
    await drawn();
    expect(href()).toBe(`/p/${CONVERSATION}?item=${leadId}`);
    expect(h1()).toBe('Conversation');
    expect(wordsOf(slot('inbox-header'))).toContain('Ada Lovelace');
    expect(wordsOf(document.querySelector('[role="log"]'))).toContain('Good morning');
    expectNoError();
  });

  it('tell a block in the slot "subject" which conversation is answered', async () => {
    const s = inbox.createStandIn();
    const leadId = s.addLead('Ada Lovelace');
    const mail = s.addConversation(leadId, 'email');
    const chat = s.addConversation(leadId, 'whatsapp');
    s.addMessage(mail, { at: Date.now() - 120_000 });
    s.addMessage(chat, { at: Date.now() - 60_000 });
    await open(configOf('sales', BOTH, withSubject()), `/p/${CONVERSATION}?item=${leadId}`, s.api);
    const subject = () => document.querySelector('[data-testid="subject"]');
    expect(slot('inbox-subject')?.contains(subject())).toBe(true);
    // The customer wrote on WhatsApp last.
    expect(subject()?.textContent).toBe(chat);

    const key = (el: Element | null | undefined, name: string) =>
      act(async () => {
        (el as HTMLElement).focus();
        el?.dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
        );
      });
    await key(slot('inbox-reply')?.querySelector('[role="combobox"]'), 'ArrowDown');
    await settle();
    await key(
      [...document.querySelectorAll('[role="option"]')].find((o) => wordsOf(o).includes('Email')),
      'Enter',
    );
    await settle();
    expect(subject()?.textContent).toBe(mail);
  });

  it('say that there is no such lead when the address names none', async () => {
    const s = inbox.createStandIn();
    await open(configOf('sales', BOTH), `/p/${CONVERSATION}`, s.api);
    expect(slot('inbox-conversation-block')?.dataset.state).toBe('notFound');
    expect(s.count('inbox.leads.timeline')).toBe(0);
  });
});

describe('the pages Meetings and Meeting', () => {
  const CALENDAR = [...BOTH, 'calendar.view'];

  /** The stand-in with a list that filters as the record store does. */
  function workspace(features: readonly string[], role: Role = 'admin') {
    const s = schedule.createStandIn({ features });
    const config = configOf(role, features);
    const type = config.recordTypes.find((t) => t.id === schedule.BOOKING_TYPE);
    if (!type) throw new Error('the member sees no bookings');
    const list = async (input: { typeId: string; filter?: Expr }) => ({
      rows: s
        .bookings()
        .filter(
          (row: RecordRow) =>
            !input.filter ||
            evaluate(
              input.filter,
              { type, row },
              { user: { id: null }, now: '', page: {}, vars: {} },
            ),
        ),
      nextCursor: null,
    });
    const api = { ...s.api, records: { ...s.api.records, list } } as unknown as RuntimeApi;
    return { s, config, api };
  }
  const entries = () =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="calendar-entry"]')].map(wordsOf);

  it('show the coming meetings above a calendar without the cancelled ones', async () => {
    const { s, config, api } = workspace(CALENDAR);
    const visit = s.add({ startsAt: '2027-01-12T09:00:00.000Z', title: 'Site visit' });
    s.add({ startsAt: '2027-01-13T09:00:00.000Z', title: 'Called off', status: 'cancelled' });
    const { href } = await open(config, `/p/${MEETINGS}`, api);
    expect(h1()).toBe('Meetings');
    const block = slot('meetings-block') as HTMLElement;
    const calendar = slot('calendar-block') as HTMLElement;
    expect(block.dataset.state).toBe('ready');
    expect(wordsOf(block)).toContain('Site visit');
    expect(block.compareDocumentPosition(calendar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toContain('Site visit');
    expect(wordsOf(document.body)).not.toContain('Called off');
    expectNoError();

    // The colour is that of the state. It cannot be moved, which would skip the free times.
    expect(entries()[0]).toContain('Confirmed');
    expect(slot('calendar-entry')?.hasAttribute('data-draggable')).toBe(false);
    expect(slot('calendar-entry')?.hasAttribute('aria-haspopup')).toBe(false);
    await click(slot('calendar-entry'));
    await drawn();
    expect(href()).toBe(`/p/${MEETINGS}?drawer=${MEETING}&drawer.item=${visit.id}`);
    const drawer = slot('drawer-page');
    expect(wordsOf(drawer)).toContain('Site visit');
    expect(buttonsIn(drawer)).toEqual([CANCEL]);
  });

  it('show the list alone without the feature of the calendar', async () => {
    const { s, config, api } = workspace(BOTH);
    s.add({ startsAt: '2027-01-12T09:00:00.000Z', title: 'Site visit' });
    await open(config, `/p/${MEETINGS}`, api);
    expect(wordsOf(slot('meetings-block'))).toContain('Site visit');
    expect(slot('calendar-block')).toBeNull();
    expect(slot('block-loading')).toBeNull();
    expectNoError();
  });

  it('offer the viewer to read, and say who books and who cancels', async () => {
    const { s, config, api } = workspace(CALENDAR, 'viewer');
    const visit = s.add({ startsAt: '2027-01-12T09:00:00.000Z', title: 'Site visit' });
    await open(config, `/p/${MEETINGS}?drawer=${MEETING}&drawer.item=${visit.id}`, api);
    const drawer = slot('drawer-page');
    expect(wordsOf(drawer)).toContain('Site visit');
    expect(buttonsIn(drawer)).toEqual([]);
    expect(wordsOf(drawer)).toContain('can cancel this meeting.');
    const block = slot('meetings-block');
    expect(wordsOf(block)).toContain('You may not book meetings. Ask an administrator.');
    expect(buttonsIn(block)).toEqual([]);
  });
});
