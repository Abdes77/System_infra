# TADSS02d: PREPARED (not DONE), with one blocker for the builder

Base commit of the worktree: 4aced4d5b. Patch: /tmp/claude-0/s/820859868534/scratchpad/TADSS02d.patch (4 files).

## BLOCKER: the brief is wrong about one existing test
`packages/ads/test/hostile.test.ts`, "every function the package gives out is asked here" (line 149), holds the list of
all functions of `src/index.ts`. The new export `spendEffect` makes it fail. The brief allows no change to it
("no existing test changed but the two names"), and `tads-checks.mjs` `ONLY.TADSS02d` and `ALLOWED` do not cover it.
So `pnpm test packages/ads` is red (1 test) with the patch alone, and a full `save` would be red too.
Fix proposed, NOT in the patch: /tmp/claude-0/s/820859868534/scratchpad/TADSS02d.hostile.patch (adds the name to the
list and asks spendEffect in `askAll` on every hostile state). It was tried on a temporary copy of the file (36 of 36
pass; copy deleted). It needs first: brief "Owns" names hostile.test.ts; in `autobuild/steps/tads-checks.mjs`
`ONLY.TADSS02d` -> `test\/(spend-effect|exports|hostile)\.test` and `hostile` in the kernel line of `ALLOWED`
(orchestrator's files). Without that the report has to be `STATUS: BLOCKED`.

## Done
- `src/guard.ts`: type `SpendEffect`; internal `effectOf(weighed)`; `judge` uses it in place of `isPause`/`isLowering`;
  export `spendEffect(input, change)` = `effectOf(weigh(openLedger(input), change))`, with the comment of section 13.
  No other line of the guard changed.
- `src/index.ts`: the two names. `test/exports.test.ts`: the two names.
- `test/spend-effect.test.ts` (new, 116 tests): table typed by `ChangeAction['kind']` at six platforms (active, paused,
  without cost, not found, listed twice, in flight); first end day; cut with the month spent; campaign being made;
  changes/approved not read, frozen input; broken data; 20,000 generated inputs (8 batches of 2,500: usual, plain,
  broken) against `guardChanges` with basis `safety` and `weigh().isRaising`.
- Verdict equality: old `isLowering` and new differ only for a pause with `isRaising`, which `raises` never gives.
  Also compared once with temporary files (old guard.ts beside the new, 4 seeds x 8,000 inputs, with their own basis
  and with `safety`, 246,946 verdicts, `toStrictEqual`): all equal. Temporary files removed.

## Commands run (each under the machine lock)
- `vitest run spend-effect.test.ts exports.test.ts`: exit 0, 119 of 119 (slowest test under 1 s).
- `pnpm --filter @erp/ads typecheck`: exit 0. With a kind added to `ChangeAction` it fails in spend-effect.test.ts
  and change.test.ts (tried, reverted).
- `pnpm test packages/ads/`: exit 1, 29 of 30 files, 4,444 of 4,445; the one failure is the blocker above.
- `pnpm test packages/ads` (no slash, also takes packages/ads-*): 4 failed of 23,619: the blocker, and three 5 s
  timeouts in ads-wire-linkedin/results-generated and ads-wire-meta/media (load 13); both files alone: exit 0, 39 of 39.
- `node tools/kpi/ads-kernel.mjs --plant all`: exit 0, all 11 faults found.
- Planted faults in guard.ts, each against spend-effect.test.ts, then restored: old local rule in `judge` with a
  `raises` that holds a pause raising: 27 tests fail; `neither` answered as `raises`: 68 fail; `inFlight` left out:
  25 fail.

## Left of "Done when"
- The blocker; then `pnpm test packages/ads` green.
- NOT run: lint (biome) and `check`, so formatting of the new test is unproven (run `pnpm exec biome check packages/ads`);
  `tads-checks.mjs needs tadk tadh`, `tests ...`, `only TADSS02d`, `proof KAD1`, `scope`, `attacks --step TADSS02d`
  (no attack case names this step), `phases.mjs`, `save TADSS02d`; the report; the review (Fable, high).

## Decisions and points for the builder and reviewer
- The brief says "broken data answer `raises` for a budget and an end day". That is not so in every case, and making it
  so would change the guard's rule. An amount or day that is none, or an item or account not found: `raises`. But in an
  account that cannot be read (bad time zone, an item listed twice), a budget or end day no higher or later than the
  item's answers `lowers`, because the guard's `safety` basis allows it today. The export's comment says so and a test
  pins it. A caller (TADSS15c) should not read `lowers` as "the data are sound". For the reviewer to judge.
- A campaign being made and a start of it in flight: a dearer create answers `raises`; without the start `neither`.
- Kernel answers worth knowing (pinned in the tests): Amazon calls even a small cut `raises` with nothing spent; a
  first end day is `raises` at Meta and LinkedIn.
- "twice in the list" of the brief is read as the item listed twice in the account; a test also shows that
  `input.changes` (with the change twice) is not read.

## Lines for the report
- Rule 14: nothing searched; the guard's own money rule is platform-specific code.
- Provides: `spendEffect(input: GuardInput, change: Change): SpendEffect` and type `SpendEffect` of `@erp/ads`.
- Landing alone: yes; only packages/ads (src/guard.ts, src/index.ts, their tests), no migration, key or caller.
- Decision line: - TADSS02d: `spendEffect` gives the guard's own answer also on data that cannot be read, so in an
  account that cannot be read a budget or end day no higher or later than the item's is `lowers`; the guard's rule is
  unchanged.
- Size: about 45 lines of code + 375 of tests.
