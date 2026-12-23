// The tests of `nextState`: every pair of a state and an event.
import { beforeEach, describe, expect, it } from 'vitest';
import { nextState, type TestEvent, type TestState } from '../src/index.ts';

const STATES: readonly TestState[] = ['draft', 'running', 'waits', 'watching', 'ended'];
const EVENTS: readonly TestEvent[] = [
  'start',
  'decide',
  'apply',
  'decline',
  'finish',
  'return',
  'stop',
];
const ALLOWED: Readonly<Record<string, TestState>> = {
  'draft start': 'running',
  'running decide': 'waits',
  'running apply': 'watching',
  'waits apply': 'watching',
  'waits decline': 'ended',
  'watching finish': 'ended',
  'watching return': 'ended',
  'running stop': 'ended',
  'waits stop': 'ended',
  'watching stop': 'ended',
};

export function registerStateTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('nextState', () => {
    it.each(STATES.flatMap((from) => EVENTS.map((event) => [from, event] as const)))(
      '%s, %s',
      (from, event) => {
        expect(nextState(from, event)).toBe(ALLOWED[`${from} ${event}`] ?? null);
      },
    );

    it('gives null for names that are no state or event', () => {
      expect(nextState('toString' as TestState, 'start')).toBeNull();
      expect(nextState('draft', 'constructor' as TestEvent)).toBeNull();
      expect(nextState('__proto__' as TestState, 'stop')).toBeNull();
    });
  });
}
