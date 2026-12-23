// What the counts of KTB5 say: every figure against its limit, and the reading for autobuild/kpi.json. Pure.
import { KINDS, trueLead } from './rows.mjs';

/** Below this many seconds the time target is met. */
export const TIME_TARGET_S = 300;
/** Up to this many seconds a reading with every figure inside its limit is "missed on time only". */
export const TIME_LIMIT_S = 600;

export const TARGET =
  'wrong winner and wrongly worse each <= 3.5 % in every row of equal versions; dropped by any of four goals <= 3.75 % ' +
  '(guard goals of which one is "more is better"); half again as good found >= 95 %; sound split called broken <= 0.5 %; ' +
  'lead shown within 2 % of the true lead; largest tenth pays 40 % less (limit of the method, not a pass of it): ' +
  'winner <= 16.0, 8.3, 6.2 % and apply <= 8.9, 2.8, 2.6 % at sigma 1, 1.5, 2; under 300 s';

const trim = (number, digits) => String(Number(number.toFixed(digits)));
export const percent = (part) => `${trim(part * 100, 2)} %`;
const whole = (count) => count.toLocaleString('en-US');

/**
 * One figure of a row. `strain` is above 1 when the limit is broken; null without a limit. Counts are compared as whole
 * numbers, so a figure that is exactly the limit is inside it.
 */
function figureOf({ what, count, max, min, off }, tally, drawing) {
  const { runs } = tally;
  if (!(runs > 0)) throw new Error(`no run was counted for "${what}"`);
  if (off !== undefined) {
    const part = tally[count] / runs / trueLead(drawing) - 1;
    const limit = off / 10_000;
    return {
      what,
      part,
      isInside: Math.abs(part) <= limit,
      strain: Math.abs(part) / limit,
      text: `${what} ${part < 0 ? '' : '+'}${percent(part)} off the true lead`,
      limitText: `limit ${percent(limit)}`,
    };
  }
  const found = tally[count];
  const part = found / runs;
  const text = `${what} ${percent(part)} (${whole(found)} of ${whole(runs)})`;
  if (min !== undefined) {
    const isInside = found * 10_000 >= min * runs;
    const strain = (runs - found) / (runs * (1 - min / 10_000));
    return { what, part, isInside, strain, text, limitText: `at least ${percent(min / 10_000)}` };
  }
  const limit = typeof max === 'object' ? max[drawing.goal.sigma] : max;
  if (limit === undefined)
    return { what, part, isInside: true, strain: null, text, limitText: 'no limit' };
  return {
    what,
    part,
    isWrongShare: true,
    isInside: found * 10_000 <= limit * runs,
    strain: part / (limit / 10_000),
    text,
    limitText: `limit ${percent(limit / 10_000)}`,
  };
}

/** Every row with its figures, in the order of the drawings. */
export const rowsOf = (drawings, tallies) =>
  drawings.flatMap((drawing, index) =>
    drawing.judges.map(({ kind, name }, judge) => ({
      kind,
      name,
      figures: KINDS[kind].figures.map((figure) =>
        figureOf(figure, tallies[index][judge], drawing),
      ),
    })),
  );

const maxBy = (list, of) => list.reduce((best, one) => (of(one) > of(best) ? one : best));

/** The figures outside their limit, as the lines that are printed. */
export const missesOf = (rows) =>
  rows.flatMap(({ name, figures }) =>
    figures
      .filter(({ isInside }) => !isInside)
      .map(({ text, limitText }) => `target missed: ${text}, ${limitText}, in "${name}"`),
  );

/**
 * The reading: `verdict` is `met`, `time` (every figure inside its limit, but 300 to 600 s) or `missed`.
 * `value` is the largest wrong share, in per cent, of the rows with a limit.
 */
export function readingOf(rows, seconds) {
  const misses = missesOf(rows);
  let verdict = 'met';
  if (misses.length > 0 || seconds > TIME_LIMIT_S) verdict = 'missed';
  else if (seconds >= TIME_TARGET_S) verdict = 'time';

  const figures = rows.flatMap(({ kind, name, figures }) =>
    figures.map((figure) => ({ ...figure, kind, name })),
  );
  const wrong = maxBy(
    figures.filter(({ isWrongShare }) => isWrongShare),
    ({ part }) => part,
  );
  const parts = [
    `largest wrong share in ${KINDS[wrong.kind].short}, ${wrong.name}; worst row of each kind`,
  ];
  for (const [kind, { short, figures: kinds }] of Object.entries(KINDS)) {
    for (const { what } of kinds) {
      const those = figures.filter((figure) => figure.kind === kind && figure.what === what);
      if (those.length === 0) continue;
      const worst = maxBy(those, ({ strain, part }) => strain ?? part);
      parts.push(`${short}, ${worst.name}: ${worst.text}, ${worst.limitText}`);
    }
  }
  parts.push(`${trim(seconds, 1)} s`);
  if (verdict === 'missed') {
    const late = seconds > TIME_LIMIT_S ? [`target missed: ${trim(seconds, 1)} s`] : [];
    parts.unshift(...misses, ...late);
  }
  if (verdict === 'time') parts.unshift(`missed on time only: ${trim(seconds, 1)} s`);
  return {
    verdict,
    misses,
    value: Number((wrong.part * 100).toFixed(2)),
    pass: verdict === 'met',
    detail: parts.join('; '),
  };
}

/** What is printed of every row, a title before each kind. */
export function tableOf(rows) {
  const lines = [];
  for (const [kind, { title }] of Object.entries(KINDS)) {
    const those = rows.filter((row) => row.kind === kind);
    if (those.length === 0) continue;
    lines.push(`${title}:`);
    for (const { name, figures } of those) {
      const told = figures.map(
        ({ text, limitText, isInside }) => `${text}, ${limitText}${isInside ? '' : ' MISSED'}`,
      );
      lines.push(`  ${name}: ${told.join('; ')}`);
    }
  }
  return lines;
}

/** With `--gate` 1 unless the target is met or missed on time only; else 0. */
export const exitCodeOf = (verdict, isGate) => (isGate && verdict === 'missed' ? 1 : 0);
