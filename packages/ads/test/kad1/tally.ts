// What happened in the histories, as plain counts: the shares of Q41.130 and the report line `Events: `.

/** How often each thing happened in one history. */
export type Tally = Record<string, number>;

export function count(tally: Tally, what: string, times = 1): void {
  tally[what] = (tally[what] ?? 0) + times;
}

/** Of each thing: how often, and in how many histories at least once. */
export type Totals = Record<string, [times: number, histories: number]>;

export function addTally(totals: Totals, tally: Tally): void {
  for (const [what, times] of Object.entries(tally)) {
    const known = totals[what] ?? [0, 0];
    totals[what] = [known[0] + times, known[1] + 1];
  }
}

export function addTotals(totals: Totals, more: Totals): void {
  for (const [what, [times, histories]] of Object.entries(more)) {
    const known = totals[what] ?? [0, 0];
    totals[what] = [known[0] + times, known[1] + histories];
  }
}
