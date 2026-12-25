// The second way of reading: a package in a worker of its own. This side asks, counts the seconds
// and ends the worker; it knows nothing of the package, which only the worker brings with it.
import { SUPPORTED_FORMATS } from '../formats.ts';
import type { CodeFormat, DetectOptions, FoundCode, OpenDetector } from '../types.ts';
import type { Answer, Question } from './messages.ts';

// Chosen, not measured: well over what the worker allows itself (`work.ts`). A worker that hangs or
// was ended for its memory tells the page nothing.
const OPENING_MS = 20_000;
const FRAME_MS = 3_000;
const PICTURE_MS = 10_000;

type Asked =
  | { formats: readonly CodeFormat[] }
  /** The frame stays the caller's: the worker gets a copy. */
  | { frame: ImageBitmap; options: DetectOptions };

interface Open {
  resolve(codes: FoundCode[]): void;
  reject(reason: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

const failed = () => new Error('code reader: the worker failed');

/** The worker with its open questions, until the first failure of the worker itself. */
function connect(worker: Worker) {
  const open = new Map<number, Open>();
  let last = 0;
  let ended = false;

  /** Takes a question off the list; undefined when it was answered or given up before. */
  function settle(id: number): Open | undefined {
    const question = open.get(id);
    if (question) clearTimeout(question.timer);
    open.delete(id);
    return question;
  }

  function end() {
    if (ended) return;
    ended = true;
    worker.terminate();
    for (const id of [...open.keys()]) settle(id)?.reject(failed());
  }

  worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
    const question = settle(data.id);
    if ('codes' in data) question?.resolve(data.codes);
    else question?.reject(failed());
  });
  worker.addEventListener('messageerror', end);
  worker.addEventListener('error', (event) => {
    // Else the browser reports it on the page, with its text.
    event.preventDefault();
    end();
  });

  return {
    end,
    ask(asked: Asked, limit: number): Promise<FoundCode[]> {
      if (ended) return Promise.reject(failed());
      last += 1;
      const id = last;
      return new Promise((resolve, reject) => {
        open.set(id, { resolve, reject, timer: setTimeout(end, limit) });
        send(id, asked).catch(() => settle(id)?.reject(failed()));
      });
    },
  };

  function say(question: Question, handedOver: Transferable[] = []) {
    worker.postMessage(question, handedOver);
  }

  async function send(id: number, asked: Asked) {
    if ('formats' in asked) return say({ id, formats: asked.formats });
    const copy = await createImageBitmap(asked.frame);
    try {
      // Given up while the copy was made: nobody waits for it.
      if (open.has(id)) say({ id, frame: copy, options: asked.options }, [copy]);
    } finally {
      // After it was handed over this does nothing.
      copy.close();
    }
  }
}

/** Null when this browser has no such worker or none of the formats is one the package reads. */
export const openPackageDetector: OpenDetector = async (formats) => {
  const wanted = formats.filter((format) => SUPPORTED_FORMATS.includes(format));
  if (wanted.length === 0) return null;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  const { ask, end } = connect(
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
  );
  try {
    // It waits for the worker's listener, so the answer says that the file was loaded and runs.
    await ask({ formats: wanted }, OPENING_MS);
  } catch (reason) {
    end();
    throw reason;
  }
  return {
    async detect(frame, options) {
      const limit = options.kind === 'camera' ? FRAME_MS : PICTURE_MS;
      const codes = await ask({ frame, options }, limit);
      frame.close();
      return codes;
    },
    close: end,
  };
};
