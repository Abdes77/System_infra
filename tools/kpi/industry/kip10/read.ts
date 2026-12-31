// KIP10: reads the 60 pictures of codes and the 40 without one, and prints the counts as one line of
// JSON. A process of its own, because plain Node cannot load the package that reads:
// `node --import tsx tools/kpi/industry/kip10/read.ts [--quick]`. No clock ends a reading here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUPPORTED_FORMATS } from '../../../../packages/ui/src/components/code-reader/formats.ts';
import {
  ATTEMPTS,
  createDecoder,
  LONGEST_SIDE,
  triesOf,
} from '../../../../packages/ui/src/components/code-reader/package/decode.ts';
import type {
  DetectOptions,
  FoundCode,
} from '../../../../packages/ui/src/components/code-reader/types.ts';
import {
  type CodeEntry,
  drawCode,
  drawEmpty,
  type EmptyEntry,
  type Pixels,
} from '../../../../packages/ui/test/code-reader/support/pictures.ts';
import { checkPictures, countReadings } from './count.ts';

interface Pictures {
  width: number;
  height: number;
  codes: (CodeEntry & { id: string })[];
  empty: (EmptyEntry & { id: string })[];
}

const FILE = join(import.meta.dirname, '../../../../packages/ui/test/code-reader/pictures60.json');
const { width, height, codes, empty }: Pictures = JSON.parse(readFileSync(FILE, 'utf8'));
checkPictures(codes, empty);
// A larger one the reader would get from the browser made smaller, which cannot be done here.
if (Math.max(width, height) > LONGEST_SIDE) throw new Error('the pictures have to be made smaller');

const decode = createDecoder();
/** Of a picture read from a file: the processor's time, which nothing else on the machine changes. */
const slowest = { id: '', ms: 0 };

function look(id: string, picture: Pixels) {
  // Some attempts of the camera are the same two tries, and the same tries give the same answer.
  const known = new Map<string, FoundCode[]>();
  return (options: DetectOptions) => {
    const key = options.kind === 'camera' ? JSON.stringify(triesOf(options.attempt)) : 'picture';
    const before = known.get(key);
    if (before) return before;
    const start = process.cpuUsage();
    const found = decode(picture, SUPPORTED_FORMATS, options);
    const { user, system } = process.cpuUsage(start);
    const ms = Math.round((user + system) / 1000);
    if (options.kind === 'picture' && ms > slowest.ms) Object.assign(slowest, { id, ms });
    known.set(key, found);
    return found;
  };
}

/** The first picture of each format. */
const oneEach = () =>
  codes.filter(({ format }, i) => codes.findIndex((one) => one.format === format) === i);
const isQuick = process.argv.includes('--quick');

const counts = countReadings(
  isQuick ? oneEach() : codes,
  isQuick ? [] : empty,
  {
    code: (entry) => look(entry.id, drawCode({ ...entry, width, height })),
    empty: (entry) => look(entry.id, drawEmpty({ ...entry, width, height })),
  },
  2 * ATTEMPTS - 1,
);
console.log(JSON.stringify({ ...counts, slowest }));
