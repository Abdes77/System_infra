// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/providers.test.ts (the
// Google Calendar cases). Changes: imports; the create-once case is in
// packages/server/test/schedule/google-calendar.test.ts, where the calls are; cases added for a
// tentative answer, a cancelled or unplaceable event and the ids of the platform's own events.
import { describe, expect, it } from 'vitest';
import { googleEventId, isGoogleBookingEvent, normalizeGoogleEvent } from '../src/index.ts';

const BOOKING = '4d6f8b0d-2f4b-4d6f-b8d0-5f7b9d1f3b13';

describe('Google Calendar events', () => {
  const timed = {
    start: { dateTime: '2026-11-12T15:00:00Z' },
    end: { dateTime: '2026-11-12T16:00:00Z' },
  };

  it('reads busy, tentative, free, declined, working-location and all-day events', () => {
    expect(
      normalizeGoogleEvent({
        status: 'confirmed',
        start: { dateTime: '2026-11-12T09:00:00-06:00' },
        end: { dateTime: '2026-11-12T10:00:00-06:00' },
      }),
    ).toEqual({
      allDay: false,
      start: '2026-11-12T09:00:00-06:00',
      end: '2026-11-12T10:00:00-06:00',
      status: 'busy',
    });
    expect(normalizeGoogleEvent({ ...timed, status: 'tentative' })?.status).toBe('tentative');
    expect(normalizeGoogleEvent({ ...timed, transparency: 'transparent' })?.status).toBe('free');
    expect(normalizeGoogleEvent({ ...timed, eventType: 'workingLocation' })?.status).toBe('free');
    expect(
      normalizeGoogleEvent({ ...timed, attendees: [{ self: true, responseStatus: 'declined' }] })
        ?.status,
    ).toBe('free');
    expect(
      normalizeGoogleEvent({ ...timed, attendees: [{ self: true, responseStatus: 'needsAction' }] })
        ?.status,
    ).toBe('tentative');
    expect(normalizeGoogleEvent({ ...timed, status: 'cancelled' })).toBeNull();
    expect(
      normalizeGoogleEvent({
        start: { date: '2026-11-13' },
        end: { date: '2026-11-14' },
        transparency: 'transparent',
      }),
    ).toEqual({ allDay: true, startDate: '2026-11-13', endDate: '2026-11-14', status: 'free' });
  });

  it("only the owner's own answer counts, and an event it cannot place is null", () => {
    const answered = (self: boolean, responseStatus: string) =>
      normalizeGoogleEvent({ ...timed, attendees: [{ self, responseStatus }] })?.status;
    expect(answered(true, 'tentative')).toBe('tentative');
    expect(answered(true, 'accepted')).toBe('busy');
    expect(answered(false, 'declined')).toBe('busy');
    expect(normalizeGoogleEvent({ status: 'confirmed' })).toBeNull();
    expect(normalizeGoogleEvent({ start: timed.start })).toBeNull();
  });

  it('derives a valid, stable event id from the booking id', () => {
    const id = googleEventId(BOOKING);
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(id).toBe(googleEventId(BOOKING.toUpperCase()));
  });

  it("knows the platform's own events by the whole form of that id", () => {
    expect(isGoogleBookingEvent(googleEventId(BOOKING))).toBe(true);
    // Google's own ids: random base32hex text, which can start with the prefix by chance.
    expect(isGoogleBookingEvent('hsrb1k7u3v9c5t0p2q4m6n8abc')).toBe(false);
    expect(isGoogleBookingEvent('7k1u3v9c5t0p2q4m6n8abcdefg')).toBe(false);
    // One instance of a series the owner made of a booked event: its later days are not booked.
    expect(isGoogleBookingEvent(`${googleEventId(BOOKING)}_20261213T150000Z`)).toBe(false);
  });
});
