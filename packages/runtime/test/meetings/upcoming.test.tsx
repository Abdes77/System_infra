// The coming meetings of the block `meetings` (TUI17, QU17.20) over the real data layer and the
// stand-in: the days of the business's zone, what each meeting says, every state, and cancelling.
// Times have three decimals, as `toISOString` writes them.
import type { RecordRow } from '@erp/records/model';
import { toast } from '@erp/ui';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { type Access, type MountedBlock, mountBlock } from '../mount-block.tsx';
import {
  ALL_FEATURES,
  BOOKING_TYPE,
  bookingField,
  changed,
  createStandIn,
  type NewBooking,
  type StandIn,
} from './stand-in.ts';

/** A condition compares ids, which are UUIDs: the stand-in's short ones match nothing. */
const MEMBER_ID = '0190a2c4-0000-7000-8000-00000000b001';
const COLLEAGUE_ID = '0190a2c4-0000-7000-8000-00000000b002';
const OWN_ONLY = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
} as const;
/** The stand-in with the signed-in member under `userId`. */
function asMember(s: StandIn, userId: string): StandIn {
  const get = async () => {
    const me = await s.api.me.get();
    return { ...me, user: { ...me.user, id: userId } };
  };
  return { ...s, api: { ...s.api, me: { get } } };
}

const mounted: MountedBlock[] = [];
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-04T08:00:00.000Z') });
  vi.spyOn(toast, 'success');
});
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount();
  document.body.innerHTML = '';
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await flush();
};

async function block(
  s: StandIn,
  options: { access?: Access; settings?: Record<string, unknown> } = {},
): Promise<MountedBlock> {
  const m = await mountBlock({
    type: 'meetings',
    settings: options.settings ?? {},
    api: s.api,
    features: ALL_FEATURES,
    ...(options.access ? { access: options.access } : {}),
  });
  mounted.push(m);
  await settle();
  return m;
}

const meeting = (s: StandIn, over: Partial<NewBooking> = {}) =>
  s.add({ startsAt: '2027-01-05T09:00:00.000Z', title: 'Site visit', ...over });

/** What somebody else writes into the booking. */
function change(s: StandIn, id: string, values: Readonly<Record<string, string>>) {
  const row = s.booking(id) as RecordRow;
  row.version += 1;
  for (const [key, value] of Object.entries(values)) row.values[bookingField(key)] = value;
}

const section = () => document.querySelector<HTMLElement>('[data-slot="meetings-block"]');
const state = () => section()?.getAttribute('data-state');
const shown = () => section()?.textContent ?? '';
const items = () => [...(section()?.querySelectorAll<HTMLElement>('[data-booking]') ?? [])];
const item = (id: string) => section()?.querySelector<HTMLElement>(`[data-booking="${id}"]`);
const headings = () => [...(section()?.querySelectorAll('h3') ?? [])].map((h) => h.textContent);
const dialog = () => document.querySelector<HTMLElement>('[data-slot="cancel-dialog"]');
function button(name: string, within: ParentNode | null | undefined): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
const noButton = (name: string, within: ParentNode | null | undefined) =>
  ![...(within?.querySelectorAll('button') ?? [])].some((b) => b.textContent === name);
async function press(element: HTMLElement) {
  await act(async () => {
    element.focus();
    element.click();
  });
  await settle();
}
const cancelButton = (id: string) => button('Cancel meeting', item(id));
/** "Cancel meeting" of the row, then the same in the dialog. */
async function cancel(id: string) {
  await press(cancelButton(id));
  await press(button('Cancel meeting', dialog()));
}

describe('the list', () => {
  it("groups by day in the business's zone, over midnight and a clock change", async () => {
    const s = createStandIn({ timeZone: 'Europe/Paris' });
    for (const startsAt of [
      '2027-03-27T22:30:00.000Z',
      '2027-03-27T23:30:00.000Z',
      '2027-03-28T01:30:00.000Z',
    ]) {
      meeting(s, { startsAt });
    }
    await block(s);
    expect(headings()).toEqual(['Saturday, March 27', 'Sunday, March 28']);
    expect(shown()).toContain('Times are in Central European Time.');
    const texts = items().map((i) => i.textContent);
    expect(texts[0]).toContain('11:30 PM – 12:00 AM');
    // The member is in UTC: the day before for them.
    expect(texts[1]).toContain('12:30 AM – 1:00 AM');
    expect(texts[1]).toContain('Sat, Mar 27, 11:30 PM – 12:00 AM your time');
    expect(texts[2]).toContain('3:30 AM – 4:00 AM');
    expect(texts[2]).toContain('1:30 AM – 2:00 AM your time');
  });

  it("uses and names the member's zone when the business's could not be read", async () => {
    const s = createStandIn({ timeZone: 'Asia/Tokyo' });
    meeting(s);
    s.refuseNext('schedule.slots', 'INTERNAL_SERVER_ERROR');
    await block(s);
    expect(state()).toBe('ready');
    expect(shown()).toMatch(/Times are in (Coordinated Universal Time|GMT|UTC)/);
    expect(shown()).toContain('9:00 AM – 9:30 AM');
    expect(shown()).not.toContain('your time');
  });

  it('says of each meeting with whom, how, where, who, from where and in which state', async () => {
    const s = createStandIn();
    const made = meeting(s, {
      values: {
        customer_name: 'http://evil.test',
        customer_email: 'ada@example.test',
        customer_phone: '+43 1 234',
        location: 'www.evil.test',
        notes: 'Bring the plans',
        assignee: 'u2',
      },
    });
    const ai = meeting(s, {
      startsAt: '2027-01-05T10:00:00.000Z',
      status: 'held',
      source: 'ai',
      owner: null,
    });
    const calendly = meeting(s, { startsAt: '2027-01-05T11:00:00.000Z', source: 'calendly' });
    await block(s);

    const first = item(made.id) as HTMLElement;
    expect(first.textContent).toContain('Site visit');
    expect(first.textContent).toContain('http://evil.test');
    expect(first.textContent).toContain('www.evil.test');
    expect(first.textContent).toContain('Bea');
    expect(first.textContent).toContain('Confirmed');
    expect(first.textContent).toContain('Booked by a member');
    expect(first.textContent).not.toContain('Bring the plans');
    // Only the e-mail and the phone are links.
    expect([...first.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'mailto:ada@example.test',
      'tel:+431234',
    ]);

    expect(item(ai.id)?.textContent).toContain('Reserved');
    expect(
      item(ai.id)?.querySelector('[data-slot="badge"][data-variant="signal"]')?.textContent,
    ).toBe('Booked by the AI');
    expect(item(calendly.id)?.textContent).toContain('From Calendly');
    // Each button says which meeting it is about.
    const described = cancelButton(made.id).getAttribute('aria-describedby') as string;
    expect(document.getElementById(described)?.textContent).toBe('Site visit');
  });

  it('leaves out a hidden field', async () => {
    const s = createStandIn();
    meeting(s, { values: { customer_phone: '+43 1 234', customer_name: 'Ada' } });
    await block(s, { access: { schedule_booking: { hide: ['customer_phone'] } } });
    expect(shown()).toContain('Ada');
    expect(shown()).not.toContain('+43');
    expect(section()?.querySelector('a[href^="tel:"]')).toBeNull();
  });

  it('says that something is missing without the start', async () => {
    const s = createStandIn();
    meeting(s);
    await block(s, { access: { schedule_booking: { hide: ['starts_at'] } } });
    expect(state()).toBe('missingFields');
    expect(s.count('schedule.bookings.upcoming')).toBe(0);
  });

  it('says at 100 rows that later ones are in the calendar', async () => {
    const s = createStandIn();
    s.addMany(99);
    const m = await block(s);
    expect(shown()).not.toContain('Later meetings are in the calendar.');
    s.addMany(2);
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE)] }));
    await settle();
    expect(items()).toHaveLength(100);
    expect(shown()).toContain('Later meetings are in the calendar.');
  });

  it('gives each name its own direction, and says who is the customer and who is not', async () => {
    const s = createStandIn();
    const made = meeting(s, {
      title: 'פגישה!',
      values: { customer_name: 'Ada (new)', location: 'Room 1!', assignee: 'u2' },
    });
    const alone = meeting(s, { startsAt: '2027-01-05T10:00:00.000Z', owner: 'u2' });
    await block(s);
    const own = [...(item(made.id)?.querySelectorAll('bdi') ?? [])].map((b) => b.textContent);
    expect(own).toEqual(['פגישה!', 'Ada (new)', 'Room 1!', 'Bea']);
    expect(item(made.id)?.textContent).toContain('Customer name Ada (new)');
    expect(item(made.id)?.textContent).toContain('Responsible: Bea');
    // Without a customer the member's name could be taken for one.
    expect(item(alone.id)?.textContent).toContain('Responsible: Bea');
    // The row follows the width of the block, and a long word breaks.
    expect(item(made.id)?.closest('ul')?.className).toContain('@lg:divide-y');
    expect(item(made.id)?.closest('[class*="@container"]')).not.toBeNull();
    for (const text of item(made.id)?.querySelectorAll('bdi') ?? []) {
      expect(text.closest('.wrap-anywhere')).not.toBeNull();
    }
  });

  it('takes its heading from the settings', async () => {
    const s = createStandIn();
    await block(s, { settings: { label: { en: 'Our visits' } } });
    expect(section()?.querySelector('h2')?.textContent).toBe('Our visits');
  });
});

describe('the states', () => {
  it('shows a skeleton while it loads', async () => {
    const s = createStandIn();
    const release = s.holdNext('schedule.bookings.upcoming');
    await block(s);
    expect(state()).toBe('loading');
    expect(section()?.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(section()?.getAttribute('role')).toBe('status');
    expect(shown()).toBe('Loading…');
    await act(async () => release());
    await settle();
    expect(state()).toBe('ready');
  });

  it('says that none are coming, with "Book a meeting" for who may', async () => {
    const s = createStandIn();
    await block(s);
    expect(shown()).toContain('No meetings are coming up.');
    expect(shown()).not.toContain('Times are in');
    button('Book a meeting', section());
  });

  it('offers no "Book a meeting" without the right, and says why', async () => {
    const s = createStandIn();
    await block(s, { access: { schedule_booking: { create: { allow: false } } } });
    expect(noButton('Book a meeting', section())).toBe(true);
    const note = section()?.querySelector('p[tabindex="0"]');
    expect(note?.textContent).toBe('You may not book meetings. Ask an administrator.');
  });

  it.each(['title', 'starts_at', 'ends_at', 'status'])(
    'offers no "Book a meeting" to a member who may not write %s: each booking would be refused',
    async (key) => {
      await block(createStandIn(), { access: { schedule_booking: { readonly: [key] } } });
      expect(state()).toBe('ready');
      expect(noButton('Book a meeting', section())).toBe(true);
      expect(shown()).toContain('You may not book meetings. Ask an administrator.');
    },
  );

  it('says that meetings are not set up, also for a stale binding', async () => {
    const s = createStandIn();
    s.unbind();
    await block(s);
    expect(state()).toBe('notSetUp');
    expect(shown()).toBe('Meetings are not set up yet. Ask an administrator.');

    const stale = createStandIn({ grants: { customize: true } });
    stale.invalidNext('schedule.bookings.upcoming', 'schedule', 'schedule_binding_stale');
    document.body.innerHTML = '';
    await block(stale);
    expect(state()).toBe('notSetUp');
    expect(section()?.querySelector('a')?.getAttribute('href')).toBe('/settings/scheduling');
    expect(section()?.querySelector('a')?.textContent).toBe('Meeting hours');
  });

  it('says that the member may not see meetings', async () => {
    const s = createStandIn();
    await block(s, { access: { schedule_booking: false } });
    expect(shown()).toBe('You may not see meetings. Ask an administrator.');

    document.body.innerHTML = '';
    const refused = createStandIn();
    refused.refuseNext('schedule.bookings.upcoming', 'FORBIDDEN');
    await block(refused);
    expect(state()).toBe('noRight');
  });

  it('offers "Try again" after a failed read', async () => {
    const s = createStandIn();
    meeting(s);
    s.refuseNext('schedule.bookings.upcoming', 'INTERNAL_SERVER_ERROR');
    await block(s);
    expect(state()).toBe('error');
    s.refuseNext('schedule.bookings.upcoming', 'INTERNAL_SERVER_ERROR');
    await press(button('Try again', section()));
    // The button went while it was read: the keyboard stands on the new one.
    expect(state()).toBe('error');
    expect(document.activeElement).toBe(button('Try again', section()));
    await press(button('Try again', section()));
    expect(state()).toBe('ready');
    expect(items()).toHaveLength(1);
    expect(document.activeElement).toBe(section()?.querySelector('h2'));
  });

  it('does not say that none are coming after a failed read', async () => {
    const s = createStandIn();
    const m = await block(s);
    expect(shown()).toContain('No meetings are coming up.');
    s.refuseNext('schedule.bookings.upcoming', 'INTERNAL_SERVER_ERROR');
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE)] }));
    await settle();
    expect(shown()).toContain('This could not be loaded. Try again.');
    expect(shown()).not.toContain('No meetings are coming up.');
  });

  it('keeps the rows when a repeat fails', async () => {
    const s = createStandIn();
    meeting(s);
    const m = await block(s);
    s.refuseNext('schedule.bookings.upcoming', 'INTERNAL_SERVER_ERROR');
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE)] }));
    await settle();
    expect(shown()).toContain('This could not be loaded. Try again.');
    expect(items()).toHaveLength(1);
    await press(button('Try again', section()));
    expect(shown()).not.toContain('could not be loaded');
  });

  it('links to the meeting hours only for who may customize', async () => {
    await block(createStandIn());
    expect(section()?.querySelector('a[href="/settings/scheduling"]')).toBeNull();
    document.body.innerHTML = '';
    await block(createStandIn({ grants: { customize: true } }));
    expect(section()?.querySelector('a[href="/settings/scheduling"]')?.textContent).toBe(
      'Meeting hours',
    );
  });
});

describe('cancelling from the list', () => {
  it('asks first, naming title and time, and keeps the meeting on "Keep it"', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    await press(cancelButton(made.id));
    expect(dialog()?.textContent).toContain('Cancel this meeting?');
    expect(dialog()?.textContent).toContain('Site visit at 9:00 AM.');
    expect(dialog()?.textContent).toContain('Tuesday, January 5');
    expect(dialog()?.textContent).not.toContain('Calendly');
    // The middle of the screen also from right to left (this DOM has no layout).
    expect(dialog()?.className).toContain('rtl:translate-x-[50%]');
    await press(button('Keep it', dialog()));
    expect(dialog()).toBeNull();
    expect(s.count('schedule.cancel')).toBe(0);
    expect(document.activeElement).toBe(cancelButton(made.id));
  });

  it('cancels once on "Cancel meeting", and the meeting leaves the list', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    await press(cancelButton(made.id));
    const release = s.holdNext('schedule.cancel');
    const confirm = button('Cancel meeting', dialog());
    await press(confirm);
    await press(confirm);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    // Not closed while it is sent.
    await press(button('Keep it', dialog()));
    expect(dialog()).not.toBeNull();
    await act(async () => release());
    await settle();

    expect(s.inputs('schedule.cancel')).toEqual([{ bookingId: made.id }]);
    expect(dialog()).toBeNull();
    expect(items()).toHaveLength(0);
    expect(shown()).toContain('No meetings are coming up.');
    expect(document.activeElement).toBe(section()?.querySelector('h2'));
  });

  it('takes the meeting out also when the list cannot be read after it', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    s.refuseNext('schedule.bookings.upcoming', 'INTERNAL_SERVER_ERROR');
    await cancel(made.id);
    expect(items()).toHaveLength(0);
  });

  it('says of a Calendly meeting that it stays in Calendly, as part of what the dialog is about', async () => {
    const s = createStandIn();
    const made = meeting(s, { source: 'calendly' });
    await block(s);
    await press(cancelButton(made.id));
    expect(dialog()?.textContent).toContain('It stays in Calendly. You must cancel it there too.');
    const about = document.getElementById(dialog()?.getAttribute('aria-describedby') ?? '');
    for (const text of ['Site visit at 9:00 AM.', 'Tuesday, January 5', 'It stays in Calendly.']) {
      expect(about?.textContent).toContain(text);
    }
  });

  it('says of another one that the customer hears nothing by it', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    await press(cancelButton(made.id));
    expect(dialog()?.textContent).toContain(
      'This sends no message to the customer. Tell them yourself.',
    );
  });

  it('shows a meeting again that somebody confirmed after it was cancelled here', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s);
    await cancel(made.id);
    expect(items()).toHaveLength(0);
    change(s, made.id, { status: 'confirmed' });
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE, made.id)] }));
    await settle();
    expect(items()).toHaveLength(1);
    cancelButton(made.id);
  });

  it('asks about the time as it is now, when somebody moved the meeting meanwhile', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s);
    await press(cancelButton(made.id));
    change(s, made.id, {
      starts_at: '2027-01-06T14:00:00.000Z',
      ends_at: '2027-01-06T14:30:00.000Z',
    });
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE, made.id)] }));
    await settle();
    expect(dialog()?.textContent).toContain('Site visit at 2:00 PM.');
    expect(dialog()?.textContent).toContain('Wednesday, January 6');
  });

  it('asks nothing any more when the right to see meetings is taken away', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s);
    await press(cancelButton(made.id));
    s.refuseNext('schedule.bookings.upcoming', 'FORBIDDEN');
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE)] }));
    await settle();
    expect(state()).toBe('noRight');
    expect(dialog()).toBeNull();
    expect(document.body.textContent).not.toContain('Site visit');
  });

  it('offers no button to a member who may not write the status', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s, { access: { schedule_booking: { readonly: ['status'] } } });
    expect(noButton('Cancel meeting', item(made.id))).toBe(true);
  });

  it("offers no button on a colleague's meeting without the change right", async () => {
    const s = createStandIn();
    const theirs = meeting(s, { owner: COLLEAGUE_ID });
    const mine = meeting(s, { startsAt: '2027-01-05T10:00:00.000Z', owner: MEMBER_ID });
    await block(asMember(s, MEMBER_ID), {
      access: { schedule_booking: { update: { allow: true, when: OWN_ONLY } } },
    });
    expect(noButton('Cancel meeting', item(theirs.id))).toBe(true);
    cancelButton(mine.id);
    expect(s.count('schedule.cancel')).toBe(0);
  });

  it('says who can cancel after a refusal, and takes the button away', async () => {
    const s = createStandIn();
    const made = meeting(s, { owner: 'u2' });
    s.rights.cancel = false;
    await block(s);
    await cancel(made.id);
    const sentence =
      'Only the person it belongs to, a manager or an administrator can cancel this meeting.';
    expect(dialog()).toBeNull();
    expect(item(made.id)?.textContent).toContain(sentence);
    expect(noButton('Cancel meeting', item(made.id))).toBe(true);
    expect(document.activeElement?.textContent).toBe(sentence);
  });

  it('says that a meeting was already gone, after reading the list again', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    s.hide(made.id);
    s.forget();
    await cancel(made.id);
    expect(s.count('schedule.bookings.upcoming')).toBe(1);
    expect(items()).toHaveLength(0);
    expect(shown()).toContain('This meeting was already gone.');
    expect(document.activeElement?.textContent).toBe('This meeting was already gone.');
  });

  it('says nothing of a lost answer when the booking reads as cancelled', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    s.loseNext('schedule.cancel');
    s.forget();
    await cancel(made.id);
    expect(s.count('schedule.cancel')).toBe(1);
    expect(s.count('schedule.bookings.upcoming')).toBe(1);
    expect(items()).toHaveLength(0);
    expect(shown()).not.toContain('No answer came');
  });

  it('reads again before it says that no answer came', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    // No answer and no effect.
    s.refuseNext('schedule.cancel', 'INTERNAL_SERVER_ERROR');
    const release = s.holdNext('records.get');
    s.forget();
    await cancel(made.id);
    expect(s.count('schedule.bookings.upcoming')).toBe(1);
    expect(s.count('records.get')).toBe(1);
    expect(shown()).not.toContain('No answer came');
    await act(async () => release());
    await settle();
    expect(item(made.id)?.textContent).toContain(
      'No answer came, so it is not known whether this was done. Check before you try again.',
    );
    // It can be tried again.
    await cancel(made.id);
    expect(items()).toHaveLength(0);
  });

  it('keeps another refusal in the dialog', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    s.refuseNext('schedule.cancel', 'RATE_LIMITED');
    await cancel(made.id);
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      'Too many requests. Try again in a moment.',
    );
    await press(button('Cancel meeting', dialog()));
    expect(items()).toHaveLength(0);
  });

  it('closes on Escape without a request', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s);
    await press(cancelButton(made.id));
    expect(document.activeElement).toBe(button('Keep it', dialog()));
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    await settle();
    await tick(1);
    expect(dialog()).toBeNull();
    expect(s.count('schedule.cancel')).toBe(0);
    expect(document.activeElement).toBe(cancelButton(made.id));
  });
});
