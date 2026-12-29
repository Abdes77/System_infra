// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/providers.test.ts (the
// Microsoft cases of the events). Changes: imports; the create-once and paging cases are in
// packages/server/test/schedule/microsoft-calendar.test.ts, where the calls are; cases added for
// tentative answers, an unplaceable event and the helpers.
import { describe, expect, it } from 'vitest';
import { allDayDate, normalizeGraphEvent, utcInstant } from '../src/index.ts';

const timed = {
  start: { dateTime: '2026-11-12T15:00:00.0000000', timeZone: 'UTC' },
  end: { dateTime: '2026-11-12T16:00:00.0000000', timeZone: 'UTC' },
};
const allDay = (from: string, to: string) => ({
  isAllDay: true,
  start: { dateTime: from, timeZone: 'UTC' },
  end: { dateTime: to, timeZone: 'UTC' },
});

describe('Microsoft Graph events', () => {
  it("reads showAs, the owner's response and cancelled events", () => {
    expect(normalizeGraphEvent({ ...timed, showAs: 'busy' }, 'America/Chicago')).toEqual({
      allDay: false,
      start: '2026-11-12T15:00:00.000Z',
      end: '2026-11-12T16:00:00.000Z',
      status: 'busy',
    });
    const status = (over: object) => normalizeGraphEvent({ ...timed, ...over }, 'UTC')?.status;
    expect(status({ showAs: 'oof' })).toBe('busy');
    expect(status({ showAs: 'tentative' })).toBe('tentative');
    expect(status({ showAs: 'free' })).toBe('free');
    expect(status({ showAs: 'workingElsewhere' })).toBe('free');
    expect(status({ showAs: 'busy', responseStatus: { response: 'declined' } })).toBe('free');
    expect(status({ responseStatus: { response: 'tentativelyAccepted' } })).toBe('tentative');
    expect(status({ responseStatus: { response: 'notResponded' } })).toBe('tentative');
    expect(status({ responseStatus: { response: 'organizer' } })).toBe('busy');
    expect(status({ responseStatus: null })).toBe('busy');
    expect(normalizeGraphEvent({ ...timed, isCancelled: true }, 'UTC')).toBeNull();
    expect(normalizeGraphEvent({ start: timed.start }, 'UTC')).toBeNull();
    expect(normalizeGraphEvent({}, 'UTC')).toBeNull();
  });

  it('reads an all-day event at midnight as its date, a shifted one in the given zone', () => {
    expect(
      normalizeGraphEvent(
        {
          ...allDay('2026-11-13T00:00:00.0000000', '2026-11-14T00:00:00.0000000'),
          showAs: 'free',
        },
        'America/Chicago',
      ),
    ).toEqual({ allDay: true, startDate: '2026-11-13', endDate: '2026-11-14', status: 'free' });
    expect(
      normalizeGraphEvent(
        { ...allDay('2026-11-13T06:00:00.0000000', '2026-11-14T06:00:00.0000000'), showAs: 'oof' },
        'America/Chicago',
      ),
    ).toEqual({ allDay: true, startDate: '2026-11-13', endDate: '2026-11-14', status: 'busy' });
    // East of UTC a midnight is the day before in UTC.
    expect(allDayDate('2026-11-12T23:00:00.0000000', 'Europe/Berlin')).toBe('2026-11-13');
  });

  it("writes Graph's times as instants in UTC", () => {
    expect(utcInstant('2026-11-12T14:00:00.0000000')).toBe('2026-11-12T14:00:00.000Z');
    expect(utcInstant('2026-11-12T14:00:00')).toBe('2026-11-12T14:00:00Z');
    expect(utcInstant('2026-11-12T14:00:00+01:00')).toBe('2026-11-12T14:00:00+01:00');
  });
});
