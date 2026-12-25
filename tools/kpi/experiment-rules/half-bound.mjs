/**
 * The planted fault of KTB5: `verdictOf` with bounds half as far from the lead as they must be. From the `leads` it
 * returned, points 2 to 4 of the rules (section 3) are decided again. Only for a goal of measure `share` without guard
 * goals, which is all the row of the fault has.
 */
export const halfBound = (verdictOf) => (input) => {
  if (input.goal.measure !== 'share' || input.guards.length > 0) {
    throw new TypeError('halfBound: only for a share without guard goals');
  }
  const verdict = verdictOf(input);
  if (verdict.state === 'broken') return verdict;
  const drop = [];
  let winner = null;
  for (const key of input.challengers) {
    const { lead, low, high, enough } = verdict.leads[key];
    if (!enough) continue;
    if (lead + (high - lead) / 2 < 0) drop.push({ key, goal: 0 });
    else if (lead - (lead - low) / 2 > 0 && !(winner && verdict.leads[winner].lead >= lead))
      winner = key;
  }
  if (drop.length === input.challengers.length) {
    return { ...verdict, state: 'no_better', winner: null, drop };
  }
  if (winner === null) return { ...verdict, drop };
  if (input.days >= input.minDays) return { ...verdict, state: 'winner', winner, drop };
  return { ...verdict, state: input.complete ? 'undecided' : 'too_early', winner: null, drop };
};
