// The bundle of a child process, for the tests that run beside other files (TAS1R1). A bundle costs five
// seconds of processor time, so a test makes one for all: the product as it stands and each of its faults,
// which is asleep until the process is told its name. And esbuild takes every processor it finds, those of
// the neighbours too, unless it is held to one.
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { stop } from 'esbuild';

/** In the text of a fault: whether it is this one the process was started with. */
export const isFault = (name: string) => `((globalThis as any).kpiFault === '${name}')`;

/** What a child is started with to have the fault `name`: the same bundle, told its name first. */
export function withFault(bundle: string, name: string): string {
  const file = bundle.replace(/\.mjs$/, `-${name}.mjs`);
  const lines = [`globalThis.kpiFault = '${name}';`, `await import('./${basename(bundle)}');`, ''];
  writeFileSync(file, lines.join('\n'));
  return file;
}

/** What `work` bundles is bundled in one thread. esbuild reads that when its process starts. */
export async function inOneThread<T>(work: () => Promise<T>): Promise<T> {
  const before = process.env.GOMAXPROCS;
  await stop();
  process.env.GOMAXPROCS = '1';
  try {
    return await work();
  } finally {
    if (before === undefined) delete process.env.GOMAXPROCS;
    else process.env.GOMAXPROCS = before;
    // The next one to bundle in this process has its own threads again.
    await stop();
  }
}
