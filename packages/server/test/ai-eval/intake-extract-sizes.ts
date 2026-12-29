// Measures the sizes of the pieces of `intake.extract` (TIMPU2S06B, design Q40.439): the half
// `tune` of the made-up documents is read at three sizes and, live, at each effort; per size and
// effort the turns, tokens, seconds and rows right are printed, then the largest size at which at
// least 95 % of turns end within 12 s. On the stand-in it runs once, only to prove that it works:
// its seconds mean nothing. `LIMITS` is not changed here; with figures of a live run it is set by
// hand and read once on the half `read`.
//   pnpm exec tsx --tsconfig packages/server/tsconfig.json \
//     packages/server/test/ai-eval/intake-extract-sizes.ts [--live] [--efforts medium,high]
import { parseArgs } from 'node:util';
// @ts-expect-error -- a plain .mjs of tools/, without types
import { p95 } from '../../../../tools/kpi/jobs.mjs';
// @ts-expect-error -- a plain .mjs of tools/, without types
import { median } from '../../../../tools/kpi/k3-compare.mjs';
import { AI_EFFORTS, type AiEffort } from '../../src/ai/tasks.ts';
import { HALVES, loadExtractCases } from './intake-extract-case.ts';
import { readCaseDocuments, scoreGroups } from './intake-extract-checks.ts';
import { runExtractCase } from './intake-extract-run.ts';
import { clearModelSettings } from './runner.ts';

/** The sizes that are compared: characters or lines of one piece, whichever comes first. */
export const SIZES = [
  { pieceChars: 750, pieceLines: 10 },
  { pieceChars: 1_500, pieceLines: 20 },
  { pieceChars: 3_000, pieceLines: 40 },
] as const;
export type Size = (typeof SIZES)[number];

export const TURN_GOOD_SECONDS = 12;
export const TURN_GOOD_SHARE = 0.95;

/**
 * The share of the turns that ended within 12 s. `turns` counts every paid turn, `seconds` only the
 * answered ones: a turn without an answer counts as too slow. Null when there was no turn.
 */
export function shareWithin(seconds: readonly number[], turns: number): number | null {
  const all = Math.max(turns, seconds.length);
  return all === 0 ? null : seconds.filter((s) => s <= TURN_GOOD_SECONDS).length / all;
}

export interface SizeFigures {
  size: Size;
  effort: string;
  turns: number;
  tokens: number;
  medianSeconds: number | null;
  p95Seconds: number | null;
  share: number | null;
  rowsRight: number;
  rows: number;
  error: number;
}

/** Per effort, the largest size at which at least 95 % of turns end within 12 s; null if none. */
export function chooseSizes(
  figures: readonly Pick<SizeFigures, 'size' | 'effort' | 'share'>[],
): Record<string, Size | null> {
  const chosen: Record<string, Size | null> = {};
  for (const { effort, size, share } of figures) {
    chosen[effort] ??= null;
    if (share === null || share < TURN_GOOD_SHARE) continue;
    const best = chosen[effort];
    if (!best || size.pieceChars > best.pieceChars) chosen[effort] = size;
  }
  return chosen;
}

const sizeName = (size: Size) => `${size.pieceChars} characters or ${size.pieceLines} lines`;
const fixed = (value: number | null, places: number) =>
  value === null ? '-' : value.toFixed(places);

/** The lines that are printed for the figures of a run. */
export function sizeLines(figures: readonly SizeFigures[], live: boolean): string[] {
  const lines = figures.map(
    (f) =>
      `${sizeName(f.size)}, effort ${f.effort}: ${f.turns} turns, ${f.tokens} tokens, ` +
      `median ${fixed(f.medianSeconds, 2)} s, p95 ${fixed(f.p95Seconds, 2)} s, ` +
      `${fixed(f.share === null ? null : f.share * 100, 1)} % of turns within ${TURN_GOOD_SECONDS} s, ` +
      `rows right ${f.rowsRight} of ${f.rows}, error ${f.error.toFixed(3)}`,
  );
  if (!live) {
    lines.push(
      'stand-in answers: the seconds mean nothing and no size is chosen; LIMITS stays as it is',
    );
    return lines;
  }
  for (const [effort, size] of Object.entries(chooseSizes(figures))) {
    lines.push(
      size
        ? `effort ${effort}: the largest good size is ${sizeName(size)}`
        : `effort ${effort}: no size has ${TURN_GOOD_SHARE * 100} % of turns within ${TURN_GOOD_SECONDS} s`,
    );
  }
  return lines;
}

/** Reads the half `tune` at every size and effort. */
export async function measureSizes(
  live: boolean,
  efforts: readonly AiEffort[],
): Promise<SizeFigures[]> {
  if (!live) clearModelSettings();
  const cases = loadExtractCases().filter(
    (c) => c.kind === 'quality' && HALVES.tune.includes(c.document ?? ''),
  );
  const documents = await readCaseDocuments(cases);
  const figures: SizeFigures[] = [];
  const operator = process.env.AI_TASK_OVERRIDES;
  try {
    for (const size of SIZES) {
      // The stand-in knows no effort: once is enough.
      for (const effort of live ? efforts : efforts.slice(0, 1)) {
        if (live) {
          process.env.AI_TASK_OVERRIDES = JSON.stringify({
            'intake.extract': { model: 'default', effort },
          });
        }
        const items = [];
        const seconds: number[] = [];
        let turns = 0;
        let tokens = 0;
        for (const c of cases) {
          const document = documents.get(c.id);
          if (!document) throw new Error(`${c.id} has no document`);
          const outcome = await runExtractCase(c, document, { live, limits: size });
          items.push({ case: c, document, outcome });
          seconds.push(...outcome.turnSeconds);
          turns += outcome.turns;
          tokens += outcome.usage.input + outcome.usage.output;
        }
        const score = scoreGroups(items).half.tune;
        figures.push({
          size,
          effort: live ? effort : '-',
          turns,
          tokens,
          medianSeconds: seconds.length === 0 ? null : median(seconds),
          p95Seconds: p95(seconds),
          share: shareWithin(seconds, turns),
          rowsRight: score?.rowsRight ?? 0,
          rows: score?.expectedRows ?? 0,
          error: score?.error ?? 0,
        });
      }
    }
  } finally {
    if (live) {
      if (operator === undefined) delete process.env.AI_TASK_OVERRIDES;
      else process.env.AI_TASK_OVERRIDES = operator;
    }
  }
  return figures;
}

/** The command: exit 0 (measured), 2 (bad argument, or `--live` without a key: nothing run). */
export async function main(
  argv: readonly string[],
  print: { out: (line: string) => void; err: (line: string) => void } = {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  },
  measure: typeof measureSizes = measureSizes,
): Promise<number> {
  let live: boolean;
  let efforts: AiEffort[];
  try {
    const { values } = parseArgs({
      args: [...argv],
      strict: true,
      allowPositionals: false,
      options: { live: { type: 'boolean' }, efforts: { type: 'string' } },
    });
    live = values.live === true;
    efforts = (values.efforts ?? 'medium,high').split(',').map((e) => e.trim()) as AiEffort[];
    const bad = efforts.find((e) => !(AI_EFFORTS as readonly string[]).includes(e));
    if (bad !== undefined) throw new Error(`--efforts entries must be ${AI_EFFORTS.join(', ')}`);
  } catch (error) {
    print.err(`intake-extract-sizes: ${(error as Error).message.split('\n')[0]}`);
    return 2;
  }
  if (live && (!process.env.ANTHROPIC_API_KEY || !process.env.AI_MODEL)) {
    print.err('intake-extract-sizes: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run');
    return 2;
  }
  for (const line of sizeLines(await measure(live, efforts), live)) print.out(line);
  return 0;
}

if (process.argv[1]?.endsWith('ai-eval/intake-extract-sizes.ts')) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`intake-extract-sizes: ${(error as Error)?.stack ?? error}`);
      process.exit(1);
    },
  );
}
