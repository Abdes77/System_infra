// The month `data()` declares: the same bounds as `rangeBounds(monthBounds(today), kind, 'UTC')`
// of the model, for every day of several years (leap years and year ends included).
import { describe, expect, it } from 'vitest';
import { addDays, monthBounds, rangeBounds } from '../../src/blocks/calendar/model.ts';
import { utcMonthBounds } from '../../src/blocks/calendar/month.ts';

describe('utcMonthBounds', () => {
  it('gives the month of a day, as days or as UTC instants', () => {
    expect(utcMonthBounds('2030-02-10', 'date')).toEqual({
      start: '2030-02-01',
      end: '2030-03-01',
    });
    expect(utcMonthBounds('2030-12-31', 'dateTime')).toEqual({
      start: '2030-12-01T00:00:00.000Z',
      end: '2031-01-01T00:00:00.000Z',
    });
  });

  it('equals the model for every day from 2027 to 2032', () => {
    for (let day = '2027-01-01'; day < '2033-01-01'; day = addDays(day, 1)) {
      for (const kind of ['date', 'dateTime'] as const) {
        expect(utcMonthBounds(day, kind), `${day} ${kind}`).toEqual(
          rangeBounds(monthBounds(day), kind, 'UTC'),
        );
      }
    }
  });
});
