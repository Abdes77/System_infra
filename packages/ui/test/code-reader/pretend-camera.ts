// A pretended camera, clock and page for the tests of the code reader. Everything is counted: how
// often a track was stopped, which listeners and timers are left.
import type { CameraTime } from '../../src/components/code-reader/camera.ts';
import type {
  CodeDetector,
  DetectOptions,
  FoundCode,
} from '../../src/components/code-reader/types.ts';

/** An `EventTarget` that knows how many listeners it has. */
export class Counted extends EventTarget {
  listeners = 0;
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

export class PretendTrack extends Counted {
  kind = 'video';
  stops = 0;
  readyState = 'live';
  asked: unknown[] = [];
  /** Set to refuse the light. */
  refuse = false;
  getCapabilities?: () => { torch?: boolean };
  readonly deviceId: string;

  constructor(deviceId: string, torch?: boolean) {
    super();
    this.deviceId = deviceId;
    if (torch !== undefined) this.getCapabilities = () => ({ torch });
  }
  stop() {
    this.stops += 1;
    this.readyState = 'ended';
  }
  getSettings() {
    return { deviceId: this.deviceId };
  }
  async applyConstraints(constraints: unknown) {
    this.asked.push(constraints);
    if (this.refuse) throw new DOMException('SECRET light', 'OverconstrainedError');
  }
}

export class PretendStream {
  readonly tracks: PretendTrack[];
  constructor(...tracks: PretendTrack[]) {
    this.tracks = tracks;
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

export class PretendFrame {
  closed = 0;
  close() {
    this.closed += 1;
  }
}

/** A reader that gives the frames of a list, then empty ones. */
export class PretendDetector implements CodeDetector {
  closed = 0;
  frames: ImageBitmap[] = [];
  options: DetectOptions[] = [];
  /** What the next frames hold; an `Error` makes the reader fail. */
  readonly next: (FoundCode[] | Error)[];

  constructor(...next: (FoundCode[] | Error)[]) {
    this.next = next;
  }
  async detect(frame: ImageBitmap, options: DetectOptions): Promise<FoundCode[]> {
    this.frames.push(frame);
    this.options.push(options);
    const holds = this.next.shift() ?? [];
    if (holds instanceof Error) throw holds;
    frame.close();
    return holds;
  }
  close() {
    this.closed += 1;
  }
}

/** Lets every promise that can settle do so. */
export async function settle() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

/** A clock that only the test moves. */
export class PretendTime implements CameraTime {
  clock = 1_000_000;
  timers = new Set<{ at: number; act: () => void }>();

  now() {
    return this.clock;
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
      this.clock = Math.max(this.clock, due.at);
      this.timers.delete(due);
      due.act();
      await settle();
    }
    this.clock = end;
  }
}
