// The worker's side: what it does with a question, and which attempt a camera frame gets.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer } from '../../src/components/code-reader/package/messages.ts';
import { createTurns } from '../../src/components/code-reader/package/turns.ts';
import { createWork } from '../../src/components/code-reader/package/work.ts';
import type { DetectOptions } from '../../src/components/code-reader/types.ts';
import { drawCode } from './support/pictures.ts';
import {
  PretendBitmap,
  PretendCanvas,
  plainPixels,
  pretendBrowser,
} from './support/pretend-worker.ts';

const CAMERA = { kind: 'camera', attempt: 0 } as const;
const PICTURE = { kind: 'picture' } as const;
const code = () =>
  drawCode({ format: 'qr', text: 'SN-1', module: 4, seed: 3, width: 160, height: 120 });
const QR = [{ text: 'SN-1', format: 'qr' }];

let answers: Answer[];
let work: ReturnType<typeof createWork>;

beforeEach(() => {
  pretendBrowser();
  answers = [];
  work = createWork((answer) => answers.push(answer));
  work({ data: { id: 1, formats: ['qr'] } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Asks and gives back the frame the worker got. */
function ask(id: number, options: DetectOptions, pixels = code()) {
  const frame = new PretendBitmap(pixels);
  work({ data: { id, frame: frame.real(), options } });
  return frame;
}

describe('the work of the worker', () => {
  it('answers the opening, then each frame by its id, and closes the frame', () => {
    expect(answers).toEqual([{ id: 1, codes: [] }]);
    const frame = ask(7, CAMERA);
    expect(answers[1]).toEqual({ id: 7, codes: QR });
    expect(frame.ended).toBe('closed');
  });

  it('answers a failure without its text, closes the frame and goes on', () => {
    const dead = new PretendBitmap(code());
    dead.close();
    work({ data: { id: 2, frame: dead.real(), options: CAMERA } });
    PretendCanvas.empty = true;
    const frame = ask(3, CAMERA);
    PretendCanvas.empty = false;
    ask(4, CAMERA);
    expect(answers.slice(1)).toEqual([
      { id: 2, failed: true },
      { id: 3, failed: true },
      { id: 4, codes: QR },
    ]);
    expect(frame.ended).toBe('closed');
  });

  it('says that it failed when the answer cannot be sent', () => {
    const sent: Answer[] = [];
    const stubborn = createWork((answer) => {
      if ('codes' in answer) throw new DOMException('SECRET', 'DataCloneError');
      sent.push(answer);
    });
    expect(() => stubborn({ data: { id: 5, formats: ['qr'] } })).not.toThrow();
    expect(sent).toEqual([{ id: 5, failed: true }]);
  });

  it('keeps one canvas for frames of every size', () => {
    ask(2, CAMERA);
    ask(3, CAMERA, plainPixels(120, 90));
    ask(4, PICTURE);
    expect(answers.at(-1)).toEqual({ id: 4, codes: QR });
    expect(PretendCanvas.made).toHaveLength(1);
  });

  it.each([
    [1920, 1080, 1280, 720],
    [3000, 4000, 960, 1280],
    [640, 480, 640, 480],
    [5000, 1, 1280, 1],
  ])('draws %i × %i as %i × %i', (width, height, drawnWidth, drawnHeight) => {
    const frame = { width, height, use: () => plainPixels(1, 1), close: () => {} };
    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(10_000);
    work({ data: { id: 2, frame: frame as unknown as ImageBitmap, options: CAMERA } });
    expect(PretendCanvas.drawn).toEqual([[drawnWidth, drawnHeight]]);
    expect(answers.at(-1)).toEqual({ id: 2, codes: [] });
  });

  it.each([
    ['a frame of the camera', CAMERA, 400],
    ['a picture', PICTURE, 3_000],
  ])('begins no further try on %s when its time is over', (_what, options, limit) => {
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValueOnce(1_000).mockReturnValue(1_000 + limit);
    ask(2, options);
    expect(answers.at(-1)).toEqual({ id: 2, codes: [] });
    now.mockReturnValueOnce(1_000).mockReturnValue(1_000 + limit - 1);
    ask(3, options);
    expect(answers.at(-1)).toEqual({ id: 3, codes: QR });
  });
});

describe('the attempt of a camera frame', () => {
  const LINES = [{ text: '20123451', format: 'ean_8' as const }];

  it('goes on by one, and once more the same way after a bar code of lines', () => {
    const turns = createTurns();
    const attempts: number[] = [];
    for (const codes of [[], LINES, [], LINES, LINES, LINES, [], []]) {
      attempts.push(turns.next());
      turns.read(codes);
    }
    //                       read  again      read  again  read  again
    expect(attempts).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
  });

  it('does not wait at a code that corrects its own errors', () => {
    const turns = createTurns();
    turns.next();
    turns.read([{ text: 'SN-1', format: 'qr' }]);
    expect(turns.next()).toBe(1);
  });

  it('begins at 0 in the worker, whatever the page has counted', () => {
    // At attempt 0 the picture is not turned, so a bar code that stands straight is read at once.
    const straight = { format: 'code_128', text: 'A-1', module: 2, seed: 4 } as const;
    work({ data: { id: 2, formats: ['code_128'] } });
    ask(3, { kind: 'camera', attempt: 6 }, drawCode({ ...straight, width: 240, height: 180 }));
    expect(answers.at(-1)).toEqual({ id: 3, codes: [{ text: 'A-1', format: 'code_128' }] });
  });
});
