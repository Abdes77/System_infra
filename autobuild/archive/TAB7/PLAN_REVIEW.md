# Plan review, track TAB7

Three critics (A completeness, B step design, C model and cost) read the plan on 23 December 2026. One round. Each finding was checked before it was applied.

Standing answers:

- **Named exception to the table of `autobuild/COORDINATION.md` section 13:** TAB7S03 (lead, verdict) and TAB7S05 (guard, next move) run on Opus at high although each is a step in one package with tests named. The spec's outline names it,
  and both are the core of the guard that Fable points 2 and 3 of that section single out. TAB7S04 stays on Sonnet at medium.
- `models` ends at opus: no retry or rescue can reach Fable. Review F is printed for opus; the track session starts it on `fable` when the usage allows (`autobuild/SPEC.md`, "For the track session"). Reading on 23 December: week 0.34, Fable scope 0.24.
- `validate` gives no error and no warning. The steps are now ten: S02 and S06 were split into S02a, S02b, S06a, S06b.
- "Rules" below is `autobuild/steps/TAB7-rules.md`; [S…] are its settlements.

## A, completeness

1. Applied: `MoveInput.dropped`, [S23], cases, a property in S05, a 16th planted fault, hand-over to TAB2 and TAB3.
2. Applied: no row for `a` under a code that has a row for another version throws ([S24]); case and hand-over.
3. Applied: `acts` is taken as at least `refused` ([S24]).
4. Applied: the comment of `returnCode`; design 5.6 and Q43.306 drop a touched version while `running`.
5. Applied: what a caller passes while `watching` stands in rules section 1, in the contract's comment and in the hand-over.
6. Applied: the fact and the currency are looked at before the missing value, also under `skip` ([S25]).
7. Applied: an empty list of currencies leaves a `per: 'currency'` code missing ([S26]).
8. Applied: a return code is answered before anything is checked ([S30]).
9. Applied, with B3: the property holds only for an act that a spec already names.
10. Applied in B3's range (error from 1e-6 to 0.05, at least 50 units per version), checked numerically: the bound narrows there and not beyond.
11. Applied: `challengers?` in the forecast, default 1 ([S29]); the figures 3,597, 3,890 and 6,312 were calculated again.
12. Applied: a value of the wrong type refuses a challenger even when waived ([S28]).
13. Applied in part. Simulated with 12,000 runs: at most 2.6 % at 50/50, and up to 3.1 % at 80/20 with two of three guard goals "less is better": those rows have the limit of 3.75 %. At 80/20 with three guard goals of which more is better it is 3.9 to
    4.3 %, so a limit there would fail on correct code: the row is measured, printed, written into the KPI's detail and handed to the chain session, without a limit. The sentence of design 5.6 is too good by up to about 0.6 points in that case.
14. Applied: shares of 50 and 80 % with half the baseline.
15. Applied as decided: `readAt` up to 10 seconds after `now` is clock difference, more is `paused` ([S27]).

## B, step design

1. Applied: `test/disputed.json` (rules section 13); S07 may correct cases; the gates of S07 and S08, and S03's after its review, fail while the file exists. The runner and `reference.ts` stay frozen for S07.
2. Applied: `cases.test.ts` runs every group whose functions exist, so `pnpm verify` guards them after the track.
3. Applied (see A9, A10); generated `dropped` lists never hold `a`.
4. Applied: tolerance from the baseline for figures near 0.
5. **Rejected** in favour of C1 and C2: its remedy (choose before `init`, or pause and replan) works, but starting the printed agent on `fable` needs no change of the plan and reads the usage at the moment it counts. Its observation (no moment for `replan`) is right.
6. Applied: S07 ends with one full `pnpm verify` in the background and its line.
7. Applied: the result file of the verify is checked for success, for more than 40,000 tests (a full run has about 50,700) and for a time after the last commit; the line stays for the exit code.
8. Applied: 330 million calls, 1 s per million as the aim. The KPI target stays under 300 s; 300 to 600 s is recorded as missed ("missed on time only") and does not stop the gate; over 600 s fails.
9. Applied: `--fault half-bound` in the tool, no seam in `src`, with a gate check that reads the words.
10. Applied: S06a (simulation) and S06b (histories, faults).
11. Applied: S02a (runner, arithmetic) and S02b (limits, guard, move), each with an Opus review.
12. Applied: the sentence on `packages/ads-signals` in docs/ARCHITECTURE.md is corrected by S08.
13. Applied: `--plant` runs only the faults and writes nothing.

## C, model and cost

1. Applied: Review F stays opus at high in the plan; the line for the track session is in `autobuild/SPEC.md`.
2. Applied: the reviewer writes `Model:` and, on opus, the section of `autobuild/FABLE_OWED.md`; the check follows the report, not the plan.
3. Applied: `models` without fable.
4. **Rejected** for S03 and S05: the named exception above.
5. Applied: S08's gate reads the readings, the log rows, the result file and the line; the builder measures once, writes the documents, then runs the full verify, and no `--only` after it.
6. Applied: `--only KTB6` plays only histories; `--quick`; Review F runs cases and tests, the gate the KPIs.
7. Applied: the number of calls, three timings, baseline rows on totals already drawn.
8. Applied: rules section 12 on docs/DECISIONS.md; S07's reading list.
