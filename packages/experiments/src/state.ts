// The states of a test and the events between them.
import type { TestEvent, TestState } from './types.ts';

/** Per event: the states it may happen in, and the state it leads to. */
const EVENTS: Readonly<Record<TestEvent, Partial<Record<TestState, TestState>>>> = {
  start: { draft: 'running' },
  decide: { running: 'waits' },
  apply: { running: 'watching', waits: 'watching' },
  decline: { waits: 'ended' },
  finish: { watching: 'ended' },
  return: { watching: 'ended' },
  stop: { running: 'ended', waits: 'ended', watching: 'ended' },
};

/** The state after `event`, or null when `event` cannot happen in `from`. */
export function nextState(from: TestState, event: TestEvent): TestState | null {
  const to = Object.hasOwn(EVENTS, event) ? EVENTS[event] : undefined;
  return to && Object.hasOwn(to, from) ? (to[from] ?? null) : null;
}
