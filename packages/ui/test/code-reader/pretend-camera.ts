// A pretended camera, clock and page for the tests of the code reader. Everything is counted: how
// often a track was stopped, which listeners and timers are left. The stand-ins do what a browser
// does where a test could prove nothing otherwise: `track.stop()` says nothing, a picture that is
// taken away refuses its pending `play()`, a closed frame is dead, a video without a picture gives
// no frame, and the two clocks can be moved apart.
import { expect, vi } from 'vitest';
import type { CameraTime } from '../../src/components/code-reader/camera.ts';
import type {
  CodeDetector,
  DetectOptions,
  FoundCode,
} from '../../src/components/code-reader/types.ts';

/** Everything a test made, for `expectNothingLeft`. */
const made = {
  targets: [] as Counted[],
  tracks: [] as PretendTrack[],
  frames: [] as PretendFrame[],
  videos: [] as PretendVideo[],
  times: [] as PretendTime[],
  onPage: [] as string[],
  rejected: [] as unknown[],
  written: [] as unknown[],
};
// Of Node, which the types of this package do not know; the real timer, whatever a test pretends.
const { process, setImmediate } = globalThis as unknown as {
  process: Record<'on' | 'off', (event: string, act: (reason: unknown) => void) => void>;
  setImmediate(act: (value?: unknown) => void): void;
};
const keepRejected = (reason: unknown) => made.rejected.push(reason);

/** Before each test of the loop: begins to count anew. */
export function watch() {
  for (const list of Object.values(made)) list.length = 0;
  process.off('unhandledRejection', keepRejected);
  process.on('unhandledRejection', keepRejected);
  // Of the real page only what the camera listens to; React and the dialog have their own.
  for (const target of [document, window]) {
    const { addEventListener: add, removeEventListener: remove } = target;
    const counts = (type: string) => type === 'visibilitychange' || type === 'pagehide';
    vi.spyOn(target, 'addEventListener').mockImplementation((...all: unknown[]) => {
      if (counts(String(all[0]))) made.onPage.push(String(all[0]));
      return Reflect.apply(add, target, all);
    });
    vi.spyOn(target, 'removeEventListener').mockImplementation((...all: unknown[]) => {
      const at = made.onPage.indexOf(String(all[0]));
      if (counts(String(all[0])) && at >= 0) made.onPage.splice(at, 1);
      return Reflect.apply(remove, target, all);
    });
  }
}

/** Whatever is written to the console from here on is a fault of the test. */
export function watchConsole() {
  for (const way of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, way).mockImplementation((...all) => made.written.push(all));
  }
}

/** After each test of the loop, when its camera was let go. */
export async function expectNothingLeft() {
  // The next turn: only then a rejection counts as one nobody heard.
  await new Promise((resolve) => setImmediate(resolve));
  process.off('unhandledRejection', keepRejected);
  expect({
    liveTracks: made.tracks.filter((one) => one.readyState !== 'ended').map((one) => one.deviceId),
    openFrames: made.frames.filter((one) => one.closed === 0).length,
    timers: made.times.reduce((sum, one) => sum + one.timers.size, 0),
    listeners: made.targets.reduce((sum, one) => sum + one.listeners, 0),
    asked: made.videos.reduce((sum, one) => sum + one.asked.size, 0),
    onPage: made.onPage,
    rejected: made.rejected,
    written: made.written,
  }).toEqual({
    liveTracks: [],
    openFrames: 0,
    timers: 0,
    listeners: 0,
    asked: 0,
    onPage: [],
    rejected: [],
    written: [],
  });
}

/** An `EventTarget` that knows how many listeners it has. */
export class Counted extends EventTarget {
  listeners = 0;
  constructor() {
    super();
    made.targets.push(this);
  }
  override addEventListener(...all: Parameters<EventTarget['addEventListener']>) {
    this.listeners += 1;
    super.addEventListener(...all);
  }
  override removeEventListener(...all: Parameters<EventTarget['removeEventListener']>) {
    this.listeners -= 1;
    super.removeEventListener(...all);
  }
  say(type: string) {
    this.dispatchEvent(new Event(type));
  }
}

export class PretendPage extends Counted {
  visibilityState = 'visible';
  defaultView = new Counted();
  hide() {
    this.visibilityState = 'hidden';
    this.say('visibilitychange');
  }
}

export class PretendTrack extends Counted {
  kind = 'video';
  stops = 0;
  readyState = 'live';
  muted = false;
  asked: unknown[] = [];
  /** Set to refuse the light. */
  refuse = false;
  /** Set to pass over the wish for the light without a refusal. */
  passOver = false;
  /** Set to keep the answer about the light back until it is resolved. */
  wait: Promise<void> | null = null;
  /** Whether the light is on; undefined: the camera does not say. */
  lit: boolean | undefined;
  getCapabilities?: () => { torch?: boolean | boolean[] };
  readonly deviceId: string;

  constructor(deviceId: string, torch?: boolean | boolean[]) {
    super();
    this.deviceId = deviceId;
    if (torch !== undefined) this.getCapabilities = () => ({ torch });
    if (torch) this.lit = false;
  }
  /** Unplugged, or the permission was taken away: `ended`, and an event. */
  end() {
    this.readyState = 'ended';
    this.say('ended');
  }
  mute(muted: boolean) {
    this.muted = muted;
    this.say(muted ? 'mute' : 'unmute');
  }
  /** As in a browser: `ended`, and no event. */
  stop() {
    this.stops += 1;
    this.readyState = 'ended';
  }
  getSettings() {
    return { deviceId: this.deviceId, ...(this.lit === undefined ? {} : { torch: this.lit }) };
  }
  async applyConstraints(constraints: { advanced: { torch: boolean }[] }) {
    this.asked.push(constraints);
    if (this.wait) await this.wait;
    if (this.refuse) throw new DOMException('SECRET light', 'OverconstrainedError');
    if (this.lit !== undefined && !this.passOver) this.lit = constraints.advanced[0]?.torch;
  }
}

export class PretendStream {
  readonly tracks: PretendTrack[];
  constructor(...tracks: PretendTrack[]) {
    this.tracks = tracks;
    made.tracks.push(...tracks);
  }
  getTracks() {
    return this.tracks;
  }
  getVideoTracks() {
    return this.tracks;
  }
}

interface Question {
  constraints: MediaStreamConstraints;
  answer(stream: PretendStream): void;
  refuse(name: string): void;
}

/** `getUserMedia` whose answers the test gives, now or later. */
export class PretendDevices {
  questions: Question[] = [];
  names: string[] = ['back'];

  getUserMedia(constraints: MediaStreamConstraints): Promise<PretendStream> {
    return new Promise((resolve, reject) => {
      this.questions.push({
        constraints,
        answer: resolve,
        refuse: (name) => reject(new DOMException('SECRET message', name)),
      });
    });
  }
  async enumerateDevices() {
    return [
      { kind: 'audioinput', deviceId: 'sound', label: 'SECRET microphone' },
      ...this.names.map((deviceId) => ({ kind: 'videoinput', deviceId, label: 'SECRET camera' })),
    ];
  }
  get last(): Question {
    const question = this.questions.at(-1);
    if (!question) throw new Error('The camera was not asked for');
    return question;
  }
  real() {
    return this as unknown as MediaDevices;
  }
}

/** Dead once it was closed: 0 pixels wide, and using it throws. */
export class PretendFrame {
  closed = 0;
  constructor() {
    made.frames.push(this);
  }
  get width() {
    return this.closed ? 0 : 8;
  }
  use() {
    if (this.closed) throw new DOMException('SECRET dead frame', 'InvalidStateError');
  }
  close() {
    this.closed += 1;
  }
  real() {
    return this as unknown as ImageBitmap;
  }
}

/** `createImageBitmap`, of a video or of another frame. */
export class PretendFrames {
  made: PretendFrame[] = [];
  /** What it was asked for besides the source: the part of the picture. */
  parts: number[][] = [];
  refuse = false;
  /** Set to keep the frames back until it is resolved. */
  wait: Promise<void> | null = null;

  readonly create = async (source: unknown, ...part: number[]) => {
    this.parts.push(part);
    if (source instanceof PretendFrame) source.use();
    const { readyState = 4 } = source as { readyState?: number };
    if (this.refuse || readyState < 2) {
      throw new DOMException('SECRET no picture', 'InvalidStateError');
    }
    if (this.wait) await this.wait;
    const frame = new PretendFrame();
    this.made.push(frame);
    return frame;
  };
}

/** Puts `createImageBitmap` into the page. `vi.unstubAllGlobals()` takes it out. */
export function pretendFrames() {
  const frames = new PretendFrames();
  vi.stubGlobal('createImageBitmap', frames.create);
  return frames;
}

type OnPicture = (now: number, picture: { presentationTime: number }) => void;

/** A video with a picture, whose `play()` is refused when its picture is taken away. */
export class PretendVideo {
  readyState = 4;
  videoWidth = 1280;
  videoHeight = 720;
  clientWidth = 0;
  clientHeight = 0;
  /** Set to keep `play()` waiting for `begin`. */
  held = false;
  /** Who waits for the next picture, in a browser that says when it comes. */
  asked = new Map<number, OnPicture>();
  requestVideoFrameCallback?: (act: OnPicture) => number;
  cancelVideoFrameCallback?: (id: number) => void;
  private source: unknown = null;
  private waiting: { resolve(): void; reject(reason: unknown): void }[] = [];

  constructor() {
    made.videos.push(this);
  }
  get srcObject() {
    return this.source;
  }
  set srcObject(next: unknown) {
    this.source = next;
    const reason = () => new DOMException('SECRET interrupted', 'AbortError');
    for (const one of this.waiting.splice(0)) one.reject(reason());
  }
  play = vi.fn((): Promise<void> => {
    if (!this.held) return Promise.resolve();
    return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
  });
  begin() {
    for (const one of this.waiting.splice(0)) one.resolve();
  }
  /** From here on it is a browser that says when a picture is there. */
  saysPictures() {
    let last = 0;
    this.requestVideoFrameCallback = (act) => {
      last += 1;
      this.asked.set(last, act);
      return last;
    };
    this.cancelVideoFrameCallback = (id) => {
      this.asked.delete(id);
    };
  }
  /** The browser tells of a picture that it shows since `presentationTime`. */
  newPicture(presentationTime = Number.POSITIVE_INFINITY) {
    const waiting = [...this.asked.values()];
    this.asked.clear();
    for (const act of waiting) act(presentationTime, { presentationTime });
  }
}

/** Gives every `<video>` of the page the ways of one pretended one; happy-dom has no picture. */
export function pretendVideoElements(): PretendVideo {
  const video = new PretendVideo();
  const { prototype } = HTMLMediaElement;
  vi.spyOn(prototype, 'play').mockImplementation(() => video.play());
  vi.spyOn(prototype, 'srcObject', 'get').mockImplementation(() => video.srcObject as MediaStream);
  vi.spyOn(prototype, 'srcObject', 'set').mockImplementation((next) => {
    video.srcObject = next;
  });
  vi.spyOn(prototype, 'readyState', 'get').mockImplementation(() => video.readyState);
  for (const side of ['videoWidth', 'videoHeight'] as const) {
    Object.defineProperty(HTMLVideoElement.prototype, side, {
      configurable: true,
      get: () => video[side],
    });
  }
  return video;
}

interface Reading {
  frame: ImageBitmap;
  resolve(codes: FoundCode[]): void;
  reject(reason: Error): void;
}

/** A reader that gives the frames of a list, then empty ones. */
export class PretendDetector implements CodeDetector {
  closed = 0;
  frames: ImageBitmap[] = [];
  options: DetectOptions[] = [];
  /** What the next frames hold; an `Error` makes the reader fail. */
  readonly next: (FoundCode[] | Error)[];
  /** Set to keep the answers back until `answer` or `fail`. */
  held = false;
  /** Whether closing rejects what is being read, as `openDetector` does. */
  failsWhenClosed = true;
  private reading: Reading[] = [];

  constructor(...next: (FoundCode[] | Error)[]) {
    this.next = next;
  }
  async detect(frame: ImageBitmap, options: DetectOptions): Promise<FoundCode[]> {
    this.frames.push(frame);
    this.options.push(options);
    (frame as unknown as { use(): void }).use();
    if (this.held) {
      return new Promise((resolve, reject) => this.reading.push({ frame, resolve, reject }));
    }
    const holds = this.next.shift() ?? [];
    if (holds instanceof Error) throw holds;
    frame.close();
    return holds;
  }
  answer(codes: FoundCode[] = []) {
    const one = this.reading.shift();
    one?.frame.close();
    one?.resolve(codes);
  }
  fail() {
    this.reading.shift()?.reject(new Error('SECRET'));
  }
  close() {
    this.closed += 1;
    if (this.failsWhenClosed) while (this.reading.length > 0) this.fail();
  }
}

/** Lets every promise that can settle do so. */
export async function settle() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

/** Two clocks that only the test moves; the timers go by the even one. */
export class PretendTime implements CameraTime {
  /** The clock on the wall: a test may set it. */
  wall = 1_766_000_000_000;
  clock = 1_000_000;
  timers = new Set<{ at: number; act: () => void }>();

  constructor() {
    made.times.push(this);
  }
  now() {
    return this.wall;
  }
  steady() {
    return this.clock;
  }
  /** The device sleeps: only the clock on the wall goes on, and no timer rings. */
  sleep(ms: number) {
    this.wall += ms;
  }
  after(ms: number, act: () => void) {
    const timer = { at: this.clock + ms, act };
    this.timers.add(timer);
    return () => {
      this.timers.delete(timer);
    };
  }
  /** Time goes by, and each timer rings when it is due. */
  async pass(ms: number) {
    const end = this.clock + ms;
    await settle();
    for (;;) {
      const due = [...this.timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.goTo(due.at);
      this.timers.delete(due);
      due.act();
      await settle();
    }
    this.goTo(end);
  }
  private goTo(at: number) {
    if (at <= this.clock) return;
    this.wall += at - this.clock;
    this.clock = at;
  }
}
