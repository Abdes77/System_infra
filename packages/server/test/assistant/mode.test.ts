// The assistant's stop for everyone as a process knows it (TAS8S09r, docs/design/part-46.md section
// 3): a value is answered for 5 s without reading, one read runs at a time, a failed read answers
// the last value for less than 5 minutes and then `off`, and whatever goes wrong the answer is a
// mode, never an error. The clock and the reader are the tests' own; the last case reads for real.
import { describe, expect, it } from 'vitest';
import { assistantMode, assistantModeReader } from '../../src/assistant/mode.ts';

const T0 = 1_000_000_000;
const MINUTE = 60_000;

/** A reader whose stored word and failure a test sets, with the number of reads. */
function stored(word: string) {
  const state = { word, fails: false, reads: 0 };
  const read = async () => {
    state.reads += 1;
    if (state.fails) throw new Error('the platform database is away');
    return state.word;
  };
  return { state, mode: assistantModeReader({ read, report: () => {} }) };
}

describe('assistantMode', () => {
  it('answers each of the four words, and off for a word nobody knows', async () => {
    for (const word of ['on', 'ask_always', 'read_only', 'off']) {
      expect(await stored(word).mode(T0), word).toBe(word);
    }
    for (const word of ['paused', '', 'ON', 'undefined', 'constructor']) {
      expect(await stored(word).mode(T0), word).toBe('off');
    }
    const unknown = stored('on');
    expect(await unknown.mode(T0)).toBe('on');
    unknown.state.word = 'paused';
    expect(await unknown.mode(T0 + 5_000)).toBe('off');
  });

  it('reads nothing before it is asked, nothing again at 4.9 s, and again at 5 s', async () => {
    const { state, mode } = stored('on');
    expect(state.reads).toBe(0);
    expect(await mode(T0)).toBe('on');
    state.word = 'off';
    expect(await mode(T0 + 4_900)).toBe('on');
    expect(state.reads).toBe(1);
    expect(await mode(T0 + 5_000)).toBe('off');
    expect(state.reads).toBe(2);
  });

  it('makes one read for ten calls at once', async () => {
    const { state, mode } = stored('ask_always');
    const answers = await Promise.all(Array.from({ length: 10 }, () => mode(T0)));
    expect(answers).toEqual(Array(10).fill('ask_always'));
    expect(state.reads).toBe(1);
  });

  it('answers the last value while reads fail, for less than 5 minutes since it was read', async () => {
    const { state, mode } = stored('on');
    expect(await mode(T0)).toBe('on');
    state.fails = true;
    expect(await mode(T0 + 5_000)).toBe('on');
    expect(await mode(T0 + 5 * MINUTE - 1_000)).toBe('on');
    expect(await mode(T0 + 5 * MINUTE)).toBe('off');
    expect(await mode(T0 + 60 * MINUTE)).toBe('off');
    // A failure is not kept: every one of these calls tried again.
    expect(state.reads).toBe(5);
  });

  it('counts the wait for a failed read, so no value is answered past its 5 minutes', async () => {
    let hangs = false;
    const mode = assistantModeReader({
      read: () => (hangs ? new Promise<string>(() => {}) : Promise.resolve('on')),
      readTimeoutMs: 100,
    });
    expect(await mode(T0)).toBe('on');
    hangs = true;
    // Asked 20 ms before the end, answered about 100 ms later; the second call joins the read.
    const late = T0 + 5 * MINUTE - 20;
    expect(await Promise.all([mode(late), mode(late)])).toEqual(['off', 'off']);
  });

  it('is off when nothing was ever read, also when the reader throws at once', async () => {
    const { state, mode } = stored('on');
    state.fails = true;
    expect(await mode(T0)).toBe('off');
    let reads = 0;
    const broken = assistantModeReader({
      read: () => {
        reads += 1;
        throw new Error('no variable');
      },
    });
    expect(await broken(T0)).toBe('off');
    expect(await broken(T0)).toBe('off');
    expect(reads).toBe(2);
  });

  it('uses a read that works again at once', async () => {
    const { state, mode } = stored('on');
    state.fails = true;
    expect(await mode(T0)).toBe('off');
    state.fails = false;
    expect(await mode(T0)).toBe('on');
    state.fails = true;
    expect(await mode(T0 + 6 * MINUTE)).toBe('off');
    state.fails = false;
    state.word = 'read_only';
    expect(await mode(T0 + 6 * MINUTE + 1)).toBe('read_only');
  });

  it('counts a read that never ends as failed, and reads again on the next call', async () => {
    let word: string | null = 'on';
    let reads = 0;
    const mode = assistantModeReader({
      read: () => {
        reads += 1;
        return word === null ? new Promise<string>(() => {}) : Promise.resolve(word);
      },
      readTimeoutMs: 5,
    });
    expect(await mode(T0)).toBe('on');
    word = null;
    expect(await mode(T0 + 5_000)).toBe('on');
    expect(await mode(T0 + 5 * MINUTE)).toBe('off');
    word = 'on';
    expect(await mode(T0 + 5 * MINUTE)).toBe('on');
    expect(reads).toBe(4);
  });

  it('F-70: a failed read is reported once a minute, with what is answered meanwhile', async () => {
    const reports: string[] = [];
    let fails = false;
    const mode = assistantModeReader({
      read: async () => {
        if (fails) throw new Error('no such function');
        return 'on';
      },
      report: (error, { requestId }) => {
        reports.push(`${requestId}: ${(error as Error).message}`);
        throw new Error('the reporter is away');
      },
    });
    expect(await mode(T0)).toBe('on');
    expect(reports).toEqual([]);
    fails = true;
    for (let i = 0; i < 50; i += 1) expect(await mode(T0 + 5_000 + i * 1_000)).toBe('on');
    const told = (answered: string) =>
      `assistant-mode: the assistant mode was not read, "${answered}" is answered: no such function`;
    expect(reports).toEqual([told('on')]);
    expect(await mode(T0 + 5 * MINUTE)).toBe('off');
    expect(reports).toEqual([told('on'), told('off')]);
  });

  it('does not keep a value for longer because the clock went back', async () => {
    const { state, mode } = stored('on');
    expect(await mode(T0)).toBe('on');
    state.word = 'off';
    expect(await mode(T0 - 60 * MINUTE)).toBe('off');
    state.word = 'on';
    expect(await mode(T0)).toBe('on');
    state.fails = true;
    expect(await mode(T0 - 60 * MINUTE)).toBe('off');
  });

  it('reads the platform’s own switch by default', async () => {
    // Only the form of the answer: another test file may be changing the shared row right now.
    expect(['on', 'ask_always', 'read_only', 'off']).toContain(await assistantMode());
  });
});
