// KIP10 (docs/design/part-48.md, section 9): how many of 60 pictures of codes the code reader of
// `@erp/ui/code-reader` reads, how many codes it reads wrongly, there and in 40 pictures without a
// code, and how many bytes it adds to the start of the client app. The contract of this file is the
// header of `tools/kpi/industry.mjs`; `kip10/` holds the reading (`read.ts`, `count.ts`) and the two
// builds (`bytes.mjs`). What cannot be measured throws.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { measureBytes } from './kip10/bytes.mjs';

export const id = 'KIP10';
export const track = 'TIP10';
export const title = 'Codes read from pictures';
export const figures = [
  { key: 'read', says: 'pictures read', atLeast: 95, unit: '%' },
  { key: 'wrong', says: 'read wrongly', atMost: 0 },
  { key: 'startBytes', says: 'bytes added to the start', exactly: 0 },
];

const READER = 'tools/kpi/industry/kip10/read.ts';
/** Nobody waits for a reader that hangs. Several times what it takes on a busy machine. */
const READER_MS = 15 * 60_000;

/** The one line of JSON the reader's process prints; anything else throws. */
export async function readPictures({ root, quick = false, script = READER, ms = READER_MS }) {
  const args = ['--import', 'tsx', script, ...(quick ? ['--quick'] : [])];
  let stdout;
  try {
    ({ stdout } = await promisify(execFile)(process.execPath, args, { cwd: root, timeout: ms }));
  } catch (error) {
    const { code, signal, stderr = '' } = error;
    // Node names the error in the last line that is no place in the code.
    const why = stderr.split('\n').findLast((line) => /^\S.*Error\b/.test(line)) ?? '';
    throw new Error(`the reader's process ended with ${signal ?? code}. ${why}`.trim());
  }
  let counts;
  try {
    counts = JSON.parse(stdout);
  } catch {
    throw new Error("the reader's process did not print its counts");
  }
  for (const key of ['codes', 'read', 'wrong', 'camera', 'empty', 'still']) {
    if (!Number.isInteger(counts?.[key]) || counts[key] < 0) {
      throw new Error(`the reader's process gave no number for ${key}`);
    }
  }
  return counts;
}

/** Of `all`, in percent, cut to one decimal: 56 of 60 are never 95. */
export const percentOf = (part, all) => Math.floor((1000 * part) / all) / 10;

export async function measure({ root, quick, log }, use = { readPictures, measureBytes }) {
  const counts = await use.readPictures({ root, quick });
  const { codes, read, wrong, camera, empty, still, byFormat = {}, slowest } = counts;
  for (const [format, [good, of]] of Object.entries(byFormat)) {
    log(`KIP10: ${format}: ${good} of ${of} read`);
  }
  if (slowest)
    log(`KIP10: the slowest picture is ${slowest.id}: ${slowest.ms} ms of the processor`);
  if (counts.notRead?.length > 0) log(`KIP10: not read: ${counts.notRead.join(', ')}`);
  for (const fault of counts.faults ?? []) log(`KIP10: ${fault}`);

  const values = { read: percentOf(read, codes), wrong };
  const seen = `${read} of ${codes}; without a target: one camera frame reads ${camera} of ${codes}`;
  if (quick) return { values, detail: `${seen}; no picture without a code, no builds` };

  const { startBytes, stylesheet, texts, inStart } = await use.measureBytes({ root, log });
  const detail = [
    seen,
    `the ${empty} pictures standing still give ${still} codes`,
    `stylesheet ${stylesheet} bytes`,
    `texts ${texts} bytes gzip`,
    ...(inStart.length > 0 ? [`the reader is in the start: ${inStart.join(' ')}`] : []),
  ].join(', ');
  return { values: { ...values, startBytes }, detail };
}
