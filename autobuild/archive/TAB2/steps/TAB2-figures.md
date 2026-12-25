# TAB2: the rules of the figures of a test

The contract between the stories (TAB2S01b) and the code (TAB2S04a to TAB2S08). Words: design part 43, sections 3 and
4. Types: `packages/experiments/src/types.ts` (TAB1) and `packages/experiment-rules/src/contract.ts` (TAB7). All rules
that decide are in `@erp/experiment-rules`; this track feeds them and writes none of its own.

## Totals

- **F1** A total is a row (test, goal, stage, version, source): `n` units, `sum`, `squares`, `hits` (values that are
  not zero). Units the engine keeps itself have the source `units`; totals handed in have the caller's source, which
  is never `units`. A reading adds the sources up.
- **F2** Beside a goal's own key two more exist: `<goal>:uncut`, for a goal of measure `amount` the values cut at
  `uncutCapMinor` instead of `capMinor`; and `<goal>:missing`, only for the source `units`, whose `n` counts the units
  whose value never came (`sum`, `squares` and `hits` stay 0). A goal key has at most
  72 characters and no `:`, so that both fit; a test that breaks this is refused at its start (TAB2S06b), and one that
  is open all the same is refused where totals are handed in and skipped with a report where it is measured.

## Units

- **F3** The goals of a test are read in the order of `afterHours`, goals with equal hours in the order they stand.
  `goals_done` counts those that are settled, `due_at` is `seen_at` plus the hours of the next one, null after the last.
- **F4** A slice has two parts. First, without any lock, at most 500 due units of one test (`counted`, `due_at <= now`,
  oldest first), all with the same next goal, are read and the kind's `measure` is asked once for them. Then, **in one
  short transaction**: these units are locked (`for update skip locked`), those whose `goals_done` or `due_at` is another
  one than was read, or that count no more, are left out, and from exactly the rest the values are added to the totals of
  their goal, stage and version (the ones in the unit's row) and `goals_done` and `due_at` move on. So a unit counts
  once, whatever is killed and however many slices run at once, and no visitor waits while a kind is asked.
- **F5** A value of null: `due_at` becomes `now` + 6 hours, while `now` is less than 7 days after the goal's time; later the unit is
  added to `<goal>:missing` and moves on. A value that cannot be one (not finite, below 0, for a `share` not 0 or 1, for
  an `amount` no whole number) and a unit the answer does not name count as null, reported once per tick by a code.
- **F6** A unit with `counted` false is never measured. A result belongs to the version in the row, also when the unit
  was once given `a` because a limit refused.
- **F7** For an `amount` the value is cut at `capMinor` for the goal's total and at `uncutCapMinor` for the second, in the
  same transaction: both totals always hold the same units, or no winner could ever be named.
- **F8** Units are measured only for open tests (`running`, `waits`, `watching`) whose kind is registered and has
  `measure`. For any other test the results are handed in; its units have a `due_at` all
  the same, so every query for due units names the kinds that have `measure`, and nothing waits for the others.

## The verdict

- **F9** `verdictOf` is always told whether the test is watched: `watching` is a required member. While the test is not
  watched (F10), it is false and the input is all of the test: the goal with the role `winner`; the goals `guard` as `guards`, in their order; `shown`
  goals never decide. `stages` are the test's stages with their shares and the summed totals; `uncut` the same from the
  second total, only for an `amount`. `challengers` are the versions other than `a` without `droppedAt`: a dropped
  version is left out, its figures stay in `stages` (from the stages the rules still count how many challengers the test
  began with, so the bound does not get narrower by a drop). `days` are the
  days since the start, fractions included. `drawnCounts` are the kept counts (F11).
- **F10** While the test is `watching`, and also for an ended test that was watched until its end (`watch_from` is set;
  read at `ended_at`, `isWatched` in reading.ts), `watching` is true, `challengers` is only the winner, `stages`, `uncut`,
  `guards[].stages` and `drawnCounts` hold only stages begun since the winner came into use (`from` at or after
  `watch_from`), and `days` count from `watch_from`. Older figures would hide that the winner became worse.
- **F11** When the units drawn in a stage first reach 200, 400, 800, … the number per version among the **first** 200,
  400, 800 by `seen_at` is kept as an event `split_counts` `{ stage, units, counts }`, once each, however late the tick
  is. Only units the engine keeps itself with
  `counted` true (a visitor who became a person counts once); one that was given `a` for a refusal stands under the version
  it was drawn for.
- **F12** `complete`: intake is over (`now >= intake_until`) and, for a test of F8, no counted unit has a `due_at`.
- **F13** A winner goal of measure `rate`: `verdictOfRates(a, b, days, max_days)` with the sums of all stages.
- **F14** More than 2 % missing (`missing / (n + missing)` over all versions of the winner goal): a verdict `winner`
  becomes `too_early`, or `undecided` when `complete`; the alert `experiment_figures_missing` is raised.
- **F15** The verdict is worked out at most every five minutes per test, and only when something changed: a total, the
  number of whole days, `complete`, **the dropped versions**, or the test's `rev`. A drop brings a new verdict although no
  total changed: whether the last challenger is gone, or another one is now ahead, is told by it. It is kept as an event `verdict` `{ state, winner, drop, leadsDiffer }` when
  one of these four differs from the newest such event.
- **F16** In this track a verdict moves nothing. Track TAB3 acts on it.

## The report

`TestReport` as in design 7.4, for both homes and also when the kind watches itself, with two members more: `drop` (of
the type `Verdict['drop']`) and `missing` (units per goal). **The names are fixed**: track TAB3 builds the whole
`Verdict` of `nextMove` from the report, `{ state: report.verdict, winner: report.winner, drop: report.drop, leads:
report.leads, leadsDiffer: report.leadsDiffer }`.

- `state` and `outcome` are the test's; `verdict`, `winner`, `leads` and `leadsDiffer` are worked out now (F9 to F14).
- **An ended test stands still.** Its `now` is `ended_at`. The first tick after the end keeps one event `figures_closed`
  `{ state, winner, drop, leadsDiffer, days, complete, settledUntil }`, worked out with that `now` while its units are still there; from
  then on these come from the event, and `leads`, `units` and `missing` from the totals, which nobody changes any more.
  Without the event (the units are deleted 30 days after the end) they come from the newest `verdict` event before the
  end, and `settledUntil` is null.
- `units`: units of each version whose result for the winner goal is in the totals.
- `settledUntil`: for a winner goal of measure `amount` the UTC day up to which every counted unit has its result: the
  day before the oldest `seen_at` that still waits for it, or, when none waits, the day of the newest unit; null before
  the first and for other measures. A refund after that day changes nothing any more.
- `waitingFor`, the first that holds: `staff` (state `waits`); null (the test ended, or the verdict is final);
  `results` (intake is over, units still due); `days` (a leader is proven but `min_days` are not over); `units`.
