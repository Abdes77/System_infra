# Hand-over of track TUI04, 30 December 2026, 17:45 UTC (chain A stops by order 1206; the track is released)

Branch: `claude/final-build-tui04-d-e-f-a` (chain A). Continue on a copy of it. Older copies stay untouched. Draft pull request **308** belongs to this branch; it is not a request to land, a successor opens its own and says that it replaces 308.
The session that had it, `session_016VpDmn2FvkGBbGRfhoNY2v`, has ended its work; its check-in is deleted. No agent, server or run of it is alive.

## Where it stands

- **23 of 28 steps closed and reviewed**: S01 to S15 (S09c inside S09b). The run is **paused**, `current` is null: no step is issued.
- **S16 (the journey and the scans): built, NOT in the tree, its review was stopped in the middle.** Two patches, in this order on this head:
  1. `autobuild/wip/TUI04S16.patch`: the build with its report. The builder's own checks were green: journeys 41.6 and 43.9 s of 60, both files three times, `apps/client/test` 3,286, typecheck, lint, check.
  2. `autobuild/wip/TUI04S16.review-unfinished.patch`: **WIP, not reviewed, not run on its final state.** What the reviewer had changed when it was stopped (three e2e files): a wrongly signed call is refused, the kept decision is asserted, clean-up also after a browser failure, the secret can reach no output of a failed `expect`. It wrote no report.
- **To do:** S16 (finish the review), S16b pictures, S17 rights table, S18 acceptance, S19 documents, then the closing (`autobuild/CHAIN.md`, "A track session", step 6).

## What is green, and on which commit

- **S15 with main `44b7b2e62c`: GitHub run 52782817736 on `4182889d8c`, all 15 jobs, browser suite included.** After it only files under `autobuild/` changed: this is the state of the product code of this head.
- S11 to S14: one local run on `a0990d7a50`, exit 0, 163,084 passed. S10: GitHub 52721284432 on `c7613a54bd`. S09b: GitHub 52694211824 on `71c3d4bc70`.
- **K1** last read before S07 on main `5067f0a71`: 0 leaks in 4,526 cases. It is due at S18, as are K2, K6 and `test:a11y`; `test:e2e` was only run as part of GitHub's runs.
- Not run on any final code: S16.

## Next commands

1. A copy of the branch; the branch name in `autobuild/plan.json`; `git fetch --unshallow origin`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. `node autobuild/ab.mjs takeover --lean`, a new check-in, `ab.mjs watchdog <id>`.
3. **Merge main now, before `resume`** (no step is issued). Main was `4695771d6c` at the stop. See the traps.
4. `ab.mjs resume`, `ab.mjs next` (issues S16), then `git apply` both patches, remove them from `autobuild/wip`, commit the code, and start the review of S16 anew on `git show` of that commit (Opus, high; its brief is `autobuild/steps/TUI04S16.md`). The report of the build is in the first patch.
5. One full run on the reviewed code, then the two gates.

## How a step went here

- Build, then the independent review, in a second worktree; then one full run on the final code; then the build gate and the review gate one after the other (the build gate deletes `<step>.review.md`: keep it aside until then). Quick checks first, the full run last.
- The full run is GitHub's on the draft pull request when the lane has nobody waiting (order 1031): `Verify: GitHub <whole sha>` in the reports, proved by `node autobuild/steps/tui04-checks.mjs github <sha>`. Else `tui04-checks.mjs run <step> verify` here, 70 to 90 minutes, nothing beside it, and `Verify: exit 0`.
- Any push starts a run when a pull request is open. Commits that need none carry `[skip ci]`; the gate's own pushes start one: cancel it.
- Models: second attempts of a Sonnet step on Opus. **The review of S17 is a required Fable review** (`autobuild/SPEC.md` section 6) while the account's Fable week is under 70 %; else Opus at high with a line in `autobuild/FABLE_OWED.md`.

## Traps

- **Merge main only between two steps** (`current` null), until the repaired `ab.mjs` is in main (orders 1199, 1203): the old one takes `plan.json`, `SPEC.md` and `state.json` away. After every merge: `git diff --stat origin/main HEAD -- autobuild/archive` shows nothing that is not ours, and our own `SPEC.md`, `plan.json`, `state.json`, `PLAN_REVIEW.md` are still there.
- `docs/contracts/configuration.md`: `frozen.mjs` refuses a merge line whose parent main also names. Then the older line becomes a change record; see the last two in `docs/DECISIONS.md`.
- The top groups of `packages/i18n/locales/en.json` stand in the order of `packages/i18n/src/init.ts`; `workflowEditor` before `sharing`.
- `packages/server/test/shell/entries.test.ts` and `apps/client/test/shell-of.ts` list every settings entry; main adds one now and then.
- `protect` lists hold git pathspecs with wildcards; compare with git (`git diff --name-only <commit>^ <commit> -- <pathspec>`), not by prefix.
- A failed gate deletes the step's report: commit it before.
- The browser files have 60 s in all; the scans wait 14 to 17 s for the worker on a fresh stack.

## Open, for whoever goes on

- **S17 decides** whether a refused publish may name a field hidden from the person (its brief has the question and the default: no).
- **S16b may repair wording**: "e-mail" and "email", "outside system" and "connected system" are mixed.
- For the chain session: `limit-names.ts` of TUI08 says "The platform's own limit" for an unset workflow limit without the figure (`TUI04S15.md` has the exact change); `docs/HOWTO.md` still says "once that screen is built" of the incoming addresses (S19); the signature recipe does not say that 429 also means the month's runs are used up; the close cross of every dialog is 16 px (`packages/ui`).
- In `autobuild/FINDINGS.md`: TUI04S08-F1 (a workflow cannot fill `json` inputs of a connector, medium), TUI04S09a-F1 (the kind of an action cannot be switched in the page editors, medium), TUI04S01f-F1; and tests of main that were red by chance: `shell-other-user`, `billing-change`, `lock-order`, `ads-wire-google/media`.
- Rights reviews owed on Fable: the TUI04 rows of `autobuild/FABLE_OWED.md`.
- `docs/HUMAN_TODO.md`: TUI04-1.
- `Deploy: no new variable, no migration, no new secret; all workflows.* keys stay off.`
