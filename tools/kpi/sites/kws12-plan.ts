// The plan of KWS12 (./kws12.mjs): how many companies and page views, how they are shared out, when
// each page view arrives, and the small sums everybody needs. Pure: no database and no clock.

/** One run: the whole one, or a trial of 20 companies for the tests. */
export interface Plan {
  small: boolean;
  /** Which company has how many page views: from `from` to `to` (counted from 1), about `each`. */
  shares: readonly { from: number; to: number; each: number }[];
  companies: number;
  /** The least page views the run must have had. */
  least: number;
  /** The companies a flood comes to, by number; the first of them is the one of the route. */
  flooded: readonly number[];
  /** At each of them: so many visitors send for so many minutes all they can. */
  flood: { visitors: number; minutes: number };
  /** Processes of the worker. */
  workers: number;
  /** At least so many running jobs are killed. */
  kills: number;
  /** The waves after the first one that come faster than in life, and the pause between two. */
  storm: number;
  waveMs: number;
  /** The waves at the speed of life, a minute of page views each; the flood at the route beside the later half. */
  steady: number;
  steadyMs: number;
  /** The part of the time range that is there when the workers start. */
  night: number;
  /** How long the automation jobs are measured without the folding. */
  quietMs: number;
  /** Automation jobs a second. */
  probes: number;
  /** The flood at the route: messages a minute of the /56, the /48 and the strangers; and for how long. */
  route: { line: number; block: number; strangers: number; ms: number };
  /** The queue's waiting times are put forward by hand: a trial must not wait for minutes. */
  hurried: boolean;
}

/** The page views are spread over so many minutes before the run. */
export const RANGE_MINUTES = 720;

export const WHOLE: Plan = {
  small: false,
  shares: [
    { from: 1, to: 1, each: 1_000_000 },
    { from: 2, to: 50, each: 41_000 },
    { from: 51, to: 1_000, each: 4_200 },
    { from: 1_001, to: 5_000, each: 680 },
  ],
  companies: 5_000,
  least: 10_000_000,
  flooded: [51, 52, 53, 54, 55],
  flood: { visitors: 20, minutes: 60 },
  workers: 4,
  kills: 200,
  storm: 12,
  waveMs: 60_000,
  steady: 8,
  steadyMs: 60_000,
  night: 0.4,
  quietMs: 240_000,
  probes: 5,
  route: { line: 1_500, block: 2_000, strangers: 1_000, ms: 240_000 },
  hurried: false,
};

export const SMALL: Plan = {
  small: true,
  shares: [
    { from: 1, to: 1, each: 1_000 },
    { from: 2, to: 5, each: 900 },
    { from: 6, to: 20, each: 220 },
  ],
  companies: 20,
  least: 10_000,
  flooded: [6, 7, 8, 9, 10],
  flood: { visitors: 4, minutes: 4 },
  workers: 2,
  kills: 2,
  storm: 4,
  waveMs: 3_000,
  steady: 2,
  steadyMs: 2_000,
  night: 0.5,
  quietMs: 2_000,
  probes: 5,
  // More than twice what a network may send in a minute, so that a minute's edge in between hides nothing.
  route: { line: 16_000, block: 21_000, strangers: 3_000, ms: 6_000 },
  hurried: true,
};

/** The waves of a plan: 0 is there at the start, then those of the storm, then the steady ones. */
export const lastWave = (plan: Plan): number => plan.storm + plan.steady;

/** The value at the share `q` (nearest rank); null for an empty list. */
export function rank(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)] ?? null;
}

export interface Times {
  n: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
}
export const timesOf = (values: readonly number[]): Times => ({
  n: values.length,
  p50: rank(values, 0.5),
  p95: rank(values, 0.95),
  max: rank(values, 1),
});

/** One run of the job `sites.visits`, as the worker told it; times in milliseconds since 1970. */
export interface FoldRun {
  tenant: string;
  /** When its queue job was made. */
  queued: number;
  start: number;
  /** Null: the process was killed. */
  end: number | null;
  /** The job asked for another run. */
  again: boolean;
}

/** A company from the tick that queued its job until nothing is left of what it had. */
export interface Turn {
  tenant: string;
  /** When the pass of the schedule began that queued its job: the question of `among` comes first. */
  tick: number;
  queued: number;
  /** Its first run; until then it waited for the queue. */
  start: number;
  end: number;
  /** The time its runs took, without the waiting between them. */
  worked: number;
  runs: number;
  killed: boolean;
}

/**
 * A pass of the schedule that queued jobs: from its question of `among` until its last job was there.
 * Every worker asks for the same tick, and one of them queues: the others' questions are no pass.
 */
export interface Pass {
  from: number;
  /** Its question was answered. */
  asked: number;
  to: number;
}

/**
 * The turns in a list of runs. A turn begins with the tick that queued its job, which is the start of
 * that pass, and ends with the run that asks for no other one; a run that was killed or that asked for
 * another goes on with the next of its company. What never ended is in `open`. A job of no known pass
 * (its process was killed while it queued) begins when it was queued.
 */
export function turnsOf(
  runs: readonly FoldRun[],
  passes: readonly Pass[],
): { turns: Turn[]; open: string[] } {
  const tickOf = (queued: number): number =>
    passes.find(({ asked, to }) => asked <= queued && queued <= to)?.from ?? queued;
  const under = new Map<string, Turn>();
  const turns: Turn[] = [];
  for (const run of [...runs].sort((a, b) => a.start - b.start)) {
    const turn = under.get(run.tenant) ?? {
      tenant: run.tenant,
      tick: tickOf(run.queued),
      queued: run.queued,
      start: run.start,
      end: run.start,
      worked: 0,
      runs: 0,
      killed: false,
    };
    turn.runs += 1;
    if (run.end === null) turn.killed = true;
    else {
      turn.worked += run.end - run.start;
      turn.end = run.end;
    }
    if (run.end === null || run.again) under.set(run.tenant, turn);
    else {
      under.delete(run.tenant);
      turns.push(turn);
    }
  }
  return { turns, open: [...under.keys()] };
}
