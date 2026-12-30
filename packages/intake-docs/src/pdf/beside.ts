// Prose that stands beside a table or beside other prose: its lines have nothing to do with what
// stands beside them, so tables are looked for without them (design 10.1, "PDF tables").
import { LINE_RULES, rowsOf } from './columns.ts';
import type { TextRun } from './runs.ts';
import { isProse, TABLE_RULES } from './tables.ts';

/** The numbers beside `LINE_RULES` and `TABLE_RULES`, in heights when nothing else is said. */
const BESIDE = Object.freeze({
  /** Lines of one text begin this near to each other, and their distances are this even. */
  start: 0.5,
  even: 0.1,
  /** Paragraphs of one column stand at most this far apart. */
  apart: 3,
  /** Rows of other text beside one paragraph. */
  rows: 3,
  /** Part of the distance of the lines by which the rows stand off them differently. In a table a
   * text of many lines stands off its row in the same way everywhere. */
  drift: 0.2,
});

interface Flow {
  runs: TextRun[];
  gaps: (number | null)[];
  /** From line to line; 0 while there is one. */
  pitch: number;
}
const lastOf = ({ runs }: Flow): TextRun => runs.at(-1) as TextRun;
const widthOf = ({ box }: TextRun): number => box.x1 - box.x0;
const startOf = (run: TextRun): number => (run.dir === 'rtl' ? run.box.x1 : run.box.x0);
const isSameText = (one: TextRun, two: TextRun): boolean =>
  one.dir === two.dir &&
  Math.abs(startOf(one) - startOf(two)) <= BESIDE.start * one.height &&
  Math.abs(one.height - two.height) <= TABLE_RULES.size * one.height;

/** Runs under each other at an even distance. */
function flowsOf(runs: readonly TextRun[]): Flow[] {
  const done: Flow[] = [];
  let open: Flow[] = [];
  for (const run of runs.toSorted((one, two) => one.baseline - two.baseline)) {
    const least = TABLE_RULES.lineLeast * run.height;
    const most = TABLE_RULES.line * run.height;
    open = open.filter((flow) => {
      const isNear = run.baseline - lastOf(flow).baseline <= 2 * most;
      if (!isNear) done.push(flow);
      return isNear;
    });
    const flow = open.find((one) => {
      const gap = run.baseline - lastOf(one).baseline;
      const isEven = one.pitch === 0 || Math.abs(gap - one.pitch) <= BESIDE.even * run.height;
      return gap >= least && gap <= most && isEven && isSameText(lastOf(one), run);
    });
    if (flow) {
      const gap = run.baseline - lastOf(flow).baseline;
      flow.pitch ||= gap;
      flow.runs.push(run);
      flow.gaps.push(gap);
    } else open.push({ runs: [run], gaps: [null], pitch: 0 });
  }
  return [...done, ...open];
}

/** Whether rows of other text stand beside `flow` and not on its lines. `prose`: the runs of all
 * such flows of the page. */
function isApart(
  flow: Flow,
  rows: ReturnType<typeof rowsOf>,
  prose: ReadonlySet<TextRun>,
): boolean {
  const { runs, pitch } = flow;
  const [first, last] = [runs[0] as TextRun, lastOf(flow)];
  const left = Math.min(...runs.map(({ box }) => box.x0)) - LINE_RULES.gutter * first.height;
  const right = Math.max(...runs.map(({ box }) => box.x1)) + LINE_RULES.gutter * first.height;
  const near = LINE_RULES.baseline * first.height;
  // Between two texts of one row, or under a name in line with other names, it is a column of a table.
  let isColumn = false;
  const isShort =
    widthOf(first) < TABLE_RULES.proseFull * Math.max(...runs.map((run) => widthOf(run)));
  const offs = rows.flatMap((row) => {
    const { baseline } = row;
    if (baseline < first.baseline - near || baseline > last.baseline + near) return [];
    const beside = row.runs.filter(({ box }) => box.x1 <= left || box.x0 >= right);
    if (beside.length === 0) return [];
    const other = beside.filter((run) => !prose.has(run));
    const isBetween =
      other.some(({ box }) => box.x1 <= left) && other.some(({ box }) => box.x0 >= right);
    const isNamed = isShort && other.length > 0 && Math.abs(baseline - first.baseline) <= near;
    if (isBetween || isNamed) isColumn = true;
    const off = (baseline - first.baseline) / pitch;
    return [{ off: off - Math.floor(off), isProse: beside.some((run) => prose.has(run)) }];
  });
  const isOff = (one: number, two: number): boolean => {
    const away = Math.abs(one - two);
    return Math.min(away, 1 - away) > BESIDE.drift;
  };
  const between = offs.filter(({ off, isProse: is }) => is && isOff(off, 0));
  const drifts = offs.some(({ off }) => isOff(off, offs[0]?.off ?? 0));
  return !isColumn && (between.length >= BESIDE.rows || (offs.length >= BESIDE.rows && drifts));
}

/** The runs of prose that has other text beside it. */
export function proseBeside(runs: readonly TextRun[]): Set<TextRun> {
  const out = new Set<TextRun>();
  const flows = flowsOf(runs).filter((flow) => flow.runs.length >= 2);
  const long = flows.filter(
    ({ runs: own, gaps }) =>
      own.length >= LINE_RULES.gutterLines && isProse(own, gaps, (own[0] as TextRun).height),
  );
  if (long.length === 0) return out;
  const rows = rowsOf(runs);
  const prose = new Set(long.flatMap((flow) => flow.runs));
  const found = long.filter((flow) => isApart(flow, rows, prose));
  const rest = new Set(flows.filter((flow) => !found.includes(flow)));
  // With the paragraphs over and under it.
  for (let flow = found.pop(); flow; flow = found.pop()) {
    for (const run of flow.runs) out.add(run);
    const [first, last] = [flow.runs[0] as TextRun, lastOf(flow)];
    for (const other of rest) {
      const [top, foot] = [other.runs[0] as TextRun, lastOf(other)];
      const away = Math.max(top.baseline - last.baseline, first.baseline - foot.baseline);
      const isEven = Math.abs(other.pitch - flow.pitch) <= BESIDE.even * first.height;
      if (away <= 0 || away > BESIDE.apart * first.height || !isEven || !isSameText(first, top)) {
        continue;
      }
      rest.delete(other);
      found.push(other);
    }
  }
  return out;
}
