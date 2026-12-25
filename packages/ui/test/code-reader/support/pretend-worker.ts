// A pretended worker, canvas and `ImageBitmap` for the tests of the second way of reading. Unlike
// `PretendFrame` of `pretend-camera.ts`, a picture here is dead once it was closed or handed over:
// it is 0 pixels wide and using it throws, as in the browser. Everything made is counted.
import { vi } from 'vitest';
import type { Answer, Question } from '../../../src/components/code-reader/package/messages.ts';
import { createWork } from '../../../src/components/code-reader/package/work.ts';
import type { FoundCode } from '../../../src/components/code-reader/types.ts';
import type { Pixels } from './pictures.ts';

export class PretendBitmap {
  ended: 'closed' | 'handed over' | null = null;
  private readonly pixels: Pixels;

  constructor(pixels: Pixels) {
    this.pixels = pixels;
  }
  get width() {
    return this.ended ? 0 : this.pixels.width;
  }
  get height() {
    return this.ended ? 0 : this.pixels.height;
  }
  /** What the browser does with it when it is drawn, copied or sent. */
  use(): Pixels {
    if (this.ended) throw new DOMException('SECRET dead picture', 'InvalidStateError');
    return this.pixels;
  }
  close() {
    this.ended ??= 'closed';
  }
  handOver(): PretendBitmap {
    const there = new PretendBitmap(this.use());
    this.ended = 'handed over';
    return there;
  }
  real() {
    return this as unknown as ImageBitmap;
  }
}

/** A picture of one gray, for tests that read nothing from it. */
export function plainPixels(width = 8, height = 6): Pixels {
  return { data: new Uint8ClampedArray(width * height * 4).fill(150), width, height };
}

export class PretendWorker extends EventTarget {
  /** Every worker of the test, in the order they were made. */
  static made: PretendWorker[] = [];
  terminated = 0;
  asked: { question: Question; frame: PretendBitmap | null }[] = [];
  /** Set to refuse the next messages. */
  refuse = false;
  readonly url: string;
  readonly options: WorkerOptions | undefined;

  constructor(url: string | URL, options?: WorkerOptions) {
    super();
    this.url = String(url);
    this.options = options;
    PretendWorker.made.push(this);
  }
  postMessage(question: Question, handedOver: unknown[] = []) {
    if (this.refuse) throw new DOMException('SECRET message', 'DataCloneError');
    const [frame] = handedOver as PretendBitmap[];
    this.asked.push({ question, frame: frame ? frame.handOver() : null });
  }
  terminate() {
    this.terminated += 1;
  }

  /** What the page asked for with the message `at`, 0 being the opening. */
  idOf(at: number): number {
    const one = this.asked[at];
    if (!one) throw new Error(`The worker was not asked ${at + 1} times`);
    return one.question.id;
  }
  say(answer: Answer) {
    this.dispatchEvent(new MessageEvent('message', { data: answer }));
  }
  answer(at: number, codes: FoundCode[]) {
    this.asked[at]?.frame?.close();
    this.say({ id: this.idOf(at), codes });
  }
  /** Gives back whether the page kept the browser from reporting it. */
  fail(): boolean {
    const event = new ErrorEvent('error', { message: 'SECRET error', cancelable: true });
    this.dispatchEvent(event);
    return event.defaultPrevented;
  }
}

/** A worker that does the real work, each answer in a later turn, as from another thread. */
export class WorkingWorker extends PretendWorker {
  private readonly work = createWork((answer) => queueMicrotask(() => this.say(answer)));

  override postMessage(question: Question, handedOver: unknown[] = []) {
    super.postMessage(question, handedOver);
    const frame = this.asked.at(-1)?.frame;
    const data = frame && 'frame' in question ? { ...question, frame: frame.real() } : question;
    queueMicrotask(() => this.work({ data }));
  }
}

/** Draws only what is not dead; it gives the pixels of the last picture drawn, never scaled. */
export class PretendCanvas {
  static made: PretendCanvas[] = [];
  /** Set to give no context. */
  static empty = false;
  /** The sizes the pictures were drawn in. */
  static drawn: [number, number][] = [];
  width: number;
  height: number;
  private pixels = plainPixels();
  /** What was painted under the picture, and where; the browser keeps the frame before otherwise. */
  private under: unknown[] = [];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    PretendCanvas.made.push(this);
  }
  getContext() {
    if (PretendCanvas.empty) return null;
    const context = {
      fillStyle: '',
      fillRect: (...place: number[]) => {
        this.under = [context.fillStyle, ...place];
      },
      drawImage: (frame: PretendBitmap, _x: number, _y: number, width: number, height: number) => {
        this.pixels = frame.use();
        PretendCanvas.drawn.push([width, height]);
      },
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        // Beyond the canvas there is nothing to get, and on no white paper the frame before shows.
        const whole = this.width === width && this.height === height;
        const clean = String(this.under) === String(['white', 0, 0, width, height]);
        this.under = [];
        const same = width === this.pixels.width && height === this.pixels.height;
        return whole && clean && same ? this.pixels : plainPixels(width, height);
      },
    };
    return context;
  }
}

interface BitmapCall {
  source: unknown;
  options: ImageBitmapOptions | undefined;
}

/** `createImageBitmap` that counts, and refuses when `answer` is an error or a promise of one. */
export class PretendBitmaps {
  calls: BitmapCall[] = [];
  made: PretendBitmap[] = [];
  /** For a file, which is not decoded here: what it holds. */
  pixels = plainPixels();
  refuse = false;
  /** Set to keep the copies back until it is resolved. */
  wait: Promise<void> | null = null;

  readonly create = async (source: unknown, options?: ImageBitmapOptions) => {
    this.calls.push({ source, options });
    if (this.wait) await this.wait;
    if (this.refuse) throw new DOMException('SECRET picture', 'InvalidStateError');
    const picture = new PretendBitmap(source instanceof PretendBitmap ? source.use() : this.pixels);
    this.made.push(picture);
    return picture;
  };
  /** Whether each picture made was closed or handed over. */
  allEnded() {
    return this.made.every((picture) => picture.ended !== null);
  }
}

/** Puts the stand-ins into the page. `vi.unstubAllGlobals()` takes them out. */
export function pretendBrowser(worker: typeof PretendWorker = PretendWorker): PretendBitmaps {
  const bitmaps = new PretendBitmaps();
  PretendWorker.made = [];
  PretendCanvas.made = [];
  PretendCanvas.drawn = [];
  PretendCanvas.empty = false;
  vi.stubGlobal('Worker', worker);
  vi.stubGlobal('OffscreenCanvas', PretendCanvas);
  vi.stubGlobal('createImageBitmap', bitmaps.create);
  return bitmaps;
}
