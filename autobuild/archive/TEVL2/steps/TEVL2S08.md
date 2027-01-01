# TEVL2S08 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. The full `pnpm verify`, alone, to its end with exit 0 (common file section 1). It is not run
   through `pnpm accept:run --only verify`: that suite stops at its fixed 1,000 s, which main's own
   suite exceeds on these containers (`autobuild/CHAIN_C.md` difference 8). The limit is not raised.
2. `pnpm accept:run --only test:e2e,check:selftest --strict` (long: in the background, then wait; nothing beside it).
3. **KE3**: `s=$(date +%s); pnpm test packages/server/test/inbox-eval; echo $(( $(date +%s) - s ))`:
   under 60 s, all 45 scenarios (35 reply, 10 lead), every rule check passed; note the times the run prints.
4. **KE4**: `pnpm ai:eval:inbox --task inbox.reply --stand-in-report --out .tmp/tevl2-report` and the
   same for `inbox.leads`: each report has every field of T13C's shape. The live run needs a key
   that does not exist here: record "not verified without a key", never "pass".
5. **KEB**: this track's own commits touch nothing under `e2e/`. First `git fetch -q --unshallow origin || true`
   (a new container's clone may be shallow), then
   `M=$(git merge-base origin/main HEAD); test -n "$M" && git log --first-parent --no-merges --name-only --format= $M..HEAD -- e2e`
   prints nothing. The merges are left out because TINB4 may have come from its own branch; a repair of a merge is
   in the merge commit itself (TEVL2S06, "For the orchestrator"), so every other commit is this track's.
6. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`,
   `node tools/checks/findings.mjs --schema`: exit 0 (the frozen check needs the history of item 5's fetch too).
7. No product code changed: the command of item 5 with `-- packages apps templates tools` names only
   `packages/ai-evals/`, `packages/server/test/inbox-eval/`, `packages/server/package.json` and
   `tools/ai-eval/inbox.mjs`. So nothing of
   tenant isolation, sign-in or permissions changed, no independent review of that kind is owed, and
   K1 to K7 read as on `main` (state this; they are not measured again).
8. Each review happened, on Opus: `autobuild/reports/<id>.review.md` is not empty for TEVL2S01, S02, S03a, S03b, S04a, S04b, S05, S05b, S06, S07a, S07b.
9. Each requirement (Q37.115 to Q37.119, the own-key repair): one line naming the test or file that proves it (Q37.119: TEVL2S09).
10. The time of the full verify against 1,000 s, as measured; over it is a `FINDINGS:` line, not a reason to stop.

Write KE3, KE4 and KEB as rows of `docs/KPI_LOG.md` (added lines only; columns
`| Date | Step | KPI | Reading | Note |`, step `TEVL2S08`, the note with target and verdict). A
missed target is reported, not hidden. A suite that times out is run again; flaky tests outside the
track go into the report under `FINDINGS:`. A fault in this track's code is **not** repaired here
(the code is protected): describe it and report `STATUS: BLOCKED`.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `autobuild/CHAIN.md` "A track is finished when"; `tools/accept/run.mjs` lines 1-25; the last five lines of `docs/KPI_LOG.md`

## Owns

- `docs/KPI_LOG.md` (lines); `docs/acceptance/suites.json` (written by `accept:run`)

## Do not change

- `packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`, every frozen file.

## Interfaces

- Nothing is built here. TEVL2S09 quotes the readings.

## Done when

- the full `pnpm verify` exited 0 (the report's `Verify:` line; the reviewer runs it once more to its end, the gate does not)
- `pnpm accept:run --only test:e2e,check:selftest --strict` exited 0
- KE3 under 60 s with 45 scenarios; both reports of KE4 have every field; KEB prints nothing
- the commands of items 6 and 7 behave as said; the eleven review reports exist
- `docs/KPI_LOG.md` has the rows KE3, KE4 and KEB of `TEVL2S08`
- the report has every reading, the requirement lines and `FINDINGS:` (or "none")

## Out of scope

- The documents (TEVL2S09); merging `main`; a live run.

## For the reviewer

Run the "Done when" commands (common file section 4) and compare your readings with the report,
`docs/acceptance/suites.json` and `docs/KPI_LOG.md`.

## Rules

Common file sections 2 and 3: slow commands side by side where they share nothing,
`pg_ctlcluster 16 main start` before database commands, every server stopped, no `e2e/` change, no
screen, nothing from n8n, no test or check left out.
