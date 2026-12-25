// The independent proof (design 10.1): `node --import tsx packages/ads/test/independent/run.ts --histories
// 20000 --seed <n>`. Exits 1 when a history passes a limit, or when a guard with a hole is not found out.
// A history is known by the seed and its number, so any one can be played again: `--only <number>`, with a hole
// in the guard `--hole <name>`. `--holes no` leaves out the guards with a hole, to look at more seeds.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { HOLES, type Hole, play } from './history.ts';

/** Histories of one piece of work; which history is in which piece depends on nothing else. */
const PIECE = 50;
const SHOWN = 20;

interface Part {
  histories: number;
  violations: { number: number; what: string }[];
  counts: Record<string, number>;
}

const text = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
function whole(name: string, otherwise: number): number {
  const given = text(name);
  const n = given === undefined ? otherwise : Number(given);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`--${name} ${given}: no whole number`);
  return n;
}
const holeOf = (name: string | undefined): Hole | null =>
  HOLES.find((hole) => hole === name) ?? null;

function playPiece(seed: number, first: number, count: number, hole: Hole | null): Part {
  const part: Part = { histories: count, violations: [], counts: {} };
  for (let number = first; number < first + count; number++) {
    const { violations, counts } = play(seed, number, hole);
    for (const what of violations) part.violations.push({ number, what });
    for (const [name, n] of Object.entries(counts))
      part.counts[name] = (part.counts[name] ?? 0) + n;
  }
  return part;
}

/** Hands out the pieces, one child per processor, until all are played or one is enough. */
async function playAll(seed: number, histories: number, hole: Hole | null): Promise<Part> {
  const all: Part = { histories: 0, violations: [], counts: {} };
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, availableParallelism()) }, async () => {
      while (next < histories && !(hole !== null && all.violations.length > 0)) {
        const first = next;
        // a child plays several pieces, because starting one takes longer than a piece
        const count = Math.min(hole === null ? 20 * PIECE : 4 * PIECE, histories - first);
        next += count;
        const part = await child([
          '--piece',
          `${first}`,
          '--count',
          `${count}`,
          '--seed',
          `${seed}`,
          ...(hole === null ? [] : ['--hole', hole]),
        ]);
        all.histories += part.histories;
        all.violations.push(...part.violations);
        for (const [name, n] of Object.entries(part.counts))
          all.counts[name] = (all.counts[name] ?? 0) + n;
      }
    }),
  );
  all.violations.sort((a, b) => a.number - b.number);
  return all;
}

function child(args: string[]): Promise<Part> {
  return new Promise((done, failed) => {
    const running = spawn(
      process.execPath,
      ['--import', 'tsx', fileURLToPath(import.meta.url), ...args],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let said = '';
    running.stdout.on('data', (data: Buffer) => {
      said += data.toString();
    });
    running.on('error', failed);
    running.on('close', (code) => {
      if (code === 0) done(JSON.parse(said));
      else failed(new Error(`a child ended with ${code}`));
    });
  });
}

async function main(): Promise<number> {
  const seed = whole('seed', 1);
  const only = text('only');
  const piece = text('piece');
  if (only !== undefined) {
    const told = play(seed, whole('only', 0), holeOf(text('hole')));
    console.log(JSON.stringify(told, null, 1));
    return told.violations.length > 0 ? 1 : 0;
  }
  if (piece !== undefined) {
    const part = playPiece(seed, whole('piece', 0), whole('count', PIECE), holeOf(text('hole')));
    process.stdout.write(JSON.stringify(part));
    return 0;
  }
  const histories = whole('histories', 20_000);
  const began = Date.now();
  const { violations, counts, histories: played } = await playAll(seed, histories, null);
  for (const { number, what } of violations.slice(0, SHOWN))
    console.log(`history ${number}: ${what}`);
  if (violations.length > SHOWN) console.log(`and ${violations.length - SHOWN} more`);
  const seconds = () => Math.round((Date.now() - began) / 1000);
  console.log(
    `independent: ${played} histories, seed ${seed}, ${violations.length} violations, ${seconds()} s`,
  );
  console.log(JSON.stringify(counts));
  let code = violations.length > 0 || played !== histories ? 1 : 0;
  // can it see? A guard with a hole must be found out
  for (const hole of text('holes') === 'no' ? [] : HOLES) {
    const found = await playAll(seed, Math.min(histories, 20_000), hole);
    const [first] = found.violations;
    console.log(
      first === undefined
        ? `hole ${hole}: not found in ${found.histories} histories`
        : `hole ${hole}: found, history ${first.number}: ${first.what}`,
    );
    if (first === undefined) code = 1;
  }
  console.log(`independent: exit ${code} after ${seconds()} s`);
  return code;
}

process.exitCode = await main();
