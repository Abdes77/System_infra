import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareSound } from '../../src/components/code-reader/sound.ts';
import { settle } from './pretend-camera.ts';

afterEach(() => vi.unstubAllGlobals());

function standIn(resume: () => Promise<void> = async () => {}) {
  const made: { lengths: number[]; closed: number; end: () => void; state: string }[] = [];
  vi.stubGlobal(
    'AudioContext',
    class {
      get state() {
        return this.record.state;
      }
      currentTime = 5;
      destination = {};
      record = { lengths: [] as number[], closed: 0, end: () => {}, state: 'running' };
      resume = resume;
      constructor() {
        made.push(this.record);
      }
      async close() {
        this.record.closed += 1;
      }
      createGain = () => ({ gain: { value: 1 }, connect: () => {} });
      createOscillator() {
        const tone = {
          frequency: { value: 0 },
          onended: () => {},
          connect: (to: unknown) => to,
          start: () => {},
          stop: (at: number) => this.record.lengths.push(at - this.currentTime),
        };
        this.record.end = () => tone.onended();
        return tone;
      }
    },
  );
  return made;
}

describe('the short sound', () => {
  it('lasts about 80 ms and is let go after it was heard', async () => {
    const made = standIn();
    const sound = prepareSound();
    await settle();
    sound.play();
    expect(made[0]?.lengths[0]).toBeCloseTo(0.08);
    sound.end();
    expect(made[0]?.closed).toBe(0);
    made[0]?.end();
    expect(made[0]?.closed).toBe(1);
    sound.play();
    expect(made[0]?.lengths).toHaveLength(1);
  });

  it('is let go at once when nothing is heard', async () => {
    const made = standIn();
    prepareSound().end();
    expect(made[0]?.closed).toBe(1);
  });

  it.each(['suspended', 'interrupted'])('does not wait for later when it is %s', async (state) => {
    const made = standIn();
    const sound = prepareSound();
    await settle();
    if (made[0]) made[0].state = state;
    sound.play();
    expect(made[0]?.lengths).toEqual([]);
    sound.end();
    expect(made[0]?.closed).toBe(1);
  });

  it('is silence where the browser has none or does not allow it', async () => {
    const without = prepareSound();
    expect(() => {
      without.play();
      without.end();
    }).not.toThrow();
    const made = standIn(() => Promise.reject(new DOMException('SECRET', 'NotAllowedError')));
    const refused = prepareSound();
    await settle();
    refused.play();
    expect(made[0]?.lengths).toEqual([]);
  });
});
