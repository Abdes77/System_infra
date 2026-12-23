// Runs in a process of its own (`run` in files.ts): makes one picture safe and prints what that added
// to the memory of the process, in MB of 1,048,576 bytes, and how long it took.
import { readFileSync, writeFileSync } from 'node:fs';
import { safePicture } from '../../src/images/safe.ts';

const status = (name: string): number =>
  Number(new RegExp(`${name}:\\s+(\\d+)`).exec(readFileSync('/proc/self/status', 'utf8'))?.[1]) /
  1024;

const [path = '', wishes = ''] = process.argv.slice(2);
const bytes = new Uint8Array(readFileSync(path));
writeFileSync('/proc/self/clear_refs', '5'); // The peak starts again from here.
const before = status('VmRSS');
const start = performance.now();
const answer = await safePicture(bytes, { widths: wishes.split(',').map(Number) });
const ms = Math.round(performance.now() - start);
const peak = status('VmHWM');
const made =
  'error' in answer
    ? answer
    : { width: answer.width, height: answer.height, widths: answer.files.map((f) => f.width) };
console.log(
  JSON.stringify({ ...made, added: Math.round(peak - before), absolute: Math.round(peak), ms }),
);
