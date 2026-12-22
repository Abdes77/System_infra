// The three plain-JavaScript files of the script runtime (design part 19, 2.6 and 4.1), as text,
// for the sandbox adapters that deploy them beside `script.mjs`. Only `@erp/script-sandbox` may
// import `@erp/script-sdk/runtime` (`pnpm check:imports`).
import { readFileSync } from 'node:fs';

export interface RuntimeFiles {
  'core.mjs': string;
  'worker.mjs': string;
  'node.mjs': string;
}

let cached: RuntimeFiles | undefined;

const read = (name: keyof RuntimeFiles): string =>
  readFileSync(new URL(`../runtime/${name}`, import.meta.url), 'utf8');

/** The runtime files, read once and kept. */
export function runtimeFiles(): RuntimeFiles {
  cached ??= {
    'core.mjs': read('core.mjs'),
    'worker.mjs': read('worker.mjs'),
    'node.mjs': read('node.mjs'),
  };
  return { ...cached };
}
