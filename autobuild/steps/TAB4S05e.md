# TAB4S05e · The end of a watch: one rule for every caller and every look

## Outcome

A winner that is watched stays under the same rules to its last day, whoever asks for the end, and staff hear within one look of the watch when somebody changed by hand what is in use. This closes the two findings TAB3-V1 and TAB3-V2 of autobuild/FINDINGS.md. The kinds of the tracks after this one (TAB5, TAB6, TWS6, part 44) and the proposals of the AI rest on it.

## Read

- autobuild/steps/TAB4-common.md
- **`.tmp/tab4/TAB4S05e-notes.md`, on this machine only: what exactly is asked.** The repository is public. Nothing of that page is quoted in a file that is pushed: not in code, comments, titles of tests, the report or a commit. Is the page missing: `STATUS: BLOCKED`, "the notes are missing"
- packages/server/src/experiments/{apply-fns,watch-input,tenant-apply,tenant-store,tenant-watch,tenant-applies,moves,arm,tenant-arm,gates}.ts; packages/server-admin/src/experiments/{apply,applies,store,watch,close,alerts}.ts; packages/experiment-rules/src/policy.ts (`mayFinish`)
- packages/server-admin/test/experiments/{given-out,into-use-and-back,apply,watch}.test.ts and packages/server/test/experiments/{tenant-apply,tenant-watch}.test.ts: the cases there about the end of a watch
- TAB3-R1, TAB3-R2 and TAB3-R3 of autobuild/FINDINGS.md, which touch the same lines; docs/ARCHITECTURE.md, "When a watch may end"

## Owns

- the files of the engine named above, and their tests; the comment of `TestKind.current` in packages/server/src/experiments/kinds.ts; the two lines of autobuild/FINDINGS.md; a section in docs/DECISIONS.md
- nothing of the proposals (propose/**), no migration, no contract

## Interfaces

- One place decides the end of a watched test, for both homes. No copy of a rule in a caller.
- A refusal is an `ExperimentError` with a code that exists, or one new code with its text where codes have one.
- The watch asks what is in use through the functions that are there: `isInUse` (gates.ts) and, for a watched winner, `endOverHand` (apply-fns.ts). `endOverChange` is no function to import but a member of `WatchMoves` (watch-input.ts) that each home fills, for a test that runs. What cannot be read ends nothing: the test stays, as with every reading of the watch that fails.
- Staff are told by the alert that is there (`experiment_undo_blocked` and `engine.undo_blocked`), once for a test.
- The comment of `TestKind.current` says what it must answer after an apply: the `ref` and the `content` the test holds for that version (TAB3-R3). `For later steps:` names the case that TAB5, TAB6 and part 44 each need for it, and `Findings:` what is left of TAB3-R1 to R3.
- The tick keeps its time: one more reading only for tests in `watching`; `KTB4-tick` is measured before and after.

## Done when

- **red first**: for each point of the notes and each home, a case that fails on the code before the repair, with the failure in the report in neutral words (which case, which assertion), then green
- a case that stated the old answer is changed only where the notes say so; each is named in the report with the reason (`Changed cases:`); no other case is changed, loosened or removed
- two processes at once: a change by hand beside the last look, and beside a return: one end, one alert
- the right version is given out after the end, in both homes, within the time a process may keep what it read
- a planted fault for each point (the rule taken out in one home) is found by a test: named in the report
- docs/DECISIONS.md: "a watched winner ends by one rule, whoever asks" (the gate's words)
- autobuild/FINDINGS.md: TAB3-V1 and TAB3-V2 closed, by this step
- the tests of packages/server, packages/server-admin and of what uses them pass; the three phases

## For the reviewer

You did not see the work. Read the notes page too, and keep it out of every pushed file. Is there any caller left that ends a watch by another rule? Is a reading that fails ever taken for a change? Can the look end a test that nobody touched (a kind whose `current` answers another form of the same version)? Can the repair keep a test open for ever? The required review (TAB4S07b) reads this step again.

## Out of scope

- Kinds that watch themselves beyond what the notes say; how a kind's thing is changed by hand.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests packages/server-admin/test/experiments packages/server-admin/test/fleet packages/server/test/experiments packages/server/test/isolation`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'a watched winner ends by one rule, whoever asks'`
- `pnpm test packages/server --shard=1/6`
- `pnpm test packages/server --shard=2/6`
- `pnpm test packages/server --shard=3/6`
- `pnpm test packages/server --shard=4/6`
- `pnpm test packages/server --shard=5/6`
- `pnpm test packages/server --shard=6/6`
- `pnpm test packages/server-admin --shard=1/2`
- `pnpm test packages/server-admin --shard=2/2`
- `pnpm test apps packages/experiment-rules packages/api-contract-admin`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs report TAB4S05e 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Changed cases:'`
