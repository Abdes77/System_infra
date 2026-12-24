// The booking drawer (TUI17, QU17.18) over the real data layer and the stand-in: the block
// `meetings` draws the button, the drawer books one meeting per press and keeps what was typed.
// happy-dom moves no focus on Tab and sends no click for Enter: the keyboard test walks the tab
// order itself and activates the focused element.
import { type PageScope, useMeetings } from '@erp/blocks';
import { I18nextProvider } from '@erp/i18n';
import { toast } from '@erp/ui';
import { focusManager } from '@tanstack/react-query';
import { act, createElement, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingDrawer } from '../../../blocks/src/meetings/BookingDrawer.tsx';
import type { BookingInitial } from '../../../blocks/src/meetings/booking-model.ts';
import { createRuntimeQueryClient, RuntimeDataProvider } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';
import {
  type Access,
  i18n,
  type MountedBlock,
  mountBlock,
  templateRecordTypes,
} from '../mount-block.tsx';
import { ALL_FEATURES, bookingField, createStandIn, type StandIn } from './stand-in.ts';

const MONDAY = '2027-01-04';
const nine = (day: string) => `slot-${day}T09:00:00.000Z`;

const mounted: { unmount(): Promise<void> }[] = [];
let toasted: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse(`${MONDAY}T08:00:00.000Z`) });
  toasted = vi.spyOn(toast, 'success');
});
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount();
  document.body.innerHTML = '';
  focusManager.setFocused(undefined);
  toasted.mockRestore();
  vi.useRealTimers();
});

// ---------- the page ----------

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await flush();
};

async function block(s: StandIn, access?: Access): Promise<MountedBlock> {
  const m = await mountBlock({
    type: 'meetings',
    settings: {},
    api: s.api,
    features: ALL_FEATURES,
    ...(access ? { access } : {}),
  });
  mounted.push(m);
  await settle();
  return m;
}

const drawer = () => document.querySelector<HTMLElement>('[data-slot="booking-drawer"]');
const text = () => drawer()?.textContent ?? '';
const buttons = (within: ParentNode = document) => [...within.querySelectorAll('button')];
const named = (name: string, within: ParentNode = document) =>
  buttons(within).find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
function button(name: string, within: ParentNode = document): HTMLButtonElement {
  const found = named(name, within);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function press(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}
const openButton = () =>
  button('Book a meeting', document.querySelector('[data-slot="meetings-block"]') as HTMLElement);

async function openDrawer(s: StandIn, access?: Access) {
  const m = await block(s, access);
  await press(openButton());
  if (!drawer()) throw new Error('the drawer did not open');
  return m;
}

const dayButton = (day: string): HTMLButtonElement => {
  const found = drawer()?.querySelector<HTMLButtonElement>(`[data-day="${day}"] button`);
  if (!found) throw new Error(`no day ${day}`);
  return found;
};
const enabledDays = () =>
  [...(drawer()?.querySelectorAll('[data-day]') ?? [])]
    .filter((cell) => cell.querySelector('button:not([disabled])'))
    .map((cell) => cell.getAttribute('data-day'));
const radios = () => [...(drawer()?.querySelectorAll<HTMLInputElement>('[type="radio"]') ?? [])];
const radioText = (radio: HTMLInputElement) => radio.parentElement?.textContent ?? '';
const chosen = () => radios().find((r) => r.checked);
async function pickTime(time: string) {
  const radio = radios().find((r) => radioText(r).startsWith(time));
  if (!radio) throw new Error(`no time ${time} in: ${radios().map(radioText).join(', ')}`);
  await press(radio);
}

type Field = 'title' | 'name' | 'email' | 'phone' | 'location' | 'notes';
function field(name: Field): HTMLInputElement | HTMLTextAreaElement {
  const found = drawer()?.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
}
/** As typing does: the value set past React's own setter, then the event. */
async function write(name: Field, value: string) {
  const input = field(name);
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const errorOf = (name: Field): string | null => {
  const id = field(name).getAttribute('aria-describedby');
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
};
const submit = () => drawer()?.querySelector<HTMLButtonElement>('[type="submit"]') as HTMLElement;

/** A day, a time, a title and a name. */
async function fill(day = MONDAY, time = '9:00 AM') {
  await press(dayButton(day));
  await pickTime(time);
  await write('title', 'Site visit');
  await write('name', 'Ada Lovelace');
}
const books = (s: StandIn) => s.inputs<Record<string, unknown>>('schedule.book');
const ids = (s: StandIn) => books(s).map((input) => input.commandId);
/** Lets the repeats of an unanswered booking pass. */
const repeats = async () => {
  for (let i = 0; i < 5; i += 1) await tick(500);
  await settle();
};
function loseBooking(s: StandIn) {
  for (let i = 0; i < 3; i += 1) s.loseNext('schedule.book');
}

// ---------- the drawer on its own, as a lead opens it (S16) ----------

async function alone(s: StandIn, initial: BookingInitial) {
  const booked: string[] = [];
  const page: PageScope = {
    pageId: 'page',
    scope: { user: { id: null }, now: '', page: {}, vars: {} },
    recordTypes: templateRecordTypes(),
    setVariable() {},
  };
  let setOpen: (open: boolean) => void = () => {};
  function Probe() {
    const [open, set] = useState(true);
    setOpen = set;
    if (!useMeetings()) return null;
    return createElement(BookingDrawer, {
      open,
      onOpenChange: set,
      formKey: 'lead-1',
      initial,
      onBooked: (row) => booked.push(row.id),
    });
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(I18nextProvider, {
        i18n,
        children: createElement(RuntimeDataProvider, {
          api: s.api,
          queryClient: createRuntimeQueryClient(),
          extension: { usePageScope: () => page },
          children: createElement(Suspense, { children: createElement(Probe) }),
        }),
      }),
    );
  });
  mounted.push({ unmount: async () => act(async () => root.unmount()) });
  await settle();
  await settle();
  return {
    booked,
    async open(value: boolean) {
      await act(async () => setOpen(value));
      await settle();
    },
  };
}

// ---------- the tests ----------

describe('booking a meeting', () => {
  it('books the chosen day and time with what was typed, once', async () => {
    const s = createStandIn();
    await openDrawer(s);
    expect(document.querySelector('[data-slot="sheet-title"]')?.textContent).toBe('Book a meeting');
    expect(radios()).toHaveLength(0);
    await press(dayButton('2027-01-05'));
    expect(radios().map(radioText)).toEqual(['9:00 AM', '10:00 AM', '3:00 PM']);
    await pickTime('10:00 AM');
    await write('title', ' Site visit ');
    await write('name', 'Ada Lovelace');
    await write('email', 'ada@example.test');
    await write('phone', '+43 1 234');
    await write('location', 'At the office');
    await write('notes', 'Bring the plans');
    await press(submit());

    expect(books(s)).toEqual([
      {
        slotId: 'slot-2027-01-05T10:00:00.000Z',
        title: 'Site visit',
        customer: { name: 'Ada Lovelace', email: 'ada@example.test', phone: '+43 1 234' },
        location: 'At the office',
        notes: 'Bring the plans',
        commandId: expect.any(String),
      },
    ]);
    expect(s.bookings()).toHaveLength(1);
    expect(drawer()).toBeNull();
    expect(toasted).toHaveBeenCalledWith('Booked for Tuesday, January 5 at 10:00 AM.');
    expect(document.activeElement).toBe(openButton());

    // The form is empty for the next meeting.
    await press(openButton());
    expect(field('title').value).toBe('');
    expect(field('notes').value).toBe('');
    expect(chosen()).toBeUndefined();
  });

  it('enables only the days with a free time, month by month', async () => {
    const s = createStandIn();
    s.closeDays('2027-01-06', '2027-01-07');
    await openDrawer(s);
    const january = enabledDays();
    expect(january[0]).toBe(MONDAY);
    expect(january).toContain('2027-01-05');
    expect(january).not.toContain('2027-01-06');
    expect(january).not.toContain('2027-01-07');
    expect(january).not.toContain('2027-01-03');
    expect(january.at(-1)).toBe('2027-01-31');
    expect(button('Previous month').getAttribute('aria-disabled')).toBe('true');

    await press(button('Next month'));
    // The spans up to the end of February: the whole month is there.
    expect(enabledDays()).toHaveLength(28);
    await press(button('Next month'));
    expect(enabledDays()).toHaveLength(31);
  });

  it('finds the next free time two spans ahead and is busy while it looks', async () => {
    const s = createStandIn();
    s.closeDays(MONDAY, '2027-03-15');
    await openDrawer(s);
    expect(enabledDays()).toEqual([]);
    const answer = s.holdNext('schedule.slots');
    await press(button('Next free time'));
    expect(button('Next free time').getAttribute('aria-busy')).toBe('true');
    const asked = s.count('schedule.slots');
    await press(button('Next free time'));
    expect(s.count('schedule.slots')).toBe(asked);
    await act(async () => answer());
    await settle();
    await settle();

    expect(button('Next free time').getAttribute('aria-busy')).toBe('false');
    expect(drawer()?.querySelector('[data-selected="true"]')?.getAttribute('data-day')).toBe(
      '2027-03-16',
    );
    expect(radioText(chosen() as HTMLInputElement)).toBe('9:00 AM');
    expect(text()).not.toContain('No free time');
  });

  it('says that there is no free time in the coming months', async () => {
    const s = createStandIn({ maxDaysAhead: -1 });
    await openDrawer(s);
    await press(button('Next free time'));
    await settle();
    expect(text()).toContain('No free time in the coming months.');
    expect(button('Next free time').getAttribute('aria-busy')).toBe('false');
  });
});

describe('the time zones', () => {
  const member = Intl.DateTimeFormat().resolvedOptions().timeZone;

  it("names the business zone and says no second time when it is the member's", async () => {
    const s = createStandIn({ timeZone: member });
    await openDrawer(s);
    expect(document.querySelector('[data-slot="sheet-description"]')?.textContent).toMatch(
      /^Times are in .+\.$/,
    );
    await press(dayButton('2027-01-05'));
    expect(radios()).not.toHaveLength(0);
    expect(text()).not.toContain('your time');
  });

  it("puts the member's time beside, on the business's day", async () => {
    // 00:30 and 14:00 in Tokyo; the member is in UTC.
    expect(member).toBe('UTC');
    const s = createStandIn({ timeZone: 'Asia/Tokyo', times: ['00:30', '14:00'] });
    s.closeDays('2027-01-04', '2027-01-05');
    await openDrawer(s);
    expect(text()).toContain('Times are in Japan Standard Time.');
    expect(enabledDays()[0]).toBe('2027-01-06');
    await press(dayButton('2027-01-06'));
    expect(radios().map(radioText)).toEqual([
      // 15:30 of the day before for the member.
      '12:30 AMTue, Jan 5, 3:30 PM your time',
      '2:00 PM5:00 AM your time',
    ]);
  });
});

describe('a time that is not free any more', () => {
  it('keeps what was typed, and another time is booked', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    s.takeDuringNextBook();
    await press(submit());

    expect(text()).toContain('Somebody else just took this time. Choose another.');
    expect(chosen()).toBeUndefined();
    expect(radios().map(radioText)).toEqual(['10:00 AM', '3:00 PM']);
    expect(field('title').value).toBe('Site visit');
    expect(field('name').value).toBe('Ada Lovelace');
    expect(document.activeElement?.tagName).toBe('FIELDSET');

    await pickTime('10:00 AM');
    expect(text()).not.toContain('Somebody else');
    await press(submit());
    expect(drawer()).toBeNull();
    expect(books(s).map((b) => b.slotId)).toEqual([nine(MONDAY), `slot-${MONDAY}T10:00:00.000Z`]);
    expect(new Set(ids(s)).size).toBe(2);
    expect(s.bookings().filter((b) => b.ownerId === 'u1')).toHaveLength(1);
  });

  it('reads the free times again when the time was taken before the press', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    s.takeSlot(nine(MONDAY));
    await press(submit());
    expect(text()).toContain('This time is not free anymore. Choose another.');
    expect(radios().map(radioText)).toEqual(['10:00 AM', '3:00 PM']);
    expect(field('name').value).toBe('Ada Lovelace');
  });

  it('says that the day is full', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    s.invalidNext('schedule.book', 'slotId', 'schedule_day_full');
    await press(submit());
    expect(text()).toContain('This day is full. Choose another day.');
    expect(chosen()).toBeUndefined();
    expect(field('title').value).toBe('Site visit');
  });
});

describe('refusals', () => {
  it('puts a refused e-mail at its field, with the focus there', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    await write('email', 'ada');
    s.invalidNext('schedule.book', bookingField('customer_email'), 'invalid_format');
    await press(submit());

    expect(field('email').getAttribute('aria-invalid')).toBe('true');
    expect(errorOf('email')).toBe('This does not have the right form. Correct it.');
    expect(document.activeElement).toBe(field('email'));
    expect(drawer()?.querySelector('[data-slot="alert"]')).toBeNull();
    expect(chosen()).toBeDefined();

    await write('email', 'ada@example.test');
    expect(field('email').getAttribute('aria-invalid')).toBe('false');
    await press(submit());
    expect(drawer()).toBeNull();
    expect(new Set(ids(s)).size).toBe(2);
  });

  it('asks for a time, a title and a name before anything is sent', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await press(submit());
    expect(s.count('schedule.book')).toBe(0);
    expect(errorOf('title')).toBe('Fill this in.');
    expect(errorOf('name')).toBe('Fill this in.');
    expect(drawer()?.querySelector('fieldset')?.textContent).toBe('TimeChoose a day and a time.');
    expect(document.activeElement?.tagName).toBe('FIELDSET');
  });

  it('says a missing right and an unnamed field above the buttons', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    s.rights.book = false;
    await press(submit());
    expect(drawer()?.querySelector('[data-slot="alert"]')?.textContent).toBe(
      'You may not book meetings. Ask an administrator.',
    );
    s.invalidNext('schedule.book', 'another-field', 'required');
    await press(submit());
    expect(drawer()?.querySelector('[data-slot="alert"]')?.textContent).toBe('Fill this in.');
    expect(field('title').value).toBe('Site visit');
  });

  it('shows that meetings are not set up', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    s.unbind();
    await press(submit());
    expect(text()).toContain('Meetings are not set up yet. Ask an administrator.');
    expect(drawer()?.querySelector('form')).toBeNull();

    // Set up meanwhile: the drawer shows the form again, with what was typed.
    s.unbind(false);
    await press(button('Close', drawer() as HTMLElement));
    await press(openButton());
    expect(field('title').value).toBe('Site visit');
  });

  it('keeps the form when the free times fail, and reads them again', async () => {
    const s = createStandIn();
    const m = await block(s);
    expect(m.host.querySelector('[data-state="ready"]')).not.toBeNull();
    s.refuseNext('schedule.slots', 'INTERNAL_SERVER_ERROR');
    await press(openButton());
    for (let i = 0; i < 20 && !text().includes('could not be loaded'); i += 1) await tick(1000);
    expect(text()).toContain('Free times could not be loaded.');
    await write('title', 'Site visit');
    await press(button('Try again', drawer() as HTMLElement));
    await settle();
    expect(text()).not.toContain('could not be loaded');
    expect(enabledDays()).toContain(MONDAY);
    expect(field('title').value).toBe('Site visit');
  });
});

describe('no answer', () => {
  it('says it is not known, and "Try again" books once with the same id', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    loseBooking(s);
    await press(submit());
    await repeats();
    expect(text()).toContain('It is not known whether this was booked.');
    expect(text()).not.toContain('Look at the list');
    expect(submit().textContent).toBe('Try again');

    // Closing and opening changes nothing about it.
    await press(button('Close', drawer() as HTMLElement));
    await press(openButton());
    await settle();
    expect(text()).toContain('It is not known whether this was booked.');
    expect(submit().textContent).toBe('Try again');

    await press(submit());
    expect(drawer()).toBeNull();
    expect(books(s)).toHaveLength(4);
    expect(new Set(ids(s)).size).toBe(1);
    expect(s.bookings()).toHaveLength(1);
  });

  it('makes a changed input a new booking and says to look at the list first', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    loseBooking(s);
    await press(submit());
    await repeats();
    await write('notes', 'x');
    expect(text()).toContain('Look at the list of meetings before you book again.');
    expect(submit().textContent).toBe('Book');
    await write('notes', '');
    expect(submit().textContent).toBe('Try again');
    // A press that is stopped at the form forgets nothing of the unanswered one.
    await write('title', '');
    await press(submit());
    expect(errorOf('title')).toBe('Fill this in.');
    expect(text()).toContain('Look at the list of meetings before you book again.');
    await write('title', 'Site visit');
    expect(submit().textContent).toBe('Try again');
  });

  it('books once on a double click', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill();
    const answer = s.holdNext('schedule.book');
    await act(async () => {
      submit().click();
      submit().click();
    });
    await press(submit());
    expect(submit().getAttribute('aria-busy')).toBe('true');
    expect(s.count('schedule.book')).toBe(1);
    await act(async () => answer());
    await settle();
    expect(drawer()).toBeNull();
    expect(s.count('schedule.book')).toBe(1);
  });
});

describe('the kept form and the rights', () => {
  it('keeps the day, the time and what was typed while closed, and reads nothing', async () => {
    const s = createStandIn();
    await openDrawer(s);
    await fill('2027-01-05', '3:00 PM');
    await write('notes', 'Bring the plans');
    await press(button('Close', drawer() as HTMLElement));
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(openButton());
    s.forget();
    await tick(60_000);
    expect(s.count('schedule.slots')).toBe(0);

    await press(openButton());
    await settle();
    expect(radioText(chosen() as HTMLInputElement)).toBe('3:00 PM');
    expect(field('title').value).toBe('Site visit');
    expect(field('notes').value).toBe('Bring the plans');
  });

  it('fills an untouched form from what it is given, and tells the booked row', async () => {
    const s = createStandIn();
    const drawn = await alone(s, { title: 'Ada', name: 'Ada', email: 'ada@example.test' });
    expect(field('title').value).toBe('Ada');
    expect(field('email').value).toBe('ada@example.test');
    await write('name', '');
    await drawn.open(false);
    await drawn.open(true);
    expect(field('name').value).toBe('');
    await write('name', 'Ada Lovelace');
    await press(dayButton(MONDAY));
    await pickTime('9:00 AM');
    await press(submit());
    expect(drawn.booked).toEqual([s.bookings()[0]?.id]);
  });

  it('offers no button without the create right, and says why', async () => {
    const s = createStandIn();
    const m = await block(s, { schedule_booking: { create: { allow: false } } });
    expect(m.host.querySelector('button')).toBeNull();
    expect(m.host.textContent).toBe('You may not book meetings. Ask an administrator.');
    expect(drawer()).toBeNull();
  });

  it('shows no button to a member who may not see meetings, or before they are set up', async () => {
    const s = createStandIn();
    const hidden = await block(s, { schedule_booking: false });
    expect(hidden.host.textContent).toBe('You may not see meetings. Ask an administrator.');
    const unset = createStandIn();
    unset.unbind();
    const m = await block(unset);
    await settle();
    expect(m.host.textContent).toBe('Meetings are not set up yet. Ask an administrator.');
    expect(m.host.querySelector('button')).toBeNull();
  });
});

describe('by keyboard', () => {
  const tabOrder = (within: ParentNode) =>
    [...within.querySelectorAll<HTMLElement>('button, input, textarea, [tabindex]')].filter(
      (el) => el.getAttribute('tabindex') !== '-1' && !el.hasAttribute('disabled'),
    );
  /** Tabs on from the focused element until `is`. */
  async function tabTo(is: (el: HTMLElement) => boolean): Promise<HTMLElement> {
    const order = tabOrder(drawer() as HTMLElement);
    const from = order.indexOf(document.activeElement as HTMLElement);
    const found = order.slice(from + 1).find(is);
    if (!found) throw new Error('not reached by Tab');
    await act(async () => found.focus());
    return found;
  }
  async function key(name: string) {
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
      );
    });
    await settle();
  }
  /** Enter or Space on a button or a radio: the click the browser sends. */
  const activate = () => press(document.activeElement as HTMLElement);
  const focusedDay = () =>
    document.activeElement?.closest('[data-day]')?.getAttribute('data-day') ?? null;

  it('goes from the button to a booked meeting', async () => {
    const s = createStandIn();
    s.closeDays('2027-01-05', '2027-01-05');
    await block(s);
    await act(async () => openButton().focus());
    await activate();
    expect(drawer()?.contains(document.activeElement)).toBe(true);

    await tabTo((el) => el.closest('[data-day]') !== null);
    expect(focusedDay()).toBe(MONDAY);
    await key('ArrowRight');
    // The closed day is passed over.
    expect(focusedDay()).toBe('2027-01-06');
    await key('ArrowDown');
    expect(focusedDay()).toBe('2027-01-13');
    await activate();

    const radio = await tabTo((el) => el.getAttribute('type') === 'radio');
    // One group: the arrow keys of the browser move inside it.
    expect(new Set(radios().map((r) => r.name)).size).toBe(1);
    await activate();
    expect(chosen()).toBe(radio);

    await tabTo((el) => el.getAttribute('name') === 'title');
    await write('title', 'Site visit');
    await tabTo((el) => el.getAttribute('name') === 'name');
    await write('name', 'Ada');
    for (const name of ['email', 'phone', 'location', 'notes']) {
      await tabTo((el) => el.getAttribute('name') === name);
    }
    await tabTo((el) => el.getAttribute('type') === 'submit');
    await activate();
    expect(drawer()).toBeNull();
    expect(books(s).map((b) => b.slotId)).toEqual([nine('2027-01-13')]);
    expect(document.activeElement).toBe(openButton());
  });

  it('closes with Escape and gives the focus back', async () => {
    const s = createStandIn();
    await block(s);
    await act(async () => openButton().focus());
    await activate();
    await key('Escape');
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(openButton());
  });
});
