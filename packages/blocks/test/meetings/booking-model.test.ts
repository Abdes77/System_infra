// The pure rules of the booking drawer: days of the business's zone, what is sent, what is missing
// and at which field a refusal stands.
import { describe, expect, it } from 'vitest';
import {
  bookingInput,
  dateOfDay,
  dayOfDate,
  errorsOf,
  freeDays,
  isNotSetUp,
  missingIn,
  prefill,
  sameInput,
  slotsOfDay,
} from '../../src/meetings/booking-model.ts';
import type { MeetingForm, MeetingSlot } from '../../src/meetings.ts';

const slot = (startsAt: string): MeetingSlot => ({ id: startsAt, startsAt, endsAt: startsAt });
const EMPTY: MeetingForm = {
  day: null,
  slotId: null,
  title: '',
  name: '',
  email: '',
  phone: '',
  location: '',
  notes: '',
};
const FILLED: MeetingForm = { ...EMPTY, slotId: 's', title: ' Visit ', name: ' Ada ' };

describe('the days and times', () => {
  it('counts a time on its day in the business zone, across midnight', () => {
    const slots = [slot('2027-01-04T15:30:00.000Z'), slot('2027-01-04T10:00:00.000Z')];
    expect([...freeDays(slots, 'Asia/Tokyo')].sort()).toEqual(['2027-01-04', '2027-01-05']);
    expect(slotsOfDay(slots, 'Asia/Tokyo', '2027-01-05')).toEqual([slots[0]]);
    expect(slotsOfDay(slots, 'UTC', '2027-01-04')).toEqual(slots);
    expect(slotsOfDay(slots, 'UTC', null)).toEqual([]);
  });

  it('counts across a clock change in the business zone', () => {
    // Paris goes to summer time on 28 March 2027: 22:30Z is 23:30 before and 00:30 after it.
    const slots = [slot('2027-03-27T22:30:00.000Z'), slot('2027-03-28T22:30:00.000Z')];
    expect([...freeDays(slots, 'Europe/Paris')]).toEqual(['2027-03-27', '2027-03-29']);
  });

  it('turns a day into the picker date and back, every day of two years', () => {
    for (let n = 0; n < 731; n += 1) {
      const day = new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
      expect(dayOfDate(dateOfDay(day))).toBe(day);
    }
  });
});

describe('the form', () => {
  it('sends trimmed text and leaves out empty fields', () => {
    expect(bookingInput(FILLED)).toEqual({
      slotId: 's',
      title: 'Visit',
      customer: { name: 'Ada' },
    });
    expect(
      bookingInput({
        ...FILLED,
        email: ' a@example.test ',
        phone: '1',
        location: 'Here',
        notes: ' ',
      }),
    ).toEqual({
      slotId: 's',
      title: 'Visit',
      customer: { name: 'Ada', email: 'a@example.test', phone: '1' },
      location: 'Here',
    });
    expect(bookingInput({ ...FILLED, slotId: null })).toBeNull();
  });

  it('knows an unchanged input from a changed one', () => {
    const a = bookingInput(FILLED);
    const b = bookingInput({ ...FILLED, title: 'Visit' });
    const c = bookingInput({ ...FILLED, notes: 'x' });
    if (!a || !b || !c) throw new Error('no input');
    expect(sameInput(a, b)).toBe(true);
    expect(sameInput(a, c)).toBe(false);
  });

  it('asks for a free time, a title and a name', () => {
    expect(missingIn(EMPTY, undefined)).toEqual({
      time: 'required',
      title: 'required',
      name: 'required',
    });
    expect(missingIn({ ...FILLED, name: '  ' }, slot('2027-01-04T09:00:00.000Z'))).toEqual({
      name: 'required',
    });
  });

  it('fills only a form nobody typed in', () => {
    const initial = { title: 'Ada', name: 'Ada', email: '' };
    expect(prefill(EMPTY, initial)).toEqual({ title: 'Ada', name: 'Ada' });
    expect(prefill({ ...EMPTY, notes: 'x' }, initial)).toBeNull();
    expect(prefill({ ...EMPTY, day: '2027-01-04' }, initial)).not.toBeNull();
    expect(prefill(EMPTY, undefined)).toBeNull();
    expect(prefill(EMPTY, {})).toBeNull();
  });
});

describe('a refusal', () => {
  const ids: Record<string, string> = { customer_email: 'f-email', title: 'f-title' };
  const fieldId = (key: string) => ids[key];

  it('puts each issue at its field, by input path or by field id', () => {
    expect(
      errorsOf(
        [
          { path: 'f-email', code: 'invalid_format' },
          { path: 'customer.phone', code: 'too_long' },
          { path: 'title', code: 'required' },
          { path: 'slotId', code: 'schedule_day_full' },
        ],
        fieldId,
      ),
    ).toEqual({
      errors: {
        email: 'invalid_format',
        phone: 'too_long',
        title: 'required',
        time: 'schedule_day_full',
      },
      rest: false,
    });
  });

  it('keeps for the top of the buttons what no field shows', () => {
    expect(errorsOf([{ path: 'f-other', code: 'required' }], fieldId)).toEqual({
      errors: {},
      rest: true,
    });
    expect(errorsOf(undefined, fieldId).rest).toBe(true);
    expect(errorsOf([{ path: 'constructor', code: 'x' }], fieldId).errors).toEqual({});
  });

  it('knows the refusals of a schedule that is not set up', () => {
    expect(isNotSetUp('schedule_not_bound')).toBe(true);
    expect(isNotSetUp('schedule_binding_stale')).toBe(true);
    expect(isNotSetUp('FORBIDDEN')).toBe(false);
    expect(isNotSetUp(undefined)).toBe(false);
  });
});
