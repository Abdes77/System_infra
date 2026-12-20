// The connection's state (T21AS05, docs/design/part-21.md 2.14, Q21.7): request failures, slow
// answers, the probe while offline (15 s, 60 s hidden), the browser's events and `stop()`. A fake
// clock (`vi.useFakeTimers`, `now` = `Date.now`) and a fake `Window` made of `EventTarget`s.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Connection,
  type ConnectionState,
  createConnection,
  RuntimeDataError,
} from '../../src/index.ts';

interface FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState;
}
interface FakeWindow extends EventTarget {
  navigator: { onLine: boolean };
  document: FakeDocument;
}

function fakeWindow(onLine = true): FakeWindow {
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible' as DocumentVisibilityState,
  });
  return Object.assign(new EventTarget(), { navigator: { onLine }, document });
}

/** A probe whose answers the case controls; each call waits until it is answered. */
function controlledProbe() {
  const pending: ((answer: boolean | Error) => void)[] = [];
  const probe = vi.fn(
    () =>
      new Promise<boolean>((resolve, reject) => {
        pending.push((answer) => (answer instanceof Error ? reject(answer) : resolve(answer)));
      }),
  );
  return {
    probe,
    /** Answers the oldest open probe. */
    answer(value: boolean | Error) {
      const next = pending.shift();
      if (!next) throw new Error('no probe is open');
      next(value);
    },
    open: () => pending.length,
  };
}

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

let connection: Connection | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 18, 12, 0, 0));
});
afterEach(() => {
  connection?.stop();
  connection = undefined;
  vi.useRealTimers();
});

function start(probe: () => Promise<boolean>, events?: FakeWindow) {
  const states: ConnectionState[] = [];
  connection = createConnection({
    probe,
    now: Date.now,
    ...(events ? { events: events as unknown as Window } : {}),
  });
  connection.subscribe((s) => states.push(s));
  return { c: connection, states };
}

const networkError = () => new TypeError('Failed to fetch');

describe('the starting state', () => {
  it('starts online without events and when the browser says online', () => {
    expect(start(vi.fn(async () => true)).c.state()).toBe('online');
    connection?.stop();
    expect(
      start(
        vi.fn(async () => true),
        fakeWindow(true),
      ).c.state(),
    ).toBe('online');
  });

  it('starts offline when navigator.onLine is false, and probes after 15 s', async () => {
    const p = controlledProbe();
    const { c, states } = start(p.probe, fakeWindow(false));
    expect(c.state()).toBe('offline');
    await vi.advanceTimersByTimeAsync(14_999);
    expect(p.probe).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(p.probe).toHaveBeenCalledTimes(1);
    p.answer(true);
    await flush();
    expect(c.state()).toBe('online');
    expect(states).toEqual(['online']);
  });
});

describe('request failures', () => {
  it('a request that ended without an answer means offline, a TimeoutError included', () => {
    for (const error of [
      networkError(),
      new DOMException('timeout', 'TimeoutError'),
      new DOMException('aborted', 'AbortError'),
    ]) {
      const { c, states } = start(vi.fn(async () => false));
      c.reportFailure(error);
      expect(c.state()).toBe('offline');
      expect(states).toEqual(['offline']);
      c.stop();
    }
  });

  it('an error answer is an answer and changes nothing', () => {
    const { c, states } = start(vi.fn(async () => false));
    c.reportFailure(new RuntimeDataError('CONFLICT', 'conflict'));
    c.reportFailure(Object.assign(new Error('down'), { status: 503 }));
    c.reportFailure(Object.assign(new Error('x'), { code: 'VALIDATION', status: 400 }));
    expect(c.state()).toBe('online');
    expect(states).toEqual([]);
  });

  it('calls the listeners only when the state changes, and not after unsubscribing', () => {
    const { c, states } = start(vi.fn(async () => false));
    const other = vi.fn();
    const off = c.subscribe(other);
    c.reportFailure(networkError());
    c.reportFailure(networkError());
    expect(states).toEqual(['offline']);
    expect(other).toHaveBeenCalledTimes(1);
    off();
    c.reportAnswer(10);
    expect(states).toEqual(['offline', 'online']);
    expect(other).toHaveBeenCalledTimes(1);
  });
});

describe('slow answers', () => {
  it('three answers in a row over 5 s make it weak; one at or under 5 s makes it online', () => {
    const { c, states } = start(vi.fn(async () => true));
    c.reportAnswer(5_001);
    c.reportAnswer(9_000);
    expect(c.state()).toBe('online');
    c.reportAnswer(5_001);
    expect(c.state()).toBe('weak');
    c.reportAnswer(7_000);
    expect(states).toEqual(['weak']);
    c.reportAnswer(5_000);
    expect(c.state()).toBe('online');
    expect(states).toEqual(['weak', 'online']);
  });

  it('a fast answer in between starts the count again', () => {
    const { c } = start(vi.fn(async () => true));
    c.reportAnswer(6_000);
    c.reportAnswer(6_000);
    c.reportAnswer(100);
    c.reportAnswer(6_000);
    c.reportAnswer(6_000);
    expect(c.state()).toBe('online');
    c.reportAnswer(6_000);
    expect(c.state()).toBe('weak');
  });

  it('an answer while offline means online (an answer came)', () => {
    const { c, states } = start(vi.fn(async () => false));
    c.reportFailure(networkError());
    c.reportAnswer(200);
    expect(c.state()).toBe('online');
    expect(states).toEqual(['offline', 'online']);
  });
});

describe('the probe while offline', () => {
  it('probes every 15 s; false or a throw stays offline; true is online and probing stops', async () => {
    const p = controlledProbe();
    const { c, states } = start(p.probe);
    c.reportFailure(networkError());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(p.probe).toHaveBeenCalledTimes(1);
    p.answer(false);
    await flush();
    expect(c.state()).toBe('offline');
    await vi.advanceTimersByTimeAsync(14_999);
    expect(p.probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(p.probe).toHaveBeenCalledTimes(2);
    p.answer(new Error('no network'));
    await flush();
    expect(c.state()).toBe('offline');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(p.probe).toHaveBeenCalledTimes(3);
    p.answer(true);
    await flush();
    expect(c.state()).toBe('online');
    expect(states).toEqual(['offline', 'online']);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(p.probe).toHaveBeenCalledTimes(3);
  });

  it('probes every 60 s while the document is hidden, and on the 15 s schedule once visible', async () => {
    const win = fakeWindow(true);
    const p = controlledProbe();
    const { c } = start(p.probe, win);
    win.document.visibilityState = 'hidden';
    win.document.dispatchEvent(new Event('visibilitychange'));
    c.reportFailure(networkError());
    await vi.advanceTimersByTimeAsync(59_999);
    expect(p.probe).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(p.probe).toHaveBeenCalledTimes(1);
    p.answer(false);
    await flush();
    await vi.advanceTimersByTimeAsync(10_000);
    win.document.visibilityState = 'visible';
    win.document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(p.probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(p.probe).toHaveBeenCalledTimes(2);
    p.answer(false);
    await flush();
    // Visible long after the last probe: the next one runs at once.
    win.document.visibilityState = 'hidden';
    win.document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.probe).toHaveBeenCalledTimes(2);
    win.document.visibilityState = 'visible';
    win.document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(p.probe).toHaveBeenCalledTimes(3);
  });

  it('a successful probe starts the slow count again', async () => {
    const p = controlledProbe();
    const { c } = start(p.probe);
    c.reportAnswer(6_000);
    c.reportAnswer(6_000);
    c.reportFailure(networkError());
    await vi.advanceTimersByTimeAsync(15_000);
    p.answer(true);
    await flush();
    expect(c.state()).toBe('online');
    c.reportAnswer(6_000);
    c.reportAnswer(6_000);
    expect(c.state()).toBe('online');
    c.reportAnswer(6_000);
    expect(c.state()).toBe('weak');
  });

  it('runs one probe at a time', async () => {
    const win = fakeWindow(true);
    const p = controlledProbe();
    const { c } = start(p.probe, win);
    c.reportFailure(networkError());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(p.open()).toBe(1);
    // The interval passes and two events come while it is open: still one probe.
    await vi.advanceTimersByTimeAsync(60_000);
    win.dispatchEvent(new Event('online'));
    win.dispatchEvent(new Event('online'));
    expect(p.probe).toHaveBeenCalledTimes(1);
    // It fails; the events asked for one more, which runs at once and alone.
    p.answer(false);
    await flush();
    expect(p.probe).toHaveBeenCalledTimes(2);
    expect(p.open()).toBe(1);
    p.answer(true);
    await flush();
    expect(c.state()).toBe('online');
    expect(p.probe).toHaveBeenCalledTimes(2);
  });

  it('does not trust a probe that began before the connection went offline', async () => {
    const win = fakeWindow(true);
    const p = controlledProbe();
    const { c, states } = start(p.probe, win);
    win.dispatchEvent(new Event('online'));
    expect(p.probe).toHaveBeenCalledTimes(1);
    c.reportFailure(networkError());
    p.answer(true);
    await flush();
    expect(c.state()).toBe('offline');
    expect(p.probe).toHaveBeenCalledTimes(2);
    p.answer(true);
    await flush();
    expect(c.state()).toBe('online');
    expect(states).toEqual(['offline', 'online']);
  });
});

describe("the browser's events", () => {
  it('an online event probes at once; navigator.onLine alone does not make it online', async () => {
    const win = fakeWindow(false);
    const p = controlledProbe();
    const { c, states } = start(p.probe, win);
    win.navigator.onLine = true;
    win.dispatchEvent(new Event('online'));
    expect(p.probe).toHaveBeenCalledTimes(1);
    expect(c.state()).toBe('offline');
    p.answer(false);
    await flush();
    expect(c.state()).toBe('offline');
    win.dispatchEvent(new Event('online'));
    p.answer(true);
    await flush();
    expect(c.state()).toBe('online');
    expect(states).toEqual(['online']);
  });

  it('an offline event sets offline first, then probes at once', async () => {
    const win = fakeWindow(true);
    const p = controlledProbe();
    const { c, states } = start(p.probe, win);
    win.dispatchEvent(new Event('offline'));
    expect(c.state()).toBe('offline');
    expect(p.probe).toHaveBeenCalledTimes(1);
    // The browser was wrong: the probe answers and the state is online again.
    p.answer(true);
    await flush();
    expect(c.state()).toBe('online');
    expect(states).toEqual(['offline', 'online']);
  });

  it('a failed probe after an online event while online means offline', async () => {
    const win = fakeWindow(true);
    const p = controlledProbe();
    const { c } = start(p.probe, win);
    win.dispatchEvent(new Event('online'));
    p.answer(false);
    await flush();
    expect(c.state()).toBe('offline');
  });
});

describe('stop()', () => {
  it('removes the timers, the event listeners and the subscribers', async () => {
    const win = fakeWindow(true);
    const p = controlledProbe();
    const { c, states } = start(p.probe, win);
    c.reportFailure(networkError());
    expect(states).toEqual(['offline']);
    c.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    win.dispatchEvent(new Event('online'));
    win.dispatchEvent(new Event('offline'));
    win.document.dispatchEvent(new Event('visibilitychange'));
    c.reportAnswer(10);
    expect(p.probe).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(states).toEqual(['offline']);
    expect(c.state()).toBe('offline');
  });

  it('ignores the answer of a probe that was open when it stopped', async () => {
    const p = controlledProbe();
    const { c, states } = start(p.probe);
    c.reportFailure(networkError());
    await vi.advanceTimersByTimeAsync(15_000);
    c.stop();
    p.answer(true);
    await flush();
    expect(c.state()).toBe('offline');
    expect(states).toEqual(['offline']);
    expect(vi.getTimerCount()).toBe(0);
  });
});
