// @vitest-environment node
// `readLive`, `mayRegister`, `factsHold` and `liveCheckOf` against every case of `live-file.json`.
import { describe, expect, it } from 'vitest';
import {
  factsHold,
  type LiveFile,
  liveCheckOf,
  mayRegister,
  readLive,
} from '../../../../src/advertising/platforms/live-file.ts';
import { liveFileCases } from './facts-cases.ts';

const cases = liveFileCases();

/** Every value that stands in a file, as text; member names are not values. */
function valuesOf(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return [String(value)];
  return Object.values(value).flatMap(valuesOf);
}

const messageOf = (file: unknown): string => {
  try {
    readLive(file);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('the file was not refused');
};

describe('the cases of live-file.json', () => {
  it.each(cases.map((one) => [one.id, one] as const))('%s', (_, one) => {
    const { answer } = one;
    if ('refused' in answer) {
      const message = messageOf(one.file);
      expect(message.startsWith(`live.json: ${answer.refused}: `)).toBe(true);
      const found = valuesOf(one.file).filter(
        (value) => value !== '' && value !== answer.refused && message.includes(value),
      );
      expect(found).toEqual([]);
      return;
    }
    const live = readLive(one.file);
    expect({
      mayRegister: mayRegister(live, { local: one.local }),
      factsHold: factsHold(live, one.wireVersion),
    }).toEqual(answer);
  });
});

const good = {
  apiVersion: 'v27.0',
  checkedOn: '2027-02-20',
  everPassed: true,
  points: { budget_unit: 'confirmed', picture_size: 'confirmed' },
  money: ['budget_unit'],
};

describe('what is read', () => {
  it('is the file, frozen, its points and money too', () => {
    const live = readLive(good);
    expect(live).toEqual(good);
    for (const part of [live, live.points, live.money]) expect(Object.isFrozen(part)).toBe(true);
  });

  it('is a copy: a later change of the value changes nothing', () => {
    const file = structuredClone(good);
    const live = readLive(file);
    file.points.budget_unit = 'open';
    file.money.push('picture_size');
    expect(live).toEqual(good);
  });

  it('never repeats the name of a further member that could be a value', () => {
    const message = messageOf({ ...good, '9876543210': 1 });
    expect(message).toBe('live.json: a further member: is not what it may be');
  });
});

describe('liveCheckOf', () => {
  const states = (points: LiveFile['points'], more: object = {}) =>
    readLive({ ...good, points, ...more });
  const confirmed = { budget_unit: 'confirmed', picture_size: 'confirmed' } as const;

  it.each<[string, LiveFile, string, string, string[]]>([
    ['passed', states(confirmed), 'v27.0', 'passed', []],
    ['never checked', states(confirmed, { checkedOn: null }), 'v27.0', 'never', []],
    [
      'never checked, whatever a point says',
      states({ ...confirmed, picture_size: 'differs' }, { checkedOn: null }),
      'v28.0',
      'never',
      ['picture_size'],
    ],
    [
      'checked, and never passed',
      states({ ...confirmed, picture_size: 'open' }, { everPassed: false }),
      'v27.0',
      'never',
      ['picture_size'],
    ],
    [
      'a point added after it passed',
      states({ ...confirmed, picture_size: 'open' }),
      'v27.0',
      'passed',
      ['picture_size'],
    ],
    [
      'a point that differs wins over an old version',
      states({ budget_unit: 'open', picture_size: 'differs' }),
      'v28.0',
      'differs',
      ['budget_unit', 'picture_size'],
    ],
    ['another version', states(confirmed), 'v28.0', 'live_check_old', []],
  ])('%s', (_, live, version, liveCheck, openPoints) => {
    expect(liveCheckOf(live, version)).toEqual({ liveCheck, openPoints });
  });
});
