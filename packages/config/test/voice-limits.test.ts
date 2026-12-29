import { describe, expect, it } from 'vitest';
import { VOICE_USER_DAY_SECONDS, voiceDaySecondsOf } from '../src/index.ts';

const KEY = 'voice.user_day_seconds';

describe('voiceDaySecondsOf', () => {
  it('names the key and its default', () => {
    expect(VOICE_USER_DAY_SECONDS).toEqual({ key: KEY, default: 1800 });
    expect(voiceDaySecondsOf({})).toBe(1800);
    expect(voiceDaySecondsOf({ 'rate.user': 5 })).toBe(1800);
  });

  it('takes a raised or lowered value', () => {
    expect(voiceDaySecondsOf({ [KEY]: 7200 })).toBe(7200);
    expect(voiceDaySecondsOf({ [KEY]: 1 })).toBe(1);
  });

  it('a value of 0 allows none', () => {
    expect(voiceDaySecondsOf({ [KEY]: 0 })).toBe(0);
  });

  it.each([-3, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e300, '9', null, true])(
    'a value of %s is no limit value: the default',
    (bad) => {
      expect(voiceDaySecondsOf({ [KEY]: bad } as never)).toBe(1800);
    },
  );

  it('reads only its own key, not an inherited one', () => {
    expect(voiceDaySecondsOf(Object.create({ [KEY]: 7 }) as Record<string, number>)).toBe(1800);
  });
});
