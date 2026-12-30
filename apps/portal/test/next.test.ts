// Where a sign-in may lead (QU23.9, spec section 5 point 2): the portal's own pages by an allow-list,
// and nothing else, however it is written.
import { beforeAll, describe, expect, it } from 'vitest';
import { safeNext } from '../src/next';
import { HOSTILE_NEXT } from './hostile-next';

const ID = '0197a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

beforeAll(() => window.history.replaceState(null, '', '/signin'));

describe('safeNext', () => {
  it.each([
    '/',
    '/profile',
    `/p/${ID}`,
    `/p/${ID}?id=${ID}`,
    `/p/${ID}?q=a%20b&back=/p&f=%5B1%5D`,
    `/p/${ID}?q=${'x'.repeat(512 - 42)}`,
  ])('takes %s', (value) => {
    expect(safeNext(value)).toBe(value);
  });

  it('knows at least 30 hostile values', () => {
    expect(new Set(HOSTILE_NEXT).size).toBe(HOSTILE_NEXT.length);
    expect(HOSTILE_NEXT.length).toBeGreaterThanOrEqual(30);
  });

  it.each(HOSTILE_NEXT.map((value) => [String(JSON.stringify(value)).slice(0, 80), value]))(
    'refuses %s',
    (_name, value) => {
      expect(safeNext(value)).toBeUndefined();
    },
  );
});
