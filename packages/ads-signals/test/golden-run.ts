// The golden file: what the nine functions answer to the 10,000 generated cases, as one SHA-256 per
// function and block (spec Q41.210). Runs under plain `node`, from any folder:
//   node --experimental-strip-types packages/ads-signals/test/golden-run.ts
//     prints the whole object; `--write` writes it to test/golden.json, `--block <0 to 9>` prints the
//     nine digests of one block.
// Another digest is another answer: write the file again only in the commit that changes a formula, with
// a line in docs/DECISIONS.md.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  anomaly,
  compareRates,
  fatigue,
  pacing,
  rates,
  smoothedRate,
  splitBudget,
  totals,
  waste,
} from '../src/index.ts';
import { BLOCKS, COUNT, FUNCTIONS, type FunctionName, generateBlock, SEED } from './generate.ts';

export type Functions = Readonly<Record<FunctionName, (...args: never[]) => unknown>>;
export const PACKAGE: Functions = {
  totals,
  rates,
  smoothedRate,
  pacing,
  waste,
  anomaly,
  fatigue,
  compareRates,
  splitBudget,
};

export const call = (functions: Functions, fn: FunctionName, args: readonly unknown[]): unknown =>
  (functions[fn] as (...args: readonly unknown[]) => unknown)(...args);

/** One JSON text with sorted members. What JSON cannot hold or would change is an error, never hidden. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join()}]`;
  if (typeof value === 'object' && value !== null) {
    const members = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${members.map(([name, x]) => `${JSON.stringify(name)}:${canonical(x)}`).join()}}`;
  }
  const isNumber = typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0);
  if (isNumber || value === null || ['string', 'boolean'].includes(typeof value)) {
    return JSON.stringify(value);
  }
  throw new Error(`a result holds ${Object.is(value, -0) ? '-0' : String(value)}`);
}

export type Digests = Record<FunctionName, string>;

/** The SHA-256 of each function's 1,000 results in `block`, one canonical text per line. */
export function digestsOf(block: number): Digests {
  const digests = FUNCTIONS.map((fn) => {
    const hash = createHash('sha256');
    for (const args of generateBlock(fn, block)) {
      hash.update(`${canonical(call(PACKAGE, fn, args))}\n`);
    }
    return [fn, hash.digest('hex')] as const;
  });
  return Object.fromEntries(digests) as Digests;
}

function main(args: readonly string[]): void {
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
  const [option, block, ...more] = args;
  if (option === '--block' && /^\d$/.test(block ?? '') && more.length === 0) {
    print(digestsOf(Number(block)));
    return;
  }
  if (args.length > 1 || (option !== undefined && option !== '--write')) {
    console.error('usage: golden-run.ts [--write | --block <0 to 9>]');
    process.exitCode = 2;
    return;
  }
  const blocks = Array.from({ length: BLOCKS }, (_, i) => digestsOf(i));
  const golden = { seed: SEED, count: COUNT, blocks };
  if (option === undefined) print(golden);
  else {
    const file = fileURLToPath(new URL('golden.json', import.meta.url));
    writeFileSync(file, `${JSON.stringify(golden, null, 2)}\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
