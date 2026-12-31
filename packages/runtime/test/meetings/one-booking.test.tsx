// One booking of the block `meetings` (TUI17, QU17.21: `bookingId` set) over the real data layer
// and the stand-in. Times have three decimals, as `toISOString` writes them.
import type { RecordRow } from '@erp/records/model';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush } from '../data/helpers.tsx';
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

const OTHER = '0190a2c4-0000-7000-8000-00000000ffff';
const NOT_THERE = 'This meeting is not there or you may not see it.';
const WHO_CAN =
  'Only the person it belongs to, a manager or an administrator can cancel this meeting.';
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
});
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount();
  document.body.innerHTML = '';
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await flush();
};

async function block(
  s: StandIn,
  bookingId: string,
  options: {
    access?: Access;
    settings?: Record<string, unknown>;
    vars?: Record<string, null>;
  } = {},
): Promise<MountedBlock> {
  const m = await mountBlock({
    type: 'meetings',
    settings: options.settings ?? { bookingId: { value: bookingId } },
    api: s.api,
    features: ALL_FEATURES,
    ...(options.access ? { access: options.access } : {}),
    ...(options.vars ? { vars: options.vars } : {}),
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
const dialog = () => document.querySelector<HTMLElement>('[data-slot="cancel-dialog"]');
const buttons = (within: ParentNode | null = section()) =>
  [...(within?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
function button(name: string, within: ParentNode | null = section()): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function press(element: HTMLElement) {
  await act(async () => {
    element.focus();
    element.click();
  });
  await settle();
}
async function cancel() {
  await press(button('Cancel meeting'));
  await press(button('Cancel meeting', dialog()));
}

describe('one booking', () => {
  it('shows the facts, the day, the notes and the state, and nothing but "Cancel"', async () => {
    const s = createStandIn({ grants: { customize: true } });
    const made = meeting(s, {
      values: {
        customer_name: 'Ada Lovelace',
        customer_email: 'ada@example.test',
        customer_phone: '+43 1 234',
        location: 'At the office',
        notes: 'Bring the plans',
      },
    });
    meeting(s, { title: 'Another', startsAt: '2027-01-05T10:00:00.000Z' });
    await block(s, made.id);
    expect(state()).toBe('ready');
    for (const fact of [
      'Times are in',
      'Tuesday, January 5',
      '9:00 AM – 9:30 AM',
      'Site visit',
      'Ada Lovelace',
      'ada@example.test',
      '+43 1 234',
      'At the office',
      'Notes',
      'Bring the plans',
      'Confirmed',
      'Booked by a member',
    ]) {
      expect(shown()).toContain(fact);
    }
    expect(shown()).not.toContain('Another');
    expect(buttons()).toEqual(['Cancel meeting']);
    expect(section()?.querySelector('a[href="/settings/scheduling"]')).toBeNull();
    expect(section()?.querySelector('h2')).toBeNull();
    expect(s.count('schedule.bookings.upcoming')).toBe(0);
  });

  it('takes the booking from a page variable, under the heading given', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s, made.id, {
      settings: { bookingId: { var: 'vars.booking' }, label: { en: 'Meeting' } },
      vars: { booking: null },
    });
    expect(state()).toBe('notFound');
    await m.setVars({ booking: made.id });
    await settle();
    expect(state()).toBe('ready');
    expect(section()?.querySelector('h2')?.textContent).toBe('Meeting');
  });

  it('says that it is not there, without a read for an operand that gives nothing', async () => {
    const s = createStandIn();
    await block(s, OTHER);
    expect(state()).toBe('notFound');
    expect(shown()).toBe(NOT_THERE);

    document.body.innerHTML = '';
    const none = createStandIn();
    await block(none, '', { settings: { bookingId: { var: 'vars.booking' } } });
    expect(shown()).toBe(NOT_THERE);
    expect(none.count('records.get')).toBe(0);
  });

  it('shows the loading state, the missing right and a failed read with "Try again"', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const release = s.holdNext('records.get');
    await block(s, made.id);
    expect(state()).toBe('loading');
    await act(async () => release());
    await settle();
    expect(state()).toBe('ready');

    document.body.innerHTML = '';
    await block(s, made.id, { access: { schedule_booking: false } });
    expect(shown()).toBe('You may not see meetings. Ask an administrator.');

    document.body.innerHTML = '';
    s.refuseNext('records.get', 'FORBIDDEN');
    await block(s, made.id);
    expect(state()).toBe('noRight');

    document.body.innerHTML = '';
    s.refuseNext('records.get', 'INTERNAL_SERVER_ERROR');
    await block(s, made.id);
    expect(state()).toBe('error');
    await press(button('Try again'));
    expect(state()).toBe('ready');
    // The button went with its press: the focus stays in the block.
    expect(section()?.contains(document.activeElement)).toBe(true);
  });

  it('leaves out a hidden field', async () => {
    const s = createStandIn();
    const made = meeting(s, { values: { notes: 'Secret plan', customer_phone: '+43 1' } });
    await block(s, made.id, {
      access: { schedule_booking: { hide: ['notes', 'customer_phone'] } },
    });
    expect(state()).toBe('ready');
    expect(shown()).not.toContain('Secret plan');
    expect(shown()).not.toContain('Notes');
    expect(shown()).not.toContain('+43');
  });

  it('shows a cancelled one as cancelled, without a button', async () => {
    const s = createStandIn();
    const made = meeting(s, { status: 'cancelled' });
    await block(s, made.id, {
      access: { schedule_booking: { update: { allow: false } } },
    });
    expect(shown()).toContain('Cancelled');
    expect(buttons()).toEqual([]);
    expect(shown()).not.toContain(WHO_CAN);
  });

  it('cancels, and stays as cancelled', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s, made.id);
    await cancel();
    expect(s.inputs('schedule.cancel')).toEqual([{ bookingId: made.id }]);
    expect(state()).toBe('ready');
    expect(shown()).toContain('Cancelled');
    expect(shown()).toContain('Site visit');
    expect(buttons()).toEqual([]);
    // The button is gone: the focus stays in the block.
    expect(section()?.contains(document.activeElement)).toBe(true);
  });

  it("says who can cancel a colleague's meeting, with no button and no request", async () => {
    const s = createStandIn();
    const theirs = meeting(s, { owner: COLLEAGUE_ID });
    const mine = meeting(s, { startsAt: '2027-01-05T10:00:00.000Z', owner: MEMBER_ID });
    const me = asMember(s, MEMBER_ID);
    const access: Access = { schedule_booking: { update: { allow: true, when: OWN_ONLY } } };
    await block(me, mine.id, { access });
    expect(buttons()).toEqual(['Cancel meeting']);
    expect(shown()).not.toContain(WHO_CAN);

    document.body.innerHTML = '';
    await block(me, theirs.id, { access });
    expect(state()).toBe('ready');
    expect(buttons()).toEqual([]);
    // Reached by keyboard, where the button would be.
    expect(section()?.querySelector('p[tabindex="0"]')?.textContent).toBe(WHO_CAN);
    expect(s.count('schedule.cancel')).toBe(0);
  });

  it('says the same after the refusal', async () => {
    const s = createStandIn();
    const made = meeting(s, { owner: 'u2' });
    s.rights.cancel = false;
    await block(s, made.id);
    await cancel();
    expect(dialog()).toBeNull();
    expect(buttons()).toEqual([]);
    expect(shown().split(WHO_CAN)).toHaveLength(2);
    expect(document.activeElement?.textContent).toBe(WHO_CAN);
  });

  it('says of a Calendly meeting that it stays in Calendly', async () => {
    const s = createStandIn();
    const made = meeting(s, { source: 'calendly' });
    await block(s, made.id);
    await press(button('Cancel meeting'));
    expect(dialog()?.textContent).toContain('It stays in Calendly. You must cancel it there too.');
  });

  it('says it also to a member who may not write the status', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s, made.id, { access: { schedule_booking: { readonly: ['status'] } } });
    expect(buttons()).toEqual([]);
    expect(shown()).toContain(WHO_CAN);
  });

  it('offers no "Cancel" for a meeting that is over, and one while it runs', async () => {
    const s = createStandIn();
    const over = meeting(s, { startsAt: '2027-01-04T07:30:00.000Z' });
    const runs = meeting(s, { startsAt: '2027-01-04T07:45:00.000Z' });
    await block(s, over.id);
    expect(shown()).toContain('Confirmed');
    expect(buttons()).toEqual([]);
    expect(shown()).not.toContain(WHO_CAN);

    document.body.innerHTML = '';
    await block(s, runs.id);
    expect(buttons()).toEqual(['Cancel meeting']);
  });

  it('asks nothing any more when somebody else cancelled it meanwhile', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s, made.id);
    await press(button('Cancel meeting'));
    change(s, made.id, { status: 'cancelled' });
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE, made.id)] }));
    await settle();
    expect(dialog()).toBeNull();
    expect(shown()).toContain('Cancelled');
    expect(s.count('schedule.cancel')).toBe(0);
  });

  it('is confirmed again when somebody confirmed it after it was cancelled here', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s, made.id);
    await cancel();
    expect(shown()).toContain('Cancelled');
    change(s, made.id, { status: 'confirmed' });
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE, made.id)] }));
    await settle();
    expect(shown()).toContain('Confirmed');
    expect(buttons()).toEqual(['Cancel meeting']);
  });

  it('says that it was already gone when it went before the press', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s, made.id);
    s.hide(made.id);
    await cancel();
    expect(shown()).toContain('This meeting was already gone.');
    expect(shown()).toContain(NOT_THERE);
  });

  it('shows what stands after a lost answer', async () => {
    const s = createStandIn();
    const made = meeting(s);
    await block(s, made.id);
    s.loseNext('schedule.cancel');
    await cancel();
    expect(shown()).toContain('Cancelled');
    expect(shown()).not.toContain('No answer came');
  });

  it('reads it again before it says that no answer came, and then keeps saying it', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s, made.id);
    s.refuseNext('schedule.cancel', 'INTERNAL_SERVER_ERROR');
    const release = s.holdNext('records.get');
    await cancel();
    expect(dialog()).toBeNull();
    expect(shown()).not.toContain('No answer came');
    await act(async () => release());
    await settle();
    expect(shown()).toContain('No answer came');
    const later = s.holdNext('records.get');
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE, made.id)] }));
    await settle();
    expect(shown()).toContain('No answer came');
    await act(async () => later());
  });

  it('follows a change somebody else made', async () => {
    const s = createStandIn();
    const made = meeting(s);
    const m = await block(s, made.id);
    await s.api.schedule?.cancel({ bookingId: made.id });
    await act(async () => s.feed(m.client, { types: [changed(BOOKING_TYPE, made.id)] }));
    await settle();
    expect(shown()).toContain('Cancelled');
  });
});
