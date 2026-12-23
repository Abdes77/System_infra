import { describe, expect, it } from 'vitest';
import { cursorOf, readCursor } from '../src/cursor.ts';
import { expectRefusal } from './refusal.ts';

const STAGES = {
  start: [],
  bc: ['whole'],
  asset: ['id', 'whole', 'whole'],
  name: ['text'],
} as const;

/** The cursor tests; `windowType` is `typeof window` in the environment they are meant for. */
export function registerCursorTests(windowType: string): void {
  describe(`cursors (window: ${windowType})`, () => {
    it('runs in the environment it is meant for', () => {
      expect(typeof window).toBe(windowType);
    });

    it('is text: the stage, then its values', () => {
      expect(cursorOf('start')).toBe('start');
      expect(cursorOf('bc', 2)).toBe('bc:2');
      expect(cursorOf('asset', '7000000000000000001', 3, 0)).toBe('asset:7000000000000000001:3:0');
      expect(cursorOf('name', 'a:b/\u00e5')).toBe('name:a%3Ab%2F%C3%A5');
    });

    it('reads back what it made', () => {
      expect(readCursor(cursorOf('start'), STAGES)).toEqual({ stage: 'start', values: [] });
      expect(readCursor(cursorOf('bc', 9_007_199_254_740_991), STAGES)).toEqual({
        stage: 'bc',
        values: [9_007_199_254_740_991],
      });
      const place = readCursor(cursorOf('asset', '7000000000000000001', 3, 0), STAGES);
      expect(place).toEqual({ stage: 'asset', values: ['7000000000000000001', 3, 0] });
      for (const text of ['', ':', 'a:b%3A', '\u{1F600}', '7', '{{x}}', ' ']) {
        const read = readCursor(cursorOf('name', text), STAGES);
        expect(read).toEqual({ stage: 'name', values: [text] });
      }
    });

    it.each([
      '',
      ':',
      'other',
      'constructor',
      '__proto__',
      'BC:2',
      'bc',
      'bc:',
      'bc:2:3',
      'bc:02',
      'bc:-1',
      'bc:+1',
      'bc:1.5',
      'bc:1e3',
      'bc:abc',
      'bc: 2',
      'bc:2\n',
      'bc:%32',
      'bc:9007199254740993',
      'start:',
      'asset:7000000000000000001:3',
      'asset:x:3:0',
      'name:%',
      'name:%ff',
      'name:a b',
      'name:%c3%a5',
      'name:%61',
      null as never,
      2 as never,
    ])('refuses %j', (cursor) => {
      expectRefusal(() => readCursor(cursor, STAGES), 'cursor', 'cursor');
    });

    it('makes none it could not read back', () => {
      for (const value of [-1, 1.5, Number.NaN, 2 ** 53, '\ud83d', null as never]) {
        expectRefusal(() => cursorOf('bc', value), 'cursor', 'cursor');
      }
      for (const stage of ['', 'a:b', 'a b']) {
        expectRefusal(() => cursorOf(stage), 'cursor', 'cursor');
      }
    });
  });
}
