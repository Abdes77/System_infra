// Every way to leave without the microphone being released (TAS3S08), beside those of
// `recorder.test.ts`: a browser that throws where it should answer, tracks that end or appear late, a
// timer that comes late, a page left at each moment, and a caller that is gone before the question is
// answered.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Recording, startRecording } from '../../src/assistant/recorder.ts';
import { deferred } from '../data/helpers.tsx';

class Track extends EventTarget {
  readyState = 'live';
  stop = vi.fn(() => {
    this.readyState = 'ended';
  });
}
class Stream {
  active = true;
  tracks = [new Track()];
  getTracks = () => this.tracks;
}

/** Hands over `end` a moment after its stop. `throws` names the call that fails. */
class Recorder {
  static last: Recorder | undefined;
  static throws: 'supported' | 'new' | 'start' | 'stop' | '' = '';
  static isTypeSupported = () => {
    if (Recorder.throws === 'supported') throw new Error('its own words');
    return true;
  };
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event?: unknown) => void) | null = null;
  constructor() {
    if (Recorder.throws === 'new') throw new Error('its own words');
    Recorder.last = this;
  }
  start() {
    if (Recorder.throws === 'start') throw new Error('its own words');
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    if (Recorder.throws === 'stop') throw new Error('its own words');
    setTimeout(() => {
      this.ondataavailable?.({ data: new Blob(['end']) });
      this.onstop?.();
    }, 1);
  }
}

let streams: Stream[];
let getUserMedia: ReturnType<typeof vi.fn<() => unknown>>;

const leavePage = () => window.dispatchEvent(new Event('pagehide'));
const code = (value: string) =>
  expect.objectContaining({ name: 'RecorderError', code: value, message: `recorder: ${value}` });
/** No track of any stream the browser gave is live. */
const released = () => streams.flatMap((s) => s.tracks).every((t) => t.readyState === 'ended');
const running = async (): Promise<Recording> => {
  const recording = await startRecording();
  expect(released()).toBe(false);
  return recording;
};

beforeEach(() => {
  vi.useFakeTimers();
  streams = [];
  Recorder.last = undefined;
  Recorder.throws = '';
  getUserMedia = vi.fn(async () => {
    const stream = new Stream();
    streams.push(stream);
    return stream;
  });
  vi.stubGlobal('MediaRecorder', Recorder);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
});
afterEach(() => {
  leavePage();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('a browser that throws where it should answer', () => {
  it('at the question: refused as `failed`, and the next start is free', async () => {
    getUserMedia.mockImplementationOnce(() => {
      throw new TypeError('its own words');
    });
    await expect(startRecording()).rejects.toEqual(code('failed'));
    const recording = await running();
    recording.cancel();
    expect(released()).toBe(true);
  });

  it('at the question, as the refusal of a person: `denied`', async () => {
    getUserMedia.mockImplementationOnce(() => {
      throw new DOMException('its own words', 'NotAllowedError');
    });
    await expect(startRecording()).rejects.toEqual(code('denied'));
    await running();
  });

  it.each(['new', 'start'] as const)(
    'at `%s` of the recorder: the microphone is freed',
    async (at) => {
      Recorder.throws = at;
      await expect(startRecording()).rejects.toEqual(code('failed'));
      expect(streams).toHaveLength(1);
      expect(released()).toBe(true);
      Recorder.throws = '';
      await running();
    },
  );

  it('at the stop, however it is stopped: the microphone is freed', async () => {
    Recorder.throws = 'stop';
    const ways: ((r: Recording) => void)[] = [
      (r) => void r.stop().catch(() => {}),
      (r) => r.cancel(),
      leavePage,
      () => vi.advanceTimersByTime(120_000),
      () => Recorder.last?.onerror?.(new Event('error')),
    ];
    for (const leave of ways) {
      const recording = await running();
      leave(recording);
      expect(released()).toBe(true);
      // The outcome comes too, at the latest after the wait for the last part.
      const ended = recording.ended.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(5_000);
      await ended;
    }
  });

  it('when it is asked for its types: nobody is asked for the microphone', async () => {
    Recorder.throws = 'supported';
    await expect(startRecording()).rejects.toBeInstanceOf(Error);
    expect(getUserMedia).not.toHaveBeenCalled();
    Recorder.throws = '';
    await running();
  });
});

describe('the page is left', () => {
  it('at every moment: before the answer, while it runs, after the stop, twice', async () => {
    const late = deferred<Stream>();
    getUserMedia.mockImplementationOnce(() => late.promise);
    const start = startRecording();
    start.catch(() => {});
    leavePage();
    leavePage();
    const stream = new Stream();
    streams.push(stream);
    late.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    await expect(start).rejects.toEqual(code('failed'));
    expect(released()).toBe(true);

    for (const before of [() => {}, (r: Recording) => void r.stop().catch(() => {})]) {
      const recording = await running();
      before(recording);
      leavePage();
      leavePage();
      expect(released()).toBe(true);
      await vi.advanceTimersByTimeAsync(10);
    }
  });

  it('nothing on it keeps recording after it came back', async () => {
    await running();
    leavePage();
    window.dispatchEvent(new Event('pageshow'));
    await vi.advanceTimersByTimeAsync(130_000);
    expect(released()).toBe(true);
    expect(getUserMedia).toHaveBeenCalledOnce();
    const again = await running();
    again.cancel();
    expect(released()).toBe(true);
  });
});

describe('late', () => {
  it('a timer that does not ring: the next part of the sound ends the recording at 120 s', async () => {
    const recording = await running();
    const recorder = Recorder.last as Recorder;
    // The clock goes on, as in a page the browser slows down, and no timer rings.
    const now = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now + 119_000);
    recorder.ondataavailable?.({ data: new Blob(['a']) });
    expect(released()).toBe(false);
    clock.mockReturnValue(now + 121_000);
    recorder.ondataavailable?.({ data: new Blob(['b']) });
    expect(released()).toBe(true);
    clock.mockRestore();
    const stopped = recording.stop();
    await vi.advanceTimersByTimeAsync(10);
    expect(new TextDecoder().decode((await stopped).bytes)).toBe('abend');
  });

  it('a track the stream got meanwhile is stopped as well', async () => {
    const recording = await running();
    streams[0]?.tracks.push(new Track());
    recording.cancel();
    expect(released()).toBe(true);
  });

  it('a caller that is gone before the answer: cancelled as soon as it comes', async () => {
    // How a screen that is closed while the question is open lets go (the page itself stays).
    const late = deferred<Stream>();
    getUserMedia.mockImplementationOnce(() => late.promise);
    const start = startRecording();
    const closed = start.then((recording) => recording.cancel());
    const stream = new Stream();
    streams.push(stream);
    late.resolve(stream);
    await closed;
    expect(released()).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    await running();
  });

  it('events of a recorder that has ended change nothing and start nothing', async () => {
    const recording = await running();
    const recorder = Recorder.last as Recorder;
    const { ondataavailable, onstop, onerror } = recorder;
    recording.cancel();
    ondataavailable?.({ data: new Blob([new Uint8Array(2_000_000)]) });
    onstop?.();
    onerror?.();
    streams[0]?.tracks[0]?.dispatchEvent(new Event('ended'));
    expect(await recording.ended).toBeNull();
    expect(released()).toBe(true);
    expect(getUserMedia).toHaveBeenCalledOnce();
  });
});
