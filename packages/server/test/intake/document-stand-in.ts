// What the tests put into the port of the outside reader (`src/intake/document-reader.ts`), which no
// production code fills. `realReader` reads for real, with the runner of the tests of
// `@erp/intake-docs`: a process of its own for each call, about a second. `scriptedReader` answers
// what the test gave it.
import type { Band, DocResult } from '@erp/intake-docs';
import { nodeRunner } from '../../../intake-docs/test/node-runner.ts';
import type {
  DrawInput,
  DrawnCuts,
  OutsideReader,
  ReadInput,
} from '../../src/intake/document-reader.ts';

/** A black bar on white, 56 by 28 pixels, made once with the encoder of the package. */
export const PICTURE = {
  jpeg: new Uint8Array(
    Buffer.from(
      '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAcADgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAaEAEAAQUAAAAAAAAAAAAAAAAAAwYXVaTS/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKcCE2+qvFbEXQLsITb6q8VsRdFvqrxWxF0C7CE2+qvFbEXRb6q8VsRdAuwAAAAAAAAAP//Z',
      'base64',
    ),
  ),
  width: 56,
  height: 28,
} as const;

/** What `drawCuts` would answer, with `PICTURE` for every picture; nothing is drawn. */
export function preparedCuts({ page, turn = 0, cut, places = [] }: DrawInput): DrawnCuts {
  const strips = {
    none: [],
    whole: [{ from: 0, share: 1 }],
    bands: [
      { from: 0, share: 0.55 },
      { from: 0.45, share: 0.55 },
    ],
  };
  const pieces = (typeof cut === 'string' ? strips[cut] : cut.strips).map(
    ({ from, share }, index): Band => ({
      id: `${page}-${turn}-${cut === 'whole' ? cut : index + 1}`,
      page,
      turn,
      ...PICTURE,
      // As for a page that is not turned.
      toPage: ({ x0, y0, x1, y1 }) => ({ x0, y0: from + y0 * share, x1, y1: from + y1 * share }),
    }),
  );
  return {
    page,
    turn,
    width: PICTURE.width,
    height: PICTURE.height,
    pieces,
    places: places.map(() => ({ ...PICTURE })),
    hiddenText: 'unknown',
  };
}

/** Reads with the real parsers, outside of this process. */
export function realReader(): OutsideReader {
  return {
    async read(input) {
      // Loaded here: a test with the scripted reader needs none of it.
      const { readDocument } = await import('../../../intake-docs/src/read.ts');
      return readDocument(input, nodeRunner());
    },
    draw: async (input) => preparedCuts(input),
  };
}

/** How one call of the scripted reader goes. */
export type Scripted<Result> =
  | { gives: Result }
  /** After so many milliseconds, whatever the signal says. */
  | { late: number; gives: Result }
  /** Settles a second time, with another answer. */
  | { gives: Result; again: Result }
  | { rejects: unknown }
  /** Never settles by itself; when its signal ends it, the answer is `time`. */
  | 'waits';

export interface ScriptedReader extends OutsideReader {
  /** What it was asked, in the order of the calls. */
  readonly reads: ReadInput[];
  readonly draws: DrawInput[];
}

/**
 * Each call takes the next of its list; the last one stands for every call after it. With an empty
 * list every call is rejected. Without `draws` it draws as `realReader`.
 */
export function scriptedReader(
  reads: Scripted<DocResult>[],
  draws?: Scripted<DrawnCuts>[],
): ScriptedReader {
  const asked = { reads: [] as ReadInput[], draws: [] as DrawInput[] };
  return {
    ...asked,
    read(input) {
      asked.reads.push(input);
      return played(reads[asked.reads.length - 1] ?? reads.at(-1), input.signal, (settle) =>
        settle({ ok: false, code: 'time' }),
      );
    },
    draw(input) {
      asked.draws.push(input);
      if (!draws) return Promise.resolve(preparedCuts(input));
      return played(draws[asked.draws.length - 1] ?? draws.at(-1), input.signal, (_, reject) =>
        reject(new Error('time')),
      );
    },
  };
}

type Settle<Result> = (result: Result) => void;

function played<Result>(
  scripted: Scripted<Result> | undefined,
  signal: AbortSignal | undefined,
  onEnd: (settle: Settle<Result>, reject: (reason: unknown) => void) => void,
): Promise<Result> {
  return new Promise((settle, reject) => {
    if (scripted === undefined) return reject(new Error('the script is empty'));
    if (scripted === 'waits') {
      const end = () => onEnd(settle, reject);
      if (signal?.aborted) return end();
      return signal?.addEventListener('abort', end, { once: true });
    }
    if ('rejects' in scripted) return reject(scripted.rejects);
    if ('late' in scripted) return void setTimeout(() => settle(scripted.gives), scripted.late);
    settle(scripted.gives);
    if ('again' in scripted) settle(scripted.again);
  });
}
