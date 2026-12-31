// Runs in a process of its own (`runAll` in files.ts): makes pictures safe, some at once, and prints a
// line for each as it comes, then what they added to the memory of the process, in MB of 1,048,576
// bytes. The bytes of the pictures lie one behind the other in one file, after a line of their sizes;
// the last one is an ordinary picture, to be made when all the others are done.
import { readFileSync, writeFileSync } from 'node:fs';
import { createPictureMaker } from '../../src/images/safe.ts';
import { codecs } from '../../src/images/wasm.ts';

const status = (name: string): number =>
  Number(new RegExp(`${name}:\\s+(\\d+)`).exec(readFileSync('/proc/self/status', 'utf8'))?.[1]) /
  1024;
const say = (line: object) => process.stdout.write(`${JSON.stringify(line)}\n`);

const [path = '', wishes = '', lanes = '1'] = process.argv.slice(2);
const widths = wishes.split(',').map(Number);
const atOnce = Number(lanes);
const all = readFileSync(path);
const line = all.indexOf('\n');
const pictures: Uint8Array[] = [];
let from = line + 1;
for (const size of all.toString('latin1', 0, line).split(',').map(Number)) {
  pictures.push(new Uint8Array(all.buffer, all.byteOffset + from, size));
  from += size;
}
const ordinary = pictures.pop() as Uint8Array;
const make = createPictureMaker({ atOnce });

// The codecs belong to the process and not to a picture: they are there before the measuring starts.
const without = status('VmRSS');
if (!(await codecs())) throw new Error('no codecs');
writeFileSync('/proc/self/clear_refs', '5'); // The peak starts again from here.
const before = status('VmRSS');
let next = 0;
async function lane(): Promise<void> {
  while (next < pictures.length) {
    const at = next;
    next += 1;
    const start = performance.now();
    try {
      const answer = await make(pictures[at] as Uint8Array, { widths });
      const ms = Math.round(performance.now() - start);
      if ('error' in answer) say({ at, ms, error: answer.error });
      else {
        const files = answer.files.map((f) => ({
          width: f.width,
          bytes: Buffer.from(f.bytes).toString('base64'),
        }));
        say({ at, ms, width: answer.width, height: answer.height, files });
      }
    } catch (error) {
      say({ at, ms: Math.round(performance.now() - start), thrown: String(error) });
    }
  }
}
await Promise.all(Array.from({ length: atOnce }, lane));
const peak = status('VmHWM');
const after = await make(ordinary, { widths: [16] });
say({
  codecs: Math.round((before - without) * 10) / 10,
  added: Math.round(peak - before),
  absolute: Math.round(peak),
  ordinary: 'files' in after && after.files.length === 1,
});
