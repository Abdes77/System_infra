// The recorder without a look (track TAS3, autobuild/SPEC.md Q46.78) over a fake `MediaRecorder`,
// fake media devices and fake timers: both types, every error, both limits, and a free microphone
// after every way a recording can end.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Recording } from '../../src/assistant/recorder.ts';
import { startRecording } from '../../src/assistant/recorder.ts';
import { loadRecorder } from '../../src/index.ts';
import { deferred } from '../data/helpers.tsx';

const WEBM = 'audio/webm;codecs=opus';
const MP4 = 'audio/mp4';

/** Counts its listeners, so that a test sees which stay. */
class Counted extends EventTarget {
  listeners = 0;
  override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
    this.listeners++;
    super.addEventListener(...args);
  }
  override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>) {
    this.listeners--;
    super.removeEventListener(...args);
  }
}

class FakeTrack extends Counted {
  stop = vi.fn();
  /** As when the microphone is pulled out: the browser ends the track and says so. */
  endByItself() {
    this.dispatchEvent(new Event('ended'));
  }
}

class FakeStream {
  active = true;
  tracks = [new FakeTrack(), new FakeTrack()];
  getTracks = () => this.tracks;
}

/** As the browsers do it: `stop()` answers later, with the last part and then `stop`. */
class FakeRecorder {
  static supported = [WEBM, MP4];
  static last: FakeRecorder;
  static startThrows = false;
  static isTypeSupported = (type: string) => FakeRecorder.supported.includes(type);

  state = 'inactive';
  mimeType: string;
  lastPart: Blob = new Blob(['end']);
  /** Off: a browser that never answers `stop()`. */
  answers = true;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start = vi.fn((_timeslice?: number) => {
    if (FakeRecorder.startThrows) throw new DOMException('no', 'NotSupportedError');
    this.state = 'recording';
  });
  stop = vi.fn(() => {
    if (this.state === 'inactive') throw new DOMException('no', 'InvalidStateError');
    this.stopByItself();
  });

  readonly stream: FakeStream;
  readonly options: MediaRecorderOptions;

  constructor(stream: FakeStream, options: MediaRecorderOptions) {
    this.stream = stream;
    this.options = options;
    this.mimeType = options.mimeType ?? '';
    FakeRecorder.last = this;
  }

  stopByItself() {
    this.state = 'inactive';
    setTimeout(() => {
      if (!this.answers) return;
      this.part(this.lastPart);
      this.onstop?.();
    }, 1);
  }
  part(data: Blob) {
    this.ondataavailable?.({ data });
  }
}

let stream: FakeStream;
let getUserMedia: ReturnType<typeof vi.fn<(wanted: unknown) => Promise<unknown>>>;
let pagehide: number;

const leavePage = () => window.dispatchEvent(new Event('pagehide'));
const code = (value: string) => expect.objectContaining({ name: 'RecorderError', code: value });
const textOf = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);
/** The answers of a promise so far, so that a test can wait on the fake clock. */
async function settled<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  await vi.advanceTimersByTimeAsync(10);
  return promise;
}

/** The microphone is free: every track stopped, no listener left on the page or a track. */
function expectFree(of: FakeStream = stream) {
  for (const track of of.tracks) {
    expect(track.stop).toHaveBeenCalled();
    expect(track.listeners).toBe(0);
  }
  expect(pagehide).toBe(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  stream = new FakeStream();
  getUserMedia = vi.fn(async () => stream);
  FakeRecorder.supported = [WEBM, MP4];
  FakeRecorder.startThrows = false;
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });

  pagehide = 0;
  const { addEventListener: add, removeEventListener: remove } = window;
  const live = new Set<unknown>();
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: unknown) => {
    if (type === 'pagehide') live.add(listener);
    pagehide = live.size;
    add.call(window, type, listener as EventListener);
  });
  vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, listener: unknown) => {
    if (type === 'pagehide') live.delete(listener);
    pagehide = live.size;
    remove.call(window, type, listener as EventListener);
  });
});

afterEach(() => {
  // Ends what a test left running: the module knows one microphone.
  leavePage();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('recording', () => {
  it('asks for sound only and records WebM with Opus at 32 kbit/s, a part every second', async () => {
    const recording = await startRecording();
    const recorder = FakeRecorder.last;
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true });
    expect(recorder.stream).toBe(stream);
    expect(recorder.options).toEqual({ mimeType: WEBM, audioBitsPerSecond: 32_000 });
    expect(recorder.start).toHaveBeenCalledExactlyOnceWith(1_000);

    recorder.part(new Blob(['one ']));
    recorder.part(new Blob(['two ']));
    await vi.advanceTimersByTimeAsync(2_500);
    const recorded = await settled(recording.stop());
    expect(textOf(recorded.bytes)).toBe('one two end');
    expect(recorded.contentType).toBe('audio/webm');
    expect(recorded.seconds).toBeCloseTo(2.5, 3);
  });

  it('records MP4 where WebM is not supported', async () => {
    FakeRecorder.supported = [MP4];
    const recording = await startRecording();
    expect(FakeRecorder.last.options.mimeType).toBe(MP4);
    // What the browser really writes counts, without its parameters.
    FakeRecorder.last.mimeType = 'audio/mp4; codecs=mp4a.40.2';
    expect((await settled(recording.stop())).contentType).toBe('audio/mp4');
  });

  it('gives the same sound to two stops and to `ended`', async () => {
    const recording = await startRecording();
    const [first, second] = [recording.stop(), recording.stop()];
    const recorded = await settled(first);
    expect(await second).toBe(recorded);
    expect(await recording.ended).toBe(recorded);
    expect(await recording.stop()).toBe(recorded);
    expect(FakeRecorder.last.stop).toHaveBeenCalledOnce();
  });

  it('is loaded by `loadRecorder` of the package', async () => {
    expect((await loadRecorder()).startRecording).toBe(startRecording);
  });
});

describe('limits', () => {
  it('ends by itself at 120 seconds, not before', async () => {
    const recording = await startRecording();
    FakeRecorder.last.part(new Blob(['long ']));
    await vi.advanceTimersByTimeAsync(119_999);
    expect(FakeRecorder.last.stop).not.toHaveBeenCalled();
    expect(stream.tracks[0]?.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expectFree();
    const recorded = await settled(recording.ended);
    expect(textOf(recorded?.bytes)).toBe('long end');
    expect(recorded?.seconds).toBeCloseTo(120, 3);
    expect(await recording.stop()).toBe(recorded);
  });

  it('ends by itself when the parts reach 1,400,000 bytes, not before', async () => {
    const recording = await startRecording();
    FakeRecorder.last.part(new Blob([new Uint8Array(1_399_999)]));
    expect(FakeRecorder.last.stop).not.toHaveBeenCalled();
    FakeRecorder.last.part(new Blob([new Uint8Array(1)]));
    expect(FakeRecorder.last.stop).toHaveBeenCalledOnce();
    expectFree();
    const recorded = await settled(recording.ended);
    expect(recorded?.bytes.length).toBe(1_400_003);
    expect(await recording.stop()).toBe(recorded);
  });
});

describe('the microphone is free at once', () => {
  // The way it ends, and what `ended` then gives: the sound, null or an error's code.
  const ways: [string, (recording: Recording) => void, 'sound' | null | string][] = [
    ['stop', (r) => void r.stop(), 'sound'],
    ['cancel', (r) => r.cancel(), null],
    ['120 seconds', () => vi.advanceTimersByTime(120_000), 'sound'],
    [
      'too many bytes',
      () => FakeRecorder.last.part(new Blob([new Uint8Array(1_400_000)])),
      'sound',
    ],
    ['an error of the recorder', () => FakeRecorder.last.onerror?.(), 'failed'],
    ['pagehide', leavePage, null],
    ['a track that ends by itself', () => stream.tracks[0]?.endByItself(), 'sound'],
    [
      'a track that ends by itself after the recorder did',
      () => {
        FakeRecorder.last.stopByItself();
        stream.tracks[1]?.endByItself();
      },
      'sound',
    ],
    [
      'a recorder that stops by itself',
      () => {
        FakeRecorder.last.stopByItself();
        vi.advanceTimersByTime(1);
      },
      'sound',
    ],
  ];

  it.each(ways)('after %s', async (_way, end, outcome) => {
    const recording = await startRecording();
    for (const track of stream.tracks) expect(track.listeners).toBe(1);
    end(recording);
    // Nothing was awaited since.
    expectFree();
    expect(FakeRecorder.last.state).toBe('inactive');

    if (outcome === 'sound') {
      const recorded = await settled(recording.ended);
      expect(textOf(recorded?.bytes)).toMatch(/end$/);
      expect(await recording.stop()).toBe(recorded);
    } else if (outcome === null) {
      expect(await settled(recording.ended)).toBeNull();
      await expect(recording.stop()).rejects.toEqual(code('empty'));
    } else {
      await expect(settled(recording.ended)).rejects.toEqual(code(outcome));
      await expect(recording.stop()).rejects.toEqual(code(outcome));
    }
    expect(vi.getTimerCount()).toBe(0);

    // The next one may start, and the old one's end does not touch it.
    const before = stream;
    stream = new FakeStream();
    const next = await startRecording();
    recording.cancel();
    before.tracks[0]?.endByItself();
    expect(stream.tracks[0]?.stop).not.toHaveBeenCalled();
    await expect(startRecording()).rejects.toEqual(code('busy'));
    next.cancel();
    expectFree();
  });

  it('also when the recorder throws at its stop', async () => {
    const recording = await startRecording();
    FakeRecorder.last.stop.mockImplementation(() => {
      throw new DOMException('no', 'InvalidStateError');
    });
    recording.cancel();
    expectFree();
    expect(await recording.ended).toBeNull();
  });
});

describe('dropping the sound', () => {
  it('drops it when `cancel` comes while the last part is awaited', async () => {
    const recording = await startRecording();
    const stopped = recording.stop();
    recording.cancel();
    await expect(settled(stopped)).rejects.toEqual(code('empty'));
    expect(await recording.ended).toBeNull();
  });

  it('drops it when `cancel` comes while the parts are read', async () => {
    const recording = await startRecording();
    const stopped = recording.stop();
    vi.advanceTimersByTime(1);
    recording.cancel();
    await expect(settled(stopped)).rejects.toEqual(code('empty'));
    expect(await recording.ended).toBeNull();
  });

  it('keeps what was handed over before a late `cancel`', async () => {
    const recording = await startRecording();
    const recorded = await settled(recording.stop());
    recording.cancel();
    expect(await recording.ended).toBe(recorded);
  });
});

describe('errors', () => {
  it.each([
    ['no MediaRecorder', () => vi.stubGlobal('MediaRecorder', undefined)],
    ['neither type', () => vi.stubGlobal('MediaRecorder', { isTypeSupported: () => false })],
    ['no media devices', () => void Reflect.deleteProperty(navigator, 'mediaDevices')],
  ])('unsupported: %s, and nobody is asked', async (_name, prepare) => {
    prepare();
    await expect(startRecording()).rejects.toEqual(code('unsupported'));
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'no_microphone'],
    ['OverconstrainedError', 'no_microphone'],
    ['NotReadableError', 'failed'],
    ['AbortError', 'failed'],
  ])('%s of the browser is `%s`, and the next start is free', async (name, expected) => {
    getUserMedia.mockRejectedValueOnce(new DOMException('its own words', name));
    const start = startRecording();
    await expect(start).rejects.toEqual(code(expected));
    await expect(start).rejects.toHaveProperty('message', `recorder: ${expected}`);
    expect(pagehide).toBe(0);
    await startRecording();
  });

  it('busy: while one runs, and while its question is open', async () => {
    const first = startRecording();
    await expect(startRecording()).rejects.toEqual(code('busy'));
    const recording = await first;
    await expect(startRecording()).rejects.toEqual(code('busy'));
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(stream.tracks[0]?.stop).not.toHaveBeenCalled();
    recording.cancel();
    await startRecording();
  });

  it('empty: the recorder gave no byte', async () => {
    const recording = await startRecording();
    FakeRecorder.last.lastPart = new Blob([]);
    await expect(settled(recording.stop())).rejects.toEqual(code('empty'));
    await expect(recording.ended).rejects.toEqual(code('empty'));
  });

  it('failed: the recorder does not start, or the stream is dead already', async () => {
    FakeRecorder.startThrows = true;
    await expect(startRecording()).rejects.toEqual(code('failed'));
    expectFree();
    FakeRecorder.startThrows = false;
    stream = new FakeStream();
    stream.active = false;
    await expect(startRecording()).rejects.toEqual(code('failed'));
    expectFree();
    stream = new FakeStream();
    await startRecording();
  });

  it('failed: the recorder never hands over its last part', async () => {
    const recording = await startRecording();
    FakeRecorder.last.answers = false;
    const stopped = recording.stop();
    stopped.catch(() => {});
    expectFree();
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(stopped).rejects.toEqual(code('failed'));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('leaving while the question is open', () => {
  it('stops the tracks that arrive later and records nothing', async () => {
    const late = deferred<FakeStream>();
    getUserMedia.mockReturnValueOnce(late.promise);
    const start = startRecording();
    leavePage();
    await expect(start).rejects.toEqual(code('failed'));
    expect(pagehide).toBe(0);

    // The page came back and records again before the old question is answered.
    const lateStream = new FakeStream();
    const recording = await startRecording();
    const recorder = FakeRecorder.last;
    late.resolve(lateStream);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeRecorder.last).toBe(recorder);
    for (const track of lateStream.tracks) expect(track.stop).toHaveBeenCalledOnce();
    expect(stream.tracks[0]?.stop).not.toHaveBeenCalled();
    await expect(startRecording()).rejects.toEqual(code('busy'));
    recording.cancel();
    expectFree();
  });

  it('stays quiet when the answer is a late no', async () => {
    const late = deferred<FakeStream>();
    getUserMedia.mockReturnValueOnce(late.promise);
    const start = startRecording();
    leavePage();
    await expect(start).rejects.toEqual(code('failed'));
    late.reject(new DOMException('no', 'NotAllowedError'));
    await vi.advanceTimersByTimeAsync(0);
    await startRecording();
  });
});
