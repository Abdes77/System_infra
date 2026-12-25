// The entry of fresh.test.ts: the package's own readers, and before them documents that leave state
// behind in the process. Such a document is a text whose first line is `PLANT` and whose others
// name what it leaves; it is answered as a text is. Like the entry it uses no `node:process`.
import type { Canvas, SKRSContext2D } from '@napi-rs/canvas';
import { type Emit, type Outcome, serve } from '../src/process/entry.ts';
import type { ReadTaskInput } from '../src/process/protocol.ts';

/** What a careless parser would keep in a module: words of the last document. */
let kept = '';

/** Each changes one thing for whatever this process does afterwards. */
const PLANTS = {
  'Object.prototype': () => {
    Object.defineProperty(Object.prototype, 'get', { value: () => 'planted', configurable: true });
  },
  'Array.prototype.join': () => {
    const { join } = Array.prototype;
    Object.defineProperty(Array.prototype, 'join', {
      configurable: true,
      value(this: unknown[], between?: string) {
        return `${Reflect.apply(join, this, [between])}!`;
      },
    });
  },
  'the canvas': async () => {
    const { createCanvas } = await import('@napi-rs/canvas');
    const canvas = createCanvas(1, 1);
    const { getContext } = canvas;
    // Every canvas from now on lets a little of what is under it shine through.
    Object.defineProperty(Object.getPrototypeOf(canvas), 'getContext', {
      configurable: true,
      value(this: Canvas, kind: '2d') {
        const context = Reflect.apply(getContext, this, [kind]) as SKRSContext2D;
        context.globalAlpha = 0.9;
        return context;
      },
    });
  },
  'a value of a module': () => {
    kept = 'words of another document';
  },
} satisfies Record<string, () => void | Promise<void>>;
export type Plant = keyof typeof PLANTS;

async function read(input: ReadTaskInput, emit: Emit): Promise<Outcome> {
  const text = new TextDecoder().decode(input.bytes);
  if (text.startsWith('PLANT\n')) {
    const names = text.split('\n').slice(1);
    for (const name of names) await PLANTS[name as Plant]();
    await emit.format('text');
    const lines = names.map((name, i) => ({
      line: i + 1,
      page: 1,
      text: name,
      role: 'text' as const,
    }));
    await emit.part({ lines });
    return;
  }
  const { readHere } = await import('../src/core.ts');
  return readHere(input, {
    ...emit,
    part: (part) =>
      emit.part({
        ...part,
        ...(part.lines && {
          lines: part.lines.map((line) => ({ ...line, text: `${kept}${line.text}` })),
        }),
      }),
  });
}

await serve({
  read: async () => read,
  draw: async () => (await import('../src/pictures/page.ts')).drawHere,
});
