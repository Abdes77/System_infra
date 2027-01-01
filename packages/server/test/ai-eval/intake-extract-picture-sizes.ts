// Measures the sizes of the bands of a drawn page of `intake.extract` (TIMPU3S05B, design Q40.456):
// the half `tune` of the made-up scans, photos and handwritten pages is read with bands of 896 and of
// 448 pixel rows and, live, at each effort; per size and effort the turns, tokens, seconds and rows
// right are printed, then the largest size at which at least 95 % of turns end within 12 s. On the
// stand-in it runs once, only to prove that it works: its seconds mean nothing. `LIMITS` is not
// changed here.
//   pnpm exec tsx --tsconfig packages/server/tsconfig.json \
//     packages/server/test/ai-eval/intake-extract-picture-sizes.ts [--live] [--efforts medium,high]
import { parseArgs } from 'node:util';
// @ts-expect-error -- a plain .mjs of tools/, without types
import { p95 } from '../../../../tools/kpi/jobs.mjs';
// @ts-expect-error -- a plain .mjs of tools/, without types
import { median } from '../../../../tools/kpi/k3-compare.mjs';
import { AI_EFFORTS, type AiEffort } from '../../src/ai/tasks.ts';
import { loadPictureCases, PICTURE_HALVES } from './intake-extract-picture-case.ts';
import { pictureFigures } from './intake-extract-picture-checks.ts';
import { runPictureCase } from './intake-extract-picture-run.ts';
import { shareWithin, TURN_GOOD_SECONDS, TURN_GOOD_SHARE } from './intake-extract-sizes.ts';
import { clearModelSettings } from './runner.ts';

/** The sizes that are compared: the pixel rows of a band. The first is the design's. */
export const BAND_SIZES = [896, 448] as const;

export interface BandFigures {
  bandRows: number;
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
export function chooseBandRows(
  figures: readonly Pick<BandFigures, 'bandRows' | 'effort' | 'share'>[],
): Record<string, number | null> {
  const chosen: Record<string, number | null> = {};
  for (const { effort, bandRows, share } of figures) {
    chosen[effort] ??= null;
    if (share === null || share < TURN_GOOD_SHARE) continue;
    if (bandRows > (chosen[effort] ?? 0)) chosen[effort] = bandRows;
  }
  return chosen;
}

const fixed = (value: number | null, places: number) =>
  value === null ? '-' : value.toFixed(places);

/** The lines that are printed for the figures of a run. */
export function bandLines(figures: readonly BandFigures[], live: boolean): string[] {
  const lines = figures.map(
    (f) =>
      `bands of ${f.bandRows} rows, effort ${f.effort}: ${f.turns} turns, ${f.tokens} tokens, ` +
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
  for (const [effort, bandRows] of Object.entries(chooseBandRows(figures))) {
    lines.push(
      bandRows === null
        ? `effort ${effort}: no size has ${TURN_GOOD_SHARE * 100} % of turns within ${TURN_GOOD_SECONDS} s`
        : `effort ${effort}: the largest good size is bands of ${bandRows} rows`,
    );
  }
  return lines;
}

/** Reads the half `tune` at every size and effort. */
export async function measureBands(
  live: boolean,
  efforts: readonly AiEffort[],
): Promise<BandFigures[]> {
  if (!live) clearModelSettings();
  const cases = loadPictureCases().filter(
    (c) => c.kind === 'quality' && PICTURE_HALVES.tune.includes(c.document ?? ''),
  );
  const figures: BandFigures[] = [];
  const operator = process.env.AI_TASK_OVERRIDES;
  try {
    for (const bandRows of BAND_SIZES) {
      // The stand-in knows no effort: once is enough.
      for (const effort of live ? efforts : efforts.slice(0, 1)) {
        if (live) {
          process.env.AI_TASK_OVERRIDES = JSON.stringify({
            'intake.extract': { model: 'default', effort },
          });
        }
        const runs = [];
        const seconds: number[] = [];
        let turns = 0;
        let tokens = 0;
        for (const c of cases) {
          const outcome = await runPictureCase(c, { live, limits: { bandRows } });
          runs.push({ case: c, outcome });
          seconds.push(...outcome.turnSeconds);
          turns += outcome.turns;
          tokens += outcome.usage.input + outcome.usage.output;
        }
        const score = pictureFigures(runs).half.tune;
        figures.push({
          bandRows,
          effort: live ? effort : '-',
          turns,
          tokens,
          medianSeconds: seconds.length === 0 ? null : median(seconds),
          p95Seconds: p95(seconds),
          share: shareWithin(seconds, turns),
          rowsRight: score.rowsRight,
          rows: score.rows,
          error: score.error,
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
  measure: typeof measureBands = measureBands,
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
    print.err(`intake-extract-picture-sizes: ${(error as Error).message.split('\n')[0]}`);
    return 2;
  }
  if (live && (!process.env.ANTHROPIC_API_KEY || !process.env.AI_MODEL)) {
    print.err(
      'intake-extract-picture-sizes: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run',
    );
    return 2;
  }
  for (const line of bandLines(await measure(live, efforts), live)) print.out(line);
  return 0;
}

if (process.argv[1]?.endsWith('ai-eval/intake-extract-picture-sizes.ts')) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`intake-extract-picture-sizes: ${(error as Error)?.stack ?? error}`);
      process.exit(1);
    },
  );
}
