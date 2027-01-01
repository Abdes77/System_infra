// The pure rules of the block `meetings`: what a row says with fields missing, the days across
// midnight and a clock change, the member's own time and the links made of a customer's data.
import type { RecordRow } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  groupByDay,
  isOver,
  mailHref,
  meetingOf,
  telHref,
} from '../../src/blocks/meetings/upcoming-model.ts';
import { ownTime, timeRange } from '../../src/meetings/zones.ts';

const row = (values: Record<string, string>, ownerId: string | null = 'owner'): RecordRow => ({
  id: 'b1',
  typeId: 't',
  ownerId,
  createdAt: '',
  createdBy: null,
  updatedAt: '',
  updatedBy: null,
  version: 1,
  values,
});
/** Every field is there, each under its key. */
const all = (key: string) => key;
const span = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });

describe('what a booking row says', () => {
  it('reads the fields, and words where it came from', () => {
    const meeting = meetingOf(
      row({ title: 'Visit', status: 'held', source: 'manual', customer_name: 'Ada', notes: '' }),
      all,
    );
    expect(meeting).toMatchObject({
      title: 'Visit',
      status: 'held',
      origin: 'member',
      customer: 'Ada',
      email: null,
      notes: null,
      personId: 'owner',
    });
    expect(meetingOf(row({ source: 'ai' }), all).origin).toBe('ai');
    expect(meetingOf(row({ source: 'calendly' }), all).origin).toBe('calendly');
    expect(meetingOf(row({ source: 'toString', status: 'other' }), all)).toMatchObject({
      origin: null,
      status: null,
    });
  });

  it('leaves out a field the member has not, also when the row holds it', () => {
    const meeting = meetingOf(row({ customer_phone: '+43 1', title: 'Visit' }), (key) =>
      key === 'title' ? key : undefined,
    );
    expect(meeting).toMatchObject({ title: 'Visit', phone: null, personId: null });
  });

  it('names the assignee before the owner', () => {
    expect(meetingOf(row({ assignee: 'u2' }), all).personId).toBe('u2');
    expect(meetingOf(row({}, null), all).personId).toBeNull();
  });
});

describe('the days and times', () => {
  it('groups by the day in the zone, over midnight and the start of summer time', () => {
    const meetings = [
      '2027-03-27T22:30:00.000Z',
      '2027-03-27T23:30:00.000Z',
      '2027-03-28T01:30:00.000Z',
      '2027-03-28T22:30:00.000Z',
    ].map((startsAt) => ({ startsAt }));
    const days = groupByDay(meetings, 'Europe/Paris');
    expect(days.map((d) => [d.day, d.meetings.length])).toEqual([
      ['2027-03-27', 1],
      ['2027-03-28', 2],
      ['2027-03-29', 1],
    ]);
  });

  it('words from and to in the zone, across the clock change', () => {
    const night = span('2027-03-28T00:45:00.000Z', '2027-03-28T01:15:00.000Z');
    expect(timeRange(night, 'Europe/Paris', 'en')).toBe('1:45 AM – 3:15 AM');
    expect(timeRange(span(night.startsAt, ''), 'Europe/Paris', 'en')).toBe('1:45 AM');
  });

  it('names the date of an end 24 hours or more after the start', () => {
    const start = '2027-01-05T09:00:00.000Z';
    expect(timeRange(span(start, '2027-01-07T17:00:00.000Z'), 'UTC', 'en')).toBe(
      '9:00 AM – Thu, Jan 7, 5:00 PM',
    );
    // Over one midnight the times say it.
    expect(timeRange(span(start, '2027-01-06T08:00:00.000Z'), 'UTC', 'en')).toBe(
      '9:00 AM – 8:00 AM',
    );
  });

  it('knows when a meeting is over, also from the six decimals of the record store', () => {
    const now = Date.parse('2027-01-05T10:00:00.000Z');
    expect(isOver({ endsAt: '2027-01-05T10:00:00.000000Z' }, now)).toBe(true);
    expect(isOver({ endsAt: '2027-01-05T10:00:01.000000Z' }, now)).toBe(false);
    expect(isOver({ endsAt: '' }, now)).toBe(false);
  });

  it("says the member's time only where it differs, with the date where the day does", () => {
    const meeting = span('2027-01-05T00:30:00.000Z', '2027-01-05T01:00:00.000Z');
    expect(ownTime(meeting, 'UTC', 'Africa/Abidjan', 'en')).toBeNull();
    expect(ownTime(meeting, 'UTC', 'Europe/Paris', 'en')).toBe('1:30 AM – 2:00 AM');
    expect(ownTime(meeting, 'UTC', 'America/New_York', 'en')).toBe('Mon, Jan 4, 7:30 PM – 8:00 PM');
  });
});

describe('the links of a customer', () => {
  it('make one address that can add nothing to the message', () => {
    expect(mailHref('ada@example.test')).toBe('mailto:ada@example.test');
    expect(mailHref('a?bcc=x&body=y@example.test')).toBe(
      'mailto:a%3Fbcc%3Dx%26body%3Dy@example.test',
    );
    expect(mailHref('a@b.test, c@d.test')).toBeNull();
    expect(mailHref('javascript:alert(1)')).toBeNull();
  });

  it('dial digits only', () => {
    expect(telHref('+43 (1) 234-5#')).toBe('tel:+4312345%23');
    expect(telHref('call me')).toBeNull();
  });
});
