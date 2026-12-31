// What the worker does with a question of the page. It answers each one, also when something fails:
// what stays inside a worker nobody ever hears of.
import type { CodeFormat, DetectOptions, FoundCode } from '../types.ts';
import { createDecoder } from './decode.ts';
import { type Answer, LONGEST_SIDE, type Question } from './messages.ts';
import { createTurns } from './turns.ts';

// Chosen, not measured: how long it goes on trying. No further try begins after that.
const FRAME_MS = 400;
const PICTURE_MS = 3_000;

export function createWork(post: (answer: Answer) => void): (event: { data: Question }) => void {
  const decode = createDecoder();
  const turns = createTurns();
  let formats: readonly CodeFormat[] = [];
  // One for all frames: a phone gives the memory of a canvas back late.
  let canvas: OffscreenCanvas | null = null;

  function pixelsOf(frame: ImageBitmap): ImageData {
    const smaller = Math.min(1, LONGEST_SIDE / Math.max(frame.width, frame.height));
    const width = Math.max(1, Math.round(frame.width * smaller));
    const height = Math.max(1, Math.round(frame.height * smaller));
    canvas ??= new OffscreenCanvas(width, height);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('code reader: no canvas');
    // Under a picture one can see through: white paper, not the frame before.
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.drawImage(frame, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  }

  function read(frame: ImageBitmap, options: DetectOptions): FoundCode[] {
    const end = performance.now() + (options.kind === 'camera' ? FRAME_MS : PICTURE_MS);
    const stop = () => performance.now() >= end;
    if (options.kind === 'picture') return decode(pixelsOf(frame), formats, { ...options, stop });
    const attempt = turns.next();
    const codes = decode(pixelsOf(frame), formats, { kind: 'camera', attempt, stop });
    turns.read(codes);
    return codes;
  }

  function answer(question: Question): FoundCode[] {
    if ('formats' in question) {
      formats = question.formats;
      return [];
    }
    try {
      return read(question.frame, question.options);
    } finally {
      question.frame.close();
    }
  }

  return ({ data }) => {
    try {
      post({ id: data.id, codes: answer(data) });
    } catch {
      post({ id: data.id, failed: true });
    }
  };
}
