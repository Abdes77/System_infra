// The entry of hidden-drawn.test.ts: the package's own drawing, whose last word, of hidden text, never
// comes on some pages; and a task that looks at the pages of a PDF and draws nothing. Like the entry of
// the package it uses no `node:process`.
import { type DrawEmit, serve, type Task } from '../src/process/entry.ts';
import type { DrawTaskInput, ReadTaskInput } from '../src/process/protocol.ts';
import { linesOf, openedPdf } from './hidden-looks.ts';
import { PAGE } from './hidden-modes.ts';

const ends: Record<number, () => Promise<never>> = {
  [PAGE.loop]: async () => {
    for (;;);
  },
  [PAGE.memory]: async () => {
    const all: Uint8Array[] = [];
    for (;;) all.push(new Uint8Array(4_194_304).fill(1));
  },
  [PAGE.crash]: async () => process.exit(1),
};

const draw: Task<DrawTaskInput, DrawEmit> = async (input, emit) => {
  const { drawHere } = await import('../src/pictures/page.ts');
  // The job was there so long ago that no time is left.
  if (input.page === PAGE.late) return drawHere({ ...input, since: -1e9 }, emit);
  const end = ends[input.page];
  return drawHere(input, end ? { ...emit, hidden: end } : emit);
};

const read: Task<ReadTaskInput> = async ({ bytes }, emit) => {
  const pdf = await openedPdf(bytes);
  const lines = await linesOf(pdf);
  await pdf.close();
  await emit.format('text');
  await emit.part({
    lines: lines.map((text, i) => ({ line: i + 1, page: 1, text, role: 'text' as const })),
  });
  return undefined;
};

await serve({ read: async () => read, draw: async () => draw });
