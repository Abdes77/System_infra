STATUS: DONE

The rules of targets and of bidding are pure functions; 28 tests pass, run again against the reviewed attack cases.

## Done when

- `targets-rules.test.ts` (no row to ready; lost answer found, not found once and twice; a list that broke off; conflict with an
  empty list three times and with a foreign entry; a foreign entry of our name is `take`; connected Google, both kinds, staff chose
  `new`; every LinkedIn case and every outcome of a tie; the second new target of a day and the 21st) and `bidding-rules.test.ts`
  (0, 29/29, 30/30, 30/37, 30/38, 30/60, 13 and 14 days missed, other platforms):
  `node autobuild/steps/tadc-checks.mjs tests <both files>` -> `Tests 28 passed (28)`, `tadc-checks tests: ok`
- `node autobuild/steps/tadc-checks.mjs free` -> `free: 10 files read`, `tadc-checks free: ok`
- `node autobuild/steps/tadc-checks.mjs attacks TADCS10a` -> `tadc-checks attacks: ok` (on base commit `0cb303b94`, with the
  corrected cases same-person-59, -60, -61, -65)
- `node autobuild/steps/tadc-checks.mjs scope TADCS10a` -> `tadc-checks scope: ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each `verify: ok`, exit 0

The full `pnpm verify` was not run (section 1).

Rule 14: nothing looked for on the registry: these are the product's own rules (states of our rows, waits, thresholds), no
standard format, protocol or algorithm. Used from `main`: `wire-shape.ts` (`ResultPlatform`, `ResultKind`, `WireError`) and the
attack case reader.

Provides:
- `targets-rules.ts`
  - `type TargetKind = ResultKind | 'both'`; `targetKind(platform, kind: ResultKind): TargetKind`; `targetName(kind: TargetKind, marker): string`
  - `nextTargetStep(input: TargetStepInput): TargetStep`; input `{ platform, kind: TargetKind, connected, name, row: TargetRow | null,
    list: CompleteList | null, made: MadeAnswer | null, chosenAt, missingSince, lostBefore?, now }`; `TargetStep` is
    `{ do: 'list' | 'make' (lostBefore) | 'wait' (until) | 'take' (id) | 'choose' (choices: TargetChoice[]) | 'next_number', missingSince }`
  - `nextTie(input: TieStepInput): TieStep` (`{ go } | { tie } | { waits }`); `tieAfter(outcome: TieOutcome, attempt, now): TieResult`
  - `mayMakeTarget(made: readonly string[], now): MayMake` (`{ may: true } | { may: false, stopped: false, waits } | { may: false,
    stopped: true, alarm: 'results_target' }`); `routeIdOf(platform, accountExternalId, targetId): string`
- `bidding-rules.ts`: `showsResults(input: ShowsInput): 'ready' | 'removed' | 'keep'`; `interface BiddingDay { sent; all }`

What TADCS10b has to keep to (the functions cannot see it themselves):
1. After a `createConversion` whose answer was lost, give only a list read after that request, never the one read before it: an
   older list would start the 60 seconds too early.
2. Keep `lostBefore` of a `make` step on the row (for example in `error`) and give it back. Without it, "lost, two lists without
   our name, made again, name taken" goes to the next number and can leave two targets of ours at the platform.
3. Setting a row to `choose` clears `chosen_at`; a `choose` row with `chosenAt` set reads as "staff chose new" and is made.
4. `attempt` of `tieAfter` counts this send. A `choose` answer built from a later list must not replace the choices staff see
   unless it is meant to.
5. Commit state `making` before the request: a `making` row with `made: null` is taken as a lost answer.

Deviations:
- `lostBefore` (optional input, and an output of `make`) is added to the settled input: after an answer for the same name was
  lost, a `conflict` asks staff (`choose`) instead of trying the next number.
- The longest name is 32 characters (the brief's limit is 40).

Choices the brief leaves open:
- A refused `createConversion` that is certain and not a `conflict`: `wait`, 24 hours; `rate`, `quota`, `transient`: the time asked,
  at least a minute, else 1 hour.
- "A day" is 24 rolling hours, not a calendar day.
- "At most 3 times" is read from the row's number (4 is the last tried), so after targets that were lost as `gone` a conflict asks
  staff sooner.
- `tieAfter` of a request not sent or held by a rate returns `tying` (the row is `tying` while a request is out) with the time asked,
  at least a minute, else 1 hour.
- Two entries with exactly our name: the smallest id is taken, whatever the order of the list.
- `showsResults` is never `ready` with 0 sent, whatever the settings.

Known limit: with two lists 60 seconds apart without our name, the request is made again, as the brief says. A platform that
shows the first target only after that, and accepts the same name twice, holds two of ours; results go only to the one taken.

Lines for docs/DECISIONS.md:
- TADCS10a: `nextTargetStep` takes `lostBefore`; a taken name after our own lost answer asks staff instead of trying the next number, so that no second target of ours is made beside the first.
- TADCS10a: a certain refusal of `createConversion` other than `conflict` waits 24 hours (`rate`, `quota`, `transient`: the time asked, else 1 hour); "one new target a day" is 24 rolling hours.

Skipped: none.

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
