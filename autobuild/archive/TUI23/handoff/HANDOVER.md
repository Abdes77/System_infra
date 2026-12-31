# TUI23, hand-over of 30 December 2026, 17:40 UTC

Stopped by order 1206 of the board (chain A rests until 5 January); released to the chains that build on. Branch `claude/final-build-tui23-a`, draft pull request 309. No agent, server, local run or run on GitHub of this track is left.

## State

- **Closed (built, reviewed, gate passed):** S01 to S05, S07 to S16, with S10b. S06 is dropped (pull request 310 did it). 16 of 21 steps.
- **S17 (the company's side in the browser):** built, gate passed at 07d813d516, **NOT reviewed**. The review was stopped half-way: its edits are the commit 61f33b40d6, "wip, not reviewed" (public links: `TENANT_BUSY` and `TENANT_MOVING` on `create` say that the link may be there). It wrote no report; whether tests ran on these edits is not known.
- **Open:** review of S17, S18 (accessibility, pictures, acceptance entry), S19 (attacks), the Fable review, S20 (documents), S21 (acceptance), closing.

## What is green, and where

- **0bcd06526b (S01 to S16, main 44b7b2e62c in it):** every job of GitHub's run 52791861175, on its second attempt. All runs: `autobuild/reports/TUI23-verify.md`.
- **07d813d516 (S17):** its own gate only: 51 portal browser tests in 266 s of 300 s, unit tests, typecheck, lint, check. No whole run.
- First load of the client 340.82 kB, main 341.16 kB (gate: main + 0.2 kB). Portal 194.27 kB of 250, 319.42 kB of 330 with the page runtime.

## Next

1. On a copy of the branch: `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs next`. It gives the review of S17; its diff ends at 07d813d516, so the reviewer must also read `git show 61f33b40d6`.
2. Then merge main (between two steps), measure main alone with `pnpm bundle:report` in a worktree of it, and write `autobuild/steps/TUI23S-base.json` (`mainKb`, `commit` = the merge commit). Without it the gate `client` refuses.
3. **Before S18 change its brief** (then `ab.mjs replan`), from the report of S17, "Plan changes needed": only 34 s are left, so the 12 states cannot run one after another in `e2e/portal/company/`. Run those that change nothing beside the others (on `nordic`, or a project of their own; then `playwright.portal.config.ts` and `tools/test/portal-suite.test.ts` belong to "Owns", and the gate's paths follow). The limit of 300 s stays.
4. After S19 the session starts the Fable review itself: `autobuild/steps/TUI23-fable-review.md` (spec, section 10). S21 waits until no MUST is open.
5. The last whole run is on the final head, after S21 and the merge of main.

## Open findings

- `portal.config` holds the id of a page the customer may not open when a button of their own page leads there; title and content are not in the answer, and the page is not found (for S19).
- Several links to one record have revoke buttons with the same accessible name (for S18).
- The button "Edit" of the block `detail` does nothing where the page names no action; older than this track.
- `UserPicker` has the two keyboard gaps that S10's review repaired in the record field; older than this track.
- For TUI02: the builder's sentence on "Create" ignores tag rules (review of S15).
- For the documents (S20): a role for customers whose update rule asks only who made a record lets a customer move it to another company. The rule must also ask for the linked record (review of S04).
- The portal's screens reach nobody until the hosting project `portal` exists (`docs/HUMAN_TODO.md`, "Portals", item 1).

## Traps

- Merge main **only between two steps** until the repaired `ab.mjs` is named on the board and in main (1199, 1203). After a merge look at `git diff --stat origin/main HEAD -- autobuild/archive`; other tracks' files there come back from origin/main.
- Attempt 2 of a step planned on Sonnet is started on opus at high (`ab.mjs` prints sonnet).
- `models` holds no fable on purpose: `ab.mjs retry` would build on it.
- A report line the gate `lines` asks for needs its text on the same line.
- A person gets five codes an hour (three from one network): use the helpers of `e2e/portal/helpers.ts`, never change the limit.
- A pull request that conflicts with main gets no run on GitHub.
