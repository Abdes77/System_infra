// "Book a meeting" in the header of a conversation (TUI17, QU17.19): the block `inboxConversation`
// over the real data layer, with the stand-in of the inbox and the one of the meetings behind one
// client. What the drawer does once it is open has its own tests (`booking-drawer.test.tsx`).
import { readFileSync } from 'node:fs';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// A chunk of its own, as the stand-in of the meetings loads theirs: no test waits for the transform.
import '../../src/data/inbox/access.ts';
import type { RuntimeApi } from '../../src/index.ts';
import { flush } from '../data/helpers.tsx';
import {
  createStandIn as createInbox,
  ALL_FEATURES as INBOX_FEATURES,
  type StandIn as InboxStandIn,
} from '../inbox/stand-in.ts';
import {
  type Access,
  fieldIdOf,
  type MountedBlock,
  mountBlock,
  type TypeAccess,
} from '../mount-block.tsx';
import {
  BOOKING_TYPE,
  createStandIn as createMeetings,
  type StandIn as MeetingsStandIn,
} from './stand-in.ts';

const MONDAY = '2027-01-04';
const NOW = Date.parse(`${MONDAY}T08:00:00.000Z`);
const FEATURES = [...INBOX_FEATURES, 'schedule.core'];
const NAME = 'Book a meeting';
/** A member as the template's role `key` makes one, on bookings. */
function roleOnBookings(key: string): TypeAccess {
  const { objects } = JSON.parse(readFileSync('templates/crm/objects/roles.json', 'utf8')) as {
    objects: { key: string; body: { rules: Record<string, Record<string, { allow: boolean }>> } }[];
  };
  const rule = objects.find((o) => o.key === key)?.body.rules[BOOKING_TYPE];
  if (!rule) throw new Error(`the role ${key} has no rule on bookings`);
  const no = { allow: false } as const;
  const { read = no, create = no, update = no, delete: remove = no } = rule;
  return { read, create, update, delete: remove } as TypeAccess;
}

const mounted: MountedBlock[] = [];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount();
  document.body.innerHTML = '';
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

// ---------- the workspace ----------

interface Both {
  inbox: InboxStandIn;
  meetings: MeetingsStandIn;
  api: RuntimeApi;
}
function workspace(): Both {
  const inbox = createInbox();
  const meetings = createMeetings();
  const get = (input: { typeId: string; id: string }) =>
    (input.typeId === BOOKING_TYPE ? meetings : inbox).api.records.get(input);
  const api = {
    ...inbox.api,
    records: { ...inbox.api.records, get },
    schedule: meetings.api.schedule,
  } as RuntimeApi;
  return { inbox, meetings, api };
}
function addLead(w: Both, values: { name: string; email?: string; phone?: string }): string {
  const leadId = w.inbox.addLead(values.name);
  const { name: _, ...rest } = values;
  w.inbox.colleagueChanges(
    leadId,
    Object.fromEntries(Object.entries(rest).map(([key, v]) => [fieldIdOf('lead', key), v])),
  );
  w.inbox.addMessage(w.inbox.addConversation(leadId, 'email'), { at: NOW - 60_000 });
  return leadId;
}
const ADA = { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+43 1 234' };

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await flush();
};
async function open(
  w: Both,
  leadId: string,
  options: { access?: Access; features?: readonly string[] } = {},
) {
  const m = await mountBlock({
    type: 'inboxConversation',
    settings: { leadId: { var: 'vars.lead' } },
    vars: { lead: leadId },
    api: w.api,
    features: options.features ?? FEATURES,
    ...(options.access ? { access: options.access } : {}),
  });
  mounted.push(m);
  await settle();
  return m;
}

// ---------- the screen ----------

const header = () => document.querySelector('[data-slot="inbox-header"]') as HTMLElement;
const actions = () => header().querySelector('[data-slot="inbox-header-actions"]');
const drawer = () => document.querySelector<HTMLElement>('[data-slot="booking-drawer"]');
const named = (name: string, within: ParentNode | null) =>
  [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
const bookButton = () => named(NAME, header());
const press = async (element: HTMLElement | null | undefined) => {
  if (!element) throw new Error('there is nothing to press');
  await act(async () => element.click());
  await settle();
};
const field = (name: string): HTMLInputElement => {
  const found = drawer()?.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`the drawer has no field ${name}`);
  return found;
};
const typed = () =>
  Object.fromEntries(
    ['title', 'name', 'email', 'phone', 'location', 'notes'].map((n) => [n, field(n).value]),
  );
async function write(name: string, value: string) {
  const input = field(name);
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const close = () => press(named('Close', drawer()));

const FILLED = {
  title: 'Meeting with Ada Lovelace',
  name: 'Ada Lovelace',
  email: 'ada@example.test',
  phone: '+43 1 234',
  location: '',
  notes: '',
};

describe('a meeting with a lead', () => {
  it('is filled in from the lead and booked, without a link to the lead', async () => {
    const w = workspace();
    const leadId = addLead(w, ADA);
    await open(w, leadId);
    // Nothing is asked of the meetings before the drawer is opened.
    expect(w.meetings.calls).toEqual([]);
    await press(bookButton());
    expect(typed()).toEqual(FILLED);
    await press(drawer()?.querySelector<HTMLElement>('[data-day="2027-01-05"] button'));
    await press(drawer()?.querySelector<HTMLElement>('[type="radio"]'));
    await press(drawer()?.querySelector<HTMLElement>('[type="submit"]'));
    expect(w.meetings.inputs('schedule.book')).toEqual([
      {
        slotId: 'slot-2027-01-05T09:00:00.000Z',
        title: 'Meeting with Ada Lovelace',
        customer: { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+43 1 234' },
        commandId: expect.any(String),
      },
    ]);
    expect(JSON.stringify(w.meetings.bookings())).not.toContain(leadId);
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(bookButton());
    // The next one is filled in anew.
    await press(bookButton());
    expect(typed()).toEqual(FILLED);
  });

  it('what the lead gave is no loss when the page is left, what is typed is', async () => {
    const asks = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const w = workspace();
    await open(w, addLead(w, ADA));
    await press(bookButton());
    expect(typed()).toEqual(FILLED);
    expect(asks()).toBe(false);
    await write('notes', 'Bring the plans');
    expect(asks()).toBe(true);
    // Also with the drawer closed.
    await close();
    expect(asks()).toBe(true);
  });

  it('leaves out what the lead has not, and what the member may not see of it', async () => {
    const w = workspace();
    const plain = addLead(w, { name: 'Bob' });
    const m = await open(w, plain);
    await press(bookButton());
    expect(typed()).toMatchObject({
      title: 'Meeting with Bob',
      name: 'Bob',
      email: '',
      phone: '',
    });
    await m.unmount();

    const ada = addLead(w, ADA);
    const noPhone = await open(w, ada, { access: { lead: { hide: ['phone'] } } });
    expect(document.body.textContent).not.toContain(ADA.phone);
    await press(bookButton());
    expect(typed()).toEqual({ ...FILLED, phone: '' });
    await noPhone.unmount();

    // Without a name there is nothing a title could carry: the member types both.
    await open(w, ada, { access: { lead: { hide: ['name'] } } });
    await press(bookButton());
    expect(typed()).toEqual({ ...FILLED, title: '', name: '' });
    expect(document.body.textContent).not.toContain('Ada Lovelace');
  });

  it('keeps what was typed, for each lead on its own', async () => {
    const w = workspace();
    const ada = addLead(w, ADA);
    const bob = addLead(w, { name: 'Bob', email: 'bob@example.test' });
    const m = await open(w, ada);
    await press(bookButton());
    await write('title', 'Site visit');
    await write('phone', '');
    await close();

    await act(async () => m.setVars({ lead: bob }));
    await settle();
    await press(bookButton());
    expect(typed()).toMatchObject({
      title: 'Meeting with Bob',
      name: 'Bob',
      email: 'bob@example.test',
      phone: '',
    });
    await close();

    await act(async () => m.setVars({ lead: ada }));
    await settle();
    await press(bookButton());
    // Also what was emptied stays empty.
    expect(typed()).toEqual({ ...FILLED, title: 'Site visit', phone: '' });
  });

  it('fills in anew what nobody changed, when the lead is another by then', async () => {
    const w = workspace();
    const ada = addLead(w, ADA);
    const bob = addLead(w, { name: 'Bob' });
    const m = await open(w, ada);
    await press(bookButton());
    expect(typed()).toEqual(FILLED);
    await press(drawer()?.querySelector<HTMLElement>('[data-day="2027-01-05"] button'));
    await close();

    // The lead is read again when it is opened again.
    await act(async () => m.setVars({ lead: bob }));
    await settle();
    w.inbox.colleagueChanges(ada, {
      [fieldIdOf('lead', 'name')]: 'Ada King & Sons',
      [fieldIdOf('lead', 'email')]: 'ada@new.test',
      [fieldIdOf('lead', 'phone')]: null,
    });
    await act(async () => m.setVars({ lead: ada }));
    await settle();
    await press(bookButton());
    expect(typed()).toEqual({
      ...FILLED,
      title: 'Meeting with Ada King & Sons',
      name: 'Ada King & Sons',
      email: 'ada@new.test',
      phone: '',
    });
    // The day that was chosen is still chosen.
    const day = drawer()?.querySelector('[data-day="2027-01-05"]');
    expect(day?.getAttribute('aria-selected')).toBe('true');
  });

  it('fills in anew also when the page was left with the drawer open', async () => {
    const w = workspace();
    const ada = addLead(w, ADA);
    const bob = addLead(w, { name: 'Bob' });
    const m = await open(w, ada);
    await press(bookButton());
    expect(typed()).toEqual(FILLED);
    await act(async () => m.setVars({ lead: bob }));
    await settle();
    expect(drawer()).toBeNull();
    w.inbox.colleagueChanges(ada, { [fieldIdOf('lead', 'phone')]: '+43 9 999' });
    await act(async () => m.setVars({ lead: ada }));
    await settle();
    await press(bookButton());
    expect(typed()).toEqual({ ...FILLED, phone: '+43 9 999' });

    // What the member typed stays, also then.
    await write('title', 'Site visit');
    await act(async () => m.setVars({ lead: bob }));
    await settle();
    await act(async () => m.setVars({ lead: ada }));
    await settle();
    await press(bookButton());
    expect(typed()).toEqual({ ...FILLED, title: 'Site visit', phone: '+43 9 999' });
  });

  it('knows a booking without an answer again after the drawer was closed', async () => {
    const w = workspace();
    await open(w, addLead(w, ADA));
    await press(bookButton());
    await press(drawer()?.querySelector<HTMLElement>('[data-day="2027-01-05"] button'));
    await press(drawer()?.querySelector<HTMLElement>('[type="radio"]'));
    // The first call and its two repeats.
    for (let i = 0; i < 3; i += 1) w.meetings.loseNext('schedule.book');
    await press(drawer()?.querySelector<HTMLElement>('[type="submit"]'));
    for (let i = 0; i < 3; i += 1) {
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      await settle();
    }
    expect(named('Try again', drawer())).toBeTruthy();
    await close();
    await press(bookButton());
    expect(typed()).toEqual(FILLED);
    await press(named('Try again', drawer()));
    // The meeting of the first press, and no second one.
    expect(drawer()).toBeNull();
    expect(w.meetings.bookings()).toHaveLength(1);
  });

  it('gives the focus back to the button', async () => {
    const w = workspace();
    await open(w, addLead(w, ADA));
    await press(bookButton());
    expect(drawer()?.contains(document.activeElement)).toBe(true);
    await close();
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(bookButton());
  });

  it('says in the drawer that meetings are not set up', async () => {
    const w = workspace();
    w.meetings.unbind();
    await open(w, addLead(w, ADA));
    await press(bookButton());
    expect(drawer()?.textContent).toContain('Meetings are not set up yet.');
    expect(drawer()?.querySelector('[type="submit"]')).toBeNull();
  });
});

describe('who is offered it', () => {
  it('the template’s administrator and Sales, not its viewer', async () => {
    const w = workspace();
    const leadId = addLead(w, ADA);
    for (const [role, isOffered] of [
      ['admin', true],
      ['sales', true],
      ['viewer', false],
    ] as const) {
      const m = await open(w, leadId, { access: { schedule_booking: roleOnBookings(role) } });
      expect(header().textContent, role).toContain('Ada Lovelace');
      expect(Boolean(bookButton()), role).toBe(isOffered);
      // Without the button its place in the header takes no room.
      expect(Boolean(actions()), role).toBe(isOffered);
      await m.unmount();
    }
    expect(w.meetings.calls).toEqual([]);
  });

  it('nobody in a workspace without meetings', async () => {
    const w = workspace();
    await open(w, addLead(w, ADA), { features: INBOX_FEATURES });
    expect(header().textContent).toContain('Ada Lovelace');
    expect(actions()).toBeNull();
    expect(document.body.textContent).not.toContain(NAME);
  });

  it('nobody who may not see bookings, or not a field each of them has', async () => {
    const w = workspace();
    const leadId = addLead(w, ADA);
    for (const access of [false, { hide: ['starts_at'] }] as const) {
      const m = await open(w, leadId, { access: { schedule_booking: access } });
      expect(header().textContent).toContain('Ada Lovelace');
      expect(actions()).toBeNull();
      await m.unmount();
    }
  });

  it('nobody whose every booking the server refuses', async () => {
    const w = workspace();
    const leadId = addLead(w, ADA);
    const no = { allow: false } as const;
    for (const access of [
      { create: no },
      // The free times are made from the bookings the member may read.
      { read: no },
      ...['title', 'starts_at', 'ends_at', 'status'].map((key) => ({ readonly: [key] })),
    ] satisfies TypeAccess[]) {
      const m = await open(w, leadId, { access: { schedule_booking: access } });
      expect(header().textContent).toContain('Ada Lovelace');
      expect(actions(), JSON.stringify(access)).toBeNull();
      await m.unmount();
    }
    // The other fields a booking can do without.
    await open(w, leadId, {
      access: { schedule_booking: { readonly: ['customer_email', 'location'], hide: ['notes'] } },
    });
    expect(bookButton()).toBeTruthy();
    expect(w.meetings.calls).toEqual([]);
  });

  it('nobody before the lead is read, or for a lead that is not there', async () => {
    const w = workspace();
    const leadId = addLead(w, ADA);
    const release = w.inbox.holdNext('records.get');
    const m = await open(w, leadId);
    expect(bookButton()).toBeUndefined();
    await act(async () => release());
    await settle();
    expect(bookButton()).toBeTruthy();
    await m.unmount();

    w.inbox.hideLead(leadId);
    await open(w, leadId);
    expect(document.body.textContent).not.toContain(NAME);
  });
});
